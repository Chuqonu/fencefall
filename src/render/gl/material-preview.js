/**
 * Small, instantly available versions of the three battle materials.
 * Their UV layouts, PBR channel packing, wet streaks and barricade stripes
 * match the detailed surfaces. These live only until the chapter bake ends.
 */
export const PREVIEW_SIZE = 128;

function surface(extra) {
  const channel = () => new Uint8Array(PREVIEW_SIZE * PREVIEW_SIZE * 4);
  const result = { albedo: channel(), normalData: channel(), roughData: channel() };
  if (extra) result[extra] = channel();
  return result;
}

function rgba(target, offset, r, g, b, a = 255) {
  target[offset] = r;
  target[offset + 1] = g;
  target[offset + 2] = b;
  target[offset + 3] = a;
}

export function previewPixels(seed, palette, puddles) {
  const { primary, secondary, key, roadTint, wetThreshold } = palette;
  const road = surface();
  const rampart = surface('crackData');
  const facade = surface('emissive');
  const S = PREVIEW_SIZE;
  const r = Math.min(18, roadTint[0] * .38 + 4);
  const g = Math.min(23, roadTint[1] * .43 + 6);
  const b = Math.min(35, roadTint[2] * .58 + 10);
  let noise = seed;
  for (let y = 0; y < S; y++) {
    const j = (y >> 2) * 32, k = (j + 32) & 1023;
    const fy = (y & 3) * .25;
    const dash = ((y * 3) & 127) > 23 && ((y * 3) & 127) < 82;
    for (let x = 0; x < S; x++) {
      noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
      const grain = (noise >>> 28) - 8;
      const o = (y * S + x) * 4;
      const i = x >> 2, next = (i + 1) & 31;
      const fx = (x & 3) * .25;
      const upper = puddles[j+i] + (puddles[j+next] - puddles[j+i]) * fx;
      const lower = puddles[k+i] + (puddles[k+next] - puddles[k+i]) * fx;
      const level = upper + (lower - upper) * fy - wetThreshold;
      const water = Math.min(1, Math.max(0, level * 6.25));
      const dry = 1-water;
      const center = Math.abs(x - 64);
      const marker = center === 2 ? 1 : center === 55 || (dash && center === 30) ? 2 : 0;
      const worn = marker ? (4 + (noise & 7)) * 5 : grain * .38;
      rgba(road.albedo, o, r+worn, g+worn*(marker === 1 ? .74 : 1), b+worn*(marker === 1 ? .15 : 1));
      rgba(road.normalData, o, 128+grain*dry, 128+((noise & 15)-8)*dry, 255);
      rgba(road.roughData, o, 137-119*water, water*255, 228, 0);

      const edge = !(x & 31) || !(y & 31);
      const lip = (x & 31) === 1 || (y & 31) === 1;
      const stripe = y > 3 && y < 14 && ((x + y) & 15) < 8;
      const led = y === 16 && (x & 31) > 3 && (x & 31) < 29;
      const panel = (edge ? 22 : lip ? 78 : 55) + grain;
      rgba(rampart.albedo, o, stripe ? 182 : panel, stripe ? 132 : panel, stripe ? 36 : panel+9);
      rgba(rampart.normalData, o, edge ? 89 : lip ? 164 : 128+grain, 128, 248);
      rgba(rampart.roughData, o, y < 27 ? 182 : 95, y < 27 ? 21 : 192, edge ? 94 : 238, led ? 196 : 0);
      rgba(rampart.crackData, o, 0, 128, 128, 0);

      const strip = x >> 5;
      const pane = (x & 7) > 0 && (x & 7) < 7 && (y & 7) > 1 && (y & 7) < 7;
      const mullion = (x & 7) === 7 || (y & 7) === 7;
      const lit = (((x >> 3) * 13 + (y >> 3) * 7 + seed) & 7) < 3;
      const lamp = strip === 1 ? key : strip === 2 ? secondary : primary;
      const intensity = pane && lit ? ((y & 7) === 2 ? .65 : .36) : 0;
      const face = (pane ? 24 : mullion ? 43 : 36) + grain * .5;
      rgba(facade.albedo, o, face, face+2, face+11);
      rgba(facade.normalData, o, mullion ? 164 : 128, pane ? 128 : 119, 252);
      rgba(facade.roughData, o, pane ? 54 : 147, pane ? 163 : 70, pane ? 225 : 160, pane ? 255 : 0);
      rgba(facade.emissive, o, lamp[0]*intensity, lamp[1]*intensity, lamp[2]*intensity);
    }
  }
  return { road, rampart, facade };
}
