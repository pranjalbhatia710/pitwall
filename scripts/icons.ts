/** One-off: render the app icons from one SVG. Run with `npx tsx scripts/icons.ts`, then commit the PNGs. */
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const BODY = "M14 84V46C14 28 28 20 48 20C68 20 82 28 82 46V84Q82 88 78 88H18Q14 88 14 84Z";

/** Tally's steady face on a full-bleed cream square. `inset` shrinks the art (maskable icons need a safe zone). */
function svg(inset: number, rounded: boolean) {
  const s = 96 * (1 - inset);
  const o = (96 - s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <rect width="96" height="96" ${rounded ? 'rx="22"' : ""} fill="#fff8ec"/>
  <g transform="translate(${o} ${o + 2}) scale(${s / 96})">
    <path d="${BODY}" transform="translate(3 3)" fill="#1b1b1b"/>
    <g stroke="#1b1b1b" stroke-width="2">
      <rect x="34" y="18" width="7" height="12" rx="2.5" fill="#1b1b1b"/>
      <rect x="44.5" y="13" width="7" height="15" rx="2.5" fill="#1b1b1b"/>
      <rect x="55" y="15" width="7" height="15" rx="2.5" fill="#2370cd"/>
    </g>
    <path d="${BODY}" fill="#ffd84d" stroke="#1b1b1b" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="36" cy="54" r="3.4" fill="#1b1b1b"/><circle cx="60" cy="54" r="3.4" fill="#1b1b1b"/>
    <path d="M41 64Q48 71 55 64" fill="none" stroke="#1b1b1b" stroke-width="2.5" stroke-linecap="round"/>
  </g>
</svg>`;
}

async function main() {
  writeFileSync("src/app/icon.svg", svg(0.08, true));
  const png = (art: string, size: number, out: string) => sharp(Buffer.from(art)).resize(size, size).flatten({ background: "#fff8ec" }).png().toFile(out);
  await png(svg(0.08, false), 192, "public/icons/icon-192.png");
  await png(svg(0.08, false), 512, "public/icons/icon-512.png");
  await png(svg(0.28, false), 512, "public/icons/maskable-512.png");
  await png(svg(0.1, false), 180, "src/app/apple-icon.png");
  console.log("icons written");
}
main();
