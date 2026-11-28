#!/usr/bin/env node
/**
 * git-tea — Living pixel-art green tea for your GitHub profile README.
 *
 * Inspired by git-koi's philosophy, your public GitHub activity shapes a
 * serene, top-down pixel-art teacup surrounded by lush green tea leaves:
 *   - Yearly contributions -> Cup tea fill level & surrounding leaf lushness
 *   - Top languages        -> Tea cultivar infusion tint & tiny blossom buds
 *   - Contribution streak  -> Gentle swirling tea currents
 *   - Recent activity      -> Warm pixel steam & ripple energy
 *
 * A noticeable pixel-art tea leaf floats on the surface with 2D buoyancy and
 * wave physics: water drops fall organically every 30–54 seconds (never >60s),
 * either sending ripples that push, spin, and bob the leaf, or landing
 * directly on the leaf to sink it beneath the tea before it pops back up.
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

const CX = 61;
const CY = 68;
const R_OUTER = 32.2;
const R_RIM_INNER = 27.6;
const DROP_IMPACT = 0.28;

// 4x4 Bayer matrix normalized to [-0.5, 0.5] for crisp retro pixel dithering
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => v / 16 - 0.5));

// Language-driven tea cultivar palettes (anchored in the serene green-tea aesthetic)
const CULTIVARS = {
  sencha: {
    tea: [
      [164, 179, 120],
      [194, 205, 152],
      [216, 223, 178],
      [232, 236, 198],
      [244, 246, 220],
      [252, 253, 240],
    ],
    blossom: [
      [247, 244, 230],
      [230, 222, 194],
    ],
  },
  hojicha: {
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

function lerpRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function buildPalette(cultivarKey) {
  const cultivar = CULTIVARS[cultivarKey] || CULTIVARS.sencha;
  const teaMid = cultivar.tea[3]; // bright creamy tea for underwater blending
  const teaShadow = cultivar.tea[1];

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
    [72, 56, 40],
    [104, 83, 60],
    [134, 110, 82],

    // 11..18: Warm porcelain ceramic cup ramp
    [98, 92, 84],
    [146, 139, 128],
    [176, 169, 157],
    [204, 197, 185],
    [226, 221, 211],
    [241, 238, 231],
    [251, 250, 247],
    [255, 255, 255],

    // 19..24: Green tea liquid ramp (6 smooth steps)
    ...cultivar.tea,

    // 25..29: Falling water drop & splash highlights
    [66, 132, 102],
    [118, 196, 156],
    [174, 230, 200],
    [224, 248, 236],
    [255, 255, 255],

    // 30..32: Soft ceramic highlights
    [204, 197, 185],
    [226, 221, 211],
    [246, 243, 237],

    // 33..34: Delicate botanical blossom buds
    ...cultivar.blossom,

    // 35..36: Warm steam wisp & dark steeped accent
    [238, 242, 232],
    [114, 148, 72],

    // 37..40: Half-submerged floating leaf (blended ~48% into pale tea)
    lerpRgb([31, 52, 20], teaMid, 0.48), // 37: submerged outline
    lerpRgb([70, 112, 41], teaMid, 0.48), // 38: submerged dark blade
    lerpRgb([125, 171, 68], teaMid, 0.46), // 39: submerged bright blade
    lerpRgb([158, 199, 94], teaMid, 0.46), // 40: submerged vein

    // 41..43: Deeply submerged floating leaf (translucent ~76% into pale tea)
    lerpRgb([48, 82, 30], teaMid, 0.74), // 41: deep silhouette edge
    lerpRgb([96, 142, 52], teaMid, 0.78), // 42: deep silhouette body
    lerpRgb([125, 171, 68], teaMid, 0.82), // 43: deep silhouette highlight

    // 44: Soft shadow cast by floating leaf onto the tea surface
    lerpRgb([120, 136, 82], teaShadow, 0.45),
  ];

  while (colors.length < 64) {
    colors.push([0, 0, 0]);
  }
  return colors;
}

// Surrounding tea leaves arranged organically around the cup (faithful to reference image)
const LEAF_LAYOUT = [
  { angle: -152, dist: 31, len: 26, wid: 10.5, curve: 0.16, layer: 1, minFill: 0.0, phase: 0.2 },
  { angle: -102, dist: 31, len: 22, wid: 8.5, curve: -0.14, layer: 1, minFill: 0.0, phase: 1.1 },
  { angle: -24, dist: 31, len: 24, wid: 9.8, curve: -0.16, layer: 1, minFill: 0.0, phase: 2.0 },
  { angle: 152, dist: 30, len: 22, wid: 9.0, curve: -0.12, layer: 1, minFill: 0.0, phase: 3.1 },
  { angle: 56, dist: 31, len: 25, wid: 9.5, curve: 0.14, layer: 1, minFill: 0.0, phase: 4.3 },

  { angle: -124, dist: 31, len: 18, wid: 6.8, curve: 0.18, layer: 0, minFill: 0.1, phase: 0.8 },
  { angle: -172, dist: 30, len: 19, wid: 7.0, curve: -0.08, layer: 0, minFill: 0.12, phase: 1.7 },
  { angle: 174, dist: 30, len: 16, wid: 6.2, curve: 0.1, layer: 0, minFill: 0.18, phase: 2.6 },
  { angle: 18, dist: 31, len: 20, wid: 7.4, curve: 0.1, layer: 0, minFill: 0.15, phase: 3.8 },
  { angle: 34, dist: 31, len: 21, wid: 7.2, curve: -0.12, layer: 1, minFill: 0.22, phase: 4.9 },
  { angle: 78, dist: 31, len: 18, wid: 6.8, curve: -0.14, layer: 0, minFill: 0.25, phase: 5.5 },

  { angle: -82, dist: 31, len: 14, wid: 5.2, curve: -0.18, layer: 0, minFill: 0.35, phase: 0.5 },
  { angle: -8, dist: 31, len: 19, wid: 7.5, curve: 0.08, layer: 0, minFill: 0.42, phase: 2.3 },
  { angle: 44, dist: 32, len: 22, wid: 6.8, curve: 0.16, layer: 0, minFill: 0.52, phase: 4.1 },
  { angle: 132, dist: 32, len: 13, wid: 4.8, curve: 0.2, layer: 0, minFill: 0.62, phase: 3.4 },
];

const TWIGS = [
  { startAngle: -115, len: 18, bend: 0.22, forkAt: 0.55, forkAngle: 0.45, phase: 0.9 },
  { startAngle: 164, len: 17, bend: -0.18, forkAt: 0.5, forkAngle: -0.5, phase: 3.0 },
];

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

  const recent7 = days.slice(-7).reduce((sum, d) => sum + d.count, 0);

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

function makeSeededRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

function computeCupFill(stats) {
  const rawFill = Math.min(1, stats.totalContributions / YEARLY_GOAL);
  const fillLevel =
    stats.totalContributions <= 0
      ? 0
      : Math.min(1, 0.14 + 0.86 * Math.pow(rawFill, 0.85));
  const rTea =
    fillLevel <= 0 ? 0 : 12.5 + fillLevel * (R_RIM_INNER - 0.8 - 12.5);
  return { rawFill, fillLevel, rTea };
}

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

function drawTeaLeaf(buf, cx, cy, leaf, growthScale, swayRad) {
  const ang = (leaf.angle * Math.PI) / 180 + swayRad;
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);

  const bx = cx + Math.cos((leaf.angle * Math.PI) / 180) * (leaf.dist - 3);
  const by = cy + Math.sin((leaf.angle * Math.PI) / 180) * (leaf.dist - 3);
  const len = leaf.len * growthScale;
  const wid = leaf.wid * growthScale;
  if (len < 5) return;

  const pad = Math.ceil(len + wid + 4);
  const minX = Math.max(0, Math.floor(bx - pad));
  const maxX = Math.min(LOGICAL_SIZE - 1, Math.ceil(bx + pad));
  const minY = Math.max(0, Math.floor(by - pad));
  const maxY = Math.min(LOGICAL_SIZE - 1, Math.ceil(by + pad));

  const bw = maxX - minX + 1;
  const inside = new Uint8Array(bw * (maxY - minY + 1));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const rx = x - bx;
      const ry = y - by;
      const u = (rx * cosA + ry * sinA) / len;
      if (u < 0 || u > 1) continue;
      const vRaw = -rx * sinA + ry * cosA;
      const spineV = Math.sin(u * Math.PI) * leaf.curve * len;
      const v = vRaw - spineV;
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
        buf[y * LOGICAL_SIZE + x] = 1;
        continue;
      }

      const rx = x - bx;
      const ry = y - by;
      const u = (rx * cosA + ry * sinA) / len;
      const vRaw = -rx * sinA + ry * cosA;
      const spineV = Math.sin(u * Math.PI) * leaf.curve * len;
      const v = vRaw - spineV;
      const halfW = Math.max(0.5, wid * Math.pow(Math.sin(Math.pow(u, 0.78) * Math.PI), 0.85));
      const vn = v / halfW;

      const light = (-(x - cx) * 0.55 - (y - cy) * 0.65) / 60;
      const sideLight = v * (-sinA * -0.6 + cosA * -0.8) > 0 ? 0.14 : -0.14;
      const distFromCup = Math.hypot(x - cx, y - cy);
      const cupShadow = distFromCup < 36 ? -0.32 * (1 - Math.max(0, distFromCup - 30) / 6) : 0;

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
  setPx(buf, (x0 + xm) / 2, (y0 + ym) / 2 - 1, 10);
}

function drawBlossomBud(buf, cx, cy, spot, swayRad) {
  const ang = (spot.angle * Math.PI) / 180 + swayRad;
  const bx = Math.round(cx + Math.cos(ang) * spot.dist);
  const by = Math.round(cy + Math.sin(ang) * spot.dist);
  setPx(buf, bx, by + 1, 1);
  setPx(buf, bx - 1, by, 34);
  setPx(buf, bx + 1, by, 34);
  setPx(buf, bx, by - 1, 33);
  setPx(buf, bx, by, 33);
}

/**
 * Draws the noticeable miniature pixel-art tea leaf floating inside the cup!
 * Supports rotation (`theta`), wave tilt/bobbing (`z > 0`), and underwater
 * submersion (`z < 0`, shrinking & blending softly beneath the pale tea).
 */
