// Browser checks of the Modifications work (CLAUDE.md §13): the section and
// its picker, the validation rules, loading old config files, the migration
// of an old saved draft, the wizard screen, the editable preview, and two
// files downloaded in the browser and given to a stub run of the workflow.
//
// Drives a running dev server in a real Chromium. Every check asserts its
// outcome in code, prints PASS or FAIL with one line of evidence, and the
// script exits non-zero when one fails. Checks A1 to H21 are the ones asked
// for when this was written (2026-12-24); "EXTRA" ones were added on the way,
// "LAYOUT" ones measure what the screenshots show. A NOTE line is a
// measurement with no right answer (the height of the validation banner, what
// the header does at 420 px). Screenshots go to screenshots/modifications/
// (desktop, 1400 px wide) and screenshots/modifications/narrow/ (420 px), to
// be looked at.
//
// Usage:  node scripts/modifications-check.mjs [--port 5173] [--proof <dir>] [--no-stub]
//
//   --proof <dir>  A folder with
//                    cases/released-*.config   files as release v0.1.11 wrote them
//                                              (checks D14, D15)
//                    run-one.sh <name>         one Nextflow stub run of a copy of the
//                                              workflow with cases/<name>.config, which
//                                              prints "<name> exit=<status>" and writes
//                                              runs/<name>/out.log (check H21)
//                    wf/test-resources/        the inputs of that copy (check H21)
//                  Without it those checks are reported as SKIPPED.
//   --no-stub      Download the two files of H21 but do not run the workflow.
//
// Requires `@playwright/test` and a Chromium it can start (in this project:
// `source tools/env.sh` of the umbrella directory first). Assumes `npm run dev`
// is already running on the chosen port.

import { chromium, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(__dirname, '..', 'screenshots', 'modifications');
const SHOTS_NARROW = join(SHOTS, 'narrow');

function option(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const PORT = Number(option('--port') ?? 5173);
// Made absolute: its paths are typed into the form, and a stub run starts in a folder of its own.
const PROOF = option('--proof') === null ? null : resolve(option('--proof'));
const RUN_STUB = !process.argv.includes('--no-stub');
const URL = `http://localhost:${PORT}/nf-skyline-dia-ms-config-gui/`;
const STORAGE_KEY = 'nf-skyline-dia-ms.config-builder.v1';
const STORE_VERSION = 13;

const DESKTOP = { width: 1400, height: 1000 };
const NARROW = { width: 420, height: 900 };

const SLATE_400 = 'rgb(100, 116, 139)'; // a greyed-out picker row (text-slate-500 since 2026-12-25)
const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';
const MAX = 'modifications.max_variable';
const SITE = 'diann.site_scoring';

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
    const message = String(err?.message ?? err)
      // Playwright colours its messages.
      .replace(/\u001b\[[0-9;]*m/g, '')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .slice(0, 12)
      .join('\n        ');
    results.push({ id, status: 'FAIL' });
    console.log(`FAIL  ${id}  ${title}\n        ${message}`);
    return false;
  }
}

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
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Load config…' }).waitFor();
  return page;
}

async function closePage(page) {
  await page.context().close();
}

// What createDefaultState() seeds (src/state/formState.ts). A stored draft has
// them; without `qc_report.report_format` the form has an error of its own.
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
const box = (page, list, entry) => field(page, list).getByRole('checkbox', { name: entry, exact: true });
const boxLabel = (page, list, entry) =>
  field(page, list)
    .locator('label')
    .filter({ has: page.getByRole('checkbox', { name: entry, exact: true }) });
const preview = (page) => page.locator('aside[aria-label="Config preview"]');
const downloadButton = (page) => preview(page).getByRole('button', { name: 'Download', exact: true });
const summary = (page) => page.locator('div.sticky.top-0.z-10');
// The errors of the banner (red). Its warnings (amber) do not block the
// download and are counted apart: a variable modification on the default
// DIA-NN 1.8.1 image always brings the site scoring warning with it.
const issues = (page) => summary(page).locator('ul li button.text-red-700');
const warnings = (page) => summary(page).locator('ul li button.text-amber-800');
// The banner's issues as one line each ("Error: ..." / "Warning: ...").
async function issueTexts(page) {
  return (await issues(page).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace(/^[!⚠] /, ''));
}
// Waits for exactly `n` issues, and says which ones there are otherwise.
async function expectIssueCount(page, n) {
  try {
    await expect(issues(page)).toHaveCount(n, { timeout: 4000 });
  } catch {
    const texts = await issueTexts(page);
    throw new Error(`${texts.length} issue(s) in the banner where ${n} were expected:\n${texts.map((t) => `- ${t.slice(0, 300)}`).join('\n')}`);
  }
}
const note = (page) => field(page, VARIABLE).locator('p.text-slate-500').last();
const section = (page) => page.locator('#section-modifications');

async function previewText(page) {
  return await preview(page).locator('pre').innerText();
}

// The file without its comment lines: the comments name the old options.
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
  await expect
    .poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 })
    .toBe(true);
}

async function expectNoSettings(page, pattern, message) {
  await expect
    .poll(async () => pattern.test(await settings(page)), { message, timeout: 4000 })
    .toBe(false);
}

async function colourOf(locator) {
  return await locator.evaluate((el) => getComputedStyle(el).color);
}

async function isGrey(page, entry) {
  return (await colourOf(boxLabel(page, VARIABLE, entry))) === SLATE_400;
}

async function tick(page, list, ...entries) {
  for (const e of entries) await box(page, list, e).check();
}

async function setCarafe(page, on) {
  const sw = field(page, 'use_carafe').getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(on));
}

async function typeInto(page, path, text) {
  await field(page, path).locator('input[type="text"]').first().fill(text);
}

