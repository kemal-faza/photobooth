import type { Album } from "../../geometry";
import mask from "./mask.png";
import overlay from "./overlay.png";
import preview from "./preview.png";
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
    { x: 44, y: 452, w: 512, h: 400 },
    { x: 44, y: 888, w: 512, h: 400 },
    { x: 44, y: 1324, w: 512, h: 400 },
  ],
  rightSlots: [
    { x: 644, y: 76, w: 512, h: 400 },
    { x: 644, y: 512, w: 512, h: 400 },
    { x: 644, y: 948, w: 512, h: 400 },
  ],
} satisfies Album;
