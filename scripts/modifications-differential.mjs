// A differential test of the form against the workflow, on configurations
// that a seeded random generator chooses (CLAUDE.md §13).
//
// The form's promise: a file it lets the user download starts in the
// workflow, and a setting it refuses for a modification reason is one the
// workflow stops too. For each generated case this script
//
//   1. builds the state in a real Chromium THROUGH THE UI of a running dev
//      server (a new browser context per case, so empty localStorage; every
//      field is typed, selected, ticked or switched as a user would, in an
//      order in which each field is on the screen when it is set),
//   2. reads what the page shows: whether Download is enabled, the issues of
//      the validation banner, the ticked boxes,
//   3. takes the config text: the downloaded file when Download is enabled,
//      the preview's text when it is not,
//   4. gives the text to a stub run of the workflow (run-one.sh of --proof),
//   5. compares.
//
// To say whether a refusal is "for a modification reason" the script also
// asks the application's own runValidation() for the rule ids of the state in
// the store (a dynamic import from the dev server: the same module instances
// the page runs). That is used to classify only; "enabled" and the issue
// texts are read from the page, and the two are checked against each other.
//
// Verdict of a case:
//   OK-COMPLETED     Download enabled, the workflow completed, and its
//                    "Modifications of this run" lines say what the screen showed
//   OK-STOPPED       Download disabled only by modification errors, and the
//                    workflow stopped with the error of one of them
//   DISAGREE-...     anything else that counts (see the summary)
//   NOT-COUNTED      Download disabled by another error as well (the
//                    generator avoids these; a few may remain)
//
// Usage:
//   node scripts/modifications-differential.mjs --proof <dir> [--port 5173]
//        [--seed 20261225] [--count 80] [--full <p>] [--only <n>] [--no-stub] [--list]
//
//   --full <p>     With probability p a case ticks every variable row that its
//                  library source can do (default 0: small subsets only).
//   --proof <dir>  A folder with run-one.sh <name> (one Nextflow stub run of a
//                  copy of the workflow with cases/<name>.config; prints
//                  "<name> exit=<status>", writes runs/<name>/out.log) and
//                  wf/test-resources/ (the inputs). Cases are written as
//                  cases/r3-s<seed>-<nn>.config, the list of cases and results
//                  as r3-differential-s<seed>.json.
//   --list         Print the generated cases and stop (no browser).
//   --only <n>     Run case n alone.
//   --no-stub      Build and read every case, run no workflow.
//
// Runs of 2026-12-25 (workflow branch ptm-params, 9c83e7c), no disagreement:
//   --seed 20261225 --count 80            54 completed, 26 stopped
//   --seed 30 --count 40 --full 0.3       22 completed, 18 stopped (case 024 is
//                                         the only one that is stopped by the
//                                         limit of five alone; the seed was
//                                         picked among 1 to 40 for having one)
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
const SEED = Number(option('--seed') ?? 20261225);
const COUNT = Number(option('--count') ?? 80);
const ONLY = option('--only') === null ? null : Number(option('--only'));
const RUN_STUB = !process.argv.includes('--no-stub');
const LIST = process.argv.includes('--list');
const FULL = Number(option('--full') ?? 0);
const BASE = '/nf-skyline-dia-ms-config-gui/';
const URL = `http://localhost:${PORT}${BASE}`;

if (!LIST && (PROOF === null || !existsSync(join(PROOF, 'run-one.sh')))) {
  console.error('--proof <dir> with run-one.sh is required');
  process.exit(2);
}
const resources = PROOF === null ? '/nowhere' : join(PROOF, 'wf', 'test-resources');

// ---------------------------------------------------------------------------
// The workflow's table, as the generator and the comparison need it (a copy
// of modification_table() in modules/modifications.nf: entry, whether DIA-NN's
// predictor, Carafe and Cascadia can do it, DIA-NN's site code).
// ---------------------------------------------------------------------------

