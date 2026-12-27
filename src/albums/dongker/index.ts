import type { Album } from "../../geometry";
import mask from "./mask.png";
import overlay from "./overlay.webp";
import preview from "./preview.webp";
import thumb from "./thumb.webp";
export default {
  name: "Dongker",
  accent: "#a8181d",
  width: 1200,
  height: 1800,
  mask,
  overlay,
  preview,
  thumb,
  slots: [
    { x: 66, y: 256, w: 468, h: 398 },
    { x: 66, y: 704, w: 468, h: 398 },
    { x: 66, y: 1152, w: 468, h: 398 },
  ],
} satisfies Album;
