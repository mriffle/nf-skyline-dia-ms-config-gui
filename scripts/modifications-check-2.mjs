// Second round of browser checks of the Modifications work (CLAUDE.md §13).
// scripts/modifications-check.mjs is the first round (46 checks); this one
// does not repeat them. Its groups:
//
//   S  engines and library sources the first round did not drive: EncyclopeDIA
//      with a library and with Carafe, Cascadia, PDC mode with each PDC source
//   V  the validation rules it did not assert, each with its error, the click
//      on it and its undoing; and their silence in msconvert-only mode
//   R  a config for each engine, built and downloaded in the browser, given to
//      a stub run of the workflow
//   O  the four files of release v0.1.11: loaded, downloaded, stub-run, loaded
//      again
//   Q  the fixed-modification question (Edit and Apply, reload, wizard, the
//      Carafe case, Reset, another file)
//   D  saved drafts of versions 9, 10 and 11, and corrupt localStorage
//   T  state handling: reload, Reset, mode and engine switches, rapid ticking,
//      Copy, other spellings in a file
//   W  the wizard's Cascadia, PDC and conversion-only branches, Back and Next,
//      and its own note of the spectra format, which is not a parameter
//   K  keyboard and accessible names of the new parts
//   L  layout at 768, 1024 and 1280 px
//   G  the workflow graph, and the form and its file compared with v0.1.11
//   H  the help texts
//   X  the workflow's own test-modifications-*.config files through the
//      browser: what the workflow completes the form must not refuse, what it
//      stops the form must refuse or repair, and what the form writes must start
//
// Every check asserts its outcome in code and prints PASS or FAIL with a line
// of evidence; the script exits non-zero when one fails. A NOTE line is an
// observation with no right answer to assert. A check is not bent to pass:
// when this was written (2026-12-25) eight failed, each a finding (D6f-7,
// D6f-14, T7k, T7m, L10-1024-section, L10-1024-banner, X-site-scoring-training,
// X-unused-strings). Screenshots, the help texts and the accessibility tree of
// the section go to screenshots/modifications-2/.
//
// Usage:  node scripts/modifications-check-2.mjs [--port 5173] [--proof <dir>]
//           [--released-port 5174] [--no-stub] [--only S,V,...]
//
//   --proof <dir>        as for the first script: cases/released-*.config,
//                        run-one.sh <name>, wf/test-resources/. The files this
//                        script writes there are cases/r2-*.config, and their
//                        runs runs/r2-*/. Without it R, O and X are SKIPPED.
//   --released-port <n>  a dev server with the code of release v0.1.11, for
//                        the comparisons of group G (SKIPPED without it).
//   --no-stub            download the files but do not run the workflow.
//   --only A,B           run only the named groups.
//
// About 9 minutes with everything (some 45 stub runs, three at a time).
// Requires `@playwright/test` and a Chromium it can start (`source
// tools/env.sh` of the umbrella directory first) and a dev server on the port.

import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(__dirname, '..', 'screenshots', 'modifications-2');

