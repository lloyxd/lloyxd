#!/usr/bin/env node
/**
 * Generates animated dark & light pixel-art SVGs of a green-tea teacup
 * surrounded by lush tea leaves. A pixel water drop falls from an overhanging
 * leaf into the cup, and the tea level inside the cup reflects the user's
 * GitHub contributions made in the current calendar year.
 *
 * Uses GitHub's GraphQL API via GITHUB_TOKEN when run in GitHub Actions.
 */

import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "lloyxd";
const TOKEN = process.env.GITHUB_TOKEN || "";
const OUT_DIR = process.env.OUT_DIR || "dist";
const YEARLY_GOAL = Math.max(1, Number(process.env.YEARLY_GOAL || 365));
const YEAR = Number(process.env.TARGET_YEAR || new Date().getUTCFullYear());

// Master pixel grid: 192 x 74 logical pixels at P = 4 SVG units each (768 x 296)
const P = 4;
const GRID_W = 192;
const GRID_H = 74;
const SVG_W = GRID_W * P;
const SVG_H = GRID_H * P;

const THEMES = {
  dark: {
    cardBg: "#0d1117",
    cardBorder: "#243026",
    cardInner: "#121914",
    textPrimary: "#e6efe2",
    textSecondary: "#8fa889",
    textMuted: "#566b52",
    accent: "#8bc34a",
    accentBright: "#b5d97c",
    barBg: "#1b261d",
    barBorder: "#324735",
    cupRimLight: "#ffffff",
    cupRimMid: "#f0ece3",
    cupWall: "#e3ddd1",
    cupShadow: "#bfb7a7",
    cupOutline: "#333d33",
    cupGlassBg: "#19221b",
    cupHighlight: "#ffffff",
    saucerShadow: "#090d0a",
    steam: "#dce8d5",
    monthEmpty: "#1b261d",
    monthLevels: ["#1b261d", "#2d4c1e", "#46752b", "#6da33d", "#9fd05e"],
  },
  light: {
    cardBg: "#fafaf5",
    cardBorder: "#d5dec9",
    cardInner: "#f3f6ec",
    textPrimary: "#23331e",
    textSecondary: "#566e4c",
    textMuted: "#879c7d",
    accent: "#4f822b",
    accentBright: "#72a840",
    barBg: "#e4ebd8",
    barBorder: "#bccaa8",
    cupRimLight: "#ffffff",
    cupRimMid: "#f5f2eb",
    cupWall: "#e7e2d7",
    cupShadow: "#c8c0b0",
    cupOutline: "#6b7365",
    cupGlassBg: "#eef2e6",
    cupHighlight: "#ffffff",
    saucerShadow: "#d7dfd0",
    steam: "#9ab08e",
    monthEmpty: "#e4ebd8",
    monthLevels: ["#e4ebd8", "#c2de99", "#8ec15b", "#5c9433", "#36631f"],
  },
};

// Botanical tea-leaf & ceramic palette shared across themes
const LEAF_PALETTE = {
  "1": "#233d17", // deep outline / shadow
  "2": "#355c21", // dark leaf green
  "3": "#4f802e", // mid leaf green
  "4": "#6fa33e", // bright leaf green
  "5": "#98c95b", // sunlit highlight / vein
  "6": "#bfe084", // pale tip highlight
  "b": "#5c452f", // dark twig brown
  "t": "#7d6043", // light twig brown
};

const DROP_PALETTE = {
  "w": "#ffffff",
  "l": "#e3f9ec",
  "m": "#9ce0b8",
  "d": "#58b885",
};