// DIA-NN, Carafe off, a FASTA and a spectra folder: a form without an error.
async function makeValid(page, { fasta = '/db/human.fasta', spectra = '/data/wide', glob = null } = {}) {
  await setCarafe(page, false);
  await typeInto(page, 'fasta', fasta);
  await typeInto(page, 'quant_spectra_dir', spectra);
  if (glob !== null) await typeInto(page, 'quant_spectra_files', glob);
  await expect(downloadButton(page)).toBeEnabled();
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

async function shot(page, name, { narrow = false, target = null, fullPage = false } = {}) {
  const path = join(narrow ? SHOTS_NARROW : SHOTS, `${name}.png`);
  if (target) {
    // Cut out of a picture of the whole page: in a picture of the element
    // alone the sticky validation banner lies over whatever was scrolled
    // under it.
    await target.scrollIntoViewIfNeeded();
    const b = await target.boundingBox();
    const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
    // From the top of the page, where the banner is in its own place.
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

// ---------------------------------------------------------------------------
// The wizard, walked for General mode and DIA-NN with a Carafe input
// ---------------------------------------------------------------------------

// Clicks Next from the first screen until `until` is the screen's title, and
// fills in what a screen needs to let go. Returns the titles in order.
async function walkWizard(page, until, { onScreen = {} } = {}) {
  const titles = [];
  const title = () => page.locator('main h2').first().innerText();
  for (let i = 0; i < 25; i++) {
    const t = await title();
    titles.push(t);
    if (onScreen[t]) await onScreen[t]();
    if (t === until) return titles;
    if (t === 'Input data') await page.locator('main input[type="text"]').first().fill('/data/wide.mzML');
    if (t === 'Background FASTA') await page.locator('main input[type="text"]').first().fill('/db/human.fasta');
    if (t === 'Spectral library') await page.getByRole('radio', { name: /Generate with Carafe/ }).check();
    if (t === 'Carafe input') {
      await field(page, 'carafe.source').locator('select').selectOption('file');
      await field(page, 'carafe.spectra_file').locator('input[type="text"]').fill('/train/dda.mzML');
    }
    const next = page.getByRole('button', { name: 'Next', exact: true });
    await expect(next, `Next on the screen "${t}"`).toBeEnabled();
    await next.click();
    await expect.poll(title, { message: `leaving the screen "${t}"` }).not.toBe(t);
  }
  throw new Error(`"${until}" was not reached; screens: ${titles.join(' > ')}`);
}

// ---------------------------------------------------------------------------
// A. Fresh form
// ---------------------------------------------------------------------------

async function groupA() {
  const page = await openPage();

  await check('A1', 'a "Modifications" section between "Peptides and charges" and "Skyline document", in the left navigation too', async () => {
    const headings = await page.locator('main section > h2').allInnerTexts();
    const nav = await page.locator('nav[aria-label="Sections"]:visible button').allInnerTexts();
    for (const [what, list] of [['sections', headings], ['navigation', nav]]) {
      const i = list.indexOf('Modifications');
      must(i > 0, `${what}: no "Modifications" in ${JSON.stringify(list)}`);
      must(list[i - 1] === 'Peptides and charges', `${what}: "${list[i - 1]}" is before Modifications`);
      must(list[i + 1] === 'Skyline document', `${what}: "${list[i + 1]}" is after Modifications`);
    }
    must(!(await inViewport(page, section(page))), 'the section is in view before the navigation is clicked');
    await page.locator('nav[aria-label="Sections"]:visible button', { hasText: 'Modifications' }).click();
    await expect.poll(() => inViewport(page, section(page)), { message: 'the navigation entry scrolls to the section' }).toBe(true);
    await toTop(page);
    return `sections: … ${headings.slice(3, 6).join(' | ')} …; the navigation entry scrolls to the section`;
  });

  await check('A2', 'one fixed checkbox (Carbamidomethyl@C, ticked), 18 variable ones (none ticked), maximum and site scoring shown', async () => {
    const fixedBoxes = field(page, FIXED).getByRole('checkbox');
    await expect(fixedBoxes).toHaveCount(1);
    await expect(fixedBoxes.first()).toHaveAttribute('aria-label', 'Carbamidomethyl@C');
    await expect(fixedBoxes.first()).toBeChecked();
    const variableBoxes = field(page, VARIABLE).getByRole('checkbox');
    await expect(variableBoxes).toHaveCount(18);
    const ticked = await field(page, VARIABLE).locator('input[type="checkbox"]:checked').count();
    must(ticked === 0, `${ticked} variable checkboxes are ticked`);
    await expect(field(page, MAX).locator('label').first()).toHaveText('Maximum variable modifications per peptide');
    await expect(field(page, MAX).locator('input[type="number"]')).toBeVisible();
    await expect(field(page, SITE).locator('label').first()).toHaveText('DIA-NN site scoring');
    await expect(field(page, SITE).getByRole('switch')).toBeVisible();
    const labels = await variableBoxes.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    return `variable: ${labels.join(' ')}`;
  });

  await check('A2x', 'EXTRA: the site scoring switch of a fresh form shows the default it states ("Default: on")', async () => {
    const hint = await field(page, SITE).locator('p', { hasText: 'Default:' }).innerText();
    const shown = await field(page, SITE).getByRole('switch').getAttribute('aria-checked');
    must(/on/.test(hint), `the hint is "${hint}"`);
    must(shown === 'true', `the switch has aria-checked="${shown}" (drawn off) while the hint under it says "${hint}"`);
    return `aria-checked=${shown}, hint "${hint}"`;
  });

  await check('A3', "the preview has modifications.fixed = ['Carbamidomethyl@C'] and no variable, max_variable or site_scoring line", async () => {
    const text = await settings(page);
    must(/^\s*modifications\.fixed = \['Carbamidomethyl@C'\]$/m.test(text), 'no modifications.fixed line');
    for (const word of ['variable', 'max_variable', 'site_scoring']) {
      must(!text.includes(word), `a setting line has "${word}"`);
    }
    return text.split('\n').find((l) => l.includes('modifications')).trim();
  });

  await check('A4', 'the Search engine select offers exactly diann, encyclopedia, cascadia, osprey', async () => {
    const options = await field(page, 'search_engine').locator('select option').evaluateAll((els) => els.map((e) => e.value));
    must(JSON.stringify(options) === JSON.stringify(['diann', 'encyclopedia', 'cascadia', 'osprey']), `options: ${JSON.stringify(options)}`);
    return `options: ${options.join(', ')}`;
  });

  await shot(page, '01-fresh-full', { fullPage: true });
  await shot(page, '01-fresh-section', { target: section(page) });

  await check('A5a', 'with Carafe on (the default, nothing else set) the note under the variable picker names Carafe', async () => {
    await expect(field(page, 'use_carafe').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    const text = await note(page).innerText();
    must(/made by Carafe\b/.test(text), `the note is: "${text}"`);
    return text;
  });

  await check('A5b', 'with Carafe on and a Carafe input chosen the note names Carafe; Methyl is grey, Acetyl K is not', async () => {
    await field(page, 'carafe.source').locator('select').selectOption('file');
    await typeInto(page, 'carafe.spectra_file', '/train/dda.mzML');
    await expect(note(page)).toContainText('made by Carafe.');
    must(await isGrey(page, 'Methyl@K'), 'Methyl@K is not grey');
    must(await isGrey(page, 'Gln->pyro-Glu@N-term:Q'), 'Gln->pyro-Glu@N-term:Q is not grey');
    must(!(await isGrey(page, 'Acetyl@K')), 'Acetyl@K is grey');
    must(!(await isGrey(page, 'Phospho@S')), 'Phospho@S is grey');
    await shot(page, '02-note-carafe', { target: section(page) });
    return await note(page).innerText();
  });

  await check('A5c', "Carafe off: the note names DIA-NN's library predictor; Methyl and Acetyl K are grey", async () => {
    await setCarafe(page, false);
    await expect(note(page)).toContainText("made by DIA-NN's library predictor.");
    must(await isGrey(page, 'Methyl@K'), 'Methyl@K is not grey');
    must(await isGrey(page, 'Acetyl@K'), 'Acetyl@K is not grey');
    must(!(await isGrey(page, 'Acetyl@Protein_N-term')), 'Acetyl@Protein_N-term is grey');
    await shot(page, '03-note-diann', { target: section(page) });
    return await note(page).innerText();
  });

  await check('A5d', 'a spectral library path typed: the note says a library of your own; no row is grey', async () => {
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expect(note(page)).toContainText('a spectral library of your own');
    const grey = [];
    for (const label of await field(page, VARIABLE).locator('ul').first().locator('label').all()) {
      if ((await colourOf(label)) === SLATE_400) grey.push(await label.getAttribute('title'));
    }
    must(grey.length === 0, `grey rows: ${grey.join(', ')}`);
    await shot(page, '04-note-library', { target: section(page) });
    return await note(page).innerText();
  });

  await closePage(page);

  const pdc = await openPage();
  await check('Ax1', 'EXTRA: PDC mode has the section and its four fields too', async () => {
    await pdc.getByRole('radio', { name: 'PDC Study' }).click();
    await expect(pdc.getByRole('radio', { name: 'PDC Study' })).toHaveAttribute('aria-checked', 'true');
    const headings = await pdc.locator('main section > h2').allInnerTexts();
    const i = headings.indexOf('Modifications');
    must(i > 0 && headings[i - 1] === 'Peptides and charges' && headings[i + 1] === 'Skyline document', `sections in PDC mode: ${headings.join(' | ')}`);
    for (const path of [FIXED, VARIABLE, MAX, SITE]) await expect(field(pdc, path)).toHaveCount(1);
    await tick(pdc, VARIABLE, 'Phospho@S');
    await expectSettings(pdc, /variable = \['Phospho@S'\]/, 'the tick reaches the preview in PDC mode');
    return `sections: ${headings.join(' | ')}`;
  });
  await closePage(pdc);
}

// ---------------------------------------------------------------------------
// B. Editing
// ---------------------------------------------------------------------------

async function groupB() {
  const page = await openPage();
  // A form without an error, so that "Download is disabled" in B9 is the
  // doing of the maximum alone.
  await makeValid(page);

  await check('B6', "Phospho S, T, Y and Oxidation M ticked: a modifications { } block with variable = ['Oxidation@M', 'Phospho@STY']; maximum 2: max_variable = 2", async () => {
    await tick(page, VARIABLE, 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'Oxidation@M');
    await expectSettings(page, /modifications \{[^}]*\n\s*variable = \['Oxidation@M', 'Phospho@STY'\]\n[^}]*\}/, 'the variable line in a modifications block');
    await field(page, MAX).locator('input[type="number"]').fill('2');
    await expectSettings(page, /modifications \{[^}]*\n\s*max_variable = 2\n[^}]*\}/, 'max_variable = 2 in the block');
    const text = await settings(page);
    const blockText = /modifications \{[^}]*\}/.exec(text)[0];
    await shot(page, '05-edited-section', { target: section(page) });
    return blockText.replace(/\s*\n\s*/g, ' ');
  });

  await check('B7', "the fixed checkbox unticked: fixed = []; ticked again: fixed = ['Carbamidomethyl@C']", async () => {
    await box(page, FIXED, 'Carbamidomethyl@C').uncheck();
    await expectSettings(page, /^\s*fixed = \[\]$/m, 'fixed = []');
    await expect(box(page, FIXED, 'Carbamidomethyl@C'), 'the row stays, to be ticked again').toHaveCount(1);
    await box(page, FIXED, 'Carbamidomethyl@C').check();
    await expectSettings(page, /^\s*fixed = \['Carbamidomethyl@C'\]$/m, "fixed = ['Carbamidomethyl@C']");
    return 'fixed = [] then fixed = [\'Carbamidomethyl@C\']';
  });

  const site = field(page, SITE).getByRole('switch');
  await check('B8a', 'site scoring turned off with one click (its default is on): the preview has diann.site_scoring = false', async () => {
    const before = await site.getAttribute('aria-checked');
    await site.click();
    const after = await site.getAttribute('aria-checked');
    const line = (await settings(page)).split('\n').find((l) => l.includes('site_scoring'))?.trim() ?? '(no site_scoring line)';
    must(/^diann\.site_scoring = false$/.test(line), `the switch went from aria-checked=${before} to ${after}, and the preview has: ${line}`);
    return line;
  });

  await check('B8b', 'the switch brought to off: the preview has diann.site_scoring = false, dotted, on its own line', async () => {
    if ((await site.getAttribute('aria-checked')) === 'true') await site.click();
    await expect(site).toHaveAttribute('aria-checked', 'false');
    await expectSettings(page, /^    diann\.site_scoring = false$/m, 'diann.site_scoring = false');
    return 'diann.site_scoring = false';
  });

  await check('B8c', 'engine encyclopedia: the site scoring field disappears', async () => {
    await field(page, 'search_engine').locator('select').selectOption('encyclopedia');
    await expect(field(page, SITE)).toHaveCount(0);
    await expect(field(page, MAX)).toHaveCount(1);
    const line = (await settings(page)).split('\n').find((l) => l.includes('site_scoring'))?.trim() ?? '(no site_scoring line)';
    await field(page, 'search_engine').locator('select').selectOption('diann');
    await expect(field(page, SITE)).toHaveCount(1);
    return `field gone; with encyclopedia the preview has: ${line}`;
  });

  await check('B9', 'maximum 6: the field shows an error and Download is disabled', async () => {
    await expect(downloadButton(page), 'Download before the 6').toBeEnabled();
    await field(page, MAX).locator('input[type="number"]').fill('6');
    const alert = field(page, MAX).getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(downloadButton(page)).toBeDisabled();
    const text = await alert.innerText();
    await shot(page, '06-max-6', { target: section(page) });
    await field(page, MAX).locator('input[type="number"]').fill('5');
    await expect(downloadButton(page), 'Download with 5').toBeEnabled();
    return `error: "${text}"; Download disabled, enabled again with 5`;
  });

  await check('Bx1', 'EXTRA: a tick survives a reload, and Reset brings back the defaults', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await expect(box(page, VARIABLE, 'Phospho@T')).toBeChecked();
    await expect(box(page, VARIABLE, 'Oxidation@M')).toBeChecked();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(field(page, VARIABLE).locator('input[type="checkbox"]:checked')).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
    await expectSettings(page, /^\s*modifications\.fixed = \['Carbamidomethyl@C'\]$/m, 'the default fixed line');
    return 'ticks kept over a reload; Reset: none ticked, fixed ticked';
  });

  await check('Bx2', 'EXTRA: a picker checkbox is toggled with the keyboard (Space)', async () => {
    await box(page, VARIABLE, 'GG@K').focus();
    await page.keyboard.press('Space');
    await expect(box(page, VARIABLE, 'GG@K')).toBeChecked();
    await expectSettings(page, /variable = \['GG@K'\]/, "variable = ['GG@K']");
    return "Space on GlyGly K: variable = ['GG@K']";
  });

  await closePage(page);
}

