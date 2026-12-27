import type { Album } from "../../geometry";
import mask from "./mask.png";
import overlay from "./overlay.webp";
import preview from "./preview.webp";
import thumb from "./thumb.webp";
export default {
  name: "Alkateri",
  accent: "#30d7eb",
  width: 1200,
  height: 1800,
  mask,
  overlay,
  preview,
  thumb,
  slots: [
    { x: 45, y: 115, w: 508, h: 478 },
    { x: 61, y: 608, w: 482, h: 491 },
    { x: 32, y: 1108, w: 532, h: 475 },
  ],
} satisfies Album;