// Crisp 5x7 pixel font
const FONT = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["01110", "10001", "00001", "00110", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

// Pixel-art leaf sprites (inspired by the lush green tea leaves in the reference)
const SPRITE_LEAF_TOP_LEFT = [
  "..11............",
  ".14511..........",
  ".1455411........",
  "..13454311......",
  "...123454311....",
  "....123445431...",
  ".....122344321..",
  "......1122332b1.",
  "........11122bt.",
  "...........11bb.",
];

const SPRITE_LEAF_MID_LEFT = [
  "....11111.......",
  "..114554311.....",
  ".145433454311...",
  "13432223445431..",
  ".1222222334321..",
  "...1112222221b..",
  "......111111bb..",
];

const SPRITE_LEAF_BOT_LEFT = [
  "........11111...",
  ".....111455431..",
  "...114543344321.",
  "..145432234321b.",
  ".134322223211b..",
  "12221111111bb...",
  ".111............",
];

const SPRITE_LEAF_TOP_RIGHT = [
  "............11..",
  "..........11541.",
  "........1145541.",
  "......11345431..",
  "....113454321...",
  "...134544321....",
  "..123443221.....",
  ".1b2332211......",
  ".tb22111........",
  ".bb11...........",
];

const SPRITE_LEAF_MID_RIGHT = [
  ".......11111....",
  ".....113455411..",
  "...113454334541.",
  "..13454432223431",
  "..1234332222221.",
  "..b1222222111...",
  "..bb111111......",
];

const SPRITE_LEAF_BOT_RIGHT = [
  "....111.........",
  "..1145411.......",
  ".1345543211.....",
  ".12344543211....",
  "..12334454321...",
  "...1122344321...",
  ".....11223321...",
  ".......11221....",
  ".........11.....",
];

// Overhanging tea branch & leaf where the water drop forms
const SPRITE_TOP_BRANCH = [
  "bbbbttttbb................................",
  "......bbttbb1111..........................",
  "........bb114554111.......................",
  ".........134544454311.....................",
  "..........1233444543211...................",
  "...........11223344543211.................",
  ".............1112233444321................",
  "................11122334321...............",
  "....................1112221...............",
  "........................111...............",
];

// Falling water/tea droplet (5x7 pixels)
const SPRITE_DROP = [
  "..l..",
  "..l..",
  ".lwm.",
  "lwwmd",
  "lwmml",
  ".mdd.",
  "..d..",
];

async function fetchYearContributions(username, token, year) {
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
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "pixel-tea-contribution-cup",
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

  const cal = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) {
    throw new Error("No contribution calendar returned");
  }

  const days = [];
  for (const w of cal.weeks || []) {
    for (const d of w.contributionDays || []) {
      if (d.date.startsWith(`${year}-`)) {
        days.push({ date: d.date, count: d.contributionCount });
      }
    }
  }

  return computeStats(cal.totalContributions ?? 0, days);
}

