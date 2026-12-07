// Token launch radar (token-radar-01), Node 22 standard library only.
//
// Reads the sealed snapshot at /input/snapshot.json (or --input <file|dir>),
// ranks every screened pre-token protocol with the peer-multiple model in
// lib/model.ts, writes /output/board.json and /output/data.js, copies this
// repository's dashboard/ and screenshots/ into /output, and writes
// /output/dossier.json with the vendored make.fun library, byte for byte
// the scorer's own copy.  Deterministic: the same snapshot always writes
// the same bytes.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync,
  statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's caps: dossier text 64 KiB, screenshots 3-4 x 512 KiB. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json')
  ? inputArg
  : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}; pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const radar = buildRadar(snapshot);
const issue = boardIssue(radar.rows, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board fails the gate locally: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: radar.rows })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory's regular files, skipping dotfiles, sorted by name. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashboardFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
if (!dashboardFiles.includes('index.html')
  || !dashboardFiles.some((f) => f.endsWith('.css'))
  || !dashboardFiles.some((f) => f.endsWith('.js'))) {
  process.stderr.write(
    `token radar: dashboard/ must hold index.html plus a .css and a .js file, `
    + `found: ${dashboardFiles.join(', ') || 'nothing'}\n`);
  process.exit(1);
}
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  // Board and dashboard are still written so the page can be opened and
  // the three screenshots taken; the gate needs them before submission.
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image(s); the gate wants 3 `
    + '(board, detail, filtered) - board.json and dashboard written, dossier skipped\n');
  process.stdout.write(
    `token radar: ${radar.board_size} rows (${radar.watchlist_size} watchlist, `
    + `${radar.early_size} early) from ${radar.protocol_count} protocols\n`);
  process.exit(0);
}

// The dossier is written last: the scorer rebuilds it and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: DASHBOARD_CAPS,
  }),
);

process.stdout.write(
  `token radar: ${radar.board_size} rows (${radar.watchlist_size} watchlist, `
  + `${radar.early_size} early) from ${radar.protocol_count} protocols, `
  + `snapshot ${radar.as_of}\n`
  + `token radar: wrote board.json, data.js, dashboard (${dashboardFiles.length} files), `
  + `screenshots (${shots.length} images) and dossier.json to ${out}\n`,
);