const TABLE = [
  ['Carbamidomethyl@C', true, true, true, 'C'],
  ['Oxidation@M', true, true, true, 'M'],
  ['Phospho@S', true, true, false, 'S'],
  ['Phospho@T', true, true, false, 'T'],
  ['Phospho@Y', true, true, false, 'Y'],
  ['GG@K', true, true, false, 'K'],
  ['Deamidated@N', true, true, true, 'N'],
  ['Deamidated@Q', true, true, true, 'Q'],
  ['Acetyl@Protein_N-term', true, true, false, '*n'],
  ['Acetyl@K', false, true, false, 'K'],
  ['Gln->pyro-Glu@N-term:Q', false, false, false, null],
  ['Glu->pyro-Glu@N-term:E', false, false, false, null],
  ['Methyl@K', false, false, false, 'K'],
  ['Methyl@R', false, false, false, 'R'],
  ['Dimethyl@K', false, false, false, 'K'],
  ['Dimethyl@R', false, false, false, 'R'],
  ['Trimethyl@K', false, false, false, 'K'],
  ['Trimethyl@R', false, false, false, 'R'],
].map(([entry, diann, carafe, cascadia, diannSite]) => ({ entry, diann, carafe, cascadia, diannSite }));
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

const DIGEST_DEFAULT = "--cut 'K*,R*,!*P' --missed-cleavages 1 --min-pep-len 8 --min-pr-charge 2 --max-pr-charge 3 --max-pep-len 30";
const SEARCH_DEFAULT = '--qvalue 0.01';
const CARAFE_BASE = '-fdr 0.01 -itol 20 -itolu ppm -enzyme 2 -miss_c 1';

// Text typed after the base of an option string. Most hold an option the
// workflow refuses there; a few look like one and are not.
const INJECT = {
  'diann.fasta_digest_params': [
    '--unimod4',
    '--var-mod UniMod:35,15.994915,M',
    '--var-mods 2',
    '--unimod35',
    '--mod UniMod:34,14.015650',
    '--fixed-mod UniMod:4,57.021464,C',
    '--monitor-mod UniMod:21',
    '--lib-fixed-mod UniMod:4',
    '--peptidoforms',
    '--unimod1-var',
    '--met-excision',
    '--var-mods=2',
    '--Unimod4',
  ],
  'diann.search_params': [
    '--var-mod UniMod:21,79.966331,STY',
    '--peptidoforms',
    '--no-peptidoforms',
    '--monitor-mod UniMod:21',
    '--unimod4',
    '--proteoforms',
    '--mod-no-scoring UniMod:21',
    '--var-mods 3',
    '--mod UniMod:34,14.015650',
    '--relaxed-prot-inf',
    '--var-mod=UniMod:35,15.994915,M',
  ],
  'carafe.cli_options': [
    '-fixMod 0',
    '-varMod 2',
    '-maxVar 3',
    '-mode phosphorylation',
    '--varMod 2',
    '-maxVar=2',
    '-user_var_mods x',
    '-mod2mass x',
    '--mode=general',
    '-fast',
    '-varmod 2',
    '-mode2 x',
  ],
};
const BASES = {
  'diann.fasta_digest_params': DIGEST_DEFAULT,
  'diann.search_params': SEARCH_DEFAULT,
  'carafe.cli_options': CARAFE_BASE,
};

