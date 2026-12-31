// A differential test of the form against the workflow for Osprey, on
// configurations that a seeded random generator chooses (CLAUDE.md §14).
// The method is that of scripts/modifications-differential.mjs, which covers
// the other engines; this one is a script of its own so that the seeds of
// that one keep giving the cases on record.
//
// The form's promise: a file it lets the user download starts in the
// workflow, and a setting it refuses for an Osprey reason (or a modification
// reason) is one the workflow stops too, for the same reason. For each
// generated case this script
//
//   1. builds the state in a real Chromium THROUGH THE UI of a running dev
//      server (a new browser context per case, so empty localStorage),
//   2. reads what the page shows: whether Download is enabled, the issues of
//      the validation banner,
//   3. takes the config text: the downloaded file when Download is enabled,
//      the preview's text when it is not,
//   4. gives the text to a stub run of the workflow (run-one.sh of --proof),
//   5. compares.
//
// To say why the form refuses, the script asks the application's own
// runValidation() for the rule ids of the state in the store (a dynamic
// import from the dev server). That classifies only; "enabled" is read from
// the page, and the two are checked against each other.
//
// Verdict of a case:
//   OK-COMPLETED     Download enabled, the workflow completed, and its log
//                    says of the modifications what the screen showed
//   OK-STOPPED       Download disabled only by rules listed in WORKFLOW_ERROR,
//                    and the workflow stopped with the error of one of them
//   DISAGREE-...     anything else that counts (see the summary)
//   NOT-COUNTED      Download disabled by another error as well
//
// Usage:
//   node scripts/osprey-differential.mjs --proof <dir> [--port 5173]
//        [--seed 20261227] [--count 80] [--clean <p>] [--only <n>] [--no-stub] [--list]
//
//   --clean <p>    With probability p a case is made one the workflow should
//                  take (default 0: about one case in five is). Without it
//                  most cases test a refusal; with it, that what the form
//                  lets out starts.
//   --proof <dir>  A folder with run-one.sh <name> (one Nextflow stub run of a
//                  copy of the workflow with cases/<name>.config; prints
//                  "<name> exit=<status>", writes runs/<name>/out.log) and
//                  wf/test-resources/ (the inputs). Cases are written as
//                  cases/o1-s<seed>-<nn>.config, the list of cases and results
//                  as o1-differential-s<seed>.json.
//   --list         Print the generated cases and stop (no browser).
//   --only <n>     Run case n alone.
//   --no-stub      Build and read every case, run no workflow.
//
// Exits non-zero on a disagreement. Requires `@playwright/test`, a Chromium
// it can start (`source tools/env.sh` of the umbrella directory), and
// `npm run dev` on the port.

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
// Made absolute: its paths are typed into the form, and a stub run starts in a folder of its own.
const PROOF = option('--proof') === null ? null : resolve(option('--proof'));
const SEED = Number(option('--seed') ?? 20261227);
const COUNT = Number(option('--count') ?? 80);
const ONLY = option('--only') === null ? null : Number(option('--only'));
const RUN_STUB = !process.argv.includes('--no-stub');
const LIST = process.argv.includes('--list');
const CLEAN = Number(option('--clean') ?? 0);
const BASE = '/nf-skyline-dia-ms-config-gui/';
const URL = `http://localhost:${PORT}${BASE}`;

if (!LIST && (PROOF === null || !existsSync(join(PROOF, 'run-one.sh')))) {
  console.error('--proof <dir> with run-one.sh is required');
  process.exit(2);
}
const resources = PROOF === null ? '/nowhere' : join(PROOF, 'wf', 'test-resources');

// The workflow's table: entry, and whether Osprey's predictor has it.
const TABLE = [
  ['Carbamidomethyl@C', true],
  ['Oxidation@M', true],
  ['Phospho@S', true],
  ['Phospho@T', true],
  ['Phospho@Y', true],
  ['GG@K', true],
  ['Deamidated@N', true],
  ['Deamidated@Q', true],
  ['Acetyl@Protein_N-term', true],
  ['Acetyl@K', true],
  ['Gln->pyro-Glu@N-term:Q', true],
  ['Glu->pyro-Glu@N-term:E', true],
  ['Methyl@K', false],
  ['Methyl@R', false],
  ['Dimethyl@K', false],
  ['Dimethyl@R', false],
  ['Trimethyl@K', false],
  ['Trimethyl@R', false],
].map(([entry, osprey]) => ({ entry, osprey }));
const ENTRIES = TABLE.map((r) => r.entry);

