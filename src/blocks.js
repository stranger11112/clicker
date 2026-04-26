// Block type definitions and the procedural texture atlas.
// Atlas layout: 4 columns x 4 rows of 32x32 tiles => 128x128 texture.

import * as THREE from "three";

export const BLOCK = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WOOD: 5,
  LEAVES: 6,
  PLANKS: 7,
  BRICK: 8,
  WATER: 9,
};

// Tile indices into the 4x4 atlas (tx, ty).
const TILES = {
  GRASS_TOP: [0, 0],
  GRASS_SIDE: [1, 0],
  DIRT: [2, 0],
  STONE: [3, 0],
  SAND: [0, 1],
  WOOD_TOP: [1, 1],
  WOOD_SIDE: [2, 1],
  LEAVES: [3, 1],
  PLANKS: [0, 2],
  BRICK: [1, 2],
  WATER: [2, 2],
};

// For each block: [top, bottom, posX, negX, posZ, negZ] tile coordinates.
export const BLOCK_FACES = {
  [BLOCK.GRASS]: [
    TILES.GRASS_TOP,
    TILES.DIRT,
    TILES.GRASS_SIDE,
    TILES.GRASS_SIDE,
    TILES.GRASS_SIDE,
    TILES.GRASS_SIDE,
  ],
  [BLOCK.DIRT]: Array(6).fill(TILES.DIRT),
  [BLOCK.STONE]: Array(6).fill(TILES.STONE),
  [BLOCK.SAND]: Array(6).fill(TILES.SAND),
  [BLOCK.WOOD]: [
    TILES.WOOD_TOP,
    TILES.WOOD_TOP,
    TILES.WOOD_SIDE,
    TILES.WOOD_SIDE,
    TILES.WOOD_SIDE,
    TILES.WOOD_SIDE,
  ],
  [BLOCK.LEAVES]: Array(6).fill(TILES.LEAVES),
  [BLOCK.PLANKS]: Array(6).fill(TILES.PLANKS),
  [BLOCK.BRICK]: Array(6).fill(TILES.BRICK),
  [BLOCK.WATER]: Array(6).fill(TILES.WATER),
};

export const BLOCK_NAMES = {
  [BLOCK.GRASS]: "Grass",
  [BLOCK.DIRT]: "Dirt",
  [BLOCK.STONE]: "Stone",
  [BLOCK.SAND]: "Sand",
  [BLOCK.WOOD]: "Wood",
  [BLOCK.LEAVES]: "Leaves",
  [BLOCK.PLANKS]: "Planks",
  [BLOCK.BRICK]: "Brick",
};

export const SOLID_BLOCKS = new Set([
  BLOCK.GRASS,
  BLOCK.DIRT,
  BLOCK.STONE,
  BLOCK.SAND,
  BLOCK.WOOD,
  BLOCK.LEAVES,
  BLOCK.PLANKS,
  BLOCK.BRICK,
]);

export function isSolid(id) {
  return SOLID_BLOCKS.has(id);
}

const TILE_SIZE = 32;
const ATLAS_COLS = 4;
const ATLAS_ROWS = 4;
const ATLAS_W = TILE_SIZE * ATLAS_COLS;
const ATLAS_H = TILE_SIZE * ATLAS_ROWS;

// Deterministic per-pixel noise generator for texture detail.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function drawTile(ctx, tx, ty, drawFn) {
  ctx.save();
  ctx.translate(tx * TILE_SIZE, ty * TILE_SIZE);
  drawFn(ctx);
  ctx.restore();
}

