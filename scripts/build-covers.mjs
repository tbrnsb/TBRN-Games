// Original vector plates. Run from the repo root with Node, librsvg and ImageMagick.
// Only the finished lossless WebP files ship to browsers.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { mkdirSync } from "node:fs";

const output = join("client", "assets", "covers");
mkdirSync(join(output, "small"), { recursive: true });

const ink = "#191a1c", cream = "#fff9e8", red = "#ff6548", butter = "#ffd04c";
const sky = "#85caff", lime = "#d4fa56", mint = "#76e0af", pink = "#ff9dc5", blue = "#3971f2";
const path = (d, fill = "none", w = 6, stroke = ink) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const circle = (x,y,r,fill = cream,w = 6, stroke = ink) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const oval = (x,y,rx,ry,fill = ink,w = 0) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${ink}" stroke-width="${w}"/>`;
const group = (x, y, a, content, s = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})">${content}</g>`;
const repeat = (n, draw) => Array.from({length:n}, (_,i) => draw(i)).join("");
const star = (x,y,s=1,c=cream) => group(x,y,0, path("M0 -27 Q4 -3 23 0 Q4 3 0 26 Q-3 3 -22 0 Q-3 -4 0 -27Z",c,3),s);
const pop = (x,y,a=0) => group(x,y,a,path("M-10 -6l-16 -10M-4 -13l-3 -18M-15 2l-13 6","none",5));
const eyes = (x,y,s=1,dx=3) => group(x,y,0,[-1,1].map(i =>
  oval(i*15,0,16,22,cream,4)+oval(i*15+dx,1,6,11)).join(""),s);
const smile = (x,y,s=1) => group(x,y,0,path("M-23 -4Q-3 8 23 -7Q20 18 2 19Q-14 19 -23 -4Z", ink,4)
  +path("M-11 12Q1 3 13 10Q2 22 -11 12",red,0),s);