function computeStats(totalContributions, days) {
  let activeDays = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  const monthly = new Array(12).fill(0);

  for (const d of days) {
    const monthIdx = Math.max(0, Math.min(11, Number(d.date.slice(5, 7)) - 1));
    monthly[monthIdx] += d.count;
    if (d.count > 0) {
      activeDays += 1;
      currentStreak += 1;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }

  return {
    totalContributions,
    activeDays,
    longestStreak,
    monthly,
  };
}

/**
 * Deterministic fallback for local previews when GITHUB_TOKEN isn't present.
 */
function buildSampleStats() {
  const monthly = [18, 24, 31, 15, 29, 22, 19, 34, 27, 21, 16, 0];
  const total = monthly.reduce((a, b) => a + b, 0);
  return {
    totalContributions: total,
    activeDays: 138,
    longestStreak: 16,
    monthly,
  };
}

/**
 * Helper to draw a pixel rect at logical grid coordinates (gx, gy, gw, gh).
 */
function pxRect(gx, gy, gw, gh, fill, extra = "") {
  return `<rect x="${gx * P}" y="${gy * P}" width="${gw * P}" height="${gh * P}" fill="${fill}"${extra ? " " + extra : ""}/>`;
}

/**
 * Renders a pixel-art sprite (array of strings) at logical (ox, oy),
 * merging horizontal runs of identical colors for compact SVG output.
 */
function renderSprite(sprite, ox, oy, palette, extra = "") {
  const rects = [];
  for (let r = 0; r < sprite.length; r++) {
    const row = sprite[r];
    let c = 0;
    while (c < row.length) {
      const ch = row[c];
      const color = palette[ch];
      if (!color) {
        c++;
        continue;
      }
      let run = 1;
      while (c + run < row.length && row[c + run] === ch) {
        run++;
      }
      rects.push(pxRect(ox + c, oy + r, run, 1, color, extra));
      c += run;
    }
  }
  return rects.join("\n    ");
}

/**
 * Renders crisp pixel text at logical (ox, oy) with integer pixel scale `s`.
 */
function renderPixelText(text, ox, oy, color, s = 1) {
  const upper = String(text).toUpperCase();
  const rects = [];
  let cursor = ox;
  for (const ch of upper) {
    const glyph = FONT[ch] || FONT[" "];
    for (let r = 0; r < glyph.length; r++) {
      const row = glyph[r];
      let c = 0;
      while (c < row.length) {
        if (row[c] !== "1") {
          c++;
          continue;
        }
        let run = 1;
        while (c + run < row.length && row[c + run] === "1") {
          run++;
        }
        rects.push(pxRect(cursor + c * s, oy + r * s, run * s, s, color));
        c += run;
      }
    }
    cursor += 6 * s;
  }
  return rects.join("\n    ");
}

function generateSVG(stats, themeName) {
  const t = THEMES[themeName];
  const fillRatio = Math.min(1, stats.totalContributions / YEARLY_GOAL);
  const fillPct = Math.round(fillRatio * 100);

  // Cup geometry on logical pixel grid (centered around gx = 48)
  const cupLeft = 30;
  const cupRight = 66; // inner width = 34px (31..64)
  const cupTop = 29;
  const cupBottom = 58;
  const innerLeft = cupLeft + 2; // 32
  const innerWidth = cupRight - cupLeft - 4; // 32
  const liquidTopMax = 33; // 100% full
  const liquidBottom = 55; // 0% empty (22 logical pixels max depth)
  const maxLiquidRows = liquidBottom - liquidTopMax; // 22

  const liquidRows =
    stats.totalContributions <= 0
      ? 0
      : Math.max(2, Math.round(fillRatio * maxLiquidRows));
  const surfaceY = liquidBottom - liquidRows; // logical Y of tea surface

  // Drop starts right at overhanging leaf tip (gx = 48 center, gy = 14) and falls to surfaceY
  const dropStartX = 46;
  const dropStartY = 14;
  const dropEndY = Math.max(dropStartY + 8, surfaceY - 5);
  const dropTravelPx = (dropEndY - dropStartY) * P;

  // Build teacup structure (ceramic walls, handle, saucer, cutaway glass front)
  const cupBackRects = [
    // Soft saucer shadow
    pxRect(26, 61, 44, 2, t.saucerShadow, 'opacity="0.7"'),
    pxRect(29, 63, 38, 1, t.saucerShadow, 'opacity="0.45"'),
    // Saucer ceramic rim
    pxRect(27, 59, 42, 2, t.cupWall),
    pxRect(28, 59, 40, 1, t.cupRimLight),
    pxRect(30, 60, 36, 1, t.cupShadow),

    // Cup interior background (dark/light subtle glass cavity)
    pxRect(innerLeft, cupTop + 2, innerWidth, liquidBottom - cupTop - 1, t.cupGlassBg),

    // Handle on the right (matching reference image!)
    pxRect(cupRight, 34, 8, 2, t.cupOutline),
    pxRect(cupRight + 6, 36, 3, 12, t.cupOutline),
    pxRect(cupRight, 48, 8, 2, t.cupOutline),
    pxRect(cupRight, 35, 7, 2, t.cupRimLight),
    pxRect(cupRight + 6, 36, 2, 11, t.cupWall),
    pxRect(cupRight, 47, 7, 2, t.cupShadow),
    pxRect(cupRight + 1, 37, 4, 9, t.cardInner), // handle hole
    pxRect(cupRight + 1, 37, 4, 1, t.cupOutline),
    pxRect(cupRight + 5, 37, 1, 9, t.cupOutline),
    pxRect(cupRight + 1, 46, 4, 1, t.cupOutline),
  ];

  // Dynamic tea liquid inside the cup
  const liquidRects = [];
  if (liquidRows > 0) {
    // Deep tea lower layer
    liquidRects.push(pxRect(innerLeft, surfaceY, innerWidth, liquidRows, "#9bb858"));
    // Mid matcha-green tea layer (upper 65%)
    const midRows = Math.max(1, Math.round(liquidRows * 0.65));
    liquidRects.push(pxRect(innerLeft, surfaceY, innerWidth, midRows, "#bdd27c"));
    // Bright pale green-tea upper glow (upper 30%)
    const brightRows = Math.max(1, Math.round(liquidRows * 0.3));
    liquidRects.push(pxRect(innerLeft, surfaceY, innerWidth, brightRows, "#d8e5a5"));
    // Top creamy meniscus highlight (matching the pale tea in the reference image!)
    liquidRects.push(pxRect(innerLeft, surfaceY, innerWidth, 1, "#eff4d0"));
    liquidRects.push(pxRect(innerLeft + 2, surfaceY + 1, innerWidth - 4, 1, "#e5eec0"));

    // Subtle floating pixel tea leaf on the surface (if enough tea)
    if (liquidRows >= 4) {
      liquidRects.push(pxRect(innerLeft + 5, surfaceY + 1, 4, 1, "#568732"));
      liquidRects.push(pxRect(innerLeft + 6, surfaceY, 2, 1, "#78ad44"));
      liquidRects.push(pxRect(innerLeft + 22, surfaceY + 2, 3, 1, "#4f802e"));
    }

    // Subtle animated pixel surface shimmer
    liquidRects.push(
      `<g class="tea-shimmer">
        ${pxRect(innerLeft + 4, surfaceY, 6, 1, "#ffffff", 'opacity="0.65"')}
        ${pxRect(innerLeft + 18, surfaceY, 4, 1, "#ffffff", 'opacity="0.45"')}
      </g>`
    );
  }

  // Cup front ceramic frame, rim, rounded pixel base & glass shimmer
  const cupFrontRects = [
    // Left & right ceramic walls + outline
    pxRect(cupLeft - 1, cupTop + 1, 1, cupBottom - cupTop - 3, t.cupOutline),
    pxRect(cupLeft, cupTop + 1, 2, cupBottom - cupTop - 2, t.cupRimMid),
    pxRect(cupLeft, cupTop + 1, 1, cupBottom - cupTop - 3, t.cupRimLight),

    pxRect(cupRight, cupTop + 1, 1, cupBottom - cupTop - 3, t.cupOutline),
    pxRect(cupRight - 2, cupTop + 1, 2, cupBottom - cupTop - 2, t.cupWall),
    pxRect(cupRight - 1, cupTop + 1, 1, cupBottom - cupTop - 3, t.cupShadow),

    // Cup bottom ceramic base
    pxRect(cupLeft + 1, cupBottom - 2, cupRight - cupLeft - 2, 2, t.cupWall),
    pxRect(cupLeft + 2, cupBottom - 1, cupRight - cupLeft - 4, 1, t.cupShadow),
    pxRect(cupLeft + 2, cupBottom, cupRight - cupLeft - 4, 1, t.cupOutline),
    pxRect(cupLeft, cupBottom - 2, 1, 1, t.cupOutline),
    pxRect(cupLeft + 1, cupBottom - 1, 1, 1, t.cupOutline),
    pxRect(cupRight - 1, cupBottom - 2, 1, 1, t.cupOutline),
    pxRect(cupRight - 2, cupBottom - 1, 1, 1, t.cupOutline),

    // Top ceramic rim (clean bright white lip)
    pxRect(cupLeft - 1, cupTop - 1, cupRight - cupLeft + 2, 1, t.cupOutline),
    pxRect(cupLeft - 1, cupTop, cupRight - cupLeft + 2, 2, t.cupRimLight),
    pxRect(cupLeft, cupTop + 2, cupRight - cupLeft, 1, t.cupShadow),

    // Vertical glass highlight shimmer on front left
    pxRect(innerLeft + 2, cupTop + 5, 1, 14, t.cupHighlight, 'opacity="0.35"'),
    pxRect(innerLeft + 2, cupTop + 20, 1, 3, t.cupHighlight, 'opacity="0.22"'),

    // Subtle pixel measurement ticks along right inner edge (25%, 50%, 75%)
    pxRect(innerLeft + innerWidth - 2, liquidBottom - Math.round(maxLiquidRows * 0.25), 2, 1, t.cupRimLight, 'opacity="0.35"'),
    pxRect(innerLeft + innerWidth - 3, liquidBottom - Math.round(maxLiquidRows * 0.5), 3, 1, t.cupRimLight, 'opacity="0.45"'),
    pxRect(innerLeft + innerWidth - 2, liquidBottom - Math.round(maxLiquidRows * 0.75), 2, 1, t.cupRimLight, 'opacity="0.35"'),
  ];

  // Splash & ripple at the exact liquid surface
  const splashY = Math.max(cupTop + 3, surfaceY - 1);
  const splashCenter = 48;
  const splashGroup = `
    <g class="drop-splash">
      ${pxRect(splashCenter - 4, splashY - 2, 1, 1, "#eff4d0")}
      ${pxRect(splashCenter - 2, splashY - 3, 1, 1, "#ffffff")}
      ${pxRect(splashCenter + 2, splashY - 3, 1, 1, "#ffffff")}
      ${pxRect(splashCenter + 4, splashY - 2, 1, 1, "#eff4d0")}
      ${pxRect(splashCenter - 5, splashY, 2, 1, "#d8e5a5")}
      ${pxRect(splashCenter + 4, splashY, 2, 1, "#d8e5a5")}
    </g>
    <g class="drop-ripple">
      ${pxRect(splashCenter - 7, surfaceY, 15, 1, "#ffffff", 'opacity="0.7"')}
      ${pxRect(splashCenter - 10, surfaceY + 1, 3, 1, "#eff4d0", 'opacity="0.55"')}
      ${pxRect(splashCenter + 8, surfaceY + 1, 3, 1, "#eff4d0", 'opacity="0.55"')}
    </g>
  `;

  // Warm pixel steam wisps (only when there is tea in the cup)
  const steamGroup =
    liquidRows > 0
      ? `
    <g class="steam-1">
      ${pxRect(39, 22, 1, 2, t.steam)}
      ${pxRect(40, 20, 1, 2, t.steam)}
      ${pxRect(39, 18, 1, 2, t.steam)}
    </g>
    <g class="steam-2">
      ${pxRect(56, 23, 1, 2, t.steam)}
      ${pxRect(55, 21, 1, 2, t.steam)}
      ${pxRect(56, 19, 1, 2, t.steam)}
    </g>`
      : "";

  // Right-side minimalist pixel dashboard
  const panelX = 96;
  const panelRight = 184;
  const barX = panelX;
  const barY = 30;
  const barW = panelRight - panelX; // 88 logical pixels
  const barFillW =
    stats.totalContributions <= 0
      ? 0
      : Math.max(2, Math.round(fillRatio * (barW - 2)));

  const rightAlignX = (str, s = 1) =>
    panelRight - (String(str).length * 6 - 1) * s;

  // Monthly activity mini pixel strip (12 blocks across 88px)
  const maxMonth = Math.max(...stats.monthly, 1);
  const monthBlocks = stats.monthly
    .map((count, i) => {
      const lvl =
        count === 0
          ? 0
          : Math.min(4, Math.max(1, Math.ceil((count / maxMonth) * 4)));
      const bx = panelX + i * 7;
      return pxRect(bx, 56, 5, 4, t.monthLevels[lvl]);
    })
    .join("\n    ");

  const pctStr = `${fillPct}%`;
  const contribVal =
    stats.totalContributions >= YEARLY_GOAL
      ? `${stats.totalContributions}`
      : `${stats.totalContributions}/${YEARLY_GOAL}`;
  const activeVal = `${stats.activeDays}D`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}" shape-rendering="crispEdges" role="img" aria-label="${YEAR} green tea cup at ${fillPct}% based on ${stats.totalContributions} GitHub contributions">
  <defs>
    <style>
      .water-drop {
        transform-box: fill-box;
        transform-origin: center top;
        animation: drop-fall 4.2s infinite;
      }
      @keyframes drop-fall {
        0%, 6% {
          transform: translate(0px, 0px) scale(0.35);
          opacity: 0;
        }
        16% {
          transform: translate(0px, 0px) scale(0.75);
          opacity: 1;
        }
        28% {
          transform: translate(0px, ${P}px) scale(1);
          opacity: 1;
        }
        54% {
          transform: translate(0px, ${dropTravelPx}px) scale(1);
          opacity: 1;
        }
        57%, 100% {
          transform: translate(0px, ${dropTravelPx + P}px) scale(0.4);
          opacity: 0;
        }
      }

      .drop-splash {
        animation: splash-pop 4.2s infinite;
      }
      @keyframes splash-pop {
        0%, 53% { opacity: 0; transform: translateY(${P}px); }
        56% { opacity: 1; transform: translateY(0px); }
        65% { opacity: 0.85; transform: translateY(${-P}px); }
        73%, 100% { opacity: 0; transform: translateY(${P}px); }
      }

      .drop-ripple {
        animation: ripple-glow 4.2s infinite;
      }
      @keyframes ripple-glow {
        0%, 54% { opacity: 0; }
        58% { opacity: 1; }
        74% { opacity: 0.35; }
        82%, 100% { opacity: 0; }
      }

      .tea-shimmer {
        animation: shimmer-slide 4.2s ease-in-out infinite;
      }
      @keyframes shimmer-slide {
        0%, 100% { transform: translateX(0px); }
        50% { transform: translateX(${P * 2}px); }
      }

      .steam-1 {
        animation: steam-rise 5.4s ease-in-out infinite;
      }
      .steam-2 {
        animation: steam-rise 5.4s ease-in-out 2.7s infinite;
      }
      @keyframes steam-rise {
        0% { opacity: 0; transform: translateY(${P * 2}px); }
        30% { opacity: 0.45; transform: translateY(0px); }
        75% { opacity: 0.25; transform: translateY(${-P * 3}px); }
        100% { opacity: 0; transform: translateY(${-P * 5}px); }
      }
    </style>
  </defs>

  <!-- Pixel-bordered frame -->
  ${pxRect(1, 1, GRID_W - 2, GRID_H - 2, t.cardBg)}
  ${pxRect(2, 0, GRID_W - 4, 1, t.cardBorder)}
  ${pxRect(2, GRID_H - 1, GRID_W - 4, 1, t.cardBorder)}
  ${pxRect(0, 2, 1, GRID_H - 4, t.cardBorder)}
  ${pxRect(GRID_W - 1, 2, 1, GRID_H - 4, t.cardBorder)}
  ${pxRect(1, 1, 1, 1, t.cardBorder)}
  ${pxRect(GRID_W - 2, 1, 1, 1, t.cardBorder)}
  ${pxRect(1, GRID_H - 2, 1, 1, t.cardBorder)}
  ${pxRect(GRID_W - 2, GRID_H - 2, 1, 1, t.cardBorder)}

  <!-- Subtle inner panel behind teacup scene -->
  ${pxRect(4, 4, 86, GRID_H - 8, t.cardInner)}

  <!-- Lush pixel tea leaves framing the teacup -->
  <g>
    ${renderSprite(SPRITE_LEAF_TOP_LEFT, 16, 25, LEAF_PALETTE)}
    ${renderSprite(SPRITE_LEAF_MID_LEFT, 12, 39, LEAF_PALETTE)}
    ${renderSprite(SPRITE_LEAF_BOT_LEFT, 15, 50, LEAF_PALETTE)}
    ${renderSprite(SPRITE_LEAF_TOP_RIGHT, 63, 24, LEAF_PALETTE)}
    ${renderSprite(SPRITE_LEAF_MID_RIGHT, 67, 43, LEAF_PALETTE)}
    ${renderSprite(SPRITE_LEAF_BOT_RIGHT, 62, 53, LEAF_PALETTE)}
  </g>

  <!-- Overhanging top tea branch & leaf -->
  <g>
    ${renderSprite(SPRITE_TOP_BRANCH, 24, 5, LEAF_PALETTE)}
  </g>

  <!-- Rising pixel steam -->
  ${steamGroup}

  <!-- Teacup back, saucer & handle -->
  <g>
    ${cupBackRects.join("\n    ")}
  </g>

  <!-- Dynamic green tea liquid level -->
  <g>
    ${liquidRects.join("\n    ")}
  </g>

  <!-- Animated falling pixel water drop -->
  <g class="water-drop">
    ${renderSprite(SPRITE_DROP, dropStartX, dropStartY, DROP_PALETTE)}
  </g>

  <!-- Splash & surface ripple -->
  ${splashGroup}

  <!-- Teacup front ceramic frame & rim -->
  <g>
    ${cupFrontRects.join("\n    ")}
  </g>

  <!-- Right-side pixel stats panel -->
  <g>
    <!-- Header -->
    ${renderPixelText(`${YEAR} TEA BREW`, panelX, 8, t.accentBright, 1)}

    <!-- Big pixel percentage -->
    ${renderPixelText(pctStr, panelX, 17, t.textPrimary, 2)}
    ${renderPixelText("LEVEL", panelX + pctStr.length * 12 + 3, 22, t.textSecondary, 1)}

    <!-- Pixel progress bar -->
    ${pxRect(barX, barY, barW, 6, t.barBorder)}
    ${pxRect(barX + 1, barY + 1, barW - 2, 4, t.barBg)}
    ${barFillW > 0 ? pxRect(barX + 1, barY + 1, barFillW, 4, t.accent) : ""}
    ${barFillW > 0 ? pxRect(barX + 1, barY + 1, barFillW, 1, t.accentBright) : ""}

    <!-- Contribution stats -->
    ${renderPixelText("CONTRIBS", panelX, 39, t.textMuted, 1)}
    ${renderPixelText(contribVal, rightAlignX(contribVal), 39, t.textPrimary, 1)}

    ${renderPixelText("ACTIVE", panelX, 47, t.textMuted, 1)}
    ${renderPixelText(activeVal, rightAlignX(activeVal), 47, t.textSecondary, 1)}

    <!-- 12-month pixel activity strip (Jan-Dec) -->
    ${monthBlocks}
    ${renderPixelText("JAN", panelX, 62, t.textMuted, 1)}
    ${renderPixelText("DEC", panelX + 11 * 7 - 12, 62, t.textMuted, 1)}
  </g>
</svg>
`;
}

async function main() {
  let stats;
  try {
    stats = await fetchYearContributions(USERNAME, TOKEN, YEAR);
    console.log(
      `Fetched ${YEAR} GitHub contributions for ${USERNAME}: ${stats.totalContributions} total, ${stats.activeDays} active days.`
    );
  } catch (err) {
    console.warn(`Falling back to sample stats (${err.message}).`);
    stats = buildSampleStats();
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const darkSvg = generateSVG(stats, "dark");
  const lightSvg = generateSVG(stats, "light");

  fs.writeFileSync(path.join(OUT_DIR, "tea-cup-dark.svg"), darkSvg, "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "tea-cup-light.svg"), lightSvg, "utf8");

  console.log(
    `Generated pixel tea SVGs in ${OUT_DIR}/ (dark: ${(darkSvg.length / 1024).toFixed(1)} KB, light: ${(lightSvg.length / 1024).toFixed(1)} KB)`
  );
}

main();