function drawFloatingLeaf(buf, rTea, leaf) {
  if (!leaf || rTea < 6) return;

  const z = Math.max(-1.1, Math.min(0.45, leaf.z));
  // Perspective scale: slightly smaller when submerged deeper in the cup
  const scale = 1 + z * 0.16;
  const len = 9.4 * scale;
  const halfWid = 3.1 * scale;

  // Lift leaf slightly upward on screen when cresting on a wave or popping up
  const drawX = leaf.x;
  const drawY = leaf.y - Math.max(0, z) * 2.2;

  const cosA = Math.cos(leaf.theta);
  const sinA = Math.sin(leaf.theta);

  const pad = Math.ceil(len * 0.75 + 4);
  const minX = Math.max(0, Math.floor(drawX - pad));
  const maxX = Math.min(LOGICAL_SIZE - 1, Math.ceil(drawX + pad));
  const minY = Math.max(0, Math.floor(drawY - pad));
  const maxY = Math.min(LOGICAL_SIZE - 1, Math.ceil(drawY + pad));

  const bw = maxX - minX + 1;
  const mask = new Uint8Array(bw * (maxY - minY + 1));

  // Build crisp tiny almond-leaf mask centered on (drawX, drawY)
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (Math.hypot(x - CX, y - CY) > rTea - 0.8) continue;
      const rx = x - drawX;
      const ry = y - drawY;
      // u in [0, 1] from leaf base to pointed tip
      const u = (rx * cosA + ry * sinA) / len + 0.5;
      if (u < 0 || u > 1) continue;
      const vRaw = -rx * sinA + ry * cosA;
      const spineV = Math.sin(u * Math.PI) * 0.14 * len;
      const v = vRaw - spineV;
      const w = halfWid * Math.pow(Math.sin(Math.pow(u, 0.82) * Math.PI), 0.78);
      if (Math.abs(v) <= w) {
        mask[(y - minY) * bw + (x - minX)] = 1;
      }
    }
  }

  // Depth shading tier: 0 = floating on surface, 1 = half-submerged, 2 = deeply submerged
  const depthTier = z >= -0.28 ? 0 : z >= -0.62 ? 1 : 2;

  // 1. Cast soft shadow beneath the floating leaf when near/above surface
  if (depthTier === 0) {
    const shOff = Math.round(1 + Math.max(0, z) * 2.2);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!mask[(y - minY) * bw + (x - minX)]) continue;
        const sx = x + shOff;
        const sy = y + shOff;
        if (Math.hypot(sx - CX, sy - CY) <= rTea - 0.9) {
          setPx(buf, sx, sy, 44);
        }
      }
    }
  }

  // 2. Tiny leaf stem at the base (only visible when floating or half-submerged)
  if (depthTier <= 1) {
    const stemX0 = drawX - cosA * (len * 0.5);
    const stemY0 = drawY - sinA * (len * 0.5);
    const stemX1 = drawX - cosA * (len * 0.5 + 1.8);
    const stemY1 = drawY - sinA * (len * 0.5 + 1.8);
    if (Math.hypot(stemX1 - CX, stemY1 - CY) <= rTea - 1) {
      drawLine(buf, stemX0, stemY0, stemX1, stemY1, depthTier === 0 ? 2 : 38);
    }
  }

  // 3. Draw floating leaf pixels with crisp outline, folded blade shading & midrib
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y - minY) * bw + (x - minX);
      if (!mask[idx]) continue;

      // Dithered translucency when deeply submerged under the pale tea
      if (depthTier === 2) {
        const subBlend = Math.min(1, (-z - 0.58) / 0.45);
        if (subBlend > 0.45 && ((x + y) & 1) === 0) continue;
      }

      const isEdge =
        x === minX ||
        x === maxX ||
        y === minY ||
        y === maxY ||
        !mask[idx - 1] ||
        !mask[idx + 1] ||
        !mask[idx - bw] ||
        !mask[idx + bw];

      const rx = x - drawX;
      const ry = y - drawY;
      const u = (rx * cosA + ry * sinA) / len + 0.5;
      const vRaw = -rx * sinA + ry * cosA;
      const spineV = Math.sin(u * Math.PI) * 0.14 * len;
      const v = vRaw - spineV;
      const isMidrib = Math.abs(v) < 0.65 && u > 0.16 && u < 0.84;
      const upperHalf = v * (-sinA * -0.6 + cosA * -0.8) > 0;

      if (depthTier === 0) {
        if (isEdge) {
          buf[y * LOGICAL_SIZE + x] = 1; // crisp dark botanical outline
        } else if (isMidrib) {
          buf[y * LOGICAL_SIZE + x] = u > 0.55 ? 7 : 6; // bright sunlit midrib vein
        } else if (upperHalf) {
          buf[y * LOGICAL_SIZE + x] = u > 0.45 ? 5 : 4; // bright upper blade
        } else {
          buf[y * LOGICAL_SIZE + x] = 3; // rich lower blade
        }
      } else if (depthTier === 1) {
        if (isEdge) buf[y * LOGICAL_SIZE + x] = 37;
        else if (isMidrib) buf[y * LOGICAL_SIZE + x] = 40;
        else if (upperHalf) buf[y * LOGICAL_SIZE + x] = 39;
        else buf[y * LOGICAL_SIZE + x] = 38;
      } else {
        if (isEdge) buf[y * LOGICAL_SIZE + x] = 41;
        else if (upperHalf || isMidrib) buf[y * LOGICAL_SIZE + x] = 43;
        else buf[y * LOGICAL_SIZE + x] = 42;
      }
    }
  }

  // 4. Sparkling pop-up droplets right when the leaf breaks back through the surface!
  if (leaf.popSpark > 0) {
    const sp = 1 - leaf.popSpark; // 0 (just broke surface) .. 1 (fading)
    const spread = 2.5 + sp * 4.5;
    const arcY = -Math.sin(sp * Math.PI) * 3.8;
    setPx(buf, leaf.x - spread, leaf.y + arcY - 1, sp < 0.5 ? 29 : 28);
    setPx(buf, leaf.x + spread, leaf.y + arcY - 1, sp < 0.5 ? 29 : 28);
    if (sp < 0.65) {
      setPx(buf, leaf.x, leaf.y + arcY - 2.5, 29);
    }
  }
}

