#!/usr/bin/env node
/**
 * Generates animated dark & light SVGs of a GitHub contribution grid
 * where a squad of 4 minimalist Ninjago ninjas (Lloyd, Kai, Jay, Zane)
 * slowly patrol the grid and clear active contribution squares.
 *
 * Uses GitHub's GraphQL API via GITHUB_TOKEN when run in GitHub Actions.
 */

import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "lloyxd";
const TOKEN = process.env.GITHUB_TOKEN || "";
const OUT_DIR = process.env.OUT_DIR || "dist";

const CELL = 12;
const GAP = 4;
const STEP = CELL + GAP; // 16px per cell
const PAD_X = 16;
const PAD_Y = 16;
const ROWS = 7;

const THEMES = {
  dark: {
    bg: "transparent",
    empty: "#161b22",
    levels: ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
    barTrack: "#161b22",
    visor: "#0d1117",
  },
  light: {
    bg: "transparent",
    empty: "#ebedf0",
    levels: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
    barTrack: "#ebedf0",
    visor: "#1f2328",
  },
};

// 4 minimalist Ninjago ninjas: Lloyd (Green), Kai (Red), Jay (Blue), Zane (Ice)
const NINJAS = [
  { id: "lloyd", hood: "#22c55e", hoodDark: "#15803d", accent: "#d4af37", eye: "#4ade80" },
  { id: "kai",   hood: "#ef4444", hoodDark: "#b91c1c", accent: "#fca5a5", eye: "#f87171" },
  { id: "jay",   hood: "#38bdf8", hoodDark: "#0369a1", accent: "#fde047", eye: "#7dd3fc" },
  { id: "zane",  hood: "#e2e8f0", hoodDark: "#94a3b8", accent: "#38bdf8", eye: "#38bdf8" },
];

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