const IMAGES = {
  default: null,
  v2: 'quay.io/example/diann:I_agree_to_the_DiaNN_2.3.0_license',
  noversion: 'example/diann:latest',
  'v1.9': 'example/diann:1.9.2',
};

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
  const cases = [];
  for (let n = 1; n <= count; n++) {
    const engine = pick([['diann', 45], ['encyclopedia', 30], ['cascadia', 25]]);
    const carafe = chance(engine === 'encyclopedia' ? 0.5 : engine === 'cascadia' ? 0.2 : 0.4);
    // EncyclopeDIA needs a library of the user's or Carafe's.
    let library = pick([['none', 50], ['dlib', 25], ['blib', 25]]);
    if (engine === 'encyclopedia' && !carafe && library === 'none') library = chance(0.5) ? 'dlib' : 'blib';
    const image = pick([['default', 45], ['v2', 30], ['noversion', 15], ['v1.9', 10]]);
    const fixed = chance(0.75);
    // What makes the library, for a bias only: a "friendly" case draws from
    // the rows that program can do, so that not every case is a refusal.
    const source = engine === 'cascadia' ? 'cascadia' : carafe ? 'carafe' : engine === 'diann' && library === 'none' ? 'diann' : 'user';
    const friendly = chance(0.6);
    const pool = !friendly || source === 'user' ? ENTRIES : TABLE.filter((r) => r[source]).map((r) => r.entry);
    const size = pick([[0, 18], [1, 30], [2, 22], [3, 12], [4, 8], [5, 4], [6, 3], [7, 3]]);
    const chosen = new Set();
    let guard = 0;
    while (chosen.size < Math.min(size, pool.length) && guard++ < 200) {
      chosen.add(pool[Math.floor(rnd() * pool.length)]);
    }
    // With the fixed box ticked a friendly case does not also tick it as variable.
    if (friendly && fixed) chosen.delete('Carbamidomethyl@C');
    let variable = ENTRIES.filter((e) => chosen.has(e));
    const max = 1 + Math.floor(rnd() * 5);
    const siteScoring = !chance(0.3);
    const skylineSkip = chance(0.2);
    let inject = null;
    if (chance(0.25)) {
      const path = pick([['diann.fasta_digest_params', 1], ['diann.search_params', 1], ['carafe.cli_options', 1]]);
      const list = INJECT[path];
      inject = { path, text: list[Math.floor(rnd() * list.length)] };
    }
    // --full <p>: with that probability the case ticks every row its library
    // source can do (the only way to more than five DIA-NN modifications).
    // Drawn last, and not at all without the option, so that the cases of a
    // seed are the same with and without it up to this draw.
    if (FULL > 0 && chance(FULL)) {
      variable = TABLE.filter((r) => source === 'user' || r[source]).map((r) => r.entry);
      if (fixed && chance(0.5)) variable = variable.filter((e) => e !== 'Carbamidomethyl@C');
    }
    cases.push({ n, engine, carafe, library, image, fixed, variable, max, siteScoring, skylineSkip, inject, friendly });
  }
  return cases;
}

function describe(c) {
  return [
    c.engine,
    c.carafe ? 'carafe' : 'no-carafe',
    `lib=${c.library}`,
    `img=${c.image}`,
    c.fixed ? 'fixed' : 'no-fixed',
    `var=[${c.variable.join(',')}]`,
    `max=${c.max}`,
    c.siteScoring ? 'site' : 'no-site',
    c.skylineSkip ? 'skyline-skip' : 'skyline',
    c.inject ? `${c.inject.path}+="${c.inject.text}"` : '',
  ]
    .filter((x) => x !== '')
    .join(' ');
}

// ---------------------------------------------------------------------------
// Page helpers (selectors as in scripts/modifications-check-2.mjs)
// ---------------------------------------------------------------------------

