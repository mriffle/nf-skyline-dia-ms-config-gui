// Browser checks of the Osprey work (CLAUDE.md §14): the search engine in the
// form and in the wizard, the relabelled Carafe switch and fields, every
// Osprey rule in the banner, the workflow's own Osprey test configs loaded
// into the form, configurations built in the browser and given to a stub run
// of the workflow, the workflow graph, Edit and Apply, a saved draft, layout
// and the basics of accessibility.
//
// Modelled on scripts/modifications-check.mjs, whose helpers are copied here.
// Drives a running dev server in a real Chromium. Every check asserts its
// outcome in code, prints PASS or FAIL with one line of evidence, and the
// script exits non-zero when one fails. The numbers before the dot are the
// eleven groups the script was asked for (2026-12-27); 12 is modifications
// with Osprey; 4r gives the files the form writes for the loaded configs to
// a stub run; 4x is more of the upload with files written here. "EXTRA"
// checks were added where a risk was seen. A NOTE line is a measurement with
// no right answer; a check that cannot be made because of what another one
// reports is SKIPPED. Screenshots go to screenshots/osprey/, to be looked at.
//
// On 2026-12-27 the script ended with failures that are findings about the
// form, not about the script (most of them not about Osprey alone): see the
// report of that day before reading a FAIL as a regression.
//
// Usage:  node scripts/osprey-check.mjs [--port 5173] [--proof <dir>] [--no-stub] [--only 1,3,5]
//
//   --proof <dir>  A folder with
//                    wf/test-resources/        the workflow's test configs and inputs
//                                              (groups 4 and 5)
//                    wf/.github/workflows/push-stub-run.yml
//                                              which of them must complete and which
//                                              must be stopped, with what message
//                    run-one.sh <name>         one Nextflow stub run of a copy of the
//                                              workflow with cases/<name>.config, which
//                                              prints "<name> exit=<status>" and writes
//                                              runs/<name>/out.log
//                  Without it groups 4 and 5 are reported as SKIPPED.
//   --no-stub      Write the config files of groups 4 and 5 but do not run the workflow.
//   --only <list>  Run only these groups (for work on the script).
//
// Requires `@playwright/test` and a Chromium it can start (in this project:
// `source tools/env.sh` of the umbrella directory first). Assumes `npm run dev`
// is already running on the chosen port. At most two stub runs at a time.

import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(__dirname, '..', 'screenshots', 'osprey');

