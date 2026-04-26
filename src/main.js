// Entry point: sets up renderer/scene, creates world + player, handles
// hotbar UI, block placement/removal (raycast), and the render loop.

import * as THREE from "three";
import { World, WORLD } from "./world.js";
import { Player } from "./player.js";
import {
  BLOCK,
  BLOCK_NAMES,
  buildAtlasTexture,
  drawBlockIcon,
  isSolid,
} from "./blocks.js";

const HOTBAR_BLOCKS = [
  BLOCK.GRASS,
  BLOCK.DIRT,
  BLOCK.STONE,
  BLOCK.SAND,
  BLOCK.WOOD,
  BLOCK.LEAVES,
  BLOCK.PLANKS,
  BLOCK.BRICK,
];

const REACH = 6; // max distance for placing/breaking blocks

const canvas = document.getElementById("game");
const menu = document.getElementById("menu");
const playBtn = document.getElementById("play");
const hotbarEl = document.getElementById("hotbar");
const fpsEl = document.getElementById("fps");
const coordsEl = document.getElementById("coords");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearColor(0x88c6ff, 1);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x88c6ff);
scene.fog = new THREE.Fog(0x88c6ff, 40, 160);

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  400
);

// Build atlas texture and world material. We use MeshBasicMaterial with
// vertex colors for faux-shading (per-face brightness + AO baked into the
// vertex colors), which keeps lighting predictable across browsers and fast
// without needing real scene lights.
const { texture: atlasTexture, canvas: atlasCanvas } = buildAtlasTexture();
const worldMaterial = new THREE.MeshBasicMaterial({
  map: atlasTexture,
  vertexColors: true,
  side: THREE.FrontSide,
});

// Create world.
const world = new World(Math.floor(Math.random() * 1e9));
world.setMaterial(worldMaterial);
world.flushDirtyChunks();
scene.add(world.group);

// Create player.
const player = new Player(camera, world, canvas);

// Block-selection wireframe box.
const selBox = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
  new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 })
);
selBox.visible = false;
scene.add(selBox);

// ---- Hotbar UI ----
let hotbarIndex = 0;

function buildHotbarUI() {
  hotbarEl.innerHTML = "";
  HOTBAR_BLOCKS.forEach((blockId, i) => {
    const slot = document.createElement("div");
    slot.className = "slot";
    slot.dataset.index = i;

    const iconCanvas = document.createElement("canvas");
    iconCanvas.width = 48;
    iconCanvas.height = 48;
    drawBlockIcon(iconCanvas, blockId, atlasCanvas);
    slot.appendChild(iconCanvas);

    const key = document.createElement("div");
    key.className = "key";
    key.textContent = String(i + 1);
    slot.appendChild(key);

    slot.addEventListener("click", () => selectHotbar(i));
    hotbarEl.appendChild(slot);
  });
  updateHotbarHighlight();
}

function selectHotbar(i) {
  hotbarIndex = ((i % HOTBAR_BLOCKS.length) + HOTBAR_BLOCKS.length) %
    HOTBAR_BLOCKS.length;
  updateHotbarHighlight();
}

function updateHotbarHighlight() {
  const slots = hotbarEl.querySelectorAll(".slot");
  slots.forEach((slot, i) => {
    slot.classList.toggle("active", i === hotbarIndex);
  });
}

document.addEventListener("keydown", (e) => {
  if (e.code.startsWith("Digit")) {
    const n = parseInt(e.code.slice(5), 10);
    if (n >= 1 && n <= HOTBAR_BLOCKS.length) selectHotbar(n - 1);
  }
});

document.addEventListener(
  "wheel",
  (e) => {
    if (!player.enabled) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    selectHotbar(hotbarIndex + dir);
    e.preventDefault();
  },
  { passive: false }
);

buildHotbarUI();

// ---- Menu / pointer lock ----
function startGame() {
  menu.classList.add("hidden");
  player.enabled = true;
  canvas.requestPointerLock();
}

playBtn.addEventListener("click", startGame);

document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== canvas) {
    // Show menu again when user presses Esc.
    if (player.enabled) {
      menu.classList.remove("hidden");
      // Change button text.
      playBtn.textContent = "Resume";
    }
  } else {
    menu.classList.add("hidden");
  }
});

