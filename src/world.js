// Voxel world: storage, terrain generation, and chunked mesh building.

import * as THREE from "three";
import { Noise } from "./noise.js";
import { BLOCK, BLOCK_FACES, isSolid, tileUV } from "./blocks.js";

export const WORLD = {
  SX: 96, // world size X (blocks)
  SY: 48, // world height Y
  SZ: 96, // world size Z
  CHUNK: 16, // chunk size in X and Z
  SEA: 18, // sand level / beach top
};

// Face definitions: for each face [0..5] we give:
// - direction index (offsets)
// - 4 corner positions (relative to block origin) in CCW order when viewed from
//   outside so normals point outward with default winding.
// - normal
// Each face lists its 4 corners in CCW order (viewed from outside) together
// with per-corner UVs in tile-local space (0..1). That keeps textures upright
// regardless of which face we're drawing.
const FACES = [
  // +Y (top). Looking down from above: U = X, V = Z.
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1, 0, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 0, 1, 0],
      [0, 1, 0, 0, 0],
    ],
    normal: [0, 1, 0],
  },
  // -Y (bottom). Looking up from below.
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0, 0, 0],
      [1, 0, 0, 1, 0],
      [1, 0, 1, 1, 1],
      [0, 0, 1, 0, 1],
    ],
    normal: [0, -1, 0],
  },
  // +X (east): V = Y (up), U = -Z.
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1, 0, 0],
      [1, 0, 0, 1, 0],
      [1, 1, 0, 1, 1],
      [1, 1, 1, 0, 1],
    ],
    normal: [1, 0, 0],
  },
  // -X (west): V = Y, U = +Z.
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0, 0, 0],
      [0, 0, 1, 1, 0],
      [0, 1, 1, 1, 1],
      [0, 1, 0, 0, 1],
    ],
    normal: [-1, 0, 0],
  },
  // +Z (south): V = Y, U = +X.
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1, 0, 0],
      [1, 0, 1, 1, 0],
      [1, 1, 1, 1, 1],
      [0, 1, 1, 0, 1],
    ],
    normal: [0, 0, 1],
  },
  // -Z (north): V = Y, U = -X.
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0, 0, 0],
      [0, 0, 0, 1, 0],
      [0, 1, 0, 1, 1],
      [1, 1, 0, 0, 1],
    ],
    normal: [0, 0, -1],
  },
];

// Face index mapping to BLOCK_FACES entry order [top, bottom, +x, -x, +z, -z].
const FACE_TO_TILE_INDEX = [0, 1, 2, 3, 4, 5];

// Per-face brightness multiplier to fake directional sun lighting. Top is
// fully lit, sides somewhat dimmer, bottom dimmest. Matches the classic
// Minecraft block shading.
const FACE_BRIGHTNESS = [
  1.0, // +Y top
  0.55, // -Y bottom
  0.82, // +X
  0.82, // -X
  0.7, // +Z
  0.7, // -Z
];

export class World {
  constructor(seed = 1337) {
    this.noise = new Noise(seed);
    this.noise2 = new Noise(seed ^ 0xdeadbeef);
    this.sx = WORLD.SX;
    this.sy = WORLD.SY;
    this.sz = WORLD.SZ;
    this.blocks = new Uint8Array(this.sx * this.sy * this.sz);
    this.heightMap = new Int16Array(this.sx * this.sz);

    this.chunkSize = WORLD.CHUNK;
    this.chunksX = Math.ceil(this.sx / this.chunkSize);
    this.chunksZ = Math.ceil(this.sz / this.chunkSize);
    this.chunkMeshes = new Array(this.chunksX * this.chunksZ).fill(null);

    this.group = new THREE.Group();
    this.group.name = "World";

    this.material = null; // set by main
    this.dirtyChunks = new Set();

    this.generateTerrain();
  }

  idx(x, y, z) {
    return (y * this.sz + z) * this.sx + x;
  }

  inBounds(x, y, z) {
    return (
      x >= 0 &&
      x < this.sx &&
      y >= 0 &&
      y < this.sy &&
      z >= 0 &&
      z < this.sz
    );
  }

  getBlock(x, y, z) {
    if (!this.inBounds(x, y, z)) return BLOCK.AIR;
    return this.blocks[this.idx(x, y, z)];
  }