function option(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const PORT = Number(option('--port') ?? 5173);
// Made absolute: its paths are typed into the form, and a stub run starts in a folder of its own.
const PROOF = option('--proof') === null ? null : resolve(option('--proof'));
const RUN_STUB = !process.argv.includes('--no-stub');
const ONLY = option('--only')?.split(',') ?? null;
const URL = `http://localhost:${PORT}/nf-skyline-dia-ms-config-gui/`;
const STORAGE_KEY = 'nf-skyline-dia-ms.config-builder.v1';
const STORE_VERSION = 13;

const DESKTOP = { width: 1400, height: 1000 };

const SLATE_400 = 'rgb(100, 116, 139)'; // a greyed-out picker row (text-slate-500 since 2026-12-25)
const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';
const MAX = 'modifications.max_variable';
const SITE = 'diann.site_scoring';
const DIGEST = 'diann.fasta_digest_params';
const SEARCH = 'diann.search_params';
const CLI = 'carafe.cli_options';

// The workflow's table as its documentation gives it
// (docs/source/modifications.rst), not read from the builder's copy.
const ALL_ENTRIES = [
  'Carbamidomethyl@C', 'Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'GG@K',
  'Deamidated@N', 'Deamidated@Q', 'Acetyl@Protein_N-term', 'Acetyl@K',
  'Gln->pyro-Glu@N-term:Q', 'Glu->pyro-Glu@N-term:E',
  'Methyl@K', 'Methyl@R', 'Dimethyl@K', 'Dimethyl@R', 'Trimethyl@K', 'Trimethyl@R',
];
const DIANN_PREDICTS = ALL_ENTRIES.slice(0, 9);
const CARAFE_FOR_DIANN = ALL_ENTRIES.slice(0, 10);
const CARAFE_FOR_ENCYCLOPEDIA = CARAFE_FOR_DIANN.filter((e) => e !== 'Acetyl@Protein_N-term');
const CASCADIA = ['Carbamidomethyl@C', 'Oxidation@M', 'Deamidated@N', 'Deamidated@Q'];

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

const results = [];
const browserErrors = [];
let currentCheck = '(setup)';
// Checks in which an error in the console is the thing looked at.
let tolerateErrors = false;
const toleratedErrors = [];

function clean(err) {
  return String(err?.message ?? err)
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .slice(0, 14)
    .join('\n        ');
}

async function check(id, title, fn) {
  currentCheck = id;
  try {
    const evidence = await fn();
    results.push({ id, status: 'PASS' });
    console.log(`PASS  ${id}  ${title}${evidence ? `\n        ${evidence}` : ''}`);
    return true;
  } catch (err) {
    results.push({ id, status: 'FAIL' });
    console.log(`FAIL  ${id}  ${title}\n        ${clean(err)}`);
    return false;
  }
}

function skip(id, title, why) {
  results.push({ id, status: 'SKIPPED' });
  console.log(`SKIPPED  ${id}  ${title}\n        ${why}`);
}

function info(id, text) {
  console.log(`NOTE  ${id}  ${text}`);
}

function must(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Page helpers (as in the first script)
// ---------------------------------------------------------------------------

let browser;

async function openPage({ viewport = DESKTOP, seed = null, rawSeed = null, clipboard = false } = {}) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  if (clipboard) await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  if (seed !== null || rawSeed !== null) {
    await ctx.addInitScript(
      ({ key, text }) => {
        if (window.sessionStorage.getItem('seeded') === '1') return;
        window.sessionStorage.setItem('seeded', '1');
        window.localStorage.setItem(key, text);
      },
      { key: STORAGE_KEY, text: rawSeed !== null ? rawSeed : JSON.stringify(seed) },
    );
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => {
    (tolerateErrors ? toleratedErrors : browserErrors).push(`[${currentCheck}] pageerror: ${e.message}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      (tolerateErrors ? toleratedErrors : browserErrors).push(`[${currentCheck}] console.error: ${m.text()}`);
    }
  });
  await page.goto(URL, { waitUntil: 'networkidle' });
  return page;
}

async function ready(page) {
  await page.getByRole('button', { name: 'Load config…' }).waitFor({ timeout: 8000 });
}

async function open(options = {}) {
  const page = await openPage(options);
  await ready(page);
  return page;
}

async function closePage(page) {
  await page.context().close();
}

const SEEDED = {
  use_carafe: true,
  search_engine: 'diann',
  'qc_report.skip': false,
  'qc_report.report_format': ['html'],
  'batch_report.skip': true,
  'skyline.group_proteins': true,
  'msconvert.do_demultiplex': true,
};

// A stored draft: the seeded values, and `values` on top, touched.
function envelope({ mode = 'general', values = {}, showAdvanced = false, version = STORE_VERSION, seeds = SEEDED, extra = {} }) {
  return {
    state: {
      mode,
      values: { ...seeds, ...(version >= 12 ? { 'diann.site_scoring': true } : {}), ...values },
      touched: Object.fromEntries(Object.keys(values).map((k) => [k, true])),
      showAdvanced,
      activeSection: null,
      storeVersion: version,
      ...extra,
    },
    version,
  };
}

const field = (page, path) => page.locator(`[id="field-${path}"]`);
const box = (page, list, entry) => field(page, list).getByRole('checkbox', { name: entry, exact: true });
const boxLabel = (page, list, entry) =>
  field(page, list)
    .locator('label')
    .filter({ has: page.getByRole('checkbox', { name: entry, exact: true }) });
const preview = (page) => page.locator('aside[aria-label="Config preview"]');
const downloadButton = (page) => preview(page).getByRole('button', { name: 'Download', exact: true });
const copyButton = (page) => preview(page).getByRole('button', { name: /^Cop(y|ied)/ });
const summary = (page) => page.locator('div.sticky.top-0.z-10');
// The errors of the banner (red). Its warnings (amber) do not block the
// download and are counted apart: a variable modification on the default
// DIA-NN 1.8.1 image always brings the site scoring warning with it.
const issues = (page) => summary(page).locator('ul li button.text-red-700');
const warnings = (page) => summary(page).locator('ul li button.text-amber-800');
async function issueTexts(page) {
  return (await issues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace(/^[!⚠] /, ''));
}
async function expectIssueCount(page, n) {
  try {
    await expect(issues(page)).toHaveCount(n, { timeout: 4000 });
  } catch {
    const texts = await issueTexts(page);
    throw new Error(`${texts.length} issue(s) in the banner where ${n} were expected:\n${texts.map((t) => `- ${t.slice(0, 300)}`).join('\n')}`);
  }
}
const issueWith = (page, text) => issues(page).filter({ hasText: text });
const note = (page) => field(page, VARIABLE).locator('p.text-slate-500').last();
const section = (page) => page.locator('#section-modifications');
const question = (page) => field(page, FIXED).locator('div.border-amber-300');
const migrationNotice = (page) => page.locator('div.border-amber-300', { hasText: 'Your saved draft was updated' });
const engineSelect = (page) => field(page, 'search_engine').locator('select');
const maxInput = (page) => field(page, MAX).locator('input[type="number"]');
const siteSwitch = (page) => field(page, SITE).getByRole('switch');
const navTo = (page, name) => page.locator('nav[aria-label="Sections"]:visible button', { hasText: name });

async function previewText(page) {
  return await preview(page).locator('pre').innerText();
}

function settingsOf(text) {
  return text
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
}

// A file without the line that holds the time it was written.
function withoutTimestamp(text) {
  return text
    .split('\n')
    .filter((l) => !/^\/\/ Generated by config-builder/.test(l))
    .join('\n');
}

async function settings(page) {
  return settingsOf(await previewText(page));
}

// The entries of a list setting (`variable = [...]`), or null without the
// line. A long list is written over several lines.
function listOf(text, key) {
  const match = new RegExp(`^\\s*(?:modifications\\.)?${key} = \\[([^\\]]*)\\]`, 'm').exec(settingsOf(text));
  if (!match) return null;
  return [...match[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

const sameList = (a, b) => a !== null && JSON.stringify(a) === JSON.stringify(b);

async function expectSettings(page, pattern, message) {
  await expect.poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 }).toBe(true);
}

async function expectNoSettings(page, pattern, message) {
  await expect.poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 }).toBe(false);
}

async function colourOf(locator) {
  return await locator.evaluate((el) => getComputedStyle(el).color);
}

// The entries of the variable picker whose row is greyed out.
async function greyEntries(page) {
  return await field(page, VARIABLE)
    .locator('ul')
    .first()
    .locator('label')
    .evaluateAll((labels, grey) => labels.filter((l) => getComputedStyle(l).color === grey).map((l) => l.querySelector('input').getAttribute('aria-label')), SLATE_400);
}

async function tickedEntries(page, list = VARIABLE) {
  return await field(page, list)
    .locator('input[type="checkbox"]')
    .evaluateAll((els) => els.filter((e) => e.checked).map((e) => e.getAttribute('aria-label')));
}

async function tick(page, list, ...entries) {
  for (const e of entries) await box(page, list, e).check();
}

async function untick(page, list, ...entries) {
  for (const e of entries) await box(page, list, e).uncheck();
}

async function setSwitch(page, path, on) {
  const sw = field(page, path).getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
}

const setCarafe = (page, on) => setSwitch(page, 'use_carafe', on);

async function setAdvanced(page, on) {
  const toggle = page.locator('#toggle-advanced');
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', String(on));
}

// A file or draft of v0.1.11 has digestion options in its two option strings.
// They are not converted (CLAUDE.md §15): each string is an error on its field.
// This checks those errors and empties the two fields, as a user would.
async function emptyOldStrings(page, count) {
  const refused = issues(page).filter({ hasText: 'use the Peptides and charges section' });
  await expect(refused, 'the strings that hold digestion options').toHaveCount(count);
  await expect(downloadButton(page)).toBeDisabled();
  const advanced = page.locator('#toggle-advanced');
  if ((await advanced.getAttribute('aria-checked')) !== 'true') await advanced.click();
  for (const path of ['diann.fasta_digest_params', 'carafe.cli_options']) {
    const input = field(page, path).locator('input[type="text"], textarea');
    if ((await input.count()) > 0) await input.first().fill('');
  }
  await expect(refused).toHaveCount(0);
}

async function typeInto(page, path, text) {
  await field(page, path).locator('input[type="text"], textarea').first().fill(text);
}

async function setMode(page, mode) {
  const name = mode === 'pdc' ? 'PDC Study' : 'General Usage';
  // A switch that would clear values asks first (window.confirm).
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  await page.getByRole('radio', { name }).click();
  await page.waitForTimeout(150);
  page.off('dialog', accept);
  await expect(page.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
}

// DIA-NN, Carafe off, a FASTA and a spectra folder: a form without an error.
async function makeValid(page, { fasta = '/db/human.fasta', spectra = '/data/wide', glob = null } = {}) {
  await setCarafe(page, false);
  await typeInto(page, 'fasta', fasta);
  await typeInto(page, 'quant_spectra_dir', spectra);
  if (glob !== null) await typeInto(page, 'quant_spectra_files', glob);
  await expect(downloadButton(page)).toBeEnabled();
}

async function carafeFile(page, path = '/train/dda.mzML') {
  await setCarafe(page, true);
  await field(page, 'carafe.source').locator('select').selectOption('file');
  await typeInto(page, 'carafe.spectra_file', path);
}

async function toTop(page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function inViewport(page, locator) {
  if ((await locator.count()) === 0) return false;
  const b = await locator.first().boundingBox();
  if (!b) return false;
  const h = page.viewportSize().height;
  return b.y + b.height > 0 && b.y < h && b.y >= 0;
}

// Clicks the issue that holds `text` and waits until the field of `path` is
// in view. Returns how much of the field the sticky banner covers (px).
async function clickIssueReaches(page, text, path) {
  await toTop(page);
  await issueWith(page, text).first().click();
  await expect
    .poll(() => inViewport(page, field(page, path)), { message: `a click on the issue "${text}" brings ${path} into view`, timeout: 5000 })
    .toBe(true);
  await page.waitForTimeout(700); // the smooth scroll
  const f = await field(page, path).boundingBox();
  const s = await summary(page).boundingBox();
  const covered = s ? Math.max(0, Math.min(f.y + f.height, s.y + s.height) - Math.max(f.y, s.y)) : 0;
  return { covered: Math.round(covered), fieldHeight: Math.round(f.height) };
}

async function loadFile(page, path) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Load config…' }).click(),
  ]);
  await chooser.setFiles(path);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

const group = (dialog, title) => dialog.locator('details', { has: dialog.page().locator('summary', { hasText: title }) });

async function confirmLoad(page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function loadAndConfirm(page, path) {
  const dialog = await loadFile(page, path);
  const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
  const groups = await dialog.locator('details > summary').allInnerTexts();
  await confirmLoad(page);
  return { notes, groups };
}

async function download(page) {
  await expect(downloadButton(page)).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
  must(dl.suggestedFilename() === 'pipeline.config', `the download is named ${dl.suggestedFilename()}`);
  const path = await dl.path();
  return await readFile(path, 'utf8');
}

async function shot(page, name, { target = null, fullPage = false } = {}) {
  const path = join(SHOTS, `${name}.png`);
  if (target) {
    await target.scrollIntoViewIfNeeded();
    const b = await target.boundingBox();
    const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
    await toTop(page);
    await page.screenshot({
      path,
      fullPage: true,
      clip: { x: Math.max(0, b.x + scroll.x - 8), y: Math.max(0, b.y + scroll.y - 8), width: b.width + 16, height: b.height + 16 },
    });
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), scroll.y);
  } else {
    await page.screenshot({ path, fullPage });
  }
  return path;
}

async function overflowing(root) {
  return await root.evaluate((el) => {
    const limit = Math.min(window.innerWidth, el.getBoundingClientRect().right) + 0.5;
    const out = [];
    for (const node of el.querySelectorAll('*')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > limit) {
        out.push(`${node.tagName.toLowerCase()} "${(node.textContent ?? '').trim().slice(0, 40)}" right=${Math.round(r.right)} limit=${Math.round(limit)}`);
      }
    }
    return out;
  });
}

async function pageOverflow(page) {
  return await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

// The Edit button of the preview, the editor and its Apply.
const editor = (page) => page.getByLabel('Edit config text');
async function startEdit(page) {
  await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor(page)).toBeVisible();
  return await editor(page).inputValue();
}
// Apply, and confirm the dialog if one comes. Returns its groups.
async function applyEdit(page) {
  await preview(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForTimeout(300);
  let groups = [];
  if ((await page.getByRole('dialog').count()) > 0) {
    const dialog = page.getByRole('dialog');
    groups = await dialog.locator('details > summary').allInnerTexts();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  }
  await expect(editor(page)).toHaveCount(0);
  return groups;
}

// ---------------------------------------------------------------------------
// Stub runs
// ---------------------------------------------------------------------------

const HAS_PROOF = PROOF !== null && existsSync(join(PROOF, 'run-one.sh'));
const resources = HAS_PROOF ? join(PROOF, 'wf', 'test-resources') : '/nowhere';

// Three at a time: a stub run starts a JVM and a few dozen tasks.
const STUB_LIMIT = 3;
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
          done({
            ok: out.includes(`${name} exit=0`),
            printed: out.trim(),
            log,
            logPath,
            block: at === -1 ? [] : lines.slice(at, end),
          });
        });
      }),
  );
}

async function saveCase(name, text) {
  must(name.startsWith('r2-'), `a case of this script must be named r2-*: ${name}`);
  const target = join(PROOF, 'cases', `${name}.config`);
  await writeFile(target, text);
  return target;
}

function mustHaveRun(run, name) {
  must(run.ok, `run-one.sh printed "${run.printed}"; the end of ${run.logPath}:\n${run.log.split('\n').slice(-14).join('\n')}`);
  must(run.block.length > 0, `no "Modifications of this run" in ${run.logPath}`);
  return `${name} exit=0\n        ${run.block.join('\n        ')}`;
}

// ---------------------------------------------------------------------------
// S. Engines and library sources the first round did not drive
// ---------------------------------------------------------------------------

// Ticks every variable row by itself and reads the banner: an error of the
// library source for exactly the rows that are not in `supported`, naming
// `program`; and exactly those rows greyed.
async function sourceMatrix(page, supported, program) {
  const unsupported = ALL_ENTRIES.filter((e) => !supported.includes(e));
  const grey = await greyEntries(page);
  must(
    JSON.stringify([...grey].sort()) === JSON.stringify([...unsupported].sort()),
    `greyed rows: ${grey.join(', ') || 'none'}\n        expected: ${unsupported.join(', ') || 'none'}`,
  );
  must((await tickedEntries(page)).length === 0, 'a variable row is ticked before the matrix');
  const wrong = [];
  for (const entry of ALL_ENTRIES) {
    await box(page, VARIABLE, entry).check();
    await page.waitForTimeout(30);
    const texts = await issueTexts(page);
    const refusal = texts.find((t) => t.includes(`cannot do ${entry}`));
    if (unsupported.includes(entry)) {
      if (!refusal) wrong.push(`${entry}: no "cannot do" error`);
      else if (!refusal.startsWith(`Error: ${program} cannot do ${entry}`)) wrong.push(`${entry}: the error is "${refusal.slice(0, 120)}"`);
      else if (await downloadButton(page).isEnabled()) wrong.push(`${entry}: Download is enabled`);
    } else if (refusal) {
      wrong.push(`${entry}: refused with "${refusal.slice(0, 120)}"`);
    }
    await box(page, VARIABLE, entry).uncheck();
  }
  must(wrong.length === 0, wrong.join('\n        '));
  return `${grey.length} rows greyed (${grey.length === 0 ? 'none' : grey.join(' ')}); ticked one at a time, each of them and no other gives "${program} cannot do …"`;
}

async function groupS() {
  // --- EncyclopeDIA with a library of the user's ---------------------------
  let page = await open();
  await check('S1', 'EncyclopeDIA with a library of the user\'s: the note says a library of your own, no row is greyed, no modification is refused, site scoring is not shown', async () => {
    await makeValid(page);
    await engineSelect(page).selectOption('encyclopedia');
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expectIssueCount(page, 0);
    await expect(note(page)).toContainText('a spectral library of your own');
    await expect(field(page, SITE)).toHaveCount(0);
    const said = await sourceMatrix(page, ALL_ENTRIES, 'nothing');
    await tick(page, VARIABLE, 'Methyl@K', 'Acetyl@K', 'Gln->pyro-Glu@N-term:Q', 'Trimethyl@R');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await shot(page, 's1-encyclopedia-library', { target: section(page) });
    return `${await note(page).innerText()}\n        ${said}`;
  });

  await check('S1x', 'EXTRA: EncyclopeDIA with Carafe off and no library yet: what the note says', async () => {
    await typeInto(page, 'spectral_library', '');
    const text = await note(page).innerText();
    const all = await issueTexts(page);
    info('S1x', `EncyclopeDIA, Carafe off, no library path: the note says "${text.slice(0, 90)}…" while the banner says: ${all.map((t) => t.slice(0, 80)).join(' | ')}`);
    must(!/DIA-NN|Carafe|Cascadia/.test(text), `the note names a program that does not make the library: ${text}`);
    return 'the note names no program';
  });
  await closePage(page);

  // --- EncyclopeDIA with Carafe -------------------------------------------
  page = await open();
  await check('S2', 'EncyclopeDIA with Carafe: the note names Carafe; the rows Carafe cannot do are greyed, Acetyl@Protein_N-term among them; each gives "Carafe cannot do …"', async () => {
    await typeInto(page, 'fasta', '/db/human.fasta');
    await typeInto(page, 'quant_spectra_dir', '/data/wide');
    await engineSelect(page).selectOption('encyclopedia');
    await carafeFile(page);
    await expectIssueCount(page, 0);
    await expect(note(page)).toContainText('made by Carafe.');
    const said = await sourceMatrix(page, CARAFE_FOR_ENCYCLOPEDIA, 'Carafe');
    await shot(page, 's2-encyclopedia-carafe', { target: section(page) });
    return `${await note(page).innerText()}\n        ${said}`;
  });

  await check('S2b', 'Acetyl@Protein_N-term with Carafe: refused for EncyclopeDIA with the sentence about DIA-NN, Download disabled, the click reaches the picker; allowed once the engine is DIA-NN; refused again for EncyclopeDIA; unticked, the error is gone', async () => {
    await tick(page, VARIABLE, 'Acetyl@Protein_N-term');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: Carafe cannot do Acetyl@Protein_N-term, and in this configuration it makes the spectral library\. It can do Acetyl@Protein_N-term for a DIA-NN search only, not for EncyclopeDIA\./.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    const reach = await clickIssueReaches(page, 'Carafe cannot do', VARIABLE);
    await shot(page, 's2b-acetyl-nterm-encyclopedia');
    await engineSelect(page).selectOption('diann');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    must(!(await greyEntries(page)).includes('Acetyl@Protein_N-term'), 'Acetyl@Protein_N-term is still greyed for DIA-NN with Carafe');
    await engineSelect(page).selectOption('encyclopedia');
    await expectIssueCount(page, 1);
    await untick(page, VARIABLE, 'Acetyl@Protein_N-term');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return `${message}\n        after the click the banner covers ${reach.covered} of the picker's ${reach.fieldHeight} px`;
  });

  await check('S2c', 'DIA-NN with Carafe: Acetyl@Protein_N-term and Acetyl@K are both allowed, also together; the matrix is Carafe\'s for a DIA-NN search', async () => {
    await engineSelect(page).selectOption('diann');
    const said = await sourceMatrix(page, CARAFE_FOR_DIANN, 'Carafe');
    await tick(page, VARIABLE, 'Acetyl@Protein_N-term', 'Acetyl@K', 'Phospho@S');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return said;
  });
  await closePage(page);

  // --- Cascadia -------------------------------------------------------------
  page = await open();
  await check('S3', 'Cascadia: the note names Cascadia\'s model; every row but Carbamidomethyl C, Oxidation M and Deamidated N/Q is greyed and refused with "Cascadia\'s model cannot do …"', async () => {
    await setCarafe(page, false);
    await typeInto(page, 'quant_spectra_dir', '/data/wide');
    await engineSelect(page).selectOption('cascadia');
    await expectIssueCount(page, 0);
    await expect(note(page)).toContainText("made by Cascadia's model.");
    await expect(field(page, SITE)).toHaveCount(0);
    const said = await sourceMatrix(page, CASCADIA, "Cascadia's model");
    return `${await note(page).innerText()}\n        ${said}`;
  });

  await check('S3b', 'Cascadia: Oxidation M and Deamidated N/Q together give no error and Download is enabled; Phospho S gives the error, the click reaches the picker, the untick clears it', async () => {
    await tick(page, VARIABLE, 'Oxidation@M', 'Deamidated@N', 'Deamidated@Q');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await expectSettings(page, /variable = \['Oxidation@M', 'Deamidated@NQ'\]/, 'the list in the preview');
    await tick(page, VARIABLE, 'Phospho@S');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: Cascadia's model cannot do Phospho@S, which cannot be told what to search\.$/.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    await clickIssueReaches(page, "Cascadia's model cannot do", VARIABLE);
    await shot(page, 's3-cascadia-phospho');
    await untick(page, VARIABLE, 'Phospho@S');
    await expectIssueCount(page, 0);
    await tick(page, VARIABLE, 'Acetyl@Protein_N-term');
    await expect(issueWith(page, "Cascadia's model cannot do Acetyl@Protein_N-term")).toHaveCount(1);
    await untick(page, VARIABLE, 'Acetyl@Protein_N-term');
    return message;
  });

  await check('S3c', 'EXTRA: Cascadia with a spectral library path typed and with Carafe left on: the source stays Cascadia\'s model', async () => {
    await engineSelect(page).selectOption('diann');
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await engineSelect(page).selectOption('cascadia');
    await expect(note(page)).toContainText("made by Cascadia's model.");
    must((await greyEntries(page)).length === 14, `${(await greyEntries(page)).length} rows greyed with a library path under Cascadia`);
    return await note(page).innerText();
  });
  await closePage(page);

  // --- PDC mode, DIA-NN, Carafe with each PDC source ------------------------
  for (const [id, source, label, fill] of [
    ['S4', 'pdc-files', 'Explicit PDC file list', async (p) => {
      const input = field(p, 'carafe.pdc_files').locator('input[type="text"]');
      await input.fill('a.raw');
      await input.press('Enter');
    }],
    ['S5', 'pdc-sample', 'Random PDC sample', async (p) => {
      await field(p, 'carafe.pdc_n_files').locator('input').fill('2');
    }],
  ]) {
    page = await open();
    await check(id, `PDC mode, DIA-NN, Carafe with "${label}": the note names Carafe, the greyed rows are Carafe's for a DIA-NN search, Methyl K is refused naming Carafe, Acetyl@Protein_N-term and Acetyl K are not`, async () => {
      await setMode(page, 'pdc');
      await typeInto(page, 'pdc.study_id', 'PDC000504');
      await typeInto(page, 'fasta', '/db/human.fasta');
      const select = field(page, 'carafe.source').locator('select');
      const offered = await select.locator('option').evaluateAll((els) => els.map((e) => e.textContent));
      must(offered.includes(label), `the Carafe source select offers: ${offered.join(', ')}`);
      await select.selectOption(source);
      // Before the input is filled in the note already reads the run as Carafe's.
      const before = await note(page).innerText();
      must(/made by Carafe\./.test(before), `before the input is filled in the note is: ${before}`);
      await fill(page);
      await expectIssueCount(page, 0);
      await expect(note(page)).toContainText('made by Carafe.');
      const said = await sourceMatrix(page, CARAFE_FOR_DIANN, 'Carafe');
      await tick(page, VARIABLE, 'Acetyl@Protein_N-term', 'Acetyl@K', 'Phospho@S', 'Phospho@T', 'Phospho@Y');
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      const text = await settings(page);
      must(/variable = \['Phospho@STY', 'Acetyl@Protein_N-term', 'Acetyl@K'\]/.test(text), `the variable line: ${text.split('\n').find((l) => l.includes('variable'))}`);
      must(source === 'pdc-files' ? /pdc_files = \['a\.raw'\]/.test(text) : /pdc_n_files = 2/.test(text), 'the Carafe input is not in the preview');
      await tick(page, VARIABLE, 'Methyl@K');
      await expectIssueCount(page, 1);
      const message = (await issueTexts(page))[0];
      must(/^Error: Carafe cannot do Methyl@K, and in this configuration it makes the spectral library\. With Carafe off/.test(message), `the error: ${message}`);
      await expect(downloadButton(page)).toBeDisabled();
      await clickIssueReaches(page, 'Carafe cannot do', VARIABLE);
      await shot(page, `${id.toLowerCase()}-pdc-${source}`);
      await untick(page, VARIABLE, 'Methyl@K');
      await expectIssueCount(page, 0);
      return `${said}\n        ${message}`;
    });

    if (id === 'S5') {
      await check('S5x', 'EXTRA: PDC mode with Carafe turned off: the note names DIA-NN\'s predictor and Acetyl K, ticked, is refused naming it', async () => {
        await setCarafe(page, false);
        await expect(note(page)).toContainText("made by DIA-NN's library predictor.");
        await expect(issueWith(page, "DIA-NN's library predictor cannot do Acetyl@K")).toHaveCount(1);
        await untick(page, VARIABLE, 'Acetyl@K');
        await expectIssueCount(page, 0);
        return await note(page).innerText();
      });
    }
    await closePage(page);
  }
}

// ---------------------------------------------------------------------------
// V. The validation rules the first round did not assert
// ---------------------------------------------------------------------------

async function groupV() {
  // --- fixed and variable ---------------------------------------------------
  let page = await open();
  await makeValid(page);
  await check('V1', 'fixed-and-variable: Carbamidomethyl C ticked as variable beside the default fixed one: the error, Download disabled, the click reaches the fixed picker; unticking the fixed one clears it', async () => {
    await tick(page, VARIABLE, 'Carbamidomethyl@C');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: Carbamidomethyl@C is both a fixed and a variable modification\./.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    const reach = await clickIssueReaches(page, 'both a fixed and a variable', FIXED);
    await shot(page, 'v1-fixed-and-variable');
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await expectSettings(page, /fixed = \[\]\n(.*\n)*\s*variable = \['Carbamidomethyl@C'\]/, 'fixed = [] and the variable line');
    // And the other way of undoing it.
    await tick(page, FIXED, 'Carbamidomethyl@C');
    await expectIssueCount(page, 1);
    await untick(page, VARIABLE, 'Carbamidomethyl@C');
    await expectIssueCount(page, 0);
    return `${message}\n        after the click the banner covers ${reach.covered} of the field's ${reach.fieldHeight} px`;
  });

  // --- same mass, with the protein N-terminus -------------------------------
  await check('V2', 'same-mass: Acetyl@Protein_N-term with Trimethyl R (a library of the user\'s): the error names both and "at the start of a peptide"; with Trimethyl K too; not with Acetyl K; undone, it clears', async () => {
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await tick(page, VARIABLE, 'Acetyl@Protein_N-term', 'Trimethyl@R');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/Two modifications of the same whole-number mass on one residue: Acetyl@Protein_N-term and Trimethyl@R \(both R\[\+42\] at the start of a peptide\)\./.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    await clickIssueReaches(page, 'same whole-number mass', VARIABLE);
    await shot(page, 'v2-same-mass-nterm');
    await tick(page, VARIABLE, 'Trimethyl@K');
    await expectIssueCount(page, 1);
    const two = (await issueTexts(page))[0];
    must(/Acetyl@Protein_N-term and Trimethyl@K \(both K\[\+42\] at the start of a peptide\); Acetyl@Protein_N-term and Trimethyl@R/.test(two), `with Trimethyl K as well: ${two}`);
    await untick(page, VARIABLE, 'Trimethyl@K', 'Trimethyl@R');
    await expectIssueCount(page, 0);
    await tick(page, VARIABLE, 'Acetyl@K');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await untick(page, VARIABLE, 'Acetyl@K', 'Acetyl@Protein_N-term');
    return message;
  });

  // --- .blib ------------------------------------------------------------------
  await check('V3', '.blib: Trimethyl K with a .blib library and DIA-NN: the error names DIA-NN and the formats; the click reaches the picker; a .dlib clears it; pyro-Glu from Glu is refused too, pyro-Glu from Gln and Methyl K are not; EncyclopeDIA gets its own wording', async () => {
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    await expectIssueCount(page, 0);
    await tick(page, VARIABLE, 'Trimethyl@K');
    await expectIssueCount(page, 1);
    const diann = (await issueTexts(page))[0];
    must(/^Error: Trimethyl@K cannot be searched with a \.blib library and DIA-NN: .* Give the library as a \.dlib, a DIA-NN \.tsv or, with DIA-NN 2, a \.parquet\.$/.test(diann), `the error: ${diann}`);
    await expect(downloadButton(page)).toBeDisabled();
    const grey = await greyEntries(page);
    const noteText = await note(page).innerText();
    await clickIssueReaches(page, 'cannot be searched with a .blib', VARIABLE);
    await shot(page, 'v3-blib-trimethyl');
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    await expectIssueCount(page, 1);
    await untick(page, VARIABLE, 'Trimethyl@K');
    await expectIssueCount(page, 0);
    await tick(page, VARIABLE, 'Gln->pyro-Glu@N-term:Q', 'Methyl@K');
    await expectIssueCount(page, 0);
    await tick(page, VARIABLE, 'Glu->pyro-Glu@N-term:E');
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText('Glu->pyro-Glu@N-term:E cannot be searched with a .blib library and DIA-NN');
    await engineSelect(page).selectOption('encyclopedia');
    await expectIssueCount(page, 1);
    const ency = (await issueTexts(page))[0];
    must(/cannot be searched with a \.blib library and EncyclopeDIA: .* Give the library as a \.dlib or an \.elib\.$/.test(ency), `for EncyclopeDIA: ${ency}`);
    await typeInto(page, 'spectral_library', '/lib/mine.elib');
    await expectIssueCount(page, 0);
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    await expectIssueCount(page, 1);
    await untick(page, VARIABLE, 'Glu->pyro-Glu@N-term:E');
    await expectIssueCount(page, 0);
    await engineSelect(page).selectOption('diann');
    await untick(page, VARIABLE, 'Gln->pyro-Glu@N-term:Q', 'Methyl@K');
    if (grey.length === 0 && /every modification of the list is accepted/.test(noteText)) {
      info('V3', `with a .blib library and Trimethyl K refused, no row is greyed and the note under the picker still says: "${noteText}"`);
    }
    return `${diann}\n        ${ency}`;
  });

  await check('V3x', 'EXTRA: the .blib rule is silent with Carafe on (Carafe\'s library takes the place of the .blib) and for Cascadia', async () => {
    await tick(page, VARIABLE, 'Trimethyl@K');
    await expect(issueWith(page, 'cannot be searched with a .blib')).toHaveCount(1);
    await engineSelect(page).selectOption('cascadia');
    await expect(issueWith(page, 'cannot be searched with a .blib')).toHaveCount(0);
    await expect(issueWith(page, "Cascadia's model cannot do Trimethyl@K")).toHaveCount(1);
    await engineSelect(page).selectOption('diann');
    await carafeFile(page);
    await expect(issueWith(page, 'cannot be searched with a .blib')).toHaveCount(0);
    await expect(issueWith(page, 'Carafe cannot do Trimethyl@K')).toHaveCount(1);
    await setCarafe(page, false);
    await expect(issueWith(page, 'cannot be searched with a .blib')).toHaveCount(1);
    await untick(page, VARIABLE, 'Trimethyl@K');
    await expectIssueCount(page, 0);
    return 'Cascadia and Carafe each give their own error in its place';
  });
  await closePage(page);

  // --- more than five on DIA-NN 1.8.1 ----------------------------------------
  page = await open();
  await makeValid(page);
  await check('V4', 'more than five on DIA-NN 1.8.1: fixed unticked, Carbamidomethyl C and the five others as variable: the error; five give none; a 2.x image or a tag without a version gives none; a 1.9 tag and the empty field give it back', async () => {
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await tick(page, VARIABLE, 'Oxidation@M', 'Phospho@S', 'GG@K', 'Deamidated@N', 'Acetyl@Protein_N-term');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await tick(page, VARIABLE, 'Carbamidomethyl@C');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: 6 variable modifications are asked for, and DIA-NN 1\.8\.1 takes at most five when it predicts a library\. Ask for five or fewer, or use a DIA-NN 2 image\.$/.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    // More rows of one modification are not more modifications.
    await tick(page, VARIABLE, 'Phospho@T', 'Phospho@Y', 'Deamidated@Q');
    await expect(issues(page).first()).toContainText('6 variable modifications');
    const reach = await clickIssueReaches(page, 'takes at most five', VARIABLE);
    await shot(page, 'v4-diann-five');
    const image = field(page, 'images.diann').locator('input[type="text"]');
    await expect(image, 'the DIA-NN image field is on the page without advanced options').toBeVisible();
    const seen = [];
    for (const [tag, errorExpected] of [
      ['quay.io/protio/diann:2.3.0', false],
      ['quay.io/protio/diann:2.0', false],
      ['mydiann:latest', false],
      ['mydiann', false],
      ['quay.io/protio/diann:1.9.2', true],
      ['quay.io/protio/diann:1.8.1', true],
      ['', true],
    ]) {
      await image.fill(tag);
      await expectIssueCount(page, errorExpected ? 1 : 0);
      if (errorExpected && tag !== '') {
        const version = /\d+(\.\d+)+/.exec(tag.split(':').pop())[0];
        await expect(issues(page).first()).toContainText(`DIA-NN ${version} takes at most five`);
      }
      seen.push(`"${tag}": ${errorExpected ? 'error' : 'none'}`);
    }
    await untick(page, VARIABLE, 'GG@K');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return `${message}\n        images.diann ${seen.join('; ')}\n        after the click the banner covers ${reach.covered} of the picker's ${reach.fieldHeight} px`;
  });

  await check('V4x', 'EXTRA: six with a library of the user\'s, and six with Carafe, give no "at most five" error (DIA-NN predicts nothing, or a training library of five at most)', async () => {
    await tick(page, VARIABLE, 'GG@K');
    await expectIssueCount(page, 1);
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expectIssueCount(page, 0);
    await typeInto(page, 'spectral_library', '');
    await expectIssueCount(page, 1);
    await carafeFile(page);
    await expectIssueCount(page, 0);
    await setCarafe(page, false);
    await expectIssueCount(page, 1);
    return 'library: none; Carafe: none; neither: the error';
  });
  await closePage(page);

  // --- option strings ---------------------------------------------------------
  page = await open();
  await makeValid(page);
  await check('V5', 'diann.search_params: --var-mod gives the error (advanced options off: the click turns them on and reaches the field); --mod alone is allowed; --peptidoforms and --monitor-mod are refused; the cleared field clears it', async () => {
    await setAdvanced(page, true);
    await typeInto(page, SEARCH, '--qvalue 0.01 --var-mod UniMod:21,79.966331,STY');
    await setAdvanced(page, false);
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: --var-mod cannot be set in the DIA-NN search parameters: the workflow writes the modification options of DIA-NN itself and stops when it finds one there\. Remove it \(with its value\) and use the Modifications section instead\.$/.test(message), `the error: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    await expect(field(page, SEARCH)).toHaveCount(0);
    await clickIssueReaches(page, 'cannot be set in the DIA-NN search parameters', SEARCH);
    await expect(page.locator('#toggle-advanced')).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'v5-search-params');
    await typeInto(page, SEARCH, '--qvalue 0.01 --mod UniMod:34,14.01565');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await expectSettings(page, /search_params = '--qvalue 0\.01 --mod UniMod:34,14\.01565'/, 'the --mod string in the preview');
    await typeInto(page, SEARCH, '--qvalue 0.01 --peptidoforms --monitor-mod UniMod:21');
    await expectIssueCount(page, 1);
    const two = (await issueTexts(page))[0];
    must(/^Error: --monitor-mod, --peptidoforms cannot be set .* Remove them \(with their values\) and use the Modifications section instead\. The workflow has no setting for --monitor-mod\.$/.test(two), `two options: ${two}`);
    // Whole tokens only.
    await typeInto(page, SEARCH, '--qvalue 0.01 --var-modx --xvar-mod');
    await expectIssueCount(page, 0);
    await typeInto(page, SEARCH, '--qvalue 0.01 --unimod4');
    await expectIssueCount(page, 1);
    await typeInto(page, SEARCH, '');
    await expectIssueCount(page, 0);
    return `${message}\n        ${two}`;
  });

  await check('V5b', 'diann.fasta_digest_params: --mod is refused there ("no setting"), and so is --var-mods; both strings wrong give two errors', async () => {
    await typeInto(page, DIGEST, '--il-eq --mod UniMod:34,14.01565');
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/^Error: --mod cannot be set in the DIA-NN library prediction options: .* Remove it \(with its value\)\. The workflow has no setting for --mod\.$/.test(message), `the error: ${message}`);
    await clickIssueReaches(page, 'DIA-NN library prediction options', DIGEST);
    await typeInto(page, DIGEST, '--il-eq --var-mods 3');
    await expect(issues(page).first()).toContainText('--var-mods cannot be set in the DIA-NN library prediction options');
    await typeInto(page, SEARCH, '--var-mod UniMod:35,15.994915,M');
    await expectIssueCount(page, 2);
    await typeInto(page, SEARCH, '');
    await typeInto(page, DIGEST, '--il-eq');
    await expectIssueCount(page, 0);
    return message;
  });

  await check('V5c', 'EXTRA: the two DIA-NN strings are not checked for an EncyclopeDIA search without Carafe; with Carafe on the digest string is checked again and the search string is not', async () => {
    await typeInto(page, DIGEST, '--il-eq --var-mod UniMod:35,15.994915,M');
    await typeInto(page, SEARCH, '--var-mod UniMod:35,15.994915,M');
    await expectIssueCount(page, 2);
    await engineSelect(page).selectOption('encyclopedia');
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    const written = (await settings(page)).split('\n').filter((l) => /var-mod/.test(l)).map((l) => l.trim());
    await carafeFile(page);
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText('DIA-NN library prediction options');
    const reach = await clickIssueReaches(page, 'DIA-NN library prediction options', DIGEST);
    await typeInto(page, DIGEST, '');
    await expectIssueCount(page, 0);
    info('V5c', `with EncyclopeDIA and no Carafe the unchecked strings are still written to the file: ${written.join(' | ') || '(neither is written)'}`);
    return `EncyclopeDIA without Carafe: none; with Carafe: the digest string only (field reached, ${reach.covered} px covered)`;
  });
  await closePage(page);

  page = await open();
  await check('V6', 'carafe.cli_options: -varMod 2, -varMod=2 and --varMod 2 each give the error; -varModX does not; the click turns advanced options on and reaches the field; Carafe off silences it', async () => {
    await typeInto(page, 'fasta', '/db/human.fasta');
    await typeInto(page, 'quant_spectra_dir', '/data/wide');
    await carafeFile(page);
    await expectIssueCount(page, 0);
    await setAdvanced(page, true);
    const seen = [];
    for (const [text, refused] of [
      ['-fdr 0.01 -varMod 2', '-varMod'],
      ['-fdr 0.01 -varMod=2', '-varMod'],
      ['-fdr 0.01 --varMod 2', '-varMod'],
      ['-fdr 0.01 -varModX 2', null],
      ['-fdr 0.01 -maxVar 2 -mode general', '-maxVar, -mode'],
      ['-fdr 0.01 -user_var_mods x -mod2mass y', '-user_var_mods, -mod2mass'],
      ['-fdr 0.01 -fixMod 0', '-fixMod'],
      ['-fdr 0.01', null],
    ]) {
      await typeInto(page, CLI, text);
      await expectIssueCount(page, refused ? 1 : 0);
      if (refused) {
        const message = (await issueTexts(page))[0];
        must(message.startsWith(`Error: ${refused} cannot be set in the Carafe CLI options: the workflow writes the modification options of Carafe itself`), `"${text}": ${message}`);
        await expect(downloadButton(page)).toBeDisabled();
      }
      seen.push(`"${text}": ${refused ?? 'none'}`);
    }
    await typeInto(page, CLI, '-fdr 0.01 -varMod=2');
    await setAdvanced(page, false);
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    const reach = await clickIssueReaches(page, 'Carafe CLI options', CLI);
    await expect(page.locator('#toggle-advanced')).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'v6-carafe-cli');
    await setCarafe(page, false);
    await expectIssueCount(page, 0);
    await expectNoSettings(page, /cli_options/, 'cli_options is not written with Carafe off');
    await setCarafe(page, true);
    await expectIssueCount(page, 1);
    await typeInto(page, CLI, '-fdr 0.01');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return `${seen.join('; ')}\n        ${message}\n        field reached, ${reach.covered} px of ${reach.fieldHeight} covered by the banner`;
  });
  await closePage(page);

  // --- msconvert only ---------------------------------------------------------
  const modificationMessage = /modification|cannot do|cannot be set in|\.blib|at most five|is not in|<name>@<sites>|Cascadia needs/i;
  const states = [
    ['a DIA-NN prediction with seven things wrong', {
      use_carafe: false,
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'modifications.fixed': ['Carbamidomethyl@C', 'Oxidation@M'],
      'modifications.variable': ['Sulfo@Y', 'Carbamidomethyl@C', 'Methyl@K', 'Acetyl@K', 'Trimethyl@K'],
      'modifications.max_variable': 2,
      [DIGEST]: '--il-eq --unimod4',
      [SEARCH]: '--qvalue 0.01 --var-mod UniMod:35,15.994915,M',
    }, 7],
    ['a .blib library with Trimethyl R', {
      use_carafe: false,
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      spectral_library: '/lib/mine.blib',
      'modifications.variable': ['Trimethyl@R'],
    }, 1],
    ['Carafe with -varMod and Methyl K', {
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'carafe.source': 'file',
      'carafe.spectra_file': '/train/dda.mzML',
      [CLI]: '-fdr 0.01 -varMod 2',
      'modifications.variable': ['Methyl@K'],
    }, 2],
    ['Cascadia without the fixed modification, with Phospho', {
      use_carafe: false,
      search_engine: 'cascadia',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'modifications.fixed': [],
      'modifications.variable': ['Phospho@STY'],
    }, 2],
    ['six on DIA-NN 1.8.1', {
      use_carafe: false,
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'modifications.fixed': [],
      'modifications.variable': ['Carbamidomethyl@C', 'Oxidation@M', 'Phospho@STY', 'GG@K', 'Deamidated@NQ', 'Acetyl@Protein_N-term'],
    }, 1],
  ];
  let index = 0;
  for (const [what, values, expected] of states) {
    index++;
    page = await open({ seed: envelope({ values }) });
    await check(`V7-${index}`, `msconvert only: ${what}: ${expected} modification error(s), none with "msconvert-only mode" on, all back with it off`, async () => {
      await expectIssueCount(page, expected);
      const before = await issueTexts(page);
      must(before.every((t) => modificationMessage.test(t)), `an issue that is not about modifications: ${before.join(' | ')}`);
      await expect(downloadButton(page)).toBeDisabled();
      if (index === 1) {
        await shot(page, 'v7-seven-errors');
        const height = Math.round((await summary(page).boundingBox()).height);
        info('V7-1', `the banner with ${expected} modification errors is ${height} px high at 1400 x 1000`);
      }
      // "msconvert-only mode" is an advanced field.
      await setAdvanced(page, true);
      await expectIssueCount(page, expected);
      await setSwitch(page, 'msconvert_only', true);
      const during = (await issueTexts(page)).filter((t) => modificationMessage.test(t));
      must(during.length === 0, `with msconvert-only on: ${during.join(' | ')}`);
      const others = await issueTexts(page);
      const enabled = await downloadButton(page).isEnabled();
      must(others.length > 0 || enabled, 'no issue is left and Download is still disabled');
      await setSwitch(page, 'msconvert_only', false);
      await expectIssueCount(page, expected);
      const after = await issueTexts(page);
      must(JSON.stringify(after) === JSON.stringify(before), 'the issues after msconvert-only was turned off again are not those from before');
      return `${before.map((t) => t.slice(7, 75)).join(' | ')}\n        with msconvert-only on: ${others.length} issue(s) of any kind, Download ${enabled ? 'enabled' : 'disabled'}`;
    });
    await closePage(page);
  }

  // --- the site scoring warning ---------------------------------------------
  page = await open();
  await makeValid(page);
  await check('V8', 'site scoring on the default DIA-NN 1.8.1 image: a variable modification brings an amber warning that does not block Download; the click reaches the switch; the switch off, a DIA-NN 2 image, or no variable modification clears it; it is there for Carafe with EncyclopeDIA and silent in conversion-only mode', async () => {
    const warning = () => warnings(page).filter({ hasText: 'DIA-NN site scoring is on, but it needs a DIA-NN 2 image' });
    await expect(warning()).toHaveCount(0);
    await tick(page, VARIABLE, 'Phospho@S');
    await expect(warning()).toHaveCount(1);
    const text = (await warning().innerText()).replace(/\s+/g, ' ');
    must(/DIA-NN 1\.8\.1/.test(text), `the warning does not name the version: ${text}`);
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await shot(page, 'v8-site-scoring-warning');
    // The click goes to the switch.
    await toTop(page);
    await warning().click();
    await expect
      .poll(() => inViewport(page, field(page, 'diann.site_scoring')), { message: 'a click on the warning brings the switch into view', timeout: 5000 })
      .toBe(true);
    // Each way of clearing it.
    await setSwitch(page, 'diann.site_scoring', false);
    await expect(warning()).toHaveCount(0);
    await setSwitch(page, 'diann.site_scoring', true);
    await expect(warning()).toHaveCount(1);
    await typeInto(page, 'images.diann', 'mylab/diann:2.3.0');
    await expect(warning()).toHaveCount(0);
    await typeInto(page, 'images.diann', 'mylab/diann:latest');
    await expect(warning()).toHaveCount(0);
    await typeInto(page, 'images.diann', 'quay.io/protio/diann:1.8.1');
    await expect(warning()).toHaveCount(1);
    await untick(page, VARIABLE, 'Phospho@S');
    await expect(warning()).toHaveCount(0);
    await tick(page, VARIABLE, 'Phospho@S');
    await expect(warning()).toHaveCount(1);
    // Carafe with EncyclopeDIA: the switch is shown (the training search), and so is the warning.
    await engineSelect(page).selectOption('encyclopedia');
    await expect(warning()).toHaveCount(0);
    await carafeFile(page);
    await expect(field(page, 'diann.site_scoring').getByRole('switch')).toHaveCount(1);
    await expect(warning()).toHaveCount(1);
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    // Conversion only: nothing is searched.
    await setAdvanced(page, true);
    await setSwitch(page, 'msconvert_only', true);
    await expect(warning()).toHaveCount(0);
    return text;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// R. A valid browser-made config for each engine really starts
// ---------------------------------------------------------------------------

// The lines the workflow logs for a request, as its modification_report()
// writes them.
function expectedLogLines(fixed, variable, max) {
  return [
    `Fixed modifications: ${fixed.length > 0 ? fixed.join(', ') : 'none'}`,
    `Variable modifications: ${variable.length > 0 ? `${variable.join(', ')} (at most ${max} on one peptide)` : 'none'}`,
  ];
}

async function skipQc(page) {
  await setSwitch(page, 'qc_report.skip', true);
}

async function groupR() {
  if (!HAS_PROOF) {
    for (const id of ['R1', 'R2', 'R3', 'R4', 'R5']) skip(id, 'a browser-made config given to a stub run', 'no --proof folder with run-one.sh');
    return;
  }
  const fasta = join(resources, 'test.fasta');
  const wide = join(resources, 'wide-window');
  const mzml = join(resources, 'mzml-window');
  const dlib = join(resources, 'test.dlib');

  const cases = [
    {
      id: 'R1',
      name: 'r2-carafe-diann-phospho-acetylk',
      title: 'Carafe + DIA-NN with Phospho STY and Acetyl K',
      ticks: ['Phospho@S', 'Phospho@T', 'Phospho@Y', 'Acetyl@K'],
      max: 2,
      lines: [/variable = \['Phospho@STY', 'Acetyl@K'\]/, /max_variable = 2/, /fixed = \['Carbamidomethyl@C'\]/, /search_engine = 'diann'/, /spectra_dir = '.*mzml-window'/],
      log: [/Modification options of Carafe: -fixMod 1 -varMod 6,7,8,9 -maxVar 2 -mode phosphorylation/, /Modification options of Skyline: .*Phospho \(ST\).*Phospho \(Y\).*Acetyl \(K\)/],
      setup: async (page) => {
        await typeInto(page, 'fasta', fasta);
        await typeInto(page, 'quant_spectra_dir', mzml);
        await typeInto(page, 'quant_spectra_files', '*.mzML');
        await field(page, 'carafe.source').locator('select').selectOption('dir');
        await typeInto(page, 'carafe.spectra_dir', mzml);
        await setAdvanced(page, true);
        await typeInto(page, 'carafe.spectra_files', '*.mzML');
      },
    },
    {
      id: 'R2',
      name: 'r2-carafe-encyclopedia-phospho',
      title: 'Carafe + EncyclopeDIA with Phospho STY',
      ticks: ['Phospho@S', 'Phospho@T', 'Phospho@Y'],
      max: null,
      lines: [/variable = \['Phospho@STY'\]/, /fixed = \['Carbamidomethyl@C'\]/, /search_engine = 'encyclopedia'/, /spectra_dir = '.*mzml-window'/],
      log: [/Modification options of Carafe: -fixMod 1 -varMod 7,8,9 -maxVar 1 -mode phosphorylation/],
      setup: async (page) => {
        await typeInto(page, 'fasta', fasta);
        await typeInto(page, 'quant_spectra_dir', mzml);
        await typeInto(page, 'quant_spectra_files', '*.mzML');
        await engineSelect(page).selectOption('encyclopedia');
        await field(page, 'carafe.source').locator('select').selectOption('dir');
        await typeInto(page, 'carafe.spectra_dir', mzml);
        await setAdvanced(page, true);
        await typeInto(page, 'carafe.spectra_files', '*.mzML');
      },
    },
    {
      id: 'R3',
      name: 'r2-cascadia-oxidation',
      title: 'Cascadia with Oxidation M',
      ticks: ['Oxidation@M'],
      max: null,
      lines: [/variable = \['Oxidation@M'\]/, /fixed = \['Carbamidomethyl@C'\]/, /search_engine = 'cascadia'/],
      log: [/Modification options of Skyline: .*Oxidation \(M\)/],
      setup: async (page) => {
        await setCarafe(page, false);
        await typeInto(page, 'quant_spectra_dir', wide);
        await typeInto(page, 'quant_spectra_files', '*.raw');
        await engineSelect(page).selectOption('cascadia');
      },
    },
    {
      id: 'R4',
      name: 'r2-diann-dlib-methylk-trimethylr',
      title: 'DIA-NN with test.dlib as library, Methyl K and Trimethyl R',
      ticks: ['Methyl@K', 'Trimethyl@R'],
      max: null,
      lines: [/variable = \['Methyl@K', 'Trimethyl@R'\]/, /fixed = \['Carbamidomethyl@C'\]/, /search_engine = 'diann'/, /spectral_library = '.*test\.dlib'/],
      log: [/Modification options of the DIA-NN search steps: none/, /Modification options of Skyline: .*Methyl \(K\).*Trimethyl \(R\)/],
      setup: async (page) => {
        await setCarafe(page, false);
        await typeInto(page, 'fasta', fasta);
        await typeInto(page, 'quant_spectra_dir', wide);
        await typeInto(page, 'quant_spectra_files', '*.raw');
        await typeInto(page, 'spectral_library', dlib);
      },
    },
    {
      id: 'R5',
      name: 'r2-encyclopedia-dlib-methylk',
      title: 'EncyclopeDIA with test.dlib and Methyl K',
      ticks: ['Methyl@K'],
      max: null,
      lines: [/variable = \['Methyl@K'\]/, /fixed = \['Carbamidomethyl@C'\]/, /search_engine = 'encyclopedia'/, /spectral_library = '.*test\.dlib'/],
      log: [/Modification options of Skyline: .*Methyl \(K\)/],
      setup: async (page) => {
        await setCarafe(page, false);
        await typeInto(page, 'fasta', fasta);
        await typeInto(page, 'quant_spectra_dir', mzml);
        await typeInto(page, 'quant_spectra_files', '*.mzML');
        await engineSelect(page).selectOption('encyclopedia');
        await typeInto(page, 'spectral_library', dlib);
      },
    },
  ];

  cases.push({
    id: 'R6',
    name: 'r2-diann-dlib-long-list',
    title: 'EXTRA: DIA-NN with test.dlib and eleven variable rows, a list the file writes over several lines',
    ticks: ['Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'GG@K', 'Deamidated@N', 'Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q', 'Glu->pyro-Glu@N-term:E', 'Methyl@R', 'Dimethyl@K'],
    max: 3,
    lines: [/variable = \[\n/, /max_variable = 3/, /spectral_library = '.*test\.dlib'/],
    log: [/Modification options of Skyline: .*Gln->pyro-Glu \(N-term Q\).*Glu->pyro-Glu \(N-term E\).*Methyl \(R\).*Dimethyl \(K\)/],
    setup: async (page) => {
      await setCarafe(page, false);
      await typeInto(page, 'fasta', fasta);
      await typeInto(page, 'quant_spectra_dir', wide);
      await typeInto(page, 'quant_spectra_files', '*.raw');
      await typeInto(page, 'spectral_library', dlib);
    },
  });

  cases.push({
    id: 'R7',
    name: 'r2-encyclopedia-dlib-leftover-diann-settings',
    title: 'EXTRA: EncyclopeDIA with test.dlib, and what the form leaves in the file from a DIA-NN setup (both DIA-NN strings with --var-mod, diann.site_scoring = false)',
    ticks: ['Oxidation@M'],
    max: null,
    lines: [/site_scoring = false/, /search_params = '--qvalue 0\.01 --var-mod UniMod:35,15\.994915,M'/, /fasta_digest_params = '--il-eq --var-mod UniMod:35,15\.994915,M'/, /search_engine = 'encyclopedia'/],
    log: [/Modification options of Skyline: .*Oxidation \(M\)/],
    setup: async (page) => {
      await setCarafe(page, false);
      await typeInto(page, 'fasta', fasta);
      await typeInto(page, 'quant_spectra_dir', mzml);
      await typeInto(page, 'quant_spectra_files', '*.mzML');
      await setAdvanced(page, true);
      await typeInto(page, DIGEST, '--il-eq --var-mod UniMod:35,15.994915,M');
      await typeInto(page, SEARCH, '--qvalue 0.01 --var-mod UniMod:35,15.994915,M');
      await siteSwitch(page).click();
      await engineSelect(page).selectOption('encyclopedia');
      await typeInto(page, 'spectral_library', dlib);
    },
  });
  cases.push({
    id: 'R8',
    name: 'r2-msconvert-only-refused-modifications',
    title: 'EXTRA: "msconvert-only mode" with modifications the form would refuse otherwise (Acetyl K and Trimethyl K, DIA-NN\'s predictor): the form lets it through, and so does the workflow',
    ticks: ['Acetyl@K', 'Trimethyl@K'],
    max: null,
    noBlock: true,
    lines: [/variable = \['Acetyl@K', 'Trimethyl@K'\]/, /msconvert_only = true/],
    log: [],
    setup: async (page) => {
      await setCarafe(page, false);
      await typeInto(page, 'fasta', fasta);
      await typeInto(page, 'quant_spectra_dir', wide);
      await typeInto(page, 'quant_spectra_files', '*.raw');
    },
    after: async (page) => {
      await expectIssueCount(page, 2);
      await setAdvanced(page, true);
      await setSwitch(page, 'msconvert_only', true);
    },
  });

  // Build them all in the browser first, then run them one after another.
  for (const c of cases) {
    c.built = null;
    const page = await open();
    try {
      await c.setup(page);
      await skipQc(page);
      await tick(page, VARIABLE, ...c.ticks);
      if (c.max !== null) await maxInput(page).fill(String(c.max));
      if (c.after) await c.after(page);
      await expectIssueCount(page, 0);
      const shown = await previewText(page);
      const saved = await download(page);
      must(withoutTimestamp(saved).trimEnd() === withoutTimestamp(shown).trimEnd(), 'the downloaded file is not the text of the preview');
      const text = settingsOf(saved);
      for (const line of c.lines) must(line.test(text), `the downloaded file has no ${line}`);
      must(/qc_report\.skip = true/.test(text), 'the downloaded file does not skip the QC report');
      await saveCase(c.name, saved);
      await navTo(page, 'Modifications').click();
      await page.waitForTimeout(500);
      await shot(page, `${c.id.toLowerCase()}-${c.name}`);
      c.built = saved;
    } catch (err) {
      c.error = err;
    }
    await closePage(page);
    if (c.built && RUN_STUB) c.run = stubRun(c.name);
  }

  for (const c of cases) {
    await check(c.id, `${c.title}: built in the browser, downloaded, the stub run exits 0 and logs what was ticked`, async () => {
      if (!c.built) throw c.error;
      if (!RUN_STUB) return `saved ${c.name}.config (stub run not done: --no-stub)`;
      const run = await c.run;
      if (c.noBlock) {
        must(run.ok, `run-one.sh printed "${run.printed}"; the end of ${run.logPath}:\n${run.log.split('\n').slice(-14).join('\n')}`);
        must(run.block.length === 0, 'the log has modification lines in a conversion-only run');
        return `${c.name} exit=0 (a conversion-only run checks and logs no modifications)`;
      }
      const said = mustHaveRun(run, c.name);
      const block = run.block.join('\n');
      for (const line of expectedLogLines(['Carbamidomethyl@C'], c.ticks, c.max ?? 1)) {
        must(block.includes(line), `the log has no "${line}":\n${block}`);
      }
      for (const line of c.log) must(line.test(block), `the log has no ${line}:\n${block}`);
      return said;
    });
  }
}

// ---------------------------------------------------------------------------
// O. Old files through the real browser, end to end
// ---------------------------------------------------------------------------

const RELEASED = ['released-carafe-diann-phospho', 'released-carafe-encyclopedia-default', 'released-diann-default', 'released-diann-library'];
const OLD_SETTING = /include_phosphorylation|include_oxidized_methionine|max_mod_option|--unimod4|-fixMod/;

async function groupO() {
  if (!HAS_PROOF || !RELEASED.every((n) => existsSync(join(PROOF, 'cases', `${n}.config`)))) {
    for (const n of RELEASED) skip(`O-${n}`, 'a released file loaded, downloaded and given to a stub run', 'no --proof folder with cases/released-*.config and run-one.sh');
    return;
  }
  const jobs = [];
  for (const name of RELEASED) {
    const job = { name, out: `r2-reloaded-${name.replace('released-', '')}` };
    jobs.push(job);
    const page = await open();
    try {
      const source = await readFile(join(PROOF, 'cases', `${name}.config`), 'utf8');
      must(OLD_SETTING.test(settingsOf(source)), `${name}.config has no old setting in it: it is not a file of release v0.1.11`);
      const loaded = await loadAndConfirm(page, join(PROOF, 'cases', `${name}.config`));
      job.notes = loaded.notes;
      must((await question(page).count()) === 0, 'the question about the fixed modification is asked for a file that had --unimod4 / -fixMod 1');
      await emptyOldStrings(page, { 'released-carafe-diann-phospho': 2 }[name] ?? 1);
      await expectIssueCount(page, 0);
      job.first = await download(page);
      const old = OLD_SETTING.exec(settingsOf(job.first));
      must(old === null, `the downloaded file still has ${old?.[0]}`);
      must(/modifications/.test(settingsOf(job.first)), 'the downloaded file has no modifications line');
      await saveCase(job.out, job.first);
    } catch (err) {
      job.error = err;
    }
    await closePage(page);
    if (job.first && RUN_STUB) job.run = stubRun(job.out);

    // The downloaded file, loaded again in a new browser.
    if (job.first) {
      const again = await open();
      try {
        const dialog = await loadFile(again, join(PROOF, 'cases', `${job.out}.config`));
        job.againNotes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
        job.againDiscarded = await group(dialog, 'discarded').locator('ul li').allInnerTexts();
        job.againGroups = await dialog.locator('details > summary').allInnerTexts();
        await confirmLoad(again);
        job.againQuestion = await question(again).count();
        job.againNotice = await migrationNotice(again).count();
        job.againIssues = await issueTexts(again);
        job.second = await download(again);
      } catch (err) {
        job.againError = err;
      }
      await closePage(again);
    }
  }

  for (const job of jobs) {
    await check(`O-${job.name}`, `${job.name}.config: loaded with "Load config…", confirmed, its option strings emptied, downloaded; the stub run of the result exits 0`, async () => {
      if (!job.first) throw job.error;
      const firstLine = (settingsOf(job.first).split('\n').find((l) => /variable = /.test(l)) ?? '(no variable line)').trim();
      if (!RUN_STUB) return `${job.notes.length} note(s); ${firstLine}; saved ${job.out}.config (stub run not done: --no-stub)`;
      const run = await job.run;
      return `${job.notes.length} note(s) in the dialog; ${firstLine}\n        ${mustHaveRun(run, job.out)}`;
    });
    await check(`O2-${job.name}`, `${job.name}.config: the downloaded file, loaded again, shows no note about modifications and downloads the same bytes (but for the time)`, async () => {
      if (!job.first) throw new Error('the first download was not made');
      if (job.againError) throw job.againError;
      must(job.againNotes.length === 0, `notes when it is loaded again: ${job.againNotes.join(' | ')}`);
      must(job.againDiscarded.length === 0, `discarded when it is loaded again: ${job.againDiscarded.join(' | ')}`);
      must(job.againQuestion === 0 && job.againNotice === 0, 'a question or a draft notice after the second load');
      must(job.againIssues.length === 0, `issues after the second load: ${job.againIssues.join(' | ')}`);
      const a = withoutTimestamp(job.first);
      const b = withoutTimestamp(job.second);
      if (a !== b) {
        const la = a.split('\n');
        const lb = b.split('\n');
        const at = la.findIndex((l, i) => l !== lb[i]);
        throw new Error(`the second download differs from the first at line ${at + 1}:\n- ${la[at]}\n+ ${lb[at]}`);
      }
      return `dialog groups on the second load: ${job.againGroups.join(', ') || 'none'}; ${a.split('\n').length} lines identical`;
    });
  }
}

// ---------------------------------------------------------------------------
// Q. The fixed-modification question in depth
// ---------------------------------------------------------------------------

async function expectQuestionOpen(page, why) {
  await expect(question(page), `the question ${why}`).toBeVisible();
  await expect(question(page).getByRole('button'), `the two answers ${why}`).toHaveCount(2);
  await expect(issueWith(page, 'Choose the fixed modification'), `the error ${why}`).toHaveCount(1);
  await expect(downloadButton(page), `Download ${why}`).toBeDisabled();
  await expectNoSettings(page, /modifications\.fixed|fixed = /, `no modifications.fixed line ${why}`);
}

async function groupQ(tmp) {
  // A DIA-NN file as the builder wrote it, with --unimod4 taken out by hand.
  const noUnimod = join(tmp, 'no-unimod4.config');
  await writeFile(
    noUnimod,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    quant_spectra_glob = '*.raw'",
      "    search_engine = 'diann'",
      "    diann.search_params = '--qvalue 0.01'",
      "    diann.fasta_digest_params = '--il-eq'",
      '    qc_report.skip = true',
      '}',
      '',
    ].join('\n'),
  );
  // The case that comes from Carafe.
  const fixMod0 = join(tmp, 'carafe-fixmod-0.config');
  await writeFile(
    fixMod0,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'encyclopedia'",
      "    carafe.spectra_file = '/train/dda.mzML'",
      "    carafe.cli_options = '-fdr 0.01 -fixMod 0 -clip_n_m'",
      '    qc_report.skip = true',
      '}',
      '',
    ].join('\n'),
  );
  const answered = join(tmp, 'answered.config');
  await writeFile(
    answered,
    [
      'params {',
      "    fasta = '/db/other.fasta'",
      "    quant_spectra_dir = '/data/other'",
      "    search_engine = 'diann'",
      "    diann.fasta_digest_params = '--il-eq'",
      '    modifications.fixed = []',
      '}',
      '',
    ].join('\n'),
  );

  let page = await open();
  await check('Q5a', '(a) while the question is open, Edit and Apply with nothing changed: the question is still open and Download still disabled', async () => {
    const { notes } = await loadAndConfirm(page, noUnimod);
    must(notes.some((n) => /diann\.fasta_digest_params has no --unimod4/.test(n)), `the dialog's notes: ${notes.join(' | ')}`);
    await expectQuestionOpen(page, 'after the load');
    await expect(copyButton(page), 'Copy while the question is open').toBeDisabled();
    const text = await startEdit(page);
    must(!/modifications/.test(settingsOf(text)), 'the editor text has a modifications line while the question is open');
    const groups = await applyEdit(page);
    await expectQuestionOpen(page, 'after Edit and Apply without a change');
    // Twice: the second Apply starts from a state that came from an Apply.
    await startEdit(page);
    await applyEdit(page);
    await expectQuestionOpen(page, 'after a second Edit and Apply');
    return `Apply showed: ${groups.join(', ') || 'no dialog'}; the question, its error and the disabled Download are still there`;
  });

  await check('Q5c', '(c) while open, the page is reloaded: still open; and Edit and Apply after the reload keeps it open', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await ready(page);
    await expectQuestionOpen(page, 'after a reload');
    await startEdit(page);
    await applyEdit(page);
    await expectQuestionOpen(page, 'after a reload and Edit and Apply');
    return 'open after the reload, and after Edit and Apply';
  });

  await check('Q5b', '(b) while open, Edit, a line "modifications.fixed = []" typed inside params { }, Apply: answered, the box is there and unticked', async () => {
    const text = await startEdit(page);
    must(text.includes('params {\n'), 'the editor text has no "params {" line');
    await editor(page).fill(text.replace('params {\n', 'params {\n    modifications.fixed = []\n'));
    await applyEdit(page);
    await expect(question(page)).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeVisible();
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).not.toBeChecked();
    await expectSettings(page, /^\s*modifications\.fixed = \[\]$/m, 'modifications.fixed = [] in the preview');
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(0);
    await expect(downloadButton(page)).toBeEnabled();
    return 'no question, the box unticked, modifications.fixed = [] in the preview, Download enabled';
  });

  await check('Q5f', '(f) Reset clears an open question: the box is back, ticked, and a reload does not bring the question back', async () => {
    await loadAndConfirm(page, noUnimod);
    await expectQuestionOpen(page, 'after loading the file again');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(0);
    await expectSettings(page, /^\s*modifications\.fixed = \['Carbamidomethyl@C'\]$/m, 'the default fixed line');
    await page.reload({ waitUntil: 'networkidle' });
    await ready(page);
    await expect(question(page)).toHaveCount(0);
    const stored = await page.evaluate((k) => {
      const raw = localStorage.getItem(k);
      return raw === null ? [] : Object.keys(JSON.parse(raw).state.values);
    }, STORAGE_KEY);
    must(!stored.includes('modifications.fixed_question'), 'the stored draft still has modifications.fixed_question');
    return 'question gone, fixed ticked, nothing of it in the stored draft';
  });

  await check('Q5g', '(g) loading another file while the question is open replaces it: a file that states modifications.fixed closes it, a file with another reason asks with that reason', async () => {
    await loadAndConfirm(page, noUnimod);
    await expectQuestionOpen(page, 'after loading the first file');
    const first = await question(page).locator('p').innerText();
    await loadAndConfirm(page, answered);
    await expect(question(page)).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).not.toBeChecked();
    await expectSettings(page, /^\s*modifications\.fixed = \[\]$/m, 'the fixed line of the second file');
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(0);
    await loadAndConfirm(page, noUnimod);
    await expectQuestionOpen(page, 'after loading the first file a second time');
    await loadAndConfirm(page, fixMod0);
    await expectQuestionOpen(page, 'after loading the Carafe file over it');
    const second = await question(page).locator('p').innerText();
    must(/carafe\.cli_options had -fixMod 0/.test(second) && !/--unimod4/.test(second), `the question after the Carafe file: ${second}`);
    return `first: "${first.slice(0, 90)}…"\n        then: "${second.slice(0, 90)}…"`;
  });
  await closePage(page);

  page = await open();
  await check('Q5e', "(e) search_engine = 'encyclopedia', a Carafe spectra file and carafe.cli_options with -fixMod 0: the question is asked, -fixMod 0 is gone from the options field, and Edit then Apply keeps the question open", async () => {
    const dialog = await loadFile(page, fixMod0);
    const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
    await shot(page, 'q5e-dialog');
    await confirmLoad(page);
    must(notes.some((n) => /^-fixMod 0 was removed from carafe\.cli_options/.test(n)), `no note for -fixMod 0: ${notes.join(' | ')}`);
    must(notes.some((n) => /^carafe\.cli_options had -fixMod 0, which used to mean that cysteine is not carbamidomethylated/.test(n)), `no note with the question: ${notes.join(' | ')}`);
    await expectQuestionOpen(page, 'after the load');
    const asked = await question(page).locator('p').innerText();
    must(/carafe\.cli_options had -fixMod 0/.test(asked), `the question: ${asked}`);
    await expect(engineSelect(page)).toHaveValue('encyclopedia');
    await setAdvanced(page, true);
    await expect(field(page, CLI).locator('textarea')).toHaveValue('-fdr 0.01 -clip_n_m');
    await expectSettings(page, /cli_options = '-fdr 0\.01 -clip_n_m'/, 'cli_options without -fixMod 0 in the preview');
    await clickIssueReaches(page, 'Choose the fixed modification', FIXED);
    await shot(page, 'q5e-question');
    const text = await startEdit(page);
    must(!/fixMod/.test(settingsOf(text)), 'a setting line of the editor text has -fixMod');
    await applyEdit(page);
    await expectQuestionOpen(page, 'after Edit and Apply');
    const after = await question(page).locator('p').innerText();
    must(after === asked, `the question changed over Edit and Apply: ${after}`);
    await question(page).getByRole('button', { name: 'No fixed modification', exact: true }).click();
    await expect(question(page)).toHaveCount(0);
    await expectSettings(page, /fixed = \[\]/, 'fixed = [] after the answer');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return `${notes.length} notes; question: "${asked.slice(0, 120)}…"`;
  });
  await closePage(page);

  // (d) The wizard.
  for (const [id, answer, expected, ticked] of [
    ['Q5d-1', 'Carbamidomethylated cysteine', /modifications\.fixed = \['Carbamidomethyl@C'\]/, true],
    ['Q5d-2', 'No fixed modification', /modifications\.fixed = \[\]/, false],
  ]) {
    page = await open();
    await check(id, `(d) while open, the wizard's Modifications screen has the question and its two buttons; "${answer}" answers it there, and the Review screen and the form agree`, async () => {
      await loadAndConfirm(page, noUnimod);
      await expectQuestionOpen(page, 'in the form');
      await page.getByRole('button', { name: 'Start wizard…' }).click();
      await walkWizard(page, 'Modifications');
      await expect(question(page), 'the question on the wizard screen').toBeVisible();
      await expect(question(page).getByRole('button')).toHaveCount(2);
      await expect(field(page, FIXED).getByRole('checkbox'), 'no fixed checkbox while the question is open').toHaveCount(0);
      if (id === 'Q5d-1') await shot(page, 'q5d-wizard-question', { fullPage: true });
      await question(page).getByRole('button', { name: answer, exact: true }).click();
      await expect(question(page)).toHaveCount(0);
      const fixedBox = box(page, FIXED, 'Carbamidomethyl@C');
      await expect(fixedBox).toBeVisible();
      must((await fixedBox.isChecked()) === ticked, `the fixed checkbox is ${ticked ? 'not ' : ''}ticked after "${answer}"`);
      await walkWizard(page, 'Review your config');
      await expectSettings(page, expected, 'the fixed line on the Review screen');
      const review = await page.locator('main div.sticky.top-0 ul li button').allInnerTexts();
      must(!review.some((t) => /Choose the fixed modification/.test(t)), 'the Review screen still asks for the fixed modification');
      await page.getByRole('button', { name: /^Finish/ }).click();
      await expect(section(page)).toBeVisible();
      await expect(question(page)).toHaveCount(0);
      await expectSettings(page, expected, 'the fixed line in the form');
      return `answered on the wizard screen; ${review.length} issue(s) on Review`;
    });
    await closePage(page);
  }

  page = await open();
  await check('Q5d-3', '(d) the question left open in the wizard: the Review screen shows the error and Download is disabled there; a click on the error is harmless; back in the form the question is still open', async () => {
    await loadAndConfirm(page, noUnimod);
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walkWizard(page, 'Review your config');
    const review = page.locator('main div.sticky.top-0 ul li button');
    await expect(review.filter({ hasText: 'Choose the fixed modification' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeDisabled();
    await shot(page, 'q5d-review-open', { fullPage: true });
    await review.filter({ hasText: 'Choose the fixed modification' }).click();
    await page.waitForTimeout(400);
    const title = await page.locator('main h2').first().innerText();
    info('Q5d-3', `a click on the error on the Review screen leaves the wizard on "${title}" (nothing happens: the Review screen has no form behind it)`);
    await page.getByRole('button', { name: /^Finish/ }).click();
    await expectQuestionOpen(page, 'back in the form');
    return `on Review: error shown, Download disabled; after the click the screen is "${title}"`;
  });
  await closePage(page);

  // Extras.
  page = await open();
  await check('Q5x1', 'EXTRA: the question survives a switch to PDC mode and back, a change of engine, and Carafe on and off', async () => {
    await loadAndConfirm(page, noUnimod);
    await expectQuestionOpen(page, 'after the load');
    await setMode(page, 'pdc');
    await expect(question(page), 'the question in PDC mode').toBeVisible();
    await setMode(page, 'general');
    await expect(question(page), 'the question back in General mode').toBeVisible();
    await engineSelect(page).selectOption('encyclopedia');
    await expect(question(page), 'the question with EncyclopeDIA').toBeVisible();
    await engineSelect(page).selectOption('diann');
    await setCarafe(page, true);
    await setCarafe(page, false);
    await expect(question(page), 'the question after Carafe on and off').toBeVisible();
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(1);
    return 'still open after each';
  });

  await check('Q5x2', 'EXTRA: with the question open, "msconvert-only mode" on: the question stays and Download stays disabled', async () => {
    await setAdvanced(page, true);
    await setSwitch(page, 'msconvert_only', true);
    // Asked in every mode: while the question is open the fixed modification
    // is not written, and the form says it always is.
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(1);
    await expect(downloadButton(page)).toBeDisabled();
    const stillAsked = (await question(page).count()) === 1;
    const enabled = await downloadButton(page).isEnabled();
    const all = await issueTexts(page);
    const text = await settings(page);
    info('Q5x2', `question open + msconvert-only on: the question is ${stillAsked ? 'still shown' : 'not shown'}, the banner has ${all.length} issue(s), Download is ${enabled ? 'enabled' : 'disabled'}, and the preview has ${/modifications\.fixed|fixed = /.test(text) ? 'a' : 'no'} modifications.fixed line`);
    await setSwitch(page, 'msconvert_only', false);
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(1);
    return 'the question stays open under msconvert-only, and Download stays disabled';
  });

  await check('Q5x3', 'EXTRA: an answer cannot be taken back by accident: after "Carbamidomethylated cysteine", unticking and ticking the box, a reload, and Edit and Apply do not ask again', async () => {
    await question(page).getByRole('button', { name: 'Carbamidomethylated cysteine', exact: true }).click();
    await expect(question(page)).toHaveCount(0);
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await tick(page, FIXED, 'Carbamidomethyl@C');
    await expect(question(page)).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await ready(page);
    await expect(question(page)).toHaveCount(0);
    await startEdit(page);
    await applyEdit(page);
    await expect(question(page)).toHaveCount(0);
    await expectSettings(page, /modifications\.fixed = \['Carbamidomethyl@C'\]/, 'the fixed line');
    await expect(issueWith(page, 'Choose the fixed modification')).toHaveCount(0);
    // The switch to PDC mode and back (Q5x1) cleared the spectra folder.
    await typeInto(page, 'quant_spectra_dir', '/data/wide');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return 'not asked again';
  });
  await closePage(page);

  page = await open();
  await check('Q5x4', 'EXTRA: Edit, "modifications.fixed = null" typed, Apply: the line is reported as discarded, null is never written, and the form asks which was meant', async () => {
    await makeValid(page);
    const text = await startEdit(page);
    await editor(page).fill(text.replace("modifications.fixed = ['Carbamidomethyl@C']", 'modifications.fixed = null'));
    await preview(page).getByRole('button', { name: 'Apply', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const discarded = await group(dialog, 'discarded').locator('ul li').allInnerTexts();
    must(discarded.some((d) => /modifications\.fixed/.test(d)), `the dialog's discarded lines: ${discarded.join(' | ') || 'none'}`);
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(editor(page)).toHaveCount(0);
    must(!/null/.test((await settings(page)).split('\n').filter((l) => /modifications|fixed = /.test(l)).join('\n')), 'a modifications line holds null');
    // The text no longer states the fixed modification, and the digest string
    // (always written for DIA-NN) has no --unimod4: the builder reads that as
    // an old configuration and asks.
    const asked = (await question(page).count()) === 1;
    if (asked) {
      await expectQuestionOpen(page, 'after the null was applied');
      info('Q5x4', 'a text without a modifications.fixed line (deleted, or = null) applied in the editor opens the question "diann.fasta_digest_params has no --unimod4": the builder cannot tell its own file without that line from an old one');
      await question(page).getByRole('button', { name: 'Carbamidomethylated cysteine', exact: true }).click();
    }
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    await expectSettings(page, /modifications\.fixed = \['Carbamidomethyl@C'\]/, 'the fixed line');
    return `${discarded.find((d) => /modifications\.fixed/.test(d)).replace(/\s+/g, ' ').slice(0, 160)}\n        then: ${asked ? 'the question is asked' : 'the default stays, ticked'}`;
  });
  await closePage(page);
}

// Clicks Next from wherever the wizard is until `until` is the screen's
// title, filling in what a screen needs to let go.
async function walkWizard(page, until, { onScreen = {} } = {}) {
  const titles = [];
  const title = () => page.locator('main h2').first().innerText();
  for (let i = 0; i < 25; i++) {
    const t = await title();
    titles.push(t);
    if (onScreen[t]) await onScreen[t]();
    if (t === until) return titles;
    const next = page.getByRole('button', { name: 'Next', exact: true });
    if (!(await next.isEnabled())) {
      if (t === 'Input data') await page.locator('main input[type="text"]').first().fill('/data/wide.mzML');
      if (t === 'Spectra file format') await page.getByRole('radio', { name: /^mzML/ }).click();
      if (t === 'Background FASTA') await page.locator('main input[type="text"]').first().fill('/db/human.fasta');
      if (t === 'Carafe input') {
        await field(page, 'carafe.source').locator('select').selectOption('file');
        await field(page, 'carafe.spectra_file').locator('input[type="text"]').fill('/train/dda.mzML');
      }
    }
    await expect(next, `Next on the screen "${t}"`).toBeEnabled();
    await next.click();
    await expect.poll(title, { message: `leaving the screen "${t}"` }).not.toBe(t);
  }
  throw new Error(`"${until}" was not reached; screens: ${titles.join(' > ')}`);
}

// ---------------------------------------------------------------------------
// D. Saved drafts
// ---------------------------------------------------------------------------

// A draft as an older version stored it: the seeds of that version (no
// diann.site_scoring), `values` on top, `touched` as given or all of them.
function oldDraft(version, values, touched = null) {
  return {
    version,
    state: {
      mode: 'general',
      values: { ...SEEDED, ...values },
      touched: touched ?? Object.fromEntries(Object.keys(values).map((k) => [k, true])),
      showAdvanced: false,
      activeSection: null,
      storeVersion: version,
    },
  };
}

async function storedDraft(page) {
  return await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), STORAGE_KEY);
}

async function groupD() {
  let page = await open({
    seed: oldDraft(11, { use_carafe: false, fasta: '/kept.fasta', quant_spectra_dir: { kind: 'single', path: '/data/kept' } }),
  });
  await check('D6a', 'a version-11 draft with nothing old in it: no notice, its values kept, the site scoring switch shown on, nothing about it written', async () => {
    await expect(migrationNotice(page)).toHaveCount(0);
    await expect(field(page, 'fasta').locator('input[type="text"]')).toHaveValue('/kept.fasta');
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(question(page)).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    await expectIssueCount(page, 0);
    const text = await settings(page);
    must(!/site_scoring/.test(text), 'the preview has a site_scoring line');
    must(/modifications\.fixed = \['Carbamidomethyl@C'\]/.test(text), 'the preview has no default fixed line');
    // One click turns it off (it is not merely drawn on).
    await siteSwitch(page).click();
    await expectSettings(page, /^\s*diann\.site_scoring = false$/m, 'site_scoring = false after one click');
    const stored = await storedDraft(page);
    must(stored.version === 13, `the stored draft has version ${stored.version}`);
    return `no notice; switch on; stored version ${stored.version}`;
  });
  await closePage(page);

  page = await open({
    seed: oldDraft(11, { use_carafe: false, fasta: '/kept.fasta', quant_spectra_dir: { kind: 'single', path: '/data/kept' }, 'diann.site_scoring': false }),
  });
  await check('D6b', 'a version-11 draft in which diann.site_scoring = false was touched keeps it off, and the preview writes it', async () => {
    await expect(migrationNotice(page)).toHaveCount(0);
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expectSettings(page, /^\s*diann\.site_scoring = false$/m, 'diann.site_scoring = false in the preview');
    await page.reload({ waitUntil: 'networkidle' });
    await ready(page);
    await expect(siteSwitch(page), 'after a reload').toHaveAttribute('aria-checked', 'false');
    return 'switch off, diann.site_scoring = false written, also after a reload';
  });
  await closePage(page);

  for (const [id, what, values] of [
    ['D6c-1', 'Carafe turned off', {
      use_carafe: false,
      fasta: '/kept.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/kept' },
      'carafe.include_phosphorylation': true,
      'carafe.include_oxidized_methionine': true,
      'carafe.max_mod_option': '-maxVar 3',
    }],
    ['D6c-2', 'Carafe on and no Carafe input chosen', {
      fasta: '/kept.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/kept' },
      'carafe.include_phosphorylation': true,
      'carafe.max_mod_option': '-maxVar 2',
    }],
  ]) {
    page = await open({ seed: oldDraft(11, values) });
    await check(id, `a version-11 draft with the old Carafe parameters and ${what}: the notice says "Not carried over", nothing is ticked, no old setting is written`, async () => {
      await expect(migrationNotice(page)).toBeVisible();
      const lines = await migrationNotice(page).locator('ul li').allInnerTexts();
      must(lines.length === 1, `${lines.length} lines: ${JSON.stringify(lines)}`);
      must(/were removed: the workflow no longer has these parameters and stops on them\. Not carried over: the configuration sets no Carafe input, so Carafe did not run and the setting had no effect\. Choose variable modifications in the Modifications section if you want them\.$/.test(lines[0]), `the line: ${lines[0]}`);
      must((await tickedEntries(page)).length === 0, `ticked: ${(await tickedEntries(page)).join(', ')}`);
      await expect(maxInput(page)).toHaveValue('');
      const text = await settings(page);
      const old = /include_phosphorylation|include_oxidized_methionine|max_mod_option|variable|max_variable/.exec(text);
      must(old === null, `a setting line has ${old?.[0]}`);
      if (id === 'D6c-1') {
        await expectIssueCount(page, 0);
        await shot(page, 'd6c-not-carried-over');
      }
      const stored = await storedDraft(page);
      const left = Object.keys(stored.state.values).filter((k) => /include_|max_mod_option/.test(k));
      must(left.length === 0, `the stored draft still has ${left.join(', ')}`);
      return lines[0];
    });
    await closePage(page);
  }

  page = await open({
    seed: oldDraft(10, {
      fasta: '/kept.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/kept' },
      'skyline.document_name': null,
      'carafe.source': 'file',
      'carafe.spectra_file': '/train/a.mzML',
      'carafe.include_oxidized_methionine': true,
      'carafe.cli_options': '-fdr 0.05 --fixMod=1 -clip_n_m',
      'diann.fasta_digest_params': '--il-eq --unimod4',
    }),
  });
  await check('D6d', 'a version-10 draft (old Carafe parameters, a touched null, --fixMod=1, --unimod4): kept and migrated in both steps, Oxidation M ticked, no error, Download enabled', async () => {
    await expect(migrationNotice(page)).toBeVisible();
    const lines = await migrationNotice(page).locator('ul li').allInnerTexts();
    must(lines.length === 3, `${lines.length} lines: ${JSON.stringify(lines)}`);
    must(/Written instead: modifications\.variable = \['Oxidation@M'\]\./.test(lines[0]), `first line: ${lines[0]}`);
    must(lines.some((l) => /^-fixMod 1 was removed from carafe\.cli_options/.test(l)), `no line for --fixMod=1: ${lines.join(' | ')}`);
    await expect(field(page, 'fasta').locator('input[type="text"]')).toHaveValue('/kept.fasta');
    must(JSON.stringify(await tickedEntries(page)) === JSON.stringify(['Oxidation@M']), `ticked: ${(await tickedEntries(page)).join(', ')}`);
    await expect(question(page)).toHaveCount(0);
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    const text = await settings(page);
    must(/cli_options = '-fdr 0\.05 -clip_n_m'/.test(text), `cli_options: ${text.split('\n').find((l) => /cli_options/.test(l))}`);
    must(/fasta_digest_params = '--il-eq'/.test(text), `digest: ${text.split('\n').find((l) => /fasta_digest/.test(l))}`);
    must(!/document_name/.test(text), 'the touched null of skyline.document_name is written');
    return lines.map((l) => l.slice(0, 80)).join(' | ');
  });
  await closePage(page);

  page = await open({ seed: oldDraft(9, { fasta: '/old.fasta', 'carafe.include_phosphorylation': true, 'diann.fasta_digest_params': '--unimod4' }) });
  await check('D6e', 'a version-9 draft is reset without a crash: defaults, no notice, no value of the draft', async () => {
    await expect(migrationNotice(page)).toHaveCount(0);
    await expect(field(page, 'fasta').locator('input[type="text"]')).toHaveValue('');
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'true');
    must((await tickedEntries(page)).length === 0, 'a variable modification is ticked');
    await expectNoSettings(page, /unimod4|include_phosphorylation/, 'nothing of the old draft in the preview');
    return 'defaults';
  });
  await closePage(page);

  // What localStorage may hold that the application did not write.
  const corrupt = [
    ['not JSON', '{not json'],
    ['the text null', 'null'],
    ['a number', '42'],
    ['version 12 without a state', '{"version":12}'],
    ['version 12, state null', '{"version":12,"state":null}'],
    ['version 12, empty state', '{"version":12,"state":{}}'],
    ['version 12, values null', '{"version":12,"state":{"mode":"general","values":null,"touched":null}}'],
    ['version 11 without values', '{"version":11,"state":{"mode":"general"}}'],
    ['version 11, values a text', '{"version":11,"state":{"mode":"general","values":"x","touched":"y"}}'],
    ['a later version (13)', JSON.stringify(envelope({ version: 13, values: { fasta: '/future.fasta' } }))],
    ['version 12, the modification values of the wrong type', JSON.stringify(envelope({
      values: { use_carafe: false, 'modifications.fixed': 'Carbamidomethyl@C', 'modifications.variable': 'Oxidation@M', 'modifications.max_variable': 'two', 'diann.site_scoring': 'yes' },
    }))],
    ['version 12, lists that hold other things than text', JSON.stringify(envelope({
      values: { use_carafe: false, 'modifications.fixed': [null, 4], 'modifications.variable': [{ name: 'Oxidation' }, ['Phospho@S'], 7, null] },
    }))],
    ['version 12, the question key a number', JSON.stringify(envelope({ values: { use_carafe: false }, extra: {} })).replace('"use_carafe":false', '"use_carafe":false,"modifications.fixed_question":5')],
    ['version 12, migrationNotes a text', JSON.stringify(envelope({ values: { use_carafe: false }, extra: { migrationNotes: 'one note' } }))],
  ];
  let n = 0;
  for (const [what, raw] of corrupt) {
    n++;
    const id = `D6f-${n}`;
    currentCheck = id;
    tolerateErrors = true;
    const before = toleratedErrors.length;
    const p = await openPage({ rawSeed: raw });
    let rendered = true;
    try {
      await ready(p);
      await section(p).waitFor({ timeout: 4000 });
    } catch {
      rendered = false;
    }
    const errors = toleratedErrors.slice(before);
    if (!rendered) await p.screenshot({ path: join(SHOTS, `${id.toLowerCase()}-broken.png`) });
    const usable = rendered ? await p.evaluate(() => document.querySelectorAll('main section').length) : 0;
    tolerateErrors = false;
    await check(id, `corrupt localStorage (${what}): the page still comes up with its form`, async () => {
      must(rendered, `the form did not come up. In the console: ${errors.slice(0, 3).map((e) => e.slice(0, 260)).join(' || ') || 'nothing'}`);
      const real = errors.filter((e) => /pageerror/.test(e));
      must(real.length === 0, `the form came up, with an uncaught exception: ${real[0]?.slice(0, 300)}`);
      return `${usable} sections on the page${errors.length > 0 ? `; console: ${errors[0].slice(0, 160)}` : ''}`;
    });
    await closePage(p);
  }
}

