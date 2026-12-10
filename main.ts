// Token Launch Radar entry (Node 22, standard library only, no network).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>),
// scores pre-token protocols with lib/model.ts, writes /output/board.json,
// the dashboard data script, copies dashboard/ and screenshots/ to /output,
// and writes /output/dossier.json last with the vendored make.fun library so
// the gate can rebuild it byte for byte.
//
// Local runs: MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json
// Bare `node main.ts` with no snapshot mounted exits quietly (pipeline smoke test).

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
let inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  const local = join(here, '..', 'kit', 'input', 'snapshot.json');
  if (existsSync(local) && process.env.MAKEFUN_OUTPUT_DIR) {
    inputFile = local;
  } else {
    process.stdout.write('token radar: no snapshot mounted, nothing to do\n');
    process.exit(0);
  }
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board refused locally: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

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

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length}, need 3\n`);
  process.exit(1);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const early = board.filter((r) => r.early).length;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ` +
    `${board.length} rows (${early} early below the floor), top ${board[0]!.name} ` +
    `$${board[0]!.implied_value_usd.toLocaleString('en-US')}\n` +
    `token radar: wrote board.json, data.js, dashboard (${dash.length} files), ` +
    `screenshots (${shots.length}), dossier.json to ${out}\n`,
);
