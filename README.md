# Devincraft — a tiny 3D Minecraft clone

A browser-based 3D Minecraft-style sandbox built with vanilla JavaScript +
[Three.js](https://threejs.org/). No build step required — just open
`index.html` in any modern browser that supports ES modules and import maps
(Chrome, Firefox, Safari, Edge).

## Features

- Procedurally generated voxel world (Perlin noise terrain with hills, beaches,
  grass, dirt, stone, and scattered trees)
- First-person controls with mouse look, AABB collisions, gravity and jumping
- Double-tap **Space** to toggle creative fly mode
- Place and break blocks with a voxel raycast (Amanatides & Woo DDA)
- 8-slot hotbar with procedural block icons: grass, dirt, stone, sand, wood,
  leaves, planks, brick
- Procedural texture atlas drawn into a canvas at runtime — no external assets
- Per-vertex ambient occlusion for a nicer voxel look
- Chunked mesh building: only dirty chunks rebuild when blocks change
- Sky, hemisphere lighting, fog

## Controls

| Key                    | Action                         |
| ---------------------- | ------------------------------ |
| `W` `A` `S` `D`        | Move                           |
| `Space`                | Jump / fly up (double-tap fly) |
| `Shift`                | Sprint / fly down              |
| Mouse                  | Look                           |
| Left click             | Break block                    |
| Right click            | Place block                    |
| `1` – `8`              | Select hotbar slot             |
| Scroll wheel           | Cycle hotbar                   |
| `Esc`                  | Release mouse                  |

## Running locally

Because the code uses ES modules, you need to serve the files over HTTP rather
than opening `index.html` from `file://`. Any static file server works:

```bash
# Python 3
python3 -m http.server 8000
# or Node
npx serve .
```

Then open <http://localhost:8000>.

## Project layout

```
.
├── index.html        # Page, crosshair, hotbar, menu, Three.js importmap
├── style.css         # HUD styles
└── src/
    ├── main.js       # Entry point: renderer, scene, game loop, raycasting
    ├── world.js      # Voxel storage, terrain gen, chunk meshes, AO
    ├── player.js     # FPS controls, physics, AABB collisions
    ├── blocks.js     # Block defs + procedural texture atlas
    └── noise.js      # Seeded Perlin noise (2D + 3D)
```

## Notes

- The world is a finite 96 × 48 × 96 voxel grid. Chunks are 16 × 48 × 16; only
  dirty chunks rebuild when you place or break blocks, so edits are cheap.
- Textures are drawn into a 128×128 atlas using `CanvasRenderingContext2D` and
  uploaded as a nearest-filtered `CanvasTexture`. UVs are inset by half a pixel
  to avoid bleeding.
- No external textures or audio are loaded, so the game works fully offline
  once the Three.js module is cached.
