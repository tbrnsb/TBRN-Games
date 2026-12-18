// Draw the same crab in twelve poses. The vector source stays here so every
// intermediate pose can change without a design app. Only the PNGs ship.
import { PNG } from "pngjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const poses = [0, .09, .32, .65, .91, 1, 1, .92, .67, .34, .1, 0];
const fps = 16;
const width = 96, height = 80;
const stripWidth = width * poses.length;
const ink = "#191a1c", shell = "#ff805d", white = "#fff9e8";
function pose(t) {
  const y = 46 - t * 5;
  const sides = draw => [-1, 1].map(i => `<g transform="translate(48 0) scale(${i} 1)">${draw}</g>`).join("");
  return `<g stroke="${ink}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="${shell}">
    ${sides(`<path d="M9 ${y+7}L18 63L22 71M17 ${y+3}L29 56L36 65" stroke="${shell}" stroke-width="5" fill="none"/>
      <path d="M20 ${y}L30 ${39-13*t}" stroke="${shell}" stroke-width="8"/>
      <g transform="translate(30 ${34-14*t}) rotate(${20-15*t})">
        <path d="M-11 -9L-1 0L${6+4*t} -13C18 0 11 12 1 12C-10 12 -17 3 -11 -9Z"/>
      </g>`)}
    <ellipse cx="48" cy="${y}" rx="27" ry="19"/>
    ${sides(`<ellipse cx="9" cy="${y-14}" rx="9" ry="12" fill="${white}"/>
       <ellipse cx="8" cy="${y-13-2*t}" rx="3.8" ry="6" stroke="none" fill="${ink}"/>`)}
    <path d="M39 ${y+3}Q48 ${y+8} 57 ${y+3}Q49 ${y+14+8*t} 39 ${y+3}Z" fill="${ink}" stroke-width="2"/>
    ${t > .7 ? '<path d="M48 2L50 8L56 10L50 12L48 18L46 12L40 10L46 8Z" stroke="none" fill="#d4fa56"/>' : ""}
  </g>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${stripWidth}" height="${height}">
  ${poses.map((t,i) => `<g transform="translate(${width*i} 0)">${pose(t)}</g>`).join("")}</svg>`;
const strip = PNG.sync.read(execFileSync("rsvg-convert", [], { input: svg }));
const out = join("client", "assets", "mascot");
writeFileSync(join(out, "wave.png"), PNG.sync.write(strip, {deflateStrategy: 0, deflateLevel: 9, filterType: 0}));
const rest = new PNG({width,height});
PNG.bitblt(strip, rest, 0, 0, width, height, 0, 0);
writeFileSync(join(out, "rest.png"), PNG.sync.write(rest));
const hold = (poses.length - 1) / fps;
const timeline = {
  schemaVersion: 1, fps, frameDuration: 1 / fps, initialState: "rest",
  states: [{id: "rest", hold: 0}, {id: "greeted", hold}],
  segments: [{id: "wave", from: "rest", to: "greeted", start: 0, hold,
    endExclusive: poses.length / fps, curve: {type: "constant", rate: 1}}],
};
writeFileSync(join(out, "timeline.json"), JSON.stringify(timeline, null, 2) + "\n");