// ---------------------------------------------------------------------------
// C. Validation
// ---------------------------------------------------------------------------

async function groupC() {
  let page = await openPage();
  await makeValid(page);
  await expectIssueCount(page, 0);

  await check('C10', "Acetyl K: an error naming \"DIA-NN's library predictor cannot do Acetyl@K\", Download disabled, a click on it scrolls to the picker, a library path clears it", async () => {
    must(await isGrey(page, 'Acetyl@K'), 'Acetyl@K is not grey before it is ticked');
    await tick(page, VARIABLE, 'Acetyl@K');
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText("DIA-NN's library predictor cannot do Acetyl@K");
    await expect(downloadButton(page)).toBeDisabled();
    const message = (await issueTexts(page))[0];
    await toTop(page);
    must(!(await inViewport(page, field(page, VARIABLE))), 'the picker is in view before the click');
    await issues(page).first().click();
    await expect.poll(() => inViewport(page, field(page, VARIABLE)), { message: 'the picker comes into view' }).toBe(true);
    await page.waitForTimeout(600);
    await shot(page, '10-acetyl-k-error');
    await typeInto(page, 'spectral_library', '/lib/mine.dlib');
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    return message.slice(0, 200) + '…';
  });

  await check('C11', 'with a library, Acetyl K and Trimethyl K: the same-mass error', async () => {
    await expect(box(page, VARIABLE, 'Acetyl@K')).toBeChecked();
    await tick(page, VARIABLE, 'Trimethyl@K');
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText('Two modifications of the same whole-number mass on one residue');
    await expect(downloadButton(page)).toBeDisabled();
    const message = (await issueTexts(page))[0];
    await toTop(page);
    await shot(page, '11-same-mass');
    return message.slice(0, 160) + '…';
  });
  await closePage(page);

  page = await openPage({
    seed: envelope({
      values: {
        use_carafe: false,
        search_engine: 'diann',
        fasta: '/db/human.fasta',
        quant_spectra_dir: { kind: 'single', path: '/data/wide' },
        'diann.fasta_digest_params': '--il-eq --unimod4',
      },
    }),
  });
  await check('C12', '--unimod4 in the digest string with advanced options off: the error appears, and a click turns advanced options on and scrolls to the field', async () => {
    const advanced = page.locator('#toggle-advanced');
    await expect(advanced).toHaveAttribute('aria-checked', 'false');
    await expect(field(page, 'diann.fasta_digest_params')).toHaveCount(0);
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText('--unimod4 cannot be set in the');
    await expect(downloadButton(page)).toBeDisabled();
    const message = (await issueTexts(page))[0];
    await issues(page).first().click();
    await expect(advanced).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => inViewport(page, field(page, 'diann.fasta_digest_params')), { message: 'the digest field comes into view' }).toBe(true);
    await page.waitForTimeout(600);
    await shot(page, '12-digest-unimod4');
    return message.slice(0, 160) + '…';
  });
  await closePage(page);

  page = await openPage();
  await makeValid(page);
  await check('C13', 'engine cascadia with the fixed modification unticked: the Cascadia error', async () => {
    await field(page, 'search_engine').locator('select').selectOption('cascadia');
    await box(page, FIXED, 'Carbamidomethyl@C').uncheck();
    await expect(issues(page).filter({ hasText: 'Cascadia needs carbamidomethylated cysteine as the fixed modification' })).toHaveCount(1);
    await expect(downloadButton(page)).toBeDisabled();
    const all = await issueTexts(page);
    await expect(note(page)).toContainText("made by Cascadia's model.");
    must(await isGrey(page, 'Phospho@S'), 'Phospho@S is not grey for Cascadia');
    must(!(await isGrey(page, 'Deamidated@N')), 'Deamidated@N is grey for Cascadia');
    await page.locator('nav[aria-label="Sections"]:visible button', { hasText: 'Modifications' }).click();
    await page.waitForTimeout(600);
    await shot(page, '13-cascadia');
    return `${all.length} issue(s): ${all.map((t) => t.slice(0, 90)).join(' | ')}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// D. Loading files
// ---------------------------------------------------------------------------

async function groupD(tmp) {
  const cases = PROOF ? join(PROOF, 'cases') : null;
  const released = (name) => (cases ? join(cases, name) : null);

  const carafePhospho = released('released-carafe-diann-phospho.config');
  if (!carafePhospho || !existsSync(carafePhospho)) {
    skip('D14', 'released-carafe-diann-phospho.config', 'no --proof folder with cases/released-carafe-diann-phospho.config');
  } else {
    const page = await openPage();
    await check('D14', 'released-carafe-diann-phospho.config: three notes, nothing of them discarded; after Load the ticks, maximum 2, no old setting; the two option strings are refused, and Download is enabled once they are emptied', async () => {
      const dialog = await loadFile(page, carafePhospho);
      const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
      await shot(page, '14-dialog-carafe-phospho');
      must(notes.length === 3, `${notes.length} notes: ${JSON.stringify(notes)}`);
      must(
        /^carafe\.include_phosphorylation, carafe\.include_oxidized_methionine, carafe\.max_mod_option were removed.*modifications\.variable = \['Oxidation@M', 'Phospho@STY'\] and modifications\.max_variable = 2/.test(notes[0]),
        `first note: ${notes[0]}`,
      );
      must(/^--unimod4 was removed from diann\.fasta_digest_params/.test(notes[1]), `second note: ${notes[1]}`);
      must(/^-fixMod 1 was removed from carafe\.cli_options/.test(notes[2]), `third note: ${notes[2]}`);
      const discarded = await group(dialog, 'discarded').allInnerTexts();
      must(
        !/include_phosphorylation|include_oxidized_methionine|max_mod_option|unimod4|fixMod/.test(discarded.join('\n')),
        `under "discarded": ${discarded.join(' ')}`,
      );
      const summaries = await dialog.locator('details > summary').allInnerTexts();
      await confirmLoad(page);
      for (const e of ['Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y']) await expect(box(page, VARIABLE, e)).toBeChecked();
      await expect(field(page, VARIABLE).locator('input[type="checkbox"]:checked')).toHaveCount(4);
      await expect(field(page, MAX).locator('input[type="number"]')).toHaveValue('2');
      await expect(box(page, FIXED, 'Carbamidomethyl@C')).toBeChecked();
      const text = await settings(page);
      const old = /include_phosphorylation|include_oxidized_methionine|max_mod_option|--unimod4|-fixMod/.exec(text);
      must(old === null, `a setting line still has ${old?.[0]}`);
      must(/variable = \['Oxidation@M', 'Phospho@STY'\]/.test(text) && /max_variable = 2/.test(text), 'the modifications block is not in the preview');
      await emptyOldStrings(page, 2);
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      await expect(note(page)).toContainText('made by Carafe.');
      await page.locator('nav[aria-label="Sections"]:visible button', { hasText: 'Modifications' }).click();
      await page.waitForTimeout(600);
      await shot(page, '14-after-load');
      return `dialog groups: ${summaries.join(', ')}; 4 ticks, maximum 2, Download enabled`;
    });
    await closePage(page);
  }

  const diannDefault = released('released-diann-default.config');
  if (!diannDefault || !existsSync(diannDefault)) {
    skip('D15', 'a released file without --unimod4', 'no --proof folder with cases/released-diann-default.config');
  } else {
    const source = await readFile(diannDefault, 'utf8');
    must(source.includes('--unimod4 '), 'released-diann-default.config has no "--unimod4 "');
    const noUnimod = join(tmp, 'released-diann-default-without-unimod4.config');
    await writeFile(noUnimod, source.replace('--unimod4 ', ''));

    for (const [id, button, expected] of [
      ['D15a', 'No fixed modification', /^\s*modifications\.fixed = \[\]$/m],
      ['D15b', 'Carbamidomethylated cysteine', /^\s*modifications\.fixed = \['Carbamidomethyl@C'\]$/m],
    ]) {
      const page = await openPage();
      await check(id, `a released file without --unimod4: the question, the error, no modifications.fixed line, Download disabled; "${button}" answers it`, async () => {
        const dialog = await loadFile(page, noUnimod);
        const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
        if (id === 'D15a') await shot(page, '15-dialog-question');
        await confirmLoad(page);
        const question = field(page, FIXED).locator('div.border-amber-300');
        await expect(question).toBeVisible();
        await expect(question.getByRole('button')).toHaveCount(2);
        const asked = await question.locator('p').innerText();
        await emptyOldStrings(page, 1);
        await expectIssueCount(page, 1);
        await expect(issues(page).first()).toContainText('Choose the fixed modification');
        await expect(downloadButton(page)).toBeDisabled();
        await expectNoSettings(page, /modifications/, 'no modifications line while the question is open');
        if (id === 'D15a') {
          await issues(page).first().click();
          await expect.poll(() => inViewport(page, field(page, FIXED)), { message: 'the issue scrolls to the question' }).toBe(true);
          await page.waitForTimeout(600);
          await shot(page, '15-question');
          await shot(page, '15-question-section', { target: section(page) });
          // The question is part of the draft: a reload must ask again.
          await page.reload({ waitUntil: 'networkidle' });
          await expect(question, 'the question after a reload').toBeVisible();
          await expect(downloadButton(page), 'Download after a reload').toBeDisabled();
        }
        await question.getByRole('button', { name: button, exact: true }).click();
        await expect(question).toHaveCount(0);
        await expectSettings(page, expected, `the fixed line after "${button}"`);
        await expectIssueCount(page, 0);
        await expect(downloadButton(page)).toBeEnabled();
        const ticked = await box(page, FIXED, 'Carbamidomethyl@C').isChecked();
        must(ticked === (id === 'D15b'), `the fixed checkbox is ${ticked ? 'ticked' : 'not ticked'} after "${button}"`);
        return `${notes.length} note(s) in the dialog; question: "${asked.slice(0, 110)}…"; then ${expected.source.replace(/\\|\^|\$|s\*/g, '')}`;
      });
      await closePage(page);
    }
  }

  const osprey = join(tmp, 'osprey.config');
  await writeFile(
    osprey,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'osprey'",
      "    osprey.resolution = 'hram'",
      "    modifications.fixed = ['Carbamidomethyl@C']",
      '}',
      '',
    ].join('\n'),
  );
  {
    const page = await openPage();
    // Until 2026-12-27 this version did not offer Osprey and discarded both
    // lines. It loads them now (CLAUDE.md §14); scripts/osprey-check.mjs has
    // the checks of Osprey itself.
    await check('D16', "search_engine = 'osprey' and osprey.resolution = 'hram': both lines are loaded, nothing is discarded", async () => {
      const dialog = await loadFile(page, osprey);
      const text = await dialog.innerText();
      await shot(page, '16-dialog-osprey');
      must(!/discarded/i.test(text), `the dialog speaks of discarded lines: ${text.slice(0, 300)}`);
      must(!/not supported by this version/.test(text), `the dialog says Osprey is not supported: ${text.slice(0, 300)}`);
      await confirmLoad(page);
      await expect(field(page, 'search_engine').locator('select')).toHaveValue('osprey');
      await expectSettings(page, /search_engine = 'osprey'/, 'the engine line after the load');
      await expectSettings(page, /osprey\.resolution = 'hram'/, 'the resolution line after the load');
      return 'search_engine = osprey and osprey.resolution = hram are in the form and in the preview';
    });
    await closePage(page);
  }

  const sulfo = join(tmp, 'sulfo.config');
  await writeFile(
    sulfo,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      '    modifications.fixed = []',
      "    modifications.variable = ['Sulfo@Y', 'Oxidation@M']",
      '}',
      '',
    ].join('\n'),
  );
  {
    const page = await openPage();
    await check('D17', "fixed = [] and variable = ['Sulfo@Y', 'Oxidation@M']: fixed unticked, Oxidation M ticked, a red chip with a remove button, an error; removing the chip clears it", async () => {
      await loadFile(page, sulfo);
      await confirmLoad(page);
      await expect(box(page, FIXED, 'Carbamidomethyl@C')).not.toBeChecked();
      await expect(box(page, VARIABLE, 'Oxidation@M')).toBeChecked();
      await expect(field(page, VARIABLE).locator('input[type="checkbox"]:checked')).toHaveCount(1);
      const chip = field(page, VARIABLE).locator('li.bg-red-50');
      await expect(chip).toHaveCount(1);
      await expect(chip).toContainText('Sulfo@Y');
      await expect(chip).toContainText('is not in the list');
      const chipColour = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
      const remove = chip.getByRole('button', { name: 'Remove Sulfo@Y' });
      await expect(remove).toBeVisible();
      await expectIssueCount(page, 1);
      const message = (await issueTexts(page))[0];
      must(/Sulfo/.test(message), `the error does not name the entry: ${message}`);
      await expect(downloadButton(page)).toBeDisabled();
      await expectSettings(page, /variable = \['Sulfo@Y', 'Oxidation@M'\]/, 'the list as the file had it');
      await issues(page).first().click();
      await page.waitForTimeout(600);
      await shot(page, '17-chip');
      await shot(page, '17-chip-section', { target: section(page) });
      await remove.click();
      await expect(chip).toHaveCount(0);
      await expectIssueCount(page, 0);
      await expect(downloadButton(page)).toBeEnabled();
      await expectSettings(page, /variable = \['Oxidation@M'\]/, "variable = ['Oxidation@M'] after the removal");
      await expectSettings(page, /fixed = \[\]/, 'fixed = [] is kept');
      return `chip background ${chipColour}; error: ${message.slice(0, 130)}…`;
    });
    await closePage(page);
  }

  const otherFixed = join(tmp, 'other-fixed.config');
  await writeFile(
    otherFixed,
    [
      'params {',
      "    fasta = '/db/human.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    search_engine = 'diann'",
      "    modifications.fixed = ['Carbamidomethyl@C', 'Oxidation@M']",
      '}',
      '',
    ].join('\n'),
  );
  {
    const page = await openPage();
    await check('Dx1', 'EXTRA: a file with another fixed modification: its row is offered, ticked, with an error; unticked, the row and the error go', async () => {
      await loadFile(page, otherFixed);
      await confirmLoad(page);
      await expect(field(page, FIXED).getByRole('checkbox')).toHaveCount(2);
      await expect(box(page, FIXED, 'Oxidation@M')).toBeChecked();
      await expectIssueCount(page, 1);
      await expect(issues(page).first()).toContainText('is not supported as a fixed modification yet');
      await shot(page, '17x-other-fixed', { target: section(page) });
      // click(), not uncheck(): the row is gone once it is unticked.
      await box(page, FIXED, 'Oxidation@M').click();
      await expect(field(page, FIXED).getByRole('checkbox')).toHaveCount(1);
      await expectIssueCount(page, 0);
      await expectSettings(page, /modifications\.fixed = \['Carbamidomethyl@C'\]/, 'the fixed line after the untick');
      return 'two rows, one error; then one row, no error';
    });
    await closePage(page);
  }
}

// ---------------------------------------------------------------------------
// E. Saved drafts
// ---------------------------------------------------------------------------

function v11Draft() {
  const values = {
    ...SEEDED,
    fasta: '/kept.fasta',
    'carafe.source': 'file',
    'carafe.spectra_file': '/train/a.mzML',
    'carafe.include_phosphorylation': true,
    'carafe.include_oxidized_methionine': false,
    'carafe.max_mod_option': '-maxVar 2',
    'carafe.cli_options': '-fdr 0.05 -fixMod 1 -clip_n_m',
    'diann.fasta_digest_params': "--cut 'K*,R*,!*P' --unimod4 --missed-cleavages 2",
  };
  const touched = Object.fromEntries(
    [
      'fasta',
      'carafe.source',
      'carafe.spectra_file',
      'carafe.include_phosphorylation',
      'carafe.include_oxidized_methionine',
      'carafe.max_mod_option',
      'carafe.cli_options',
      'diann.fasta_digest_params',
    ].map((k) => [k, true]),
  );
  return {
    version: 11,
    state: { mode: 'general', values, touched, showAdvanced: false, activeSection: null, storeVersion: 11 },
  };
}

const migrationNotice = (page) => page.locator('div.border-amber-300', { hasText: 'Your saved draft was updated' });

async function groupE() {
  const page = await openPage({ seed: v11Draft() });
  await check('E18', 'a version-11 draft: the amber notice above the form lists the changes, Phospho is ticked, Dismiss removes the notice for good', async () => {
    const notice = migrationNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice.locator('p').first()).toContainText('Your saved draft was updated');
    const lines = await notice.locator('ul li').allInnerTexts();
    must(lines.length === 3, `${lines.length} lines: ${JSON.stringify(lines)}`);
    must(/carafe\.include_phosphorylation.*were removed.*modifications\.variable = \['Phospho@STY'\].*modifications\.max_variable = 2/.test(lines[0]), `first line: ${lines[0]}`);
    must(lines.some((l) => /^--unimod4 was removed from diann\.fasta_digest_params/.test(l)), 'no line for --unimod4');
    must(lines.some((l) => /^-fixMod 1 was removed from carafe\.cli_options/.test(l)), 'no line for -fixMod 1');
    const noticeBox = await notice.boundingBox();
    const firstSection = await page.locator('#section-essentials').boundingBox();
    const formBox = await page.locator('#section-essentials').locator('xpath=ancestor::div[contains(@class,"max-w-3xl")]').boundingBox();
    must(noticeBox.y + noticeBox.height <= firstSection.y, 'the notice is not above the first section');
    must(noticeBox.x >= formBox.x - 1 && noticeBox.x + noticeBox.width <= formBox.x + formBox.width + 1, 'the notice is not inside the form column');
    const amber = await notice.evaluate((el) => getComputedStyle(el).backgroundColor);
    for (const e of ['Phospho@S', 'Phospho@T', 'Phospho@Y']) await expect(box(page, VARIABLE, e)).toBeChecked();
    await expect(box(page, VARIABLE, 'Oxidation@M')).not.toBeChecked();
    await expect(field(page, MAX).locator('input[type="number"]')).toHaveValue('2');
    const text = await settings(page);
    const old = /include_phosphorylation|include_oxidized_methionine|max_mod_option|--unimod4|-fixMod/.exec(text);
    must(old === null, `a setting line still has ${old?.[0]}`);
    await shot(page, '18-migration-notice');

    // Not dismissed yet: it must still be there after a reload.
    await page.reload({ waitUntil: 'networkidle' });
    const keptOverReload = (await migrationNotice(page).count()) === 1;

    if (keptOverReload) {
      await migrationNotice(page).getByRole('button', { name: 'Dismiss' }).click();
      await expect(migrationNotice(page)).toHaveCount(0);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(migrationNotice(page), 'the notice after Dismiss and a reload').toHaveCount(0);
    }
    for (const e of ['Phospho@S', 'Phospho@T', 'Phospho@Y']) await expect(box(page, VARIABLE, e), `${e} after the reload`).toBeChecked();
    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).version, STORAGE_KEY);
    must(stored === 13, `the stored draft has version ${stored}`);
    must(keptOverReload, 'the notice was gone after a reload although it had not been dismissed (the rest of the check passed up to here; Dismiss could not be tried after the reload)');
    return `3 lines, background ${amber}; kept over a reload until dismissed; gone after Dismiss and another reload; stored version ${stored}`;
  });
  await closePage(page);

  // Dismiss without a reload in between, as the check was written.
  const page2 = await openPage({ seed: v11Draft() });
  await check('E18b', 'a version-11 draft: Dismiss at once removes the notice, and it stays gone after a reload', async () => {
    await expect(migrationNotice(page2)).toBeVisible();
    await migrationNotice(page2).getByRole('button', { name: 'Dismiss' }).click();
    await expect(migrationNotice(page2)).toHaveCount(0);
    await page2.reload({ waitUntil: 'networkidle' });
    await expect(migrationNotice(page2)).toHaveCount(0);
    for (const e of ['Phospho@S', 'Phospho@T', 'Phospho@Y']) await expect(box(page2, VARIABLE, e)).toBeChecked();
    return 'gone after Dismiss, gone after the reload, Phospho still ticked';
  });
  await closePage(page2);
}

async function groupEx() {
  const draft = v11Draft();
  draft.state.values = {
    ...SEEDED,
    use_carafe: false,
    fasta: '/kept.fasta',
    quant_spectra_dir: { kind: 'single', path: '/data/wide' },
    'diann.fasta_digest_params': "--cut 'K*,R*,!*P' --missed-cleavages 2",
  };
  draft.state.touched = { use_carafe: true, fasta: true, quant_spectra_dir: true, 'diann.fasta_digest_params': true };
  const page = await openPage({ seed: draft });
  await check('Ex1', 'EXTRA: a version-11 draft whose digest string has no --unimod4: the notice says so, the question is asked, Download waits for the answer', async () => {
    await expect(migrationNotice(page)).toBeVisible();
    const lines = await migrationNotice(page).locator('ul li').allInnerTexts();
    const question = field(page, FIXED).locator('div.border-amber-300');
    await expect(question).toBeVisible();
    await emptyOldStrings(page, 1);
    await expectIssueCount(page, 1);
    await expect(issues(page).first()).toContainText('Choose the fixed modification');
    await expect(downloadButton(page)).toBeDisabled();
    await expectNoSettings(page, /modifications/, 'no modifications line while the question is open');
    await shot(page, '18x-draft-question');
    await question.getByRole('button', { name: 'No fixed modification', exact: true }).click();
    await expectSettings(page, /^\s*modifications\.fixed = \[\]$/m, 'modifications.fixed = [] after the answer');
    await expect(downloadButton(page)).toBeEnabled();
    return `${lines.length} line(s) in the notice: ${lines.map((l) => l.slice(0, 140)).join(' | ')}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// F. Wizard
// ---------------------------------------------------------------------------

async function groupF() {
  const page = await openPage();
  await check('F19', 'the wizard (General, DIA-NN, Carafe): no old Carafe fields; "Modifications" after the library screens and before Skyline, with the four fields; Phospho S reaches the preview', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    let carafeLabels = null;
    const before = await walkWizard(page, 'Modifications', {
      onScreen: {
        'Carafe input': async () => {
          await field(page, 'carafe.source').locator('select').selectOption('file');
          await page.getByRole('button', { name: /Advanced Carafe options/ }).click();
          const card = page.locator('main h2').first().locator('xpath=..');
          await expect(card.locator('[id="field-carafe.cli_options"]')).toBeVisible();
          carafeLabels = await card.locator('[id^="field-"] > div > label').allInnerTexts();
          const whole = await card.innerText();
          for (const gone of [/Include phosphorylation/i, /Include oxidized methionine/i, /max-modification/i, /max_mod/i, /maxVar\b(?! )/]) {
            must(!gone.test(whole.replace(/-maxVar,/g, '')), `the Carafe input screen still shows ${gone}`);
          }
          await shot(page, '19-wizard-carafe-advanced', { fullPage: true });
        },
      },
    });
    const strip = await page.locator('aside[aria-label="Wizard progress"] li').allInnerTexts();
    const labels = strip.map((s) => s.replace(/^\d+\s*/, '').trim());
    const at = labels.indexOf('Modifications');
    for (const earlier of ['Library', 'Carafe input', 'Empirical lib', 'Peptides']) {
      must(labels.indexOf(earlier) !== -1 && labels.indexOf(earlier) < at, `"${earlier}" is not before Modifications in ${labels.join(' > ')}`);
    }
    must(labels[at + 1] === 'Skyline', `"${labels[at + 1]}" follows Modifications`);
    must(before[before.length - 2] === 'Peptides and charges', `the screen before Modifications was "${before[before.length - 2]}"`);
    for (const path of [FIXED, VARIABLE, MAX, SITE]) await expect(field(page, path)).toBeVisible();
    await expect(page.locator('main [id^="field-"]')).toHaveCount(4);
    await expect(note(page)).toContainText('made by Carafe.');
    await tick(page, VARIABLE, 'Phospho@S');
    await shot(page, '19-wizard-modifications', { fullPage: true });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.locator('main h2').first()).toHaveText('Skyline document');
    await walkWizard(page, 'Review your config');
    await expectSettings(page, /variable = \['Phospho@S'\]/, 'Phospho@S in the preview of the Review screen');
    await shot(page, '19-wizard-review', { fullPage: true });
    const reviewIssues = await page.locator('main div.sticky.top-0 ul li button').allInnerTexts();
    await page.getByRole('button', { name: /^Finish/ }).click();
    await expect(page.locator('#section-modifications')).toBeVisible();
    await expectSettings(page, /variable = \['Phospho@S'\]/, 'Phospho@S in the preview of the form');
    await expect(box(page, VARIABLE, 'Phospho@S')).toBeChecked();
    return `screens: ${labels.join(' > ')}\n        Carafe input fields: ${carafeLabels.join(', ')}\n        issues on Review: ${reviewIssues.length}`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// G. Editable preview
// ---------------------------------------------------------------------------

async function groupG() {
  const page = await openPage();
  const editor = page.getByLabel('Edit config text');
  const apply = preview(page).getByRole('button', { name: 'Apply', exact: true });
  let sawDialog = '';

  await check('G20a', "Edit, modifications.fixed = [] in place of ['Carbamidomethyl@C'], Apply: the fixed checkbox is unticked", async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    must(text.includes("modifications.fixed = ['Carbamidomethyl@C']"), 'the editor text has no modifications.fixed line');
    await editor.fill(text.replace("modifications.fixed = ['Carbamidomethyl@C']", 'modifications.fixed = []'));
    await apply.click();
    await page.waitForTimeout(300);
    // A fresh config has the generated profiles block, which an Apply keeps
    // verbatim and says so (CLAUDE.md §11): that one notice is expected.
    if ((await page.getByRole('dialog').count()) > 0) {
      const dialog = page.getByRole('dialog');
      const groups = await dialog.locator('details > summary').allInnerTexts();
      sawDialog = groups.join(', ');
      await shot(page, '20-apply-dialog-profiles');
      must(
        groups.length === 1 && /^1 item preserved verbatim$/.test(groups[0]),
        `Apply showed a dialog with: ${groups.join(', ')}`,
      );
      await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    }
    await expect(editor).toHaveCount(0);
    await expect(box(page, FIXED, 'Carbamidomethyl@C')).not.toBeChecked();
    await expectSettings(page, /^\s*modifications\.fixed = \[\]$/m, 'modifications.fixed = [] in the preview');
    return `checkbox unticked, preview has modifications.fixed = []${sawDialog ? `; Apply first asked to confirm (dialog: "${sawDialog}", the profiles block)` : ''}`;
  });

  await check('G20b', 'Edit, a line carafe.include_phosphorylation = true inside params, Apply: a dialog with the note', async () => {
    await preview(page).getByRole('button', { name: 'Edit', exact: true }).click();
    const text = await editor.inputValue();
    must(text.includes('params {\n'), 'the editor text has no "params {" line');
    await editor.fill(text.replace('params {\n', 'params {\n    carafe.include_phosphorylation = true\n'));
    await apply.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('h2')).toHaveText('Apply edited configuration?');
    const notes = await group(dialog, 'loaded with notes').locator('ul li').allInnerTexts();
    await shot(page, '20-edit-dialog');
    must(notes.length === 1, `${notes.length} notes: ${JSON.stringify(notes)}`);
    must(/^carafe\.include_phosphorylation was removed/.test(notes[0]), `the note: ${notes[0]}`);
    const discarded = await group(dialog, 'discarded').count();
    must(discarded === 0, 'the dialog has a "discarded" group');
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expectNoSettings(page, /include_phosphorylation/, 'no include_phosphorylation after Apply');
    await expect(box(page, FIXED, 'Carbamidomethyl@C'), 'fixed stays unticked').not.toBeChecked();
    const variable = await field(page, VARIABLE).locator('input[type="checkbox"]:checked').count();
    return `note: ${notes[0]}\n        after Apply: ${variable} variable modification(s) ticked`;
  });
  await closePage(page);
}

// ---------------------------------------------------------------------------
// H. End to end with the real workflow
// ---------------------------------------------------------------------------

async function groupH() {
  if (!PROOF || !existsSync(join(PROOF, 'run-one.sh'))) {
    skip('H21a', 'a DIA-NN config with phospho, downloaded and given to a stub run', 'no --proof folder with run-one.sh');
    skip('H21b', 'the same with no fixed modification and Carbamidomethyl C as a variable one', 'no --proof folder with run-one.sh');
    return;
  }
  const resources = join(PROOF, 'wf', 'test-resources');

  const build = async (name, modifications) => {
    const page = await openPage();
    await makeValid(page, { fasta: join(resources, 'test.fasta'), spectra: join(resources, 'wide-window'), glob: '*.raw' });
    const skipQc = field(page, 'qc_report.skip').getByRole('switch');
    await skipQc.click();
    await expect(skipQc).toHaveAttribute('aria-checked', 'true');
    await modifications(page);
    await expectIssueCount(page, 0);
    await expect(downloadButton(page)).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()]);
    must(download.suggestedFilename() === 'pipeline.config', `the download is named ${download.suggestedFilename()}`);
    const target = join(PROOF, 'cases', `${name}.config`);
    await download.saveAs(target);
    const shown = await previewText(page);
    const saved = await readFile(target, 'utf8');
    must(saved === shown || saved.trimEnd() === shown.trimEnd(), 'the downloaded file is not the text of the preview');
    await page.locator('nav[aria-label="Sections"]:visible button', { hasText: 'Modifications' }).click();
    await page.waitForTimeout(600);
    await shot(page, `21-${name}`);
    await closePage(page);
    return { target, saved };
  };

  const stubRun = (name) => {
    if (!RUN_STUB) return { lines: ['(stub run not done: --no-stub)'], log: '' };
    const run = spawnSync('bash', [join(PROOF, 'run-one.sh'), name], { encoding: 'utf8', timeout: 600000 });
    const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
    const logPath = join(PROOF, 'runs', name, 'out.log');
    const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
    must(out.includes(`${name} exit=0`), `run-one.sh printed: ${out}\n${log.split('\n').slice(-15).join('\n')}`);
    const lines = log.split('\n');
    const at = lines.findIndex((l) => l.includes('Modifications of this run'));
    must(at !== -1, `no "Modifications of this run" in ${logPath}`);
    const blockEnd = lines.findIndex((l, i) => i > at && l.trim() === '');
    return { lines: lines.slice(at, blockEnd === -1 ? at + 12 : blockEnd), log };
  };

  await check('H21a', 'DIA-NN, Carafe off, Oxidation M + Phospho STY, maximum 2: downloaded with the Download button, the stub run exits 0 and logs both modifications', async () => {
    const { target, saved } = await build('browser-diann-phospho', async (page) => {
      await tick(page, VARIABLE, 'Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y');
      await field(page, MAX).locator('input[type="number"]').fill('2');
    });
    const text = settingsOf(saved);
    must(/fixed = \['Carbamidomethyl@C'\]/.test(text) && /variable = \['Oxidation@M', 'Phospho@STY'\]/.test(text) && /max_variable = 2/.test(text), 'the downloaded file lacks the modification lines');
    const { lines } = stubRun('browser-diann-phospho');
    if (RUN_STUB) {
      const block = lines.join('\n');
      must(/Oxidation/.test(block) && /Phospho/.test(block), `the log's modification lines: ${block}`);
    }
    return `saved ${target}\n        ${lines.join('\n        ')}`;
  });

  await check('H21b', 'the same with the fixed modification unticked and Carbamidomethyl C variable: the stub run exits 0 and logs "Fixed modifications: none"', async () => {
    const { target, saved } = await build('browser-diann-no-fixed', async (page) => {
      await box(page, FIXED, 'Carbamidomethyl@C').uncheck();
      await tick(page, VARIABLE, 'Carbamidomethyl@C');
    });
    const text = settingsOf(saved);
    must(/fixed = \[\]/.test(text) && /variable = \['Carbamidomethyl@C'\]/.test(text), 'the downloaded file lacks the modification lines');
    const { lines, log } = stubRun('browser-diann-no-fixed');
    if (RUN_STUB) must(/Fixed modifications\s*:\s*none/.test(log), `no "Fixed modifications: none" in the log: ${lines.join(' | ')}`);
    return `saved ${target}\n        ${lines.join('\n        ')}`;
  });
}

