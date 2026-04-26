// First-person player: mouse look, WASD movement, gravity, AABB collisions,
// jumping, creative fly toggle.

import * as THREE from "three";
import { isSolid } from "./blocks.js";

const PLAYER_HEIGHT = 1.7;
const PLAYER_EYE = 1.55; // camera offset from feet
const PLAYER_HALF_W = 0.3; // half width of AABB

const GRAVITY = 28;
const JUMP_SPEED = 9;
const WALK_SPEED = 5;
const SPRINT_SPEED = 8;
const FLY_SPEED = 11;
const FLY_SPRINT = 20;

const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.01;

export class Player {
  constructor(camera, world, canvas) {
    this.camera = camera;
    this.world = world;
    this.canvas = canvas;

    // Position refers to the feet (bottom of AABB).
    this.position = new THREE.Vector3(world.sx / 2, 0, world.sz / 2);
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.flying = false;
    this.enabled = false;

    // Spawn above terrain. Search near the center for a grass column with
    // open sky above so we don't spawn inside a tree.
    const cx = Math.floor(world.sx / 2);
    const cz = Math.floor(world.sz / 2);
    let bestX = cx;
    let bestZ = cz;
    let bestY = world.findSurfaceY(cx, cz);
    outer: for (let r = 0; r < 20; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          const z = cz + dz;
          if (x < 2 || x >= world.sx - 2 || z < 2 || z >= world.sz - 2) continue;
          const y = world.findSurfaceY(x, z);
          const top = world.getBlock(x, y, z);
          // Require grass/sand top with at least 3 air blocks above (no trees).
          if (top !== 1 && top !== 4) continue;
          if (
            world.getBlock(x, y + 1, z) !== 0 ||
            world.getBlock(x, y + 2, z) !== 0 ||
            world.getBlock(x, y + 3, z) !== 0
          )
            continue;
          bestX = x;
          bestZ = z;
          bestY = y;
          break outer;
        }
      }
    }
    this.position.set(bestX + 0.5, bestY + 1.1, bestZ + 0.5);
    // Look slightly downward and toward +X so the first view shows terrain.
    this.yaw = Math.PI / 4;
    this.pitch = -0.2;

    this.keys = new Set();
    this.lastSpaceTime = 0;

    this._euler = new THREE.Euler(0, 0, 0, "YXZ");

    this.bindInput();
  }

  bindInput() {
    this.canvas.addEventListener("mousedown", () => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock();
      }
    });

    document.addEventListener("pointerlockchange", () => {
      // nothing; main.js may hook into this.
    });

    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.yaw -= e.movementX * LOOK_SENSITIVITY;
      this.pitch -= e.movementY * LOOK_SENSITIVITY;
      if (this.pitch > MAX_PITCH) this.pitch = MAX_PITCH;
      if (this.pitch < -MAX_PITCH) this.pitch = -MAX_PITCH;
    });

    document.addEventListener("keydown", (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);

      if (e.code === "Space") {
        const now = performance.now();
        if (now - this.lastSpaceTime < 300) {
          this.flying = !this.flying;
          this.velocity.y = 0;
        }
        this.lastSpaceTime = now;
      }
    });

    document.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });
  }

  getLookDirection(out = new THREE.Vector3()) {
    this._euler.set(this.pitch, this.yaw, 0, "YXZ");
    out.set(0, 0, -1).applyEuler(this._euler);
    return out;
  }

  getForward(out = new THREE.Vector3()) {
    out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return out;
  }

  getRight(out = new THREE.Vector3()) {
    out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    return out;
  }

  update(dt) {
    if (!this.enabled) return;

    const forward = this.getForward(new THREE.Vector3());
    const right = this.getRight(new THREE.Vector3());

    const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");

    const wish = new THREE.Vector3();
    if (this.keys.has("KeyW")) wish.add(forward);
    if (this.keys.has("KeyS")) wish.sub(forward);
    if (this.keys.has("KeyD")) wish.add(right);
    if (this.keys.has("KeyA")) wish.sub(right);
    if (wish.lengthSq() > 0) wish.normalize();

    if (this.flying) {
      const speed = sprint ? FLY_SPRINT : FLY_SPEED;
      this.velocity.x = wish.x * speed;
      this.velocity.z = wish.z * speed;
      let vy = 0;
      if (this.keys.has("Space")) vy += 1;
      if (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) vy -= 1;
      this.velocity.y = vy * speed;
    } else {
      const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
      this.velocity.x = wish.x * speed;
      this.velocity.z = wish.z * speed;

      // Jump.
      if (this.keys.has("Space") && this.onGround) {
        this.velocity.y = JUMP_SPEED;
        this.onGround = false;
      }

      this.velocity.y -= GRAVITY * dt;
      if (this.velocity.y < -50) this.velocity.y = -50;
    }

    // Apply movement with per-axis AABB collision.
    this.moveAxis(0, this.velocity.x * dt);
    this.moveAxis(1, this.velocity.y * dt);
    this.moveAxis(2, this.velocity.z * dt);

    // Sync camera.
    this.camera.position.set(
      this.position.x,
      this.position.y + PLAYER_EYE,
      this.position.z
    );
    this._euler.set(this.pitch, this.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(this._euler);
  }

  moveAxis(axisIdx, delta) {
    if (delta === 0) return;
    const axis = ["x", "y", "z"][axisIdx];

    const newPos = this.position.clone();
    newPos[axis] += delta;

    if (this.collides(newPos)) {
      if (axisIdx === 1) {
        if (delta < 0) this.onGround = true;
        this.velocity.y = 0;
      }
      // Try to snap against the nearest face.
      const step = delta > 0 ? 0.001 : -0.001;
      let probe = this.position[axis];
      while (true) {
        const next = probe + step;
        const trial = this.position.clone();
        trial[axis] = next;
        if (this.collides(trial)) break;
        probe = next;
        if (delta > 0 && probe >= this.position[axis] + delta) {
          probe = this.position[axis] + delta;
          break;
        }
        if (delta < 0 && probe <= this.position[axis] + delta) {
          probe = this.position[axis] + delta;
          break;
        }
      }
      this.position[axis] = probe;
      return;
    }

    this.position[axis] = newPos[axis];

    if (axisIdx === 1 && delta < 0) {
      // Check if we are resting on ground (small probe below).
      const below = this.position.clone();
      below.y -= 0.02;
      this.onGround = this.collides(below);
    } else if (axisIdx === 1) {
      this.onGround = false;
    }
  }

  collides(pos) {
    const minX = Math.floor(pos.x - PLAYER_HALF_W);
    const maxX = Math.floor(pos.x + PLAYER_HALF_W - 1e-5);
    const minY = Math.floor(pos.y);
    const maxY = Math.floor(pos.y + PLAYER_HEIGHT - 1e-5);
    const minZ = Math.floor(pos.z - PLAYER_HALF_W);
    const maxZ = Math.floor(pos.z + PLAYER_HALF_W - 1e-5);

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const id = this.world.getBlock(x, y, z);
          if (isSolid(id)) return true;
        }
      }
    }
    // Keep the player inside the horizontal world bounds (no falling off the
    // edge — collide with an invisible wall).
    if (
      pos.x - PLAYER_HALF_W < 0.01 ||
      pos.x + PLAYER_HALF_W > this.world.sx - 0.01 ||
      pos.z - PLAYER_HALF_W < 0.01 ||
      pos.z + PLAYER_HALF_W > this.world.sz - 0.01
    )
      return true;
    return false;
  }
}
