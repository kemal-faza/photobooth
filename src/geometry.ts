export type Slot = { x: number; y: number; w: number; h: number };
export type Album = {
  name: string;
  accent: string;
  width: number;
  height: number;
  slots: Slot[];
  mask: string;
  overlay: string;
  preview: string;
};
export type View = { x: number; y: number; z: number };
export const initial = (): View => ({ x: 0.5, y: 0.5, z: 1 });
export function shuffle(n: number, previous: number[] = []) {
  if (n < 2) throw Error("Minimal dua pose");
  const ids = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  if (ids.every((id, i) => previous[i] === id)) ids.push(ids.shift()!);
  const shift = 1 + Math.floor(Math.random() * (n - 1));
  return [...ids, ...ids.slice(shift), ...ids.slice(0, shift)];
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