// ---------------------------------------------------------------------------
// L. Layout, measured (the screenshots are for the eye)
// ---------------------------------------------------------------------------

async function measurePicker(page) {
  return await field(page, VARIABLE).evaluate((el) => {
    const rows = [...el.querySelectorAll('ul')[0].children];
    return rows.map((li) => {
      const name = li.querySelector('span');
      const boxes = [...li.querySelectorAll('input[type="checkbox"]')];
      const labels = [...li.querySelectorAll('label')];
      const r = li.getBoundingClientRect();
      return {
        name: name.textContent,
        nameX: Math.round(name.getBoundingClientRect().left),
        nameLines: Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight)),
        firstBoxX: Math.round(boxes[0].getBoundingClientRect().left),
        height: Math.round(r.height),
        labelTops: [...new Set(labels.map((l) => Math.round(l.getBoundingClientRect().top)))].length,
        // A label whose text is on more than one line.
        wrappedLabels: labels.filter((l) => l.getBoundingClientRect().height > 30).map((l) => l.textContent),
      };
    });
  });
}

async function groupL(tmp) {
  // Desktop.
  let page = await openPage();
  await check('L1', 'LAYOUT 1400 px: picker rows aligned (names in one column, first checkboxes in one column, each row on one line), nothing past the edge of the field', async () => {
    const rows = await measurePicker(page);
    const nameX = new Set(rows.map((r) => r.nameX));
    const boxX = new Set(rows.map((r) => r.firstBoxX));
    must(nameX.size === 1, `names start at x = ${[...nameX].join(', ')}`);
    must(boxX.size === 1, `first checkboxes start at x = ${[...boxX].join(', ')}`);
    const tall = rows.filter((r) => r.labelTops > 1 || r.wrappedLabels.length > 0 || r.nameLines > 1);
    must(tall.length === 0, `rows on more than one line: ${tall.map((r) => `${r.name} (${r.height}px)`).join(', ')}`);
    const out = await overflowing(section(page));
    must(out.length === 0, `past the edge: ${out.slice(0, 5).join('; ')}`);
    must((await pageOverflow(page)) <= 0, `the page scrolls sideways by ${await pageOverflow(page)} px`);
    const fixedRow = await field(page, FIXED).evaluate((el) => {
      const li = el.querySelector('li');
      return {
        nameX: Math.round(li.querySelector('span').getBoundingClientRect().left),
        boxX: Math.round(li.querySelector('input').getBoundingClientRect().left),
      };
    });
    must(fixedRow.nameX === [...nameX][0] && fixedRow.boxX === [...boxX][0], `the fixed row is at ${fixedRow.nameX}/${fixedRow.boxX}, the variable rows at ${[...nameX][0]}/${[...boxX][0]}`);
    return `${rows.length} rows, names at x=${[...nameX][0]}, checkboxes at x=${[...boxX][0]}, row heights ${[...new Set(rows.map((r) => r.height))].join('/')} px`;
  });
  await closePage(page);

  // Narrow.
  page = await openPage({ viewport: NARROW });
  await check('L2', 'LAYOUT 420 px: the Modifications section stays inside the window (nothing cut off, no sideways scroll from it)', async () => {
    await shot(page, 'n01-fresh-full', { narrow: true, fullPage: true });
    await section(page).scrollIntoViewIfNeeded();
    await shot(page, 'n01-fresh-section', { narrow: true, target: section(page) });
    const out = await overflowing(section(page));
    const rows = await measurePicker(page);
    const wrapped = rows.filter((r) => r.labelTops > 1 || r.wrappedLabels.length > 0);
    must(out.length === 0, `past the edge: ${out.slice(0, 5).join('; ')}`);
    const sideways = await pageOverflow(page);
    return `nothing past the edge; rows that wrap: ${wrapped.map((r) => r.name).join(', ') || 'none'}; names at x=${[...new Set(rows.map((r) => r.nameX))].join('/')}, checkboxes at x=${[...new Set(rows.map((r) => r.firstBoxX))].join('/')}; the page as a whole scrolls sideways by ${sideways} px`;
  });

  await check('L3', 'LAYOUT 420 px: nothing of the form is past the right edge of the window', async () => {
    const offenders = await page.evaluate(() => {
      const out = [];
      for (const node of document.querySelectorAll('main *')) {
        const r = node.getBoundingClientRect();
        if (r.width > 0 && r.right > window.innerWidth + 0.5 && node.children.length === 0) {
          out.push(`${node.closest('section')?.id ?? 'main'}: ${node.tagName.toLowerCase()} "${(node.textContent ?? '').trim().slice(0, 30)}" right=${Math.round(r.right)}`);
        }
      }
      return out;
    });
    must(offenders.length === 0, `past the edge: ${offenders.slice(0, 8).join('; ')}`);
    // The header's buttons do run past the edge at this width, and did in
    // release v0.1.11 (233 px on 2026-12-24): not this section's doing.
    const header = await page.evaluate(() => {
      let right = 0;
      for (const node of document.querySelectorAll('header *')) right = Math.max(right, node.getBoundingClientRect().right);
      return Math.round(right - window.innerWidth);
    });
    info('L3', `the page scrolls sideways by ${await pageOverflow(page)} px at 420 px; the header reaches ${header} px past the edge (it did in v0.1.11 too)`);
    return 'nothing of <main> past the edge';
  });
  await closePage(page);

  // The other states, narrow: screenshots, and the same measurement.
  const narrowStates = [];
  const sulfo = join(tmp, 'sulfo.config');
  if (existsSync(sulfo)) {
    narrowStates.push(['n17-chip', async (p) => {
      await loadFile(p, sulfo);
      await shot(p, 'n17-dialog', { narrow: true });
      await confirmLoad(p);
      return section(p);
    }]);
  }
  const noUnimod = join(tmp, 'released-diann-default-without-unimod4.config');
  if (existsSync(noUnimod)) {
    narrowStates.push(['n15-question', async (p) => {
      await loadFile(p, noUnimod);
      await shot(p, 'n15-dialog', { narrow: true });
      await confirmLoad(p);
      return section(p);
    }]);
  }
  const carafePhospho = PROOF ? join(PROOF, 'cases', 'released-carafe-diann-phospho.config') : null;
  if (carafePhospho && existsSync(carafePhospho)) {
    narrowStates.push(['n14-after-load', async (p) => {
      const dialog = await loadFile(p, carafePhospho);
      await shot(p, 'n14-dialog', { narrow: true });
      const out = await overflowing(dialog.locator('> div'));
      must(out.length === 0, `in the dialog, past the edge: ${out.slice(0, 4).join('; ')}`);
      await confirmLoad(p);
      return section(p);
    }]);
  }
  for (const [name, prepare] of narrowStates) {
    const p = await openPage({ viewport: NARROW });
    await check(`L4-${name}`, `LAYOUT 420 px: ${name}: nothing of the section past the edge`, async () => {
      const target = await prepare(p);
      await target.scrollIntoViewIfNeeded();
      await shot(p, name, { narrow: true, target });
      await shot(p, `${name}-top`, { narrow: true });
      const out = await overflowing(target);
      must(out.length === 0, `past the edge: ${out.slice(0, 5).join('; ')}`);
      return 'nothing past the edge';
    });
    await closePage(p);
  }

  // The validation banner is sticky; the modification messages are long.
  for (const viewport of [DESKTOP, { width: 1400, height: 720 }, NARROW]) {
    const p = await openPage({
      viewport,
      seed: envelope({
        values: {
          'carafe.source': 'file',
          'carafe.spectra_file': '/train/dda.mzML',
          fasta: '/db/human.fasta',
          quant_spectra_dir: { kind: 'single', path: '/data/wide' },
          'modifications.variable': ['Methyl@K'],
          'diann.fasta_digest_params': '--cut K*,R* --var-mod UniMod:35,15.994915,M --var-mods 2',
          'diann.search_params': '--qvalue 0.01 --peptidoforms --var-mod UniMod:21,79.966331,STY',
          'carafe.cli_options': '-fdr 0.01 -varMod 2 -maxVar 2 -mode phosphorylation',
        },
      }),
    });
    const count = await issues(p).count();
    const height = Math.round((await summary(p).boundingBox()).height);
    await section(p).scrollIntoViewIfNeeded();
    await p.evaluate(() => window.scrollBy(0, 300));
    await p.waitForTimeout(200);
    await shot(p, `22-banner-${viewport.width}x${viewport.height}`, { narrow: viewport.width < 600 });
    info('L7', `${viewport.width} x ${viewport.height}: the sticky banner with ${count} modification errors is ${height} px high, ${Math.round((100 * height) / viewport.height)}% of the window`);
    await closePage(p);
  }

  page = await openPage({ viewport: NARROW, seed: v11Draft() });
  await check('L5', 'LAYOUT 420 px: the migration notice stays inside the window', async () => {
    const notice = migrationNotice(page);
    await expect(notice).toBeVisible();
    await shot(page, 'n18-migration-notice', { narrow: true });
    const out = await overflowing(notice);
    must(out.length === 0, `past the edge: ${out.slice(0, 5).join('; ')}`);
    const b = await notice.boundingBox();
    must(b.x >= 0 && b.x + b.width <= NARROW.width + 0.5, `the notice spans x=${Math.round(b.x)}..${Math.round(b.x + b.width)}`);
    return `notice ${Math.round(b.width)} x ${Math.round(b.height)} px`;
  });
  await closePage(page);

  page = await openPage({ viewport: NARROW });
  await check('L6', 'LAYOUT 420 px: the wizard\'s Modifications screen stays inside the window, its picker rows on one line each', async () => {
    await page.getByRole('button', { name: 'Start wizard…' }).click();
    await walkWizard(page, 'Modifications');
    await tick(page, VARIABLE, 'Phospho@S');
    await shot(page, 'n19-wizard-modifications', { narrow: true, fullPage: true });
    const card = page.locator('main h2').first().locator('xpath=..');
    const out = await overflowing(card);
    must(out.length === 0, `past the edge: ${out.slice(0, 5).join('; ')}`);
    const rows = await measurePicker(page);
    const boxX = [...new Set(rows.map((r) => r.firstBoxX))];
    const broken = rows.filter((r) => r.firstBoxX !== Math.max(...boxX) || r.labelTops > 1);
    must(
      broken.length === 0,
      `nothing is past the edge of the card, but ${broken.length} of ${rows.length} rows are broken over two lines, their checkboxes out of the column (x=${boxX.join('/')}): ${broken.map((r) => r.name).join(', ')}`,
    );
    return 'nothing past the edge of the card, every row on one line';
  });
  await closePage(page);

  // The help of the four fields, opened.
  // At 420 px a popover opens to the right of its "?" and is cut off by the
  // window for any field whose label is not short. That is the popover's own
  // behaviour and was so in release v0.1.11, so it is measured there, not
  // asserted.
  for (const [id, viewport] of [['L9', DESKTOP], ['L9-420', NARROW]]) {
    const p = await openPage({ viewport });
    const run = viewport.width < 600
      ? async (idOfCheck, title, fn) => {
          try {
            info(idOfCheck, `the help popovers at ${viewport.width} px: ${await fn()}`);
          } catch (err) {
            info(idOfCheck, String(err.message));
          }
        }
      : check;
    await run(id, `LAYOUT ${viewport.width} px: the help popovers of the four fields open inside the window`, async () => {
      const outside = [];
      const seen = [];
      for (const path of [FIXED, VARIABLE, MAX, SITE]) {
        const label = await field(p, path).locator('label').first().innerText();
        await field(p, path).getByRole('button', { name: `Help: ${label}` }).click();
        const popover = field(p, path).getByRole('dialog');
        await expect(popover).toBeVisible();
        const b = await popover.boundingBox();
        seen.push(`${label}: x=${Math.round(b.x)}..${Math.round(b.x + b.width)}`);
        if (b.x < 0 || b.x + b.width > viewport.width + 0.5) outside.push(`"${label}" spans x=${Math.round(b.x)}..${Math.round(b.x + b.width)} in a window ${viewport.width} wide`);
        if (path === MAX || path === VARIABLE) await shot(p, `23-help-${path.split('.')[1]}`, { narrow: viewport.width < 600 });
        await p.keyboard.press('Escape');
        await expect(popover).toHaveCount(0);
      }
      must(outside.length === 0, `cut off at the edge of the window: ${outside.join('; ')}`);
      return seen.join('; ');
    });
    if (viewport.width < 600) {
      // A field that was there before, with a long label, for comparison.
      const old = field(p, 'chromatogram_library_files');
      await old.getByRole('button', { name: /^Help:/ }).click();
      const b = await old.getByRole('dialog').boundingBox();
      info('L9-420', `for comparison, a field from before this change ("${await old.locator('label').first().innerText()}"): its help spans x=${Math.round(b.x)}..${Math.round(b.x + b.width)} at ${viewport.width} px`);
    }
    await closePage(p);
  }

  // The form itself, a little narrower than the 420 px of L2.
  for (const width of [390, 375]) {
    const p = await openPage({ viewport: { width, height: 800 } });
    const rows = await measurePicker(p);
    const column = Math.max(...rows.map((r) => r.firstBoxX));
    const broken = rows.filter((r) => r.firstBoxX !== column || r.labelTops > 1);
    await shot(p, `n01-fresh-section-${width}`, { narrow: true, target: section(p) });
    info('L8', `the form at ${width} px: ${broken.length === 0 ? 'every picker row on one line' : `picker rows broken over two lines: ${broken.map((r) => r.name).join(', ')}`}`);
    await closePage(p);
  }
}

// ---------------------------------------------------------------------------

async function main() {
  await mkdir(SHOTS_NARROW, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'modifications-check-'));
  browser = await chromium.launch({ headless: true });
  console.log(`${await browser.version()} at ${URL}\n`);
  try {
    for (const [name, run] of [
      ['A', groupA],
      ['B', groupB],
      ['C', groupC],
      ['D', () => groupD(tmp)],
      ['E', groupE],
      ['Ex', groupEx],
      ['F', groupF],
      ['G', groupG],
      ['L', () => groupL(tmp)],
      ['H', groupH],
    ]) {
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