function fillNoise(ctx, baseRgb, variance, seed) {
  // NB: we intentionally use fillRect per-pixel here rather than
  // putImageData because putImageData ignores the current transform, which
  // would clobber other tiles when the atlas context is translated.
  const r = rng(seed);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const n = (r() - 0.5) * variance;
      const cr = Math.max(0, Math.min(255, Math.round(baseRgb[0] + n)));
      const cg = Math.max(0, Math.min(255, Math.round(baseRgb[1] + n)));
      const cb = Math.max(0, Math.min(255, Math.round(baseRgb[2] + n)));
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function darken(rgb, amount) {
  return [
    Math.max(0, rgb[0] - amount),
    Math.max(0, rgb[1] - amount),
    Math.max(0, rgb[2] - amount),
  ];
}

export function buildAtlasTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext("2d");

  // GRASS TOP — bright green with patchy darker spots.
  drawTile(ctx, ...TILES.GRASS_TOP, (c) => {
    fillNoise(c, [95, 170, 55], 30, 11);
    c.fillStyle = "rgba(60, 120, 40, 0.45)";
    const r = rng(23);
    for (let i = 0; i < 14; i++) {
      c.fillRect(Math.floor(r() * 32), Math.floor(r() * 32), 2, 2);
    }
  });

  // GRASS SIDE — dirt with a green grass strip on top.
  drawTile(ctx, ...TILES.GRASS_SIDE, (c) => {
    fillNoise(c, [134, 96, 67], 25, 31);
    // Green top strip, drawn with per-pixel fillRect so it respects the
    // atlas translate.
    const r = rng(41);
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 32; x++) {
        const jitter = (r() - 0.5) * 30;
        const gr = Math.max(0, Math.round(95 + jitter));
        const gg = Math.max(0, Math.round(170 + jitter));
        const gb = Math.max(0, Math.round(55 + jitter));
        c.fillStyle = `rgb(${gr},${gg},${gb})`;
        c.fillRect(x, y, 1, 1);
      }
    }
    // Random drips just below the grass line.
    c.fillStyle = "#5a9a3a";
    for (let i = 0; i < 12; i++) {
      const x = Math.floor(r() * 32);
      const len = 1 + Math.floor(r() * 3);
      c.fillRect(x, 6, 1, len);
    }
  });

  // DIRT — brown with darker specks.
  drawTile(ctx, ...TILES.DIRT, (c) => {
    fillNoise(c, [134, 96, 67], 28, 53);
    const r = rng(59);
    c.fillStyle = "rgba(75, 50, 30, 0.55)";
    for (let i = 0; i < 30; i++) {
      c.fillRect(Math.floor(r() * 32), Math.floor(r() * 32), 2, 1);
    }
  });

  // STONE — gray with cracks.
  drawTile(ctx, ...TILES.STONE, (c) => {
    fillNoise(c, [130, 130, 130], 30, 67);
    const r = rng(71);
    c.strokeStyle = "rgba(80, 80, 80, 0.6)";
    c.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(r() * 32, r() * 32);
      for (let j = 0; j < 3; j++) c.lineTo(r() * 32, r() * 32);
      c.stroke();
    }
  });

  // SAND — light yellow with fine noise.
  drawTile(ctx, ...TILES.SAND, (c) => {
    fillNoise(c, [220, 205, 140], 18, 83);
  });

  // WOOD TOP — concentric rings.
  drawTile(ctx, ...TILES.WOOD_TOP, (c) => {
    fillNoise(c, [120, 85, 50], 18, 97);
    c.strokeStyle = "rgba(75, 50, 25, 0.7)";
    c.lineWidth = 1;
    for (let r2 = 3; r2 < 20; r2 += 3) {
      c.beginPath();
      c.arc(16, 16, r2, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = "#4a321a";
    c.fillRect(15, 15, 2, 2);
  });

  // WOOD SIDE — vertical bark.
  drawTile(ctx, ...TILES.WOOD_SIDE, (c) => {
    fillNoise(c, [110, 75, 45], 20, 103);
    c.strokeStyle = "rgba(70, 45, 22, 0.65)";
    const r = rng(109);
    for (let x = 0; x < 32; x += 2) {
      if (r() < 0.45) continue;
      c.beginPath();
      c.moveTo(x + 0.5, 0);
      c.lineTo(x + 0.5, 32);
      c.stroke();
    }
  });

  // LEAVES — dark green with lighter highlights and transparency-like holes.
  drawTile(ctx, ...TILES.LEAVES, (c) => {
    fillNoise(c, [45, 110, 40], 40, 127);
    const r = rng(131);
    c.fillStyle = "rgba(30, 80, 25, 0.7)";
    for (let i = 0; i < 20; i++) {
      c.fillRect(Math.floor(r() * 32), Math.floor(r() * 32), 2, 2);
    }
    c.fillStyle = "rgba(120, 180, 80, 0.45)";
    for (let i = 0; i < 15; i++) {
      c.fillRect(Math.floor(r() * 32), Math.floor(r() * 32), 1, 1);
    }
  });

  // PLANKS — horizontal wood planks.
  drawTile(ctx, ...TILES.PLANKS, (c) => {
    fillNoise(c, [175, 130, 75], 22, 149);
    c.strokeStyle = "rgba(90, 60, 30, 0.85)";
    c.lineWidth = 1;
    for (let y = 0; y <= 32; y += 8) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(32, y + 0.5);
      c.stroke();
    }
    // Vertical joins, offset per row.
    const r = rng(151);
    for (let row = 0; row < 4; row++) {
      const ox = Math.floor(r() * 24);
      c.beginPath();
      c.moveTo(ox + 0.5, row * 8);
      c.lineTo(ox + 0.5, row * 8 + 8);
      c.stroke();
    }
  });

  // BRICK — red brick pattern.
  drawTile(ctx, ...TILES.BRICK, (c) => {
    fillNoise(c, [165, 60, 45], 20, 163);
    c.strokeStyle = "rgba(40, 25, 20, 0.85)";
    c.lineWidth = 1;
    for (let y = 0; y <= 32; y += 8) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(32, y + 0.5);
      c.stroke();
    }
    for (let row = 0; row < 4; row++) {
      const offset = row % 2 === 0 ? 0 : 8;
      for (let x = offset; x <= 32; x += 16) {
        c.beginPath();
        c.moveTo(x + 0.5, row * 8);
        c.lineTo(x + 0.5, row * 8 + 8);
        c.stroke();
      }
    }
  });

  // WATER — blue with subtle waves (unused for now but kept in atlas).
  drawTile(ctx, ...TILES.WATER, (c) => {
    fillNoise(c, [60, 110, 200], 16, 181);
    c.strokeStyle = "rgba(200, 220, 255, 0.35)";
    for (let y = 4; y < 32; y += 8) {
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= 32; x += 4) c.lineTo(x, y + (x % 8 === 0 ? 1 : -1));
      c.stroke();
    }
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return { texture, canvas };
}