/**
 * Renders a single scene frame with:
 *   - ambientPhase (0..1 continuous gentle tea swirl)
 *   - leafSwayAmp (subtle outer leaf rustle)
 *   - activeDrop (null or { phase, ix, iy, directHit })
 *   - floatingLeaf (physics state: { x, y, theta, z, popSpark, popRipple })
 */
function renderScene(ambientPhase, leafSwayAmp, activeDrop, floatingLeaf, frameIdx, stats) {
  const buf = new Uint8Array(LOGICAL_SIZE * LOGICAL_SIZE);
  const tau = Math.PI * 2;
  const { rawFill, fillLevel, rTea } = computeCupFill(stats);

  const steamIntensity = Math.min(1, 0.35 + stats.recent7 / 20);
  const streakFactor = Math.min(
    1,
    Math.max(stats.currentStreak, stats.longestStreak * 0.5) / 14
  );

  // 1. Twigs & lush surrounding tea leaves
  for (const twig of TWIGS) {
    const sway = Math.sin(ambientPhase * tau + twig.phase) * leafSwayAmp;
    drawTwig(buf, CX, CY, twig, sway);
  }

  for (const layer of [0, 1]) {
    for (const leaf of LEAF_LAYOUT) {
      if (leaf.layer !== layer) continue;
      if (rawFill < leaf.minFill) continue;
      const growth = Math.min(1, 0.78 + (rawFill - leaf.minFill) * 0.65);
      const sway = Math.sin(ambientPhase * tau + leaf.phase) * leafSwayAmp;
      drawTeaLeaf(buf, CX, CY, leaf, growth, sway);
    }
  }

  for (const spot of BLOSSOM_SPOTS) {
    if (rawFill >= spot.minFill) {
      const sway = Math.sin(ambientPhase * tau + spot.phase) * leafSwayAmp;
      drawBlossomBud(buf, CX, CY, spot, sway);
    }
  }

  // 2. Right ceramic handle
  const hx0 = CX + 29;
  const hx1 = CX + 43;
  for (let y = CY - 5; y <= CY + 5; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const dy = y - CY;
      const tipDist = Math.hypot((x - (hx1 - 3.5)) * 0.9, dy);
      const insideHandle = x <= hx1 - 3.5 ? Math.abs(dy) <= 3.6 : tipDist <= 3.6;
      if (!insideHandle) continue;

      const isBorder = x <= hx1 - 3.5 ? Math.abs(dy) >= 2.7 : tipDist >= 2.65;
      if (isBorder) buf[y * LOGICAL_SIZE + x] = 11;
      else if (dy <= -1.2) buf[y * LOGICAL_SIZE + x] = 18;
      else if (dy <= 0.6) buf[y * LOGICAL_SIZE + x] = 16;
      else if (dy <= 1.8) buf[y * LOGICAL_SIZE + x] = 14;
      else buf[y * LOGICAL_SIZE + x] = 13;
    }
  }

  // 3. Top-down white ceramic teacup & dynamic tea liquid
  for (let y = CY - 34; y <= CY + 34; y++) {
    for (let x = CX - 34; x <= CX + 34; x++) {
      const dx = x - CX;
      const dy = y - CY;
      const r = Math.hypot(dx, dy);
      if (r > R_OUTER) continue;

      const dither = BAYER4[y & 3][x & 3];

      if (r >= R_OUTER - 1.15) {
        buf[y * LOGICAL_SIZE + x] = 11;
        continue;
      }

      if (r >= R_RIM_INNER) {
        const rimPos = (r - R_RIM_INNER) / (R_OUTER - R_RIM_INNER);
        const dirLight = (-dx * 0.55 - dy * 0.72) / R_OUTER;
        let shade = 0.78 + dirLight * 0.22;
        if (rimPos < 0.25) shade -= 0.12;
        else if (rimPos > 0.78) shade -= 0.08;
        const idx = Math.max(
          14,
          Math.min(18, Math.round(14 + (shade + dither * 0.14) * 4.2))
        );
        buf[y * LOGICAL_SIZE + x] = idx;
        continue;
      }

      if (r > rTea) {
        const depth = (R_RIM_INNER - r) / R_RIM_INNER;
        const wallLight = (dx * 0.52 + dy * 0.62) / R_RIM_INNER;
        const shade = 0.64 - depth * 0.52 + wallLight * 0.28;
        const idx = Math.max(
          12,
          Math.min(17, Math.round(12 + (shade + dither * 0.16) * 5.0))
        );
        buf[y * LOGICAL_SIZE + x] = idx;
        continue;
      }

      const rn = r / Math.max(1, rTea);
      const ang = Math.atan2(dy, dx);

      const sunDot = (dx * 0.55 + dy * 0.45) / Math.max(1, rTea);
      let teaVal = 0.62 + sunDot * 0.22 - Math.pow(rn, 2.2) * 0.34;

      const upperLeftShadow = Math.max(
        0,
        (-dx * 0.72 - dy * 0.68) / Math.max(1, rTea)
      );
      if (rn > 0.52) {
        teaVal -= upperLeftShadow * (rn - 0.52) * 0.85;
      }

      const swirl =
        Math.sin(ang * 2 - ambientPhase * tau + rn * 4.2) *
        (0.04 + streakFactor * 0.055) *
        (1 - rn * 0.5);
      teaVal += swirl;

      let rippleSpecular = 0;

      // Primary drop ripple waves
      if (activeDrop) {
        const dp = activeDrop.phase;
        if (dp >= DROP_IMPACT && dp <= 0.98) {
          const rp = (dp - DROP_IMPACT) / (0.98 - DROP_IMPACT);
          const dImpact = Math.hypot(x - activeDrop.ix, y - activeDrop.iy);
          const maxR = rTea * 1.15;
          const wave1R = rp * maxR;
          const wave2R = Math.max(0, (rp - 0.16) * maxR * 0.92);
          const fade = Math.pow(1 - rp, 1.05);

          const dist1 = dImpact - wave1R;
          if (Math.abs(dist1) < 2.6) {
            const waveHeight = Math.cos((dist1 / 2.6) * Math.PI * 0.5);
            teaVal += (dist1 > 0 ? 0.38 : -0.32) * waveHeight * fade;
            if (dist1 > -0.3 && dist1 < 1.2 && fade > 0.16) {
              rippleSpecular = Math.max(rippleSpecular, waveHeight * fade);
            }
          }

          if (rp > 0.16) {
            const dist2 = dImpact - wave2R;
            const fade2 =
              Math.pow(Math.max(0, 1 - (rp - 0.16) / 0.84), 1.15) * 0.72;
            if (Math.abs(dist2) < 2.0) {
              const w2 = Math.cos((dist2 / 2.0) * Math.PI * 0.5);
              teaVal += (dist2 > 0 ? 0.26 : -0.22) * w2 * fade2;
            }
          }
        }

        // Converging shadow on the tea surface as the drop falls
        if (dp > 0.04 && dp < DROP_IMPACT) {
          const fp = dp / DROP_IMPACT;
          const shX = activeDrop.ix + (1 - fp) * 4;
          const shY = activeDrop.iy + (1 - fp) * 5;
          const shR = 1.4 + (1 - fp) * 1.4;
          if (Math.hypot(x - shX, y - shY) < shR) {
            teaVal -= 0.24 * (0.35 + fp * 0.65);
          }
        }
      }

      // Secondary pop-up micro-ripple when the submerged leaf pops back through the surface!
      if (floatingLeaf && floatingLeaf.popRipple) {
        const pr = floatingLeaf.popRipple; // { x, y, p (0..1) }
        const dPop = Math.hypot(x - pr.x, y - pr.y);
        const popR = 2.0 + pr.p * (rTea * 0.62);
        const popFade = Math.pow(1 - pr.p, 1.2);
        const distP = dPop - popR;
        if (Math.abs(distP) < 2.2) {
          const h = Math.cos((distP / 2.2) * Math.PI * 0.5);
          teaVal += (distP > 0 ? 0.34 : -0.26) * h * popFade;
          if (distP > -0.2 && distP < 1.0 && popFade > 0.22) {
            rippleSpecular = Math.max(rippleSpecular, h * popFade * 0.9);
          }
        }
      }

      const isRightMeniscus =
        rn > 0.82 && rn < 0.94 && dx > 0 && Math.abs(ang) < 1.15;
      const isTopLeftMeniscus =
        rn > 0.84 && rn < 0.93 && ang < -1.1 && ang > -2.55;
      if (isRightMeniscus || isTopLeftMeniscus) {
        teaVal += 0.34;
      }

      if (rippleSpecular > 0.55) {
        buf[y * LOGICAL_SIZE + x] = 24;
      } else {
        const teaIdx = Math.max(
          19,
          Math.min(24, Math.round(19 + (teaVal + dither * 0.13) * 5.0))
        );
        buf[y * LOGICAL_SIZE + x] = teaIdx;
      }
    }
  }

  // 4. Noticeable floating pixel-art tea leaf with water physics & submersion!
  if (fillLevel > 0 && floatingLeaf) {
    drawFloatingLeaf(buf, rTea, floatingLeaf);
  }

  // 5. Falling glistening water drop & splash crown
  if (activeDrop) {
    const dp = activeDrop.phase;
    if (dp >= 0.01 && dp < DROP_IMPACT + 0.005) {
      const fp = (dp - 0.01) / (DROP_IMPACT - 0.005);
      const yPos = 7 + (activeDrop.iy - 7) * (fp * fp);
      const dx = Math.round(activeDrop.ix);
      const dy = Math.round(yPos);
      const stretch = fp > 0.55 ? 1 : 0;

      setPx(buf, dx, dy - 4 - stretch, 25);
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
      setPx(buf, dx - 1, dy - 1, 29);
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

    if (dp >= DROP_IMPACT && dp <= DROP_IMPACT + 0.12 && fillLevel > 0) {
      const sp = (dp - DROP_IMPACT) / 0.12;
      const spread = 2 + sp * 5.8;
      const arcY = -Math.sin(sp * Math.PI) * 5.8;
      const offsets = [
        [-spread, arcY - 1],
        [spread, arcY - 1],
        [-spread * 0.55, arcY - 3],
        [spread * 0.55, arcY - 3],
      ];
      for (const [ox, oy] of offsets) {
        setPx(buf, activeDrop.ix + ox, activeDrop.iy + oy, sp < 0.5 ? 29 : 28);
      }
      if (sp > 0.25 && sp < 0.75) {
        setPx(
          buf,
          activeDrop.ix,
          activeDrop.iy - Math.sin((sp - 0.25) * Math.PI * 2) * 3,
          29
        );
      }
    }
  }

  // 6. Gentle curling pixel steam wisps kept inside the cup bounds
  if (fillLevel > 0 && steamIntensity > 0.2) {
    const wisps = [
      { bx: CX - 9, by: CY + 4, phase: 0.0 },
      { bx: CX + 9, by: CY + 6, phase: 0.5 },
    ];
    for (const w of wisps) {
      const sp = (ambientPhase * 3 + w.phase) % 1;
      for (let s = 0; s < 8; s++) {
        const life = (sp + (s / 8) * 0.45) % 1;
        if (life < 0.15 || life > 0.85) continue;
        if ((s + frameIdx) % 2 !== 0) continue;
        const sx = Math.round(w.bx + Math.sin(life * tau * 1.5 + w.phase * tau) * 2.2);
        const sy = Math.round(w.by - life * 18);
        if (Math.hypot(sx - CX, sy - CY) < R_RIM_INNER - 2) {
          setPx(buf, sx, sy, 35);
        }
      }
    }
  }

  return buf;
}