// ---------------------------------------------------------------------------
// The generator
// ---------------------------------------------------------------------------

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

const PATHS = {
  search: 'osprey.search_params',
  library: 'osprey.library_params',
  training: 'osprey.training_params',
};
const BASES = {
  search: '',
  library: '--lf-min-n-frag 2',
  training: '--cor 0.8 --n-ion-min 2 --c-ion-min 2 --valid',
};
// Text typed after the base of an option string. About half hold something
// the workflow refuses there; the others are options it takes.
const INJECT = {
  search: [
    '--threads 4', '--run-fdr 0.05', '--miss-c 2', '--cor 0.8', '--var-mod 2', '--keep-scores-parquet',
    '--no-prefliter', '--protein-boost', '--demux', '--resolution hram', '--run_fdr=0.05', 'stray',
    '--fasta x.fasta', '-o out.blib', '--spectra-cache',
    '--decoys-in-library', '--protein-boost off', '--no-prefilter', '--verbose', '--protein-bonus -0.5',
    '--feature-set default', '--strip-entrapment', '--reconciliation-compaction-fdr=0.05',
  ],
  library: [
    '--enzyme 1', '--max_pep_charge=4', '--device gpu', '--fix-mod 1', '--var-mod=2', '--max_var 2', '--run-fdr 0.05', '--cor 0.9',
    '--decoys-in-library', 'max-length 25', '--enzime 1', '--nce', '--fasta x.fasta', '--training-input a.raw',
    '--ms-instrument Astral --nce 25', '--clip-n-m', '--entrapment', '--ccs', '--lf_top_n_frag=12', '--rt-max 60',
    '--min-pep-mz 400 --max-pep-mz 900', '--timestamp',
  ],
  training: [
    '--miss-c 1', '--var-mod 2', '--run-fdr 0.05', '--training-input a.raw', '--decoys-in-library',
    '--bogus 1', 'cor 0.8', '--nf', '--device cpu', '--ms-instrument Astral',
    '--tf rt', '--seed 7', '--no-masking', '--nf 4 --min-n 4', '--rt-align lowess', '--perf-stats',
  ],
};

// Where the allowed options begin in each list of INJECT (the first ones are refused).
const GOOD_FROM = { search: 15, library: 14, training: 10 };