const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';
const MAX = 'modifications.max_variable';
const SITE = 'diann.site_scoring';
const MODIFICATION_RULES = new Set([
  'modifications-fixed-confirm',
  'modifications-entries-known',
  'modifications-fixed-supported',
  'modifications-fixed-and-variable',
  'modifications-same-mass',
  'modifications-blib-conversion',
  'modifications-cascadia-fixed',
  'modifications-library-source',
  'modifications-diann-five',
  'diann-fasta-digest-modification-options',
  'diann-search-params-modification-options',
  'carafe-cli-modification-options',
]);
// The workflow's error for each of the form's rules.
const WORKFLOW_ERROR = {
  'modifications-entries-known': /that cannot be used/,
  'modifications-fixed-supported': /not supported as a fixed modification yet/,
  'modifications-fixed-and-variable': /in both\s+`modifications\.fixed` and `modifications\.variable`/,
  'modifications-same-mass': /same whole-number mass/,
  'modifications-blib-conversion': /cannot be searched\s+with a \.blib library/,
  'modifications-cascadia-fixed': /must be \['Carbamidomethyl@C'\] with search_engine = 'cascadia'/,
  'modifications-library-source': /, which .* cannot do\./,
  'modifications-diann-five': /takes at most five/,
  'diann-fasta-digest-modification-options': /`diann\.fasta_digest_params` contains .*cannot be set there/,
  'diann-search-params-modification-options': /`diann\.search_params` contains .*cannot be set there/,
  'carafe-cli-modification-options': /`carafe\.cli_options` contains .*cannot be set there/,
};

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

    // A new form: DIA-NN, Carafe on. The fields of both are on the screen
    // now, so the option strings, the image and site scoring are set first;
    // a later change of engine or of the Carafe switch hides some of them
    // with their value in place, as it would for a user.
    await setSwitch(page, 'qc_report.skip', true);
    if (c.inject) await typeInto(page, c.inject.path, `${BASES[c.inject.path]} ${c.inject.text}`);
    if (IMAGES[c.image] !== null) await typeInto(page, 'images.diann', IMAGES[c.image]);
    if (!c.siteScoring) await setSwitch(page, SITE, false);

    if (c.library !== 'none') await typeInto(page, 'spectral_library', join(resources, `test.${c.library}`));
    if (c.carafe) {
      await field(page, 'carafe.source').locator('select').selectOption('dir');
      await typeInto(page, 'carafe.spectra_dir', join(resources, 'mzml-window'));
      await typeInto(page, 'carafe.spectra_files', '*.mzML');
    } else {
      await setSwitch(page, 'use_carafe', false);
    }
    if (c.engine !== 'diann') await field(page, 'search_engine').locator('select').selectOption(c.engine);

    // Inputs that fit the engine: mzML for EncyclopeDIA and for Carafe.
    const mzml = c.engine === 'encyclopedia' || c.carafe;
    if (c.engine !== 'cascadia') await typeInto(page, 'fasta', join(resources, 'test.fasta'));
    await typeInto(page, 'quant_spectra_dir', join(resources, mzml ? 'mzml-window' : 'wide-window'));
    await typeInto(page, 'quant_spectra_files', mzml ? '*.mzML' : '*.raw');

    // The Modifications section.
    if (!c.fixed) await box(page, FIXED, 'Carbamidomethyl@C').uncheck();
    for (const e of c.variable) await box(page, VARIABLE, e).check();
    if (c.variable.length > 0 || c.max % 2 === 0) {
      await field(page, MAX).locator('input[type="number"]').fill(String(c.max));
    }
    if (c.skylineSkip) await setSwitch(page, 'skyline.skip', true);
    await page.waitForTimeout(150);

    // What the page shows.
    const enabled = await downloadButton(page).isEnabled();
    const banner = (await issues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const shownFixed = await tickedEntries(page, FIXED);
    const shownVariable = await tickedEntries(page, VARIABLE);
    const shownMax = await field(page, MAX).locator('input[type="number"]').inputValue();
    const siteVisible = (await field(page, SITE).count()) > 0;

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
    return { enabled, banner, shownFixed, shownVariable, shownMax, siteVisible, report, text, previewText, source, pageErrors };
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
          while (end < lines.length && (lines[end].startsWith('  ') || lines[end].startsWith('diann.site_scoring'))) end++;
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
          });
        });
      }),
  );
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

// What the workflow's log must say for a completed case, from what the screen
// showed. Returns the lines that are wrong.
function logMismatches(c, read, run) {
  const wrong = [];
  const block = run.block.join('\n');
  const fixedLine = `Fixed modifications: ${read.shownFixed.length > 0 ? read.shownFixed.join(', ') : 'none'}`;
  const shown = ENTRIES.filter((e) => read.shownVariable.includes(e));
  const variableLine = `Variable modifications: ${shown.length > 0 ? `${shown.join(', ')} (at most ${read.shownMax === '' ? 1 : read.shownMax} on one peptide)` : 'none'}`;
  if (!block.includes(`  ${fixedLine}\n`)) wrong.push(`expected "${fixedLine}"`);
  if (!block.includes(`  ${variableLine}\n`) && !block.endsWith(`  ${variableLine}`)) wrong.push(`expected "${variableLine}"`);
  const hasSkyline = /Modification options of Skyline:/.test(block);
  if (hasSkyline === c.skylineSkip) wrong.push(`Skyline line ${hasSkyline ? 'present' : 'absent'} with skyline.skip ${c.skylineSkip}`);
  // Site scoring, where the workflow can use it: a DIA-NN search with a DIA-NN 2
  // image and a variable modification DIA-NN has a site code for.
  const searchLine = /Modification options of the DIA-NN search steps: (.*)/.exec(block);
  if (c.engine === 'diann') {
    if (!searchLine) wrong.push('no line for the DIA-NN search steps');
    else {
      const v2 = c.image === 'v2' || c.image === 'noversion';
      const scorable = TABLE.some((r) => shown.includes(r.entry) && r.diannSite !== null);
      const expectVarMod = v2 && scorable && c.siteScoring;
      if (searchLine[1].includes('--var-mod') !== expectVarMod) {
        wrong.push(`DIA-NN search steps are given "${searchLine[1]}" with site scoring ${c.siteScoring ? 'on' : 'off'} on the screen (image ${c.image})`);
      }
    }
  }
  return wrong;
}

