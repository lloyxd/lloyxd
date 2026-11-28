#!/usr/bin/env node
/**
 * git-tea — Living pixel-art green tea for your GitHub profile README.
 *
 * Inspired by git-koi's philosophy, your public GitHub activity shapes a
 * serene, top-down pixel-art teacup surrounded by lush green tea leaves:
 *   - Yearly contributions -> Cup tea fill level & surrounding leaf lushness
 *   - Top languages        -> Tea cultivar infusion tint & tiny blossom buds
 *   - Contribution streak  -> Swirling steeped tea leaves & subtle rim sheen
 *   - Recent activity      -> Falling water-drop cadence, ripples & warm steam
 *
 * Outputs a seamless looping pixel-art GIF (tea.gif) and still PNG (tea.png)
 * with zero external npm dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const USERNAME = process.env.GITHUB_USERNAME || "lloyxd";
const TOKEN = process.env.GITHUB_TOKEN || "";
const OUT_DIR = process.env.OUT_DIR || "dist";
const YEARLY_GOAL = Math.max(1, Number(process.env.YEARLY_GOAL || 365));
const YEAR = Number(process.env.TARGET_YEAR || new Date().getUTCFullYear());

const LOGICAL_SIZE = 128;
const SCALE = 3; // 384 x 384 crisp upscaled pixels
const FRAMES = 48;
const FRAME_DELAY_CS = 7; // 70ms per frame (~14.3 fps, ~3.36s seamless loop)

// 4x4 Bayer matrix normalized to [-0.5, 0.5] for crisp retro pixel dithering
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => v / 16 - 0.5));

// Language-driven tea cultivar palettes (all anchored in the serene green-tea aesthetic)
const CULTIVARS = {
  sencha: {
    // Classic pale matcha/green tea (closest to reference image)
    tea: [
      [164, 179, 120], // deep edge shadow
      [194, 205, 152], // soft crescent shadow
      [216, 223, 178], // mid pale tea
      [232, 236, 198], // bright creamy tea
      [244, 246, 220], // lit center highlight
      [252, 253, 240], // glossy meniscus specular
    ],
    blossom: [
      [247, 244, 230],
      [230, 222, 194],
    ],
  },
  hojicha: {
    // Warm honey-green roasted tea (Java / Rust / C++)
    tea: [
      [168, 174, 116],
      [199, 202, 148],
      [220, 222, 175],
      [236, 235, 196],
      [246, 245, 218],
      [253, 252, 238],
    ],
    blossom: [
      [248, 226, 196],
      [230, 190, 148],
    ],
  },
  gyokuro: {
    // Rich jade-green shade tea (Python / Shell / Go)
    tea: [
      [148, 176, 118],
      [180, 204, 150],
      [206, 222, 176],
      [226, 236, 198],
      [240, 246, 220],
      [250, 253, 240],
    ],
    blossom: [
      [226, 244, 234],
      [182, 219, 198],
    ],
  },
  jasmine: {
    // Pale celadon-gold floral tea (JavaScript / TypeScript / Web)
    tea: [
      [166, 182, 126],
      [196, 208, 158],
      [218, 226, 184],
      [234, 239, 204],
      [246, 248, 224],
      [253, 254, 242],
    ],
    blossom: [
      [252, 242, 212],
      [238, 216, 156],
    ],
  },
};

function pickCultivar(topLanguages) {
  const primary = (topLanguages[0] || "").toLowerCase();
  if (["java", "rust", "c++", "kotlin", "scala"].includes(primary)) {
    return "hojicha";
  }
  if (["python", "shell", "go", "c"].includes(primary)) {
    return "gyokuro";
  }
  if (["javascript", "typescript", "html", "css"].includes(primary)) {
    return "jasmine";
  }
  return "sencha";
}

function buildPalette(cultivarKey, hasGoldenSheen) {
  const cultivar = CULTIVARS[cultivarKey] || CULTIVARS.sencha;
  // Index 0 = transparent (rendered as [0,0,0] in color table, marked transparent in GCE)
  const colors = [
    [0, 0, 0], // 0: transparent

    // 1..7: Botanical tea leaf ramp (outline -> sunlit vein)
    [31, 52, 20], // 1: deep forest outline
    [48, 82, 30], // 2: dark leaf shadow
    [70, 112, 41], // 3: rich leaf mid-dark
    [96, 142, 52], // 4: fresh leaf green
    [125, 171, 68], // 5: sunlit leaf green
    [158, 199, 94], // 6: bright sage highlight
    [192, 222, 130], // 7: pale vein / dew tip

    // 8..10: Organic twigs
    [72, 56, 40], // 8: twig dark
    [104, 83, 60], // 9: twig mid
    [134, 110, 82], // 10: twig light

    // 11..18: Warm porcelain ceramic cup ramp
    [98, 92, 84], // 11: crisp outer outline (reads cleanly on dark & light GitHub)
    [146, 139, 128], // 12: deep recessed inner wall shadow
    [176, 169, 157], // 13: inner wall shadow
    [204, 197, 185], // 14: ceramic shadow
    [226, 221, 211], // 15: warm ceramic midtone
    [241, 238, 231], // 16: soft ivory porcelain
    [251, 250, 247], // 17: bright porcelain
    [255, 255, 255], // 18: pure white rim specular

    // 19..24: Green tea liquid ramp (6 smooth steps from cultivar)
    ...cultivar.tea,

    // 25..29: Falling water drop & splash highlights
    [66, 132, 102], // 25: drop outline
    [118, 196, 156], // 26: drop mid-shadow
    [174, 230, 200], // 27: drop aqua-mint body
    [224, 248, 236], // 28: drop bright core
    [255, 255, 255], // 29: drop specular glint

    // 30..32: Subtle rim glaze / streak accent (warm gold when on a streak, else ivory)
    ...(hasGoldenSheen
      ? [
          [184, 152, 76], // 30: antique gold shadow
          [222, 192, 112], // 31: warm gold accent
          [248, 230, 168], // 32: bright gold glint
        ]
      : [
          [204, 197, 185],
          [226, 221, 211],
          [246, 243, 237],
        ]),

    // 33..34: Delicate botanical blossom buds (language accent)
    ...cultivar.blossom,

    // 35..36: Soft steam & floating steeped tea flecks
    [238, 242, 232], // 35: warm steam wisp
    [114, 148, 72], // 36: floating steeped leaf fleck
  ];

  // Pad to 64 entries (2^6) for compact 6-bit GIF color table
  while (colors.length < 64) {
    colors.push([0, 0, 0]);
  }
  return colors;
}

// Surrounding tea leaves arranged organically around the cup (faithful to reference image!)
// Angles in degrees: 0 = right (handle), -90 = top, 180 = left, 90 = bottom
const LEAF_LAYOUT = [
  // Core lush leaves (visible even early in the year)
  { angle: -152, dist: 31, len: 26, wid: 10.5, curve: 0.16, layer: 1, minFill: 0.0, phase: 0.2 }, // big top-left
  { angle: -102, dist: 31, len: 22, wid: 8.5, curve: -0.14, layer: 1, minFill: 0.0, phase: 1.1 }, // top-center-right
  { angle: -24, dist: 31, len: 24, wid: 9.8, curve: -0.16, layer: 1, minFill: 0.0, phase: 2.0 }, // upper-right above handle
  { angle: 152, dist: 30, len: 22, wid: 9.0, curve: -0.12, layer: 1, minFill: 0.0, phase: 3.1 }, // lower-left
  { angle: 56, dist: 31, len: 25, wid: 9.5, curve: 0.14, layer: 1, minFill: 0.0, phase: 4.3 }, // big lower-right

  // Secondary tier leaves (grow in as yearly contributions climb)
  { angle: -124, dist: 31, len: 18, wid: 6.8, curve: 0.18, layer: 0, minFill: 0.1, phase: 0.8 }, // top-left small
  { angle: -172, dist: 30, len: 19, wid: 7.0, curve: -0.08, layer: 0, minFill: 0.12, phase: 1.7 }, // mid-left upper
  { angle: 174, dist: 30, len: 16, wid: 6.2, curve: 0.1, layer: 0, minFill: 0.18, phase: 2.6 }, // mid-left lower
  { angle: 18, dist: 31, len: 20, wid: 7.4, curve: 0.1, layer: 0, minFill: 0.15, phase: 3.8 }, // right below handle
  { angle: 34, dist: 31, len: 21, wid: 7.2, curve: -0.12, layer: 1, minFill: 0.22, phase: 4.9 }, // lower-right mid
  { angle: 78, dist: 31, len: 18, wid: 6.8, curve: -0.14, layer: 0, minFill: 0.25, phase: 5.5 }, // bottom

  // Full-bloom lush foliage (unlocks at higher yearly contribution levels)
  { angle: -82, dist: 31, len: 14, wid: 5.2, curve: -0.18, layer: 0, minFill: 0.35, phase: 0.5 }, // tiny top-right sprout
  { angle: -8, dist: 31, len: 19, wid: 7.5, curve: 0.08, layer: 0, minFill: 0.42, phase: 2.3 }, // tucked behind handle
  { angle: 44, dist: 32, len: 22, wid: 6.8, curve: 0.16, layer: 0, minFill: 0.52, phase: 4.1 }, // extended lower-right
  { angle: 132, dist: 32, len: 13, wid: 4.8, curve: 0.2, layer: 0, minFill: 0.62, phase: 3.4 }, // baby sprout bottom-left
];

// Delicate brown twigs like the reference image (top-left & bottom-left)
const TWIGS = [
  { startAngle: -115, len: 18, bend: 0.22, forkAt: 0.55, forkAngle: 0.45, phase: 0.9 },
  { startAngle: 164, len: 17, bend: -0.18, forkAt: 0.5, forkAngle: -0.5, phase: 3.0 },
];

// Tiny pixel blossom buds nestled near leaves (colored by top languages)
const BLOSSOM_SPOTS = [
  { angle: -135, dist: 36, minFill: 0.2, phase: 0.6 },
  { angle: 26, dist: 37, minFill: 0.45, phase: 3.9 },
  { angle: 142, dist: 35, minFill: 0.7, phase: 2.9 },
];

async function fetchGitHubProfileStats(username, token, year) {
  if (!token) {
    throw new Error("GITHUB_TOKEN is not set");
  }

  const from = `${year}-01-01T00:00:00Z`;
  const to = `${year}-12-31T23:59:59Z`;

  const query = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                contributionCount
                date
              }
            }
          }
        }
        repositories(first: 30, ownerAffiliations: OWNER, isFork: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
          nodes {
            languages(first: 5, orderBy: {field: SIZE, direction: DESC}) {
              edges {
                size
                node { name }
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "git-tea-profile-generator",
    },
    body: JSON.stringify({ query, variables: { login: username, from, to } }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  const cal = user?.contributionsCollection?.contributionCalendar;
  if (!cal) {
    throw new Error("No contribution calendar returned");
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const days = [];
  for (const w of cal.weeks || []) {
    for (const d of w.contributionDays || []) {
      if (d.date.startsWith(`${year}-`) && d.date <= todayIso) {
        days.push({ date: d.date, count: d.contributionCount });
      }
    }
  }

  let longestStreak = 0;
  let running = 0;
  for (const d of days) {
    if (d.count > 0) {
      running++;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  // Current streak counting backwards from latest day (allow today to be 0 if yesterday > 0)
  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) {
      currentStreak++;
    } else if (i === days.length - 1) {
      continue;
    } else {
      break;
    }
  }

  // Recent 7-day activity
  const recent7 = days.slice(-7).reduce((sum, d) => sum + d.count, 0);

  // Aggregate language sizes across non-fork owned repos
  const langTotals = new Map();
  for (const repo of user?.repositories?.nodes || []) {
    for (const edge of repo?.languages?.edges || []) {
      const name = edge?.node?.name;
      if (name) {
        langTotals.set(name, (langTotals.get(name) || 0) + (edge.size || 0));
      }
    }
  }
  const topLanguages = [...langTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name]) => name);

  return {
    totalContributions: cal.totalContributions ?? 0,
    longestStreak,
    currentStreak,
    recent7,
    topLanguages,
  };
}

function buildSampleStats() {
  const overrideFill = process.env.PREVIEW_FILL;
  const total =
    overrideFill !== undefined
      ? Math.round(Number(overrideFill) * YEARLY_GOAL)
      : 268;
  return {
    totalContributions: total,
    longestStreak: 16,
    currentStreak: 5,
    recent7: 14,
    topLanguages: ["Java", "Python", "JavaScript"],
  };
}

/**
 * Draws a crisp 1px Bresenham line into an indexed pixel buffer.
 */
