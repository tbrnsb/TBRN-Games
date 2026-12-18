// Original pixel poses. pngjs ships in the locked qrcode dependency tree.
import { PNG } from "pngjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const poses = [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0];
const fps = 16;
const width = 96, height = 80;
const sheet = new PNG({width: width * poses.length, height});
const colors = {r: "ff557b", p: "ff98ac", d: "ca3264", k: "241833", w: "fff8eb", y: "ffe184"};
poses.forEach((lift, frame) => {
  function draw(x, y, pixels, mirror = false) {
    pixels.forEach((line, row) => [...line].forEach((key, col) => {
      if (!colors[key]) return;
      const left = frame * width + (mirror ? 23 - x - col : x + col) * 4;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) {
          sheet.data.writeUInt32BE(parseInt(colors[key] + "ff", 16),
            (sheet.width * ((y + row) * 4 + dy) + left + dx) * 4);
        }
      }
    }));
  }
  const jump = lift >= 3 ? 1 : 0;
  for (const mirror of [true, false]) {
    draw(3, 12, ["..dd.",".rr.d","r..r.","..r.."], mirror);
    draw(2, 9 - jump, [".rr.",".rrr","..rrr"], mirror);
    draw(0, 6 - lift, [".p...", "pp.rr", "rrrrr", ".rrd.", "..d.."], mirror);
    draw(5, 7 - jump, ["..ppppp", ".prrrrr", "prrrrrr", "rrrrrrr", "rprrrrr", ".rrrrrr", "..ddddd"], mirror);
    draw(7, 4 - jump, [".rr.", "rwwr", "rwkr", "rkkp", ".rr."], mirror);
    if (lift >= 4) draw(5, 0, [".y.", "yyy", ".y."], mirror);
  }
  draw(10, 10 - jump, lift >= 3 ? ["kkkk","kyyk",".kk."] : ["k..k",".kk."]);
});
const out = join("client", "assets", "mascot");
writeFileSync(join(out, "wave.png"), PNG.sync.write(sheet, {deflateStrategy: 0, deflateLevel: 9}));
const rest = new PNG({width,height});
PNG.bitblt(sheet, rest, 0, 0, width, height, 0, 0);
writeFileSync(join(out,"rest.png"), PNG.sync.write(rest));
const hold = (poses.length - 1) / fps;
const timeline = {
  schemaVersion: 1, fps, frameDuration: 1 / fps, initialState: "rest",
  states: [{id: "rest", hold: 0}, {id: "greeted", hold}],
  segments: [{id: "wave", from: "rest", to: "greeted", start: 0, hold,
    endExclusive: poses.length / fps, curve: {type: "constant", rate: 1}}],
};
writeFileSync(join(out, "timeline.json"), JSON.stringify(timeline, null, 2) + "\n");