function option(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const PORT = Number(option('--port') ?? 5173);
const PROOF = option('--proof') ? resolve(option('--proof')) : null;
const RUN_STUB = !process.argv.includes('--no-stub');
const ONLY = option('--only') ? option('--only').split(',') : null;
const URL = `http://localhost:${PORT}/nf-skyline-dia-ms-config-gui/`;
const STORAGE_KEY = 'nf-skyline-dia-ms.config-builder.v1';
const STORE_VERSION = 12;

const DESKTOP = { width: 1400, height: 1000 };

const GREY = 'rgb(100, 116, 139)'; // a greyed-out picker row (text-slate-500)
const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';
const MAX = 'modifications.max_variable';
const SEARCH = 'osprey.search_params';
const LIBRARY = 'osprey.library_params';
const TRAINING = 'osprey.training_params';

const OSPREY_COMMON = ['osprey.resolution', 'osprey.fragment_tolerance', 'osprey.fragment_unit'];
const OSPREY_ADVANCED = [
  'osprey.run_fdr',
  'osprey.experiment_fdr',
  'osprey.protein_fdr',
  'osprey.fdr_level',
  'osprey.shared_peptides',
  SEARCH,
  LIBRARY,
  TRAINING,
];
const CARAFE_STEP_FIELDS = ['carafe.peptide_results_file', 'carafe.carafe_fasta', 'carafe.diann_fasta', 'carafe.cli_options'];
const DIANN_FIELDS_OF_A_CARAFE_RUN = ['images.diann', 'diann.mass_acc', 'diann.mass_acc_ms1', 'diann.scan_window', 'diann.fasta_digest_params', 'diann.site_scoring'];
const METHYL_ROWS = ['Methyl@K', 'Methyl@R', 'Dimethyl@K', 'Dimethyl@R', 'Trimethyl@K', 'Trimethyl@R'];

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

const results = [];
const browserErrors = [];
let currentCheck = '(setup)';

async function check(id, title, fn) {
  currentCheck = id;
  try {
    const evidence = await fn();
    results.push({ id, status: 'PASS' });
    console.log(`PASS  ${id}  ${title}${evidence ? `\n        ${evidence}` : ''}`);
    return true;
  } catch (err) {
    if (err instanceof Unreachable) {
      skip(id, title, err.message);
      return false;
    }
    const message = String(err?.message ?? err)
      // Playwright colours its messages.
      .replace(/\u001b\[[0-9;]*m/g, '')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .slice(0, 14)
      .join('\n        ');
    results.push({ id, status: 'FAIL' });
    console.log(`FAIL  ${id}  ${title}\n        ${message}`);
    return false;
  }
}

// Thrown inside a check that cannot be made because of what another check
// already reports: the check is SKIPPED, not failed a second time.
class Unreachable extends Error {}

function skip(id, title, why) {
  results.push({ id, status: 'SKIPPED' });
  console.log(`SKIPPED  ${id}  ${title}\n        ${why}`);
}

// A measurement to read, with no right answer to assert.
function info(id, text) {
  console.log(`NOTE  ${id}  ${text}`);
}

function must(condition, message) {
  if (!condition) throw new Error(message);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

let browser;

// A page with empty localStorage (a new context), or with `seed` in it
// before the application starts.
async function openPage({ viewport = DESKTOP, seed = null } = {}) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  if (seed !== null) {
    await ctx.addInitScript(
      ({ key, payload }) => {
        // Once: a reload must find what the application wrote, not the seed.
        if (window.sessionStorage.getItem('seeded') === '1') return;
        window.sessionStorage.setItem('seeded', '1');
        window.localStorage.setItem(key, JSON.stringify(payload));
      },
      { key: STORAGE_KEY, payload: seed },
    );
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => browserErrors.push(`[${currentCheck}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') browserErrors.push(`[${currentCheck}] console.error: ${m.text()}`);
  });
  // The mode switch and Reset ask with window.confirm.
  page.on('dialog', (d) => d.accept());
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Load config…' }).waitFor();
  return page;
}

async function closePage(page) {
  await page.context().close();
}

// What createDefaultState() seeds (src/state/formState.ts).
const SEEDED = {
  use_carafe: true,
  search_engine: 'diann',
  'qc_report.skip': false,
  'qc_report.report_format': ['html'],
  'batch_report.skip': true,
  'skyline.group_proteins': true,
  'msconvert.do_demultiplex': true,
  'diann.site_scoring': true,
};

// A stored draft: the seeded values, and `values` on top, touched.
function envelope({ mode = 'general', values = {}, showAdvanced = false, version = STORE_VERSION }) {
  return {
    state: {
      mode,
      values: { ...SEEDED, ...values },
      touched: Object.fromEntries(Object.keys(values).map((k) => [k, true])),
      showAdvanced,
      activeSection: null,
      storeVersion: version,
    },
    version,
  };
}

const field = (page, path) => page.locator(`[id="field-${path}"]`);
const select = (page, path) => field(page, path).locator('select');
const textInput = (page, path) => field(page, path).locator('input[type="text"], textarea').first();
const numberInput = (page, path) => field(page, path).locator('input[type="number"]');
const toggle = (page, path) => field(page, path).getByRole('switch');
const box = (page, list, entry) => field(page, list).getByRole('checkbox', { name: entry, exact: true });
const boxLabel = (page, list, entry) =>
  field(page, list)
    .locator('label')
    .filter({ has: page.getByRole('checkbox', { name: entry, exact: true }) });
const preview = (page) => page.locator('aside[aria-label="Config preview"]');
const downloadButton = (page) => preview(page).getByRole('button', { name: 'Download', exact: true });
const summary = (page) => page.locator('div.sticky.top-0.z-10');
// The errors of the banner (red) and its warnings (amber), which do not
// block the download.
const issues = (page) => summary(page).locator('ul li button.text-red-700');
const warnings = (page) => summary(page).locator('ul li button.text-amber-800');
const errorWith = (page, text) => issues(page).filter({ hasText: text });
const warningWith = (page, text) => warnings(page).filter({ hasText: text });
const flat = (t) => t.replace(/\s+/g, ' ').replace(/^[!⚠] /, '').trim();
async function issueTexts(page) {
  return (await issues(page).allInnerTexts()).map(flat);
}
async function warningTexts(page) {
  return (await warnings(page).allInnerTexts()).map(flat);
}
// Waits for exactly `n` errors, and says which ones there are otherwise.
async function expectIssueCount(page, n) {
  try {
    await expect(issues(page)).toHaveCount(n, { timeout: 4000 });
  } catch {
    const texts = await issueTexts(page);
    throw new Error(`${texts.length} error(s) in the banner where ${n} were expected:\n${texts.map((t) => `- ${t.slice(0, 300)}`).join('\n')}`);
  }
}
const advancedToggle = (page) => page.locator('#toggle-advanced');
const nav = (page, title) => page.locator('nav[aria-label="Sections"]:visible button', { hasText: title });
const variableNote = (page) => field(page, VARIABLE).locator('p.text-slate-500').last();

async function previewText(page) {
  return await preview(page).locator('pre').innerText();
}

// The file without its comment lines: the comments name options and fields.
function settingsOf(text) {
  return text
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
}

async function settings(page) {
  return settingsOf(await previewText(page));
}

async function expectSettings(page, pattern, message) {
  await expect.poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 }).toBe(true);
}

async function expectNoSettings(page, pattern, message) {
  await expect.poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 }).toBe(false);
}

// The lines of the settings that name `word` (trimmed).
async function settingLines(page, word) {
  return (await settings(page))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.includes(word));
}

// Waits until the stored draft's value of `path` satisfies `test`.
async function expectSettingsOfStore(page, path, test) {
  await expect
    .poll(async () => test(await page.evaluate(({ k, p }) => JSON.parse(window.localStorage.getItem(k) ?? 'null')?.state?.values?.[p], { k: STORAGE_KEY, p: path })), { message: `${path} in the stored draft`, timeout: 4000 })
    .toBe(true);
}

async function setEngine(page, engine) {
  await select(page, 'search_engine').selectOption(engine);
  await expect(select(page, 'search_engine')).toHaveValue(engine);
}

async function setSwitch(page, path, on) {
  const sw = toggle(page, path);
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
}

async function setAdvanced(page, on) {
  const t = advancedToggle(page);
  if ((await t.getAttribute('aria-checked')) !== String(on)) await t.click();
  await expect(t).toHaveAttribute('aria-checked', String(on));
}

async function typeInto(page, path, text) {
  await textInput(page, path).fill(text);
}

// Types into an advanced-tier field, turning the advanced options on first.
async function typeAdvanced(page, path, text) {
  await setAdvanced(page, true);
  await typeInto(page, path, text);
}

async function setTrainingFile(page, file) {
  await setSwitch(page, 'use_carafe', true);
  await select(page, 'carafe.source').selectOption('file');
  await typeInto(page, 'carafe.spectra_file', file);
}

async function setTrainingDir(page, dir, glob = null) {
  await setSwitch(page, 'use_carafe', true);
  await select(page, 'carafe.source').selectOption('dir');
  await typeInto(page, 'carafe.spectra_dir', dir);
  if (glob !== null) {
    await setAdvanced(page, true);
    await typeInto(page, 'carafe.spectra_files', glob);
  }
}

// Osprey, a FASTA and a spectra folder, the tuning switch off: a form without
// an error (and with the two warnings of an untuned prediction under the
// default memory cap).
async function makeOsprey(page, { tuning = false, fasta = '/db/human.fasta', spectra = '/data/wide', glob = null } = {}) {
  await setEngine(page, 'osprey');
  await setSwitch(page, 'use_carafe', tuning);
  await typeInto(page, 'fasta', fasta);
  await typeInto(page, 'quant_spectra_dir', spectra);
  if (glob !== null) await typeInto(page, 'quant_spectra_files', glob);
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

// Clicks an issue of the banner and waits until the field of `path` is in
// view. Returns how much of the field the sticky banner covers (px).
async function clickReaches(page, issue, path) {
  await toTop(page);
  await issue.first().click();
  await expect.poll(() => inViewport(page, field(page, path)), { message: `a click on the issue brings ${path} into view`, timeout: 5000 }).toBe(true);
  await page.waitForTimeout(700); // the smooth scroll
  const f = await field(page, path).boundingBox();
  const s = await summary(page).boundingBox();
  const covered = s ? Math.max(0, Math.min(f.y + f.height, s.y + s.height) - Math.max(f.y, s.y)) : 0;
  return { covered: Math.round(covered), fieldHeight: Math.round(f.height) };
}

// The headings and fields of a section, in order.
async function outline(page, sectionId) {
  return await page.locator(`#section-${sectionId}`).evaluate((el) =>
    [...el.querySelectorAll('h3, [id^="field-"]')].map((n) => (n.tagName === 'H3' ? `## ${n.textContent.trim()}` : n.id.slice(6))),
  );
}

async function fieldsOnPage(page) {
  return await page.locator('main [id^="field-"]').evaluateAll((els) => els.map((e) => e.id.slice(6)));
}

async function labelOf(page, path) {
  const text = await field(page, path).locator('label').first().innerText();
  return text.replace(/\s*\*?\s*\(required\)\s*$/, '').replace(/\*$/, '').trim();
}

async function isGrey(page, entry) {
  return (await boxLabel(page, VARIABLE, entry).evaluate((el) => getComputedStyle(el).color)) === GREY;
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

async function shot(page, name, { target = null, element = null, fullPage = false } = {}) {
  const path = join(SHOTS, `${name}.png`);
  if (element) {
    // A part of the sticky right column (the preview, the graph): as it is
    // in the window.
    await element.screenshot({ path });
  } else if (target) {
    // Cut out of a picture of the whole page: in a picture of the element
    // alone the sticky validation banner lies over whatever was scrolled
    // under it.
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

// Elements of `root` that reach past the right edge of the window, or past
// the right edge of `root` itself: text that is cut off or runs out.
async function overflowing(root) {
  return await root.evaluate((el) => {
    const limit = Math.min(window.innerWidth, el.getBoundingClientRect().right) + 0.5;
    const out = [];
    for (const node of el.querySelectorAll('*')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (node.closest('.sr-only')) continue;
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

// What reaches past the right edge of the window, apart from the page's
// header (whose buttons do at 420 px, with or without Osprey: a NOTE).
async function pastWindowEdge(page) {
  return await page.evaluate(() => {
    const out = [];
    for (const node of document.body.querySelectorAll('*')) {
      if (node.closest('header') || node.closest('.sr-only')) continue;
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right <= window.innerWidth + 0.5) continue;
      // Inside a box that scrolls or clips its own content (the preview's
      // code) nothing runs out of the page.
      let clipped = false;
      for (let a = node.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= window.innerWidth + 0.5) {
          clipped = true;
          break;
        }
      }
      if (clipped) continue;
      const where = node.closest('[id^="field-"], section[id], aside, nav');
      out.push(`${node.tagName.toLowerCase()} "${(node.textContent ?? '').trim().slice(0, 40)}" right=${Math.round(r.right)}${where ? ` in ${where.id || where.tagName.toLowerCase()}` : ''}`);
    }
    return out;
  });
}

// The sideways scroll of the page. Nothing of Osprey's parts (`mine`: a test
// of the text pastWindowEdge gives for an element) may reach past the edge;
// what else does (the page header's buttons and two long default hints of
// the QC section at 420 px, with any engine) is a NOTE.
async function sidewaysScroll(page, id, mine) {
  const sideways = await pageOverflow(page);
  const past = await pastWindowEdge(page);
  const own = past.filter(mine);
  must(own.length === 0, `past the right edge of the window: ${own.slice(0, 4).join('; ')}`);
  if (sideways > 0) {
    const others = [...new Set(past.map((t) => (/ in (\S+)$/.exec(t) ?? [])[1] ?? 'elsewhere'))];
    info(id, `the page scrolls ${sideways} px sideways at ${page.viewportSize().width} px, from parts that are not Osprey's: the page header${others.length ? `, ${others.join(', ')}` : ''}`);
  }
  return sideways;
}

// Pairs of elements of `root` that lie over each other without one holding
// the other: a label over its input, text over text.
async function overlapping(root) {
  return await root.evaluate((el) => {
    const leaves = [
      ...el.querySelectorAll('label, button, p, h2, h3, select, textarea, input[type="number"], input[type="text"]'),
    ].filter((n) => {
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !n.closest('.sr-only');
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
        if (w > 2 && h > 2) {
          out.push(`${a.tagName.toLowerCase()} "${a.textContent.trim().slice(0, 25)}" over ${b.tagName.toLowerCase()} "${b.textContent.trim().slice(0, 25)}" by ${Math.round(w)}x${Math.round(h)}`);
        }
      }
    }
    return out;
  });
}

// ---------------------------------------------------------------------------
// Stub runs of the workflow (--proof), at most two at a time
// ---------------------------------------------------------------------------

let running = 0;
const waiting = [];
async function slot() {
  if (running >= 2) await new Promise((r) => waiting.push(r));
  running++;
}
function release() {
  running--;
  const next = waiting.shift();
  if (next) next();
}

// One stub run of cases/<name>.config. Resolves to { status, log }.
async function stubRun(name) {
  await slot();
  try {
    const out = await new Promise((done) => {
      const child = spawn('bash', [join(PROOF, 'run-one.sh'), name], { stdio: ['ignore', 'pipe', 'pipe'] });
      let text = '';
      child.stdout.on('data', (d) => (text += d));
      child.stderr.on('data', (d) => (text += d));
      const timer = setTimeout(() => child.kill('SIGKILL'), 600000);
      child.on('close', () => {
        clearTimeout(timer);
        done(text.trim());
      });
    });
    const m = new RegExp(`${name} exit=(\\d+)`).exec(out);
    const logPath = join(PROOF, 'runs', name, 'out.log');
    const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
    return { status: m ? Number(m[1]) : null, log, printed: out };
  } finally {
    release();
  }
}

const logErrors = (log) =>
  log
    .split('\n')
    .filter((l) => /ERROR|rror:|^\s+- |^\s*\* |Parameter `|cannot|must/.test(l))
    .slice(0, 10)
    .map((l) => l.trim().slice(0, 220))
    .join(' | ');

const processesOf = (log) => [...new Set([...log.matchAll(/\[PROCESS [^\]]+\] (?:[\w]+:)*(\w+)/g)].map((m) => m[1]))];

// ---------------------------------------------------------------------------
// 1. The form
// ---------------------------------------------------------------------------

async function group1() {
  let page = await openPage();

  await check('1.1', 'the engine dropdown offers osprey; choosing it shows the heading "Osprey" with its three common fields and no field of another engine', async () => {
    const options = await select(page, 'search_engine').locator('option').evaluateAll((els) => els.map((e) => e.value));
    must(same(options, ['diann', 'encyclopedia', 'cascadia', 'osprey']), `the options are ${options.join(', ')}`);
    const before = await fieldsOnPage(page);
    must(before.some((p) => p.startsWith('diann.')), 'the script sees no DIA-NN field on a fresh form (its selectors are wrong)');
    must(!before.some((p) => p.startsWith('osprey.')), `an Osprey field is shown with DIA-NN: ${before.filter((p) => p.startsWith('osprey.'))}`);
    await setEngine(page, 'osprey');
    const search = await outline(page, 'search');
    must(same(search, ['search_engine', '## Osprey', ...OSPREY_COMMON]), `the Search engine section holds: ${search.join(' | ')}`);
    const after = await fieldsOnPage(page);
    const foreign = after.filter((p) => /^(diann|encyclopedia|cascadia)\.|^images\./.test(p));
    must(foreign.length === 0, `fields of another engine are shown with Osprey: ${foreign.join(', ')}`);
    for (const path of OSPREY_COMMON) await expect(field(page, path)).toBeVisible();
    await nav(page, 'Search engine').click();
    await page.waitForTimeout(500);
    await shot(page, '01-form-osprey-common');
    return `section: ${search.join(' | ')}`;
  });

  await check('1.2', '"Show advanced options" adds the eight advanced Osprey fields, in the order of the workflow\'s parameters, and takes them away again', async () => {
    await setAdvanced(page, true);
    const on = await outline(page, 'search');
    must(same(on, ['search_engine', '## Osprey', ...OSPREY_COMMON, ...OSPREY_ADVANCED]), `with advanced options: ${on.join(' | ')}`);
    const foreign = (await fieldsOnPage(page)).filter((p) => /^(diann|encyclopedia|cascadia)\.|^images\./.test(p));
    must(foreign.length === 0, `fields of another engine are shown with Osprey and advanced options: ${foreign.join(', ')}`);
    await nav(page, 'Search engine').click();
    await page.waitForTimeout(500);
    await shot(page, '01-form-osprey-advanced', { target: page.locator('#section-search') });
    await setAdvanced(page, false);
    const off = await outline(page, 'search');
    must(same(off, ['search_engine', '## Osprey', ...OSPREY_COMMON]), `without advanced options: ${off.join(' | ')}`);
    return `${OSPREY_ADVANCED.length} advanced fields: ${OSPREY_ADVANCED.map((p) => p.slice(7)).join(', ')}`;
  });

  await check('1.3', 'an untouched Osprey form writes no osprey line; the only carafe line is carafe.use_gpu = false while the tuning switch is on, and none when it is off', async () => {
    const text = await settings(page);
    must(/^\s*search_engine = 'osprey'$/m.test(text), "no search_engine = 'osprey' line");
    const osprey = text.split('\n').filter((l) => /osprey[.\s{]/.test(l));
    must(osprey.length === 0, `osprey lines in an untouched form: ${osprey.join(' / ')}`);
    const carafeOn = (await settingLines(page, 'carafe')).filter((l) => !l.startsWith('//'));
    must(same(carafeOn, ['carafe.use_gpu = false']) || carafeOn.length === 0, `carafe lines with the switch on: ${carafeOn.join(' / ')}`);
    for (const word of ['cli_options', 'peptide_results_file', 'carafe_fasta', 'diann_fasta', 'fasta_digest_params', 'diann.']) {
      must(!text.includes(word), `the settings of an untouched Osprey form hold "${word}"`);
    }
    await setSwitch(page, 'use_carafe', false);
    const carafeOff = await settingLines(page, 'carafe');
    must(carafeOff.length === 0, `carafe lines with the switch off: ${carafeOff.join(' / ')}`);
    await setSwitch(page, 'use_carafe', true);
    return `switch on: ${carafeOn.join(' / ') || '(no carafe line)'}; switch off: no carafe line`;
  });

  const VALUES = [
    ['osprey.resolution', 'select', 'hram', "resolution = 'hram'"],
    ['osprey.fragment_tolerance', 'number', '15', 'fragment_tolerance = 15'],
    ['osprey.fragment_unit', 'select', 'ppm', "fragment_unit = 'ppm'"],
    ['osprey.run_fdr', 'number', '0.05', 'run_fdr = 0.05'],
    ['osprey.experiment_fdr', 'number', '0.02', 'experiment_fdr = 0.02'],
    ['osprey.protein_fdr', 'number', '0.03', 'protein_fdr = 0.03'],
    ['osprey.fdr_level', 'select', 'both', "fdr_level = 'both'"],
    ['osprey.shared_peptides', 'select', 'razor', "shared_peptides = 'razor'"],
    [SEARCH, 'text', '--protein-boost off', "search_params = '--protein-boost off'"],
    [LIBRARY, 'text', '--enzyme 1 --miss-c 2 --ms-instrument Astral --nce 25', "library_params = '--enzyme 1 --miss-c 2 --ms-instrument Astral --nce 25'"],
    [TRAINING, 'text', '--tf rt --cor 0.9', "training_params = '--tf rt --cor 0.9'"],
  ];

  await check('1.4', 'each of the eleven osprey.* fields writes its line into the preview, the first one dotted and alone', async () => {
    await setAdvanced(page, true);
    const seen = [];
    for (const [path, kind, value, line] of VALUES) {
      if (kind === 'select') await select(page, path).selectOption(value);
      else if (kind === 'number') await numberInput(page, path).fill(value);
      else await typeInto(page, path, value);
      await expect
        .poll(async () => (await settings(page)).split('\n').some((l) => l.trim() === line || l.trim() === `osprey.${line}`), { message: `the line "${line}" after ${path} was set`, timeout: 4000 })
        .toBe(true);
      if (seen.length === 0) {
        const lines = await settingLines(page, 'osprey.');
        must(same(lines, [`osprey.${line}`]), `with one Osprey value the osprey lines are: ${lines.join(' / ')}`);
      }
      seen.push(line.split(' = ')[0]);
    }
    return `set and found: ${seen.join(', ')}`;
  });

  await check('1.5', 'the eleven lines are in one osprey { } block, in the order of the fields, and there is no dotted osprey. line beside it', async () => {
    const lines = (await settings(page)).split('\n');
    const opens = lines.map((l, i) => (/^\s*osprey \{\s*$/.test(l) ? i : -1)).filter((i) => i !== -1);
    must(opens.length === 1, `${opens.length} "osprey {" blocks in the preview`);
    const indent = lines[opens[0]].match(/^\s*/)[0];
    const close = lines.findIndex((l, i) => i > opens[0] && l === `${indent}}`);
    must(close !== -1, 'the osprey block is not closed');
    const inside = lines.slice(opens[0] + 1, close).map((l) => l.trim()).filter((l) => l !== '');
    must(same(inside, VALUES.map((v) => v[3])), `the block holds:\n${inside.join('\n')}`);
    const dotted = lines.filter((l) => /^\s*osprey\./.test(l));
    must(dotted.length === 0, `dotted lines beside the block: ${dotted.join(' / ')}`);
    // Under the banner of its section, and before the next section's.
    const whole = (await previewText(page)).split('\n');
    const blockAt = whole.findIndex((l) => /^\s*osprey \{\s*$/.test(l));
    const bar = (l) => /^\s*\/\/ =+$/.test(l ?? '');
    const banners = whole.map((l, i) => (bar(l) && bar(whole[i + 2]) ? [i, whole[i + 1].trim().replace(/^\/\/ /, '')] : null)).filter((b) => b !== null);
    const above = banners.filter((b) => b[0] < blockAt).pop();
    must(above && above[1] === 'Search engine', `the block is under the banner "${above?.[1]}"`);
    await shot(page, '01-preview-osprey-block', { element: preview(page) });
    return `osprey { ${inside.length} lines }`;
  });

  await check('1.6', 'each of the eleven fields can be brought back to "not set" or to its default again (the selects included)', async () => {
    const stuck = [];
    const keptAtDefault = [];
    for (const [path, kind, , line] of VALUES) {
      const leaf = line.split(' = ')[0];
      if (kind === 'select') {
        const options = await select(page, path).locator('option').evaluateAll((els) => els.map((e) => ({ value: e.value, disabled: e.disabled })));
        if (options.some((o) => o.value === '' && !o.disabled)) {
          await select(page, path).selectOption('');
        } else {
          // No way back to "not set": the default must at least be offered.
          const hint = field(page, path).locator('p', { hasText: 'Default:' });
          const fallback = (await hint.count()) > 0 ? (await hint.innerText()).replace(/^Default:\s*/, '').trim() : null;
          if (fallback === null || !options.some((o) => o.value === fallback)) {
            stuck.push(`${path} (options: ${options.map((o) => o.value || '""').join(', ')}; default ${fallback})`);
            continue;
          }
          await select(page, path).selectOption(fallback);
          await expectSettings(page, new RegExp(`^\\s*(osprey\\.)?${leaf} = '${fallback}'$`, 'm'), `the default of ${path} in the preview`);
          keptAtDefault.push(`${leaf} = '${fallback}'`);
          continue;
        }
      } else if (kind === 'number') await numberInput(page, path).fill('');
      else await typeInto(page, path, '');
      await expectNoSettings(page, new RegExp(`^\\s*(osprey\\.)?${leaf} = `, 'm'), `the line of ${path} after the field was emptied`);
    }
    must(stuck.length === 0, `a value once chosen can be taken back neither to "not set" nor to a default: ${stuck.join('; ')}`);
    if (keptAtDefault.length > 0) info('1.6', `selects without a "(not set)" option: the line stays, with the default as its value (${keptAtDefault.join(', ')}); only Reset or Edit in the preview removes it`);
    return `${VALUES.length - keptAtDefault.length} lines removed by emptying the field; ${keptAtDefault.length} selects set back to their default`;
  });
  await closePage(page);

  page = await openPage();
  await makeOsprey(page);
  await setAdvanced(page, true);
  await check('1.7', 'an FDR above 1 is refused by its field and blocks the download', async () => {
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await numberInput(page, 'osprey.run_fdr').fill('2');
    await expect(field(page, 'osprey.run_fdr').getByRole('alert')).toBeVisible();
    await expect(downloadButton(page)).toBeDisabled();
    const message = await field(page, 'osprey.run_fdr').getByRole('alert').innerText();
    await numberInput(page, 'osprey.run_fdr').fill('');
    await expect(downloadButton(page)).toBeEnabled();
    return `osprey.run_fdr = 2: "${message.trim()}"`;
  });

  // The schema: exclusiveMinimum 0 for the three FDRs and the tolerance.
  // validateParameters() stops the run on 0 or a negative number.
  for (const [id, path, value] of [
    ['1.8a', 'osprey.run_fdr', '0'],
    ['1.8b', 'osprey.experiment_fdr', '-0.5'],
    ['1.8c', 'osprey.protein_fdr', '0'],
    ['1.8d', 'osprey.fragment_tolerance', '-5'],
  ]) {
    await check(id, `EXTRA: ${path} = ${value} is refused by the form (the workflow's schema has exclusiveMinimum 0 and stops the run)`, async () => {
      await setAdvanced(page, true);
      if (path === 'osprey.fragment_tolerance') await select(page, 'osprey.fragment_unit').selectOption('ppm');
      await numberInput(page, path).fill(value);
      await expectSettings(page, new RegExp(`${path.slice(7)} = ${value.replace('.', '\\.')}`), `the value in the preview`);
      const alert = await field(page, path).getByRole('alert').count();
      const enabled = await downloadButton(page).isEnabled();
      const errors = await issueTexts(page);
      await numberInput(page, path).fill('');
      must(alert > 0 && !enabled, `${path} = ${value} is written to the preview with ${alert === 0 ? 'no error at the field' : 'an error at the field'}, ${errors.length} error(s) in the banner, and Download ${enabled ? 'enabled' : 'disabled'}`);
      return 'refused';
    });
  }
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 2. The relabelled switch and fields
// ---------------------------------------------------------------------------

async function group2() {
  let page = await openPage();
  await setAdvanced(page, true);

  await check('2.1', 'with DIA-NN the switch and its fields have their Carafe names, and the Carafe step\'s own fields are shown', async () => {
    must((await labelOf(page, 'use_carafe')) === 'Generate a library with Carafe', `the switch is labelled "${await labelOf(page, 'use_carafe')}"`);
    await select(page, 'carafe.source').selectOption('file');
    const library = await outline(page, 'library');
    for (const path of CARAFE_STEP_FIELDS) must(library.includes(path), `${path} is not shown with DIA-NN and Carafe on`);
    must((await labelOf(page, 'carafe.source')) === 'Carafe input source', `carafe.source: "${await labelOf(page, 'carafe.source')}"`);
    must((await labelOf(page, 'carafe.spectra_file')) === 'Carafe: single spectra file', `carafe.spectra_file: "${await labelOf(page, 'carafe.spectra_file')}"`);
    must((await labelOf(page, 'carafe.use_gpu')) === 'Carafe: use GPU', `carafe.use_gpu: "${await labelOf(page, 'carafe.use_gpu')}"`);
    must(library.includes('## Carafe input'), `no heading "Carafe input": ${library.join(' | ')}`);
    return library.join(' | ');
  });

  await check('2.2', 'with Osprey: "Tune Osprey\'s prediction on your files", heading "Osprey training files", "Training files" / "Training file" / "Training files directory" / "Training file matching"; the Carafe step\'s fields are gone', async () => {
    await setEngine(page, 'osprey');
    must((await labelOf(page, 'use_carafe')) === "Tune Osprey's prediction on your files", `the switch is labelled "${await labelOf(page, 'use_carafe')}"`);
    must((await labelOf(page, 'carafe.source')) === 'Training files', `carafe.source: "${await labelOf(page, 'carafe.source')}"`);
    must((await labelOf(page, 'carafe.spectra_file')) === 'Training file', `carafe.spectra_file: "${await labelOf(page, 'carafe.spectra_file')}"`);
    const withFile = await outline(page, 'library');
    must(
      same(withFile, ['spectral_library', 'use_carafe', '## Osprey training files', 'carafe.source', 'carafe.spectra_file', '## Osprey prediction', 'carafe.use_gpu']),
      `the Spectral library section (file): ${withFile.join(' | ')}`,
    );
    const sourceOptions = await select(page, 'carafe.source').locator('option:not([disabled])').evaluateAll((els) => els.map((e) => `${e.value}=${e.textContent}`));
    must(same(sourceOptions.map((o) => o.split('=')[0]), ['file', 'dir']), `the training file source offers ${sourceOptions.join(', ')}`);
    await select(page, 'carafe.source').selectOption('dir');
    must((await labelOf(page, 'carafe.spectra_dir')) === 'Training files directory', `carafe.spectra_dir: "${await labelOf(page, 'carafe.spectra_dir')}"`);
    must((await labelOf(page, 'carafe.spectra_files')) === 'Training file matching', `carafe.spectra_files: "${await labelOf(page, 'carafe.spectra_files')}"`);
    must((await labelOf(page, 'carafe.use_gpu')) === 'Osprey: use GPU for prediction', `carafe.use_gpu: "${await labelOf(page, 'carafe.use_gpu')}"`);
    const withDir = await outline(page, 'library');
    must(
      same(withDir, ['spectral_library', 'use_carafe', '## Osprey training files', 'carafe.source', 'carafe.spectra_dir', 'carafe.spectra_files', '## Osprey prediction', 'carafe.use_gpu']),
      `the Spectral library section (directory): ${withDir.join(' | ')}`,
    );
    const whole = await page.locator('#section-library').innerText();
    const carafeWords = whole.split('\n').filter((l) => /carafe/i.test(l));
    await nav(page, 'Spectral library').click();
    await page.waitForTimeout(500);
    await shot(page, '02-library-osprey-training-dir', { target: page.locator('#section-library') });
    info('2.2', `lines of the Spectral library section that still say "Carafe" with Osprey: ${carafeWords.length === 0 ? 'none' : carafeWords.map((l) => `"${l.slice(0, 160)}"`).join(' / ')}; source options: ${sourceOptions.join(', ')}`);
    return withDir.join(' | ');
  });

  await check('2.3', 'the DIA-NN fields a Carafe run shows are not shown for an Osprey run with the switch on (and are for EncyclopeDIA with Carafe)', async () => {
    const osprey = (await fieldsOnPage(page)).filter((p) => DIANN_FIELDS_OF_A_CARAFE_RUN.includes(p));
    must(osprey.length === 0, `with Osprey and the switch on: ${osprey.join(', ')}`);
    await setEngine(page, 'encyclopedia');
    const encyclopedia = (await fieldsOnPage(page)).filter((p) => DIANN_FIELDS_OF_A_CARAFE_RUN.includes(p));
    must(same(encyclopedia.sort(), [...DIANN_FIELDS_OF_A_CARAFE_RUN].sort()), `with EncyclopeDIA and Carafe on only these are shown: ${encyclopedia.join(', ')}`);
    await setEngine(page, 'osprey');
    return `hidden with Osprey: ${DIANN_FIELDS_OF_A_CARAFE_RUN.join(', ')}`;
  });

  await check('2.4', '"Osprey: use GPU for prediction" is shown whenever Osprey predicts (switch on or off, no library) and not with a library of the user\'s; with DIA-NN and Carafe off it is not shown', async () => {
    const seen = [];
    await setSwitch(page, 'use_carafe', true);
    await typeInto(page, 'spectral_library', '');
    must((await field(page, 'carafe.use_gpu').count()) === 1, 'not shown with the switch on');
    seen.push('switch on: shown');
    await setSwitch(page, 'use_carafe', false);
    must((await field(page, 'carafe.use_gpu').count()) === 1, 'not shown with the switch off and no library');
    must((await labelOf(page, 'carafe.use_gpu')) === 'Osprey: use GPU for prediction', `label with the switch off: "${await labelOf(page, 'carafe.use_gpu')}"`);
    const heading = (await outline(page, 'library')).filter((l) => l.startsWith('##'));
    must(same(heading, ['## Osprey prediction']), `headings with the switch off: ${heading.join(' | ')}`);
    seen.push('switch off, no library: shown');
    // Turned on without training files: it must be written (it applies).
    await setSwitch(page, 'carafe.use_gpu', true);
    await expectSettings(page, /^\s*carafe\.use_gpu = true$/m, 'carafe.use_gpu = true with the switch off');
    seen.push('turned on without training files: carafe.use_gpu = true is written');
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    await expect(field(page, 'carafe.use_gpu')).toHaveCount(0);
    await expectNoSettings(page, /use_gpu/, 'no carafe.use_gpu line with a library of the user\'s (nothing is predicted)');
    seen.push('with a library: hidden and not written');
    await typeInto(page, 'spectral_library', '');
    await expectSettings(page, /^\s*carafe\.use_gpu = true$/m, 'carafe.use_gpu = true again without the library');
    await setEngine(page, 'diann');
    await expect(field(page, 'carafe.use_gpu')).toHaveCount(0);
    await expectNoSettings(page, /use_gpu/, 'no carafe.use_gpu line with DIA-NN and Carafe off');
    seen.push('DIA-NN, Carafe off: hidden and not written');
    await setEngine(page, 'osprey');
    await setSwitch(page, 'carafe.use_gpu', false);
    return seen.join('; ');
  });
  await closePage(page);

  page = await openPage();
  await setAdvanced(page, true);
  await check('2.5', 'the comment above carafe.spectra_file in the preview: "Training file" with Osprey, "Carafe: single spectra file" with DIA-NN; the banner of the section names the training files', async () => {
    await makeOsprey(page);
    await setTrainingFile(page, '/train/sample_05.raw');
    await expectSettings(page, /spectra_file = '\/train\/sample_05\.raw'/, 'the training file in the preview');
    const commentAbove = async () => {
      const lines = (await previewText(page)).split('\n');
      const at = lines.findIndex((l) => /spectra_file = /.test(l));
      let start = at;
      while (start > 0 && lines[start - 1].trim().startsWith('//')) start--;
      return lines.slice(start, at).map((l) => l.trim().replace(/^\/\/ ?/, '')).join(' ');
    };
    const osprey = await commentAbove();
    must(/^Training file — A single \.raw or \.mzML file \(not Bruker data\)/.test(osprey), `with Osprey the comment is: ${osprey}`);
    must(!/Carafe/.test(osprey), `with Osprey the comment names Carafe: ${osprey}`);
    const gpu = (await previewText(page)).split('\n').filter((l) => /use GPU/.test(l)).map((l) => l.trim());
    must(gpu.length === 1 && /Osprey: use GPU for prediction —/.test(gpu[0]), `the comment of carafe.use_gpu with Osprey: ${gpu.join(' / ')}`);
    await shot(page, '02-preview-training-comment', { element: preview(page) });
    await setEngine(page, 'diann');
    const diann = await commentAbove();
    must(/^Carafe: single spectra file — A single \.mzML, \.raw, or Bruker \.d\.zip file/.test(diann), `with DIA-NN the comment is: ${diann}`);
    await setEngine(page, 'osprey');
    return `Osprey: "${osprey.slice(0, 90)}…"\n        DIA-NN: "${diann.slice(0, 90)}…"`;
  });

  await check('2.6', 'switching the engine away and back keeps the typed training file, in the field and in the preview', async () => {
    const seen = [];
    for (const engine of ['diann', 'encyclopedia', 'osprey', 'cascadia', 'osprey']) {
      await setEngine(page, engine);
      if (engine === 'cascadia') {
        seen.push(`${engine}: ${(await field(page, 'carafe.spectra_file').count()) === 1 ? 'field shown' : 'field not shown'}`);
        continue;
      }
      await expect(textInput(page, 'carafe.spectra_file')).toHaveValue('/train/sample_05.raw');
      await expect(toggle(page, 'use_carafe')).toHaveAttribute('aria-checked', 'true');
      await expectSettings(page, /spectra_file = '\/train\/sample_05\.raw'/, `the training file in the preview with ${engine}`);
      seen.push(`${engine}: "${await labelOf(page, 'carafe.spectra_file')}" = /train/sample_05.raw`);
    }
    return seen.join('; ');
  });

  await check('2.7', 'values typed into the Carafe step\'s fields with DIA-NN are not written with Osprey, and come back with DIA-NN', async () => {
    await setEngine(page, 'diann');
    await typeInto(page, 'carafe.peptide_results_file', '/carafe/report.tsv');
    await typeInto(page, 'carafe.carafe_fasta', '/carafe/carafe.fasta');
    await typeInto(page, 'carafe.diann_fasta', '/carafe/diann.fasta');
    await typeInto(page, 'carafe.cli_options', '-fdr 0.01 -cor 0.9');
    const words = ['peptide_results_file', 'carafe_fasta', 'diann_fasta', 'cli_options'];
    for (const w of words) await expectSettings(page, new RegExp(`${w} = `), `${w} with DIA-NN`);
    await setEngine(page, 'osprey');
    for (const path of CARAFE_STEP_FIELDS) await expect(field(page, path)).toHaveCount(0);
    for (const w of words) await expectNoSettings(page, new RegExp(`${w} = `), `${w} with Osprey`);
    await expectSettings(page, /spectra_file = '\/train\/sample_05\.raw'/, 'the training file with Osprey');
    const carafe = (await settings(page)).split('\n').map((l) => l.trim()).filter((l) => /^(carafe\.)?(spectra_|use_gpu|peptide|carafe_fasta|diann_fasta|cli_options)/.test(l));
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await setEngine(page, 'diann');
    for (const w of words) await expectSettings(page, new RegExp(`${w} = `), `${w} back with DIA-NN`);
    await setEngine(page, 'osprey');
    return `with Osprey the carafe lines are: ${carafe.join(' / ')}`;
  });
  await check('2.8', 'EXTRA: with Osprey the example in the empty Spectral library field is a library Osprey reads (not a .dlib, which the form itself refuses)', async () => {
    await setSwitch(page, 'use_carafe', false);
    await typeInto(page, 'spectral_library', '');
    const placeholder = await textInput(page, 'spectral_library').getAttribute('placeholder');
    const help = field(page, 'spectral_library').getByRole('button', { name: /^Help:/ });
    await help.click();
    const text = (await field(page, 'spectral_library').innerText()).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    must(/A spectral library for Osprey to search: a \.blib, a DIA-NN \.tsv library or a DIA-NN 2 \.parquet library/.test(text), `the help with Osprey: ${text.slice(0, 200)}`);
    await typeInto(page, 'spectral_library', placeholder ?? '');
    const refused = await errorWith(page, 'Osprey reads a .blib').count();
    await typeInto(page, 'spectral_library', '');
    must(refused === 0, `the placeholder of the field is "${placeholder}"; typed in as it stands, the form refuses it ("Osprey reads a .blib, a DIA-NN .tsv or a DIA-NN 2 .parquet library, not an EncyclopeDIA library (.dlib, .elib) …")`);
    return `placeholder "${placeholder}"`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 3. The rules
// ---------------------------------------------------------------------------

// One rule, through the UI: `fire` brings the form (Osprey, FASTA, spectra,
// tuning off) into the state, the banner must hold `text`, Download must be
// disabled for an error and enabled for a warning, a click on the issue must
// bring `target` into view (for an advanced-tier target the advanced options
// are turned off first and must open), the issue must go with `other` as the
// engine and come back with Osprey, and `fix` must clear it.
async function rule({ id, title, severity = 'error', text, target, advanced = false, fire, fix, other = 'diann', picture = null, after = null }) {
  const page = await openPage();
  await check(id, title, async () => {
    await makeOsprey(page);
    await expectIssueCount(page, 0);
    must((await (severity === 'error' ? errorWith : warningWith)(page, text).count()) === 0 || severity === 'warning', `"${text}" is in the banner before the state was made`);
    await fire(page);
    const issue = severity === 'error' ? errorWith(page, text) : warningWith(page, text);
    try {
      await expect(issue).toHaveCount(1, { timeout: 4000 });
    } catch {
      throw new Error(`no ${severity} with "${text}" in the banner. Errors: ${(await issueTexts(page)).map((t) => t.slice(0, 160)).join(' | ') || 'none'}. Warnings: ${(await warningTexts(page)).map((t) => t.slice(0, 160)).join(' | ') || 'none'}`);
    }
    const message = flat(await issue.first().innerText());
    if (severity === 'error') {
      await expect(downloadButton(page)).toBeDisabled();
    } else {
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
    }
    if (advanced) {
      await setAdvanced(page, false);
      await expect(field(page, target)).toHaveCount(0);
      await expect(issue, 'the issue stays while its field is not shown').toHaveCount(1);
    }
    const reach = await clickReaches(page, issue, target);
    if (advanced) await expect(advancedToggle(page), 'the click turns the advanced options on').toHaveAttribute('aria-checked', 'true');
    must(reach.covered <= reach.fieldHeight / 2, `after the click the banner covers ${reach.covered} of the ${reach.fieldHeight} px of ${target}`);
    if (picture) await shot(page, picture);
    // Silent with another engine, and back.
    await setEngine(page, other);
    await expect(page.locator('div.sticky.top-0.z-10 ul li button').filter({ hasText: text }), `silent with ${other}`).toHaveCount(0);
    await setEngine(page, 'osprey');
    await expect(issue, 'back with Osprey').toHaveCount(1);
    await fix(page);
    await expect(issue, 'gone after the fix').toHaveCount(0);
    if (severity === 'error') {
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
    }
    const more = after ? await after(page) : '';
    return `${severity}: ${message.slice(0, 230)}${message.length > 230 ? '…' : ''}\n        click: ${target} in view${advanced ? ', advanced options opened' : ''}, ${reach.covered} of ${reach.fieldHeight} px under the banner; silent with ${other}; cleared by the fix${more ? `\n        ${more}` : ''}`;
  });
  await closePage(page);
}

async function group3() {
  // --- osprey-search-params-options -------------------------------------
  await rule({
    id: '3.1',
    title: 'osprey-search-params-options: --threads 4 in the Osprey search parameters',
    text: 'The Osprey search parameters hold options that cannot be set there',
    target: SEARCH,
    advanced: true,
    fire: (p) => typeAdvanced(p, SEARCH, '--threads 4'),
    fix: (p) => typeAdvanced(p, SEARCH, ''),
    picture: '03-search-params-threads',
  });
  {
    const page = await openPage();
    await check('3.1b', 'osprey-search-params-options: each kind of misplaced option gets its own advice (own field, the workflow\'s, library, modification, tuning), also as --name=value and with an underscore', async () => {
      await makeOsprey(page);
      const seen = [];
      for (const [value, pattern] of [
        ['--run-fdr 0.05', /--run-fdr: use the field of that setting instead\./],
        ['--resolution hram --fdr-level both', /--resolution, --fdr-level: use the field of those settings instead\./],
        ['--keep-scores-parquet', /--keep-scores-parquet: the workflow passes it itself, or it would break the hand-off/],
        ['--demux', /--demux: the workflow passes it itself.*To demultiplex overlapping windows, use msconvert\./],
        ['--miss-c 2', /--miss-c: put it in the Osprey library prediction options\./],
        ['--var-mod 2', /--var-mod: use the Modifications section\./],
        ['--cor 0.8', /--cor: put it in the Osprey tuning options\./],
        ['--run_fdr=0.05', /--run-fdr: use the field of that setting instead\./],
        ['-i x.mzML', /-i: the workflow passes it itself/],
      ]) {
        await typeAdvanced(page, SEARCH, value);
        const issue = errorWith(page, 'The Osprey search parameters hold options that cannot be set there');
        await expect(issue, `an error for "${value}"`).toHaveCount(1);
        const message = flat(await issue.innerText());
        must(pattern.test(message), `for "${value}" the message is: ${message}`);
        await expectIssueCount(page, 1);
        seen.push(value);
      }
      for (const value of ['--protein-boost off', '--decoys-in-library', '--verbose --no-prefilter', '--fdrbench x --protein-bonus 0.5', '--decoys_in_library', '--feature-set=full']) {
        await typeAdvanced(page, SEARCH, value);
        await expectIssueCount(page, 0);
      }
      return `refused: ${seen.join(' | ')}; allowed: --protein-boost off, --decoys-in-library, --verbose --no-prefilter, …`;
    });
    await closePage(page);
  }

  // --- osprey-library-params-options ------------------------------------
  await rule({
    id: '3.2',
    title: 'osprey-library-params-options: --device gpu in the Osprey library prediction options',
    text: '--device cannot be set in the Osprey library prediction options',
    target: LIBRARY,
    advanced: true,
    fire: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1 --device gpu'),
    fix: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1'),
  });

  // --- osprey-training-params-options -----------------------------------
  await rule({
    id: '3.3',
    title: 'osprey-training-params-options: --miss-c 1 in the Osprey tuning options',
    text: '--miss-c cannot be set in the Osprey tuning options',
    target: TRAINING,
    advanced: true,
    fire: (p) => typeAdvanced(p, TRAINING, '--cor 0.8 --miss-c 1'),
    fix: (p) => typeAdvanced(p, TRAINING, '--cor 0.8'),
  });

  // --- osprey-option-syntax ---------------------------------------------
  await rule({
    id: '3.4',
    title: 'osprey-option-syntax: a misspelled option (--no-prefliter) in the Osprey search parameters',
    text: '--no-prefliter is not an Osprey option that can be set there',
    target: SEARCH,
    advanced: true,
    fire: (p) => typeAdvanced(p, SEARCH, '--no-prefliter'),
    fix: (p) => typeAdvanced(p, SEARCH, '--no-prefilter'),
  });
  await rule({
    id: '3.4b',
    title: 'osprey-option-syntax: a word that belongs to no option (max-length) in the Osprey library prediction options',
    text: 'max-length belongs to no option',
    target: LIBRARY,
    advanced: true,
    fire: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1 --miss-c 1 max-length 25'),
    fix: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1 --miss-c 1 --max-length 25'),
  });
  await rule({
    id: '3.4c',
    title: 'osprey-option-syntax: an option without its value (--cor) in the Osprey tuning options',
    text: 'Osprey tuning options: --cor has no value',
    target: TRAINING,
    advanced: true,
    fire: (p) => typeAdvanced(p, TRAINING, '--cor'),
    fix: (p) => typeAdvanced(p, TRAINING, '--cor 0.9'),
  });

  // --- osprey-no-empirical-library --------------------------------------
  await rule({
    id: '3.5',
    title: 'osprey-no-empirical-library: empirical-library spectra are set',
    text: 'Osprey has no empirical-library search',
    target: 'chromatogram_library_spectra_dir',
    fire: (p) => typeInto(p, 'chromatogram_library_spectra_dir', '/data/narrow'),
    fix: (p) => typeInto(p, 'chromatogram_library_spectra_dir', ''),
    picture: '03-empirical-library',
  });

  // --- osprey-library-format --------------------------------------------
  await rule({
    id: '3.6',
    title: 'osprey-library-format: a .dlib spectral library',
    text: 'Osprey reads a .blib, a DIA-NN .tsv or a DIA-NN 2 .parquet library',
    target: 'spectral_library',
    fire: (p) => typeInto(p, 'spectral_library', '/lib/mine.dlib'),
    fix: (p) => typeInto(p, 'spectral_library', '/lib/mine.blib'),
    after: async (p) => {
      const seen = [];
      for (const [name, refused] of [['/lib/a.elib', true], ['/lib/a.speclib', true], ['/lib/a.tsv', false], ['/lib/a.parquet', false], ['/lib/a.BLIB', true], ['/lib/a.blib', false]]) {
        await typeInto(p, 'spectral_library', name);
        await expect(errorWith(p, 'Osprey reads a .blib'), `${name}`).toHaveCount(refused ? 1 : 0);
        seen.push(`${name.slice(5)} ${refused ? 'refused' : 'allowed'}`);
      }
      return seen.join(', ');
    },
  });

  // --- osprey-fasta-name ------------------------------------------------
  await rule({
    id: '3.7',
    title: 'osprey-fasta-name: a FASTA named .faa while Osprey predicts',
    text: 'Osprey predicts a library only from a FASTA whose name ends in .fasta or .fa',
    target: 'fasta',
    fire: (p) => typeInto(p, 'fasta', '/db/human.faa'),
    fix: (p) => typeInto(p, 'fasta', '/db/human.fa'),
    after: async (p) => {
      const seen = [];
      for (const [name, refused] of [['/db/h.fasta.gz', true], ['/db/h.FASTA', false], ['/db/h.Fa', false], ['/db/h.fas', true]]) {
        await typeInto(p, 'fasta', name);
        await expect(errorWith(p, 'Osprey predicts a library only from a FASTA'), name).toHaveCount(refused ? 1 : 0);
        seen.push(`${name.slice(4)} ${refused ? 'refused' : 'allowed'}`);
      }
      // With a library of the user's nothing is predicted: any name goes.
      await typeInto(p, 'fasta', '/db/h.faa');
      await typeInto(p, 'spectral_library', '/lib/a.blib');
      await expect(errorWith(p, 'Osprey predicts a library only from a FASTA')).toHaveCount(0);
      seen.push('h.faa with a library of the user\'s allowed');
      return seen.join(', ');
    },
  });

  // --- osprey-fragment-tolerance-unit -----------------------------------
  await rule({
    id: '3.8',
    title: 'osprey-fragment-tolerance-unit: a fragment tolerance without its unit',
    text: 'Set the Osprey fragment tolerance and its unit together, or neither: the unit is missing',
    target: 'osprey.fragment_unit',
    fire: (p) => numberInput(p, 'osprey.fragment_tolerance').fill('20'),
    fix: (p) => select(p, 'osprey.fragment_unit').selectOption('ppm'),
    picture: '03-fragment-tolerance-unit',
  });
  {
    const page = await openPage();
    await makeOsprey(page);
    await check('3.8b', 'osprey-fragment-tolerance-unit: a unit without the tolerance; the click goes to the tolerance; typing a tolerance clears it', async () => {
      await select(page, 'osprey.fragment_unit').selectOption('mz');
      const issue = errorWith(page, 'the tolerance is missing');
      await expect(issue).toHaveCount(1);
      await expect(downloadButton(page)).toBeDisabled();
      const reach = await clickReaches(page, issue, 'osprey.fragment_tolerance');
      await numberInput(page, 'osprey.fragment_tolerance').fill('0.5');
      await expect(issue).toHaveCount(0);
      await expect(downloadButton(page)).toBeEnabled();
      await numberInput(page, 'osprey.fragment_tolerance').fill('');
      await expect(issue).toHaveCount(1);
      return `the field is reached (${reach.covered} px under the banner); 0.5 clears the error`;
    });
    await check('3.8c', 'EXTRA: the other way out the message offers ("or neither") can be taken in the form: the unit can be set back to "not set"', async () => {
      const options = await select(page, 'osprey.fragment_unit').locator('option').evaluateAll((els) => els.map((e) => ({ value: e.value, disabled: e.disabled })));
      const empty = options.find((o) => o.value === '' && !o.disabled);
      must(empty !== undefined, `the unit select offers only ${options.map((o) => `"${o.value}"`).join(', ')}: once a unit is chosen there is no way back to "not set" in the form, so the error can only be cleared by typing a tolerance (or with Reset, or Edit in the preview)`);
      await select(page, 'osprey.fragment_unit').selectOption('');
      await expectIssueCount(page, 0);
      return 'the select has an empty option';
    });
    await closePage(page);
  }

  // --- osprey-training-and-library --------------------------------------
  await rule({
    id: '3.9',
    title: 'osprey-training-and-library: training files and a spectral library of the user\'s',
    text: 'training files and a spectral library of your own cannot be combined',
    target: 'use_carafe',
    fire: async (p) => {
      await setTrainingFile(p, '/train/a.raw');
      await typeInto(p, 'spectral_library', '/lib/mine.blib');
    },
    fix: (p) => setSwitch(p, 'use_carafe', false),
    picture: '03-training-and-library',
    after: async (p) => {
      // The other fix: keep the tuning, clear the library.
      await setSwitch(p, 'use_carafe', true);
      await expect(errorWith(p, 'cannot be combined')).toHaveCount(1);
      await typeInto(p, 'spectral_library', '');
      await expect(errorWith(p, 'cannot be combined')).toHaveCount(0);
      // And with a training directory.
      await select(p, 'carafe.source').selectOption('dir');
      await typeInto(p, 'carafe.spectra_dir', '/train');
      await typeInto(p, 'spectral_library', '/lib/mine.blib');
      await expect(errorWith(p, 'cannot be combined')).toHaveCount(1);
      return 'also cleared by emptying the library; also fires with a training directory';
    },
  });

  // --- osprey-training-file-type ----------------------------------------
  await rule({
    id: '3.10',
    title: 'osprey-training-file-type: a Bruker .d.zip training file',
    text: 'The Osprey training file must be a .raw or .mzML file',
    target: 'carafe.spectra_file',
    fire: (p) => setTrainingFile(p, '/train/a.d.zip'),
    fix: (p) => typeInto(p, 'carafe.spectra_file', '/train/a.mzML'),
    after: async (p) => {
      const seen = [];
      // The workflow compares the ending as written: .raw and .mzML only.
      for (const [name, refused] of [['/t/a.raw', false], ['/t/a.RAW', true], ['/t/a.mzml', true], ['/t/a.d', true], ['https://panoramaweb.org/_webdav/x/%40files/a.raw', false]]) {
        await typeInto(p, 'carafe.spectra_file', name);
        await expect(errorWith(p, 'The Osprey training file must be'), name).toHaveCount(refused ? 1 : 0);
        seen.push(`${name.length > 20 ? 'a Panorama URL .raw' : name.slice(3)} ${refused ? 'refused' : 'allowed'}`);
      }
      return seen.join(', ');
    },
  });

  // --- warnings ---------------------------------------------------------
  await rule({
    id: '3.11',
    title: 'osprey-instrument-assumed (warning): Osprey predicts without training files and without --ms-instrument and --nce',
    severity: 'warning',
    text: 'Osprey will predict the library for an Orbitrap Eclipse and a collision energy of NCE 27',
    target: 'use_carafe',
    fire: async () => {},
    fix: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1 --miss-c 1 --ms-instrument Astral --nce 25'),
    picture: '03-warning-instrument-assumed',
    after: async (p) => {
      await typeAdvanced(p, LIBRARY, '--enzyme 1 --nce 25');
      await expect(warningWith(p, 'Osprey will predict the library for an Orbitrap Eclipse, which may not be yours')).toHaveCount(1);
      await typeAdvanced(p, LIBRARY, '--enzyme 1 --ms-instrument=Astral');
      await expect(warningWith(p, 'Osprey will predict the library for a collision energy of NCE 27, which may not be yours')).toHaveCount(1);
      await typeAdvanced(p, LIBRARY, '');
      await expect(warningWith(p, 'an Orbitrap Eclipse and a collision energy of NCE 27')).toHaveCount(1);
      // The recommended fix: a training file.
      await setTrainingFile(p, '/train/a.raw');
      await expect(warningWith(p, 'Osprey will predict the library for')).toHaveCount(0);
      await setSwitch(p, 'use_carafe', false);
      // Nothing is predicted with a library of the user's.
      await typeInto(p, 'spectral_library', '/lib/a.blib');
      await expect(warningWith(p, 'Osprey will predict the library for')).toHaveCount(0);
      return 'names only what is missing (--nce alone, --ms-instrument alone); gone with a training file and with a library of the user\'s';
    },
  });
  await rule({
    id: '3.12',
    title: 'osprey-library-without-decoys (warning): a library of the user\'s without --decoys-in-library',
    severity: 'warning',
    text: 'Osprey will make the decoys for your spectral library itself',
    target: 'spectral_library',
    fire: (p) => typeInto(p, 'spectral_library', '/lib/mine.blib'),
    fix: (p) => typeAdvanced(p, SEARCH, '--decoys-in-library'),
    picture: '03-warning-decoys',
  });
  await rule({
    id: '3.13',
    title: 'osprey-memory-cap (warning): the default memory cap of 12.GB',
    severity: 'warning',
    text: "The memory cap is 12.GB per task, and Osprey's scoring steps ask for at least 16 GB",
    target: 'max_memory',
    advanced: true,
    fire: async () => {},
    fix: (p) => typeAdvanced(p, 'max_memory', '16.GB'),
    picture: '03-warning-memory-cap',
    after: async (p) => {
      const seen = [];
      for (const [value, warned] of [['15.GB', true], ['16 GB', false], ['32.GB', false], ['8000.MB', true], ['16384 MB', false]]) {
        await typeAdvanced(p, 'max_memory', value);
        await expect(warningWith(p, 'The memory cap is'), `max_memory "${value}"`).toHaveCount(warned ? 1 : 0);
        seen.push(`"${value}" ${warned ? 'warned' : 'silent'}`);
      }
      return seen.join(', ');
    },
  });
  {
    const page = await openPage();
    await check('3.13b', 'EXTRA: "Maximum memory per task" typed into and emptied again: the profile of the preview has a memory cap again (the default 12.GB), and the Osprey warning about it is back', async () => {
      await makeOsprey(page);
      await typeAdvanced(page, 'max_memory', '32.GB');
      await expect(warningWith(page, 'The memory cap is')).toHaveCount(0);
      await typeAdvanced(page, 'max_memory', '');
      await page.waitForTimeout(300);
      const line = (await previewText(page)).split('\n').find((l) => /process\.resourceLimits\s*=/.test(l))?.trim();
      const warned = await warningWith(page, 'The memory cap is').count();
      const errors = await issueTexts(page);
      const enabled = await downloadButton(page).isEnabled();
      must(
        /memory: '12\.GB'/.test(line ?? '') && warned === 1,
        `after the field was emptied the preview writes "${line}", the banner has ${warned} memory warning(s) and ${errors.length} error(s), and Download is ${enabled ? 'enabled' : 'disabled'}`,
      );
      return line;
    });
    // The profile of the file is built from these three fields. An empty
    // memory or time string there stops Nextflow at the first task ("Not a
    // valid FileSize value: ''"; tried by hand in a one-process workflow on
    // 2026-12-27: the stub runs of --proof cannot show it, because their
    // ci.config replaces process.resourceLimits).
    await check('3.13c', 'EXTRA: "Maximum walltime per task" typed into and emptied again: the profile has the default 240.h again', async () => {
      await typeAdvanced(page, 'max_memory', '16.GB');
      await typeInto(page, 'max_time', '48.h');
      await expectSettings(page, /time: '48\.h'/, 'the typed walltime in the profile');
      await typeInto(page, 'max_time', '');
      await page.waitForTimeout(300);
      const line = (await previewText(page)).split('\n').find((l) => /process\.resourceLimits\s*=/.test(l))?.trim();
      const enabled = await downloadButton(page).isEnabled();
      must(/memory: '16\.GB', time: '240\.h'/.test(line ?? ''), `after the field was emptied the preview writes "${line}", and Download is ${enabled ? 'enabled' : 'disabled'}`);
      return line;
    });
    await closePage(page);
  }
  {
    const page = await openPage();
    await check('3.13d', 'EXTRA: "Maximum CPUs per task" typed into and emptied again: the page is still there and the profile has the default 8 again', async () => {
      await makeOsprey(page);
      await setAdvanced(page, true);
      await numberInput(page, 'max_cpus').fill('4');
      await expectSettings(page, /cpus: 4,/, 'the typed number of CPUs in the profile');
      const before = browserErrors.length;
      await numberInput(page, 'max_cpus').fill('');
      await page.waitForTimeout(500);
      const left = await page.evaluate(() => document.getElementById('root')?.children.length ?? 0);
      if (left === 0) {
        await shot(page, '03-max-cpus-emptied-blank-page');
        const thrown = browserErrors.slice(before).find((e) => /pageerror/.test(e)) ?? '(no exception recorded)';
        await page.reload({ waitUntil: 'networkidle' });
        const back = await page.getByRole('button', { name: 'Load config…' }).count();
        throw new Error(`the whole page went blank (the application's root element is empty) when the number was deleted: ${thrown.replace(/^\[[^\]]*\] /, '')}. After a reload the page is ${back === 1 ? 'back' : 'still blank'}`);
      }
      const line = (await previewText(page)).split('\n').find((l) => /process\.resourceLimits\s*=/.test(l))?.trim();
      must(/cpus: 8,/.test(line ?? ''), `after the field was emptied the preview writes "${line}"`);
      return line;
    });
    await closePage(page);
  }
  await rule({
    id: '3.14',
    title: 'osprey-instrument-with-training (warning): --nce in the library prediction options with training files',
    severity: 'warning',
    text: 'With training files, --nce applies only to the library the training files are searched with',
    target: LIBRARY,
    advanced: true,
    fire: async (p) => {
      await setTrainingFile(p, '/train/a.raw');
      await typeAdvanced(p, LIBRARY, '--enzyme 1 --nce 30');
    },
    fix: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1'),
    after: async (p) => {
      await typeAdvanced(p, LIBRARY, '--enzyme 1 --ms-instrument Astral');
      await expect(warningWith(p, 'With training files, --ms-instrument is used in place of the instrument Osprey reads from the training files')).toHaveCount(1);
      await typeAdvanced(p, LIBRARY, '--nce 30 --ms-instrument Astral');
      await expect(warningWith(p, 'Remove them from the Osprey library prediction options')).toHaveCount(1);
      await setSwitch(p, 'use_carafe', false);
      await expect(warningWith(p, 'With training files')).toHaveCount(0);
      return '--ms-instrument alone and both together are named; silent without training files';
    },
  });

  // --- osprey-library-params-modification-options (modificationRules.ts) -
  await rule({
    id: '3.15',
    title: 'osprey-library-params-modification-options: --fix-mod and --var_mod=2 in the Osprey library prediction options',
    text: '--fix-mod, --var-mod cannot be set in the Osprey library prediction options',
    target: LIBRARY,
    advanced: true,
    fire: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1 --fix-mod 1 --var_mod=2'),
    fix: (p) => typeAdvanced(p, LIBRARY, '--enzyme 1'),
    after: async (p) => {
      // In every Osprey search, also with a library of the user's.
      await typeInto(p, 'spectral_library', '/lib/a.blib');
      await typeAdvanced(p, LIBRARY, '--max-var 2');
      await expect(errorWith(p, '--max-var cannot be set in the Osprey library prediction options')).toHaveCount(1);
      await expectIssueCount(p, 1);
      return 'fires with a library of the user\'s too, and is the only error then (the syntax rule does not call the option unknown as well)';
    },
  });

  // --- the changed rules of crossFieldRules.ts --------------------------
  {
    let page = await openPage();
    await check('3.16', 'fasta-required-when-searching: Osprey without a FASTA, with and without a library; the click goes to the FASTA; silent with Cascadia', async () => {
      await setEngine(page, 'osprey');
      await setSwitch(page, 'use_carafe', false);
      await typeInto(page, 'quant_spectra_dir', '/data/wide');
      const issue = errorWith(page, 'A background FASTA is required for DIA-NN, EncyclopeDIA and Osprey.');
      await expect(issue).toHaveCount(1);
      await expect(downloadButton(page)).toBeDisabled();
      await typeInto(page, 'spectral_library', '/lib/mine.blib');
      await expect(issue, 'still required with a library of the user\'s').toHaveCount(1);
      await nav(page, 'Modifications').click();
      await page.waitForTimeout(500);
      await issue.click();
      await expect.poll(() => inViewport(page, field(page, 'fasta'))).toBe(true);
      const required = await field(page, 'fasta').locator('label').first().innerText();
      must(/\*/.test(required), `the FASTA label has no required mark with Osprey: "${required}"`);
      await setEngine(page, 'cascadia');
      await expect(page.locator('div.sticky.top-0.z-10 ul li button').filter({ hasText: 'A background FASTA is required' })).toHaveCount(0);
      await setEngine(page, 'osprey');
      await typeInto(page, 'fasta', '/db/human.fasta');
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      return 'required with Osprey whether or not a library is given; the label has its asterisk';
    });
    await closePage(page);

    page = await openPage();
    await check('3.17', 'batch-mode-engine: named batches are allowed with Osprey, refused with EncyclopeDIA and Cascadia with a message that names Osprey', async () => {
      await makeOsprey(page);
      await field(page, 'quant_spectra_dir').getByRole('radio', { name: 'Named batches' }).check();
      await field(page, 'quant_spectra_dir').getByLabel('Batch 1 name').fill('Plate1');
      await field(page, 'quant_spectra_dir').getByLabel('Batch 1 path').fill('/data/plate1');
      await field(page, 'quant_spectra_dir').getByRole('button', { name: '+ Add batch' }).click();
      await field(page, 'quant_spectra_dir').getByLabel('Batch 2 name').fill('Plate2');
      await field(page, 'quant_spectra_dir').getByLabel('Batch 2 path').fill('/data/plate2');
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      await expectSettings(page, /'Plate1': '\/data\/plate1'/, 'the batch map in the preview');
      const seen = [];
      for (const engine of ['encyclopedia', 'cascadia']) {
        await setEngine(page, engine);
        const issue = errorWith(page, 'Batch-map quant input requires the DIA-NN or the Osprey search engine.');
        await expect(issue, engine).toHaveCount(1);
        await expect(downloadButton(page)).toBeDisabled();
        seen.push(engine);
      }
      await setEngine(page, 'osprey');
      await expectIssueCount(page, 0);
      return `Osprey: no error; ${seen.join(' and ')}: "Batch-map quant input requires the DIA-NN or the Osprey search engine."`;
    });
    await closePage(page);

    page = await openPage();
    await check('3.18', 'vendor-raw-engine and vendor-raw-demultiplex: vendor RAW is allowed with Osprey once demultiplexing is off; EncyclopeDIA is told to switch to "DIA-NN or Osprey"', async () => {
      await makeOsprey(page);
      await setAdvanced(page, true);
      await setSwitch(page, 'use_vendor_raw', true);
      const demux = errorWith(page, 'Demultiplexing requires msconvert, but reading vendor RAW directly skips it');
      await expect(demux, 'vendor RAW with the default demultiplexing is refused with Osprey as well').toHaveCount(1);
      await expect(downloadButton(page)).toBeDisabled();
      await setSwitch(page, 'msconvert.do_demultiplex', false);
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      await expectSettings(page, /use_vendor_raw = true/, 'use_vendor_raw in the preview');
      await setEngine(page, 'encyclopedia');
      const issue = errorWith(page, 'switch the search engine to DIA-NN or Osprey');
      await expect(issue).toHaveCount(1);
      const message = flat(await issue.innerText());
      await setEngine(page, 'osprey');
      await expectIssueCount(page, 0);
      return message;
    });
    await closePage(page);

    page = await openPage();
    await check('3.19', 'carafe-source-required and carafe-input-matches-source: their Osprey wording, the click, the fix; the Carafe wording with DIA-NN', async () => {
      await makeOsprey(page, { tuning: true });
      const source = errorWith(page, 'Pick the training files Osprey tunes its prediction on (a file or a directory), or turn the tuning off.');
      await expect(source).toHaveCount(1);
      await expectIssueCount(page, 1);
      await expect(downloadButton(page)).toBeDisabled();
      const reach = await clickReaches(page, source, 'use_carafe');
      await setEngine(page, 'diann');
      await expect(errorWith(page, 'Pick a Carafe input source (file, dir, PDC files, or PDC sample).')).toHaveCount(1);
      await expect(source).toHaveCount(0);
      await setEngine(page, 'osprey');
      await select(page, 'carafe.source').selectOption('file');
      const file = errorWith(page, 'The Osprey training file is required.');
      await expect(file).toHaveCount(1);
      await clickReaches(page, file, 'carafe.source');
      await setEngine(page, 'diann');
      await expect(errorWith(page, 'Carafe input file is required.')).toHaveCount(1);
      await setEngine(page, 'osprey');
      await select(page, 'carafe.source').selectOption('dir');
      const dir = errorWith(page, 'The Osprey training files directory is required.');
      await expect(dir).toHaveCount(1);
      await setEngine(page, 'diann');
      await expect(errorWith(page, 'Carafe input directory is required.')).toHaveCount(1);
      await setEngine(page, 'osprey');
      await typeInto(page, 'carafe.spectra_dir', '/train');
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      // The other fix the first message names.
      await select(page, 'carafe.source').selectOption('file');
      await typeInto(page, 'carafe.spectra_file', '');
      await expect(file).toHaveCount(1);
      await setSwitch(page, 'use_carafe', false);
      await expectIssueCount(page, 0);
      return `three Osprey messages, three Carafe messages with DIA-NN; use_carafe reached (${reach.covered} px under the banner)`;
    });
    await closePage(page);

    page = await openPage();
    await check('3.20', 'pdc-forces-diann: Osprey in PDC mode is refused', async () => {
      await setEngine(page, 'osprey');
      await page.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio').nth(1).click();
      await expect(page.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio').nth(1)).toHaveAttribute('aria-checked', 'true');
      const value = await select(page, 'search_engine').inputValue().catch(() => '(no engine select)');
      const issue = errorWith(page, 'PDC mode requires the DIA-NN search engine.');
      if (value === 'osprey') {
        await expect(issue).toHaveCount(1);
        await expect(downloadButton(page)).toBeDisabled();
        await setEngine(page, 'diann');
        await expect(issue).toHaveCount(0);
        return 'the engine stays osprey after the switch to PDC mode and the banner refuses it; DIA-NN clears the error';
      }
      await expect(issue).toHaveCount(0);
      await expectSettings(page, /search_engine = 'diann'/, 'the engine of the preview in PDC mode');
      return `after the switch to PDC mode the engine is ${value}`;
    });
    await closePage(page);

    page = await openPage();
    await check('3.21', 'no Osprey rule fires with DIA-NN, EncyclopeDIA or Cascadia for a form that holds every Osprey trigger at once', async () => {
      await makeOsprey(page);
      await setAdvanced(page, true);
      await typeInto(page, SEARCH, '--threads 4 --no-prefliter');
      await typeInto(page, LIBRARY, '--device gpu --fix-mod 1 stray');
      await typeInto(page, TRAINING, '--miss-c 1 --cor');
      await numberInput(page, 'osprey.fragment_tolerance').fill('20');
      await typeInto(page, 'fasta', '/db/human.faa');
      await setTrainingFile(page, '/train/a.d.zip');
      await typeInto(page, 'spectral_library', '/lib/mine.tsv');
      const osprey = await issueTexts(page);
      must(osprey.length >= 6, `with Osprey only ${osprey.length} errors: ${osprey.map((t) => t.slice(0, 80)).join(' | ')}`);
      const seen = [`Osprey: ${osprey.length} errors`];
      for (const engine of ['diann', 'encyclopedia', 'cascadia']) {
        await setEngine(page, engine);
        await page.waitForTimeout(200);
        const all = [...(await issueTexts(page)), ...(await warningTexts(page))];
        const named = all.filter((t) => /osprey/i.test(t));
        must(named.length === 0, `with ${engine} the banner names Osprey: ${named.map((t) => t.slice(0, 200)).join(' | ')}`);
        seen.push(`${engine}: ${all.length} issue(s), none of Osprey`);
      }
      return seen.join('; ');
    });
    await closePage(page);

    page = await openPage();
    await check('3.22', 'under "msconvert only" the Osprey rules are silent, as the workflow\'s checks are', async () => {
      await makeOsprey(page);
      await setAdvanced(page, true);
      await typeInto(page, SEARCH, '--threads 4');
      await numberInput(page, 'osprey.fragment_tolerance').fill('20');
      await typeInto(page, 'spectral_library', '/lib/mine.dlib');
      await expect(issues(page)).toHaveCount(3);
      await setSwitch(page, 'msconvert_only', true);
      const all = [...(await issueTexts(page)), ...(await warningTexts(page))];
      const named = all.filter((t) => /osprey/i.test(t));
      must(named.length === 0, `with msconvert_only the banner still has: ${named.map((t) => t.slice(0, 160)).join(' | ')}`);
      return `msconvert_only: ${all.length} issue(s), none of Osprey`;
    });
    await closePage(page);
  }
}

// ---------------------------------------------------------------------------
// 12. Modifications with Osprey
// ---------------------------------------------------------------------------

async function group12() {
  const page = await openPage();
  await makeOsprey(page);
  const greyRows = async () => {
    const labels = await field(page, VARIABLE).getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const grey = [];
    for (const entry of labels) if (await isGrey(page, entry)) grey.push(entry);
    return { labels, grey };
  };

  await check('12.1', 'with Osprey predicting (tuning off or on) the picker greys out exactly the six methyl rows, and its note names Osprey', async () => {
    const off = await greyRows();
    must(off.labels.length === 18, `${off.labels.length} variable checkboxes`);
    must(same([...off.grey].sort(), [...METHYL_ROWS].sort()), `grey with the tuning off: ${off.grey.join(', ')}`);
    const noteOff = await variableNote(page).innerText();
    must(/Osprey/.test(noteOff), `the note with the tuning off: ${noteOff}`);
    await setTrainingFile(page, '/train/a.raw');
    const on = await greyRows();
    must(same([...on.grey].sort(), [...METHYL_ROWS].sort()), `grey with the tuning on: ${on.grey.join(', ')}`);
    const noteOn = await variableNote(page).innerText();
    must(/Osprey/.test(noteOn) && !/Carafe|DIA-NN/.test(noteOn), `the note with the tuning on: ${noteOn}`);
    const title = await boxLabel(page, VARIABLE, 'Methyl@K').getAttribute('title');
    must(/Osprey/.test(title ?? ''), `the reason on the greyed row (title): ${title}`);
    await nav(page, 'Modifications').click();
    await page.waitForTimeout(500);
    await shot(page, '12-picker-osprey-predicting', { target: page.locator('#section-modifications') });
    await setSwitch(page, 'use_carafe', false);
    return `grey: ${off.grey.join(', ')}\n        note: ${noteOff.replace(/\s+/g, ' ')}`;
  });

  await check('12.2', 'with a library of the user\'s nothing is greyed, also not the two rows a .blib cannot be searched with by DIA-NN', async () => {
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    const { grey } = await greyRows();
    must(grey.length === 0, `grey with a .blib library: ${grey.join(', ')}`);
    const note = (await variableNote(page).innerText()).replace(/\s+/g, ' ');
    await typeInto(page, 'spectral_library', '');
    return `note: ${note}`;
  });

  await check('12.3', 'Methyl K with Osprey predicting: the error names Osprey\'s library predictor, Download is disabled, a library of the user\'s clears it', async () => {
    await box(page, VARIABLE, 'Methyl@K').check();
    const issue = errorWith(page, "Osprey's library predictor cannot do Methyl@K");
    await expect(issue).toHaveCount(1);
    await expect(downloadButton(page)).toBeDisabled();
    const message = flat(await issue.innerText());
    const reach = await clickReaches(page, issue, VARIABLE);
    await setEngine(page, 'encyclopedia');
    await expect(errorWith(page, "Osprey's library predictor")).toHaveCount(0);
    await setEngine(page, 'osprey');
    await expect(issue).toHaveCount(1);
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    await expectIssueCount(page, 0);
    await box(page, VARIABLE, 'Trimethyl@R').check();
    await box(page, VARIABLE, 'Glu->pyro-Glu@N-term:E').check();
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    await typeInto(page, 'spectral_library', '');
    await expect(errorWith(page, "Osprey's library predictor cannot do")).toHaveCount(1);
    await box(page, VARIABLE, 'Methyl@K').uncheck();
    await box(page, VARIABLE, 'Trimethyl@R').uncheck();
    await expectIssueCount(page, 0);
    return `${message.slice(0, 220)}\n        picker reached (${reach.covered} px under the banner); with a .blib of the user's Methyl@K, Trimethyl@R and Glu->pyro-Glu@N-term:E give no error`;
  });

  await check('12.4', 'every modification Osprey predicts can be ticked without an error; DIA-NN site scoring is not shown and its warning does not appear', async () => {
    const rows = (await greyRows()).labels.filter((l) => !METHYL_ROWS.includes(l) && l !== 'Carbamidomethyl@C');
    for (const entry of rows) await box(page, VARIABLE, entry).check();
    await expectIssueCount(page, 0);
    await expect(field(page, 'diann.site_scoring')).toHaveCount(0);
    const warned = await warningTexts(page);
    must(!warned.some((w) => /site scoring/i.test(w)), `a site scoring warning with Osprey: ${warned.join(' | ')}`);
    const line = (await settingLines(page, 'variable = '))[0];
    await expect(downloadButton(page)).toBeEnabled();
    return line;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 4. The workflow's own Osprey test configs, loaded into the form
// ---------------------------------------------------------------------------

// The statements of a params block, flattened to dotted paths: both the
// workflow's test configs (dotted lines) and the preview (nested blocks).
function flattenParams(text) {
  const out = new Map();
  const lines = text.split('\n');
  const stack = [];
  let inParams = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.trim().startsWith('//') || line.trim() === '') continue;
    if (!inParams) {
      if (/^\s*params\s*\{\s*$/.test(line)) inParams = true;
      continue;
    }
    const open = /^\s*([\w.]+)\s*\{\s*$/.exec(line);
    if (open) {
      stack.push(open[1]);
      continue;
    }
    if (/^\s*\}\s*$/.test(line)) {
      if (stack.length === 0) break;
      stack.pop();
      continue;
    }
    const assign = /^\s*([\w.]+)\s*=\s*(.*)$/.exec(line);
    if (!assign) continue;
    let value = assign[2];
    const depth = (s) => (s.match(/\[/g) ?? []).length - (s.match(/\]/g) ?? []).length;
    while (depth(value) > 0 && i + 1 < lines.length) value += ` ${lines[++i].trim()}`;
    out.set([...stack, assign[1]].join('.'), normalValue(value));
  }
  return out;
}

// A value in one spelling: a string literal by its content, anything else
// without its spaces.
function normalValue(raw) {
  let v = raw.trim();
  // A trailing comment after the value.
  const q = v[0];
  if ((q === "'" || q === '"') && v.lastIndexOf(q) > 0) {
    const end = (() => {
      for (let i = 1; i < v.length; i++) {
        if (v[i] === '\\') i++;
        else if (v[i] === q) return i;
      }
      return -1;
    })();
    if (end !== -1) {
      const body = v.slice(1, end).replace(/\\(.)/g, (m, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
      return `s:${body}`;
    }
  }
  v = v.replace(/\s+\/\/.*$/, '');
  return v.replace(/\s+/g, '').replace(/"/g, "'").replace(/,\]/g, ']');
}

// The form writes a list of modifications in the order of the workflow's
// table (CLAUDE.md §6): the same entries in another order are the same list.
function sameEntries(a, b) {
  const entries = (v) => v.replace(/^\[|\]$/g, '').split(',').sort().join(',');
  return entries(a) === entries(b);
}

// What the form must say for each config of the workflow's negative matrix.
const REFUSED_BY = {
  'test-osprey-search-params-threads.config': /The Osprey search parameters hold options that cannot be set there.*--threads: the workflow passes it itself/,
  'test-osprey-search-params-run-fdr.config': /--run-fdr: use the field of that setting instead\./,
  'test-osprey-search-params-library-option.config': /--miss-c: put it in the Osprey library prediction options\./,
  'test-osprey-search-params-training-option.config': /--cor: put it in the Osprey tuning options\./,
  'test-osprey-training-params-library-option.config': /--miss-c cannot be set in the Osprey tuning options/,
  'test-osprey-search-params-unknown-option.config': /Osprey search parameters: --no-prefliter is not an Osprey option that can be set there/,
  'test-osprey-search-params-keep-scores.config': /--keep-scores-parquet: the workflow passes it itself, or it would break the hand-off/,
  'test-osprey-library-params-stray-word.config': /Osprey library prediction options: max-length belongs to no option \(Osprey would ignore it\)/,
  'test-osprey-fasta-name.config': /Osprey predicts a library only from a FASTA whose name ends in \.fasta or \.fa/,
  'test-osprey-library-params-device.config': /--device cannot be set in the Osprey library prediction options/,
  'test-osprey-search-params-modification-option.config': /--var-mod: use the Modifications section\./,
  'test-osprey-training-and-library.config': /training files and a spectral library of your own cannot be combined/,
  'test-osprey-training-dzip.config': /The Osprey training file must be a \.raw or \.mzML file/,
  'test-osprey-fragment-tolerance-no-unit.config': /Set the Osprey fragment tolerance and its unit together, or neither: the unit is missing/,
  'test-osprey-chromatogram-library.config': /Osprey has no empirical-library search/,
  'test-osprey-library-dlib.config': /Osprey reads a \.blib, a DIA-NN \.tsv or a DIA-NN 2 \.parquet library/,
  'test-osprey-vendor-raw-demultiplex.config': /Demultiplexing requires msconvert, but reading vendor RAW directly skips it/,
  'test-modifications-osprey-unsupported.config': /Osprey's library predictor cannot do Methyl@K/,
  'test-modifications-osprey-library-option.config': /--fix-mod, --var-mod, --max-var cannot be set in the Osprey library prediction options/,
  'test-modifications-osprey-library-option-spelling.config': /--fix-mod, --var-mod, --max-var cannot be set in the Osprey library prediction options/,
};

// Values that a load is known to rewrite, and why that is right.
const REWRITTEN = {
  // The migration of old configurations takes --unimod4 out of the digest
  // string (CLAUDE.md §13); with Osprey the string is not used at all.
  'test-modifications-osprey-training-digest-string.config': ['diann.fasta_digest_params'],
};

// The positive and the negative matrix of push-stub-run.yml.
function readMatrix(yml) {
  const positive = new Set();
  const negative = new Map();
  const lines = yml.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const item = /^\s*'(test-[\w.-]+\.config)',?\s*$/.exec(lines[i]);
    if (item) positive.add(item[1]);
    const neg = /^\s*- config: '(test-[\w.-]+\.config)'/.exec(lines[i]);
    if (neg) {
      const expectLine = lines.slice(i + 1, i + 4).find((l) => /^\s*expect: /.test(l));
      const text = expectLine ? expectLine.replace(/^\s*expect: /, '').trim().replace(/^(['"])(.*)\1$/, '$2') : '';
      negative.set(neg[1], text);
    }
  }
  return { positive, negative };
}

async function group4() {
  if (!PROOF || !existsSync(join(PROOF, 'wf', 'test-resources'))) {
    skip('4', "the workflow's Osprey test configs loaded into the form", 'no --proof folder with wf/test-resources');
    return;
  }
  const resources = join(PROOF, 'wf', 'test-resources');
  const { positive, negative } = readMatrix(readFileSync(join(PROOF, 'wf', '.github', 'workflows', 'push-stub-run.yml'), 'utf8'));
  const configs = readdirSync(resources).filter((f) => /^test-osprey-.*\.config$|^test-osprey\.config$|^test-modifications-osprey.*\.config$/.test(f)).sort();
  must(configs.length >= 30, `only ${configs.length} Osprey configs in ${resources}`);
  const roundTrips = [];
  let n = 0;

  for (const config of configs) {
    n++;
    const id = `4.${String(n).padStart(2, '0')}`;
    const source = readFileSync(join(resources, config), 'utf8');
    const wanted = flattenParams(source);
    const kind = positive.has(config) ? 'positive' : negative.has(config) ? 'negative' : 'in neither matrix';
    const page = await openPage();
    await setAdvanced(page, true);

    const load = async () => {
      const dialog = await loadFile(page, join(resources, config));
      const head = (await dialog.locator('header + div > div').first().innerText()).replace(/\s+/g, ' ');
      const discarded = await group(dialog, 'discarded').locator('ul li').allInnerTexts();
      const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
      await confirmLoad(page);
      await expect(select(page, 'search_engine')).toHaveValue('osprey');
      const errors = await issueTexts(page);
      const warned = await warningTexts(page);
      const got = flattenParams(await previewText(page));
      const lost = [];
      for (const [path, value] of wanted) {
        if (value === 'null') continue;
        if ((REWRITTEN[config] ?? []).includes(path)) continue;
        if (!got.has(path)) lost.push(`${path} is not written (the file has ${value.replace(/^s:/, '')})`);
        else if (path.startsWith('modifications.') && sameEntries(got.get(path), value)) continue;
        else if (got.get(path) !== value) lost.push(`${path}: the file has ${value.replace(/^s:/, '')}, the form writes ${got.get(path).replace(/^s:/, '')}`);
      }
      return { head, discarded, notes, errors, warned, lost, enabled: await downloadButton(page).isEnabled() };
    };

    if (config === 'test-osprey-dzip.config') {
      await check(id, `${config} (negative: the workflow finds Bruker files in the directory; the form has no rule, a known exception): what the form does`, async () => {
        const r = await load();
        info(id, `${config}: the form shows ${r.errors.length} error(s) and ${r.warned.length} warning(s), Download ${r.enabled ? 'enabled' : 'disabled'}. The workflow stops it with "${negative.get(config)}". Errors: ${r.errors.join(' | ') || 'none'}`);
        must(r.lost.length === 0, `values lost in the load: ${r.lost.join('; ')}`);
        return `no rule for Bruker input with Osprey: ${r.errors.length} error(s), Download ${r.enabled ? 'enabled' : 'disabled'} (the quant glob is *.d.zip)`;
      });
    } else if (config === 'test-osprey-training-carafe-options.config') {
      await check(id, `${config} (negative: "${negative.get(config)}"): loaded with a note, carafe.cli_options left out of the preview, no error`, async () => {
        const r = await load();
        must(r.notes.some((l) => /^carafe\.cli_options — not used with Osprey/.test(l)), `the dialog's notes: ${JSON.stringify(r.notes)}`);
        must(r.discarded.length === 0, `discarded: ${JSON.stringify(r.discarded)}`);
        const text = await settings(page);
        must(!/cli_options/.test(text), 'carafe.cli_options is in the preview');
        must(/spectra_dir = 'test-resources\/wide-window'/.test(text) && /spectra_glob = 'test_wide2\.raw'/.test(text), 'the training directory or its glob is not in the preview');
        must(r.errors.length === 0, `errors after the load: ${r.errors.join(' | ')}`);
        must(r.enabled, 'Download is disabled');
        // The value is kept for another engine.
        await setEngine(page, 'diann');
        await expectSettings(page, /cli_options = '-cor 0\.9'/, 'the Carafe options back with DIA-NN');
        await setEngine(page, 'osprey');
        await expectNoSettings(page, /cli_options/, 'and gone again with Osprey');
        roundTrips.push({ config, text: await previewText(page), expectStop: false });
        return `note: ${r.notes[0].slice(0, 170)}…`;
      });
    } else if (kind === 'positive') {
      await check(id, `${config} (positive): no error from the form, nothing discarded, every value of the file written back`, async () => {
        const r = await load();
        if (r.errors.length === 0 && r.enabled) roundTrips.push({ config, text: await previewText(page), expectStop: false });
        const problems = [];
        if (r.errors.length > 0) problems.push(`the form refuses it: ${r.errors.map((e) => e.slice(0, 200)).join(' | ')}`);
        if (!r.enabled) problems.push('Download is disabled');
        if (r.discarded.length > 0) problems.push(`discarded in the dialog: ${r.discarded.join(' | ')}`);
        if (r.lost.length > 0) problems.push(`not written back as in the file: ${r.lost.join('; ')}${r.notes.length ? ` (dialog notes: ${r.notes.join(' | ').slice(0, 300)})` : ''}`);
        must(problems.length === 0, `${r.head}\n${problems.join('\n')}`);
        return `${r.head.slice(0, 90)}; ${r.warned.length} warning(s)${r.notes.length ? `; notes: ${r.notes.join(' | ').slice(0, 200)}` : ''}`;
      });
    } else if (kind === 'negative') {
      const pattern = REFUSED_BY[config];
      await check(id, `${config} (negative: "${negative.get(config).slice(0, 110)}"): refused by the form with the matching message`, async () => {
        must(pattern !== undefined, `the script has no expected message for ${config}`);
        const r = await load();
        const hit = r.errors.find((e) => pattern.test(e));
        must(hit !== undefined, `no error matches ${pattern}. Errors: ${r.errors.map((e) => e.slice(0, 220)).join(' | ') || 'none'}; Download ${r.enabled ? 'enabled' : 'disabled'}`);
        must(!r.enabled, 'Download is enabled');
        must(r.errors.length === 1, `${r.errors.length} errors where the workflow gives one reason: ${r.errors.map((e) => e.slice(0, 160)).join(' | ')}`);
        return hit.slice(0, 200);
      });
    } else {
      await check(id, `${config}: in the positive or the negative matrix of push-stub-run.yml`, async () => {
        throw new Error('the config is in neither matrix; the script does not know what to expect');
      });
    }
    await closePage(page);
  }

  // What the form writes for a config it loaded without an error, given back
  // to the workflow: the form must not turn a file that runs into one that
  // does not.
  if (!existsSync(join(PROOF, 'run-one.sh'))) {
    skip('4r', 'the files the form writes for the loaded configs, in a stub run', 'no run-one.sh in the --proof folder');
    return;
  }
  await mkdir(join(PROOF, 'cases'), { recursive: true });
  const jobs = [];
  for (const rt of roundTrips) {
    const name = `browser-osprey-rt-${rt.config.replace(/^test-/, '').replace(/\.config$/, '')}`;
    const text = rt.text.replaceAll("'test-resources/", `'${resources}/`);
    const needsSecret = /upload = true/.test(settingsOf(text));
    await writeFile(join(PROOF, 'cases', `${name}.config`), `${text}\n`);
    if (needsSecret) {
      jobs.push({ rt, name, skipped: 'it uploads to Panorama, and a run needs the Nextflow secret PANORAMA_API_KEY, which this machine does not have' });
    } else if (!RUN_STUB) {
      jobs.push({ rt, name, skipped: '--no-stub' });
    } else {
      jobs.push({ rt, name, run: stubRun(name) });
    }
  }
  let k = 0;
  for (const job of jobs) {
    k++;
    const id = `4r.${String(k).padStart(2, '0')}`;
    const title = `EXTRA: ${job.rt.config} loaded and written by the form (cases/${job.name}.config): the stub run completes`;
    if (job.skipped) {
      skip(id, title, job.skipped);
      continue;
    }
    await check(id, title, async () => {
      const r = await job.run;
      must(r.status === 0, `exit ${r.status}: ${logErrors(r.log) || r.printed}`);
      const steps = processesOf(r.log).filter((p) => /OSPREY/.test(p));
      return `exit 0; ${steps.join(', ')}`;
    });
  }
}

// More of the upload, with files written here (no --proof needed).
async function group4x(tmp) {
  const lines = (...params) => ['params {', "    search_engine = 'osprey'", "    fasta = '/db/human.fasta'", "    quant_spectra_dir = '/data/wide'", ...params.map((l) => `    ${l}`), '}', ''].join('\n');

  let page = await openPage();
  await check('4x.1', 'EXTRA: an Osprey config with training files and all four parameters of the Carafe step: one note that names the four, none of them written, the training file kept, no error', async () => {
    const file = join(tmp, 'osprey-carafe-step.config');
    await writeFile(
      file,
      lines(
        "carafe.spectra_file = '/train/a.raw'",
        "carafe.peptide_results_file = '/carafe/report.tsv'",
        "carafe.carafe_fasta = '/carafe/c.fasta'",
        "carafe.diann_fasta = '/carafe/d.fasta'",
        "carafe.cli_options = '-cor 0.9'",
      ),
    );
    const dialog = await loadFile(page, file);
    const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
    const discarded = await group(dialog, 'discarded').locator('ul li').allInnerTexts();
    await shot(page, '04-dialog-carafe-step-note');
    must(notes.length === 1 && /^carafe\.peptide_results_file, carafe\.carafe_fasta, carafe\.diann_fasta, carafe\.cli_options — not used with Osprey/.test(notes[0]) && /sets them\./.test(notes[0]), `notes: ${JSON.stringify(notes)}`);
    must(discarded.length === 0, `discarded: ${JSON.stringify(discarded)}`);
    await confirmLoad(page);
    const text = await settings(page);
    for (const w of ['peptide_results_file', 'carafe_fasta', 'diann_fasta', 'cli_options']) must(!text.includes(w), `${w} is in the preview`);
    must(/spectra_file = '\/train\/a\.raw'/.test(text), 'the training file is not in the preview');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return notes[0].slice(0, 200);
  });

  await check('4x.2', 'EXTRA: the upload dialog\'s summary of an Osprey config with a training file does not say that Carafe is enabled (the Carafe step does not run with Osprey)', async () => {
    const file = join(tmp, 'osprey-training.config');
    await writeFile(file, lines("carafe.spectra_file = '/train/a.raw'"));
    const dialog = await loadFile(page, file);
    const head = (await dialog.locator('header + div > div').first().innerText()).replace(/\s+/g, ' ');
    await shot(page, '04-dialog-summary-training');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    must(!/Carafe: enabled/.test(head), `the summary reads: "${head}"`);
    return head;
  });
  await closePage(page);

  // carafe.use_gpu alone, which is what the form itself writes for an Osprey
  // prediction on a GPU without training files (5.09), and what the
  // workflow's test-osprey-gpu.config holds (4.12).
  page = await openPage();
  let written = null;
  await check('4x.3', 'EXTRA: a file the form wrote for Osprey on a GPU without training files, loaded again: the tuning switch is still off and there is no error', async () => {
    await makeOsprey(page);
    await setAdvanced(page, true);
    await setSwitch(page, 'carafe.use_gpu', true);
    await expectIssueCount(page, 0);
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
    const file = join(tmp, 'osprey-gpu-own.config');
    await download.saveAs(file);
    written = settingsOf(readFileSync(file, 'utf8'));
    must(/carafe\.use_gpu = true/.test(written) && !/^\s*(carafe\.)?spectra_(file|dir) = /m.test(written), 'the downloaded file is not carafe.use_gpu = true without training files');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(select(page, 'search_engine')).toHaveValue('diann');
    const dialog = await loadFile(page, file);
    const head = (await dialog.locator('header + div > div').first().innerText()).replace(/\s+/g, ' ');
    await confirmLoad(page);
    await expect(select(page, 'search_engine')).toHaveValue('osprey');
    const tuning = await toggle(page, 'use_carafe').getAttribute('aria-checked');
    const errors = await issueTexts(page);
    const enabled = await downloadButton(page).isEnabled();
    await shot(page, '04-own-gpu-file-loaded');
    must(tuning === 'false' && errors.length === 0 && enabled, `the dialog said "${head}"; after the load the tuning switch is ${tuning === 'true' ? 'on' : 'off'}, Download is ${enabled ? 'enabled' : 'disabled'}, errors: ${errors.join(' | ') || 'none'}`);
    return 'comes back as it was written';
  });
  await closePage(page);

  page = await openPage();
  await check('4x.4', 'EXTRA: the same state, Edit and Apply with nothing changed: the tuning switch stays off and there is no error', async () => {
    await makeOsprey(page);
    await setAdvanced(page, true);
    await setSwitch(page, 'carafe.use_gpu', true);
    await expectIssueCount(page, 0);
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await preview(page).getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForTimeout(300);
    if ((await page.getByRole('dialog').count()) > 0) await page.getByRole('dialog').getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByLabel('Edit config text')).toHaveCount(0);
    const tuning = await toggle(page, 'use_carafe').getAttribute('aria-checked');
    const errors = await issueTexts(page);
    must(tuning === 'false' && errors.length === 0, `after Apply the tuning switch is ${tuning === 'true' ? 'on' : 'off'}; errors: ${errors.join(' | ') || 'none'}`);
    return 'unchanged';
  });
  await closePage(page);

  page = await openPage();
  await check('4x.5', "EXTRA: search_engine = 'Osprey' (the capital spelling of the schema) in an uploaded file: loaded, the Osprey fields and rules apply, and the engine select shows Osprey", async () => {
    const file = join(tmp, 'osprey-capital.config');
    await writeFile(file, ['params {', "    search_engine = 'Osprey'", "    fasta = '/db/human.faa'", "    quant_spectra_dir = '/data/wide'", '}', ''].join('\n'));
    const dialog = await loadFile(page, file);
    const discarded = await group(dialog, 'discarded').locator('ul li').allInnerTexts();
    must(discarded.length === 0, `discarded: ${JSON.stringify(discarded)}`);
    await confirmLoad(page);
    await expectSettings(page, /search_engine = 'Osprey'/, "search_engine = 'Osprey' in the preview");
    await expect(field(page, 'osprey.resolution')).toBeVisible();
    await expect(errorWith(page, 'Osprey predicts a library only from a FASTA')).toHaveCount(1);
    const shown = await select(page, 'search_engine').evaluate((el) => ({ value: el.value, text: el.selectedOptions[0]?.textContent ?? '' }));
    await nav(page, 'Search engine').click();
    await page.waitForTimeout(500);
    await shot(page, '04-capital-osprey-select');
    must(/osprey/i.test(shown.text), `the file and the preview say search_engine = 'Osprey' and the Osprey fields are shown, but the engine select displays "${shown.text}"`);
    return `the select shows "${shown.text}"`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 5. Configurations built in the browser, in a stub run of the workflow
// ---------------------------------------------------------------------------

async function group5() {
  if (!PROOF || !existsSync(join(PROOF, 'run-one.sh'))) {
    skip('5', 'Osprey configurations built in the browser and given to a stub run', 'no --proof folder with run-one.sh');
    return;
  }
  const resources = join(PROOF, 'wf', 'test-resources');
  const FASTA = join(resources, 'test.fasta');
  const WIDE = join(resources, 'wide-window');
  const NARROW = join(resources, 'narrow-window');
  const BLIB = join(resources, 'test.blib');
  await mkdir(join(PROOF, 'cases'), { recursive: true });

  // Osprey, the FASTA, the spectra and "Skip QC report" on; then `more`.
  const base = async (page, { spectra = true } = {}) => {
    await setAdvanced(page, true);
    await makeOsprey(page, { fasta: FASTA, spectra: spectra ? WIDE : '', glob: '*.raw' });
    await setSwitch(page, 'qc_report.skip', true);
  };

  const CASES = [
    {
      title: 'Osprey predicts, no tuning',
      build: async () => {},
      log: (log, steps) => {
        must(steps.includes('OSPREY_PREDICT_LIBRARY') && steps.includes('OSPREY_SECOND_PASS_FDR'), `steps: ${steps.join(', ')}`);
        must(!steps.includes('OSPREY_TUNE_MODEL'), 'OSPREY_TUNE_MODEL ran without training files');
        must(/Osprey will predict the spectral library for a default value of/.test(log.replace(/\s+/g, ' ')), 'the workflow did not print its warning about the assumed instrument');
      },
      form: async (page) => {
        await expect(warningWith(page, 'Osprey will predict the library for an Orbitrap Eclipse')).toHaveCount(1);
      },
    },
    {
      title: 'a training file (one of the files to be quantified)',
      build: (page) => setTrainingFile(page, join(WIDE, 'test_wide2.raw')),
      log: (log, steps) => {
        for (const s of ['OSPREY_PREDICT_TRAINING_LIBRARY', 'OSPREY_TUNE_MODEL', 'OSPREY_PREDICT_LIBRARY']) must(steps.includes(s), `${s} did not run: ${steps.join(', ')}`);
        must(!steps.includes('CARAFE') && !steps.some((s) => /DIANN/.test(s)), `a Carafe or DIA-NN step ran: ${steps.join(', ')}`);
      },
    },
    {
      title: 'a training directory with a glob, on a GPU',
      build: async (page) => {
        await setTrainingDir(page, WIDE, 'test_wide3.raw');
        await setSwitch(page, 'carafe.use_gpu', true);
      },
      text: (text) => must(/use_gpu = true/.test(text) && /spectra_glob = 'test_wide3\.raw'/.test(text), 'the GPU line or the glob is missing'),
      log: (log, steps) => {
        must(steps.includes('OSPREY_TUNE_MODEL'), `steps: ${steps.join(', ')}`);
      },
    },
    {
      title: 'a .blib library of the user\'s with --decoys-in-library',
      build: async (page) => {
        await typeInto(page, 'spectral_library', BLIB);
        await typeInto(page, SEARCH, '--decoys-in-library');
      },
      log: (log, steps) => {
        must(!steps.includes('OSPREY_PREDICT_LIBRARY'), 'OSPREY_PREDICT_LIBRARY ran with a library of the user\'s');
        must(steps.includes('OSPREY_SCORE'), `steps: ${steps.join(', ')}`);
        must(!/Osprey will make the decoys for your spectral library itself/.test(log), 'the workflow warns about decoys although --decoys-in-library is set');
      },
      form: async (page) => {
        await expect(warningWith(page, 'Osprey will make the decoys')).toHaveCount(0);
      },
    },
    {
      title: 'vendor RAW read directly',
      build: async (page) => {
        await setSwitch(page, 'use_vendor_raw', true);
        await setSwitch(page, 'msconvert.do_demultiplex', false);
      },
      log: (log, steps) => {
        must(!steps.includes('MSCONVERT'), 'MSCONVERT ran with use_vendor_raw');
        must(steps.includes('OSPREY_SCORE'), `steps: ${steps.join(', ')}`);
      },
    },
    {
      title: 'named batches (Plate1, Plate2)',
      spectra: false,
      build: async (page) => {
        const f = field(page, 'quant_spectra_dir');
        await f.getByRole('radio', { name: 'Named batches' }).check();
        await f.getByLabel('Batch 1 name').fill('Plate1');
        await f.getByLabel('Batch 1 path').fill(NARROW);
        await f.getByRole('button', { name: '+ Add batch' }).click();
        await f.getByLabel('Batch 2 name').fill('Plate2');
        await f.getByLabel('Batch 2 path').fill(WIDE);
      },
      log: (log, steps) => {
        must(steps.includes('OSPREY_SECOND_PASS_FDR'), `steps: ${steps.join(', ')}`);
        const merges = [...log.matchAll(/SKYLINE_MERGE_RESULTS \((\d+)\)/g)].length;
        must(merges === 2, `${merges} SKYLINE_MERGE_RESULTS tasks for two batches`);
      },
    },
    {
      title: 'variable modifications (Oxidation M, Phospho STY, Acetyl K, Gln->pyro-Glu), at most 2',
      build: async (page) => {
        for (const e of ['Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'Acetyl@K', 'Gln->pyro-Glu@N-term:Q']) await box(page, VARIABLE, e).check();
        await field(page, MAX).locator('input[type="number"]').fill('2');
      },
      log: (log) => {
        const line = log.split('\n').find((l) => l.includes('Modification options of Osprey library prediction'));
        must(line && /--var-mod/.test(line) && /--max-var 2/.test(line), `the workflow's Osprey modification line: ${line}`);
        must(/Variable modifications: .*Oxidation.*Phospho/.test(log), 'the log does not list the variable modifications');
      },
    },
    {
      title: 'every osprey.* field set (as test-osprey-params.config), a training file with tuning options',
      build: async (page) => {
        await select(page, 'osprey.resolution').selectOption('hram');
        await numberInput(page, 'osprey.fragment_tolerance').fill('15');
        await select(page, 'osprey.fragment_unit').selectOption('ppm');
        await numberInput(page, 'osprey.run_fdr').fill('0.05');
        await numberInput(page, 'osprey.experiment_fdr').fill('0.02');
        await numberInput(page, 'osprey.protein_fdr').fill('0.05');
        await select(page, 'osprey.fdr_level').selectOption('both');
        await select(page, 'osprey.shared_peptides').selectOption('razor');
        await typeInto(page, SEARCH, '--protein-boost off');
        await typeInto(page, LIBRARY, '--enzyme 1 --miss-c 2');
        await typeInto(page, TRAINING, '--tf rt --cor 0.9');
        await setTrainingFile(page, join(NARROW, 'test_narrow1.raw'));
      },
      log: (log, steps) => {
        must(steps.includes('OSPREY_TUNE_MODEL'), `steps: ${steps.join(', ')}`);
      },
    },
    {
      title: 'EXTRA: a GPU without training files',
      build: (page) => setSwitch(page, 'carafe.use_gpu', true),
      text: (text) => must(/carafe\.use_gpu = true/.test(text) && !/^\s*(carafe\.)?spectra_(file|dir) = /m.test(text), `carafe.use_gpu = true alone is not what the preview holds: ${text.split('\n').filter((l) => /carafe|use_gpu|spectra_/.test(l)).join(' / ')}`),
      log: (log, steps) => {
        must(steps.includes('OSPREY_PREDICT_LIBRARY') && !steps.includes('OSPREY_TUNE_MODEL'), `steps: ${steps.join(', ')}`);
      },
    },
    {
      title: 'EXTRA: a training directory with a regex ("Use regex") in place of the glob',
      build: async (page) => {
        await setTrainingDir(page, WIDE);
        await field(page, 'carafe.spectra_files').getByRole('radio', { name: 'Use regex' }).check();
        await field(page, 'carafe.spectra_files').getByRole('textbox', { name: 'Regex' }).fill('^test_wide[23]\\.raw$');
      },
      text: (text) => must(/spectra_regex = /.test(text), 'no carafe.spectra_regex line'),
      log: (log, steps) => {
        must(steps.includes('OSPREY_TUNE_MODEL'), `steps: ${steps.join(', ')}`);
      },
    },
    {
      title: 'EXTRA: the files to be quantified chosen with a regex ("Use regex")',
      build: async (page) => {
        await field(page, 'quant_spectra_files').getByRole('radio', { name: 'Use regex' }).check();
        await field(page, 'quant_spectra_files').getByRole('textbox', { name: 'Regex' }).fill('^test_wide[12]\\.raw$');
      },
      text: (text) => must(/quant_spectra_regex = /.test(text), 'no quant_spectra_regex line'),
      log: (log, steps) => {
        must(steps.includes('OSPREY_SCORE'), `steps: ${steps.join(', ')}`);
      },
    },
  ];

  // States the form refuses, written out all the same: the workflow must
  // stop them, for the same reason.
  const REFUSED = [
    {
      title: '--threads 4 in the Osprey search parameters',
      build: (page) => typeInto(page, SEARCH, '--threads 4'),
      form: 'The Osprey search parameters hold options that cannot be set there',
      workflow: /Parameter `osprey\.search_params` contains options that cannot be set there\. - `--threads`: the workflow passes this option itself/,
    },
    {
      title: 'a training file and a library of the user\'s',
      build: async (page) => {
        await setTrainingFile(page, join(WIDE, 'test_wide2.raw'));
        await typeInto(page, 'spectral_library', BLIB);
      },
      form: 'training files and a spectral library of your own cannot be combined',
      workflow: /Parameters `spectral_library` and `carafe\.spectra_file` cannot both be set with search_engine = 'osprey'\./,
    },
    {
      title: 'a fragment tolerance unit without the tolerance',
      build: (page) => select(page, 'osprey.fragment_unit').selectOption('mz'),
      form: 'the tolerance is missing',
      workflow: /Parameters `osprey\.fragment_tolerance` and `osprey\.fragment_unit` must be set together\./,
    },
    {
      title: 'Methyl K while Osprey predicts',
      build: (page) => box(page, VARIABLE, 'Methyl@K').check(),
      form: "Osprey's library predictor cannot do Methyl@K",
      workflow: /`modifications\.variable` asks for `Methyl@K`, which Osprey's library predictor cannot do\./,
    },
    {
      title: 'a FASTA named .fasta.gz while Osprey predicts',
      build: (page) => typeInto(page, 'fasta', join(resources, 'test.fasta.gz')),
      form: 'Osprey predicts a library only from a FASTA whose name ends in .fasta or .fa',
      workflow: /Parameter `fasta` must name a \.fasta or \.fa file when Osprey predicts the spectral library\./,
    },
  ];

  // Values the form lets out although the workflow's schema refuses them
  // (1.8): if the form calls the state valid, the stub run must complete.
  const DOUBTFUL = [
    {
      title: 'EXTRA: osprey.run_fdr = 0',
      build: (page) => numberInput(page, 'osprey.run_fdr').fill('0'),
    },
    {
      title: 'EXTRA: osprey.fragment_tolerance = -5 ppm',
      build: async (page) => {
        await numberInput(page, 'osprey.fragment_tolerance').fill('-5');
        await select(page, 'osprey.fragment_unit').selectOption('ppm');
      },
    },
  ];

  const jobs = [];
  let n = 0;
  for (const c of CASES) {
    n++;
    const name = `browser-osprey-${n}`;
    const page = await openPage();
    let built = null;
    let problem = null;
    try {
      await base(page, { spectra: c.spectra !== false });
      await c.build(page);
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      if (c.form) await c.form(page);
      const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
      must(download.suggestedFilename() === 'pipeline.config', `the download is named ${download.suggestedFilename()}`);
      const shown = await previewText(page);
      const target = join(PROOF, 'cases', `${name}.config`);
      await download.saveAs(target);
      const saved = readFileSync(target, 'utf8');
      must(saved.trimEnd() === shown.trimEnd(), 'the downloaded file is not the text of the preview');
      if (c.text) c.text(settingsOf(saved));
      await nav(page, 'Search engine').click();
      await page.waitForTimeout(400);
      await shot(page, `05-${name}`);
      built = saved;
    } catch (err) {
      problem = err;
    }
    await closePage(page);
    jobs.push({ id: `5.${String(n).padStart(2, '0')}`, c, name, built, problem, run: built && RUN_STUB ? stubRun(name) : null });
  }
  for (const r of REFUSED) {
    n++;
    const name = `browser-osprey-${n}`;
    const page = await openPage();
    let built = null;
    let problem = null;
    try {
      await base(page);
      await r.build(page);
      await expect(errorWith(page, r.form)).toHaveCount(1);
      await expectIssueCount(page, 1);
      await expect(downloadButton(page)).toBeDisabled();
      built = await previewText(page);
      await writeFile(join(PROOF, 'cases', `${name}.config`), `${built}\n`);
    } catch (err) {
      problem = err;
    }
    await closePage(page);
    jobs.push({ id: `5.${String(n).padStart(2, '0')}`, refused: r, name, built, problem, run: built && RUN_STUB ? stubRun(name) : null });
  }
  for (const d of DOUBTFUL) {
    n++;
    const name = `browser-osprey-${n}`;
    const page = await openPage();
    let built = null;
    let problem = null;
    let formSays = '';
    try {
      await base(page);
      await d.build(page);
      const errors = await issueTexts(page);
      const enabled = await downloadButton(page).isEnabled();
      formSays = enabled ? 'the form calls it valid (Download enabled, no error)' : `the form refuses it (${errors.length} banner error(s), Download disabled)`;
      built = await previewText(page);
      await writeFile(join(PROOF, 'cases', `${name}.config`), `${built}\n`);
      d.enabled = enabled;
    } catch (err) {
      problem = err;
    }
    await closePage(page);
    jobs.push({ id: `5.${String(n).padStart(2, '0')}`, doubtful: d, formSays, name, built, problem, run: built && RUN_STUB ? stubRun(name) : null });
  }

  for (const job of jobs) {
    if (job.c) {
      await check(job.id, `built in the browser and downloaded: ${job.c.title} (cases/${job.name}.config): no error in the form, the stub run exits 0`, async () => {
        if (job.problem) throw job.problem;
        if (!job.run) return 'downloaded; stub run not done (--no-stub)';
        const r = await job.run;
        must(r.status === 0, `exit ${r.status}: ${logErrors(r.log) || r.printed}`);
        const steps = processesOf(r.log);
        if (job.c.log) job.c.log(r.log, steps);
        return `exit 0; ${steps.filter((s) => /OSPREY|MSCONVERT/.test(s)).join(', ')}`;
      });
    } else if (job.refused) {
      await check(job.id, `refused by the form, written out anyway: ${job.refused.title} (cases/${job.name}.config): the workflow stops it with the matching message`, async () => {
        if (job.problem) throw job.problem;
        if (!job.run) return 'written; stub run not done (--no-stub)';
        const r = await job.run;
        must(r.status !== 0 && r.status !== null, `exit ${r.status}: the workflow ran a state the form refuses`);
        const flatLog = r.log.replace(/\s+/g, ' ');
        must(job.refused.workflow.test(flatLog), `the log has no ${job.refused.workflow}: ${logErrors(r.log)}`);
        return `form: "${job.refused.form}"; workflow: exit ${r.status}, ${job.refused.workflow.exec(flatLog)[0].slice(0, 150)}`;
      });
    } else {
      await check(job.id, `${job.doubtful.title} (cases/${job.name}.config): the form and the workflow agree`, async () => {
        if (job.problem) throw job.problem;
        if (!job.run) return `${job.formSays}; stub run not done (--no-stub)`;
        const r = await job.run;
        const stopped = r.status !== 0;
        must(job.doubtful.enabled !== stopped, `${job.formSays}, and the workflow ${stopped ? `stops it (exit ${r.status}): ${logErrors(r.log).slice(0, 400)}` : 'runs it (exit 0)'}`);
        return `${job.formSays}; workflow exit ${r.status}`;
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 6. The workflow graph
// ---------------------------------------------------------------------------

async function graphNodes(page) {
  return await page.locator('svg[aria-label="Workflow graph"]').evaluate((svg) =>
    [...svg.querySelectorAll('g')]
      .filter((g) => g.querySelector(':scope > rect, :scope > path') && g.querySelector(':scope > text'))
      .map((g) => [...g.querySelectorAll(':scope > text')].map((t) => t.textContent.trim()).join(' / ')),
  );
}

async function group6() {
  const page = await openPage();
  await makeOsprey(page, { glob: '*.raw' });
  await page.getByRole('tab', { name: 'Workflow graph' }).click();
  await expect(page.locator('svg[aria-label="Workflow graph"]')).toBeVisible();
  const has = (nodes, label) => nodes.some((n) => n === label || n.startsWith(`${label} /`));
  const none = (nodes, pattern) => nodes.filter((n) => pattern.test(n));

  await check('6.1', 'Osprey predicts, no tuning: Predict library (Osprey), Predicted library, Osprey search, Search results (Osprey), Build Skyline doc; no Carafe node, no DIA-NN node, no training node', async () => {
    const nodes = await graphNodes(page);
    for (const label of ['Predict library / Osprey', 'Predicted library / .blib', 'Osprey search', 'Search results / Osprey', 'Build Skyline doc', 'Convert to mzML']) {
      must(has(nodes, label) || nodes.includes(label), `no node "${label}" in: ${nodes.join(' | ')}`);
    }
    const foreign = none(nodes, /Carafe|DIA-NN|EncyclopeDIA|Cascadia|training|Tune|Tuned|Empirical/i);
    must(foreign.length === 0, `nodes that do not belong: ${foreign.join(' | ')}`);
    await shot(page, '06-graph-predict', { element: page.locator('svg[aria-label="Workflow graph"]') });
    return nodes.join(' | ');
  });

  await check('6.2', 'with a training file: also Training files (the file name), Predict training library, Tune prediction models, Tuned models; still no Carafe and no DIA-NN node', async () => {
    await setTrainingFile(page, '/train/sample_05.raw');
    const nodes = await graphNodes(page);
    for (const label of ['sample_05.raw / Training files', 'Predict training library / Osprey', 'Tune prediction models / Osprey', 'Tuned models / osprey.model.zip', 'Predict library / Osprey', 'Predicted library / .blib', 'Osprey search', 'Search results / Osprey']) {
      must(nodes.includes(label), `no node "${label}" in: ${nodes.join(' | ')}`);
    }
    const foreign = none(nodes, /Carafe|DIA-NN|EncyclopeDIA|Cascadia|Empirical/i);
    must(foreign.length === 0, `nodes that do not belong: ${foreign.join(' | ')}`);
    await shot(page, '06-graph-training', { element: page.locator('svg[aria-label="Workflow graph"]') });
    return nodes.join(' | ');
  });

  await check('6.3', 'a click on the training-files node jumps to the training file field; with no source chosen, to "Training files"', async () => {
    const node = page.locator('g[role="button"][aria-label^="Training files"]');
    await expect(node).toHaveCount(1);
    await toTop(page);
    await node.click();
    await expect.poll(() => inViewport(page, field(page, 'carafe.spectra_file'))).toBe(true);
    await page.waitForTimeout(600);
    const focused = await page.evaluate(() => document.activeElement?.closest('[id^="field-"]')?.id ?? null);
    must(focused === 'field-carafe.spectra_file', `the focus is in ${focused}`);
    await shot(page, '06-graph-click-training');
    // The keyboard too.
    await toTop(page);
    await node.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => inViewport(page, field(page, 'carafe.spectra_file'))).toBe(true);
    // A directory.
    await select(page, 'carafe.source').selectOption('dir');
    await typeInto(page, 'carafe.spectra_dir', '/train/dir');
    await node.click();
    await page.waitForTimeout(300);
    const dirFocus = await page.evaluate(() => document.activeElement?.closest('[id^="field-"]')?.id ?? null);
    must(dirFocus === 'field-carafe.spectra_dir', `with a directory the focus is in ${dirFocus}`);
    await select(page, 'carafe.source').selectOption('file');
    return 'click and Enter: carafe.spectra_file in view and focused; with a directory: carafe.spectra_dir';
  });

  await check('6.4', 'a library of the user\'s goes straight to the Osprey search: no prediction node, no training node (tuning off)', async () => {
    await setSwitch(page, 'use_carafe', false);
    await typeInto(page, 'spectral_library', '/lib/mine.blib');
    const nodes = await graphNodes(page);
    must(nodes.some((n) => /^mine\.blib/.test(n)), `no node for the library in: ${nodes.join(' | ')}`);
    must(nodes.includes('Osprey search') && nodes.includes('Search results / Osprey'), `no Osprey search: ${nodes.join(' | ')}`);
    const foreign = none(nodes, /Predict|Tune|Tuned|Carafe|DIA-NN|Convert .*lib|Training/i);
    must(foreign.length === 0, `nodes that do not belong: ${foreign.join(' | ')}`);
    await shot(page, '06-graph-library', { element: page.locator('svg[aria-label="Workflow graph"]') });
    return nodes.join(' | ');
  });

  await check('6.5', 'vendor RAW read directly: no "Convert to mzML"; a Bruker glob with Osprey: no "Extract Bruker"', async () => {
    await typeInto(page, 'spectral_library', '');
    await setSwitch(page, 'use_vendor_raw', true);
    const raw = await graphNodes(page);
    must(!raw.some((n) => /Convert to mzML/.test(n)), `a conversion node with use_vendor_raw: ${raw.join(' | ')}`);
    await setSwitch(page, 'use_vendor_raw', false);
    const converted = await graphNodes(page);
    must(converted.some((n) => /Convert to mzML/.test(n)), `no conversion node without use_vendor_raw: ${converted.join(' | ')}`);
    await typeInto(page, 'quant_spectra_files', '*.d.zip');
    const bruker = await graphNodes(page);
    must(!bruker.some((n) => /Extract Bruker/.test(n)), `an "Extract Bruker" node with Osprey: ${bruker.join(' | ')}`);
    await typeInto(page, 'quant_spectra_files', '*.raw');
    return 'conversion node follows use_vendor_raw; no Bruker extraction with Osprey';
  });

  await check('6.6', 'a training .raw file is converted (a "Prepared training" node) unless vendor RAW is read directly', async () => {
    await setTrainingFile(page, '/train/sample_05.raw');
    const nodes = await graphNodes(page);
    const prepared = nodes.filter((n) => /Prepared training/.test(n));
    must(prepared.length === 1, `"Prepared training" nodes: ${prepared.length} in ${nodes.join(' | ')}`);
    must(!nodes.some((n) => /Prepared Carafe/.test(n)), `a "Prepared Carafe" node with Osprey: ${nodes.join(' | ')}`);
    await setSwitch(page, 'use_vendor_raw', true);
    const direct = await graphNodes(page);
    must(!direct.some((n) => /Prepared training|Convert/.test(n)), `conversion nodes with use_vendor_raw: ${direct.join(' | ')}`);
    await setSwitch(page, 'use_vendor_raw', false);
    return `converted: ${prepared[0]}; read directly: no conversion node`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 7. The wizard
// ---------------------------------------------------------------------------

const wizardTitle = (page) => page.locator('main h2').first().innerText();
const next = (page) => page.getByRole('button', { name: 'Next', exact: true });
const stripLabels = async (page) => (await page.locator('aside[aria-label="Wizard progress"] li').allInnerTexts()).map((s) => s.replace(/^\d+\s*/, '').trim());

// Walks the wizard from its first screen to `until`, answering each screen
// from `answers`. Returns the titles in order.
async function walk(page, until, answers = {}) {
  const titles = [];
  for (let i = 0; i < 30; i++) {
    const t = await wizardTitle(page);
    titles.push(t);
    if (answers.on?.[t]) await answers.on[t]();
    if (t === until) return titles;
    if (t === 'Where are your spectra?' && answers.pdc) await page.getByRole('radio', { name: /NCI Proteomic Data Commons/ }).check();
    if (t === 'Input data') {
      if (answers.batches) {
        await page.getByRole('radio', { name: 'Named batches' }).check();
        await page.getByLabel('Batch 1 name').fill('Plate1');
        await page.getByLabel('Batch 1 path').fill('/data/plate1');
      } else {
        await page.locator('main input[type="text"]').first().fill(answers.spectra ?? '/data/wide');
      }
    }
    if (t === 'Spectra file format') await page.getByRole('radio', { name: answers.format ?? /Thermo \.raw/ }).check();
    if (t === 'Vendor RAW handling' && answers.direct) {
      await page.getByRole('radio', { name: /Feed RAW directly/ }).check();
      await setSwitch(page, 'msconvert.do_demultiplex', false);
    }
    if (t === 'Search engine' && answers.engine) await page.getByRole('radio', { name: answers.engine }).check();
    if (t === 'Background FASTA') await page.locator('main input[type="text"]').first().fill('/db/human.fasta');
    if (t === 'Spectral library' && answers.library) {
      await page.getByRole('radio', { name: answers.library }).check();
      if (/Upload/.test(String(answers.library))) await typeInto(page, 'spectral_library', '/lib/mine.blib');
    }
    if (t === 'Training files' || t === 'Carafe input') {
      await select(page, 'carafe.source').selectOption('file');
      await typeInto(page, 'carafe.spectra_file', '/train/sample_05.raw');
    }
    if (!(await next(page).isEnabled())) {
      // A screen of PDC mode that wants an answer the script has no name for.
      const input = page.locator('main input[type="text"]').first();
      if ((await input.count()) > 0 && (await input.inputValue()) === '') await input.fill('PDC000504');
    }
    await expect(next(page), `Next on the screen "${t}"`).toBeEnabled();
    await next(page).click();
    await expect.poll(() => wizardTitle(page), { message: `leaving the screen "${t}"` }).not.toBe(t);
  }
  throw new Error(`"${until}" was not reached; screens: ${titles.join(' > ')}`);
}

const SCREENS_BEFORE_LIBRARY = ['Where are your spectra?', 'Input data', 'What do you want to do?', 'Spectra file format', 'Vendor RAW handling', 'Search engine', 'Background FASTA', 'Spectral library'];
const SCREENS_AFTER_LIBRARY = ['Modifications', 'Skyline document', 'Replicate metadata', 'QC and batch reports', 'Panorama upload', 'Execution and output', 'Review your config'];

async function group7() {
  const CHOICES = [
    {
      id: '7.1',
      name: 'Predict, tuned on your files',
      radio: /Predict, tuned on your files/,
      screens: [...SCREENS_BEFORE_LIBRARY, 'Training files', ...SCREENS_AFTER_LIBRARY],
      settings: [/search_engine = 'osprey'/, /fasta = '\/db\/human\.fasta'/, /quant_spectra_dir = '\/data\/wide'/, /spectra_file = '\/train\/sample_05\.raw'/],
      absent: [/spectral_library/, /cli_options/, /quant_input_format/, /diann/, /chromatogram/],
      warnings: [/The memory cap is 12\.GB/],
    },
    {
      id: '7.2',
      name: 'Predict without tuning',
      radio: /Predict without tuning/,
      screens: [...SCREENS_BEFORE_LIBRARY, ...SCREENS_AFTER_LIBRARY],
      settings: [/search_engine = 'osprey'/, /fasta = '\/db\/human\.fasta'/],
      absent: [/spectral_library/, /spectra_file/, /cli_options/, /quant_input_format/, /diann/],
      warnings: [/Osprey will predict the library for an Orbitrap Eclipse/, /The memory cap is 12\.GB/],
    },
    {
      id: '7.3',
      name: 'Upload my own library',
      radio: /Upload my own library/,
      screens: [...SCREENS_BEFORE_LIBRARY, ...SCREENS_AFTER_LIBRARY],
      settings: [/search_engine = 'osprey'/, /spectral_library = '\/lib\/mine\.blib'/],
      absent: [/spectra_file/, /use_gpu/, /cli_options/, /quant_input_format/, /diann/],
      warnings: [/Osprey will make the decoys for your spectral library itself/, /The memory cap is 12\.GB/],
    },
  ];

  for (const c of CHOICES) {
    const page = await openPage();
    await check(c.id, `General, Thermo .raw, Osprey, "${c.name}": the screens in order to Review, no "Empirical library" screen, the preview, and Finish leaves a form that can be downloaded`, async () => {
      await page.getByRole('button', { name: 'Start wizard…' }).click();
      let libraryCards = null;
      let engineFields = null;
      let trainingFields = null;
      const titles = await walk(page, 'Review your config', {
        engine: /^Osprey/,
        library: c.radio,
        on: {
          'Search engine': async () => {
            // Asked once Osprey is chosen: on the way in DIA-NN is selected.
            await page.getByRole('radio', { name: /^Osprey/ }).check();
            engineFields = await fieldsOnPage(page);
            if (c.id === '7.1') await shot(page, '07-wizard-engine-osprey', { fullPage: true });
          },
          'Spectral library': async () => {
            libraryCards = await page.locator('main [role="radiogroup"] label span.text-sm').allInnerTexts();
            if (c.id === '7.1') await shot(page, '07-wizard-library-osprey', { fullPage: true });
          },
          'Training files': async () => {
            await select(page, 'carafe.source').selectOption('file');
            trainingFields = [];
            for (const p of await fieldsOnPage(page)) trainingFields.push(`${p}="${await labelOf(page, p)}"`);
            const text = await page.locator('main').innerText();
            must(!/Carafe/.test(text.replace(/Wizard progress/g, '')), `the Training files screen says "Carafe": ${text.split('\n').filter((l) => /Carafe/.test(l)).join(' / ')}`);
            await shot(page, '07-wizard-training-files', { fullPage: true });
          },
        },
      });
      must(same(titles, c.screens), `the screens were: ${titles.join(' > ')}`);
      must(same(engineFields, OSPREY_COMMON), `the Search engine screen with Osprey shows: ${engineFields.join(', ')}`);
      must(same(libraryCards, ['Predict, tuned on your files', 'Predict without tuning', 'Upload my own library']), `the library choices: ${JSON.stringify(libraryCards)}`);
      const strip = await stripLabels(page);
      must(!strip.includes('Empirical lib'), `the progress strip has "Empirical lib": ${strip.join(' > ')}`);
      must(!strip.includes('Carafe input'), `the progress strip has "Carafe input": ${strip.join(' > ')}`);
      if (c.id === '7.1') {
        must(strip.includes('Training files'), `the progress strip has no "Training files": ${strip.join(' > ')}`);
        must(
          same(trainingFields, ['carafe.source="Training files"', 'carafe.spectra_file="Training file"']),
          `the Training files screen holds: ${trainingFields.join(', ')}`,
        );
      }
      const review = await settings(page);
      for (const p of c.settings) must(p.test(review), `the Review preview has no ${p}`);
      for (const p of c.absent) must(!p.test(review), `the Review preview has ${p}`);
      const errors = await issueTexts(page);
      must(errors.length === 0, `errors on Review: ${errors.join(' | ')}`);
      const warned = await warningTexts(page);
      for (const p of c.warnings) must(warned.some((w) => p.test(w)), `no warning ${p} on Review: ${warned.map((w) => w.slice(0, 80)).join(' | ')}`);
      must(warned.length === c.warnings.length, `${warned.length} warnings on Review where ${c.warnings.length} were expected: ${warned.map((w) => w.slice(0, 80)).join(' | ')}`);
      await expect(downloadButton(page)).toBeEnabled();
      await shot(page, `07-wizard-review-${c.id}`, { fullPage: true });
      await page.getByRole('button', { name: /^Finish/ }).click();
      await expect(page.locator('#section-search')).toBeVisible();
      await expect(select(page, 'search_engine')).toHaveValue('osprey');
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      const form = await settings(page);
      must(form.split('\n').slice(3).join('\n') === review.split('\n').slice(3).join('\n'), 'the preview of the form differs from the preview of the Review screen');
      const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
      must(download.suggestedFilename() === 'pipeline.config', `the download is named ${download.suggestedFilename()}`);
      const carafe = review.split('\n').map((l) => l.trim()).filter((l) => /carafe|spectra_file|use_gpu|spectral_library/.test(l));
      return `screens: ${strip.join(' > ')}\n        library and carafe lines: ${carafe.join(' / ') || 'none'}; warnings on Review: ${warned.length}`;
    });
    await closePage(page);
  }

  let page = await openPage();
  let uploadNextEnabled = null;
  await check('7.4', 'the Osprey library screen: "Advanced prediction options" with the GPU switch and the prediction options for the two predicting choices, the library field for "Upload"; the choice survives Back and Next', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Spectral library', { engine: /^Osprey/ });
    await expect(page.getByRole('radio', { name: /Predict, tuned on your files/ })).toBeChecked();
    const recommended = await page.locator('main [role="radiogroup"] label').first().innerText();
    must(/Recommended/i.test(recommended), `the first card has no "Recommended" badge: ${recommended.replace(/\s+/g, ' ').slice(0, 120)}`);
    await page.getByRole('button', { name: /Advanced prediction options/ }).click();
    must(same(await fieldsOnPage(page), ['carafe.use_gpu', LIBRARY]), `tuned: ${(await fieldsOnPage(page)).join(', ')}`);
    await page.getByRole('radio', { name: /Predict without tuning/ }).check();
    must(same(await fieldsOnPage(page), ['carafe.use_gpu', LIBRARY]), `without tuning: ${(await fieldsOnPage(page)).join(', ')}`);
    must((await labelOf(page, 'carafe.use_gpu')) === 'Osprey: use GPU for prediction', `the GPU switch is labelled "${await labelOf(page, 'carafe.use_gpu')}"`);
    await setSwitch(page, 'carafe.use_gpu', true);
    await page.getByRole('radio', { name: /Upload my own library/ }).check();
    must(same(await fieldsOnPage(page), ['spectral_library']), `upload: ${(await fieldsOnPage(page)).join(', ')}`);
    uploadNextEnabled = await next(page).isEnabled();
    await page.getByRole('radio', { name: /Predict without tuning/ }).check();
    await expect(next(page)).toBeEnabled();
    await next(page).click();
    must((await wizardTitle(page)) === 'Modifications', `after "Predict without tuning" comes "${await wizardTitle(page)}"`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('radio', { name: /Predict without tuning/ })).toBeChecked();
    await walk(page, 'Review your config', {});
    await expectSettings(page, /carafe\.use_gpu = true/, 'the GPU choice of "Predict without tuning" in the Review preview');
    return 'tuned and untuned: carafe.use_gpu, osprey.library_params; upload: spectral_library; GPU without tuning reaches the preview';
  });
  await closePage(page);

  page = await openPage();
  await check('7.4b', 'EXTRA: "Upload my own library" with the path left empty does not go on as if a library were given', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Spectral library', { engine: /^Osprey/ });
    await page.getByRole('radio', { name: /Upload my own library/ }).check();
    const enabled = await next(page).isEnabled();
    if (!enabled) return 'Next is disabled until a path is typed';
    const titles = await walk(page, 'Review your config', {});
    const review = await settings(page);
    const warned = await warningTexts(page);
    const errors = await issueTexts(page);
    await shot(page, '07-wizard-upload-empty-review', { fullPage: true });
    must(
      errors.length > 0,
      `Next is enabled with "Upload my own library" chosen and no path; the walk goes on (${titles.slice(1, 3).join(' > ')} …) and the Review screen has no error, ` +
        `${/spectral_library/.test(review) ? 'a' : 'no'} spectral_library line, and the warnings of a prediction nobody chose: ${warned.map((w) => w.slice(0, 70)).join(' | ')}`,
    );
    return `Next is enabled, and the Review screen refuses the state: ${errors.join(' | ').slice(0, 200)}`;
  });
  await closePage(page);

  page = await openPage();
  await check('7.5', 'Bruker .d.zip: the Osprey card is disabled and the reason names Osprey; an Osprey chosen earlier is set back to DIA-NN', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Search engine', { engine: null });
    await page.getByRole('radio', { name: /^Osprey/ }).check();
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeChecked();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    must((await wizardTitle(page)) === 'Spectra file format', `two steps back is "${await wizardTitle(page)}"`);
    await page.getByRole('radio', { name: /Bruker \.d\.zip/ }).check();
    await next(page).click();
    must((await wizardTitle(page)) === 'Search engine', `after the Bruker format comes "${await wizardTitle(page)}"`);
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^EncyclopeDIA/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^DIA-NN/ })).toBeChecked();
    const reason = (await page.locator('main div.border-amber-200').first().innerText()).replace(/\s+/g, ' ');
    must(/Osprey/.test(reason), `the reason does not name Osprey: ${reason}`);
    await shot(page, '07-wizard-engine-dzip', { fullPage: true });
    must(!(await fieldsOnPage(page)).some((p) => p.startsWith('osprey.')), 'Osprey fields are shown after the engine was set back to DIA-NN');
    return reason;
  });
  await closePage(page);

  page = await openPage();
  await check('7.6', 'PDC mode: the Osprey card is disabled', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    const titles = await walk(page, 'Search engine', { pdc: true });
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^DIA-NN/ })).toBeChecked();
    const reason = (await page.locator('main div.border-amber-200').first().innerText()).replace(/\s+/g, ' ');
    await shot(page, '07-wizard-engine-pdc', { fullPage: true });
    return `${titles.join(' > ')}\n        ${reason}`;
  });
  await closePage(page);

  page = await openPage();
  await check('7.7', 'vendor RAW read directly: Osprey and DIA-NN can be chosen, EncyclopeDIA and Cascadia cannot; the reason says "DIA-NN or Osprey"', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Search engine', { direct: true });
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeEnabled();
    await expect(page.getByRole('radio', { name: /^DIA-NN/ })).toBeEnabled();
    await expect(page.getByRole('radio', { name: /^EncyclopeDIA/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^Cascadia/ })).toBeDisabled();
    const reason = (await page.locator('main div.border-amber-200').first().innerText()).replace(/\s+/g, ' ');
    must(/DIA-NN or Osprey required/.test(reason), `the reason: ${reason}`);
    await page.getByRole('radio', { name: /^Osprey/ }).check();
    await walk(page, 'Review your config', { library: /Predict without tuning/ });
    await expectSettings(page, /use_vendor_raw = true/, 'use_vendor_raw in the Review preview');
    await expectSettings(page, /search_engine = 'osprey'/, 'the engine in the Review preview');
    const errors = await issueTexts(page);
    must(errors.length === 0, `errors on Review: ${errors.join(' | ')}`);
    return reason;
  });
  await closePage(page);

  page = await openPage();
  let batchesNext = null;
  await check('7.8', 'named batches: the wizard\'s Input data screen lets go once a batch has a name and a path', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Input data', {});
    await page.getByRole('radio', { name: 'Named batches' }).check();
    await page.getByLabel('Batch 1 name').fill('Plate1');
    await page.getByLabel('Batch 1 path').fill('/data/plate1');
    await expectSettingsOfStore(page, 'quant_spectra_dir', (v) => v?.kind === 'batch-map' && v.entries?.[0]?.name === 'Plate1' && v.entries[0].paths?.[0] === '/data/plate1');
    await page.waitForTimeout(300);
    batchesNext = await next(page).isEnabled();
    await shot(page, '07-wizard-input-batches', { fullPage: true });
    must(batchesNext, 'Next stays disabled on "Input data" with the batch Plate1 = /data/plate1 filled in (the store holds the batch map): the wizard cannot be walked with named batches, whatever the engine');
    return 'Next is enabled';
  });
  await check('7.8b', 'named batches: Osprey and DIA-NN can be chosen, EncyclopeDIA and Cascadia cannot, and the Review screen has no error', async () => {
    if (!batchesNext) {
      // Next does not let go (7.8). The way round: a single directory first,
      // then back over the progress strip, named batches, and forward over
      // the strip.
      await page.getByRole('radio', { name: 'Single directory' }).check();
      await walk(page, 'Search engine', {});
      await page.locator('aside[aria-label="Wizard progress"] button', { hasText: 'Inputs' }).click();
      must((await wizardTitle(page)) === 'Input data', `the strip went to "${await wizardTitle(page)}"`);
      await page.getByRole('radio', { name: 'Named batches' }).check();
      await page.getByLabel('Batch 1 name').fill('Plate1');
      await page.getByLabel('Batch 1 path').fill('/data/plate1');
      const engineStep = page.locator('aside[aria-label="Wizard progress"] button', { hasText: 'Engine' });
      if (!(await engineStep.isEnabled())) {
        throw new Unreachable('not reachable: Next on "Input data" stays disabled with named batches (7.8), and the Engine step of the progress strip is disabled too');
      }
      await engineStep.click();
    } else {
      // The walk fills "Input data" again when it starts there: as batches.
      await walk(page, 'Search engine', { batches: true });
    }
    must((await wizardTitle(page)) === 'Search engine', `the screen is "${await wizardTitle(page)}"`);
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeEnabled();
    await expect(page.getByRole('radio', { name: /^DIA-NN/ })).toBeEnabled();
    await expect(page.getByRole('radio', { name: /^EncyclopeDIA/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^Cascadia/ })).toBeDisabled();
    const reason = (await page.locator('main div.border-amber-200').first().innerText()).replace(/\s+/g, ' ');
    must(/DIA-NN or Osprey required/.test(reason) && /Skyline document per batch/.test(reason), `the reason: ${reason}`);
    await shot(page, '07-wizard-engine-batches', { fullPage: true });
    await page.getByRole('radio', { name: /^Osprey/ }).check();
    await walk(page, 'Review your config', { library: /Predict without tuning/ });
    const errors = await issueTexts(page);
    must(errors.length === 0, `errors on Review: ${errors.join(' | ')}`);
    await expectSettings(page, /'Plate1': '\/data\/plate1'/, 'the batch in the Review preview');
    return `${batchesNext ? '' : '(reached over the progress strip) '}${reason}`;
  });
  await closePage(page);

  page = await openPage();
  await check('7.9', 'EXTRA: the wizard\'s texts about reading RAW directly and about Bruker data name Osprey where they name the engines', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Spectra file format', {});
    const format = (await page.locator('main').innerText()).split('\n').filter((l) => /DIA-NN|EncyclopeDIA/.test(l));
    const stale = format.filter((l) => !/Osprey/.test(l));
    await shot(page, '07-wizard-format-texts', { fullPage: true });
    must(stale.length === 0, `the "Spectra file format" screen names the engines without Osprey: ${stale.map((l) => `"${l.trim()}"`).join(' / ')}`);
    return format.join(' / ');
  });
  await closePage(page);

  page = await openPage();
  await check('7.10', 'EXTRA: a wizard walked with DIA-NN and Carafe, then with Osprey: the Carafe step\'s values typed first are not written, the training file is', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Carafe input', { library: /Generate with Carafe/ });
    await select(page, 'carafe.source').selectOption('file');
    await typeInto(page, 'carafe.spectra_file', '/train/sample_05.raw');
    await page.getByRole('button', { name: /Advanced Carafe options/ }).click();
    await typeInto(page, 'carafe.cli_options', '-fdr 0.01 -cor 0.9');
    // Back to the engine screen, and to Osprey.
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Back', exact: true }).click();
    must((await wizardTitle(page)) === 'Search engine', `three steps back is "${await wizardTitle(page)}"`);
    await page.getByRole('radio', { name: /^Osprey/ }).check();
    const titles = await walk(page, 'Review your config', {});
    must(titles.includes('Training files') && !titles.includes('Carafe input') && !titles.includes('Empirical library'), `screens: ${titles.join(' > ')}`);
    const review = await settings(page);
    must(!/cli_options/.test(review), 'carafe.cli_options is in the Review preview with Osprey');
    must(/spectra_file = '\/train\/sample_05\.raw'/.test(review), 'the training file is not in the Review preview');
    const errors = await issueTexts(page);
    must(errors.length === 0, `errors on Review: ${errors.join(' | ')}`);
    return `screens after the change to Osprey: ${titles.join(' > ')}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 8. Edit and Apply in the preview
// ---------------------------------------------------------------------------

async function group8() {
  const page = await openPage();
  await makeOsprey(page);
  await setTrainingFile(page, '/train/sample_05.raw');
  const editor = page.getByLabel('Edit config text');
  const apply = preview(page).getByRole('button', { name: 'Apply', exact: true });
  // A fresh config has the generated profiles block, which an Apply keeps
  // verbatim and says so (CLAUDE.md §11): that notice is expected.
  const applyAndConfirm = async (allowed) => {
    await apply.click();
    await page.waitForTimeout(300);
    let groups = [];
    let notes = [];
    if ((await page.getByRole('dialog').count()) > 0) {
      const dialog = page.getByRole('dialog');
      groups = await dialog.locator('details > summary').allInnerTexts();
      notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
      const unexpected = groups.filter((g) => !allowed.some((a) => a.test(g)));
      must(unexpected.length === 0, `Apply showed a dialog with: ${groups.join(', ')}`);
      await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    }
    await expect(editor).toHaveCount(0);
    return { groups, notes };
  };

  await check('8.1', 'Edit, an osprey.run_fdr = 0.05 line typed into params, Apply: the field shows 0.05 and the preview has the line', async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    must(text.includes('params {\n'), 'the editor text has no "params {" line');
    must(/search_engine = 'osprey'/.test(text), "the editor text has no search_engine = 'osprey'");
    await editor.fill(text.replace('params {\n', 'params {\n    osprey.run_fdr = 0.05\n'));
    await shot(page, '08-edit-osprey');
    const { groups } = await applyAndConfirm([/^1 item preserved verbatim$/]);
    await setAdvanced(page, true);
    await expect(numberInput(page, 'osprey.run_fdr')).toHaveValue('0.05');
    await expectSettings(page, /^\s*osprey\.run_fdr = 0\.05$/m, 'osprey.run_fdr = 0.05 in the preview');
    await expect(select(page, 'search_engine')).toHaveValue('osprey');
    await expect(textInput(page, 'carafe.spectra_file')).toHaveValue('/train/sample_05.raw');
    await expectIssueCount(page, 0);
    return `the field shows 0.05${groups.length ? `; Apply asked to confirm (${groups.join(', ')})` : ''}`;
  });

  await check('8.2', 'Edit, an osprey block with three settings and a refused option, Apply: the fields show them and the banner refuses the option', async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    must(/osprey\.run_fdr = 0\.05/.test(text), 'the editor text has no osprey.run_fdr line');
    await editor.fill(text.replace(/^\s*osprey\.run_fdr = 0\.05$/m, "    osprey {\n        run_fdr = 0.02\n        resolution = 'unit'\n        search_params = '--threads 4'\n    }"));
    await applyAndConfirm([/preserved verbatim$/]);
    await expect(numberInput(page, 'osprey.run_fdr')).toHaveValue('0.02');
    await expect(select(page, 'osprey.resolution')).toHaveValue('unit');
    await expect(textInput(page, SEARCH)).toHaveValue('--threads 4');
    await expect(errorWith(page, 'The Osprey search parameters hold options that cannot be set there')).toHaveCount(1);
    await expect(downloadButton(page)).toBeDisabled();
    await typeInto(page, SEARCH, '');
    await expectIssueCount(page, 0);
    return 'run_fdr 0.02, resolution unit, search_params refused by the rule after Apply';
  });

  await check('8.3', 'Edit, a carafe.cli_options line typed into an Osprey config with training files, Apply: the dialog has the note and the line is not written', async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    await editor.fill(text.replace('params {\n', "params {\n    carafe.cli_options = '-cor 0.9'\n"));
    const { notes } = await applyAndConfirm([/preserved verbatim$/, /loaded with notes$/]);
    must(notes.some((n) => /^carafe\.cli_options — not used with Osprey/.test(n)), `the notes of the dialog: ${JSON.stringify(notes)}`);
    await expectNoSettings(page, /cli_options/, 'no carafe.cli_options in the preview');
    await expectIssueCount(page, 0);
    return notes[0].slice(0, 160);
  });

  await check('8.4', "EXTRA: Edit, search_engine = 'Osprey' (the capital spelling the schema also has), Apply: the form treats it as Osprey", async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    await editor.fill(text.replace("search_engine = 'osprey'", "search_engine = 'Osprey'"));
    await applyAndConfirm([/preserved verbatim$/]);
    await expectSettings(page, /search_engine = 'Osprey'/, "search_engine = 'Osprey' in the preview");
    const fields = await fieldsOnPage(page);
    must(OSPREY_COMMON.every((p) => fields.includes(p)), `the Osprey fields are not shown: ${fields.filter((p) => p.startsWith('osprey.')).join(', ')}`);
    must((await labelOf(page, 'use_carafe')) === "Tune Osprey's prediction on your files", `the switch is labelled "${await labelOf(page, 'use_carafe')}"`);
    await typeInto(page, 'fasta', '/db/human.faa');
    await expect(errorWith(page, 'Osprey predicts a library only from a FASTA')).toHaveCount(1);
    await typeInto(page, 'fasta', '/db/human.fasta');
    const shown = await select(page, 'search_engine').evaluate((el) => ({ value: el.value, text: el.selectedOptions[0]?.textContent ?? '' }));
    info('8.4', `the engine select displays "${shown.text}" for search_engine = 'Osprey' (asserted in 4x.5)`);
    return `fields and rules as for osprey`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 9. A saved draft
// ---------------------------------------------------------------------------

async function group9() {
  const page = await openPage();
  await check('9.1', 'an Osprey state put into the form is there after a reload: engine, training file, an advanced field, the preview', async () => {
    await makeOsprey(page);
    await setTrainingFile(page, '/train/sample_05.raw');
    await setAdvanced(page, true);
    await numberInput(page, 'osprey.run_fdr').fill('0.05');
    await select(page, 'osprey.resolution').selectOption('hram');
    await typeInto(page, LIBRARY, '--enzyme 1 --miss-c 2');
    await setSwitch(page, 'carafe.use_gpu', true);
    await box(page, VARIABLE, 'Oxidation@M').check();
    await expectIssueCount(page, 0);
    const before = (await settings(page)).split('\n').slice(3).join('\n');
    const stored = await page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? 'null'), STORAGE_KEY);
    must(stored?.state?.values?.search_engine === 'osprey', `the stored draft has search_engine = ${stored?.state?.values?.search_engine}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Load config…' }).waitFor();
    await expect(select(page, 'search_engine')).toHaveValue('osprey');
    await expect(toggle(page, 'use_carafe')).toHaveAttribute('aria-checked', 'true');
    await expect(textInput(page, 'carafe.spectra_file')).toHaveValue('/train/sample_05.raw');
    must((await labelOf(page, 'carafe.spectra_file')) === 'Training file', `after the reload the field is labelled "${await labelOf(page, 'carafe.spectra_file')}"`);
    await expect(advancedToggle(page)).toHaveAttribute('aria-checked', 'true');
    await expect(numberInput(page, 'osprey.run_fdr')).toHaveValue('0.05');
    await expect(select(page, 'osprey.resolution')).toHaveValue('hram');
    await expect(textInput(page, LIBRARY)).toHaveValue('--enzyme 1 --miss-c 2');
    await expect(toggle(page, 'carafe.use_gpu')).toHaveAttribute('aria-checked', 'true');
    await expect(box(page, VARIABLE, 'Oxidation@M')).toBeChecked();
    const after = (await settings(page)).split('\n').slice(3).join('\n');
    must(before === after, 'the preview after the reload differs from the preview before');
    must((await page.locator('div.border-amber-300', { hasText: 'Your saved draft was updated' }).count()) === 0, 'a migration notice is shown for a draft of this version');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return `store version ${stored.version}; the preview is the same before and after`;
  });

  await check('9.2', 'Reset brings the form back to DIA-NN with no Osprey value left', async () => {
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(select(page, 'search_engine')).toHaveValue('diann');
    await expectNoSettings(page, /osprey/i, 'no osprey in the preview after Reset');
    const stored = await page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? 'null'), STORAGE_KEY);
    const left = Object.keys(stored?.state?.values ?? {}).filter((k) => k.startsWith('osprey.') || k.startsWith('carafe.'));
    must(left.length === 0, `left in the stored draft: ${left.join(', ')}`);
    return 'engine diann, nothing of Osprey stored';
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 10. Layout
// ---------------------------------------------------------------------------

async function group10() {
  // Osprey with training files in a directory, every field of the two
  // sections shown, and two Osprey errors in the banner.
  const seed = envelope({
    showAdvanced: true,
    values: {
      search_engine: 'osprey',
      use_carafe: true,
      'carafe.source': 'dir',
      'carafe.spectra_dir': '/data/training/astral-2026-12',
      'carafe.spectra_glob': '*.raw',
      fasta: '/db/human.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data/wide' },
      'osprey.resolution': 'hram',
      'osprey.fragment_tolerance': 15,
      'osprey.fragment_unit': 'ppm',
      [SEARCH]: '--threads 4 --run-fdr 0.05 --miss-c 2',
      [LIBRARY]: '--enzyme 1 --miss-c 1 --min-length 8 --max-length 30 --device gpu',
    },
  });

  for (const width of [1400, 1024, 420]) {
    const page = await openPage({ viewport: { width, height: 900 }, seed });
    const searchSection = page.locator('#section-search');
    const librarySection = page.locator('#section-library');
    const twoErrors = async () => {
      await expect(errorWith(page, 'The Osprey search parameters hold options that cannot be set there')).toHaveCount(1);
      await expect(errorWith(page, '--device cannot be set in the Osprey library prediction options')).toHaveCount(1);
      await expectIssueCount(page, 2);
    };

    await check(`10.${width}a`, `LAYOUT ${width} px: the Search engine and Spectral library sections with Osprey: no sideways scroll of the page, nothing past the edge, no label over its input`, async () => {
      await twoErrors();
      await expect(searchSection).toBeVisible();
      const fields = [...(await outline(page, 'search')), ...(await outline(page, 'library'))].filter((l) => !l.startsWith('##'));
      must(fields.length === 18, `${fields.length} fields in the two sections: ${fields.join(', ')}`);
      await shot(page, `10-${width}-search`, { target: searchSection });
      await shot(page, `10-${width}-library`, { target: librarySection });
      const sideways = await sidewaysScroll(page, `10.${width}a`, (t) => / in (section-search|section-library|field-(osprey|carafe|use_carafe|spectral_library|search_engine))/.test(t) || !/ in /.test(t));
      for (const [name, section] of [['Search engine', searchSection], ['Spectral library', librarySection]]) {
        const out = await overflowing(section);
        must(out.length === 0, `${name}: past the edge: ${out.slice(0, 4).join('; ')}`);
        const over = await overlapping(section);
        must(over.length === 0, `${name}: overlapping: ${over.slice(0, 4).join('; ')}`);
      }
      // Every label above (or beside) its control, never under or across it.
      const crossed = await page.locator('#section-search [id^="field-"], #section-library [id^="field-"]').evaluateAll((els) =>
        els
          .map((el) => {
            const label = el.querySelector('label');
            const control = el.querySelector('select, input, textarea, button[role="switch"]');
            if (!label || !control) return `${el.id}: no label or no control`;
            const l = label.getBoundingClientRect();
            const c = control.getBoundingClientRect();
            return l.bottom <= c.top + 1 ? null : `${el.id}: the label ends at ${Math.round(l.bottom)}, its control starts at ${Math.round(c.top)}`;
          })
          .filter((x) => x !== null),
      );
      must(crossed.length === 0, `labels not above their controls: ${crossed.join('; ')}`);
      return `${fields.length} fields; ${sideways > 0 ? `a sideways scroll of ${sideways} px that is not from these sections (NOTE)` : 'no sideways scroll'}`;
    });

    await check(`10.${width}b`, `LAYOUT ${width} px: the banner with two Osprey errors: nothing past its edge, and after a click on each at least half of the field is clear of the banner`, async () => {
      await twoErrors();
      await toTop(page);
      const out = await overflowing(summary(page));
      must(out.length === 0, `past the edge of the banner: ${out.slice(0, 4).join('; ')}`);
      const b = await summary(page).boundingBox();
      await shot(page, `10-${width}-banner`);
      const reached = [];
      const hidden = [];
      for (const [text, path, name] of [
        ['The Osprey search parameters hold options', SEARCH, 'search'],
        ['--device cannot be set', LIBRARY, 'library'],
      ]) {
        const r = await clickReaches(page, errorWith(page, text), path);
        await shot(page, `10-${width}-click-${name}`);
        reached.push(`${path}: ${r.covered} of ${r.fieldHeight} px under the banner`);
        if (r.covered > r.fieldHeight / 2) hidden.push(`${path} (${r.covered} of ${r.fieldHeight} px)`);
      }
      const share = `the banner with 2 Osprey errors and 1 warning is ${Math.round(b.height)} px high, ${Math.round((100 * b.height) / 900)}% of the window`;
      info(`10.${width}b`, `${width} x 900: ${share}`);
      must(hidden.length === 0, `${share}. After a click on its error the field is under the banner: ${hidden.join('; ')}`);
      return reached.join('; ');
    });
    await closePage(page);
  }

  // The wizard's engine cards and its training files screen, narrow.
  const page = await openPage({ viewport: { width: 420, height: 900 } });
  await check('10.420c', 'LAYOUT 420 px: the wizard\'s Search engine screen with four cards and the Osprey fields, and its Training files screen: nothing past the edge, no sideways scroll', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Search engine', {});
    await page.getByRole('radio', { name: /^Osprey/ }).check();
    await page.getByRole('button', { name: /Advanced options/ }).click();
    await shot(page, '10-420-wizard-engine', { fullPage: true });
    await sidewaysScroll(page, '10.420c', () => true);
    let out = await overflowing(page.locator('main'));
    must(out.length === 0, `Search engine screen: past the edge: ${out.slice(0, 4).join('; ')}`);
    await walk(page, 'Training files', { library: /Predict, tuned/ });
    await select(page, 'carafe.source').selectOption('dir');
    await shot(page, '10-420-wizard-training', { fullPage: true });
    await sidewaysScroll(page, '10.420c', () => true);
    out = await overflowing(page.locator('main'));
    must(out.length === 0, `Training files screen: past the edge: ${out.slice(0, 4).join('; ')}`);
    const over = await overlapping(page.locator('main'));
    must(over.length === 0, `Training files screen: overlapping: ${over.slice(0, 4).join('; ')}`);
    return 'both screens inside the window';
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// 11. Accessibility basics
// ---------------------------------------------------------------------------

async function group11() {
  let page = await openPage();
  await check('11.1', 'every Osprey field, and every relabelled field, has a label that is tied to its control (label for = id), and the control has that accessible name', async () => {
    await setAdvanced(page, true);
    await makeOsprey(page);
    await setTrainingDir(page, '/train');
    const paths = [...OSPREY_COMMON, ...OSPREY_ADVANCED, 'use_carafe', 'carafe.source', 'carafe.spectra_dir', 'carafe.spectra_files', 'carafe.use_gpu', 'spectral_library'];
    const seen = [];
    const untied = [];
    const check1 = async (path) => {
      const r = await field(page, path).evaluate((el) => {
        const label = el.querySelector('label');
        const id = label?.getAttribute('for') ?? null;
        const control = id ? document.getElementById(id) : null;
        return {
          label: label?.textContent ?? null,
          id,
          tag: control ? control.tagName.toLowerCase() : null,
          role: control?.getAttribute('role') ?? null,
          inside: control ? el.contains(control) : false,
          type: control?.getAttribute('type') ?? null,
        };
      });
      if (!(r.label && r.id)) return void untied.push(`${path}: no label or no "for"`);
      if (!(r.tag !== null && r.inside)) {
        const ids = await field(page, path).locator('input, select, textarea').evaluateAll((els) => els.map((e) => e.id || `(${e.type}, no id)`));
        return void untied.push(`${path} ("${r.label}"): its label has for="${r.id}", which is ${r.tag === null ? 'the id of no element' : 'outside the field'}; the controls of the field are ${ids.join(', ')}`);
      }
      if (!['input', 'select', 'textarea', 'button'].includes(r.tag)) return void untied.push(`${path}: the label points at a <${r.tag}>`);
      const name = (await labelOf(page, path)).trim();
      const role = r.tag === 'select' ? 'combobox' : r.role === 'switch' ? 'switch' : r.type === 'number' ? 'spinbutton' : 'textbox';
      const byRole = field(page, path).getByRole(role, { name, exact: false });
      must((await byRole.count()) >= 1, `${path}: no ${role} with the accessible name "${name}"`);
      seen.push(`${path.replace(/^osprey\./, '')}→${role}`);
    };
    for (const path of paths) await check1(path);
    await select(page, 'carafe.source').selectOption('file');
    await check1('carafe.spectra_file');
    // The help button of a field names the field.
    for (const path of [SEARCH, 'use_carafe', 'carafe.use_gpu']) {
      const help = field(page, path).getByRole('button', { name: `Help: ${await labelOf(page, path)}` });
      must((await help.count()) === 1, `${path}: no help button named after its label`);
    }
    // The headings of the groups are headings.
    for (const heading of ['Osprey', 'Osprey training files', 'Osprey prediction']) {
      must((await page.getByRole('heading', { name: heading, exact: true }).count()) === 1, `no heading "${heading}"`);
    }
    must(untied.length === 0, `${seen.length} fields are tied to their label; not tied: ${untied.join('; ')}`);
    return seen.join(', ');
  });

  await check('11.2', 'the help of the relabelled switch is the Osprey text, and opens with the keyboard', async () => {
    const help = field(page, 'use_carafe').getByRole('button', { name: /^Help:/ });
    await help.focus();
    await page.keyboard.press('Enter');
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    const text = (await field(page, 'use_carafe').innerText()).replace(/\s+/g, ' ');
    must(/Have Osprey tune its prediction models on DIA files from your instrument/.test(text), `the help text: ${text.slice(0, 200)}`);
    must(!/Run Carafe to generate a spectral library/.test(text), 'the help is still the Carafe text');
    await shot(page, '11-help-tuning-switch');
    await page.keyboard.press('Escape');
    return text.slice(0, 160);
  });

  await check('11.3', 'the engine select and the tuning switch work with the keyboard alone', async () => {
    await setEngine(page, 'diann');
    await select(page, 'search_engine').focus();
    // Three options down from diann: osprey.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(select(page, 'search_engine')).toHaveValue('osprey');
    await expect(field(page, 'osprey.resolution')).toBeVisible();
    await toggle(page, 'use_carafe').focus();
    const before = await toggle(page, 'use_carafe').getAttribute('aria-checked');
    await page.keyboard.press('Space');
    await expect(toggle(page, 'use_carafe')).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
    await page.keyboard.press('Space');
    await expect(toggle(page, 'use_carafe')).toHaveAttribute('aria-checked', before);
    return 'ArrowDown ×3 on the engine select chooses osprey; Space toggles the switch';
  });
  await closePage(page);

  page = await openPage();
  await check('11.4', 'the wizard\'s engine cards are reached with Tab and chosen with the arrow keys: Osprey is the fourth, and a disabled Osprey card is skipped', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walk(page, 'Search engine', {});
    const radios = page.getByRole('radiogroup', { name: 'Search engine' }).getByRole('radio');
    await expect(radios).toHaveCount(4);
    const names = await page.getByRole('radiogroup', { name: 'Search engine' }).locator('label span.text-sm').allInnerTexts();
    must(same(names, ['DIA-NN', 'EncyclopeDIA', 'Cascadia', 'Osprey']), `the cards: ${names.join(', ')}`);
    // Tab from the top of the page until a radio of the group has the focus.
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.getAttribute('type') === 'radio' && document.activeElement.closest('[role="radiogroup"]')?.getAttribute('aria-label') === 'Search engine');
    }
    must(reached, 'no engine card got the focus in 40 presses of Tab');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /^Osprey/ })).toBeFocused();
    await expect(field(page, 'osprey.resolution')).toBeVisible();
    const ring = await page.getByRole('radio', { name: /^Osprey/ }).evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.boxShadow !== 'none' ? 'ring' : ''}${s.outlineStyle !== 'none' ? ' outline' : ''}`.trim();
    });
    must(ring !== '', 'the focused Osprey card shows no focus ring or outline');
    await shot(page, '11-wizard-osprey-keyboard');
    // The accessible name of the card holds the label and the description.
    const accessible = await page.getByRole('radio', { name: /^Osprey/ }).evaluate((el) => el.closest('label').textContent.replace(/\s+/g, ' ').trim());
    must(/^Osprey/.test(accessible) && /Thermo \.raw/.test(accessible), `the card's text: ${accessible}`);
    // Disabled for Bruker data: the arrow keys do not land on it.
    await page.getByRole('radio', { name: /^DIA-NN/ }).check();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('radio', { name: /Bruker \.d\.zip/ }).check();
    await next(page).click();
    await page.getByRole('radio', { name: /^DIA-NN/ }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: /^DIA-NN/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /^Osprey/ })).not.toBeChecked();
    return `Tab reaches the cards; ArrowDown ×3 chooses Osprey (${ring}); with Bruker data the arrow keys stay on DIA-NN`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'osprey-check-'));
  browser = await chromium.launch({ headless: true });
  console.log(`${await browser.version()} at ${URL}${PROOF ? `\nproof folder ${PROOF}` : ''}\n`);
  try {
    for (const [name, run] of [
      ['1', group1],
      ['2', group2],
      ['3', group3],
      ['12', group12],
      ['6', group6],
      ['7', group7],
      ['8', group8],
      ['9', group9],
      ['10', group10],
      ['11', group11],
      ['4', group4],
      ['4x', () => group4x(tmp)],
      ['5', group5],
    ]) {
      if (ONLY && !ONLY.includes(name)) continue;
      try {
        await run();
      } catch (err) {
        // Something outside a check (the setup of a group) went wrong.
        results.push({ id: `${name}-setup`, status: 'FAIL' });
        console.log(`FAIL  ${name}-setup  ${String(err?.message ?? err).replace(/\u001b\[[0-9;]*m/g, '').split('\n').slice(0, 8).join('\n        ')}`);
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