function drawLine(buf, x0, y0, x1, y1, colorIdx) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    if (x0 >= 0 && x0 < LOGICAL_SIZE && y0 >= 0 && y0 < LOGICAL_SIZE) {
      buf[y0 * LOGICAL_SIZE + x0] = colorIdx;
    }
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function setPx(buf, x, y, colorIdx) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix >= 0 && ix < LOGICAL_SIZE && iy >= 0 && iy < LOGICAL_SIZE) {
    buf[iy * LOGICAL_SIZE + ix] = colorIdx;
  }
}

/**
 * Renders one organic pointed pixel-art tea leaf with outline, directional
 * shading, central midrib, and diagonal veins.
 */
function drawTeaLeaf(buf, cx, cy, leaf, growthScale, swayRad) {
  const ang = (leaf.angle * Math.PI) / 180 + swayRad;
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);

  const bx = cx + Math.cos((leaf.angle * Math.PI) / 180) * (leaf.dist - 3);
  const by = cy + Math.sin((leaf.angle * Math.PI) / 180) * (leaf.dist - 3);
  const len = leaf.len * growthScale;
  const wid = leaf.wid * growthScale;
  if (len < 5) return;

  // Bounding box
  const pad = Math.ceil(len + wid + 4);
  const minX = Math.max(0, Math.floor(bx - pad));
  const maxX = Math.min(LOGICAL_SIZE - 1, Math.ceil(bx + pad));
  const minY = Math.max(0, Math.floor(by - pad));
  const maxY = Math.min(LOGICAL_SIZE - 1, Math.ceil(by + pad));

  // First pass: leaf interior mask (store local u, v, halfW for crisp outline + veins)
  const inside = new Uint8Array((maxX - minX + 1) * (maxY - minY + 1));
  const bw = maxX - minX + 1;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const rx = x - bx;
      const ry = y - by;
      const u = (rx * cosA + ry * sinA) / len; // 0 (base) .. 1 (tip)
      if (u < 0 || u > 1) continue;
      const vRaw = -rx * sinA + ry * cosA;
      // Gentle natural arch along the leaf spine
      const spineV = Math.sin(u * Math.PI) * leaf.curve * len;
      const v = vRaw - spineV;
      // Pointed botanical tea-leaf silhouette: wider near 0.38, tapered tip
      const halfW = wid * Math.pow(Math.sin(Math.pow(u, 0.78) * Math.PI), 0.85);
      if (Math.abs(v) <= halfW) {
        inside[(y - minY) * bw + (x - minX)] = 1;
      }
    }
  }

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y - minY) * bw + (x - minX);
      if (!inside[idx]) continue;

      // Check 4-neighbors for crisp 1px pixel-art outline
      const isEdge =
        x === minX ||
        x === maxX ||
        y === minY ||
        y === maxY ||
        !inside[idx - 1] ||
        !inside[idx + 1] ||
        !inside[idx - bw] ||
        !inside[idx + bw];

      if (isEdge) {
        buf[y * LOGICAL_SIZE + x] = 1; // deep forest outline
        continue;
      }

      const rx = x - bx;
      const ry = y - by;
      const u = (rx * cosA + ry * sinA) / len;
      const vRaw = -rx * sinA + ry * cosA;
      const spineV = Math.sin(u * Math.PI) * leaf.curve * len;
      const v = vRaw - spineV;
      const halfW = Math.max(0.5, wid * Math.pow(Math.sin(Math.pow(u, 0.78) * Math.PI), 0.85));
      const vn = v / halfW; // -1 .. +1 across leaf blade

      // Global top-left sunlight (-0.65, -0.75)
      const light = (-(x - cx) * 0.55 - (y - cy) * 0.65) / 60;
      // Folded leaf blade: one half catches light, other half sits in subtle shadow
      const sideLight = (v * (-sinA * -0.6 + cosA * -0.8) > 0 ? 0.14 : -0.14);
      // Darker where leaf tucks under the ceramic cup
      const distFromCup = Math.hypot(x - cx, y - cy);
      const cupShadow = distFromCup < 36 ? -0.32 * (1 - Math.max(0, distFromCup - 30) / 6) : 0;

      // Central midrib & diagonal secondary veins
      const isMidrib = Math.abs(v) < 0.75 && u > 0.08 && u < 0.88;
      const veinCoord = (u * 5.2 - Math.abs(vn) * 1.15) % 1;
      const isVein =
        !isMidrib &&
        u > 0.14 &&
        u < 0.84 &&
        Math.abs(vn) > 0.18 &&
        Math.abs(vn) < 0.82 &&
        Math.abs(veinCoord - 0.5) < 0.085;

      let shade = 0.52 + light * 0.35 + sideLight + u * 0.18 + cupShadow;
      if (isMidrib) shade += 0.2;
      else if (isVein) shade -= 0.16;

      // Crisp Bayer dithering across 5 green shades (2..6), plus tip vein highlight (7)
      const dither = BAYER4[y & 3][x & 3] * 0.15;
      const level = Math.max(0, Math.min(5, Math.round((shade + dither) * 4.5)));
      buf[y * LOGICAL_SIZE + x] = 2 + level;
    }
  }
}