function generate(seed, count) {
  const rnd = mulberry32(seed);
  const pick = (weighted) => {
    const total = weighted.reduce((s, [, w]) => s + w, 0);
    let x = rnd() * total;
    for (const [value, w] of weighted) {
      x -= w;
      if (x < 0) return value;
    }
    return weighted[weighted.length - 1][0];
  };
  const chance = (p) => rnd() < p;
  const from = (list) => list[Math.floor(rnd() * list.length)];
  const cases = [];
  for (let n = 1; n <= count; n++) {
    // Where the library comes from. The last three are refused shapes.
    const source = pick([
      ['predict', 26], ['train-file-raw', 14], ['train-file-mzml', 8], ['train-dir', 14], ['library-blib', 20],
      ['library-dlib', 5], ['train-file-dzip', 5], ['train-and-library', 5], ['train-nothing-chosen', 3],
    ]);
    const quant = pick([['raw', 75], ['mzml', 25]]);
    // Vendor RAW read directly: mostly with demultiplexing turned off, as it must be.
    const vendorRaw = quant === 'raw' && chance(0.25) ? (chance(0.8) ? 'no-demux' : 'demux-left-on') : 'no';
    // 'other-name': a file that is there and is not named .fasta or .fa, which Osprey
    // predicts nothing from and does not mind beside a library of the user's.
    const fasta = pick([['fasta', 88], ['other-name', 7], ['none', 5]]);
    const narrow = chance(0.06);
    const gpu = chance(0.25);
    // The settings with a field of their own.
    const resolution = pick([[null, 60], ['hram', 25], ['unit', 15]]);
    const tolerance = pick([['neither', 60], ['both', 25], ['tolerance-only', 8], ['unit-only', 7]]);
    const fdr = chance(0.25);
    const levels = chance(0.2);
    // The three option strings: each is typed with probability 0.3, so that most cases have one or none.
    const strings = {};
    for (const kind of ['search', 'library', 'training']) {
      if (!chance(0.3)) continue;
      const parts = [from(INJECT[kind])];
      if (chance(0.3)) parts.push(from(INJECT[kind]));
      strings[kind] = `${chance(0.8) ? BASES[kind] : ''} ${parts.join(' ')}`.trim();
    }
    // Modifications: a friendly case draws from what Osprey's predictor can do.
    const fixed = chance(0.8);
    const friendly = chance(0.7);
    const predicts = !source.startsWith('library') && source !== 'train-and-library';
    const pool = !friendly || !predicts ? ENTRIES : TABLE.filter((r) => r.osprey).map((r) => r.entry);
    const size = pick([[0, 40], [1, 25], [2, 18], [3, 10], [4, 7]]);
    const chosen = new Set();
    let guard = 0;
    while (chosen.size < size && guard++ < 200) chosen.add(from(pool));
    if (friendly && fixed) chosen.delete('Carbamidomethyl@C');
    const variable = ENTRIES.filter((e) => chosen.has(e));
    const max = 1 + Math.floor(rnd() * 5);
    const skylineSkip = chance(0.15);
    const c = { n, source, quant, vendorRaw, fasta, narrow, gpu, resolution, tolerance, fdr, levels, strings, fixed, variable, max, skylineSkip };
    // --clean <p>: with that probability a case is made one the workflow should
    // take: every refused shape is replaced by an allowed one. Drawn last, and
    // not at all without the option, so that the cases of a seed are the same
    // with and without it up to this draw.
    if (CLEAN > 0 && chance(CLEAN)) {
      c.clean = true;
      if (!['predict', 'train-file-raw', 'train-file-mzml', 'train-dir', 'library-blib'].includes(c.source)) {
        c.source = from(['predict', 'train-file-raw', 'train-dir', 'library-blib']);
      }
      if (c.vendorRaw === 'demux-left-on') c.vendorRaw = 'no-demux';
      if (c.fasta === 'none' || (c.fasta === 'other-name' && c.source !== 'library-blib')) c.fasta = 'fasta';
      c.narrow = false;
      if (c.tolerance.endsWith('-only')) c.tolerance = 'both';
      for (const kind of Object.keys(c.strings)) {
        const good = INJECT[kind].slice(GOOD_FROM[kind]);
        const parts = [from(good)];
        if (chance(0.4)) parts.push(from(good.filter((g) => g !== parts[0])));
        c.strings[kind] = `${chance(0.8) ? BASES[kind] : ''} ${parts.join(' ')}`.trim();
      }
      // --decoys-in-library says that a library of the user's holds its decoys; with a
      // predicted library the workflow adds it itself. Both are allowed.
      const able = c.source === 'library-blib' ? ENTRIES : TABLE.filter((r) => r.osprey).map((r) => r.entry);
      c.variable = c.variable.filter((e) => able.includes(e) && !(c.fixed && e === 'Carbamidomethyl@C'));
      // One of two modifications of the same whole-number mass on one residue goes.
      if (c.variable.includes('Acetyl@K')) c.variable = c.variable.filter((e) => e !== 'Trimethyl@K');
      if (c.variable.includes('Acetyl@Protein_N-term')) c.variable = c.variable.filter((e) => !e.startsWith('Trimethyl@'));
    }
    cases.push(c);
  }
  return cases;
}