/**
 * Simulates real 2D water-surface buoyancy, drag, wave-front push, rotational
 * torque, and direct-hit submersion + buoyant pop-back-up for the floating leaf!
 */
function buildTimeline(stats) {
  const rng = process.env.SEED ? makeSeededRng(process.env.SEED) : () => Math.random();
  const { fillLevel, rTea } = computeCupFill(stats);

  // Two distinct random drop intervals between 30s and 55s (always <= 60s)
  const gap1Sec = 30 + Math.floor(rng() * 26);
  const gap2Sec = 30 + Math.floor(rng() * 26);

  const DROP_FRAMES = 44; // 44 * 70ms = 3.08s
  const DROP_DELAY_CS = 7;
  const CALM_DELAY_CS = 60;

  const leadInSec = 2.0 + rng() * 4.0;
  const dropDurSec = (DROP_FRAMES * DROP_DELAY_CS) / 100;
  const calm1Sec = Math.max(25, gap1Sec - dropDurSec);
  const calm2Sec = Math.max(22, gap2Sec - dropDurSec - leadInSec);

  const events = [];
  let cursorSec = 0;

  const pushCalmSegment = (durationSec) => {
    const steps = Math.max(2, Math.round((durationSec * 100) / CALM_DELAY_CS));
    const stepCs = Math.round((durationSec * 100) / steps);
    for (let i = 0; i < steps; i++) {
      events.push({
        tSec: cursorSec,
        delayCs: stepCs,
        drop: null,
        leafSwayAmp: 0,
      });
      cursorSec += stepCs / 100;
    }
  };

  const pushDropSegment = (dropId, ix, iy) => {
    for (let i = 0; i < DROP_FRAMES; i++) {
      const p = i / (DROP_FRAMES - 1);
      const swayEnvelope = Math.sin(p * Math.PI);
      events.push({
        tSec: cursorSec,
        delayCs: DROP_DELAY_CS,
        drop: { id: dropId, phase: p, ix, iy },
        leafSwayAmp: 0.02 * swayEnvelope,
      });
      cursorSec += DROP_DELAY_CS / 100;
    }
  };

  // Pick truly random drop landing spots inside the tea surface
  const pickRandomDropSpot = () => {
    const maxDropR = Math.max(1, rTea - 4.5);
    const a = rng() * Math.PI * 2;
    const rad = maxDropR * Math.pow(rng(), 0.65);
    return {
      ix: Math.round(CX + Math.cos(a) * rad),
      iy: Math.round(CY + Math.sin(a) * rad),
    };
  };

  const drop1Spot = pickRandomDropSpot();
  const drop2Spot = pickRandomDropSpot();

  pushCalmSegment(leadInSec);
  pushDropSegment(1, drop1Spot.ix, drop1Spot.iy);
  pushCalmSegment(calm1Sec);
  pushDropSegment(2, drop2Spot.ix, drop2Spot.iy);
  pushCalmSegment(calm2Sec);

  const actualTotalSec = cursorSec;
  const tau = Math.PI * 2;
  const maxWanderR = Math.max(3, rTea - 6.5);

  // Random organic wandering current (seamless periodic multi-harmonic drift inside the cup)
  const driftDir = rng() < 0.5 ? 1 : -1;
  const wx1 = 0.42 + rng() * 0.25;
  const wx2 = 0.16 + rng() * 0.22;
  const wx3 = 0.06 + rng() * 0.12;
  const wy1 = 0.42 + rng() * 0.25;
  const wy2 = 0.16 + rng() * 0.22;
  const wy3 = 0.06 + rng() * 0.12;
  const px1 = rng() * tau;
  const px2 = rng() * tau;
  const px3 = rng() * tau;
  const py1 = px1 + (rng() < 0.5 ? 1 : -1) * (0.9 + rng() * 1.1);
  const py2 = rng() * tau;
  const py3 = rng() * tau;
  const yawOffset = rng() * tau;
  const yawAmp = 0.35 + rng() * 0.45;
  const yawPhase = rng() * tau;

  const calmPos = (tSec) => {
    const u = (tSec / actualTotalSec) * tau * driftDir;
    const rawX =
      wx1 * Math.cos(u + px1) +
      wx2 * Math.cos(2 * u + px2) +
      wx3 * Math.cos(3 * u + px3);
    const rawY =
      wy1 * Math.sin(u + py1) +
      wy2 * Math.sin(2 * u + py2) +
      wy3 * Math.sin(3 * u + py3);
    const norm = Math.hypot(rawX, rawY);
    const clampScale = norm > 1 ? 1 / norm : 1;
    return {
      x: CX + rawX * clampScale * maxWanderR,
      y: CY + rawY * clampScale * maxWanderR,
    };
  };

  const calmTarget = (tSec) => {
    const p0 = calmPos(tSec);
    const p1 = calmPos(tSec + 0.25);
    const heading = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const u = (tSec / actualTotalSec) * tau;
    return {
      x: p0.x,
      y: p0.y,
      theta: heading + yawOffset * 0.15 + Math.sin(u * 2 + yawPhase) * yawAmp,
    };
  };

  // Integrate floating-leaf physics forward across every frame with fine sub-stepping
  const init = calmTarget(0);
  const phys = {
    x: init.x,
    y: init.y,
    vx: 0,
    vy: 0,
    theta: init.theta,
    omega: 0,
    z: 0,
    vz: 0,
    popSpark: 0,
    popRipple: null, // { x, y, p }
    directHitApplied: new Set(),
    submergedDeep: false,
  };

  const leafSnapshots = [];
  const maxLeafR = Math.max(2, rTea - 5.2);

  for (let idx = 0; idx < events.length; idx++) {
    const ev = events[idx];
    const dtFrame = ev.delayCs / 100;
    const subSteps = Math.max(1, Math.ceil(dtFrame / 0.025));
    const dt = dtFrame / subSteps;

    for (let s = 0; s < subSteps; s++) {
      const simT = ev.tSec + (s / subSteps) * dtFrame;
      const tgt = calmTarget(simT);

      // 1. Gentle restoring pull toward the calm random tea current + water drag
      const kPull = ev.drop ? 0.45 : 1.15;
      const drag = 2.6;
      let ax = (tgt.x - phys.x) * kPull - phys.vx * drag;
      let ay = (tgt.y - phys.y) * kPull - phys.vy * drag;

      // Angular restoring pull + rotational water damping
      let angErr = ((tgt.theta - phys.theta + Math.PI * 3) % tau) - Math.PI;
      let alpha = angErr * (ev.drop ? 0.9 : 1.8) - phys.omega * 3.2;

      // Vertical buoyancy spring-damper (z = 0 floating, z < 0 submerged, z > 0 cresting)
      let az = -28 * phys.z - 3.6 * phys.vz;

      // 2. Drop & ripple physics!
      if (ev.drop && fillLevel > 0) {
        const dp = ev.drop.phase;
        const dVecX = phys.x - ev.drop.ix;
        const dVecY = phys.y - ev.drop.iy;
        const dist = Math.hypot(dVecX, dVecY);

        if (dp >= DROP_IMPACT) {
          // Pure physical check: did this random drop land directly on the leaf?
          if (!phys.directHitApplied.has(ev.drop.id)) {
            phys.directHitApplied.add(ev.drop.id);
            if (dist <= 5.5) {
              // Direct drop hit: slap the leaf straight down beneath the tea!
              phys.vz -= 7.4;
              phys.omega += (rng() < 0.5 ? 1 : -1) * (2.4 + rng() * 1.8);
              phys.vx += (dVecX / Math.max(1, dist)) * 1.8 + (rng() - 0.5) * 2.2;
              phys.vy += (dVecY / Math.max(1, dist)) * 1.8 + (rng() - 0.5) * 2.2;
              phys.submergedDeep = false;
            }
          }

          // Expanding ripple wave front physics (pushes, tilts/spins, and bobs the leaf!)
          if (dp <= 0.96 && dist > 2.5) {
            const rp = (dp - DROP_IMPACT) / (0.98 - DROP_IMPACT);
            const maxR = rTea * 1.15;
            const wave1R = rp * maxR;
            const wave2R = Math.max(0, (rp - 0.16) * maxR * 0.92);
            const fade = Math.pow(1 - rp, 1.0);
            const nx = dVecX / dist;
            const ny = dVecY / dist;

            // Primary wave front passing across the leaf
            const dist1 = dist - wave1R;
            if (Math.abs(dist1) < 3.4) {
              const crest = Math.cos((dist1 / 3.4) * Math.PI * 0.5);
              // Radial outward push away from splash
              ax += nx * 52 * crest * fade;
              ay += ny * 52 * crest * fade;
              // Torque from wave hitting the leaf blade obliquely
              const cross = Math.cos(phys.theta) * ny - Math.sin(phys.theta) * nx;
              alpha += cross * 26 * crest * fade;
              // Surface heave: gently lifts on leading crest and dips slightly in trough (stays buoyant on surface)
              az += (dist1 > -0.4 ? 12 : -7) * crest * fade;
            }

            // Secondary trailing wave front
            if (rp > 0.16) {
              const dist2 = dist - wave2R;
              const fade2 =
                Math.pow(Math.max(0, 1 - (rp - 0.16) / 0.84), 1.1) * 0.65;
              if (Math.abs(dist2) < 2.6) {
                const crest2 = Math.cos((dist2 / 2.6) * Math.PI * 0.5);
                ax += nx * 24 * crest2 * fade2;
                ay += ny * 24 * crest2 * fade2;
                az += (dist2 > -0.3 ? 7 : -4) * crest2 * fade2;
              }
            }
          }
        }
      }

      const prevZ = phys.z;
      phys.vx += ax * dt;
      phys.vy += ay * dt;
      phys.x += phys.vx * dt;
      phys.y += phys.vy * dt;

      phys.omega += alpha * dt;
      phys.theta += phys.omega * dt;

      phys.vz += az * dt;
      phys.z += phys.vz * dt;
      phys.z = Math.max(-1.05, Math.min(0.42, phys.z));

      // Detect deep submersion -> buoyant surface breach ("pop back up!")
      if (phys.z < -0.52) {
        phys.submergedDeep = true;
      }
      if (phys.submergedDeep && prevZ < -0.08 && phys.z >= -0.08 && phys.vz > 0.6) {
        phys.submergedDeep = false;
        phys.popSpark = 1.0;
        phys.popRipple = { x: phys.x, y: phys.y, p: 0.0 };
      }

      // Soft circular meniscus wall containment (keeps leaf cleanly inside the tea!)
      const relX = phys.x - CX;
      const relY = phys.y - CY;
      const relR = Math.hypot(relX, relY);
      if (relR > maxLeafR && relR > 0.001) {
        const nx = relX / relR;
        const ny = relY / relR;
        phys.x = CX + nx * maxLeafR;
        phys.y = CY + ny * maxLeafR;
        const vn = phys.vx * nx + phys.vy * ny;
        if (vn > 0) {
          phys.vx -= 1.45 * vn * nx;
          phys.vy -= 1.45 * vn * ny;
        }
      }

      // Advance pop-up splash droplets & secondary micro-ripple
      if (phys.popSpark > 0) {
        phys.popSpark = Math.max(0, phys.popSpark - dt / 0.36);
      }
      if (phys.popRipple) {
        phys.popRipple.p += dt / 1.05;
        if (phys.popRipple.p >= 1) {
          phys.popRipple = null;
        }
      }
    }

    leafSnapshots.push({
      x: phys.x,
      y: phys.y,
      theta: phys.theta,
      z: phys.z,
      popSpark: phys.popSpark,
      popRipple: phys.popRipple ? { ...phys.popRipple } : null,
    });
  }

  const frames = events.map((ev, idx) => {
    const ambientPhase = ((ev.tSec / actualTotalSec) * 2) % 1;
    return {
      logical: renderScene(
        ambientPhase,
        ev.leafSwayAmp,
        ev.drop,
        leafSnapshots[idx],
        idx,
        stats
      ),
      delayCs: ev.delayCs,
      dropId: ev.drop ? ev.drop.id : 0,
      dropPhase: ev.drop ? ev.drop.phase : -1,
    };
  });

  return {
    frames,
    gap1Sec,
    gap2Sec,
    totalSec: actualTotalSec,
  };
}

