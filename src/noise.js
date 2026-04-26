// Classic Perlin noise, 2D & 3D, with seeded permutation table.
// Based on Ken Perlin's reference implementation (Improved Noise, 2002).

export class Noise {
  constructor(seed = 1337) {
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;

    // Linear congruential RNG for deterministic shuffling.
    let s = seed >>> 0;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0xffffffff;
    };

    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }

    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  static fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  static lerp(a, b, t) {
    return a + t * (b - a);
  }

  static grad2(hash, x, y) {
    const h = hash & 7;
    const u = h < 4 ? x : y;
    const v = h < 4 ? y : x;
    return ((h & 1) ? -u : u) + ((h & 2) ? -2 * v : 2 * v);
  }

  static grad3(hash, x, y, z) {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  }

  perlin2(x, y) {
    const p = this.perm;
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = Noise.fade(xf);
    const v = Noise.fade(yf);

    const aa = p[p[xi] + yi];
    const ab = p[p[xi] + yi + 1];
    const ba = p[p[xi + 1] + yi];
    const bb = p[p[xi + 1] + yi + 1];

    const x1 = Noise.lerp(
      Noise.grad2(aa, xf, yf),
      Noise.grad2(ba, xf - 1, yf),
      u
    );
    const x2 = Noise.lerp(
      Noise.grad2(ab, xf, yf - 1),
      Noise.grad2(bb, xf - 1, yf - 1),
      u
    );
    return Noise.lerp(x1, x2, v);
  }

  perlin3(x, y, z) {
    const p = this.perm;
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const zi = Math.floor(z) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const zf = z - Math.floor(z);
    const u = Noise.fade(xf);
    const v = Noise.fade(yf);
    const w = Noise.fade(zf);

    const A = p[xi] + yi;
    const AA = p[A] + zi;
    const AB = p[A + 1] + zi;
    const B = p[xi + 1] + yi;
    const BA = p[B] + zi;
    const BB = p[B + 1] + zi;

    return Noise.lerp(
      Noise.lerp(
        Noise.lerp(
          Noise.grad3(p[AA], xf, yf, zf),
          Noise.grad3(p[BA], xf - 1, yf, zf),
          u
        ),
        Noise.lerp(
          Noise.grad3(p[AB], xf, yf - 1, zf),
          Noise.grad3(p[BB], xf - 1, yf - 1, zf),
          u
        ),
        v
      ),
      Noise.lerp(
        Noise.lerp(
          Noise.grad3(p[AA + 1], xf, yf, zf - 1),
          Noise.grad3(p[BA + 1], xf - 1, yf, zf - 1),
          u
        ),
        Noise.lerp(
          Noise.grad3(p[AB + 1], xf, yf - 1, zf - 1),
          Noise.grad3(p[BB + 1], xf - 1, yf - 1, zf - 1),
          u
        ),
        v
      ),
      w
    );
  }

  octave2(x, y, octaves = 4, persistence = 0.5, lacunarity = 2) {
    let total = 0;
    let amp = 1;
    let freq = 1;
    let max = 0;
    for (let i = 0; i < octaves; i++) {
      total += this.perlin2(x * freq, y * freq) * amp;
      max += amp;
      amp *= persistence;
      freq *= lacunarity;
    }
    return total / max;
  }
}