// Compute UV rectangle (u0, v0, u1, v1) for a tile. Slightly inset to avoid
// bleeding between atlas tiles.
export function tileUV([tx, ty]) {
  const inset = 0.5 / ATLAS_W;
  const u0 = (tx * TILE_SIZE) / ATLAS_W + inset;
  const u1 = ((tx + 1) * TILE_SIZE) / ATLAS_W - inset;
  // Canvas Y is top-down; WebGL UV is bottom-up. Flip.
  const v1 = 1 - (ty * TILE_SIZE) / ATLAS_H - inset;
  const v0 = 1 - ((ty + 1) * TILE_SIZE) / ATLAS_H + inset;
  return [u0, v0, u1, v1];
}

// Draw one block's hotbar preview onto a small canvas (isometric-ish).
export function drawBlockIcon(canvas, blockId, atlasCanvas) {
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (blockId === BLOCK.AIR) return;

  const faces = BLOCK_FACES[blockId];
  if (!faces) return;
  const [topTile, , rightTile, , , frontTile] = faces;

  const cx = w / 2;
  const cy = h / 2;
  const s = Math.min(w, h) * 0.42;

  const iso = (x, y, z) => [cx + (x - z) * s, cy + ((x + z) * s) / 2 - y * s];

  const drawFace = (tile, p0, p1, p2, p3, shade) => {
    const [tx, ty] = tile;
    const sx = tx * TILE_SIZE;
    const sy = ty * TILE_SIZE;

    // Rough parallelogram blit: fill with an average-ish color from the tile.
    // We sample a few pixels to approximate the tile color.
    const tileCtx = atlasCanvas.getContext("2d");
    const data = tileCtx.getImageData(sx, sy, TILE_SIZE, TILE_SIZE).data;
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
    r = Math.round((r / n) * shade);
    g = Math.round((g / n) * shade);
    b = Math.round((b / n) * shade);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.moveTo(...p0);
    ctx.lineTo(...p1);
    ctx.lineTo(...p2);
    ctx.lineTo(...p3);
    ctx.closePath();
    ctx.fill();

    // Add some pixel speckle from the tile for detail.
    const r2 = rng(tx * 31 + ty * 7 + blockId * 13);
    for (let i = 0; i < 14; i++) {
      const u = r2();
      const v = r2();
      const px = p0[0] + (p1[0] - p0[0]) * u + (p3[0] - p0[0]) * v;
      const py = p0[1] + (p1[1] - p0[1]) * u + (p3[1] - p0[1]) * v;
      const sampleIdx =
        (Math.floor(v * TILE_SIZE) * TILE_SIZE + Math.floor(u * TILE_SIZE)) * 4;
      ctx.fillStyle = `rgba(${Math.round(data[sampleIdx] * shade)},${Math.round(
        data[sampleIdx + 1] * shade
      )},${Math.round(data[sampleIdx + 2] * shade)},0.85)`;
      ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
    }

    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(...p0);
    ctx.lineTo(...p1);
    ctx.lineTo(...p2);
    ctx.lineTo(...p3);
    ctx.closePath();
    ctx.stroke();
  };

  // Cube corners.
  const v000 = iso(-0.5, -0.5, -0.5);
  const v100 = iso(0.5, -0.5, -0.5);
  const v110 = iso(0.5, 0.5, -0.5);
  const v010 = iso(-0.5, 0.5, -0.5);
  const v001 = iso(-0.5, -0.5, 0.5);
  const v101 = iso(0.5, -0.5, 0.5);
  const v111 = iso(0.5, 0.5, 0.5);
  const v011 = iso(-0.5, 0.5, 0.5);

  // Top face.
  drawFace(topTile, v010, v110, v111, v011, 1.0);
  // Right face (+x).
  drawFace(rightTile, v100, v110, v111, v101, 0.85);
  // Front face (+z).
  drawFace(frontTile, v001, v101, v111, v011, 0.7);
}
