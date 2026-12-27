import type { Album } from "../../geometry";
import mask from "./mask.png";
import overlay from "./overlay.webp";
import preview from "./preview.webp";
import thumb from "./thumb.webp";
export default {
  name: "FSTVLST",
  accent: "#bb00bb",
  width: 1200,
  height: 1800,
  mask,
  overlay,
  preview,
  thumb,
  sequentialLeft: true,
  slots: [
    { x: 64, y: 434, w: 472, h: 396 },
    { x: 64, y: 862, w: 472, h: 396 },
    { x: 64, y: 1290, w: 472, h: 396 },
  ],
  rightSlots: [
    { x: 664, y: 114, w: 472, h: 396 },
    { x: 664, y: 542, w: 472, h: 396 },
    { x: 664, y: 970, w: 472, h: 396 },
  ],
} satisfies Album;