const bolt = (x,y,a=0,s=1) => group(x,y,a,path("M4 -40L-28 5L-4 4L-10 38L28 -9L4 -7L16 -40Z",butter,5),s);
const plate = (id,bg,content) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="464" viewBox="0 0 480 232" stroke-linecap="round" stroke-linejoin="round">
    <rect width="480" height="232" fill="${bg}"/>${content}</svg>`;
  function render(width, folder) {
    const input = execFileSync("rsvg-convert", ["--width", String(width)], { input: svg });
    execFileSync("magick", ["png:-", "-define", "webp:lossless=true", join(folder, id + ".webp")], { input });
  }
  render(960, output);
  if (!["controller", "crab", "rumble"].includes(id)) render(600, join(output, "small"));
};

const wheel = x => group(x,0,0, circle(0,0,30,ink)+circle(0,0,18,cream,0)+circle(0,0,9,ink,0)
  +path("M-12 -20Q2 -28 17 -17","none",3,cream));
plate("racing", "#ff805d",
  path("M-16 187H500M-10 201H113M388 201H480","none",5)
  +path("M38 114H118 M-5 129H98 M83 99H145 M39 152H138 M377 94H448 M398 109H490","none",6,cream)
  +group(235,143,-5,
    path("M-126 -5L-136 -59L-104 -59L-92 -23H-54L-36 -72Q-28 -86 -3 -86H42Q54 -85 64 -66L86 -24L132 -10Q150 -4 155 27L-123 22Z",butter)
    +path("M-40 -37L-22 -73H9V-37ZM20 -73H40Q46 -74 52 -63L67 -37H20Z",ink,4)
    +path("M-142 -60H-93V-48H-142ZM117 0L144 6L148 16H119Z",cream,5)
    +path("M-46 4H-25L-9 -19H11L-6 4H15L29 -14","none",9,red)
    +group(0,18,0,wheel(-80)+wheel(83)))
  +pop(165,69,5)+star(352,61,.82));
const board = repeat(20,i=>group(0,0,i*18,path("M0 0L-16 -102L16 -102Z",i%2?ink:cream,1)));
plate("darts",mint,
  group(202,123,-12,circle(0,0,112,ink)+board+circle(0,0,88,"none",12,red)
    +circle(0,0,53,"none",10,mint)+circle(0,0,24,cream,5)+circle(0,0,13,red,3))
  +group(201,123,-21,path("M0 0H192","none",8)+path("M29 0L48 -10H126V10H48Z",butter,5)
    +path("M128 0L156 -29H212L190 0L212 29H156Z",red,5)+path("M157 0H190M54 -8V9M66 -8V9M78 -8V9","none",4))
  +pop(76,83,-17)+star(373,167,.9));
const bubble = (c) => path("M-93 -8Q-93 -78 -4 -78Q91 -82 91 -13Q91 55 8 53L-41 82L-35 50Q-92 38 -93 -8Z",c);
plate("quiz", sky,
  group(242,123,-8,group(10,10,0,bubble(ink))+bubble(cream)
    +path("M-30 -28C-30 -69 44 -68 36 -27Q34 -17 11 -7L9 5H-10Q-17 -14 5 -24Q23 -37 7 -41Q-7 -44 -9 -23Z",butter,5)
    +circle(-2,25,10,red,5))
  +star(105,94)+star(373,148,.86,butter)+pop(338,66,90)+pop(152,174,-83));
const sling = path("M-34 90L-28 11Q-60 -10 -79 -73Q-80 -87 -55 -89Q-42 -90 -37 -78L-10 -28Q0 -11 13 -30L45 -79Q54 -91 75 -77Q88 -70 81 -56Q57 2 21 17L14 90Z",butter);
plate("arena",butter, group(200,128,-15,sling+path("M-29 39L17 44M-30 54L16 59M-31 69L14 74","none",10,red)
  +path("M-62 -63L76 -46L62 -64","none",9))
  +path("M268 90Q300 76 328 77M286 106H331","none",6,cream)
  +group(353,80,13,circle(0,0,34,ink)+eyes(2,-4,.72,6)+path("M-8 19L9 16","none",4,cream))
  +pop(389,53,69)+star(82,132,.79)+star(314,170,.64));
const ghost = c => path("M-63 53V0C-63 -85 59 -88 61 -2V55L39 39L17 57L-4 39L-29 58L-44 40Z",c,6);
plate("mindmeld",pink,group(140,134,9,ghost(cream)+eyes(17,-13,1,8)+smile(19,21,.7))
  +group(330,134,-9,ghost(blue)+eyes(-17,-13,1,-8)+smile(-19,21,.7))
  +bolt(235,73,10,1.28)+pop(79,80,-20)+pop(393,81,89)
  +path("M204 157Q226 154 222 136Q219 117 235 118Q249 118 249 135Q248 160 265 153","none",5));
const pointing = path("M-92 42L-85 -17Q-63 -45 -20 -49L68 -61C108 -65 115 -29 77 -22L21 -13C55 -10 56 12 34 16Q51 35 27 42Q30 65 2 66H-39Z",cream)
  +path("M21 -13L-2 -9M34 16L1 19M26 42L-1 44M-54 -20Q-27 -50 -3 -27Q18 -5 -7 1L-29 -3","none",5)
  +path("M-125 -29L-79 -25L-81 54L-129 61Z",blue)+circle(-104,36,6,cream,3);
plate("mostlikely",lime,group(238,116,-13,pointing)+pop(346,48,68)+star(391,131,.87,butter)+star(80,91,.74));
const gauge = group(240,181,0,path("M-144 0A144 144 0 0 1 144 0Z",cream)
  +path("M-115 -14A116 116 0 0 1 115 -14","none",25,mint)+path("M43 -107A116 116 0 0 1 115 -14","none",25,red)
  +repeat(11,i=>group(0,0,-80+i*16,path("M0 -127V-103","none",5)))
  +group(0,0,43,path("M-14 0L0 -124L14 0Z",ink,4))+circle(0,0,24,ink)+circle(0,0,11,butter,0));
plate("percentile",sky,gauge+pop(104,84,-9)+star(386,103,1,butter));
const shirt = path("M-48 -76Q0 -50 44 -76L110 -39L83 7L61 -4V84H-62V-5L-88 7L-111 -40Z",cream)
  +path("M-48 -76Q1 -15 44 -76M-61 68H60M-101 -44L-79 -1M100 -42L77 -1","none",5);
plate("sloganshirts","#ff805d",group(232,116,8,shirt+circle(0,10,38,butter,5)+eyes(0,1,.7)+smile(0,24,.7))
  +star(92,73)+star(368,159,.75,lime)+pop(344,69,88));
const card = (c,suit) => path("M-49 -79H50Q60 -79 60 -69V71Q60 81 50 81H-49Q-60 81 -60 70V-68Q-60 -79 -49 -79",cream)
  +group(0,0,0,path(suit,c,1,c))+group(-40,-57,0,path(suit,c,0),.27);
const heart = "M0 35C-10 22 -54 -5 -32 -28Q-13 -44 0 -21Q15 -45 32 -29C52 -5 10 21 0 35Z";
const spade = "M0 -44C-13 -25 -56 1 -30 20Q-14 29 -5 16L-13 37H14L5 16Q15 30 31 20C55 0 11 -24 0 -44Z";
plate("poker",mint,group(185,124,-18,card(red,heart))+group(277,111,12,card(ink,spade))
  +group(345,166,-13,circle(0,0,40,red)+repeat(8,i=>group(0,0,i*45,path("M0 -35V-26","none",10,cream)))+circle(0,0,24,red,4))
  +star(78,115,.9)+pop(361,69,90));

const pencil = group(0,0,0,path("M-113 0L-69 -20H94Q106 -20 106 -8V9Q106 20 94 20H-69Z",butter)
  +path("M-111 0L-68 -20V20Z",cream,5)+path("M-110 0L-94 -6V6Z",ink,4)
  +path("M68 -20H94Q106 -20 106 -8V9Q106 20 94 20H68Z",red,5)+path("M57 -20V20M-62 1H52","none",4));
plate("drawful",mint, path("M39 152C58 25 187 48 95 133C-6 242 228 200 166 122C134 97 119 188 206 157","none",8)
  +group(290,104,-32,pencil+eyes(9,-16,.87, -5))+star(392,154,1.1)+pop(171,84));
plate("writevote",butter,group(204,119,-8,path("M-86 -74H87V80H-86Z",cream)
  +path("M-58 -39H58M-59 -15H19M-58 9H48M-58 35H0","none",6))
  +group(316,107,-47,pencil,.88)+group(302,159,2,circle(0,0,41,mint)+path("M-20 0L-5 17L24 -15","none",8))
  +pop(91,76)+star(377,151,.7));
const person = c => path("M-70 90V60Q-62 21 -28 15C-87 -18 -52 -94 2 -87C62 -92 82 -16 32 17Q69 25 75 67L76 90Z",c);
plate("bluff", "#ff805d", group(212,122,-3,person(cream)+eyes(5,-45,.91,7)
  +path("M-12 -1Q3 -10 18 0")+path("M4 -22L175 -12L15 -5",butter,5))
  +pop(389,92,96)+star(118,64,.95)+star(341,173,.69));
plate("splitroom",pink,
  path("M210 0H480V232H245L270 158L220 135L251 62L210 40Z",sky,0)
  +path("M215 -15L203 40L248 62L218 135L268 158L239 251")
  +group(121,113,-12,circle(0,0,64,cream)+path("M-29 0L-7 24L34 -18","none",17))
  +group(360,112,11,circle(0,0,63,ink)+path("M-21 -21L21 21M-21 21L21 -21","none",15,cream)));
const cursor = path("M-35 -60L53 3L9 7L28 51L1 64L-17 20L-46 49Z",cream);
plate("survive",sky,group(221,112,-7,path("M-122 -75H115V77H-122Z",cream)
  +path("M-122 -45H115M-96 -60H-95M-78 -60H-77M-60 -60H-59")
  +eyes(0,-5,1.15,7)+path("M-26 46Q-5 23 25 43","none",7))
  +group(336,145,-7,cursor,.92)+bolt(89,76,-14,.87)+pop(373,61,78));
plate("frankenanswers",lime,group(234,124,-5,path("M-98 -20H102V16H-98Z",cream)
  +path("M-76 -72L-62 67Q-12 96 61 64L80 -78Z",mint)
  +path("M-75 -27L-88 -87L85 -85L79 -38L58 -58L33 -31L5 -58L-19 -35L-43 -58Z",ink)
  +eyes(-3,-8,1.25,-5)+path("M-32 40L35 27M-18 28L-14 46M2 27L5 41M18 20L23 38","none",5))
  +bolt(92,133,-14,1.05)+bolt(370,90,19,.9));
const cup = path("M-49 -43Q-107 -72 -86 -15Q-76 9 -37 9M50 -43Q110 -72 85 -15Q74 9 39 9","none",10)
  +path("M-57 -72H57Q54 9 13 23V54L45 61V79H-43V61L-12 54V23Q-57 8 -57 -72Z",butter)
  +star(1,-25,1.12);
plate("bracket",sky,path("M-12 51H79V163H-12M79 107H142M493 51H403V163H493M403 107H337","none",8)
  +group(239,114,6,cup)+circle(79,107,15,red)+circle(403,107,15,mint)+pop(131,48)+star(336,173,.64));
const bulb = path("M-31 39C-31 7 -69 6 -69 -32A69 67 0 0 1 69 -32C69 8 30 12 30 39Z",butter)
  +path("M-28 39V72L0 88L29 72V39Z",cream)+path("M-28 55H29M-28 69H28M-9 35L-25 -19L0 2L23 -20L9 35","none",5)
  +path("M-49 -28Q-48 -55 -25 -68","none",8,cream);
plate("dumbinventions",pink,group(239,119,14,bulb)+pop(126,74)+pop(342,57,83)+star(111,147)+bolt(360,142,19,.8));
const windowFrame = circle(0,0,107,cream)+circle(0,0,87,ink)
  +repeat(10,i=>group(0,0,i*36,circle(0,-97,4,ink,0)));
plate("stowaway",butter,group(237,116,-12,windowFrame+eyes(-4,0,1.6,7)
  +path("M-26 52Q-1 28 25 54","none",6,cream))+star(85,125)+star(381,73,.72)+pop(367,158,151));
const glasses = path("M-76 -19H-12V27H-76ZM12 -19H76V27H12ZM-11 -2H11","none",8);
plate("fakin",mint,group(236,116,8,
  path("M-79 -37Q-61 -65 -23 -43M23 -44Q50 -70 81 -40","none",17)
  +eyes(-44,5,.77,4)+eyes(43,4,.77,4)+glasses
  +path("M-8 0L-24 47Q-2 57 22 46L8 0",red)
  +path("M0 60Q33 27 81 68Q33 88 0 71Q-38 93 -84 65Q-39 32 0 60",ink))
  +star(101,85)+pop(363,94,116));
plate("guessimposter",sky,group(120,131,-8,ghost(cream)+eyes(1,-14,1,7),.92)
  +group(354,130,9,ghost(cream)+eyes(-5,-13,1,-7),.92)
  +group(237,105,0,ghost(ink)+eyes(0,-14,1,6)+path("M-21 19Q0 30 23 15","none",5,cream),1.2)
  +pop(178,48,-2)+pop(294,47,78));
plate("blather",lime,group(295,123,12,bubble(blue)
  +path("M-22 0L-19 -28M0 -16V7M22 -30V4","none",10,cream))
  +group(178,114,-8,bubble(cream)+repeat(3,i=>circle(i*34-34,-9,10,ink,0)))
  +pop(72,65)+star(390,175,.72));
plate("slideroulette","#ff805d",group(229,102,-2,
  path("M0 -35L-53 112M0 -35L58 112","none",10)+path("M-122 -70H122V67H-122Z",cream)
  +path("M-128 -75H128V-58H-128ZM-128 57H128V74H-128Z",butter)
  +path("M-65 28L-35 -6L-17 8L6 -20L46 28Z",mint,5)+circle(-49,-25,12,red,4))
  +group(342,151,14,cursor,.87)+star(64,114));
const crown = path("M-83 -52L-39 -13L1 -80L40 -13L84 -50L63 59H-64Z",butter)
  +path("M-64 32H64")+circle(0,-80,10,cream,5)+circle(-83,-52,10,cream,5)+circle(84,-50,10,cream,5)+star(0,2,.9);
plate("rumble",red,group(240,123,-7,crown)+star(104,78)+pop(358,78,87)+star(374,162,.8));
const pad = path("M-138 47L-118 -31Q-109 -74 -68 -71H72Q107 -74 119 -32L137 46C146 95 109 105 83 78L49 44H-49L-88 81C-121 105 -151 85 -138 47Z",cream,7)
  +path("M-88 -25H-70V-42H-49V-25H-30V-4H-49V15H-70V-4H-88Z",ink)
  +circle(48,0,16,red,5)+circle(84,-26,16,butter,5)
  +path("M-12 19H-6M6 19H12","none",6);
plate("controller",lime,group(239,108,-8,group(0,8,0,pad)+pad,.9)+star(63,88,1)+pop(375,53,74)+star(411,142,.75));
plate("crab",sky,group(237,128,-3,
  path("M-114 68L-104 42L-70 20M-80 76L-67 43L-28 21M115 67L107 41L70 25M80 74L68 43L30 23M-86 6L-128 -25M86 6L128 -25","none",12)
  +[-1,1].map(i=>group(125*i,-41,i*18,path("M-39 -25L-4 2L25 -39Q53 -12 31 16Q2 53 -30 26Q-51 8 -39 -25Z",red))).join("")
  +oval(0,0,92,61,red,7)+eyes(0,-41,1.5,3)+smile(0,10,1.15))
  +star(52,143,.8)+star(427,109,.69));