function verdictOf(c, read, run) {
  const other = [...read.report.fieldErrors, ...read.report.errors.filter((id) => !MODIFICATION_RULES.has(id))];
  const mods = read.report.errors.filter((id) => MODIFICATION_RULES.has(id));
  // The page and the application's report must say the same.
  if (read.enabled !== read.report.downloadable) {
    return { verdict: 'DISAGREE-PAGE', detail: `Download is ${read.enabled ? 'enabled' : 'disabled'} and runValidation says downloadable=${read.report.downloadable}` };
  }
  if (read.pageErrors.length > 0) return { verdict: 'DISAGREE-PAGE', detail: `page error: ${read.pageErrors[0]}` };
  const wantFixed = c.fixed ? ['Carbamidomethyl@C'] : [];
  if (JSON.stringify(read.shownFixed) !== JSON.stringify(wantFixed) || JSON.stringify(read.shownVariable) !== JSON.stringify(c.variable)) {
    return { verdict: 'DISAGREE-PAGE', detail: `ticked: fixed [${read.shownFixed}] variable [${read.shownVariable}], asked for fixed [${wantFixed}] variable [${c.variable}]` };
  }
  if (run === null) return { verdict: 'NO-STUB', detail: '' };
  if (read.enabled) {
    if (!run.completed) return { verdict: 'DISAGREE-ENABLED-STOPPED', detail: run.error.join('\n') || `exit=${run.exit}, no [ERROR] line` };
    const wrong = logMismatches(c, read, run);
    if (wrong.length > 0) return { verdict: 'DISAGREE-LOG', detail: wrong.join('; ') };
    return { verdict: 'OK-COMPLETED', detail: '' };
  }
  if (other.length > 0) return { verdict: 'NOT-COUNTED', detail: `other errors: ${other.join(', ')}` };
  if (run.completed) return { verdict: 'DISAGREE-REFUSED-COMPLETED', detail: `the form refuses (${mods.join(', ')}) and the workflow completed` };
  const text = run.error.join(' ').replace(/\s+/g, ' ');
  const matching = mods.filter((id) => WORKFLOW_ERROR[id]?.test(text));
  if (matching.length === 0) {
    return { verdict: 'DISAGREE-OTHER-REASON', detail: `the form refuses (${mods.join(', ')}) and the workflow stopped with: ${run.error[0] ?? `exit=${run.exit}`}` };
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
    const name = `r3-s${SEED}${FULL > 0 ? 'f' : ''}-${String(c.n).padStart(3, '0')}`;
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
console.log('');
console.log(`seed ${SEED}, ${results.length} case(s)`);
console.log(`  Download enabled, workflow completed, log as the screen:   ${count('OK-COMPLETED')}`);
console.log(`  Download enabled, workflow STOPPED:                        ${count('DISAGREE-ENABLED-STOPPED')}`);
console.log(`  Download enabled, completed, log NOT as the screen:        ${count('DISAGREE-LOG')}`);
console.log(`  refused for a modification reason, workflow stopped (same): ${count('OK-STOPPED')}`);
console.log(`  refused for a modification reason, stopped for ANOTHER:    ${count('DISAGREE-OTHER-REASON')}`);
console.log(`  refused for a modification reason, workflow COMPLETED:     ${count('DISAGREE-REFUSED-COMPLETED')}`);
console.log(`  page and report disagree, or the state could not be built: ${count('DISAGREE-PAGE') + count('DISAGREE-BUILD')}`);
console.log(`  not counted (another error as well):                       ${count('NOT-COUNTED')}`);
if (!RUN_STUB) console.log(`  no stub run (--no-stub):                                   ${count('NO-STUB')}`);

if (ONLY === null) {
  const out = join(PROOF, `r3-differential-s${SEED}${FULL > 0 ? `-full${FULL}` : ''}.json`);
  await writeFile(out, JSON.stringify({ seed: SEED, count: COUNT, full: FULL, results }, null, 1));
  console.log(`\ncases and results: ${out}`);
}
process.exit(disagreements.length > 0 ? 1 : 0);