async function fetchContributions(username, token) {
  if (!token) {
    throw new Error("GITHUB_TOKEN is not set");
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            weeks {
              contributionDays {
                contributionLevel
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
      "User-Agent": "ninja-contribution-grid",
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const weeks = json.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks || !weeks.length) {
    throw new Error("No contribution weeks returned");
  }

  return weeks.map((week) =>
    week.contributionDays.map((day) => LEVEL_MAP[day.contributionLevel] ?? 0)
  );
}

/**
 * Fallback deterministic grid for local preview when GITHUB_TOKEN isn't present.
 */
function buildSampleGrid(cols = 53) {
  const grid = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let x = 0; x < cols; x++) {
    const col = [];
    for (let y = 0; y < ROWS; y++) {
      const r = rand();
      col.push(r < 0.72 ? 0 : r < 0.84 ? 1 : r < 0.92 ? 2 : r < 0.97 ? 3 : 4);
    }
    grid.push(col);
  }
  return grid;
}

/**
 * Generates Manhattan step-by-step path from `start` through `targets` using
 * greedy nearest-neighbor ordering so each ninja moves smoothly 1 cell at a time.
 */
function buildNinjaPath(start, targets, patrolBounds) {
  const remaining = targets.map((t) => ({ ...t }));
  const pathPoints = [{ x: start.x, y: start.y }];
  let cur = { x: start.x, y: start.y };

  const walkTo = (dest) => {
    while (cur.x !== dest.x || cur.y !== dest.y) {
      if (cur.x !== dest.x) {
        cur = { x: cur.x + Math.sign(dest.x - cur.x), y: cur.y };
      } else {
        cur = { x: cur.x, y: cur.y + Math.sign(dest.y - cur.y) };
      }
      pathPoints.push({ ...cur });
    }
  };

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.abs(remaining[i].x - cur.x) + Math.abs(remaining[i].y - cur.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [next] = remaining.splice(bestIdx, 1);
    walkTo(next);
  }

  // If this ninja had few or no active cells in its slice, add a calm patrol loop
  if (pathPoints.length < 18) {
    const { minX, maxX, yA, yB } = patrolBounds;
    walkTo({ x: minX, y: yA });
    walkTo({ x: maxX, y: yA });
    walkTo({ x: maxX, y: yB });
    walkTo({ x: minX, y: yB });
  }

  // Return calmly toward start for a clean loop
  walkTo(start);
  return pathPoints;
}

function ninjaSprite(ninja, visorColor) {
  // 14x14 crisp miniature ninja head centered over a 12x12 cell (offset -1, -1)
  return `
    <g transform="translate(-1, -1)">
      <rect x="0.5" y="0.5" width="13" height="13" rx="3.2" fill="${ninja.hoodDark}" />
      <path d="M0.5 5.2 Q7 3.8 13.5 5.2 L13.5 3.7 Q13.5 0.5 10.3 0.5 L3.7 0.5 Q0.5 0.5 0.5 3.7 Z" fill="${ninja.hood}" />
      <line x1="1.8" y1="4.4" x2="12.2" y2="4.4" stroke="${ninja.accent}" stroke-width="0.9" stroke-linecap="round" />
      <rect x="2" y="5.6" width="10" height="3.6" rx="1.4" fill="${visorColor}" />
      <rect x="3.5" y="6.8" width="2.4" height="1.2" rx="0.5" fill="${ninja.eye}" />
      <rect x="8.1" y="6.8" width="2.4" height="1.2" rx="0.5" fill="${ninja.eye}" />
    </g>
  `;
}

function generateSVG(grid, themeName) {
  const theme = THEMES[themeName];
  const cols = grid.length;
  const gridWidth = cols * STEP - GAP;
  const gridHeight = ROWS * STEP - GAP;
  const barY = PAD_Y + gridHeight + 18;
  const width = PAD_X * 2 + gridWidth;
  const height = barY + 18;

  // Partition active cells across 4 vertical zones so the 4 ninjas work in parallel
  const zones = [[], [], [], []];
  const activeCells = [];
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < grid[x].length; y++) {
      const level = grid[x][y];
      if (level > 0) {
        const zoneIdx = Math.min(3, Math.floor((x / cols) * 4));
        const cell = { x, y, level };
        zones[zoneIdx].push(cell);
        activeCells.push(cell);
      }
    }
  }

  const starts = [
    { x: 0, y: 1 },
    { x: Math.floor(cols * 0.25), y: 5 },
    { x: Math.floor(cols * 0.5), y: 1 },
    { x: Math.floor(cols * 0.75), y: 5 },
  ];

  const ninjaPaths = NINJAS.map((_, i) => {
    const minX = Math.floor((cols * i) / 4);
    const maxX = Math.min(cols - 1, Math.floor((cols * (i + 1)) / 4) - 1);
    return buildNinjaPath(starts[i], zones[i], {
      minX,
      maxX,
      yA: i % 2 === 0 ? 1 : 5,
      yB: i % 2 === 0 ? 5 : 1,
    });
  });

  // Determine clear time (%) for each active cell based on when its zone's ninja steps on it
  const maxSteps = Math.max(...ninjaPaths.map((p) => p.length), 24);
  // Slow, calm pace: ~0.42s per cell step, clamped between 20s and 48s per full cycle
  const durationSec = Math.max(20, Math.min(48, Math.round(maxSteps * 0.42)));

  const clearTimeMap = new Map();
  ninjaPaths.forEach((p) => {
    const total = Math.max(p.length - 1, 1);
    for (let stepIdx = 0; stepIdx < p.length; stepIdx++) {
      const { x, y } = p[stepIdx];
      const key = `${x}-${y}`;
      if (!clearTimeMap.has(key) && grid[x]?.[y] > 0) {
        // Reserve 92%..100% for brief pause & smooth reset
        const pct = (stepIdx / total) * 90;
        clearTimeMap.set(key, pct);
      }
    }
  });

  // Build CSS keyframes for each ninja
  const cssLines = [];
  ninjaPaths.forEach((p, idx) => {
    // Downsample keyframes slightly if very long to keep SVG compact
    const stride = p.length > 140 ? Math.ceil(p.length / 120) : 1;
    const frames = [];
    const total = Math.max(p.length - 1, 1);
    for (let i = 0; i < p.length; i += stride) {
      const pct = ((i / total) * 92).toFixed(2);
      const px = PAD_X + p[i].x * STEP;
      const py = PAD_Y + p[i].y * STEP;
      frames.push(`${pct}% { transform: translate(${px}px, ${py}px); }`);
    }
    const last = p[p.length - 1];
    const lx = PAD_X + last.x * STEP;
    const ly = PAD_Y + last.y * STEP;
    frames.push(`92%, 100% { transform: translate(${lx}px, ${ly}px); }`);

    cssLines.push(`
      .ninja-${idx} {
        animation: move-${idx} ${durationSec}s linear infinite;
      }
      @keyframes move-${idx} {
        ${frames.join("\n        ")}
      }
    `);
  });

  // Build CSS keyframes for cleared contribution cells
  const cellRects = [];
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < ROWS; y++) {
      const level = grid[x]?.[y] ?? 0;
      const rx = PAD_X + x * STEP;
      const ry = PAD_Y + y * STEP;
      const key = `${x}-${y}`;
      if (level > 0 && clearTimeMap.has(key)) {
        const t = clearTimeMap.get(key);
        const tBefore = Math.max(0, t - 0.1).toFixed(2);
        const tAfter = Math.min(91.5, t + 0.6).toFixed(2);
        const origColor = theme.levels[level];
        cssLines.push(`
          .c-${key} { animation: clr-${key} ${durationSec}s linear infinite; }
          @keyframes clr-${key} {
            0%, ${tBefore}% { fill: ${origColor}; }
            ${tAfter}%, 96% { fill: ${theme.empty}; }
            100% { fill: ${origColor}; }
          }
        `);
        cellRects.push(
          `<rect class="c-${key}" x="${rx}" y="${ry}" width="${CELL}" height="${CELL}" rx="2.5" fill="${origColor}" />`
        );
      } else {
        cellRects.push(
          `<rect x="${rx}" y="${ry}" width="${CELL}" height="${CELL}" rx="2.5" fill="${theme.empty}" />`
        );
      }
    }
  }

  // Bottom progress bar (fills as ninjas clear the board, matching classic snake aesthetic)
  cssLines.push(`
    .progress-fill {
      transform-origin: ${PAD_X}px ${barY}px;
      animation: bar-grow ${durationSec}s linear infinite;
    }
    @keyframes bar-grow {
      0% { transform: scaleX(0); }
      90%, 96% { transform: scaleX(1); }
      100% { transform: scaleX(0); }
    }
  `);

  const ninjaElements = NINJAS.map(
    (n, i) => `<g class="ninja-${i}">${ninjaSprite(n, theme.visor)}</g>`
  ).join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Ninjago squad clearing GitHub contributions">
  <defs>
    <linearGradient id="barGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0e4429" />
      <stop offset="50%" stop-color="#26a641" />
      <stop offset="100%" stop-color="#39d353" />
    </linearGradient>
    <style>
      ${cssLines.join("\n")}
    </style>
  </defs>

  <!-- Contribution grid -->
  <g>
    ${cellRects.join("\n    ")}
  </g>

  <!-- 4 Ninjago ninjas patrolling and clearing contributions -->
  <g>
    ${ninjaElements}
  </g>

  <!-- Bottom progress bar -->
  <rect x="${PAD_X}" y="${barY}" width="${gridWidth}" height="7" rx="3.5" fill="${theme.barTrack}" />
  <rect class="progress-fill" x="${PAD_X}" y="${barY}" width="${gridWidth}" height="7" rx="3.5" fill="url(#barGrad)" />
</svg>
`;
}

async function main() {
  let grid;
  try {
    grid = await fetchContributions(USERNAME, TOKEN);
    console.log(`Fetched live GitHub contribution grid for ${USERNAME} (${grid.length} weeks).`);
  } catch (err) {
    console.warn(`Falling back to sample grid (${err.message}).`);
    grid = buildSampleGrid(53);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const darkSvg = generateSVG(grid, "dark");
  const lightSvg = generateSVG(grid, "light");

  fs.writeFileSync(path.join(OUT_DIR, "ninja-grid-dark.svg"), darkSvg, "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "ninja-grid-light.svg"), lightSvg, "utf8");

  console.log(
    `Generated SVGs in ${OUT_DIR}/ (dark: ${(darkSvg.length / 1024).toFixed(1)} KB, light: ${(lightSvg.length / 1024).toFixed(1)} KB)`
  );
}

main();