function describe(c) {
  return [
    c.source,
    `quant=${c.quant}`,
    c.vendorRaw === 'no' ? '' : `vendor-raw(${c.vendorRaw})`,
    c.fasta === 'fasta' ? '' : `fasta=${c.fasta}`,
    c.narrow ? 'narrow' : '',
    c.gpu ? 'gpu' : '',
    c.resolution ? `res=${c.resolution}` : '',
    c.tolerance === 'neither' ? '' : `tol=${c.tolerance}`,
    c.fdr ? 'fdr' : '',
    c.levels ? 'levels' : '',
    ...Object.entries(c.strings).map(([k, v]) => `${k}="${v}"`),
    c.fixed ? '' : 'no-fixed',
    c.variable.length > 0 ? `var=[${c.variable.join(',')}] max=${c.max}` : '',
    c.skylineSkip ? 'skyline-skip' : '',
    c.clean ? '(clean)' : '',
  ]
    .filter((x) => x !== '')
    .join(' ');
}

// ---------------------------------------------------------------------------
// The form's rules that can refuse a generated case, and the workflow's error
// for each. A case refused only by these is counted; the workflow must stop
// it with the error of one of them.
// ---------------------------------------------------------------------------

const WORKFLOW_ERROR = {
  'osprey-search-params-options': /`osprey\.search_params` contains options that cannot be set there/,
  'osprey-library-params-options': /`osprey\.library_params` contains .*which cannot be set there\. It holds only the options of library prediction/,
  'osprey-training-params-options': /`osprey\.training_params` contains .*which cannot be set there/,
  'osprey-option-syntax': /`osprey\.(search|library|training)_params` is not a list of Osprey options that can be used/,
  'osprey-library-params-modification-options': /`osprey\.library_params` contains .*which cannot be set there\. The workflow writes (this option|these options) of Osprey itself/,
  'osprey-library-params-digestion-options': /`osprey\.library_params` contains .*which cannot be set there\. The workflow writes (this option|these options) of Osprey itself/,
  'osprey-no-empirical-library': /`chromatogram_library_spectra_dir` cannot be used with search_engine = 'osprey'/,
  'osprey-library-format': /`spectral_library` must be a \.blib, a DIA-NN \.tsv or a DIA-NN 2 \.parquet library/,
  'osprey-fasta-name': /`fasta` must name a \.fasta or \.fa file when Osprey predicts/,
  'osprey-fragment-tolerance-unit': /`osprey\.fragment_tolerance` and `osprey\.fragment_unit` must be set together/,
  'osprey-training-and-library': /cannot both be set with search_engine = 'osprey'/,
  'osprey-training-file-type': /`carafe\.spectra_file` must be a \.raw or \.mzML file when search_engine = 'osprey'/,
  'fasta-required-when-searching': /'fasta' is required when using osprey/,
  'vendor-raw-demultiplex': /`msconvert\.do_demultiplex` cannot be true when `use_vendor_raw` is true/,
  'modifications-fixed-and-variable': /in both `modifications\.fixed` and `modifications\.variable`/,
  'modifications-same-mass': /same whole-number mass/,
  'modifications-library-source': /, which Osprey's library predictor cannot do\./,
};

// ---------------------------------------------------------------------------
// Page helpers (selectors as in scripts/modifications-differential.mjs)
// ---------------------------------------------------------------------------

const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';
const MAX = 'modifications.max_variable';

const field = (page, path) => page.locator(`[id="field-${path}"]`);
const box = (page, list, entry) => field(page, list).getByRole('checkbox', { name: entry, exact: true });
const preview = (page) => page.locator('aside[aria-label="Config preview"]');
const downloadButton = (page) => preview(page).getByRole('button', { name: 'Download', exact: true });
const issues = (page) => page.locator('div.sticky.top-0.z-10').locator('ul li button');

async function setSwitch(page, path, on) {
  const sw = field(page, path).getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
}
async function typeInto(page, path, text) {
  await field(page, path).locator('input[type="text"], textarea').first().fill(text);
}
async function typeNumber(page, path, value) {
  await field(page, path).locator('input[type="number"]').fill(String(value));
}
async function choose(page, path, value) {
  await field(page, path).locator('select').selectOption(value);
}
async function tickedEntries(page, list) {
  return await field(page, list)
    .locator('input[type="checkbox"]')
    .evaluateAll((els) => els.filter((e) => e.checked).map((e) => e.getAttribute('aria-label')));
}

