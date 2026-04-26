"""Playwright-based smoke test for Devincraft.

Attaches to the existing Chrome on port 29229, navigates to the game, waits
for Three.js to initialize, and checks that the world is rendered without
console errors. Also takes a few screenshots we can attach to the PR.
"""

import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "screenshots"
OUT.mkdir(exist_ok=True)


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp("http://localhost:29229")
        ctx = browser.contexts[0]
        page = None
        for pg in ctx.pages:
            if "localhost:8000" in pg.url:
                page = pg
                break
        if page is None:
            page = ctx.new_page()
        page.goto("http://localhost:8000", wait_until="load")

        errors: list[str] = []
        page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
        page.on(
            "console",
            lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
            if msg.type in ("error",)
            else None,
        )

        page.wait_for_function("window.__game && window.__game.world", timeout=15000)
        time.sleep(2)  # let the world mesh build

        page.screenshot(path=str(OUT / "01_menu.png"))

        # Enable player without pointer lock so we can test movement/physics.
        page.evaluate(
            """() => {
                const g = window.__game;
                g.player.enabled = true;
                document.getElementById('menu').classList.add('hidden');
            }"""
        )
        time.sleep(0.5)

        # Tilt the camera a bit downward so the first screenshot has terrain.
        page.evaluate("() => { window.__game.player.pitch = -0.35; }")

        # Let a few frames tick.
        time.sleep(1)
        page.screenshot(path=str(OUT / "02_world.png"))

        # Teleport above ground and look around to catch a nice vista.
        info = page.evaluate(
            """() => {
                const g = window.__game;
                const w = g.world;
                // Find a grass spawn in a 40x40 area around center with open
                // space above (no tree).
                const cx = Math.floor(w.sx / 2);
                const cz = Math.floor(w.sz / 2);
                let best = null;
                for (let dz = -20; dz <= 20; dz++) {
                    for (let dx = -20; dx <= 20; dx++) {
                        const x = cx + dx;
                        const z = cz + dz;
                        const h = w.findSurfaceY(x, z);
                        const top = w.getBlock(x, h, z);
                        if (top !== 1 /* grass */) continue;
                        if (w.getBlock(x, h + 1, z) !== 0) continue;
                        if (w.getBlock(x, h + 2, z) !== 0) continue;
                        best = { x, h, z };
                        if (Math.abs(dx) < 3 && Math.abs(dz) < 3) {
                            dz = dx = 99; break;
                        }
                    }
                }
                if (best) {
                    g.player.position.set(best.x + 0.5, best.h + 2, best.z + 0.5);
                    g.player.velocity.set(0, 0, 0);
                }
                g.player.yaw = Math.PI / 4;
                g.player.pitch = -0.25;
                return { spawn: best, size: [w.sx, w.sy, w.sz] };
            }"""
        )
        print("spawn info:", info)
        time.sleep(1)
        page.screenshot(path=str(OUT / "03_spawn.png"))

        # Place a tower of blocks at the camera's feet so we can verify
        # block placement works.
        tower_result = page.evaluate(
            """() => {
                const g = window.__game;
                const w = g.world;
                const px = Math.floor(g.player.position.x);
                const py = Math.floor(g.player.position.y);
                const pz = Math.floor(g.player.position.z);
                const placed = [];
                const types = [2, 3, 4, 5, 7, 8]; // dirt, stone, sand, wood, planks, brick
                for (let i = 0; i < types.length; i++) {
                    const bx = px + 3;
                    const by = py + i;
                    const bz = pz;
                    w.setBlock(bx, by, bz, types[i]);
                    placed.push([bx, by, bz, types[i]]);
                }
                w.flushDirtyChunks();
                return placed;
            }"""
        )
        print("tower placed:", tower_result)
        time.sleep(1)
        page.evaluate("() => { window.__game.player.yaw = Math.PI; }")
        time.sleep(0.5)
        page.screenshot(path=str(OUT / "04_tower.png"))

        # Test break block: remove the grass block under the player.
        break_result = page.evaluate(
            """() => {
                const g = window.__game;
                const w = g.world;
                const px = Math.floor(g.player.position.x);
                const pz = Math.floor(g.player.position.z);
                const top = w.findSurfaceY(px + 2, pz + 2);
                const before = w.getBlock(px + 2, top, pz + 2);
                w.setBlock(px + 2, top, pz + 2, 0);
                w.flushDirtyChunks();
                return { top, before, after: w.getBlock(px + 2, top, pz + 2) };
            }"""
        )
        print("break result:", break_result)
        time.sleep(1)
        page.screenshot(path=str(OUT / "05_break.png"))

        # Fly high and look down for a nice overview.
        page.evaluate(
            """() => {
                const g = window.__game;
                g.player.flying = true;
                g.player.position.y = g.world.sy - 4;
                g.player.pitch = -1.0;
            }"""
        )
        time.sleep(1.5)
        page.screenshot(path=str(OUT / "06_overview.png"))

        # Fetch FPS and coords after a short run.
        stats = page.evaluate(
            """() => ({
                fps: document.getElementById('fps').textContent,
                coords: document.getElementById('coords').textContent,
                chunks: window.__game.world.chunkMeshes.filter(m => m).length,
                hotbar: Array.from(document.querySelectorAll('#hotbar .slot')).length,
            })"""
        )
        print("stats:", stats)

        if errors:
            print("errors:", errors, file=sys.stderr)
            return 1

        print("ok")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
