import type { Album } from "../../geometry";
import mask from "./mask.png";
import overlay from "./overlay.webp";
import preview from "./preview.webp";
import thumb from "./thumb.webp";
export default {
  name: "Daniel Caesar",
  accent: "#5eb8ff",
  width: 1200,
  height: 1800,
  mask,
  overlay,
  preview,
  thumb,
  slots: [
    { x: 50, y: 294, w: 500, h: 452 },
    { x: 50, y: 776, w: 500, h: 452 },
    { x: 50, y: 1258, w: 500, h: 452 },
  ],
  rightSlots: [
    { x: 650, y: 90, w: 500, h: 452 },
    { x: 650, y: 572, w: 500, h: 452 },
    { x: 650, y: 1054, w: 500, h: 452 },
  ],
} satisfies Album;