// ---------------------------------------------------------------------------
// T. State handling
// ---------------------------------------------------------------------------

// The rows a list in the preview asks for, as picker entries.
function expandEntries(listText) {
  const out = [];
  for (const m of listText.matchAll(/'([^'@]+)@([^']+)'/g)) {
    const name = m[1] === 'GlyGly' ? 'GG' : m[1];
    if (/^[A-Z]+$/.test(m[2])) for (const letter of m[2]) out.push(`${name}@${letter}`);
    else out.push(`${name}@${m[2]}`);
  }
  return out;
}

async function previewVariable(page) {
  const list = listOf(await previewText(page), 'variable');
  return list === null ? null : expandEntries(list.map((e) => `'${e}'`).join(', '));
}

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function groupT(tmp) {
  let page = await open({ clipboard: true });
  await makeValid(page);
  let before = '';
  await check('T7a', 'every Modifications value survives a reload: fixed unticked, five variable rows, maximum 3, site scoring off; the preview is the same text', async () => {
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await tick(page, VARIABLE, 'Carbamidomethyl@C', 'Phospho@T', 'Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q', 'Dimethyl@R');
    await maxInput(page).fill('3');
    await siteSwitch(page).click();
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expectIssueCount(page, 0);
    before = withoutTimestamp(await previewText(page));
    must(
      /fixed = \[\]/.test(before) &&
        sameList(listOf(before, 'variable'), ['Carbamidomethyl@C', 'Phospho@T', 'Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q', 'Dimethyl@R']) &&
        /max_variable = 3/.test(before) &&
        /diann\.site_scoring = false/.test(before),
      `the preview does not hold the four settings before the reload: ${settingsOf(before).split('\n').filter((l) => /fixed|variable|site_scoring|@/.test(l)).join(' / ')}`,
    );
    await page.reload({ waitUntil: 'networkidle' });
    await ready(page);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).not.toBeChecked();
    must(sameSet(await tickedEntries(page), ['Carbamidomethyl@C', 'Phospho@T', 'Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q', 'Dimethyl@R']), `ticked after the reload: ${(await tickedEntries(page)).join(', ')}`);
    await expect(maxInput(page)).toHaveValue('3');
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    const after = withoutTimestamp(await previewText(page));
    must(after === before, 'the preview after the reload is not the text from before');
    return (/modifications \{[^}]*\}/.exec(settingsOf(after))?.[0] ?? '').replace(/\s*\n\s*/g, ' ');
  });

  await check('T7g', 'the Copy button copies the text that Download writes', async () => {
    await expect(copyButton(page)).toBeEnabled();
    await copyButton(page).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const saved = await download(page);
    must(copied.length > 500, `the clipboard holds ${copied.length} characters`);
    const same = withoutTimestamp(copied).trimEnd() === withoutTimestamp(saved).trimEnd();
    must(same, 'the copied text is not the downloaded text (the time line apart)');
    return `${copied.split('\n').length} lines copied, ${saved.split('\n').length} downloaded, the same but for the time line${copied === saved ? ' (and that one too)' : ''}`;
  });

  await check('T7b', 'Reset returns the section to its defaults: fixed ticked, nothing variable, maximum empty, site scoring on; and they stay after a reload', async () => {
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    for (let round = 0; round < 2; round++) {
      await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
      await expect(field(page, FIXED).getByRole('checkbox')).toHaveCount(1);
      must((await tickedEntries(page)).length === 0, `ticked after Reset: ${(await tickedEntries(page)).join(', ')}`);
      await expect(maxInput(page)).toHaveValue('');
      await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'true');
      const text = await settings(page);
      must(/modifications\.fixed = \['Carbamidomethyl@C'\]/.test(text), 'no default fixed line');
      must(!/variable|site_scoring/.test(text), 'a variable, max_variable or site_scoring line after Reset');
      if (round === 0) {
        await page.reload({ waitUntil: 'networkidle' });
        await ready(page);
      }
    }
    return 'defaults, also after a reload';
  });
  await closePage(page);

  page = await open();
  await check('T7c', 'switching to PDC mode and back keeps the modifications: the four values are the same in each mode and in the preview', async () => {
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await tick(page, VARIABLE, 'Oxidation@M', 'Phospho@S', 'GG@K');
    await maxInput(page).fill('2');
    await siteSwitch(page).click();
    const look = async (where) => {
      await expect(box(page, FIXED, 'Carbamidomethyl@C'), `fixed ${where}`).not.toBeChecked();
      must(sameSet(await tickedEntries(page), ['Oxidation@M', 'Phospho@S', 'GG@K']), `ticked ${where}: ${(await tickedEntries(page)).join(', ')}`);
      await expect(maxInput(page), `maximum ${where}`).toHaveValue('2');
      await expect(siteSwitch(page), `site scoring ${where}`).toHaveAttribute('aria-checked', 'false');
      const text = await settings(page);
      must(/fixed = \[\]/.test(text) && /variable = \['Oxidation@M', 'Phospho@S', 'GG@K'\]/.test(text) && /max_variable = 2/.test(text) && /diann\.site_scoring = false/.test(text), `the preview ${where} lacks one of the four settings`);
    };
    await look('before the switch');
    await setMode(page, 'pdc');
    await look('in PDC mode');
    await setMode(page, 'general');
    await look('back in General mode');
    await setMode(page, 'pdc');
    await setMode(page, 'general');
    await look('after a second round trip');
    return 'the same four values in General, PDC, General, and after a second round trip';
  });

  await check('T7c2', 'EXTRA: EncyclopeDIA chosen in General mode, then PDC mode: the picker follows the engine the form shows', async () => {
    await engineSelect(page).selectOption('encyclopedia');
    await setMode(page, 'pdc');
    const engine = await engineSelect(page).inputValue();
    const noteText = await note(page).innerText();
    const all = await issueTexts(page);
    info('T7c2', `General with EncyclopeDIA, then PDC mode: the engine select shows "${engine}", the note says "${noteText.slice(0, 70)}…", the banner: ${all.map((t) => t.slice(0, 70)).join(' | ')}`);
    const written = /search_engine = '([a-z]+)'/.exec(await settings(page))?.[1];
    must(written === engine, `the preview has search_engine = '${written}' while the select shows "${engine}"`);
    await setMode(page, 'general');
    await engineSelect(page).selectOption('diann');
    return `engine in PDC mode: ${engine}`;
  });
  await closePage(page);

  page = await open();
  await check('T7d', 'turning Carafe on and off changes the note and the greying each time (three rounds)', async () => {
    await typeInto(page, 'fasta', '/db/human.fasta');
    const seen = [];
    for (let round = 0; round < 3; round++) {
      await setCarafe(page, true);
      await expect(note(page)).toContainText('made by Carafe.');
      const on = await greyEntries(page);
      must(sameSet(on, ALL_ENTRIES.filter((e) => !CARAFE_FOR_DIANN.includes(e))), `round ${round + 1}, Carafe on: greyed ${on.join(', ')}`);
      await setCarafe(page, false);
      await expect(note(page)).toContainText("made by DIA-NN's library predictor.");
      const off = await greyEntries(page);
      must(sameSet(off, ALL_ENTRIES.filter((e) => !DIANN_PREDICTS.includes(e))), `round ${round + 1}, Carafe off: greyed ${off.join(', ')}`);
      seen.push(`${on.length}/${off.length}`);
    }
    return `greyed rows with Carafe on/off: ${seen.join(', ')}`;
  });

  await check('T7e', 'changing the search engine back and forth changes the note, the greying and the site scoring field each time; a site scoring turned off is still off on return', async () => {
    await setCarafe(page, false);
    await siteSwitch(page).click();
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    const expectations = {
      diann: ["made by DIA-NN's library predictor.", ALL_ENTRIES.filter((e) => !DIANN_PREDICTS.includes(e)), 1],
      encyclopedia: ['a spectral library of your own', [], 0],
      cascadia: ["made by Cascadia's model.", ALL_ENTRIES.filter((e) => !CASCADIA.includes(e)), 0],
    };
    const written = {};
    for (const engine of ['encyclopedia', 'diann', 'cascadia', 'encyclopedia', 'cascadia', 'diann']) {
      await engineSelect(page).selectOption(engine);
      const [noteText, grey, siteFields] = expectations[engine];
      await expect(note(page), `the note for ${engine}`).toContainText(noteText);
      const got = await greyEntries(page);
      must(sameSet(got, grey), `${engine}: greyed ${got.join(', ') || 'none'}`);
      await expect(field(page, SITE), `the site scoring field for ${engine}`).toHaveCount(siteFields);
      written[engine] = /site_scoring = false/.test(await settings(page));
    }
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    info('T7e', `diann.site_scoring = false, set under DIA-NN, is ${written.encyclopedia ? 'still written' : 'not written'} to the file with EncyclopeDIA and ${written.cascadia ? 'still written' : 'not written'} with Cascadia (its field is hidden then)`);
    return 'note, greying and field followed the engine six times; the switch is still off';
  });
  await closePage(page);

  page = await open();
  await check('T7f', 'rapid ticking: after 30 random toggles the ticked boxes are what was toggled, and the list in the preview is the ticked boxes (five rounds of clicks without a pause, five of 30 clicks in one task)', async () => {
    await makeValid(page);
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    const random = mulberry32(20261224);
    const model = new Set();
    const seen = [];
    for (let round = 0; round < 10; round++) {
      const picks = Array.from({ length: 30 }, () => ALL_ENTRIES[Math.floor(random() * ALL_ENTRIES.length)]);
      if (round < 5) {
        for (const entry of picks) await box(page, VARIABLE, entry).click({ noWaitAfter: true });
      } else {
        await field(page, VARIABLE).evaluate((el, entries) => {
          for (const entry of entries) el.querySelector(`input[aria-label="${entry}"]`).click();
        }, picks);
      }
      for (const entry of picks) {
        if (model.has(entry)) model.delete(entry);
        else model.add(entry);
      }
      await page.waitForTimeout(100);
      const ticked = await tickedEntries(page);
      must(sameSet(ticked, model), `round ${round + 1}: ticked ${ticked.join(', ')}\n        toggled to ${[...model].join(', ')}`);
      const written = await previewVariable(page);
      must(sameSet(written ?? [], model), `round ${round + 1}: the preview has ${written === null ? 'no variable line' : written.join(', ')}\n        ticked: ${ticked.join(', ')}`);
      // In the order of the table.
      const order = (written ?? []).map((e) => ALL_ENTRIES.indexOf(e));
      must(order.every((v, i) => i === 0 || v > order[i - 1]), `round ${round + 1}: the preview's list is not in the order of the table: ${written.join(', ')}`);
      seen.push(model.size);
    }
    return `ticked after each round: ${seen.join(', ')}; the preview agreed every time`;
  });

  await check('T7h', 'EXTRA: the list is written one way whatever the order of the ticks (Phospho@STY, Deamidated@NQ, Methyl@KR, in the order of the table), and the last untick leaves no stale line', async () => {
    for (const entry of await tickedEntries(page)) await box(page, VARIABLE, entry).uncheck();
    const emptied = (await settings(page)).split('\n').find((l) => /variable = /.test(l))?.trim() ?? '(no variable line)';
    await tick(page, VARIABLE, 'Methyl@R', 'Phospho@Y', 'Deamidated@Q', 'Phospho@T', 'Methyl@K', 'Oxidation@M', 'Deamidated@N', 'Phospho@S');
    await expect
      .poll(async () => (listOf(await previewText(page), 'variable') ?? []).join(' '), { message: 'the canonical list' })
      .toBe('Oxidation@M Phospho@STY Deamidated@NQ Methyl@KR');
    await expectIssueCount(page, 0);
    for (const entry of await tickedEntries(page)) await box(page, VARIABLE, entry).uncheck();
    const end = (await settings(page)).split('\n').find((l) => /variable = /.test(l))?.trim() ?? '(no variable line)';
    must(end === '(no variable line)' || end === 'variable = []' || end === 'modifications.variable = []', `after the last untick the preview has: ${end}`);
    await expectIssueCount(page, 0);
    info('T7h', `with every variable box unticked again the preview has: ${end}`);
    return `canonical list written; emptied: ${emptied}`;
  });

  await check('T7i', 'EXTRA: the maximum field: 1 to 5 are accepted, 0, 6, -1 and 2.5 are refused with Download disabled, and the emptied field writes no line', async () => {
    const seen = [];
    for (const [value, ok] of [['1', true], ['5', true], ['0', false], ['6', false], ['-1', false], ['2.5', false], ['3', true]]) {
      await maxInput(page).fill(value);
      await page.waitForTimeout(60);
      const alert = await field(page, MAX).getByRole('alert').count();
      const enabled = await downloadButton(page).isEnabled();
      must((alert === 0) === ok && enabled === ok, `maximum ${value}: ${alert} error(s) on the field, Download ${enabled ? 'enabled' : 'disabled'}`);
      seen.push(`${value}: ${ok ? 'ok' : 'refused'}`);
    }
    await expectSettings(page, /max_variable = 3/, 'max_variable = 3');
    await maxInput(page).fill('');
    await expectNoSettings(page, /max_variable/, 'no max_variable line once the field is empty');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return seen.join('; ');
  });
  await closePage(page);

  // Entries written another way in a file.
  const other = join(tmp, 'other-spellings.config');
  await writeFile(
    other,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    spectral_library = '/lib/mine.dlib'",
      "    modifications.fixed = ['Carbamidomethyl@C']",
      "    modifications.variable = ['Phospho@Y', 'GlyGly@K', 'Phospho@TS', 'Phospho@SS', 'Oxidation@M', 'Methyl@RK']",
      '    modifications.max_variable = 4',
      '    diann.site_scoring = false',
      '}',
      '',
    ].join('\n'),
  );
  page = await open();
  await check('T7j', "EXTRA: a file with the entries written another way (GlyGly@K, Phospho@TS and Phospho@Y, Phospho@SS, Methyl@RK): the right boxes are ticked, no error, and the preview writes the canonical list", async () => {
    const { notes } = await loadAndConfirm(page, other);
    must(sameSet(await tickedEntries(page), ['Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'GG@K', 'Methyl@K', 'Methyl@R']), `ticked: ${(await tickedEntries(page)).join(', ')}`);
    await expect(field(page, VARIABLE).locator('li.bg-red-50')).toHaveCount(0);
    await expectIssueCount(page, 0);
    await expect(maxInput(page)).toHaveValue('4');
    await expect(siteSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect
      .poll(async () => (listOf(await previewText(page), 'variable') ?? []).join(' '), { message: 'the canonical list in the preview' })
      .toBe('Oxidation@M Phospho@STY GG@K Methyl@KR');
    return `${notes.length} note(s) in the dialog; preview: variable = ['Oxidation@M', 'Phospho@STY', 'GG@K', 'Methyl@KR']`;
  });
  await closePage(page);

  // An entry of which the table has one site and not the other.
  const half = join(tmp, 'half-known.config');
  await writeFile(
    half,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    spectral_library = '/lib/mine.dlib'",
      "    modifications.fixed = ['Carbamidomethyl@C']",
      "    modifications.variable = ['Oxidation@MW', 'acetyl@K', 'Phospho', 'Phospho@S']",
      '}',
      '',
    ].join('\n'),
  );
  page = await open();
  await check('T7k', "EXTRA: a file with 'Oxidation@MW', 'acetyl@K' and 'Phospho' (no site): three red chips, an error that names each, and each chip's remove button works; the Oxidation M box can be unticked while the chip 'Oxidation@MW' is there", async () => {
    await loadAndConfirm(page, half);
    const chips = field(page, VARIABLE).locator('li.bg-red-50');
    await expect(chips).toHaveCount(3);
    const texts = (await chips.allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    await expectIssueCount(page, 1);
    const message = (await issueTexts(page))[0];
    must(/'Oxidation@MW': the workflow's table has no 'Oxidation@W'\. It has Oxidation@M\./.test(message), `no sentence for Oxidation@MW: ${message}`);
    must(/'acetyl@K': no modification named 'acetyl' is in the workflow's table\. Names are written as UniMod writes them: 'Acetyl'\./.test(message), `no sentence for acetyl@K: ${message}`);
    must(/'Phospho' is not written as <name>@<sites>\./.test(message), `no sentence for Phospho: ${message}`);
    await expect(downloadButton(page)).toBeDisabled();
    await navTo(page, 'Modifications').click();
    await page.waitForTimeout(500);
    await shot(page, 't7k-three-chips');
    const ticked = await tickedEntries(page);
    // The row the half-known entry does have is drawn ticked. Untick it.
    let stuck = null;
    if (ticked.includes('Oxidation@M')) {
      await box(page, VARIABLE, 'Oxidation@M').click();
      await page.waitForTimeout(150);
      if (await box(page, VARIABLE, 'Oxidation@M').isChecked()) stuck = 'the Oxidation M box, drawn ticked because of the entry \'Oxidation@MW\', stays ticked when it is clicked: the click does nothing while the chip is there';
    }
    await field(page, VARIABLE).getByRole('button', { name: 'Remove acetyl@K' }).click();
    await expect(chips).toHaveCount(2);
    await field(page, VARIABLE).getByRole('button', { name: 'Remove Phospho', exact: true }).click();
    await expect(chips).toHaveCount(1);
    await field(page, VARIABLE).getByRole('button', { name: 'Remove Oxidation@MW' }).click();
    await expect(chips).toHaveCount(0);
    await expectIssueCount(page, 0);
    const end = (await settings(page)).split('\n').find((l) => /variable = /.test(l))?.trim();
    must(stuck === null, `${stuck}. (Chips: ${texts.join(' | ')}; ticked on load: ${ticked.join(', ')}; after the three removals the preview has: ${end})`);
    return `chips: ${texts.join(' | ')}; ticked on load: ${ticked.join(', ')}; after the removals: ${end}`;
  });
  await closePage(page);

  // Lists written as one text, and old and new settings in one file.
  const scalar = join(tmp, 'scalar-lists.config');
  await writeFile(
    scalar,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    spectral_library = '/lib/mine.dlib'",
      "    modifications.fixed = 'Carbamidomethyl@C'",
      "    modifications.variable = 'Oxidation@M'",
      '}',
      '',
    ].join('\n'),
  );
  page = await open();
  await check('T7l', "EXTRA: a file that writes the two lists as one text each (modifications.variable = 'Oxidation@M', which the workflow stops on): loaded as lists with a note, ticked, and written back as lists", async () => {
    const { notes } = await loadAndConfirm(page, scalar);
    must(notes.filter((n) => /modifications\.(fixed|variable)/.test(n)).length === 2, `the dialog's notes: ${notes.join(' | ') || 'none'}`);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    must(sameSet(await tickedEntries(page), ['Oxidation@M']), `ticked: ${(await tickedEntries(page)).join(', ')}`);
    await expectIssueCount(page, 0);
    const text = await settings(page);
    must(/fixed = \['Carbamidomethyl@C'\]/.test(text) && /variable = \['Oxidation@M'\]/.test(text), 'the preview does not write the two as lists');
    return notes.map((n) => n.replace(/\s+/g, ' ').slice(0, 120)).join(' | ');
  });
  await closePage(page);

  const mixed = join(tmp, 'old-and-new.config');
  await writeFile(
    mixed,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    carafe.spectra_file = '/train/dda.mzML'",
      '    carafe.include_phosphorylation = true',
      "    carafe.max_mod_option = '-maxVar 3'",
      "    modifications.variable = ['Oxidation@M']",
      '}',
      '',
    ].join('\n'),
  );
  page = await open();
  await check('T7n', 'EXTRA: a file with an old Carafe setting (include_phosphorylation = true) and a modifications.variable of its own: the file\'s own list is kept, the note says so, and nothing of the old setting is carried over', async () => {
    const { notes } = await loadAndConfirm(page, mixed);
    must(notes.length === 1 && /The configuration's own modifications\.variable is kept\.$/.test(notes[0].replace(/\s+/g, ' ')), `the dialog's notes: ${notes.join(' | ')}`);
    must(sameSet(await tickedEntries(page), ['Oxidation@M']), `ticked: ${(await tickedEntries(page)).join(', ')}`);
    await expect(maxInput(page)).toHaveValue('');
    await expectIssueCount(page, 0);
    await expectNoSettings(page, /include_phosphorylation|max_mod_option|max_variable/, 'no old setting and no max_variable in the preview');
    return notes[0].replace(/\s+/g, ' ');
  });
  await closePage(page);

  page = await open();
  await check('T7m', 'EXTRA: an entry name with "->" is shown as it is written (Gln->pyro-Glu), in the preview and in a red chip, not as an arrow', async () => {
    await makeValid(page);
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await tick(page, VARIABLE, 'Gln->pyro-Glu@N-term:Q');
    await expectSettings(page, /variable = \['Gln->pyro-Glu@N-term:Q'\]/, 'the entry in the preview');
    const pre = preview(page).locator('pre');
    const font = await pre.evaluate((el) => {
      const s = getComputedStyle(el);
      return { family: s.fontFamily.split(',')[0].replace(/"/g, ''), ligatures: s.fontVariantLigatures, loaded: [...document.fonts].some((f) => f.status === 'loaded' && /JetBrains Mono/.test(f.family)) };
    });
    const at = await pre.evaluateHandle((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) if (n.textContent.includes('pyro-Glu@')) return n.parentElement;
      return null;
    });
    await at.asElement().scrollIntoViewIfNeeded();
    const b = await at.asElement().boundingBox();
    await page.screenshot({ path: join(SHOTS, 't7m-preview-arrow.png'), clip: { x: Math.max(0, b.x - 150), y: b.y - 30, width: 520, height: 70 } });
    // JetBrains Mono draws "->" as one arrow glyph unless ligatures are off.
    const drawnAsArrow = font.loaded && /JetBrains Mono/.test(font.family) && !/none|no-common|no-contextual/.test(font.ligatures);
    must(!drawnAsArrow, `the preview is set in ${font.family} with font-variant-ligatures: ${font.ligatures}, which draws the two characters "->" of 'Gln->pyro-Glu@N-term:Q' as one arrow (see t7m-preview-arrow.png; the chip of an unknown 'Gln->pyro-Glu@N-term:X' is drawn the same way, see l-1280-chip.png). The text itself is "->", and a copy or a download has it right`);
    return `font ${font.family}, ligatures ${font.ligatures}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// W. The wizard's other branches
// ---------------------------------------------------------------------------

const MODIFICATION_ISSUE = /modification|cannot do|cannot be set in|\.blib|at most five|is not in|<name>@<sites>|Cascadia needs/i;

const stripLabels = async (page) =>
  (await page.locator('aside[aria-label="Wizard progress"] li').allInnerTexts()).map((s) => s.replace(/^\d+\s*/, '').trim());
const reviewIssues = (page) => page.locator('main div.sticky.top-0 ul li button');
const wizardTitle = (page) => page.locator('main h2').first().innerText();

async function groupW() {
  let page = await open();
  await check('W8a', 'the wizard, Cascadia: the FASTA, library, Carafe and empirical-library screens are skipped, the Modifications screen is reached, its note names Cascadia\'s model and it has no site scoring field; Oxidation M reaches the Review screen', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const titles = await walkWizard(page, 'Modifications', {
      onScreen: { 'Search engine': async () => page.getByRole('radio', { name: /^Cascadia/ }).click() },
    });
    for (const skipped of ['Background FASTA', 'Spectral library', 'Carafe input', 'Empirical library']) {
      must(!titles.includes(skipped), `the screen "${skipped}" was shown: ${titles.join(' > ')}`);
    }
    const strip = await stripLabels(page);
    for (const gone of ['FASTA', 'Library', 'Carafe input', 'Empirical lib']) must(!strip.includes(gone), `"${gone}" is in the progress strip: ${strip.join(' > ')}`);
    must(titles[titles.length - 2] === 'Peptides and charges' && titles[titles.length - 3] === 'Search engine', `the screen before Modifications was "${titles[titles.length - 2]}"`);
    await expect(note(page)).toContainText("made by Cascadia's model.");
    await expect(field(page, SITE)).toHaveCount(0);
    await expect(page.locator('main [id^="field-"]')).toHaveCount(3);
    must((await greyEntries(page)).length === 14, `${(await greyEntries(page)).length} rows greyed`);
    await tick(page, VARIABLE, 'Oxidation@M');
    await shot(page, 'w8a-wizard-cascadia-modifications', { fullPage: true });
    await walkWizard(page, 'Review your config');
    await expectSettings(page, /variable = \['Oxidation@M'\]/, 'Oxidation@M on the Review screen');
    await expectSettings(page, /search_engine = 'cascadia'/, 'cascadia on the Review screen');
    const found = (await reviewIssues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    const ours = found.filter((t) => MODIFICATION_ISSUE.test(t));
    must(ours.length === 0, `modification issues on Review: ${ours.join(' | ')}`);
    if (found.length > 0) info('W8a', `the Cascadia branch ends on Review with (the same in release v0.1.11, where the wizard leaves the Carafe switch on and shows no screen to turn it off): ${found.join(' | ')}`);
    return `screens: ${titles.join(' > ')}`;
  });
  await closePage(page);

  page = await open();
  await check('W8b', 'the wizard, PDC study with Carafe ("Random PDC sample"): the Modifications screen is reached after the Carafe input, with the four fields and Carafe\'s note; Phospho reaches the Review screen without an error', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const titles = await walkWizard(page, 'Modifications', {
      onScreen: {
        'Where are your spectra?': async () => page.getByRole('radio', { name: /^NCI Proteomic Data Commons/ }).click(),
        'Input data': async () => field(page, 'pdc.study_id').locator('input[type="text"]').fill('PDC000504'),
        'Carafe input': async () => {
          await field(page, 'carafe.source').locator('select').selectOption('pdc-sample');
          await field(page, 'carafe.pdc_n_files').locator('input').fill('2');
        },
      },
    });
    must(titles[titles.length - 2] === 'Peptides and charges' && titles[titles.length - 3] === 'Carafe input', `the screen before Modifications was "${titles[titles.length - 2]}"`);
    must(!titles.includes('Empirical library'), 'the empirical-library screen was shown in PDC mode');
    for (const path of [FIXED, VARIABLE, MAX, SITE]) await expect(field(page, path)).toBeVisible();
    await expect(note(page)).toContainText('made by Carafe.');
    await tick(page, VARIABLE, 'Phospho@S', 'Phospho@T', 'Phospho@Y');
    await walkWizard(page, 'Review your config');
    await expectSettings(page, /variable = \['Phospho@STY'\]/, 'Phospho@STY on the Review screen');
    await expectSettings(page, /pdc_n_files = 2/, 'the Carafe sample on the Review screen');
    // No error. The one warning is the one that goes with a variable
    // modification on the default DIA-NN 1.8.1 image (PDC mode is DIA-NN).
    const found = (await reviewIssues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    const errors = found.filter((t) => !/Warning:/.test(t));
    must(errors.length === 0, `errors on Review: ${errors.join(' | ')}`);
    must(found.length === 1 && /DIA-NN site scoring is on, but it needs a DIA-NN 2 image/.test(found[0]), `expected the site scoring warning alone on Review, got: ${found.join(' | ') || 'nothing'}`);
    await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeEnabled();
    return `screens: ${titles.join(' > ')}`;
  });
  await closePage(page);

  page = await open();
  await check('W8c', 'the wizard, "Just convert to mzML": no Modifications screen, in the progress strip or on the way, and no modification error on Review', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const titles = await walkWizard(page, 'Review your config', {
      onScreen: {
        'Input data': async () => page.locator('main input[type="text"]').first().fill('/data/wide'),
        'What do you want to do?': async () => page.getByRole('radio', { name: /^Just convert to mzML/ }).click(),
        'Spectra file format': async () => page.getByRole('radio', { name: /^Thermo \.raw/ }).click(),
      },
    });
    must(!titles.includes('Modifications'), `the Modifications screen was shown: ${titles.join(' > ')}`);
    const strip = await stripLabels(page);
    must(!strip.includes('Modifications'), `"Modifications" is in the progress strip: ${strip.join(' > ')}`);
    const found = (await reviewIssues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    const ours = found.filter((t) => MODIFICATION_ISSUE.test(t));
    must(ours.length === 0, `modification issues on Review: ${ours.join(' | ')}`);
    if (found.length > 0) info('W8c', `the conversion-only branch ends on Review with (the same in release v0.1.11): ${found.join(' | ')}`);
    await expectSettings(page, /msconvert_only = true/, 'msconvert_only = true on Review');
    const line = (await settings(page)).split('\n').find((l) => /modifications/.test(l))?.trim() ?? '(none)';
    info('W8c', `a conversion-only config still has the line: ${line}`);
    return `screens: ${titles.join(' > ')}`;
  });
  await closePage(page);

  page = await open();
  await check('W8d', 'Back and Next around the Modifications screen keep what was ticked, the maximum and the site scoring', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walkWizard(page, 'Modifications');
    await untick(page, FIXED, 'Carbamidomethyl@C');
    await tick(page, VARIABLE, 'Carbamidomethyl@C', 'Oxidation@M', 'Phospho@Y');
    await maxInput(page).fill('3');
    await siteSwitch(page).click();
    const look = async (where) => {
      await expect(box(page, FIXED, 'Carbamidomethyl@C'), `fixed ${where}`).not.toBeChecked();
      must(sameSet(await tickedEntries(page), ['Carbamidomethyl@C', 'Oxidation@M', 'Phospho@Y']), `ticked ${where}: ${(await tickedEntries(page)).join(', ')}`);
      await expect(maxInput(page), `maximum ${where}`).toHaveValue('3');
      await expect(siteSwitch(page), `site scoring ${where}`).toHaveAttribute('aria-checked', 'false');
    };
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect.poll(() => wizardTitle(page)).toBe('Skyline document');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect.poll(() => wizardTitle(page)).toBe('Modifications');
    await look('after Next and Back');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect.poll(() => wizardTitle(page)).not.toBe('Modifications');
    const previous = await wizardTitle(page);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect.poll(() => wizardTitle(page)).toBe('Modifications');
    await look('after Back and Next');
    // By the progress strip too.
    await page.locator('aside[aria-label="Wizard progress"] button', { hasText: 'Engine' }).click();
    await expect.poll(() => wizardTitle(page)).toBe('Search engine');
    // The strip leads back only; forward is Next.
    await walkWizard(page, 'Modifications');
    await look('after a jump back by the progress strip and Next');
    return `kept over Next/Back, Back ("${previous}")/Next, and a jump by the progress strip`;
  });

  await check('W8e', 'an error caused on the Modifications screen (Methyl K with Carafe) shows on Review with Download disabled; a click on it is harmless; back on the screen the untick clears it', async () => {
    await tick(page, VARIABLE, 'Methyl@K');
    const onScreen = (await page.locator('main [role="alert"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    const nextEnabled = await page.getByRole('button', { name: 'Next', exact: true }).isEnabled();
    await shot(page, 'w8e-wizard-error-on-screen', { fullPage: true });
    await walkWizard(page, 'Review your config');
    await expect(reviewIssues(page).filter({ hasText: 'Carafe cannot do Methyl@K' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeDisabled();
    await shot(page, 'w8e-wizard-review-error', { fullPage: true });
    await reviewIssues(page).filter({ hasText: 'Carafe cannot do Methyl@K' }).click();
    await page.waitForTimeout(500);
    const after = await wizardTitle(page);
    info('W8e', `the error caused on the Modifications screen: on that screen itself ${onScreen.length === 0 ? 'nothing says so (the row is greyed; Next is ' + (nextEnabled ? 'enabled' : 'disabled') + ')' : 'an alert says: ' + onScreen.join(' | ')}; on Review a click on the error leaves the wizard on "${after}"`);
    must(after === 'Review your config' || after === 'Modifications', `after the click the wizard shows "${after}"`);
    if (after !== 'Modifications') {
      await page.locator('aside[aria-label="Wizard progress"] button', { hasText: 'Modifications' }).click();
      await expect.poll(() => wizardTitle(page), { message: 'the progress strip leads back to Modifications' }).toBe('Modifications');
    }
    await untick(page, VARIABLE, 'Methyl@K');
    await walkWizard(page, 'Review your config');
    await expect(reviewIssues(page).filter({ hasText: 'cannot do' })).toHaveCount(0);
    return `on Review: the error, Download disabled; the click left the wizard on "${after}"; unticked, the error is gone`;
  });
  await closePage(page);

  page = await open();
  await check('W8f', 'EXTRA: in the wizard the note on the Modifications screen follows the library choice: "Predict from FASTA" names DIA-NN\'s predictor, "Upload my own library" a library of your own, "Generate with Carafe" Carafe', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const seen = [];
    await walkWizard(page, 'Modifications', {
      onScreen: { 'Spectral library': async () => page.getByRole('radio', { name: /^Predict from FASTA/ }).click() },
    });
    await expect(note(page)).toContainText("made by DIA-NN's library predictor.");
    seen.push('predict: DIA-NN');
    const strip = page.locator('aside[aria-label="Wizard progress"] button', { hasText: 'Library' });
    await strip.click();
    await page.getByRole('radio', { name: /^Upload my own library/ }).click();
    await page.locator('main input[type="text"]').first().fill('/lib/mine.blib');
    await walkWizard(page, 'Modifications');
    await expect(note(page)).toContainText('a spectral library of your own');
    // The path is a .blib: the three rows it cannot be searched with are greyed, and the note says so.
    const greyWithBlib = (await greyEntries(page)).sort().join(' ');
    must(greyWithBlib === 'Glu->pyro-Glu@N-term:E Trimethyl@K Trimethyl@R', `greyed with a .blib library of the user's: ${greyWithBlib || 'none'}`);
    await expect(note(page)).toContainText('cannot be searched with a .blib library');
    seen.push('upload: your own');
    await strip.click();
    await page.getByRole('radio', { name: /^Generate with Carafe/ }).click();
    await walkWizard(page, 'Modifications');
    await expect(note(page)).toContainText('made by Carafe.');
    seen.push('Carafe: Carafe');
    return seen.join('; ');
  });
  await closePage(page);

  // The wizard keeps the answer of its "Spectra file format" screen in the
  // form's state under `quant_input_format`. The workflow has no such
  // parameter and warns about one it does not know.
  page = await open();
  await check('W8g', 'the wizard, General mode with DIA-NN and Thermo .raw, to Review and Finish: the config has no quant_input_format line and no "Preserved from uploaded config" banner, on Review, in the form and in the downloaded file; Back on the "Spectra file format" screen the format is still selected; the "Workflow graph" tab draws', async () => {
    const NOTE = /quant_input_format/;
    const BANNER = /Preserved from uploaded config/;
    const lookAt = (text, where) => {
      must(!NOTE.test(text), `${where}: ${(text.split('\n').find((l) => NOTE.test(l)) ?? '').trim()}`);
      must(!BANNER.test(text), `${where}: the banner "Preserved from uploaded config" although nothing was uploaded`);
    };
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const titles = await walkWizard(page, 'Review your config', {
      onScreen: {
        'Input data': async () => page.locator('main input[type="text"]').first().fill('/data/wide'),
        'Spectra file format': async () => page.getByRole('radio', { name: /^Thermo \.raw/ }).click(),
        'Search engine': async () => page.getByRole('radio', { name: /^DIA-NN/ }).click(),
        'Spectral library': async () => page.getByRole('radio', { name: /^Predict from FASTA/ }).click(),
      },
    });
    // The wizard goes by the format: this screen is shown for Thermo .raw only.
    must(titles.includes('Vendor RAW handling'), `no "Vendor RAW handling" screen after Thermo .raw: ${titles.join(' > ')}`);
    await expectSettings(page, /search_engine = 'diann'/, 'diann on the Review screen');
    await expectSettings(page, /quant_spectra_dir = '\/data\/wide'/, 'the spectra directory on the Review screen');
    lookAt(await previewText(page), 'on the Review screen');
    await shot(page, 'w8g-wizard-review', { fullPage: true });

    const back = page.getByRole('button', { name: 'Back', exact: true });
    for (let i = 0; i < 20 && (await wizardTitle(page)) !== 'Spectra file format'; i++) {
      const from = await wizardTitle(page);
      await back.click();
      await expect.poll(() => wizardTitle(page), { message: `Back from "${from}"` }).not.toBe(from);
    }
    must((await wizardTitle(page)) === 'Spectra file format', `Back did not reach "Spectra file format" but "${await wizardTitle(page)}"`);
    await expect(page.getByRole('radio', { name: /^Thermo \.raw/ }), 'Thermo .raw after Back').toBeChecked();
    await expect(page.getByRole('radio', { name: /^Bruker/ })).not.toBeChecked();
    await expect(page.getByRole('radio', { name: /^mzML/ })).not.toBeChecked();
    const again = await walkWizard(page, 'Review your config');
    must(again[1] === 'Vendor RAW handling', `after Back and Next the screen after the format was "${again[1]}"`);

    await page.getByRole('button', { name: /^Finish/ }).click();
    await expect(section(page)).toBeVisible();
    await expectSettings(page, /search_engine = 'diann'/, 'diann in the preview of the form');
    lookAt(await previewText(page), 'in the preview of the form');
    const file = await download(page);
    lookAt(file, 'in the downloaded file');
    must(/search_engine = 'diann'/.test(settingsOf(file)), 'the downloaded file has no search_engine line');
    const draft = (await storedDraft(page))?.state ?? {};
    must(draft.values?.quant_input_format === 'raw', `the form's state holds quant_input_format = ${JSON.stringify(draft.values?.quant_input_format)}`);

    await page.getByRole('tab', { name: 'Workflow graph' }).click();
    const graph = await graphSignature(page);
    must(graph.labels.length > 40 && graph.edges > 5, `the graph has ${graph.count}`);
    await shot(page, 'w8g-form-graph');
    await page.getByRole('tab', { name: 'Config preview' }).click();
    await expect(preview(page)).toBeVisible();
    return `screens: ${titles.join(' > ')}\n        the state keeps quant_input_format = 'raw' (touched: ${draft.touched?.quant_input_format === true}); the file has ${settingsOf(file).split('\n').filter((l) => / = /.test(l)).length} setting lines, none of them it; graph: ${graph.count}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// K. Keyboard and accessibility of the new parts
// ---------------------------------------------------------------------------

async function active(page) {
  return await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('role') ?? el.getAttribute('type') ?? '',
      name: el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 50),
      field: el.closest('[id^="field-"]')?.id.replace('field-', '') ?? null,
      // What shows that it has the focus.
      ring: style.boxShadow !== 'none' || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0),
      shadow: style.boxShadow.slice(0, 60),
    };
  });
}

// Presses Tab until `stop(active)` is true; returns what had the focus on the way.
async function tabUntil(page, stop, limit = 80) {
  const seen = [];
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    const a = await active(page);
    seen.push(a);
    if (a && stop(a)) return seen;
  }
  throw new Error(`not reached with ${limit} presses of Tab; the last stops: ${seen.slice(-6).map((a) => (a ? `${a.type} "${a.name}"` : 'nothing')).join(' > ')}`);
}

async function groupK(tmp) {
  let page = await open();
  await check('K9a', 'Tab from the help button of "Fixed modifications" reaches the fixed checkbox, every one of the 18 variable checkboxes in the order of the table, the maximum and the site scoring switch, each with a visible focus', async () => {
    await field(page, FIXED).getByRole('button', { name: 'Help: Fixed modifications' }).focus();
    const seen = await tabUntil(page, (a) => a.field === SITE && a.type === 'switch', 40);
    const boxes = seen.filter((a) => a && a.type === 'checkbox');
    must(boxes[0].field === FIXED && boxes[0].name === 'Carbamidomethyl@C', `the first checkbox reached is ${boxes[0].name} of ${boxes[0].field}`);
    const variable = boxes.filter((a) => a.field === VARIABLE).map((a) => a.name);
    must(JSON.stringify(variable) === JSON.stringify(ALL_ENTRIES), `the variable checkboxes reached: ${variable.join(', ')}`);
    must(seen.some((a) => a && a.field === MAX && a.tag === 'input'), 'the maximum field was not reached');
    const noRing = seen.filter((a) => a && !a.ring).map((a) => `${a.type} "${a.name}"`);
    must(noRing.length === 0, `no ring or outline on: ${noRing.join(', ')}`);
    return `${seen.length} stops: ${seen.map((a) => (a.type === 'checkbox' ? a.name.split('@')[1] : a.type === 'button' ? '?' : a.type)).join(' ')}`;
  });

  await check('K9b', 'Space toggles a checkbox that Tab reached, both ways, and the preview follows; the focus stays on it', async () => {
    await field(page, VARIABLE).getByRole('button', { name: 'Help: Variable modifications' }).focus();
    await tabUntil(page, (a) => a.name === 'Phospho@S', 10);
    await page.keyboard.press('Space');
    await expect(box(page, VARIABLE, 'Phospho@S')).toBeChecked();
    await expectSettings(page, /variable = \['Phospho@S'\]/, "variable = ['Phospho@S']");
    must((await active(page))?.name === 'Phospho@S', `after Space the focus is on ${(await active(page))?.name}`);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expectSettings(page, /variable = \['Phospho@ST'\]/, "variable = ['Phospho@ST']");
    must((await active(page))?.name === 'Phospho@T', `after the second Space the focus is on ${(await active(page))?.name}`);
    await shot(page, 'k9b-focus-checkbox', { target: field(page, VARIABLE) });
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Space');
    await expectNoSettings(page, /variable = /, 'no variable line after both are unticked by keyboard');
    return 'Space ticked S and T and unticked them; the focus stayed on the box each time';
  });

  await check('K9f', 'accessible names: each picker is a group with its label; every checkbox has a name of its own (the entry); the help buttons, the maximum and the switch have names', async () => {
    await expect(page.getByRole('group', { name: 'Fixed modifications', exact: true })).toHaveCount(1);
    await expect(page.getByRole('group', { name: 'Variable modifications', exact: true })).toHaveCount(1);
    const names = await section(page).locator('input[type="checkbox"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    must(names.length === 19 && names.every((n) => n !== ''), `checkbox names: ${JSON.stringify(names)}`);
    const variable = names.slice(1);
    must(new Set(variable).size === 18, 'two variable checkboxes share a name');
    for (const entry of ALL_ENTRIES) await expect(page.getByRole('group', { name: 'Variable modifications' }).getByRole('checkbox', { name: entry, exact: true })).toHaveCount(1);
    await expect(page.getByRole('spinbutton', { name: 'Maximum variable modifications per peptide' })).toHaveCount(1);
    await expect(page.getByRole('switch', { name: 'DIA-NN site scoring' })).toHaveCount(1);
    for (const label of ['Fixed modifications', 'Variable modifications', 'Maximum variable modifications per peptide', 'DIA-NN site scoring']) {
      await expect(page.getByRole('button', { name: `Help: ${label}`, exact: true })).toHaveCount(1);
    }
    // What a greyed row tells a reader who does not see the colour.
    await setCarafe(page, false);
    const grey = boxLabel(page, VARIABLE, 'Methyl@K');
    const title = await grey.getAttribute('title');
    const described = await box(page, VARIABLE, 'Methyl@K').evaluate((el) => el.getAttribute('aria-describedby') ?? el.getAttribute('aria-description') ?? el.getAttribute('title') ?? '');
    const contrast = await grey.evaluate((el) => {
      const lum = (rgb) => {
        const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fg = lum(getComputedStyle(el).color);
      return ((1 + 0.05) / (fg + 0.05)).toFixed(2);
    });
    info('K9f', `a greyed row (Methyl@K with DIA-NN's predictor): the label has title="${title}", the checkbox itself has ${described === '' ? 'no description (aria-describedby, aria-description or title)' : `"${described}"`}; its accessible name is just "Methyl@K"; the grey text on white has a contrast of ${contrast}:1`);
    const snapshot = await section(page).ariaSnapshot();
    await writeFile(join(SHOTS, 'aria-modifications-section.txt'), snapshot);
    return `19 checkboxes named ${names[0]}, ${variable.slice(0, 3).join(', ')}, …; groups "Fixed modifications" and "Variable modifications"`;
  });
  await closePage(page);

  // The remove button of a red chip.
  const sulfo = join(tmp, 'sulfo.config');
  await writeFile(sulfo, ['params {', "    fasta = '/db/human.fasta'", "    quant_spectra_dir = '/data/wide'", "    search_engine = 'diann'", '    modifications.fixed = []', "    modifications.variable = ['Sulfo@Y', 'Oxidation@M', 'Nitro@Y']", '}', ''].join('\n'));
  for (const [id, key] of [['K9c-1', 'Enter'], ['K9c-2', 'Space']]) {
    page = await open();
    await check(id, `the remove button of a red chip is reached with Tab after the last checkbox and pressed with ${key}`, async () => {
      await loadAndConfirm(page, sulfo);
      await box(page, VARIABLE, 'Trimethyl@R').focus();
      await page.keyboard.press('Tab');
      const a = await active(page);
      must(a?.name === 'Remove Sulfo@Y' && a.tag === 'button', `after the last checkbox Tab goes to ${a ? `${a.tag} "${a.name}"` : 'nothing'}`);
      must(a.ring, 'the remove button shows no focus ring');
      if (id === 'K9c-1') await shot(page, 'k9c-focus-chip', { target: field(page, VARIABLE) });
      await page.keyboard.press(key);
      await expect(field(page, VARIABLE).locator('li.bg-red-50')).toHaveCount(1);
      await expect(field(page, VARIABLE).locator('li.bg-red-50')).toContainText('Nitro@Y');
      await expectSettings(page, /variable = \['Oxidation@M', 'Nitro@Y'\]/, 'the list without Sulfo@Y');
      const after = await active(page);
      info(id, `after the chip is removed with ${key} the focus is on ${after ? `${after.tag} "${after.name}"` : 'nothing (the page body): the next Tab starts from the top of the page'}`);
      return `Tab reached "Remove Sulfo@Y"; ${key} removed the chip`;
    });
    await closePage(page);
  }

  // The two buttons of the question.
  const noUnimod = join(tmp, 'k-no-unimod4.config');
  await writeFile(noUnimod, ['params {', "    fasta = '/db/human.fasta'", "    quant_spectra_dir = '/data/wide'", "    search_engine = 'diann'", "    diann.fasta_digest_params = '--il-eq'", '}', ''].join('\n'));
  for (const [id, key, which, expected] of [
    ['K9d-1', 'Enter', 1, /modifications\.fixed = \['Carbamidomethyl@C'\]/],
    ['K9d-2', 'Space', 2, /modifications\.fixed = \[\]/],
  ]) {
    page = await open();
    await check(id, `the two buttons of the question are reached with Tab, in order; ${key} on the ${which === 1 ? 'first' : 'second'} answers it`, async () => {
      await loadAndConfirm(page, noUnimod);
      await expect(question(page)).toBeVisible();
      await field(page, FIXED).getByRole('button', { name: 'Help: Fixed modifications' }).focus();
      await page.keyboard.press('Tab');
      const first = await active(page);
      await page.keyboard.press('Tab');
      const second = await active(page);
      must(first?.name === 'Carbamidomethylated cysteine' && second?.name === 'No fixed modification', `Tab reached "${first?.name}" then "${second?.name}"`);
      must(first.ring && second.ring, 'a question button shows no focus ring');
      if (id === 'K9d-1') {
        await shot(page, 'k9d-focus-question', { target: field(page, FIXED) });
        await page.keyboard.press('Shift+Tab');
      }
      await page.keyboard.press(key);
      await expect(question(page)).toHaveCount(0);
      await expectSettings(page, expected, 'the fixed line after the answer');
      const after = await active(page);
      info(id, `after the question is answered with ${key} the focus is on ${after ? `${after.tag} "${after.name}"` : 'nothing (the page body)'}`);
      return `"${first.name}" then "${second.name}"; ${key} answered`;
    });
    await closePage(page);
  }

  // The Dismiss button of the draft notice.
  for (const [id, key] of [['K9e-1', 'Enter'], ['K9e-2', 'Space']]) {
    page = await open({ seed: oldDraft(11, { fasta: '/kept.fasta', 'carafe.include_phosphorylation': true }) });
    await check(id, `the Dismiss button of the draft notice is reached with Tab from the top of the page and pressed with ${key}`, async () => {
      await expect(migrationNotice(page)).toBeVisible();
      const seen = await tabUntil(page, (a) => a.name === 'Dismiss', 60);
      const a = seen[seen.length - 1];
      must(a.ring, 'the Dismiss button shows no focus ring');
      if (id === 'K9e-1') await shot(page, 'k9e-focus-dismiss');
      await page.keyboard.press(key);
      await expect(migrationNotice(page)).toHaveCount(0);
      return `${seen.length} presses of Tab from the top; ${key} dismissed the notice`;
    });
    await closePage(page);
  }
}

// ---------------------------------------------------------------------------
// L. Layout at 768, 1024 and 1280 px
// ---------------------------------------------------------------------------

async function measurePicker(page) {
  return await field(page, VARIABLE).evaluate((el) => {
    const rows = [...el.querySelectorAll('ul')[0].children];
    return rows.map((li) => {
      const name = li.querySelector('span');
      const boxes = [...li.querySelectorAll('input[type="checkbox"]')];
      const labels = [...li.querySelectorAll('label')];
      return {
        name: name.textContent,
        nameX: Math.round(name.getBoundingClientRect().left),
        nameLines: Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight)),
        firstBoxX: Math.round(boxes[0].getBoundingClientRect().left),
        height: Math.round(li.getBoundingClientRect().height),
        labelTops: [...new Set(labels.map((l) => Math.round(l.getBoundingClientRect().top)))].length,
      };
    });
  });
}

// Pairs of elements of `root` that lie over each other without one holding
// the other (text over text).
async function overlapping(root) {
  return await root.evaluate((el) => {
    const leaves = [...el.querySelectorAll('label, button, p, li > span, h2, h3, input[type="number"], input[type="text"]')].filter((n) => {
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const out = [];
    for (let i = 0; i < leaves.length; i++) {
      for (let j = i + 1; j < leaves.length; j++) {
        const a = leaves[i];
        const b = leaves[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 2 && h > 2) out.push(`"${a.textContent.trim().slice(0, 25)}" over "${b.textContent.trim().slice(0, 25)}" by ${Math.round(w)}x${Math.round(h)}`);
      }
    }
    return out;
  });
}

async function groupL(tmp) {
  const noUnimod = join(tmp, 'l-no-unimod4.config');
  await writeFile(noUnimod, ['params {', "    fasta = '/db/human.fasta'", "    quant_spectra_dir = '/data/wide'", "    search_engine = 'diann'", "    diann.fasta_digest_params = '--il-eq'", '}', ''].join('\n'));
  const sulfo = join(tmp, 'l-sulfo.config');
  await writeFile(sulfo, ['params {', "    fasta = '/db/human.fasta'", "    quant_spectra_dir = '/data/wide'", "    search_engine = 'diann'", '    modifications.fixed = []', "    modifications.variable = ['Sulfo@Y', 'Oxidation@M', 'Gln->pyro-Glu@N-term:X']", '}', ''].join('\n'));
  // A file of release v0.1.11 in short: three notes, and the question.
  const old = join(tmp, 'l-old.config');
  await writeFile(
    old,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    diann.fasta_digest_params = '--il-eq'",
      "    carafe.spectra_file = '/train/dda.mzML'",
      '    carafe.include_phosphorylation = true',
      '    carafe.include_oxidized_methionine = true',
      "    carafe.max_mod_option = '-maxVar 2'",
      "    carafe.cli_options = '-fdr 0.01 -fixMod 1 -clip_n_m'",
      "    search_engine_typo = 'x'",
      '}',
      '',
    ].join('\n'),
  );
  const draft = oldDraft(11, {
    fasta: '/kept.fasta',
    'carafe.source': 'file',
    'carafe.spectra_file': '/train/a.mzML',
    'carafe.include_phosphorylation': true,
    'carafe.max_mod_option': '-maxVar 2',
    'carafe.cli_options': '-fdr 0.05 -fixMod 1 -clip_n_m',
    'diann.fasta_digest_params': '--il-eq --unimod4',
  });
  const threeErrors = envelope({
    values: {
      'carafe.source': 'file',
      'carafe.spectra_file': '/train/dda.mzML',
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'modifications.variable': ['Methyl@K'],
      'diann.fasta_digest_params': '--il-eq --var-mod UniMod:35,15.994915,M --var-mods 2',
      'carafe.cli_options': '-fdr 0.01 -varMod 2 -maxVar 2 -mode phosphorylation',
    },
  });

  for (const width of [768, 1024, 1280]) {
    const viewport = { width, height: 900 };
    const inside = async (p, root, what) => {
      const out = await overflowing(root);
      must(out.length === 0, `${what}: past the edge: ${out.slice(0, 4).join('; ')}`);
      const over = await overlapping(root);
      must(over.length === 0, `${what}: overlapping: ${over.slice(0, 4).join('; ')}`);
      const b = await root.boundingBox();
      must(b.x >= -0.5 && b.x + b.width <= width + 0.5, `${what}: spans x=${Math.round(b.x)}..${Math.round(b.x + b.width)} in a window ${width} wide`);
      return b;
    };

    let p = await open({ viewport });
    await check(`L10-${width}-section`, `LAYOUT ${width} px: the Modifications section: rows aligned and on one line each, nothing past the edge or overlapping, no sideways scroll`, async () => {
      await tick(p, VARIABLE, 'Phospho@S', 'Acetyl@Protein_N-term');
      await maxInput(p).fill('2');
      await shot(p, `l-${width}-section`, { target: section(p) });
      await shot(p, `l-${width}-page`, { fullPage: true });
      await p.evaluate(() => {
        const s = document.querySelector('#section-modifications');
        window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY - 20);
      });
      await p.waitForTimeout(200);
      await shot(p, `l-${width}-section-in-window`);
      const rows = await measurePicker(p);
      const nameX = new Set(rows.map((r) => r.nameX));
      const boxX = new Set(rows.map((r) => r.firstBoxX));
      const tall = rows.filter((r) => r.labelTops > 1 || r.nameLines > 1);
      const wrappedLabels = await field(p, VARIABLE).locator('ul').first().locator('label').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 30).map((e) => `${e.textContent} (${Math.round(e.getBoundingClientRect().height / 20)} lines)`));
      const formWidth = Math.round((await section(p).boundingBox()).width);
      const out = await overflowing(section(p));
      must(
        out.length === 0 && tall.length === 0 && wrappedLabels.length === 0,
        `the form column is ${formWidth} px wide. Past the edge of the section: ${out.filter((o) => o.startsWith('label')).slice(0, 4).join('; ') || 'nothing'}. ` +
          `Rows whose boxes are on more than one line: ${tall.map((r) => r.name).join(', ') || 'none'}. Site labels broken over lines: ${wrappedLabels.join(', ') || 'none'}`,
      );
      const b = await inside(p, section(p), 'the section');
      must(nameX.size === 1 && boxX.size === 1, `names at x=${[...nameX].join('/')}, first checkboxes at x=${[...boxX].join('/')}`);
      const sideways = await pageOverflow(p);
      must(sideways <= 0, `the page scrolls sideways by ${sideways} px`);
      const previewShown = await preview(p).isVisible();
      return `section ${Math.round(b.width)} px wide; ${rows.length} rows, names at x=${[...nameX][0]}, boxes at x=${[...boxX][0]}; the config preview is ${previewShown ? 'beside the form' : 'hidden behind "Show preview"'}`;
    });
    await closePage(p);

    p = await open({ viewport });
    await check(`L10-${width}-question`, `LAYOUT ${width} px: the upload dialog with its notes, then the question: nothing past the edge or overlapping, the dialog's buttons in the window`, async () => {
      const dialog = await loadFile(p, old);
      await shot(p, `l-${width}-dialog`);
      const card = dialog.locator('> div').first();
      await inside(p, card, 'the dialog');
      for (const name of ['Load', 'Cancel']) {
        const b = await dialog.getByRole('button', { name, exact: true }).boundingBox();
        must(b && b.y >= 0 && b.y + b.height <= viewport.height && b.x >= 0 && b.x + b.width <= width, `the dialog's ${name} button is outside the window`);
      }
      const notes = await group(dialog, 'loaded with notes').locator('ul li').count();
      await confirmLoad(p);
      await expect(question(p)).toBeVisible();
      await shot(p, `l-${width}-question`, { target: section(p) });
      await inside(p, question(p), 'the question');
      await inside(p, field(p, FIXED), 'the field with the question');
      const buttons = await question(p).getByRole('button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      return `${notes} notes in the dialog; the question's two buttons ${buttons[0] === buttons[1] ? 'side by side' : 'one under the other'}`;
    });
    await closePage(p);

    p = await open({ viewport });
    await check(`L10-${width}-chip`, `LAYOUT ${width} px: two red chips: inside the field, not overlapping, their remove buttons inside the chips`, async () => {
      await loadAndConfirm(p, sulfo);
      const chips = field(p, VARIABLE).locator('li.bg-red-50');
      await expect(chips).toHaveCount(2);
      await shot(p, `l-${width}-chip`, { target: section(p) });
      await inside(p, chips.first().locator('xpath=..'), 'the chips');
      const boxes = await chips.evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect();
        const b = e.querySelector('button').getBoundingClientRect();
        return { chip: [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)], inside: b.left >= r.left && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 };
      }));
      must(boxes.every((b) => b.inside), 'a remove button is outside its chip');
      return `chips at ${boxes.map((b) => `x=${b.chip[0]}..${b.chip[1]}`).join(', ')}`;
    });
    await closePage(p);

    p = await open({ viewport, seed: draft });
    await check(`L10-${width}-notice`, `LAYOUT ${width} px: the draft notice: inside the form column, above the first section, nothing past the edge`, async () => {
      const notice = migrationNotice(p);
      await expect(notice).toBeVisible();
      await shot(p, `l-${width}-notice`);
      const b = await inside(p, notice, 'the notice');
      const first = await p.locator('#section-essentials').boundingBox();
      must(b.y + b.height <= first.y, 'the notice is not above the first section');
      return `notice ${Math.round(b.width)} x ${Math.round(b.height)} px, ${await notice.locator('ul li').count()} lines`;
    });
    await closePage(p);

    p = await open({ viewport });
    await check(`L10-${width}-wizard`, `LAYOUT ${width} px: the wizard's Modifications screen: rows on one line each, nothing past the edge or overlapping`, async () => {
      await p.getByRole('button', { name: 'Start wizard…' }).click();
      await walkWizard(p, 'Modifications');
      await tick(p, VARIABLE, 'Phospho@S', 'Methyl@K');
      await shot(p, `l-${width}-wizard`, { fullPage: true });
      const card = p.locator('main h2').first().locator('xpath=..');
      await inside(p, card, 'the wizard card');
      const rows = await measurePicker(p);
      const boxX = new Set(rows.map((r) => r.firstBoxX));
      const tall = rows.filter((r) => r.labelTops > 1 || r.nameLines > 1);
      must(boxX.size === 1 && tall.length === 0, `first checkboxes at x=${[...boxX].join('/')}; rows on more than one line: ${tall.map((r) => r.name).join(', ') || 'none'}`);
      must((await pageOverflow(p)) <= 0, `the page scrolls sideways by ${await pageOverflow(p)} px`);
      return `${rows.length} rows, checkboxes at x=${[...boxX][0]}`;
    });
    await closePage(p);

    p = await open({ viewport, seed: threeErrors });
    await bannerCheck(p, width, 900);
    await closePage(p);
  }

  // A common laptop window, for the banner alone.
  const p = await open({ viewport: { width: 1366, height: 768 }, seed: threeErrors });
  await bannerCheck(p, 1366, 768);
  await closePage(p);

  async function bannerCheck(p, width, height) {
    const id = height === 900 ? `L10-${width}-banner` : `L10-${width}x${height}-banner`;
    await check(id, `LAYOUT ${width} x ${height} px: the validation banner with three modification errors: nothing past its edge, and a click on each error leaves at least half of its field clear of the banner`, async () => {
      await expectIssueCount(p, 3);
      const out = await overflowing(summary(p));
      must(out.length === 0, `past the edge of the banner: ${out.slice(0, 4).join('; ')}`);
      const b = await summary(p).boundingBox();
      await shot(p, `l-${width}x${height}-banner-top`);
      const reached = [];
      const hidden = [];
      for (const [text, path, name] of [
        ['Carafe cannot do Methyl@K', VARIABLE, 'variable'],
        ['DIA-NN library prediction options', DIGEST, 'digest'],
        ['Carafe CLI options', CLI, 'cli'],
      ]) {
        const r = await clickIssueReaches(p, text, path);
        await shot(p, `l-${width}x${height}-banner-click-${name}`);
        reached.push(`${path}: ${r.covered} of ${r.fieldHeight} px under the banner`);
        if (r.covered > r.fieldHeight / 2) hidden.push(`${path} (${r.covered} of ${r.fieldHeight} px)`);
      }
      const share = `the sticky banner with 3 modification errors is ${Math.round(b.height)} px high, ${Math.round((100 * b.height) / height)}% of the window`;
      info(id, `${width} x ${height}: ${share}`);
      must(hidden.length === 0, `${share}. After a click on its error the field is under the banner: ${hidden.join('; ')}`);
      return reached.join('; ');
    });
  }
}

// ---------------------------------------------------------------------------
// G. Nothing else moved
// ---------------------------------------------------------------------------

const RELEASED_PORT = option('--released-port');

async function graphSignature(page) {
  const panel = page.locator('aside[aria-label="Workflow graph"]');
  await expect(panel.locator('svg')).toBeVisible();
  return await panel.evaluate((el) => ({
    count: el.querySelector('span')?.textContent ?? '',
    labels: [...el.querySelectorAll('svg text')].map((t) => t.textContent).join('|'),
    edges: el.querySelectorAll('svg path').length,
  }));
}

async function labelsBySection(page) {
  return await page.evaluate(() => {
    const out = {};
    for (const s of document.querySelectorAll('main section')) {
      out[s.querySelector('h2')?.textContent ?? s.id] = [...s.querySelectorAll('[id^="field-"]')].map((f) => (f.querySelector('label')?.childNodes[0]?.textContent ?? '').trim());
    }
    return out;
  });
}

async function groupG() {
  const base = { fasta: '/db/human.fasta', quant_spectra_dir: { kind: 'single', path: '/data/wide' } };
  for (const [id, what, values, ticks] of [
    ['G11a-1', 'DIA-NN', { ...base, use_carafe: false }, ['Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y']],
    ['G11a-2', 'Carafe', { ...base, 'carafe.source': 'file', 'carafe.spectra_file': '/train/dda.mzML' }, ['Phospho@S', 'Acetyl@K', 'GG@K']],
    ['G11a-3', 'Cascadia', { quant_spectra_dir: base.quant_spectra_dir, use_carafe: false, search_engine: 'cascadia' }, ['Oxidation@M', 'Deamidated@N']],
  ]) {
    const page = await open({ seed: envelope({ values }) });
    await check(id, `the "Workflow graph" tab draws for a ${what} config, and is the same once modifications are set (variable rows, maximum 2, site scoring off, fixed unticked)`, async () => {
      await expectIssueCount(page, 0);
      await page.getByRole('tab', { name: 'Workflow graph' }).click();
      const before = await graphSignature(page);
      must(before.labels.length > 40 && before.edges > 5, `the graph has ${before.count}`);
      await shot(page, `g11a-${what.toLowerCase()}-before`);
      await tick(page, VARIABLE, ...ticks);
      await maxInput(page).fill('2');
      if ((await field(page, SITE).count()) === 1) await siteSwitch(page).click();
      const withVariable = await graphSignature(page);
      must(JSON.stringify(withVariable) === JSON.stringify(before), `the graph changed with variable modifications: ${before.count} -> ${withVariable.count}`);
      if (what !== 'Cascadia') {
        await untick(page, FIXED, 'Carbamidomethyl@C');
        const noFixed = await graphSignature(page);
        must(JSON.stringify(noFixed) === JSON.stringify(before), `the graph changed with fixed unticked: ${before.count} -> ${noFixed.count}`);
      }
      await expectIssueCount(page, 0);
      await shot(page, `g11a-${what.toLowerCase()}-after`);
      // And with an error in the section.
      await tick(page, VARIABLE, 'Methyl@K');
      const withError = await graphSignature(page);
      must(JSON.stringify(withError) === JSON.stringify(before), 'the graph changed with a modification error');
      await page.getByRole('tab', { name: 'Config preview' }).click();
      await expect(preview(page)).toBeVisible();
      return `${before.count}; the same with ${ticks.join(', ')}`;
    });
    await closePage(page);
  }

  let page = await open();
  await check('G11b', 'the "Spectral library" section with advanced options on (Carafe on, a source chosen): no "Include phosphorylation", "Include oxidized methionine" or max-modification field; in PDC mode neither', async () => {
    await setAdvanced(page, true);
    await carafeFile(page);
    const seen = {};
    for (const mode of ['general', 'pdc']) {
      if (mode === 'pdc') await setMode(page, 'pdc');
      const labels = (await labelsBySection(page))['Spectral library'];
      seen[mode] = labels;
      const text = await page.locator('#section-library').innerText();
      for (const gone of [/Include phosphorylation/i, /Include oxidized methionine/i, /max[- ]mod/i, /-maxVar\b(?!,)/, /max_mod_option/]) {
        must(!gone.test(text.replace(/-maxVar,/g, '')), `${mode}: the section shows ${gone}`);
      }
    }
    await shot(page, 'g11b-library-advanced', { target: page.locator('#section-library') });
    return `General: ${seen.general.join(', ')}`;
  });
  await closePage(page);

  if (!RELEASED_PORT) {
    skip('G11c', 'the fields of every section, compared with release v0.1.11', 'no --released-port <port> with the released code served on it');
    skip('G11d', 'the generated file of a fresh form and of a Carafe form, compared with release v0.1.11', 'no --released-port');
    return;
  }
  const releasedUrl = `http://localhost:${RELEASED_PORT}/nf-skyline-dia-ms-config-gui/`;
  const openReleased = async () => {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    await p.goto(releasedUrl, { waitUntil: 'networkidle' });
    await ready(p);
    return p;
  };

  await check('G11c', 'compared with release v0.1.11, every section has the same fields (advanced on, Carafe with a source), but for the three Carafe fields that went and the Modifications section that came; in General and in PDC mode', async () => {
    const said = [];
    for (const mode of ['general', 'pdc']) {
      const lists = [];
      for (const make of [openReleased, open]) {
        const p = await make();
        await setAdvanced(p, true);
        if (mode === 'pdc') await setMode(p, 'pdc');
        await p.locator('[id="field-carafe.source"] select').selectOption('file');
        // In v0.1.11 the max-modification field shows once a modification is included.
        const phospho = p.locator('[id="field-carafe.include_phosphorylation"]').getByRole('switch');
        if ((await phospho.count()) === 1) await phospho.click();
        lists.push(await labelsBySection(p));
        await closePage(p);
      }
      const [was, now] = lists;
      const gone = [];
      const came = [];
      for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
        for (const l of was[name] ?? []) if (!(now[name] ?? []).includes(l)) gone.push(`${name}: ${l}`);
        for (const l of now[name] ?? []) if (!(was[name] ?? []).includes(l)) came.push(`${name}: ${l}`);
      }
      const order = Object.keys(now).filter((n) => n !== 'Modifications').every((n) => JSON.stringify(now[n]) === JSON.stringify((was[n] ?? []).filter((l) => now[n].includes(l))));
      must(order, `${mode}: the order of the fields of a section changed`);
      must(gone.length === 3 && gone.every((g) => g.startsWith('Spectral library: ')), `${mode}: fields that went: ${gone.join(' | ')}`);
      must(came.length === 4 && came.every((c) => c.startsWith('Modifications: ')), `${mode}: fields that came: ${came.join(' | ')}`);
      said.push(`${mode}: went ${gone.map((g) => g.split(': ')[1]).join(', ')}; came ${came.map((c) => c.split(': ')[1]).join(', ')}`);
    }
    return said.join('\n        ');
  });

  await check('G11d', 'compared with release v0.1.11, the generated file of a fresh form and of a DIA-NN form with Carafe differs in the modification lines only: modifications.fixed added, --unimod4 and -fixMod 1 gone', async () => {
    const said = [];
    for (const [what, fill] of [
      ['fresh form', async () => {}],
      ['DIA-NN with Carafe', async (p) => {
        await p.locator('[id="field-fasta"] input[type="text"]').first().fill('/db/human.fasta');
        await p.locator('[id="field-quant_spectra_dir"] input[type="text"]').first().fill('/data/wide');
        await p.locator('[id="field-carafe.source"] select').selectOption('file');
        await p.locator('[id="field-carafe.spectra_file"] input[type="text"]').first().fill('/train/dda.mzML');
      }],
    ]) {
      const texts = [];
      for (const make of [openReleased, open]) {
        const p = await make();
        await fill(p);
        texts.push(settingsOf(await previewText(p)).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== ''));
        await closePage(p);
      }
      const [was, now] = texts;
      const removed = was.filter((l) => !now.includes(l));
      const added = now.filter((l) => !was.includes(l));
      const normal = (l) => l.replace('--unimod4 ', '').replace('-fixMod 1 ', '');
      const unexplainedRemoved = removed.filter((l) => !added.includes(normal(l)));
      const unexplainedAdded = added.filter((l) => !removed.map(normal).includes(l) && !/modifications\.fixed = \['Carbamidomethyl@C'\]/.test(l));
      must(unexplainedRemoved.length === 0 && unexplainedAdded.length === 0, `${what}: lines only in v0.1.11: ${unexplainedRemoved.join(' | ') || 'none'}; lines only now: ${unexplainedAdded.join(' | ') || 'none'}`);
      must(added.some((l) => /modifications\.fixed = \['Carbamidomethyl@C'\]/.test(l)), `${what}: no modifications.fixed line was added`);
      said.push(`${what}: ${was.length} -> ${now.length} setting lines; changed: ${removed.map((l) => l.trim().split(' = ')[0]).join(', ') || 'none'}; added: ${added.filter((l) => /modifications/.test(l)).map((l) => l.trim()).join(', ')}`);
    }
    return said.join('\n        ');
  });
}

// ---------------------------------------------------------------------------
// H. Help text
// ---------------------------------------------------------------------------

const HELP_TEXTS = {};

async function groupH(tmp) {
  const page = await open();
  await makeValid(page);
  await carafeFile(page);
  await setAdvanced(page, true);

  await check('H12', 'the help popovers of the four fields and of the three option strings open, inside the window and not cut off, with a complete text that names what the field refuses', async () => {
    const said = [];
    for (const [path, label, phrases] of [
      [FIXED, 'Fixed modifications', [/Carbamidomethylated cysteine/, /Always written to the generated config/]],
      [VARIABLE, 'Variable modifications', [/The default is none/, /DIA-NN, Carafe, Osprey, Cascadia, or a library of your own/]],
      [MAX, 'Maximum variable modifications per peptide', [/1 to 5/, /Not used without a variable modification/]],
      [SITE, 'DIA-NN site scoring', [/DIA-NN 2 image/, /DIA-NN 1\.8\.1, the default image/]],
      [DIGEST, 'DIA-NN library prediction options', [/--unimod4, --var-mod, --var-mods/, /Modifications section/]],
      [SEARCH, 'DIA-NN search parameters', [/--var-mod, --unimod4, --peptidoforms/, /Modifications section/]],
      [CLI, 'Carafe CLI options', [/-fixMod, -varMod, -maxVar, -mode, -user_var_mods, -mod2mass/, /Modifications section/]],
    ]) {
      const button = field(page, path).getByRole('button', { name: `Help: ${label}`, exact: true });
      await button.scrollIntoViewIfNeeded();
      await button.click();
      const popover = field(page, path).getByRole('dialog');
      await expect(popover).toBeVisible();
      const text = (await popover.innerText()).trim();
      HELP_TEXTS[label] = text;
      must(text.length > 100 && /\.$/.test(text), `"${label}": the text is "${text}"`);
      must(!/undefined|null|\[object/.test(text), `"${label}": the text holds a placeholder: ${text}`);
      for (const phrase of phrases) must(phrase.test(text), `"${label}": the text lacks ${phrase}: ${text}`);
      const m = await popover.evaluate((el) => {
        const r = el.getBoundingClientRect();
        // Whether the four corners are the popover's own (nothing lies over it,
        // and no container cuts it off).
        const own = [[r.left + 3, r.top + 3], [r.right - 3, r.top + 3], [r.left + 3, r.bottom - 3], [r.right - 3, r.bottom - 3]].map(([x, y]) => {
          const at = document.elementFromPoint(x, y);
          return at !== null && (at === el || el.contains(at));
        });
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, clipped: el.scrollHeight > el.clientHeight + 1, own, vh: window.innerHeight };
      });
      must(m.left >= 0 && m.right <= DESKTOP.width, `"${label}": the popover spans x=${Math.round(m.left)}..${Math.round(m.right)}`);
      must(!m.clipped, `"${label}": the popover's text is cut off`);
      await shot(page, `h12-help-${path.replace(/[^a-z_]/g, '-')}`);
      const visibleCorners = m.own.filter(Boolean).length;
      must(m.top < 0 || m.bottom > m.vh || visibleCorners === 4, `"${label}": something lies over the popover (corners that are its own: ${m.own.join(', ')})`);
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      said.push(`${label}: ${text.length} characters${m.bottom > m.vh ? ` (its bottom is ${Math.round(m.bottom - m.vh)} px below the window until scrolled)` : ''}`);
    }
    await writeFile(join(SHOTS, 'help-texts.json'), JSON.stringify(HELP_TEXTS, null, 2));
    return said.join('; ');
  });

  // What the help and docs/source/modifications.rst say is refused, tried.
  await check('H12b', 'every option that docs/source/modifications.rst lists for the three strings is refused in the browser, each by itself (14 in the digest string, 13 in the search string and --mod allowed there, 6 in Carafe\'s in the three spellings)', async () => {
    const diann = ['--unimod4', '--fixed-mod', '--var-mod', '--unimod35', '--var-mods', '--monitor-mod', '--unimod1-var', '--unimod1-fixed', '--lib-fixed-mod', '--peptidoforms', '--no-peptidoforms', '--proteoforms', '--mod-no-scoring'];
    const carafe = ['-fixMod', '-varMod', '-maxVar', '-mode', '-user_var_mods', '-mod2mass'];
    const wrong = [];
    const tryOne = async (path, text, option, label, refused) => {
      await typeInto(page, path, text);
      await page.waitForTimeout(25);
      const found = (await issueTexts(page)).filter((t) => t.includes(`cannot be set in the ${label}`));
      const ok = refused ? found.length === 1 && found[0].startsWith(`Error: ${option} cannot be set`) : found.length === 0;
      if (!ok) wrong.push(`${path} = "${text}": ${found[0]?.slice(0, 90) ?? 'no error'}`);
    };
    for (const o of [...diann, '--mod']) await tryOne(DIGEST, `--il-eq ${o} x`, o, 'DIA-NN library prediction options', true);
    await typeInto(page, DIGEST, '--il-eq');
    for (const o of diann) await tryOne(SEARCH, `--qvalue 0.01 ${o} x`, o, 'DIA-NN search parameters', true);
    await tryOne(SEARCH, '--qvalue 0.01 --mod UniMod:34,14.01565', '--mod', 'DIA-NN search parameters', false);
    await typeInto(page, SEARCH, '--qvalue 0.01');
    for (const o of carafe) {
      await tryOne(CLI, `-fdr 0.01 ${o} 1`, o, 'Carafe CLI options', true);
      await tryOne(CLI, `-fdr 0.01 ${o}=1`, o, 'Carafe CLI options', true);
      await tryOne(CLI, `-fdr 0.01 -${o} 1`, o, 'Carafe CLI options', true);
    }
    await typeInto(page, CLI, '-fdr 0.01');
    must(wrong.length === 0, wrong.join('\n        '));
    await expectIssueCount(page, 0);
    return `${14 + 13 + 1 + 18} strings tried`;
  });

  await check('H12c', 'the help of "Fixed modifications" says the line is always written: it is, with every engine, with Skyline skipped and in msconvert-only mode', async () => {
    const seen = [];
    const has = async (what) => {
      const line = (await settings(page)).split('\n').find((l) => /modifications\.fixed = |^\s*fixed = /.test(l))?.trim();
      must(line !== undefined, `${what}: no modifications.fixed line`);
      seen.push(`${what}: ${line}`);
    };
    await has('DIA-NN with Carafe');
    await engineSelect(page).selectOption('encyclopedia');
    await has('EncyclopeDIA');
    await engineSelect(page).selectOption('cascadia');
    await has('Cascadia');
    await engineSelect(page).selectOption('diann');
    await setSwitch(page, 'skyline.skip', true);
    await has('Skyline skipped');
    await setSwitch(page, 'skyline.skip', false);
    await setSwitch(page, 'msconvert_only', true);
    await has('msconvert-only');
    await setSwitch(page, 'msconvert_only', false);
    return seen.join('; ');
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// X. The workflow's own modification test configs, through the browser
// ---------------------------------------------------------------------------
//
// The workflow's CI runs test-resources/test-modifications-*.config: some must
// complete, some must be stopped at startup (.github/workflows/push-stub-run.yml).
// Each is loaded here with "Load config…". A config the workflow accepts must
// get no modification error from the form, and what the form then writes must
// start. A config the workflow stops must be refused by the form, or repaired
// at the load with a note, and what the form writes after a repair must start.
// Osprey's configs are not here: scripts/osprey-check.mjs loads those.

const WF_ACCEPTS = [
  'diann', 'diann-v2', 'diann-v2-no-site-scoring', 'diann-library', 'diann-library-no-site-scoring',
  'carafe', 'carafe-v2', 'carafe-encyclopedia', 'no-search', 'encyclopedia-library', 'skyline-skip',
  'diann-v2-six-variable', 'diann-library-six-variable', 'template-library-fixed-none',
  'template-predicted-fixed-none',
].map((n) => `test-modifications-${n}`)
  // Two configs with modification parameters that are not named for them.
  .concat('test-cascadia', 'test-msconvert-only-local');
const WF_STOPS = [
  ...[
    'syntax', 'unknown-name', 'diann-unsupported', 'carafe-unsupported', 'carafe-encyclopedia-acetyl',
    'cascadia-unsupported', 'cascadia-fixed', 'fixed-null', 'fixed-other', 'fixed-and-variable', 'same-mass',
    'pyro-glu-e-blib-diann', 'pyro-glu-e-blib-encyclopedia', 'diann-six-variable', 'diann-digest-option',
    'diann-digest-option-carafe', 'diann-search-option', 'carafe-cli-option',
  ].map((n) => `test-modifications-${n}`),
  'test-carafe-removed-include-oxidized-methionine',
  'test-carafe-removed-max-mod-option',
];

async function groupX(tmp) {
  if (!HAS_PROOF || !existsSync(join(resources, `${WF_ACCEPTS[0]}.config`))) {
    skip('X', "the workflow's own modification test configs, through the browser", 'no --proof folder with wf/test-resources/test-modifications-*.config and run-one.sh');
    return;
  }
  const jobs = [];
  for (const [names, accepted] of [[WF_ACCEPTS, true], [WF_STOPS, false]]) {
    for (const name of names) {
      const job = { name, accepted, out: `r2-wf-${name.replace(/^test-(modifications-)?/, '')}` };
      jobs.push(job);
      const path = join(resources, `${name}.config`);
      if (!existsSync(path)) {
        job.error = new Error(`${path} is not there`);
        continue;
      }
      const source = (await readFile(path, 'utf8')).replaceAll("'test-resources/", `'${resources}/`).replaceAll('"test-resources/', `"${resources}/`);
      const copy = join(tmp, `${name}.config`);
      await writeFile(copy, source);
      const page = await open();
      try {
        const dialog = await loadFile(page, copy);
        job.dialogTitle = await dialog.locator('h2').first().innerText();
        job.notes = (await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
        job.discarded = (await group(dialog, 'discarded').locator('ul li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
        const load = dialog.getByRole('button', { name: 'Load', exact: true });
        if ((await load.count()) === 0) {
          job.rejected = (await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 200);
        } else {
          await confirmLoad(page);
          job.asked = (await question(page).count()) === 1 ? await question(page).locator('p').innerText() : null;
          // The answer that is the workflow's default, which is what the config gets there.
          if (job.asked) await question(page).getByRole('button', { name: 'Carbamidomethylated cysteine', exact: true }).click();
          await page.waitForTimeout(100);
          job.issues = await issueTexts(page);
          job.alerts = (await section(page).getByRole('alert').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
          job.downloadable = await downloadButton(page).isEnabled();
          if (job.downloadable) {
            job.text = await download(page);
            await saveCase(job.out, job.text);
          }
        }
      } catch (err) {
        job.error = err;
      }
      await closePage(page);
      if (job.text && RUN_STUB) job.run = stubRun(job.out);
      // What the workflow says to the file as it is, where the form objects.
      const objects = [...(job.issues ?? []).filter((t) => MODIFICATION_ISSUE.test(t)), ...(job.alerts ?? [])].length > 0;
      if (accepted && objects && RUN_STUB) {
        await saveCase(`${job.out}-as-it-is`, source);
        job.original = stubRun(`${job.out}-as-it-is`);
      }
    }
  }

  // diann.site_scoring with EncyclopeDIA: the search that makes Carafe's
  // training data is a DIA-NN search, and with a DIA-NN 2 image the workflow
  // gives it the modifications or not by this setting.
  const training = {};
  for (const on of [true, false]) {
    const name = `r2-hand-carafe-encyclopedia-diann2-site-scoring-${on ? 'on' : 'off'}`;
    const text = [
      'params {',
      "    search_engine = 'encyclopedia'",
      `    quant_spectra_dir = '${resources}/mzml-window'`,
      "    quant_spectra_glob = '*.mzML'",
      "    images.diann = 'quay.io/example/diann:I_agree_to_the_DiaNN_2.3.0_license'",
      `    carafe.spectra_dir = '${resources}/mzml-window'`,
      "    carafe.spectra_glob = '*.mzML'",
      `    fasta = '${resources}/test.fasta'`,
      "    modifications.variable = ['Phospho@STY']",
      `    diann.site_scoring = ${on}`,
      '    qc_report.skip = true',
      '}',
      '',
    ].join('\n');
    training[on] = { name, path: await saveCase(name, text), run: RUN_STUB ? stubRun(name) : null };
  }
  {
    const page = await open();
    let shown = null;
    let written = null;
    let error = null;
    try {
      await loadAndConfirm(page, training[false].path);
      await expectIssueCount(page, 0);
      await expect(field(page, 'images.diann'), 'the DIA-NN image field with EncyclopeDIA and Carafe').toHaveCount(1);
      shown = await field(page, SITE).count();
      written = /site_scoring = false/.test(await settings(page));
      await navTo(page, 'Modifications').click();
      await page.waitForTimeout(500);
      await shot(page, 'x-site-scoring-carafe-encyclopedia');
    } catch (err) {
      error = err;
    }
    await closePage(page);
    await check('X-site-scoring-training', 'where the workflow uses diann.site_scoring the form shows its field: EncyclopeDIA with Carafe and a DIA-NN 2 image, whose training search is given --var-mod or not by this setting', async () => {
      if (error) throw error;
      let proof = '(stub runs not done)';
      if (RUN_STUB) {
        const line = async (on) => {
          const run = await training[on].run;
          must(run.ok, `${training[on].name}: ${run.printed}`);
          return run.block.find((l) => l.includes('Modification options of the Carafe training search'))?.trim() ?? '(no such line)';
        };
        const withIt = await line(true);
        const without = await line(false);
        must(withIt !== without, `the workflow logs the same for both settings: ${withIt}`);
        proof = `the workflow, diann.site_scoring = true: "${withIt}"; = false: "${without}"`;
      }
      must(shown === 1, `the form shows the DIA-NN image field in this configuration and not the "DIA-NN site scoring" field (a value loaded from a file is ${written ? 'still written' : 'not written'}).\n        ${proof}\n        configs: ${training[true].path} and ${training[false].path}`);
      return proof;
    });
  }

  for (const job of jobs) {
    const id = `X-${job.name.replace(/^test-(modifications-)?/, '')}`;
    const title = job.accepted
      ? `${job.name}.config (the workflow completes it): the form has no modification error, and what it writes starts`
      : `${job.name}.config (the workflow stops it): the form refuses it, or repairs it at the load and says so, and what it then writes starts`;
    await check(id, title, async () => {
      if (job.error) throw job.error;
      if (job.rejected) {
        must(!job.accepted, `the file was not loaded at all: ${job.rejected}`);
        return `not loaded: ${job.rejected}`;
      }
      const ours = [...job.issues.filter((t) => MODIFICATION_ISSUE.test(t)), ...job.alerts];
      const others = job.issues.filter((t) => !MODIFICATION_ISSUE.test(t));
      const said = [...job.notes, ...job.discarded].filter((t) => /modif|unimod4|fixMod|carafe\.(include|max_mod)|null/i.test(t));
      const run = job.run ? await job.run : null;
      const ran = run ? (run.ok ? `the form's file starts (${job.out} exit=0; ${run.block.slice(1, 3).map((l) => l.trim()).join('; ')})` : `THE FORM'S FILE IS STOPPED: ${run.printed}; ${run.log.split('\n').filter((l) => /ERROR|Parameter|cannot|must/.test(l)).slice(0, 3).join(' / ').slice(0, 400)}`) : job.downloadable ? '(stub run not done)' : `Download is disabled${others.length > 0 ? ` (${others.map((t) => t.slice(7, 80)).join(' | ')})` : ''}`;
      // A known difference (CLAUDE.md §13): the config sets carafe.cli_options and
      // no Carafe input, so in the workflow Carafe does not run and the string is
      // not checked. The form reads any carafe.* line as "Carafe on", asks for
      // the Carafe input, and reports the option that the workflow would stop on
      // once that input is given.
      if (job.name === 'test-modifications-encyclopedia-library') {
        must(ours.some((o) => /-varMod cannot be set in the Carafe CLI options/.test(o)) && ours.every((o) => /cannot be set in the (Carafe CLI|DIA-NN library prediction) options/.test(o)), `expected only errors on the two option strings, got: ${ours.join(' | ') || 'none'}`);
        must(others.some((t) => /Pick a Carafe input source/.test(t)), `expected "Pick a Carafe input source" beside it, got: ${others.join(' | ') || 'none'}`);
        const original = job.original ? await job.original : null;
        if (original) must(original.ok, `the workflow no longer completes the file as it is: ${original.printed}`);
        return 'known difference: the form reads the carafe.* line as Carafe on, asks for its input and reports -varMod; the workflow, in which Carafe does not run, completes the file as it is';
      }
      if (job.accepted) {
        const original = job.original ? await job.original : null;
        must(
          ours.length === 0,
          `the workflow completes this config${original ? ` (the file as it is: ${original.printed})` : ''}, and the form says: ${ours.map((t) => t.slice(0, 220)).join(' | ')}` +
            `${others.length > 0 ? `\n        beside: ${others.map((t) => t.slice(0, 120)).join(' | ')}` : ''}` +
            `${said.length > 0 ? `\n        at the load: ${said.map((t) => t.slice(0, 160)).join(' | ')}` : ''}`,
        );
        if (run) must(run.ok, ran);
        return `no modification error${job.asked ? '; the question was asked and answered with the default' : ''}${said.length > 0 ? `; at the load: ${said.map((t) => t.slice(0, 110)).join(' | ')}` : ''}; ${ran}`;
      }
      const caught = ours.length > 0 || said.length > 0 || job.asked !== null;
      if (run) must(run.ok, `${caught ? 'after the repair at the load' : 'the form loaded the config without a word'}, ${ran}`);
      must(caught, `the workflow stops this config; the form loaded it without an error, a note or a question; ${ran}`);
      if (ours.length > 0) return `refused: ${ours.map((t) => t.replace(/^Error: /, '').slice(0, 150)).join(' | ')}`;
      return `repaired at the load: ${[...said, ...(job.asked ? ['the question was asked'] : [])].map((t) => t.slice(0, 130)).join(' | ')}; ${ran}`;
    });
  }
}

// ---------------------------------------------------------------------------

const GROUPS = [
  ['S', groupS],
  ['V', groupV],
  ['R', groupR],
  ['O', groupO],
  ['Q', groupQ],
  ['D', groupD],
  ['T', groupT],
  ['W', groupW],
  ['K', groupK],
  ['L', groupL],
  ['G', groupG],
  ['H', groupH],
  ['X', groupX],
];

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'modifications-check-2-'));
  browser = await chromium.launch({ headless: true });
  console.log(`${await browser.version()} at ${URL}\n`);
  try {
    for (const [name, run] of GROUPS) {
      if (ONLY && !ONLY.includes(name)) continue;
      try {
        await run(tmp);
      } catch (err) {
        results.push({ id: `${name}-setup`, status: 'FAIL' });
        console.log(`FAIL  ${name}-setup  ${clean(err)}`);
      }
    }
  } finally {
    await browser.close();
    await rm(tmp, { recursive: true, force: true });
  }

  currentCheck = 'end';
  if (browserErrors.length > 0) {
    results.push({ id: 'Z', status: 'FAIL' });
    console.log(`FAIL  Z  no error in the browser console and no uncaught exception\n        ${[...new Set(browserErrors)].slice(0, 20).join('\n        ')}`);
  } else {
    results.push({ id: 'Z', status: 'PASS' });
    console.log('PASS  Z  no error in the browser console and no uncaught exception');
  }

  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('SKIPPED')} skipped`);
  if (count('FAIL') > 0) console.log(`failed: ${results.filter((r) => r.status === 'FAIL').map((r) => r.id).join(', ')}`);
  console.log(`screenshots in ${SHOTS}`);
  process.exit(count('FAIL') > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