function drawTwig(buf, cx, cy, twig, swayRad) {
  const ang = (twig.startAngle * Math.PI) / 180 + swayRad * 0.8;
  const x0 = cx + Math.cos(ang) * 29;
  const y0 = cy + Math.sin(ang) * 29;
  const xm = x0 + Math.cos(ang + twig.bend * 0.5) * (twig.len * twig.forkAt);
  const ym = y0 + Math.sin(ang + twig.bend * 0.5) * (twig.len * twig.forkAt);
  const x1 = xm + Math.cos(ang + twig.bend) * (twig.len * (1 - twig.forkAt));
  const y1 = ym + Math.sin(ang + twig.bend) * (twig.len * (1 - twig.forkAt));
  const xf = xm + Math.cos(ang + twig.forkAngle) * (twig.len * 0.48);
  const yf = ym + Math.sin(ang + twig.forkAngle) * (twig.len * 0.48);

  drawLine(buf, x0, y0, xm, ym, 8);
  drawLine(buf, xm, ym, x1, y1, 9);
  drawLine(buf, xm, ym, xf, yf, 9);
  // Subtle sunlit twig highlight pixel
  setPx(buf, (x0 + xm) / 2, (y0 + ym) / 2 - 1, 10);
}

function drawBlossomBud(buf, cx, cy, spot, swayRad) {
  const ang = (spot.angle * Math.PI) / 180 + swayRad;
  const bx = Math.round(cx + Math.cos(ang) * spot.dist);
  const by = Math.round(cy + Math.sin(ang) * spot.dist);
  // Tiny crisp 3x3 pixel tea flower bud with dark calyx base
  setPx(buf, bx, by + 1, 1);
  setPx(buf, bx - 1, by, 34);
  setPx(buf, bx + 1, by, 34);
  setPx(buf, bx, by - 1, 33);
  setPx(buf, bx, by, 33);
}

