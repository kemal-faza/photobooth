export type Slot = { x: number; y: number; w: number; h: number };
export type Album = {
  name: string;
  accent: string;
  width: number;
  height: number;
  slots: Slot[];
  rightSlots?: Slot[];
  sequentialLeft?: boolean;
  mask: string;
  overlay: string;
  preview: string;
  thumb?: string;
};
export function stripSlots(
  a: Pick<Album, "width" | "slots" | "rightSlots">,
): Slot[] {
  if (a.rightSlots && a.rightSlots.length !== a.slots.length)
    throw Error("Jumlah slot strip kanan harus sama dengan strip kiri");
  const right =
    a.rightSlots ?? a.slots.map((s) => ({ ...s, x: s.x + a.width / 2 }));
  return [...a.slots, ...right];
}
export type View = { x: number; y: number; z: number };
export const initial = (): View => ({ x: 0.5, y: 0.5, z: 1 });
function permutation(n: number) {
  if (n < 2) throw Error("Minimal dua pose");
  const ids = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}
export function shuffle(n: number, previous: number[] = []) {
  const ids = permutation(n);
  if (ids.every((id, i) => previous[i] === id)) ids.push(ids.shift()!);
  const shift = 1 + Math.floor(Math.random() * (n - 1));
  return [...ids, ...ids.slice(shift), ...ids.slice(0, shift)];
}
// Keep both orderings for the session; the album chosen at the start selects one.
// Both keep the right strip from aligning a pose with its left-strip row.
export function sessionOrder(n: number) {
  const standard = shuffle(n);
  let sequential: number[] | undefined;
  return (album: Pick<Album, "sequentialLeft">) => {
    if (!album.sequentialLeft) return standard;
    if (!sequential) {
      const left = Array.from({ length: n }, (_, i) => i);
      let right: number[];
      do {
        right = permutation(n);
      } while (right.some((id, i) => id === i));
      sequential = [...left, ...right];
    }
    return sequential;
  };
}
export const scale = (ratio: number, s: Slot, z: number) =>
  Math.max(s.w / ratio, s.h) * z;
const bound = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));
// Normalized source coordinates must work for every possible destination.
export function clamp(view: View, ratio: number, slots: Slot[]) {
  view.z = bound(view.z, 1, 6);
  for (const s of slots) {
    const h = scale(ratio, s, view.z);
    const dx = s.w / (2 * h * ratio),
      dy = s.h / (2 * h);
    view.x = bound(view.x, dx, 1 - dx);
    view.y = bound(view.y, dy, 1 - dy);
  }
  return view;
}

// Merge identical scanlines into rectangles, preserving holes and gaps.
export function maskPath(s: Slot, inside: (x: number, y: number) => boolean) {
  let path = "",
    start = 0,
    previous: number[] = [];
  for (let y = 0; y <= s.h; y++) {
    const row: number[] = [];
    if (y < s.h)
      for (let x = 0; x < s.w;) {
        if (!inside(s.x + x, s.y + y)) {
          x++;
          continue;
        }
        const left = x++;
        while (x < s.w && inside(s.x + x, s.y + y)) x++;
        row.push(left, x);
      }
    if (
      row.length === previous.length &&
      row.every((v, i) => v === previous[i])
    )
      continue;
    for (let i = 0; i < previous.length; i += 2) {
      const l = previous[i],
        r = previous[i + 1];
      path += "M" + l + " " + start + "H" + r + "V" + y + "H" + l + "Z";
    }
    previous = row;
    start = y;
  }
  return path;
}
