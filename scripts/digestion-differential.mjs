// A differential test of the form against the workflow for the peptides to
// look for (digestion.*, precursors.*; CLAUDE.md §15), on configurations that a
// seeded random generator chooses. The method and the verdicts are those of
// scripts/osprey-differential.mjs, whose header says more: each case is built
// through the UI in a new browser context, its file (or the preview's text,
// when Download is disabled) goes to a stub run of the workflow, and
//
//   - a file the form lets out must complete, and the workflow's log must say of
//     the peptides, and of the warnings, what the form showed;
//   - a setting it refuses for one of the rules in WORKFLOW_ERROR must be stopped
//     with the workflow's error for that rule.
//
// Usage:
//   node scripts/digestion-differential.mjs --proof <dir> [--port 5173]
//        [--seed 20261231] [--count 80] [--only <n>] [--no-stub] [--list]
//
// Exits non-zero on a disagreement.

import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

function option(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const PORT = Number(option('--port') ?? 5173);
const PROOF = option('--proof') === null ? null : resolve(option('--proof'));
const SEED = Number(option('--seed') ?? 20261231);
const COUNT = Number(option('--count') ?? 80);
const ONLY = option('--only') === null ? null : Number(option('--only'));
const RUN_STUB = !process.argv.includes('--no-stub');
const LIST = process.argv.includes('--list');
const BASE = '/nf-skyline-dia-ms-config-gui/';
const URL = `http://localhost:${PORT}${BASE}`;
if (!LIST && (PROOF === null || !existsSync(join(PROOF, 'run-one.sh')))) {
  console.error('--proof <dir> with run-one.sh is required');
  process.exit(2);
}
const resources = PROOF === null ? '/nowhere' : join(PROOF, 'wf', 'test-resources');

// ---------------------------------------------------------------------------
// The generator
// ---------------------------------------------------------------------------

const ENZYMES = ['trypsin', 'trypsin/p', 'lys-c', 'lys-c/p', 'lys-n', 'arg-c', 'asp-n', 'glu-c', 'chymotrypsin'];
const PATHS = {
  missed: 'digestion.missed_cleavages',
  minLength: 'digestion.min_length',
  maxLength: 'digestion.max_length',
  minCharge: 'precursors.min_charge',
  maxCharge: 'precursors.max_charge',
};
const DEFAULTS = { missed: 1, minLength: 8, maxLength: 30, minCharge: 2, maxCharge: 3 };

// Text for the option strings: refused ones, ones refused only when a document
// is made or warned about, and ones that only look like one of them.
const STRINGS = {
  'diann.fasta_digest_params': ["--cut 'K*,!*P'", '--missed-cleavages 2', '--min-pep-len 7 --max-pep-len 40', '--max-pr-charge 4', '--min-pr-charge 1', '--semi', '--semi --met-excision', '--met-excision', '--cuts x', '--Missed-Cleavages 2'],
  'diann.search_params': ['--qvalue 0.01 --max-pr-charge 4', "--cut 'K*'", '--qvalue 0.01 --semi', '--qvalue 0.01 --min-pep-length 7'],
  'carafe.cli_options': ['-fdr 0.01 -enzyme 2', '--miss_c 1', '-maxLength=35', '-min_pep_charge 2 -max_pep_charge 4', '-minLength 7', '-fdr 0.01 -I2L', '--I2L', '-clip_n_m', '--clip_n_m -cor 0.9', '-minlength 7', '-min_pep_mz 400'],
  'osprey.library_params': ['--enzyme 1', '--miss_c=2', '--max-length 40', '--min_pep_charge 2 --max-pep-charge 4', '--i2l', '--i2l --clip-n-m', '--clip_n_m', '--nce 25 --ms-instrument Astral'],
  'osprey.search_params': ['--enzyme 1', '--max_pep_charge=4', '--protein-boost off'],
  'encyclopedia.quant.params': ['-v2scoring -enzyme Lys-C', '-enzyme Trypsin', '-enzymes x', '-v2scoring'],
  'encyclopedia.chromatogram.params': ['-enzyme Lys-C', '-v2scoring'],
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate(seed, count) {
  const rnd = mulberry32(seed);
  const chance = (p) => rnd() < p;
  const from = (list) => list[Math.floor(rnd() * list.length)];
  const between = (low, high) => low + Math.floor(rnd() * (high - low + 1));
  const cases = [];
  for (let n = 1; n <= count; n++) {
    const source = from(['diann', 'diann', 'diann-library', 'carafe-diann', 'carafe-encyclopedia', 'encyclopedia-library', 'osprey', 'osprey-training', 'osprey-library', 'cascadia']);
    // null: the field is not touched. 'cleared': typed into and emptied again.
    const enzyme = chance(0.6) ? from(ENZYMES) : null;
    const settings = {};
    const range = (low, high, from_, to) => {
      const a = between(from_, to);
      const b = between(from_, to);
      // One in eight as drawn, which may be the wrong way round.
      [settings[low], settings[high]] = chance(0.125) || a <= b ? [a, b] : [b, a];
    };
    if (chance(0.5)) settings.missed = between(0, 5);
    if (chance(0.5)) range('minLength', 'maxLength', 7, 50);
    else if (chance(0.3)) settings[from(['minLength', 'maxLength'])] = between(7, 50);
    if (chance(0.5)) range('minCharge', 'maxCharge', 1, 4);
    if (chance(0.2)) settings[from(Object.keys(PATHS))] = 'cleared';
    const strings = {};
    if (chance(0.45)) {
      const own = {
        diann: ['diann.fasta_digest_params', 'diann.fasta_digest_params', 'diann.search_params'],
        'diann-library': ['diann.fasta_digest_params', 'diann.search_params'],
        'carafe-diann': ['carafe.cli_options', 'diann.fasta_digest_params'],
        'carafe-encyclopedia': ['carafe.cli_options', 'diann.fasta_digest_params', 'encyclopedia.quant.params'],
        'encyclopedia-library': ['encyclopedia.quant.params', 'encyclopedia.chromatogram.params'],
        osprey: ['osprey.library_params', 'osprey.library_params', 'osprey.search_params'],
        'osprey-training': ['osprey.library_params'],
        'osprey-library': ['osprey.library_params'],
        cascadia: [],
      }[source];
      if (own.length > 0) {
        const path = from(own);
        strings[path] = from(STRINGS[path]);
      }
    }
    cases.push({ n, source, enzyme, settings, strings, skylineSkip: chance(0.2) });
  }
  return cases;
}

const describe = (c) =>
  [
    c.source,
    c.enzyme ?? '',
    ...Object.entries(c.settings).map(([k, v]) => `${k}=${v}`),
    ...Object.entries(c.strings).map(([k, v]) => `${k}="${v}"`),
    c.skylineSkip ? 'skyline-skip' : '',
  ]
    .filter((x) => x !== '')
    .join(' ');

// The value of a setting that the file should state.
const wanted = (c, key) => (typeof c.settings[key] === 'number' ? c.settings[key] : DEFAULTS[key]);
const libraryOf = (c) => (/library$/.test(c.source) || c.source === 'cascadia' ? 'none-predicted' : c.source.startsWith('carafe') ? 'carafe' : c.source.startsWith('osprey') ? 'osprey' : 'diann');

const refusedOption = (string) => new RegExp(`Parameter \`${string.replace(/\./g, '\\.')}\` contains .*set \`(digestion|precursors)\\.`);
const WORKFLOW_ERROR = {
  'digestion-length-range': /the shortest peptide cannot be above the longest/,
  'precursors-charge-range': /the lowest charge cannot be above the highest/,
  'diann-fasta-digest-digestion-options': refusedOption('diann.fasta_digest_params'),
  'diann-search-params-digestion-options': refusedOption('diann.search_params'),
  'carafe-cli-digestion-options': refusedOption('carafe.cli_options'),
  'osprey-library-params-digestion-options': refusedOption('osprey.library_params'),
  'osprey-search-params-options': /`osprey\.search_params` contains options that cannot be set there/,
  'encyclopedia-quant-digestion-options': refusedOption('encyclopedia.quant.params'),
  'encyclopedia-chromatogram-digestion-options': refusedOption('encyclopedia.chromatogram.params'),
  'library-option-not-in-skyline': /`(--semi|-I2L|--i2l)` in `[a-z._]+`: .*Skyline would leave those peptides out/,
};
const WORKFLOW_WARNING = {
  'first-methionine-not-in-skyline': /makes .* predict peptides from the start of a protein without its first methionine/,
  'digestion-lengths-no-effect': /have no effect in this run: they say which peptides to predict/,
};

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const field = (page, path) => page.locator(`[id="field-${path}"]`);
const preview = (page) => page.locator('aside[aria-label="Config preview"]');
const downloadButton = (page) => preview(page).getByRole('button', { name: 'Download', exact: true });
async function setSwitch(page, path, on) {
  const sw = field(page, path).getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
}
const typeInto = (page, path, text) => field(page, path).locator('input[type="text"], textarea').first().fill(text);
const numberIn = (page, path) => field(page, path).locator('input[type="number"]');
const choose = (page, path, value) => field(page, path).locator('select').selectOption(value);

async function buildAndRead(browser, c) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  try {
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Load config…' }).waitFor();
    const advanced = page.locator('#toggle-advanced');
    if ((await advanced.getAttribute('aria-checked')) !== 'true') await advanced.click();
    await setSwitch(page, 'qc_report.skip', true);

    const engine = c.source.startsWith('osprey') ? 'osprey' : c.source.includes('encyclopedia') ? 'encyclopedia' : c.source === 'cascadia' ? 'cascadia' : 'diann';
    await choose(page, 'search_engine', engine);
    const mzml = engine === 'encyclopedia' || c.source.startsWith('carafe');
    if (engine !== 'cascadia') await typeInto(page, 'fasta', join(resources, 'test.fasta'));
    await typeInto(page, 'quant_spectra_dir', join(resources, mzml ? 'mzml-window' : 'wide-window'));
    await typeInto(page, 'quant_spectra_files', mzml ? '*.mzML' : '*.raw');
    const trained = c.source.startsWith('carafe') || c.source === 'osprey-training';
    await setSwitch(page, 'use_carafe', trained);
    if (trained) {
      await choose(page, 'carafe.source', 'file');
      await typeInto(page, 'carafe.spectra_file', join(resources, 'mzml-window/test_mzml1.mzML'));
    }
    if (c.source.endsWith('-library')) await typeInto(page, 'spectral_library', join(resources, engine === 'osprey' ? 'test.blib' : 'test.dlib'));

    if (c.enzyme) await choose(page, 'digestion.enzyme', c.enzyme);
    for (const [key, value] of Object.entries(c.settings)) {
      await numberIn(page, PATHS[key]).fill(value === 'cleared' ? '9' : String(value));
      if (value === 'cleared') await numberIn(page, PATHS[key]).fill('');
    }
    for (const [path, text] of Object.entries(c.strings)) await typeInto(page, path, text);
    if (c.skylineSkip) await setSwitch(page, 'skyline.skip', true);
    await page.waitForTimeout(150);

    const enabled = await downloadButton(page).isEnabled();
    const banner = (await page.locator('div.sticky.top-0.z-10').locator('ul li button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const shown = { enzyme: await field(page, 'digestion.enzyme').locator('select').inputValue() };
    for (const [key, path] of Object.entries(PATHS)) {
      const input = numberIn(page, path);
      // An emptied field shows the default as its placeholder.
      shown[key] = Number((await input.inputValue()) || (await input.getAttribute('placeholder')));
    }
    const report = await page.evaluate(async (base) => {
      const { useStore } = await import(`${base}src/state/store.ts`);
      const { runValidation } = await import(`${base}src/validation/runValidation.ts`);
      const s = useStore.getState();
      const r = runValidation({ mode: s.mode, values: s.values, touched: s.touched, preservedOuterText: s.preservedOuterText, metadata: s.metadata });
      const ids = (severity) => r.crossFieldIssues.filter((i) => i.severity === severity).map((i) => i.ruleId);
      return { downloadable: r.isDownloadable, fieldErrors: Object.keys(r.fieldErrors), errors: ids('error'), warnings: ids('warning') };
    }, BASE);
    let text = await preview(page).locator('pre').innerText();
    if (enabled) {
      const [dl] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
      text = await readFile(await dl.path(), 'utf8');
    }
    return { enabled, banner, shown, report, text, pageErrors };
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// Stub runs, four at a time
// ---------------------------------------------------------------------------

let running = 0;
const waiting = [];
const slot = () => (running < 4 ? (running++, Promise.resolve()) : new Promise((go) => waiting.push(go)));
const done = () => (waiting.length > 0 ? waiting.shift()() : running--);
async function stubRun(name) {
  await slot();
  const out = await new Promise((resolve_) => {
    const child = spawn('bash', [join(PROOF, 'run-one.sh'), name]);
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.stderr.on('data', (d) => (text += d));
    child.on('close', () => resolve_(text));
  });
  done();
  const logPath = join(PROOF, 'runs', name, 'out.log');
  const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
  return { exit: Number(/exit=(\d+)/.exec(out)?.[1] ?? -1), completed: out.includes(`${name} exit=0`) && /\[SUCCESS\]/.test(log), log, logPath };
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

function verdictOf(c, read, run) {
  if (read.pageErrors.length > 0) return ['DISAGREE-PAGE', `page error: ${read.pageErrors[0]}`];
  if (read.enabled !== read.report.downloadable) return ['DISAGREE-PAGE', 'the button and runValidation differ'];
  const asked = { enzyme: c.enzyme ?? 'trypsin', ...Object.fromEntries(Object.keys(PATHS).map((k) => [k, wanted(c, k)])) };
  if (JSON.stringify(read.shown) !== JSON.stringify(asked)) return ['DISAGREE-PAGE', `shown ${JSON.stringify(read.shown)}, asked for ${JSON.stringify(asked)}`];
  if (run === null) return ['NO-STUB', ''];
  const flat = run.log.replace(/\s+/g, ' ');
  if (read.enabled) {
    if (!run.completed) return ['DISAGREE-ENABLED-STOPPED', run.log.split('\n').filter((l) => /ERROR|^ {2}-/.test(l)).slice(0, 5).join('\n') || `exit=${run.exit}`];
    const wrong = [];
    const says = (line) => { if (!run.log.includes(line)) wrong.push(`no "${line}"`); };
    says(`  Enzyme: ${asked.enzyme} (`);
    says(`  Missed cleavages: at most ${asked.missed}`);
    says(`  Peptide length: ${asked.minLength} to ${asked.maxLength} residues`);
    says(`  Precursor charge: ${asked.minCharge === asked.maxCharge ? asked.minCharge : `${asked.minCharge} to ${asked.maxCharge}`}`);
    // Which program is told: the one that predicts, and Skyline when it runs.
    const told = { diann: 'DIA-NN library prediction:', carafe: 'Carafe:', osprey: 'Osprey library prediction:' };
    for (const [library, text] of Object.entries(told)) {
      if (run.log.includes(`Digestion options of ${text}`) !== (libraryOf(c) === library)) wrong.push(`the line for ${text} is wrong for ${c.source}`);
    }
    if (run.log.includes('Digestion options of Skyline:') === c.skylineSkip) wrong.push('the line for Skyline');
    for (const [id, pattern] of Object.entries(WORKFLOW_WARNING)) {
      const form = read.report.warnings.includes(id);
      if (form !== pattern.test(flat)) wrong.push(`the form ${form ? 'warns' : 'does not warn'} (${id}), the workflow does ${form ? 'not' : ''}`);
    }
    return wrong.length > 0 ? ['DISAGREE-LOG', wrong.join('; ')] : ['OK-COMPLETED', ''];
  }
  const other = [...read.report.fieldErrors, ...read.report.errors.filter((id) => !WORKFLOW_ERROR[id])];
  if (other.length > 0) return ['NOT-COUNTED', other.join(', ')];
  if (run.completed) return ['DISAGREE-REFUSED-COMPLETED', read.report.errors.join(', ')];
  return read.report.errors.some((id) => WORKFLOW_ERROR[id].test(flat))
    ? ['OK-STOPPED', '']
    : ['DISAGREE-OTHER-REASON', `${read.report.errors.join(', ')}; the workflow: ${run.log.split('\n').filter((l) => /ERROR|^ {2}-/.test(l)).slice(0, 4).join(' ')}`];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const cases = generate(SEED, COUNT).filter((c) => ONLY === null || c.n === ONLY);
if (LIST) {
  for (const c of cases) console.log(`${String(c.n).padStart(3, '0')}  ${describe(c)}`);
  process.exit(0);
}
const browser = await chromium.launch();
const results = [];
const pending = [];
try {
  for (const c of cases) {
    const name = `d1-s${SEED}-${String(c.n).padStart(3, '0')}`;
    let read;
    try {
      read = await buildAndRead(browser, c);
    } catch (err) {
      results.push({ n: c.n, name, case: c, verdict: 'DISAGREE-BUILD', detail: String(err?.message ?? err).split('\n').slice(0, 4).join(' | ') });
      continue;
    }
    await writeFile(join(PROOF, 'cases', `${name}.config`), read.text);
    const entry = { n: c.n, name, case: c, read: { ...read, text: undefined } };
    results.push(entry);
    pending.push(
      (RUN_STUB ? stubRun(name) : Promise.resolve(null)).then((run) => {
        [entry.verdict, entry.detail] = verdictOf(c, read, run);
        entry.exit = run?.exit;
      }),
    );
  }
  await Promise.all(pending);
} finally {
  await browser.close();
}
const counts = {};
const firing = {};
for (const r of results) {
  counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
  for (const id of [...(r.read?.report.errors ?? []), ...(r.read?.report.warnings ?? [])]) firing[id] = (firing[id] ?? 0) + 1;
  console.log(`${r.name}  ${r.verdict.padEnd(26)} ${describe(r.case)}  form:[${[...(r.read?.report.fieldErrors ?? []), ...(r.read?.report.errors ?? [])].join(',')}]`);
  if (r.detail) console.log(`      ${r.detail.split('\n').join('\n      ')}`);
}
console.log(`\nseed ${SEED}, ${results.length} case(s): ${Object.entries(counts).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log(`rules and warnings that fired: ${Object.entries(firing).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (ONLY === null) await writeFile(join(PROOF, `d1-differential-s${SEED}.json`), JSON.stringify({ seed: SEED, count: COUNT, results }, null, 1));
process.exit(results.some((r) => r.verdict.startsWith('DISAGREE')) ? 1 : 0);