/**
 * Renders a single frame `f` (0..FRAMES-1) into a LOGICAL_SIZE x LOGICAL_SIZE indexed buffer.
 */
function renderFrame(f, stats) {
  const buf = new Uint8Array(LOGICAL_SIZE * LOGICAL_SIZE); // 0 = transparent
  const t = f / FRAMES; // 0 .. <1
  const tau = Math.PI * 2;

  const cx = 61; // slightly left of 64 to balance right ceramic handle
  const cy = 68; // room above for the falling water drop

  // Contribution-driven fill level (0..1)
  const rawFill = Math.min(1, stats.totalContributions / YEARLY_GOAL);
  // Gentle perceptual curve so early activity is visibly rewarding while 365+ fills to the brim
  const fillLevel = stats.totalContributions <= 0 ? 0 : Math.min(1, 0.14 + 0.86 * Math.pow(rawFill, 0.85));

  // Recent activity drives drop frequency (1 drop/loop calm, 2 drops/loop lively) & steam
  const livelyDrops = stats.recent7 >= 10 ? 2 : 1;
  const steamIntensity = Math.min(1, 0.35 + stats.recent7 / 20);
  const streakFactor = Math.min(1, Math.max(stats.currentStreak, stats.longestStreak * 0.5) / 14);

  // 1. Draw delicate twigs & lush surrounding tea leaves (back layer -> front layer)
  for (const twig of TWIGS) {
    const sway = Math.sin(t * tau + twig.phase) * 0.035;
    drawTwig(buf, cx, cy, twig, sway);
  }

  for (const layer of [0, 1]) {
    for (const leaf of LEAF_LAYOUT) {
      if (leaf.layer !== layer) continue;
      if (rawFill < leaf.minFill) continue;
      // Smoothly scale newly unlocked leaves from 0.72 -> 1.0 as contributions grow
      const growth = Math.min(1, 0.78 + (rawFill - leaf.minFill) * 0.65);
      const sway = Math.sin(t * tau + leaf.phase) * 0.032;
      drawTeaLeaf(buf, cx, cy, leaf, growth, sway);
    }
  }

  // Tiny botanical blossom buds (language accent)
  for (const spot of BLOSSOM_SPOTS) {
    if (rawFill >= spot.minFill) {
      const sway = Math.sin(t * tau + spot.phase) * 0.035;
      drawBlossomBud(buf, cx, cy, spot, sway);
    }
  }

  // 2. Draw right ceramic teacup handle (3 o'clock, matching reference image!)
  const hx0 = cx + 29;
  const hx1 = cx + 43;
  const hyMid = cy;
  for (let y = hyMid - 5; y <= hyMid + 5; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const dy = y - hyMid;
      // Tapered porcelain handle silhouette with softly rounded right tip
      const tipDist = Math.hypot((x - (hx1 - 3.5)) * 0.9, dy);
      const insideHandle = x <= hx1 - 3.5 ? Math.abs(dy) <= 3.6 : tipDist <= 3.6;
      if (!insideHandle) continue;

      const isBorder =
        x <= hx1 - 3.5 ? Math.abs(dy) >= 2.7 : tipDist >= 2.65;
      if (isBorder) {
        buf[y * LOGICAL_SIZE + x] = 11; // crisp porcelain outline
      } else if (dy <= -1.2) {
        buf[y * LOGICAL_SIZE + x] = 18; // bright top highlight
      } else if (dy <= 0.6) {
        buf[y * LOGICAL_SIZE + x] = 16; // ivory porcelain body
      } else if (dy <= 1.8) {
        buf[y * LOGICAL_SIZE + x] = 14; // warm ceramic underside shadow
      } else {
        buf[y * LOGICAL_SIZE + x] = 13; // deep underside
      }
    }
  }

  // 3. Draw top-down white ceramic teacup & dynamic tea level!
  const R_OUTER = 32.2;
  const R_RIM_INNER = 27.6;
  // Tea surface radius expands from 12.5 (low) to 26.8 (brim full, matching reference image!)
  const R_TEA = fillLevel <= 0 ? 0 : 12.5 + fillLevel * (R_RIM_INNER - 0.8 - 12.5);

  // Precompute active water drops & ripples for this frame
  const DROP_IMPACT = 0.34;
  const drops = [];
  for (let k = 0; k < livelyDrops; k++) {
    // Each drop occupies a full seamless cycle offset by k / livelyDrops
    const phase = (t + k / livelyDrops) % 1;
    // 0.00..0.34: falling from top (y=7) down to cup center (cy)
    // 0.34..0.46: splash crown
    // 0.34..0.98: expanding concentric ripples across tea surface
    drops.push({
      phase,
      // Slightly offset landing point for second drop so it feels organic
      ix: cx + (k === 0 ? 0 : 2),
      iy: cy + (k === 0 ? 0 : -2),
    });
  }

  // Orbiting miniature steeped tea leaves (streak-driven gentle circular current, like git-koi!)
  const leafCount = fillLevel <= 0 ? 0 : Math.min(3, 1 + Math.floor(streakFactor * 2.5));
  const steepedLeaves = [];
  for (let i = 0; i < leafCount; i++) {
    const orbitR = R_TEA * (0.34 + 0.19 * i);
    const orbitA = t * tau + i * 2.2;
    steepedLeaves.push({
      x: cx + Math.cos(orbitA) * orbitR,
      y: cy + Math.sin(orbitA) * orbitR,
      ang: orbitA + Math.PI / 2,
    });
  }

  for (let y = cy - 34; y <= cy + 34; y++) {
    for (let x = cx - 34; x <= cx + 34; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r > R_OUTER) continue;

      const dither = BAYER4[y & 3][x & 3];

      // Crisp outer ceramic pixel outline
      if (r >= R_OUTER - 1.15) {
        buf[y * LOGICAL_SIZE + x] = 11;
        continue;
      }

      // Outer white ceramic rim (R_RIM_INNER .. R_OUTER)
      if (r >= R_RIM_INNER) {
        const rimPos = (r - R_RIM_INNER) / (R_OUTER - R_RIM_INNER); // 0 inner .. 1 outer
        // Top-left lighting matches reference image
        const dirLight = (-dx * 0.55 - dy * 0.72) / R_OUTER;
        let shade = 0.78 + dirLight * 0.22;
        if (rimPos < 0.25) shade -= 0.12; // subtle inner lip curve
        else if (rimPos > 0.78) shade -= 0.08;

        const idx = Math.max(14, Math.min(18, Math.round(14 + (shade + dither * 0.14) * 4.2)));
        buf[y * LOGICAL_SIZE + x] = idx;
        continue;
      }

      // Recessed inner porcelain cup wall (between R_TEA and R_RIM_INNER)
      if (r > R_TEA) {
        // Depth increases as r decreases from R_RIM_INNER down toward the cup bottom
        const depth = (R_RIM_INNER - r) / R_RIM_INNER; // 0 at rim .. 1 at center
        // Upper-left inner wall sits in deeper shadow under the rim; lower-right catches soft light
        const wallLight = (dx * 0.52 + dy * 0.62) / R_RIM_INNER;
        const shade = 0.64 - depth * 0.52 + wallLight * 0.28;
        const idx = Math.max(12, Math.min(17, Math.round(12 + (shade + dither * 0.16) * 5.0)));
        buf[y * LOGICAL_SIZE + x] = idx;
        continue;
      }

      // Inside the pale green tea surface (r <= R_TEA)!
      const rn = r / Math.max(1, R_TEA); // 0 center .. 1 meniscus edge
      const ang = Math.atan2(dy, dx);

      // Base creamy pale-green tea shading (matching the exact curved upper-left shadow
      // and warm luminous lower-right center of the user's reference image!)
      const sunDot = (dx * 0.55 + dy * 0.45) / Math.max(1, R_TEA);
      let teaVal = 0.62 + sunDot * 0.22 - Math.pow(rn, 2.2) * 0.34;

      // Soft upper-left inner rim shadow cast onto the tea surface (iconic detail from reference!)
      const upperLeftShadow = Math.max(0, (-dx * 0.72 - dy * 0.68) / Math.max(1, R_TEA));
      if (rn > 0.52) {
        teaVal -= upperLeftShadow * (rn - 0.52) * 0.85;
      }

      // Gentle swirling tea aroma current (subtle harmonic wave rotating slowly like git-koi!)
      const swirl =
        Math.sin(ang * 2 - t * tau + rn * 4.2) * (0.04 + streakFactor * 0.055) * (1 - rn * 0.5);
      teaVal += swirl;

      // Expanding concentric pixel ripples from each falling water drop!
      let rippleSpecular = 0;
      for (const drop of drops) {
        if (drop.phase >= DROP_IMPACT && drop.phase <= 0.98) {
          const rp = (drop.phase - DROP_IMPACT) / (0.98 - DROP_IMPACT); // 0 .. 1
          const dImpact = Math.hypot(x - drop.ix, y - drop.iy);
          const maxR = R_TEA * 1.05;
          // Primary ripple wave + trailing secondary harmonic wave
          const wave1R = rp * maxR;
          const wave2R = Math.max(0, (rp - 0.16) * maxR * 0.92);
          const fade = Math.pow(1 - rp, 1.05);

          const dist1 = dImpact - wave1R;
          if (Math.abs(dist1) < 2.6) {
            const waveHeight = Math.cos((dist1 / 2.6) * Math.PI * 0.5);
            // Leading edge brightens, trailing trough darkens for genuine 3D liquid pixel ripple!
            teaVal += (dist1 > 0 ? 0.38 : -0.32) * waveHeight * fade;
            if (dist1 > -0.3 && dist1 < 1.2 && fade > 0.16) {
              rippleSpecular = Math.max(rippleSpecular, waveHeight * fade);
            }
          }

          if (rp > 0.16) {
            const dist2 = dImpact - wave2R;
            const fade2 = Math.pow(Math.max(0, 1 - (rp - 0.16) / 0.84), 1.15) * 0.72;
            if (Math.abs(dist2) < 2.0) {
              const w2 = Math.cos((dist2 / 2.0) * Math.PI * 0.5);
              teaVal += (dist2 > 0 ? 0.26 : -0.22) * w2 * fade2;
            }
          }
        }

        // Converging pixel shadow on the tea surface while the drop is falling overhead!
        if (drop.phase > 0.04 && drop.phase < DROP_IMPACT) {
          const fp = drop.phase / DROP_IMPACT; // 0 .. 1
          const shX = drop.ix + (1 - fp) * 4;
          const shY = drop.iy + (1 - fp) * 5;
          const shR = 1.4 + (1 - fp) * 1.4;
          if (Math.hypot(x - shX, y - shY) < shR) {
            teaVal -= 0.24 * (0.35 + fp * 0.65);
          }
        }
      }

      // Glossy crescent meniscus highlight along upper-left & right curve (matching reference image!)
      const isRightMeniscus = rn > 0.82 && rn < 0.94 && dx > 0 && Math.abs(ang) < 1.15;
      const isTopLeftMeniscus = rn > 0.84 && rn < 0.93 && ang < -1.1 && ang > -2.55;
      if (isRightMeniscus || isTopLeftMeniscus) {
        teaVal += 0.34;
      }

      // Quantize smoothly with 4x4 Bayer dithering into the 6-step tea ramp (indices 19..24)
      if (rippleSpecular > 0.55) {
        buf[y * LOGICAL_SIZE + x] = 24; // crisp white ripple glint
      } else {
        const teaIdx = Math.max(
          19,
          Math.min(24, Math.round(19 + (teaVal + dither * 0.13) * 5.0))
        );
        buf[y * LOGICAL_SIZE + x] = teaIdx;
      }
    }
  }

  // 4. Tiny steeped tea leaf slivers drifting gently in the circular current
  for (const sl of steepedLeaves) {
    const ux = Math.cos(sl.ang);
    const uy = Math.sin(sl.ang);
    setPx(buf, sl.x - ux, sl.y - uy, 19); // soft submerged tail
    setPx(buf, sl.x, sl.y, 36); // mid steeped leaf
    setPx(buf, sl.x + ux, sl.y + uy, 5); // bright leaf tip
  }

  // 5. Crisp pixel splash crown & falling glistening water drop!
  for (const drop of drops) {
    // Falling phase: teardrop descends vertically from y = 7 -> drop.iy with gravity acceleration
    if (drop.phase >= 0.01 && drop.phase < DROP_IMPACT + 0.005) {
      const fp = (drop.phase - 0.01) / (DROP_IMPACT - 0.005); // 0 .. 1
      const yPos = 7 + (drop.iy - 7) * (fp * fp);
      const xPos = drop.ix;

      // Pixel-art teardrop sprite (gently stretches slightly faster as it nears impact)
      const stretch = fp > 0.55 ? 1 : 0;
      const dx = Math.round(xPos);
      const dy = Math.round(yPos);

      // Teardrop outline & glistening mint-aqua body
      setPx(buf, dx, dy - 4 - stretch, 25); // pointed top tip
      setPx(buf, dx, dy - 3 - stretch, 27);
      setPx(buf, dx - 1, dy - 2 - stretch, 25);
      setPx(buf, dx, dy - 2 - stretch, 28);
      setPx(buf, dx + 1, dy - 2 - stretch, 25);

      if (stretch) {
        setPx(buf, dx - 1, dy - 2, 25);
        setPx(buf, dx, dy - 2, 28);
        setPx(buf, dx + 1, dy - 2, 25);
      }

      setPx(buf, dx - 2, dy - 1, 25);
      setPx(buf, dx - 1, dy - 1, 29); // bright specular glint
      setPx(buf, dx, dy - 1, 28);
      setPx(buf, dx + 1, dy - 1, 26);
      setPx(buf, dx + 2, dy - 1, 25);

      setPx(buf, dx - 2, dy, 25);
      setPx(buf, dx - 1, dy, 28);
      setPx(buf, dx, dy, 27);
      setPx(buf, dx + 1, dy, 26);
      setPx(buf, dx + 2, dy, 25);

      setPx(buf, dx - 1, dy + 1, 25);
      setPx(buf, dx, dy + 1, 26);
      setPx(buf, dx + 1, dy + 1, 25);
      setPx(buf, dx, dy + 2, 25);
    }

    // Impact splash crown (3-4 frames of sparkling pixel droplets!)
    if (drop.phase >= DROP_IMPACT && drop.phase <= DROP_IMPACT + 0.12 && fillLevel > 0) {
      const sp = (drop.phase - DROP_IMPACT) / 0.12; // 0 .. 1
      const spread = 2 + sp * 5.8;
      const arcY = -Math.sin(sp * Math.PI) * 5.8;
      // 4 crisp splashing droplets radiating symmetrically
      const offsets = [
        [-spread, arcY - 1],
        [spread, arcY - 1],
        [-spread * 0.55, arcY - 3],
        [spread * 0.55, arcY - 3],
      ];
      for (const [ox, oy] of offsets) {
        const px = Math.round(drop.ix + ox);
        const py = Math.round(drop.iy + oy);
        setPx(buf, px, py, sp < 0.5 ? 29 : 28);
      }
      // Central rebound bead right after impact
      if (sp > 0.25 && sp < 0.75) {
        setPx(buf, drop.ix, Math.round(drop.iy - Math.sin((sp - 0.25) * Math.PI * 2) * 3), 29);
      }
    }
  }

  // 6. Delicate curling pixel steam wisps drifting softly above the warm tea
  if (fillLevel > 0 && steamIntensity > 0.2) {
    const wisps = [
      { bx: cx - 10, by: cy - 6, phase: 0.0 },
      { bx: cx + 9, by: cy - 4, phase: 0.5 },
    ];
    for (const w of wisps) {
      const sp = (t + w.phase) % 1;
      for (let s = 0; s < 10; s++) {
        const seg = s / 10;
        const life = (sp + seg * 0.45) % 1;
        // Fade cleanly at top and bottom of wisp using pixel-art stippling
        if (life < 0.15 || life > 0.85) continue;
        if ((s + f) % 2 !== 0) continue; // airy, delicate dithered steam
        const sx = Math.round(w.bx + Math.sin(life * tau * 1.5 + w.phase * tau) * 2.6);
        const sy = Math.round(w.by - life * 22);
        if (sy > 4) {
          setPx(buf, sx, sy, 35);
        }
      }
    }
  }

  return buf;
}