// Builds one case through the UI and reads the page.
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

    // A new form: DIA-NN, the Carafe switch on.
    await setSwitch(page, 'qc_report.skip', true);
    await choose(page, 'search_engine', 'osprey');

    if (c.fasta !== 'none') {
      await typeInto(page, 'fasta', join(resources, c.fasta === 'other-name' ? 'test-gene-metadata.tsv' : 'test.fasta'));
    }
    await typeInto(page, 'quant_spectra_dir', join(resources, c.quant === 'mzml' ? 'mzml-window' : 'wide-window'));
    await typeInto(page, 'quant_spectra_files', c.quant === 'mzml' ? '*.mzML' : '*.raw');
    if (c.narrow) await typeInto(page, 'chromatogram_library_spectra_dir', join(resources, 'narrow-window'));
    if (c.vendorRaw !== 'no') {
      await setSwitch(page, 'use_vendor_raw', true);
      if (c.vendorRaw === 'no-demux') await setSwitch(page, 'msconvert.do_demultiplex', false);
    }

    // Where the library comes from: the switch that is Carafe's with another
    // engine names the training files here.
    const library = (ext) => typeInto(page, 'spectral_library', join(resources, `test.${ext}`));
    const trainingDir = async () => {
      await choose(page, 'carafe.source', 'dir');
      await typeInto(page, 'carafe.spectra_dir', join(resources, 'wide-window'));
      await typeInto(page, 'carafe.spectra_files', 'test_wide2.raw');
    };
    const trainingFile = async (relative) => {
      await choose(page, 'carafe.source', 'file');
      await typeInto(page, 'carafe.spectra_file', join(resources, relative));
    };
    if (c.source === 'predict') await setSwitch(page, 'use_carafe', false);
    else if (c.source === 'train-file-raw') await trainingFile('narrow-window/test_narrow1.raw');
    else if (c.source === 'train-file-mzml') await trainingFile('mzml-window/test_mzml1.mzML');
    else if (c.source === 'train-file-dzip') await trainingFile('dzip-window/test_dia1.d.zip');
    else if (c.source === 'train-dir') await trainingDir();
    else if (c.source === 'library-blib' || c.source === 'library-dlib') {
      await setSwitch(page, 'use_carafe', false);
      await library(c.source === 'library-blib' ? 'blib' : 'dlib');
    } else if (c.source === 'train-and-library') {
      await trainingDir();
      await library('blib');
    }
    // 'train-nothing-chosen': the switch stays on and no source is picked.

    // The GPU, where the form offers it.
    if (c.gpu && (await field(page, 'carafe.use_gpu').count()) > 0) await setSwitch(page, 'carafe.use_gpu', true);

    // Osprey's own settings.
    if (c.resolution) await choose(page, 'osprey.resolution', c.resolution);
    if (c.tolerance === 'both' || c.tolerance === 'tolerance-only') await typeNumber(page, 'osprey.fragment_tolerance', 15);
    if (c.tolerance === 'both' || c.tolerance === 'unit-only') await choose(page, 'osprey.fragment_unit', 'ppm');
    if (c.fdr) {
      await typeNumber(page, 'osprey.run_fdr', 0.05);
      await typeNumber(page, 'osprey.experiment_fdr', 0.02);
      await typeNumber(page, 'osprey.protein_fdr', 0.05);
    }
    if (c.levels) {
      await choose(page, 'osprey.fdr_level', 'both');
      await choose(page, 'osprey.shared_peptides', 'razor');
    }
    for (const [kind, text] of Object.entries(c.strings)) await typeInto(page, PATHS[kind], text);

    // The Modifications section.
    if (!c.fixed) await box(page, FIXED, 'Carbamidomethyl@C').uncheck();
    for (const e of c.variable) await box(page, VARIABLE, e).check();
    if (c.variable.length > 0) await typeNumber(page, MAX, c.max);
    if (c.skylineSkip) await setSwitch(page, 'skyline.skip', true);
    await page.waitForTimeout(150);

    // What the page shows.
    const enabled = await downloadButton(page).isEnabled();
    const banner = (await issues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const shownFixed = await tickedEntries(page, FIXED);
    const shownVariable = await tickedEntries(page, VARIABLE);
    const shownMax = await field(page, MAX).locator('input[type="number"]').inputValue();
    const diannFieldsShown = (await field(page, 'images.diann').count()) + (await field(page, 'diann.site_scoring').count());

    // The rule ids of the same state, from the application's own modules.
    const report = await page.evaluate(async (base) => {
      const { useStore } = await import(`${base}src/state/store.ts`);
      const { runValidation } = await import(`${base}src/validation/runValidation.ts`);
      const s = useStore.getState();
      const r = runValidation({ mode: s.mode, values: s.values, touched: s.touched, preservedOuterText: s.preservedOuterText, metadata: s.metadata });
      return {
        downloadable: r.isDownloadable,
        fieldErrors: Object.keys(r.fieldErrors),
        errors: r.crossFieldIssues.filter((i) => i.severity === 'error').map((i) => i.ruleId),
        warnings: r.crossFieldIssues.filter((i) => i.severity !== 'error').map((i) => i.ruleId),
      };
    }, BASE);

    const previewText = await preview(page).locator('pre').innerText();
    let text = previewText;
    let source = 'preview';
    if (enabled) {
      const [dl] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
      text = await readFile(await dl.path(), 'utf8');
      source = 'download';
    }
    return { enabled, banner, shownFixed, shownVariable, shownMax, diannFieldsShown, report, text, previewText, source, pageErrors };
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// Stub runs, four at a time
// ---------------------------------------------------------------------------

const STUB_LIMIT = 4;
let stubRunning = 0;
const stubWaiting = [];
function stubSlot() {
  if (stubRunning < STUB_LIMIT) {
    stubRunning++;
    return Promise.resolve();
  }
  return new Promise((go) => stubWaiting.push(go));
}
function stubDone() {
  const next = stubWaiting.shift();
  if (next) next();
  else stubRunning--;
}
function stubRun(name) {
  return stubSlot().then(
    () =>
      new Promise((done) => {
        const child = spawn('bash', [join(PROOF, 'run-one.sh'), name]);
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (out += d));
        child.on('close', () => {
          stubDone();
          const logPath = join(PROOF, 'runs', name, 'out.log');
          const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
          const lines = log.split('\n');
          const at = lines.findIndex((l) => l.includes('Modifications of this run'));
          let end = at + 1;
          while (end < lines.length && lines[end].startsWith('  ')) end++;
          const errorAt = lines.findIndex((l) => l.startsWith('[ERROR]') || l.startsWith('ERROR'));
          let errorEnd = errorAt + 1;
          while (errorEnd < lines.length && lines[errorEnd].startsWith('  ')) errorEnd++;
          const exit = /exit=(\d+)/.exec(out);
          done({
            exit: exit ? Number(exit[1]) : -1,
            completed: out.includes(`${name} exit=0`) && /\[SUCCESS\]/.test(log),
            logPath,
            block: at === -1 ? [] : lines.slice(at, end),
            error: errorAt === -1 ? [] : lines.slice(errorAt, errorEnd),
            tasks: [...new Set([...log.matchAll(/(OSPREY_[A-Z_]+|CARAFE[A-Z_]*|DIANN_[A-Z_]+)/g)].map((m) => m[1]))].sort(),
          });
        });
      }),
  );
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

// What the workflow's log must say for a completed case, from what the screen
// showed and what the case asked for. Returns the lines that are wrong.
function logMismatches(c, read, run) {
  const wrong = [];
  const block = run.block.join('\n');
  const fixedLine = `Fixed modifications: ${read.shownFixed.length > 0 ? read.shownFixed.join(', ') : 'none'}`;
  const shown = ENTRIES.filter((e) => read.shownVariable.includes(e));
  const variableLine = `Variable modifications: ${shown.length > 0 ? `${shown.join(', ')} (at most ${read.shownMax === '' ? 1 : read.shownMax} on one peptide)` : 'none'}`;
  if (!block.includes(`  ${fixedLine}\n`)) wrong.push(`expected "${fixedLine}"`);
  if (!block.includes(`  ${variableLine}\n`) && !block.endsWith(`  ${variableLine}`)) wrong.push(`expected "${variableLine}"`);
  // Osprey predicts unless a library was given, and only then is it given modification options.
  const predicts = c.source !== 'library-blib';
  const ospreyLine = /Modification options of Osprey library prediction:/.test(block);
  if (ospreyLine !== predicts) wrong.push(`the Osprey prediction line is ${ospreyLine ? 'present' : 'absent'} for ${c.source}`);
  // The steps that ran: Osprey's, never Carafe's or DIA-NN's; the tuning with training files only.
  const tuned = run.tasks.includes('OSPREY_TUNE_MODEL');
  if (tuned !== c.source.startsWith('train-')) wrong.push(`OSPREY_TUNE_MODEL ${tuned ? 'ran' : 'did not run'} for ${c.source}`);
  const predicted = run.tasks.includes('OSPREY_PREDICT_LIBRARY');
  if (predicted !== predicts) wrong.push(`OSPREY_PREDICT_LIBRARY ${predicted ? 'ran' : 'did not run'} for ${c.source}`);
  const foreign = run.tasks.filter((t) => t.startsWith('CARAFE') || t.startsWith('DIANN_'));
  if (foreign.length > 0) wrong.push(`steps of another program ran: ${foreign.join(', ')}`);
  return wrong;
}

function verdictOf(c, read, run) {
  const known = (id) => WORKFLOW_ERROR[id] !== undefined;
  const other = [...read.report.fieldErrors, ...read.report.errors.filter((id) => !known(id))];
  const counted = read.report.errors.filter(known);
  // The page and the application's report must say the same.
  if (read.enabled !== read.report.downloadable) {
    return { verdict: 'DISAGREE-PAGE', detail: `Download is ${read.enabled ? 'enabled' : 'disabled'} and runValidation says downloadable=${read.report.downloadable}` };
  }
  if (read.pageErrors.length > 0) return { verdict: 'DISAGREE-PAGE', detail: `page error: ${read.pageErrors[0]}` };
  const wantFixed = c.fixed ? ['Carbamidomethyl@C'] : [];
  if (JSON.stringify(read.shownFixed) !== JSON.stringify(wantFixed) || JSON.stringify(read.shownVariable) !== JSON.stringify(c.variable)) {
    return { verdict: 'DISAGREE-PAGE', detail: `ticked: fixed [${read.shownFixed}] variable [${read.shownVariable}], asked for fixed [${wantFixed}] variable [${c.variable}]` };
  }
  if (read.diannFieldsShown > 0) return { verdict: 'DISAGREE-PAGE', detail: 'a DIA-NN field (image or site scoring) is shown for an Osprey run' };
  if (run === null) return { verdict: 'NO-STUB', detail: '' };
  if (read.enabled) {
    if (!run.completed) return { verdict: 'DISAGREE-ENABLED-STOPPED', detail: run.error.join('\n') || `exit=${run.exit}, no [ERROR] line` };
    const wrong = logMismatches(c, read, run);
    if (wrong.length > 0) return { verdict: 'DISAGREE-LOG', detail: wrong.join('; ') };
    return { verdict: 'OK-COMPLETED', detail: '' };
  }
  if (other.length > 0) return { verdict: 'NOT-COUNTED', detail: `other errors: ${other.join(', ')}` };
  if (run.completed) return { verdict: 'DISAGREE-REFUSED-COMPLETED', detail: `the form refuses (${counted.join(', ')}) and the workflow completed` };
  const text = run.error.join(' ').replace(/\s+/g, ' ');
  const matching = counted.filter((id) => WORKFLOW_ERROR[id].test(text));
  if (matching.length === 0) {
    return { verdict: 'DISAGREE-OTHER-REASON', detail: `the form refuses (${counted.join(', ')}) and the workflow stopped with: ${run.error.slice(0, 3).join(' ') || `exit=${run.exit}`}` };
  }
  return { verdict: 'OK-STOPPED', detail: '' };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const all = generate(SEED, COUNT);
const cases = ONLY === null ? all : all.filter((c) => c.n === ONLY);
if (LIST) {
  for (const c of cases) console.log(`${String(c.n).padStart(3, '0')}  ${describe(c)}`);
  process.exit(0);
}

const browser = await chromium.launch();
const results = [];
const pending = [];
try {
  for (const c of cases) {
    const name = `o1-s${SEED}${CLEAN > 0 ? 'c' : ''}-${String(c.n).padStart(3, '0')}`;
    let read;
    try {
      read = await buildAndRead(browser, c);
    } catch (err) {
      const message = String(err?.message ?? err).replace(/\u001b\[[0-9;]*m/g, '').split('\n').slice(0, 4).join(' | ');
      results.push({ n: c.n, name, case: c, verdict: 'DISAGREE-BUILD', detail: `the state could not be built through the UI: ${message}` });
      continue;
    }
    const configPath = join(PROOF, 'cases', `${name}.config`);
    await writeFile(configPath, read.text);
    const entry = { n: c.n, name, case: c, configPath, read: { ...read, text: undefined, previewText: undefined } };
    results.push(entry);
    pending.push(
      (RUN_STUB ? stubRun(name) : Promise.resolve(null)).then((run) => {
        entry.run = run;
        Object.assign(entry, verdictOf(c, read, run));
      }),
    );
  }
  await Promise.all(pending);
} finally {
  await browser.close();
}

results.sort((a, b) => a.n - b.n);
for (const r of results) {
  const c = r.case;
  const state = r.read ? (r.read.enabled ? 'enabled ' : 'disabled') : '?       ';
  const errors = r.read ? [...r.read.report.fieldErrors.map((f) => `field:${f}`), ...r.read.report.errors].join(',') : '';
  const exit = r.run ? `exit=${r.run.exit}` : '';
  console.log(`${r.name}  ${r.verdict.padEnd(26)} ${state} ${exit.padEnd(7)} ${describe(c)}${errors ? `  form:[${errors}]` : ''}`);
  if (r.verdict.startsWith('DISAGREE')) {
    console.log(`      ${r.detail.split('\n').join('\n      ')}`);
    if (r.configPath) console.log(`      config: ${r.configPath}`);
    if (r.run) console.log(`      log:    ${r.run.logPath}`);
    if (r.read) for (const b of r.read.banner) console.log(`      form:   ${b.slice(0, 260)}`);
  } else if (r.verdict === 'NOT-COUNTED') {
    console.log(`      ${r.detail}`);
  }
}

const count = (v) => results.filter((r) => r.verdict === v).length;
const disagreements = results.filter((r) => r.verdict.startsWith('DISAGREE'));
const firing = {};
for (const r of results) for (const id of r.read?.report.errors ?? []) firing[id] = (firing[id] ?? 0) + 1;
console.log('');
console.log(`seed ${SEED}, ${results.length} case(s)`);
console.log(`  Download enabled, workflow completed, log as the screen:   ${count('OK-COMPLETED')}`);
console.log(`  Download enabled, workflow STOPPED:                        ${count('DISAGREE-ENABLED-STOPPED')}`);
console.log(`  Download enabled, completed, log NOT as the screen:        ${count('DISAGREE-LOG')}`);
console.log(`  refused by a listed rule, workflow stopped (same reason):  ${count('OK-STOPPED')}`);
console.log(`  refused by a listed rule, stopped for ANOTHER reason:      ${count('DISAGREE-OTHER-REASON')}`);
console.log(`  refused by a listed rule, workflow COMPLETED:              ${count('DISAGREE-REFUSED-COMPLETED')}`);
console.log(`  page and report disagree, or the state could not be built: ${count('DISAGREE-PAGE') + count('DISAGREE-BUILD')}`);
console.log(`  not counted (another error as well):                       ${count('NOT-COUNTED')}`);
if (!RUN_STUB) console.log(`  no stub run (--no-stub):                                   ${count('NO-STUB')}`);
console.log(`  rules that refused a case: ${Object.entries(firing).sort().map(([id, n]) => `${id} ${n}`).join(', ')}`);

if (ONLY === null) {
  const out = join(PROOF, `o1-differential-s${SEED}${CLEAN > 0 ? `-clean${CLEAN}` : ''}.json`);
  await writeFile(out, JSON.stringify({ seed: SEED, count: COUNT, clean: CLEAN, results }, null, 1));
  console.log(`\ncases and results: ${out}`);
}
process.exit(disagreements.length > 0 ? 1 : 0);