  setBlock(x, y, z, id, markDirty = true) {
    if (!this.inBounds(x, y, z)) return;
    this.blocks[this.idx(x, y, z)] = id;
    if (markDirty) {
      this.markChunkDirty(x, z);
      // Neighboring chunks may need updates if we touched their border.
      if (x % this.chunkSize === 0) this.markChunkDirty(x - 1, z);
      if ((x + 1) % this.chunkSize === 0) this.markChunkDirty(x + 1, z);
      if (z % this.chunkSize === 0) this.markChunkDirty(x, z - 1);
      if ((z + 1) % this.chunkSize === 0) this.markChunkDirty(x, z + 1);
    }
  }

  chunkKey(cx, cz) {
    return cz * this.chunksX + cx;
  }

  markChunkDirty(x, z) {
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    if (cx < 0 || cx >= this.chunksX || cz < 0 || cz >= this.chunksZ) return;
    this.dirtyChunks.add(this.chunkKey(cx, cz));
  }

  generateTerrain() {
    const { sx, sy, sz } = this;
    const scale = 0.035;
    const hillScale = 0.012;

    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        // Two-octave heightmap: broad hills + fine detail.
        const h1 = this.noise.octave2(x * scale, z * scale, 4, 0.55);
        const h2 = this.noise2.octave2(x * hillScale, z * hillScale, 2, 0.5);
        // Map to [0, 1].
        const combined = (h1 * 0.65 + h2 * 0.5) * 0.5 + 0.5;
        const h = Math.floor(combined * (sy * 0.55)) + Math.floor(sy * 0.25);
        this.heightMap[z * sx + x] = h;

        for (let y = 0; y <= h; y++) {
          let id;
          if (y === h) {
            if (h <= WORLD.SEA) id = BLOCK.SAND;
            else id = BLOCK.GRASS;
          } else if (y > h - 4) {
            if (h <= WORLD.SEA) id = BLOCK.SAND;
            else id = BLOCK.DIRT;
          } else {
            id = BLOCK.STONE;
          }
          this.blocks[this.idx(x, y, z)] = id;
        }
      }
    }

    // Sprinkle some trees on grass tops.
    const treeRng = (a, b) => {
      let s = (a * 73856093) ^ (b * 19349663);
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0xffffffff;
    };

    for (let z = 2; z < sz - 2; z++) {
      for (let x = 2; x < sx - 2; x++) {
        const h = this.heightMap[z * sx + x];
        if (h <= WORLD.SEA) continue;
        if (h >= sy - 8) continue;
        const top = this.getBlock(x, h, z);
        if (top !== BLOCK.GRASS) continue;
        if (treeRng(x, z) > 0.018) continue;

        this.plantTree(x, h + 1, z, treeRng(x + 17, z + 31));
      }
    }

    // Initial mesh build for all chunks.
    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        this.dirtyChunks.add(this.chunkKey(cx, cz));
      }
    }
  }

  plantTree(x, y, z, variance) {
    const trunkHeight = 4 + Math.floor(variance * 3);
    for (let i = 0; i < trunkHeight; i++) {
      this.blocks[this.idx(x, y + i, z)] = BLOCK.WOOD;
    }
    // Leaves: a small blob around the top.
    const topY = y + trunkHeight - 1;
    for (let dy = -2; dy <= 2; dy++) {
      const yy = topY + dy;
      if (yy < 0 || yy >= this.sy) continue;
      const radius = dy <= -1 ? 2 : dy === 0 ? 2 : 1;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) === radius && Math.abs(dz) === radius) continue;
          if (dx === 0 && dz === 0 && dy < 1) continue;
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nx >= this.sx || nz < 0 || nz >= this.sz) continue;
          if (this.blocks[this.idx(nx, yy, nz)] === BLOCK.AIR) {
            this.blocks[this.idx(nx, yy, nz)] = BLOCK.LEAVES;
          }
        }
      }
    }
    // A leaf on very top.
    if (topY + 1 < this.sy) {
      this.blocks[this.idx(x, topY + 1, z)] = BLOCK.LEAVES;
    }
  }

  setMaterial(material) {
    this.material = material;
  }

  // Build (or rebuild) the mesh for a single chunk.
  buildChunkMesh(cx, cz) {
    const key = this.chunkKey(cx, cz);
    const x0 = cx * this.chunkSize;
    const z0 = cz * this.chunkSize;
    const x1 = Math.min(this.sx, x0 + this.chunkSize);
    const z1 = Math.min(this.sz, z0 + this.chunkSize);

    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    const colors = [];

    let vertexCount = 0;

    for (let y = 0; y < this.sy; y++) {
      for (let z = z0; z < z1; z++) {
        for (let x = x0; x < x1; x++) {
          const id = this.blocks[this.idx(x, y, z)];
          if (id === BLOCK.AIR) continue;

          const faces = BLOCK_FACES[id];
          if (!faces) continue;

          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];
            const neighbor = this.getBlock(nx, ny, nz);
            // Skip face if neighbor is solid (hidden).
            // Treat leaves as non-occluding for a bit of detail at edges —
            // but for simplicity and perf we treat them as solid here so
            // interior leaves are culled.
            if (isSolid(neighbor)) continue;

            const tile = faces[FACE_TO_TILE_INDEX[f]];
            const [u0, v0, u1, v1] = tileUV(tile);

            const faceBrightness = FACE_BRIGHTNESS[f];
            for (let v = 0; v < 4; v++) {
              const cpos = face.corners[v];
              positions.push(x + cpos[0], y + cpos[1], z + cpos[2]);
              normals.push(face.normal[0], face.normal[1], face.normal[2]);

              // Per-corner UV maps to atlas tile rect.
              const uu = u0 + (u1 - u0) * cpos[3];
              const vv = v0 + (v1 - v0) * cpos[4];
              uvs.push(uu, vv);

              // Baked vertex color = face brightness * corner AO.
              const ao = this.computeAO(x, y, z, face, cpos);
              const shade = faceBrightness * ao;
              colors.push(shade, shade, shade);
            }

            indices.push(
              vertexCount,
              vertexCount + 1,
              vertexCount + 2,
              vertexCount,
              vertexCount + 2,
              vertexCount + 3
            );
            vertexCount += 4;
          }
        }
      }
    }

    // Dispose old mesh.
    const old = this.chunkMeshes[key];
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
    }

    if (positions.length === 0) {
      this.chunkMeshes[key] = null;
      return;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = `chunk_${cx}_${cz}`;
    mesh.frustumCulled = true;
    this.group.add(mesh);
    this.chunkMeshes[key] = mesh;
  }

  computeAO(x, y, z, face, cpos) {
    // cpos is a corner [0|1, 0|1, 0|1] offset. The "outside" is in the face
    // normal direction. We check the two edge blocks and one corner block on
    // the outside side of this vertex.
    const n = face.normal;

    // The two tangent axes of this face are the axes not matching the normal.
    const axes = [0, 1, 2].filter((a) => n[a] === 0);

    // For this vertex, determine on which side of each tangent axis it lies.
    // cpos[axis] is 0 or 1; convert to -1 or +1 relative to the block center.
    const s = axes.map((a) => (cpos[a] === 1 ? 1 : -1));

    const offsets = [
      // side 1
      [
        n[0] + (axes[0] === 0 ? s[0] : 0),
        n[1] + (axes[0] === 1 ? s[0] : 0),
        n[2] + (axes[0] === 2 ? s[0] : 0),
      ],
      // side 2
      [
        n[0] + (axes[1] === 0 ? s[1] : 0),
        n[1] + (axes[1] === 1 ? s[1] : 0),
        n[2] + (axes[1] === 2 ? s[1] : 0),
      ],
      // corner
      [
        n[0] + (axes[0] === 0 ? s[0] : 0) + (axes[1] === 0 ? s[1] : 0),
        n[1] + (axes[0] === 1 ? s[0] : 0) + (axes[1] === 1 ? s[1] : 0),
        n[2] + (axes[0] === 2 ? s[0] : 0) + (axes[1] === 2 ? s[1] : 0),
      ],
    ];

    let occluders = 0;
    for (const o of offsets) {
      if (isSolid(this.getBlock(x + o[0], y + o[1], z + o[2]))) occluders++;
    }
    // Smooth falloff. 1.0 = no occlusion, ~0.55 = deeply occluded.
    return 1 - occluders * 0.15;
  }

  flushDirtyChunks() {
    if (this.dirtyChunks.size === 0) return;
    for (const key of this.dirtyChunks) {
      const cx = key % this.chunksX;
      const cz = Math.floor(key / this.chunksX);
      this.buildChunkMesh(cx, cz);
    }
    this.dirtyChunks.clear();
  }

  findSurfaceY(x, z) {
    for (let y = this.sy - 1; y >= 0; y--) {
      if (isSolid(this.getBlock(x, y, z))) return y;
    }
    return 0;
  }
}