/**
 * Nearest-neighbor integer upscaler for razor-sharp pixel art.
 */
function upscaleBuffer(src, srcW, srcH, scale) {
  const dstW = srcW * scale;
  const dstH = srcH * scale;
  const dst = new Uint8Array(dstW * dstH);
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const val = src[y * srcW + x];
      const baseY = y * scale;
      const baseX = x * scale;
      for (let sy = 0; sy < scale; sy++) {
        const rowOffset = (baseY + sy) * dstW + baseX;
        for (let sx = 0; sx < scale; sx++) {
          dst[rowOffset + sx] = val;
        }
      }
    }
  }
  return dst;
}

/**
 * Minimal, standards-compliant GIF89a LZW encoder with transparency & infinite loop.
 */
function encodeGIF(frames, width, height, palette, delayCs) {
  const chunks = [];
  const pushBytes = (...bytes) => chunks.push(Buffer.from(bytes));
  const pushU16 = (v) => chunks.push(Buffer.from([v & 0xff, (v >> 8) & 0xff]));

  // Header
  chunks.push(Buffer.from("GIF89a", "ascii"));

  // Logical Screen Descriptor (64-color global palette -> size field = 5)
  pushU16(width);
  pushU16(height);
  pushBytes(0xf5, 0x00, 0x00); // GCT flag=1, color res=7, sort=0, size=5 (64 entries)

  // Global Color Table (64 * 3 bytes)
  const gct = Buffer.alloc(64 * 3);
  for (let i = 0; i < 64; i++) {
    const [r, g, b] = palette[i] || [0, 0, 0];
    gct[i * 3] = r;
    gct[i * 3 + 1] = g;
    gct[i * 3 + 2] = b;
  }
  chunks.push(gct);

  // NETSCAPE2.0 Application Extension for infinite looping
  pushBytes(0x21, 0xff, 0x0b);
  chunks.push(Buffer.from("NETSCAPE2.0", "ascii"));
  pushBytes(0x03, 0x01, 0x00, 0x00, 0x00);

  const minCodeSize = 6; // 64 colors -> 6-bit codes
  const clearCode = 1 << minCodeSize; // 64
  const eoiCode = clearCode + 1; // 65

  function lzwCompress(pixels) {
    const out = [];
    let bitBuf = 0;
    let bitCount = 0;

    const emit = (code, size) => {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) {
        out.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    };

    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map();

    const resetDict = () => {
      dict = new Map();
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
    };

    emit(clearCode, codeSize);
    let prefix = pixels[0];

    for (let i = 1; i < pixels.length; i++) {
      const k = pixels[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emit(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          emit(clearCode, codeSize);
          resetDict();
        }
        prefix = k;
      }
    }

    emit(prefix, codeSize);
    emit(eoiCode, codeSize);
    if (bitCount > 0) {
      out.push(bitBuf & 0xff);
    }
    return out;
  }

  for (const frame of frames) {
    // Graphic Control Extension: disposal=2 (restore to transparent), transparent index=0
    pushBytes(0x21, 0xf9, 0x04, 0x09);
    pushU16(delayCs);
    pushBytes(0x00, 0x00);

    // Image Descriptor
    pushBytes(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    pushBytes(0x00);

    // Image Data (LZW sub-blocks)
    pushBytes(minCodeSize);
    const compressed = lzwCompress(frame);
    for (let offset = 0; offset < compressed.length; offset += 255) {
      const len = Math.min(255, compressed.length - offset);
      chunks.push(Buffer.from([len]));
      chunks.push(Buffer.from(compressed.slice(offset, offset + len)));
    }
    pushBytes(0x00); // block terminator
  }

  pushBytes(0x3b); // GIF trailer
  return Buffer.concat(chunks);
}

/**
 * Minimal RGBA PNG encoder using Node's built-in zlib (for still tea.png & previews).
 */
function encodePNG(rgba, width, height) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function indexedToRGBA(indexed, width, height, palette, bgRgb = null) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < indexed.length; i++) {
    const idx = indexed[i];
    const o = i * 4;
    if (idx === 0) {
      if (bgRgb) {
        rgba[o] = bgRgb[0];
        rgba[o + 1] = bgRgb[1];
        rgba[o + 2] = bgRgb[2];
        rgba[o + 3] = 255;
      } else {
        rgba[o + 3] = 0;
      }
    } else {
      const [r, g, b] = palette[idx];
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

async function main() {
  let stats;
  try {
    stats = await fetchGitHubProfileStats(USERNAME, TOKEN, YEAR);
    console.log(
      `Fetched ${YEAR} stats for ${USERNAME}: ${stats.totalContributions} contribs, streak ${stats.currentStreak}d (best ${stats.longestStreak}d), recent7=${stats.recent7}, langs=[${stats.topLanguages.join(", ")}]`
    );
  } catch (err) {
    console.warn(`Falling back to sample stats (${err.message}).`);
    stats = buildSampleStats();
  }

  const cultivar = pickCultivar(stats.topLanguages);
  const hasGoldenSheen = stats.currentStreak >= 7 || stats.longestStreak >= 14;
  const palette = buildPalette(cultivar, hasGoldenSheen);

  const outW = LOGICAL_SIZE * SCALE;
  const outH = LOGICAL_SIZE * SCALE;
  const scaledFrames = [];

  for (let f = 0; f < FRAMES; f++) {
    const logical = renderFrame(f, stats);
    scaledFrames.push(upscaleBuffer(logical, LOGICAL_SIZE, LOGICAL_SIZE, SCALE));
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const gifBuf = encodeGIF(scaledFrames, outW, outH, palette, FRAME_DELAY_CS);
  fs.writeFileSync(path.join(OUT_DIR, "tea.gif"), gifBuf);

  // Save representative still PNG (frame 21: mid-ripple)
  const stillRgba = indexedToRGBA(scaledFrames[21], outW, outH, palette, null);
  const pngBuf = encodePNG(stillRgba, outW, outH);
  fs.writeFileSync(path.join(OUT_DIR, "tea.png"), pngBuf);

  // Optional visual contact sheet when PREVIEW_SHEET=1 (for local inspection on dark & light bgs)
  if (process.env.PREVIEW_SHEET === "1") {
    const sampleFrames = [10, 17, 22, 31]; // falling, splash, mid-ripple, outer-ripple
    const cols = sampleFrames.length;
    const sheetW = outW * cols;
    const sheetH = outH * 2;
    const sheet = Buffer.alloc(sheetW * sheetH * 4);
    const bgs = [
      [13, 17, 23], // GitHub dark (#0d1117)
      [255, 255, 255], // GitHub light (#ffffff)
    ];

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < cols; col++) {
        const rgba = indexedToRGBA(scaledFrames[sampleFrames[col]], outW, outH, palette, bgs[row]);
        for (let y = 0; y < outH; y++) {
          const dstY = row * outH + y;
          rgba.copy(
            sheet,
            (dstY * sheetW + col * outW) * 4,
            y * outW * 4,
            (y + 1) * outW * 4
          );
        }
      }
    }
    fs.writeFileSync(path.join(OUT_DIR, "preview-sheet.png"), encodePNG(sheet, sheetW, sheetH));
  }

  const fillPct = Math.min(100, Math.round((stats.totalContributions / YEARLY_GOAL) * 100));
  console.log(
    `Generated git-tea (${cultivar}, ${fillPct}% full) in ${OUT_DIR}/ -> tea.gif (${(gifBuf.length / 1024).toFixed(1)} KB), tea.png (${(pngBuf.length / 1024).toFixed(1)} KB)`
  );
}

main();