// ---- Block placement / removal (voxel raycast) ----
canvas.addEventListener("mousedown", (e) => {
  if (!player.enabled) return;
  if (document.pointerLockElement !== canvas) return;

  const dir = player.getLookDirection(new THREE.Vector3());
  const origin = camera.position.clone();
  const hit = raycastVoxel(origin, dir, REACH);
  if (!hit) return;

  if (e.button === 0) {
    // Break.
    world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
    world.flushDirtyChunks();
  } else if (e.button === 2) {
    // Place on the hit face.
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (!world.inBounds(px, py, pz)) return;
    if (isSolid(world.getBlock(px, py, pz))) return;
    // Don't place inside the player AABB.
    const center = new THREE.Vector3(px + 0.5, py + 0.5, pz + 0.5);
    if (playerOverlapsBlock(px, py, pz)) return;
    world.setBlock(px, py, pz, HOTBAR_BLOCKS[hotbarIndex]);
    world.flushDirtyChunks();
  }
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

function playerOverlapsBlock(bx, by, bz) {
  const half = 0.3;
  const px = player.position.x;
  const py = player.position.y;
  const pz = player.position.z;
  if (px + half <= bx || px - half >= bx + 1) return false;
  if (py + 1.7 <= by || py >= by + 1) return false;
  if (pz + half <= bz || pz - half >= bz + 1) return false;
  return true;
}

// Amanatides & Woo voxel traversal.
function raycastVoxel(origin, dir, maxDist) {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);

  const stepX = dir.x > 0 ? 1 : dir.x < 0 ? -1 : 0;
  const stepY = dir.y > 0 ? 1 : dir.y < 0 ? -1 : 0;
  const stepZ = dir.z > 0 ? 1 : dir.z < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dir.x) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dir.y) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dir.z) : Infinity;

  const nextBoundary = (o, step, coord) =>
    step > 0 ? coord + 1 - o : step < 0 ? o - coord : Infinity;

  let tMaxX = nextBoundary(origin.x, stepX, x) * tDeltaX;
  let tMaxY = nextBoundary(origin.y, stepY, y) * tDeltaY;
  let tMaxZ = nextBoundary(origin.z, stepZ, z) * tDeltaZ;

  let faceNX = 0,
    faceNY = 0,
    faceNZ = 0;

  let t = 0;
  while (t <= maxDist) {
    if (world.inBounds(x, y, z) && isSolid(world.getBlock(x, y, z))) {
      return { x, y, z, nx: faceNX, ny: faceNY, nz: faceNZ };
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        faceNX = -stepX;
        faceNY = 0;
        faceNZ = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        faceNX = 0;
        faceNY = 0;
        faceNZ = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        faceNX = 0;
        faceNY = -stepY;
        faceNZ = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        faceNX = 0;
        faceNY = 0;
        faceNZ = -stepZ;
      }
    }
  }
  return null;
}

function updateSelection() {
  const dir = player.getLookDirection(new THREE.Vector3());
  const origin = camera.position.clone();
  const hit = raycastVoxel(origin, dir, REACH);
  if (hit) {
    selBox.visible = true;
    selBox.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
  } else {
    selBox.visible = false;
  }
}

// ---- Render loop ----
window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const clock = new THREE.Clock();
let frameCount = 0;
let fpsTimer = 0;
let fps = 0;

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  player.update(dt);
  updateSelection();

  renderer.render(scene, camera);

  frameCount++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    fps = Math.round(frameCount / fpsTimer);
    frameCount = 0;
    fpsTimer = 0;
    fpsEl.textContent = `FPS: ${fps}`;
    const p = player.position;
    coordsEl.textContent = `XYZ: ${p.x.toFixed(1)} ${p.y.toFixed(
      1
    )} ${p.z.toFixed(1)}  •  Block: ${BLOCK_NAMES[HOTBAR_BLOCKS[hotbarIndex]]}`;
  }

  requestAnimationFrame(animate);
}

animate();

// Expose for debugging in the browser console.
window.__game = { scene, camera, renderer, world, player };