function upscaleRect(src, srcW, rx, ry, rw, rh, scale) {
  const dstW = rw * scale;
  const dstH = rh * scale;
  const dst = new Uint8Array(dstW * dstH);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const val = src[(ry + y) * srcW + (rx + x)];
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
 * Delta-optimized GIF89a LZW encoder with exact disposal 1/2 handling.
 */
function encodeAnimatedGIF(timelineFrames, logicalSize, scale, palette) {
  const width = logicalSize * scale;
  const height = logicalSize * scale;
  const chunks = [];
  const pushBytes = (...bytes) => chunks.push(Buffer.from(bytes));
  const pushU16 = (v) => chunks.push(Buffer.from([v & 0xff, (v >> 8) & 0xff]));

  chunks.push(Buffer.from("GIF89a", "ascii"));
  pushU16(width);
  pushU16(height);
  pushBytes(0xf5, 0x00, 0x00);

  const gct = Buffer.alloc(64 * 3);
  for (let i = 0; i < 64; i++) {
    const [r, g, b] = palette[i] || [0, 0, 0];
    gct[i * 3] = r;
    gct[i * 3 + 1] = g;
    gct[i * 3 + 2] = b;
  }
  chunks.push(gct);

  pushBytes(0x21, 0xff, 0x0b);
  chunks.push(Buffer.from("NETSCAPE2.0", "ascii"));
  pushBytes(0x03, 0x01, 0x00, 0x00, 0x00);

  const minCodeSize = 6;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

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
    if (bitCount > 0) out.push(bitBuf & 0xff);
    return out;
  }

  const n = timelineFrames.length;
  const needsFullFrame = new Array(n).fill(false);
  const disposalAfter = new Array(n).fill(1);
  needsFullFrame[0] = true;
  disposalAfter[n - 1] = 2;

  for (let i = 0; i < n - 1; i++) {
    const cur = timelineFrames[i].logical;
    const nxt = timelineFrames[i + 1].logical;
    let opaqueToTransparent = false;
    for (let p = 0; p < cur.length; p++) {
      if (cur[p] !== 0 && nxt[p] === 0) {
        opaqueToTransparent = true;
        break;
      }
    }
    if (opaqueToTransparent) {
      disposalAfter[i] = 2;
      needsFullFrame[i + 1] = true;
    }
  }

  for (let i = 0; i < n; i++) {
    const cur = timelineFrames[i].logical;
    const delayCs = timelineFrames[i].delayCs;
    const disp = disposalAfter[i];

    let rx = 0;
    let ry = 0;
    let rw = logicalSize;
    let rh = logicalSize;
    let patchLogical = cur;

    if (!needsFullFrame[i]) {
      const prev = timelineFrames[i - 1].logical;
      let minX = logicalSize;
      let minY = logicalSize;
      let maxX = -1;
      let maxY = -1;

      for (let y = 0; y < logicalSize; y++) {
        const row = y * logicalSize;
        for (let x = 0; x < logicalSize; x++) {
          if (cur[row + x] !== prev[row + x]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX < minX) {
        rx = 0;
        ry = 0;
        rw = 1;
        rh = 1;
        patchLogical = new Uint8Array(1);
      } else {
        rx = minX;
        ry = minY;
        rw = maxX - minX + 1;
        rh = maxY - minY + 1;
        patchLogical = new Uint8Array(rw * rh);
        for (let y = 0; y < rh; y++) {
          const srcRow = (ry + y) * logicalSize + rx;
          const dstRow = y * rw;
          for (let x = 0; x < rw; x++) {
            const v = cur[srcRow + x];
            patchLogical[dstRow + x] = v === prev[srcRow + x] ? 0 : v;
          }
        }
      }
    }

    const scaled =
      rw === logicalSize && rh === logicalSize && patchLogical === cur
        ? upscaleRect(cur, logicalSize, 0, 0, logicalSize, logicalSize, scale)
        : upscaleRect(patchLogical, rw, 0, 0, rw, rh, scale);

    const packed = (disp << 2) | 0x01;
    pushBytes(0x21, 0xf9, 0x04, packed);
    pushU16(delayCs);
    pushBytes(0x00, 0x00);

    pushBytes(0x2c);
    pushU16(rx * scale);
    pushU16(ry * scale);
    pushU16(rw * scale);
    pushU16(rh * scale);
    pushBytes(0x00);

    pushBytes(minCodeSize);
    const compressed = lzwCompress(scaled);
    for (let offset = 0; offset < compressed.length; offset += 255) {
      const len = Math.min(255, compressed.length - offset);
      chunks.push(Buffer.from([len]));
      chunks.push(Buffer.from(compressed.slice(offset, offset + len)));
    }
    pushBytes(0x00);
  }

  pushBytes(0x3b);
  return Buffer.concat(chunks);
}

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
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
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

function writeContactSheet(frames, indices, palette, outPath) {
  const outW = LOGICAL_SIZE * SCALE;
  const outH = LOGICAL_SIZE * SCALE;
  const cols = indices.length;
  const sheetW = outW * cols;
  const sheetH = outH;
  const sheet = Buffer.alloc(sheetW * sheetH * 4);
  const bg = [13, 17, 23];

  for (let col = 0; col < cols; col++) {
    const idx = Math.min(frames.length - 1, Math.max(0, indices[col]));
    const scaled = upscaleRect(
      frames[idx].logical,
      LOGICAL_SIZE,
      0,
      0,
      LOGICAL_SIZE,
      LOGICAL_SIZE,
      SCALE
    );
    const rgba = indexedToRGBA(scaled, outW, outH, palette, bg);
    for (let y = 0; y < outH; y++) {
      rgba.copy(
        sheet,
        (y * sheetW + col * outW) * 4,
        y * outW * 4,
        (y + 1) * outW * 4
      );
    }
  }
  fs.writeFileSync(outPath, encodePNG(sheet, sheetW, sheetH));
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
  const palette = buildPalette(cultivar);
  const { frames, gap1Sec, gap2Sec, totalSec } = buildTimeline(stats);

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const gifBuf = encodeAnimatedGIF(frames, LOGICAL_SIZE, SCALE, palette);
  fs.writeFileSync(path.join(OUT_DIR, "tea.gif"), gifBuf);

  const drop1Start = frames.findIndex((f) => f.dropId === 1);
  const drop2Start = frames.findIndex((f) => f.dropId === 2);
  const stillIdx = Math.min(frames.length - 1, Math.max(0, drop1Start + 18));
  const outW = LOGICAL_SIZE * SCALE;
  const outH = LOGICAL_SIZE * SCALE;
  const stillScaled = upscaleRect(
    frames[stillIdx].logical,
    LOGICAL_SIZE,
    0,
    0,
    LOGICAL_SIZE,
    LOGICAL_SIZE,
    SCALE
  );
  const pngBuf = encodePNG(
    indexedToRGBA(stillScaled, outW, outH, palette, null),
    outW,
    outH
  );
  fs.writeFileSync(path.join(OUT_DIR, "tea.png"), pngBuf);

  if (process.env.PREVIEW_PHYSICS === "1") {
    // Sheet 1: Drop 1 ripple physics pushing & bobbing the floating leaf
    writeContactSheet(
      frames,
      [drop1Start + 8, drop1Start + 13, drop1Start + 18, drop1Start + 24, drop1Start + 32],
      palette,
      path.join(OUT_DIR, "physics-ripple-push.png")
    );
    // Sheet 2: Drop 2 direct hit -> sink underwater -> pop back up!
    writeContactSheet(
      frames,
      [
        drop2Start + 9,  // drop falling right toward leaf
        drop2Start + 13, // direct splash impact
        drop2Start + 17, // leaf sinking underwater
        drop2Start + 20, // deeply submerged beneath pale tea
        drop2Start + 24, // popping back up with spark + micro-ripple!
        drop2Start + 31, // settled & bobbing with expanding pop-ripple
      ],
      palette,
      path.join(OUT_DIR, "physics-direct-sink-pop.png")
    );
  }

  const fillPct = Math.min(
    100,
    Math.round((stats.totalContributions / YEARLY_GOAL) * 100)
  );
  console.log(
    `Generated git-tea (${cultivar}, ${fillPct}% full, ${frames.length} frames, ${totalSec.toFixed(1)}s loop, drops every ${gap1Sec}s / ${gap2Sec}s) -> tea.gif (${(gifBuf.length / 1024).toFixed(1)} KB), tea.png (${(pngBuf.length / 1024).toFixed(1)} KB)`
  );
}

main();
