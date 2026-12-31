# CLAUDE.md

Context for AI coding agents working in this repo. Keep updates terse and practical.

**Update this file as part of any project-affecting change.** When you add a
new mechanism (e.g., `defaultOverride`), change a default, bump store
versions, add conventions, or revise hard rules, update CLAUDE.md in the
same pass. The goal is that a fresh agent reading this file gets accurate
guidance without having to re-derive it from the code.

## What this is

A static React + TypeScript single-page web app that helps users generate a
`pipeline.config` Nextflow override file for the
[nf-skyline-dia-ms](https://github.com/mriffle/nf-skyline-dia-ms) DIA proteomics
workflow. The workflow has ~106 user-facing parameters and editing the config by
hand is intimidating; this app exposes them via a sectioned, validated form
with a live preview, then emits a clean minimal override. (The downloaded file
is named `pipeline.config` rather than `nextflow.config` so users explicitly
pass it via `-c pipeline.config` instead of it being auto-picked-up.)

The app is **separate** from the workflow repo. It is deployed to GitHub Pages
at https://mriffle.github.io/nf-skyline-dia-ms-config-gui/ and does **not**
talk to the workflow repo at runtime. The workflow's `nextflow_schema.json` is
**vendored** here at the repo root and baked into the bundle at build time.

## Common commands

All run from the repo root.

```bash
npm install
npm run dev            # localhost:5173/nf-skyline-dia-ms-config-gui/
npm test               # run all Vitest tests
npm run test:watch
npm run typecheck      # tsc -b --noEmit
npm run build          # tsc + vite build
npm run preview        # serve dist/ locally
npm run regen-schema   # regenerate src/params/schemaDerived.generated.ts from
                       # the vendored nextflow_schema.json
npm run update-schema  # fetch latest schema from mriffle/nf-skyline-dia-ms@main
                       # then regen
```

`update-schema` reads the workflow's `main`. For workflow work that is on a
branch, copy `nextflow_schema.json` across by hand and run `regen-schema`.

## Repository layout

```
/
├── nextflow_schema.json                vendored from upstream — schema source of truth
├── vite.config.ts                      base: /nf-skyline-dia-ms-config-gui/ (Pages slug)
├── package.json                        deps + scripts; version flows to __APP_VERSION__
├── vitest.config.ts                    jsdom env, __APP_VERSION__ define for tests
├── tailwind.config.ts                  slate scale + custom accent.* indigo
├── scripts/
│   ├── gen-param-metadata.ts           schema → schemaDerived.generated.ts
│   └── update-schema.ts                fetch upstream schema (used by update-schema script)
├── .github/workflows/deploy.yml        Pages deploy on push to main
└── src/
    ├── App.tsx, main.tsx, index.css
    ├── params/
    │   ├── schemaTypes.ts              types for the schema-derived module
    │   ├── schemaDerived.generated.ts  AUTO-GENERATED, committed; never hand-edit
    │   ├── sections.ts                 13 ordered UI sections
    │   ├── paramMetadata.ts            hand-authored UX overlay; PRIMARY edit target
    │   ├── nullPolicy.ts               what `x = null` means per field (upload + draft migration)
    │   ├── modifications.ts            copy of the workflow's table of modifications, its parser,
    │   │                               and the facts its startup checks go by — see §13
    │   ├── ospreyOptions.ts            copy of the workflow's lists of Osprey options, and of the
    │   │                               function that reads an option string — see §14
    │   ├── digestion.ts                the settings for the peptides to look for: defaults, enzymes,
    │   │                               each program's options they replaced — see §15
    │   ├── optionStrings.ts            how the workflow reads the option strings of its programs
    │   └── legacyModifications.ts      brings a config or draft from before the modification
    │                                   parameters up to date (upload + draft migration) — see §13
    ├── state/
    │   ├── formState.ts                StoreState type, default factory
    │   └── store.ts                    Zustand store + persist middleware
    ├── validation/
    │   ├── fieldSchemas.ts             Zod schemas per widget kind
    │   ├── crossFieldRules.ts          71 hand-authored cross-field rules (14 of them in
    │   │                               modificationRules.ts, 14 in ospreyRules.ts, 11 in
    │   │                               digestionRules.ts)
    │   ├── modificationRules.ts        the workflow's startup checks on modifications — see §13
    │   ├── ospreyRules.ts              the workflow's startup checks of an Osprey search — see §14
    │   ├── digestionRules.ts           the workflow's startup checks on the peptides to look for — see §15
    │   ├── runValidation.ts            entry point: state → ValidationReport
    │   └── types.ts
    ├── emit/
    │   ├── groovyLiteral.ts            value → Groovy literal
    │   ├── encodeUrl.ts                percent-encode URL field values (see §6 sub)
    │   ├── namespaceTree.ts            dotted paths → nested block tree
    │   ├── format.ts                   header + indentation helpers
    │   ├── emitConfig.ts               pure: state → string
    │   └── __tests__/golden/*.config   golden output files (checked in)
    ├── parse/                          inverse of emit — see Architecture §9
    │   ├── types.ts                    ParsedValue, ParsedEntry, ParseResult
    │   ├── groovyLexer.ts              tokenize the Groovy subset we accept
    │   ├── groovyParser.ts             AST: blocks + assignments
    │   ├── parseConfig.ts              find params { } + flatten to entries
    │   ├── wellFormedness.ts           pre-flight syntax gate — see §9 sub
    │   ├── loadPipeline.ts             shared text→outcome pipeline (gate→parse→map);
    │   │                               used by upload AND editable preview — see §11
    │   └── mapToState.ts               entries → FormState + UploadReport
    ├── metadata/                        sample-metadata upload — see Architecture §12
    │   ├── types.ts                    MetadataTable, MetadataError/Warning, format
    │   ├── parseDelimited.ts           hand-rolled RFC-4180-ish CSV/TSV parser
    │   ├── validateMetadata.ts         detect format → parse → clean → table+warnings
    │   ├── serializeMetadata.ts        inverse: MetadataTable → CSV/TSV text (download)
    │   └── options.ts                  derive columns / replicates / control-values;
    │                                   shared by picker widgets AND validation rules
    ├── components/
    │   ├── layout/                     AppShell (hosts Preview/Workflow/Metadata tabs + Wizard overlay),
    │   │                               SectionNav, FormPane
    │   ├── form/                       Section, Field, FieldShell, HelpPopover,
    │   │                               AdvancedToggle, ValidationSummary, MigrationNotice
    │   ├── widgets/                    13 widgets — see "Widget catalog" below
    │   ├── preview/                    PreviewPane (read-only view + in-place text editor),
    │   │                               GroovyHighlighter (+ highlightTokens helper),
    │   │                               CodeEditor (highlighted overlay editor),
    │   │                               PreviewActions — see §11
    │   ├── workflow/                   WorkflowGraphPane, WorkflowGraphSvg (live DAG render)
    │   ├── metadata/                   MetadataPane (spreadsheet + download/clear),
    │   │                               UploadMetadataControl, MetadataUploadDialog,
    │   │                               MetadataErrorDialog — see §12
    │   ├── upload/                     UploadControl, UploadDialog, UploadErrorDialog
    │   ├── wizard/                     Wizard, WizardChrome, WizardRadioCards,
    │   │                               WizardAdvancedSection, flow.ts, screens/*
    │   └── ModeToggle.tsx              top-of-form General/PDC mode selector
    ├── workflow/
    │   ├── types.ts                    GraphNode/GraphEdge/WorkflowGraph types
    │   ├── computeWorkflowGraph.ts     pure: state → WorkflowGraph
    │   └── layout.ts                   stage-banded (x, y) positioning + viewBox
    ├── hooks/                          useFieldValue, useValidation, useFormState
    └── lib/
        ├── download.ts, clipboard.ts
        ├── goToField.ts                scroll to a field from the banner / the graph,
        │                               turning advanced options on when needed — see §5
        ├── formatDefault.ts            renders schema defaults for hints/placeholders
        └── spectraFormat.ts            shared file-extension classifier (raw / mzml / dzip)
                                        used by both computeWorkflowGraph and the wizard
```

**Browser scripts** (`scripts/*.mjs`, Playwright). They need a Chromium, which
is not in `node_modules`: in the umbrella directory it is under `tools/`
(`tools/install.sh` installs it with the libraries and fonts it needs, and
`source tools/env.sh` makes Playwright find it; see `tools/README.md`). Start
`npm run dev`, then `node scripts/<name>.mjs --port 5173`.

`scripts/modifications-check.mjs` checks the Modifications work of §13 in the
browser: 46 checks that assert in code and print PASS / FAIL (the section and
its picker, the preview after each edit, the validation errors and the click
from an error to its field, loading files of v0.1.11, the fixed-modification
question, an Osprey file, the migration of a saved draft, the wizard screen,
Edit and Apply, layout at 1400 px and at 420 px). Screenshots go to
`screenshots/modifications/`. With `--proof <folder>` it also loads files a
released version wrote and gives two configs downloaded in the browser to a
stub run of a copy of the workflow; the script's header says what the folder
must hold, and without it those checks are skipped. In the umbrella directory
that folder is kept in the test cache, `../nf-skyline-dia-ms-test/gui-proof/`:
its `setup.sh` builds it from git and its `README.md` says how to use it. It
is not in this repository.

`scripts/modifications-check-2.mjs` is a second, independent round over the
same work (174 checks, nine minutes with its stub runs): the engines
and library sources the first does not drive, every rule in the browser, the
workflow's own configs with modification parameters loaded into the form and
compared with what the workflow does with them, drafts of older versions and
damaged ones, keyboard use, and layout at 768, 1024 and 1280 px. Same
`--proof`; `--released-port <port>` compares with a dev server of the last
release.

`scripts/modifications-differential.mjs` tests the form's promise on
configurations nobody picked by hand: a file the form lets out starts in the
workflow, and a setting it refuses for a modification reason is one the
workflow stops. A seeded generator (`--seed`, `--count`, `--full <p>` to
sometimes tick every row the library source can do) builds each case through
the UI, takes the downloaded file or the preview text, gives it to a stub
run (`--proof`), and compares; for a completed run it also compares the
workflow's "Modifications of this run" lines with the screen. It exits
non-zero on a disagreement. On 2026-12-25: 120 cases (seeds 20261225 and
30), no disagreement.

`scripts/osprey-check.mjs` checks the Osprey work of §14 in the browser, the
way `modifications-check.mjs` does for §13: the fields and their Osprey
labels, every rule and the click to its field, the workflow's own
`test-osprey-*.config` files through "Load config…", the diagram, the wizard
branch, Edit and Apply, layout, and with `--proof` files built in the browser
and given to stub runs. Screenshots go to `screenshots/osprey/`.

`scripts/osprey-differential.mjs` is `modifications-differential.mjs` for
Osprey: a seeded generator (`--seed`, `--count`) builds Osprey configurations
through the UI (library source, training files, the three option strings with
allowed and refused options, the settings with a field, modifications, vendor
RAW), gives each to a stub run (`--proof`) and compares, by reason. A script
of its own, so that the seeds of the other keep giving the cases on record.

`scripts/digestion-differential.mjs` is the same kind of test for the peptides
to look for (§15), over every engine and library source: the six settings at
random values, option strings with refused, warned-about and allowed options.
For a completed run it also compares the workflow's "Peptides of this run"
lines and its two warnings with the screen.

`scripts/visual-check.mjs` (Playwright + chromium) seeds `localStorage` for thirteen
form-state scenarios and screenshots both tabs. Used for visual smoke-checks
when touching the workflow graph or layout. Run `npm run dev` first, then
`node scripts/visual-check.mjs --port 5173`. Output PNGs land in `screenshots/`
(gitignored). `scripts/click-check.mjs` is a smaller companion that exercises
the click-to-focus behavior on input nodes.

`scripts/wizard-smoke.mjs` and `scripts/wizard-smoke-branches.mjs` walk the
wizard end-to-end (the happy path + the PDC / Cascadia / Carafe branches)
and dump screenshots under `screenshots/wizard*/`. Useful for verifying
that `shouldShow` predicates and per-screen radio cards still render
correctly after touching wizard/flow.ts or any screen file.

`scripts/edit-diag.mjs` drives the editable preview (§11): it measures the
read-only preview box vs the edit overlay box (they must match) and
screenshots the edit / confirm-dialog / syntax-error states to
`screenshots/edit/`. Run after touching `PreviewPane` / `CodeEditor` /
`PreviewActions` or the right-pane layout — the failure modes it guards
are the editor collapsing / `CodeEditor`'s two layers drifting out of
alignment, a second scrollbar appearing, and the modal being trapped in
the sticky stacking context (must portal to `document.body`).

## Architecture — the load-bearing concepts

### 1. Hybrid parameter metadata (the most important idea)

- **Schema-derived facts** (type, default, enum, hidden flag, min/max) live in
  `nextflow_schema.json`. The codegen script flattens nested `properties` to
  dotted paths (`pdc.study_id`, `encyclopedia.quant.params`, ...) and writes a
  strongly-typed `schemaDerived.generated.ts`. The generated file is
  **committed to git** so PRs make schema drift visible.
- **UX facts** (section, common/advanced tier, help text, widget choice,
  visibility predicates, required predicates) are **hand-authored** in
  `src/params/paramMetadata.ts`. This file is the primary edit target when
  changing the form.
- The two layers are merged at the type level. The compiler rejects
  `paramMetadata.ts` entries that reference paths not in the generated map
  (unless `virtual: true`).
- **Coverage gate** (`src/params/__tests__/metadata-coverage.test.ts`):
  every non-hidden schema path must be (a) a real `ParamMeta` entry,
  (b) listed in some virtual entry's `affects` array, or (c) in
  `IGNORED_PARAM_PATHS`. Otherwise the test fails — this is how schema
  drift is caught loudly instead of silently.
- **`defaultOverride` escape hatch** on `ParamMeta`: when the upstream
  `nextflow_schema.json` default disagrees with the workflow's actual
  `nextflow.config` default, or the builder ships another default on purpose
  (`search_engine`, `qc_report.skip`, the two cache directories), set
  `defaultOverride: <real default>` on the metadata entry. (`carafe.cli_options`
  had one until 2026-12: the schema now holds its real default, which the
  workflow checks against its config, so the copy here is gone.) Used for UI
  display only (placeholder + `Default: X` hint). Does NOT affect emit
  or validation by itself. Resolved by `getEffectiveDefault(meta)`.
- **`alwaysEmit` on `ParamMeta`**: marks a parameter as "load-bearing —
  always write it to the generated config, even when the user hasn't
  touched it". May be `true` (unconditional) or a `(state) => boolean`
  predicate that gates the behavior on form state. The emit pipeline
  picks the user's value if present, otherwise falls back to
  `getEffectiveDefault(meta)`. When the predicate returns false the
  param falls back to the normal emit-only-touched rule. The field UI
  suppresses the `Default: X` hint while always-emit is active because
  the value is already visible in the input. Evaluate via the exported
  `isAlwaysEmit(meta, state)` helper — don't compare the field directly.
  Pair with `defaultOverride` when the UI default differs from the
  schema default, and pre-seed the value in `createDefaultState` if a
  cross-field validator must see the value from first render. Currently
  used by: `search_engine` (true), `qc_report.skip` (true),
  `modifications.fixed` (true, with `emptyListIsValue`; see §13),
  the six settings of §15 (true), `diann.search_params` (predicate on
  `searchEngineIs('diann','DiaNN')`), `encyclopedia.quant.params` /
  `encyclopedia.chromatogram.params` (predicate on
  `searchEngineIs('encyclopedia','EncyclopeDIA')`),
  `cascadia.use_gpu` / `cascadia.score_threshold` (predicate on
  `searchEngineIs('cascadia','CascaDIA','Cascadia')`),
  `carafe.use_gpu` (predicate on `carafeEnabled`),
  `skyline.group_proteins` / `skyline.group_by_gene` /
  `skyline.protein_parsimony` (predicate on `skylineNotSkipped`), and
  `qc_report.report_format` (predicate on `qcReportNotSkipped`, paired
  with `defaultOverride: ['html']` — QC reports default to HTML only;
  see §5 for the matching cross-field rule).
- **`emptyListIsValue` on `ParamMeta`**: an empty list is a value of its own
  and is written. Only `modifications.fixed`: `[]` is "no fixed modification",
  and left out it would silently become the workflow's default. Everywhere
  else a field the user emptied is left out of the file (§4, §6).
- **`HIDDEN_ENUM_VALUES`** (`paramMetadata.ts`): enum values the schema has
  and the form does not offer. `EnumSelect` leaves them out, the field
  validator rejects them, and an upload does not load them (issue
  `unsupported-value`). Empty at present: `search_engine = 'osprey'` was
  hidden this way until the form learned Osprey (§14). The mechanism stays
  for the next such value.
- **`textWhen` on `ParamMeta`**: a label, help text and group heading that
  depend on the state, for a parameter that means something else in another
  run. With Osprey the Carafe switch and its file fields name the files
  Osprey tunes its prediction on (§14), and `spectral_library` and
  `carafe.use_gpu` have Osprey's help. **Never read `meta.label`, `meta.help`
  or `meta.group` to show or write them: call `resolveText(meta, state)`.**
  `Field` (which also hands the resolved texts to its widget), `Section` (the
  group headings) and the emitter's per-parameter comment do. `withOsprey({...})`
  is the helper for the common case.
- **`surfaceHidden` opt-in on `ParamMeta`**: deliberate exception to the
  "hidden schema params don't appear in the UI" rule. Set on a ParamMeta
  whose `path` binds to a schema entry marked `hidden: true` (the coverage
  test would otherwise reject the binding). Currently used by `images.diann`
  — users routinely override the DIA-NN container to a self-built image of
  a newer DIA-NN release because DIA-NN's strict license prevents
  redistribution of versions after 1.8.1 on registries like Docker Hub.
  The upload classifier prefers a `surfaceHidden` ParamMeta over the
  `hidden-preserved` fallback, so uploaded values populate the form field
  instead of landing in the preserved sub-block.

### 2. Mode toggle (General / PDC)

- `FormState.mode: 'general' | 'pdc'` lives in the Zustand store. Default
  general.
- Sets the top-level branching for the form: which input section is visible,
  whether `replicate_metadata` is shown, whether `search_engine` is forced to
  diann (PDC), etc.
- Helper predicates `inGeneral` / `inPdc` are defined in `paramMetadata.ts`
  and used in `visibleWhen` / `requiredWhen` closures.
- Mode switch via the UI calls `previewClearTargetsForModeChange` to identify
  touched-but-now-invisible paths; if non-empty, a `window.confirm` asks the
  user before wiping that branch's state.
- **Mode-specific option filtering**: the `Carafe input source` enum
  (`carafe.source`) exposes `pdc-files` / `pdc-sample` only in PDC mode.
  `EnumSelect` filters its options by current `mode`. `setMode` has an
  explicit cleanup branch that drops the value if it would become invalid
  after switching to General. If you add more mode-conditional enum
  options, follow the same pattern.

### 3. Store (`src/state/store.ts`)

Zustand store, persisted to `localStorage` (key
`nf-skyline-dia-ms.config-builder.v1`).

```
StoreState = {
  mode: 'general' | 'pdc',
  values: Record<string, unknown>,
  touched: Record<string, boolean>,
  preservedOuterText?: string,   // see §9 — verbatim outer blocks from upload
  metadata?: MetadataTable,      // see §12 — uploaded sample-metadata table
  showAdvanced: boolean,
  activeSection: SectionId | null,
  storeVersion: <CURRENT_STORE_VERSION>,
  migrationNotes?: string[],     // what a draft migration changed (v12)
}
```

Actions: `setValue`, `clearValue`, `setMode`, `toggleAdvanced`,
`setShowAdvanced`, `setActiveSection`, `reset`, `loadFromConfig`,
`loadMetadata`, `clearMetadata`, `dismissMigrationNotes`. Mode-change clearing logic
evaluates every `paramMeta.visibleWhen` against old vs. new state and clears
paths that would become invisible.

**Default state ships some values pre-set** (`createDefaultState`):
- `use_carafe: true` — Carafe is the recommended path; virtual so not emitted
- `search_engine: 'diann'` — paired with `alwaysEmit: true` on the meta;
  pre-seeded so the validator's `searchEngineIs('diann', 'encyclopedia')`
  predicate fires on first render (so e.g. `requiredWhen` on FASTA is
  active immediately).
- `qc_report.skip: false` — paired with `defaultOverride: false` and
  `alwaysEmit: true` on the meta. The upstream schema defaults `skip` to
  `true` (don't run QC); the builder flips this and writes `skip = false`
  explicitly so every generated config runs QC unless the user opts out.
- `batch_report.skip: true` — matches the upstream schema default. Not
  `alwaysEmit`; the seed only exists so the toggle and the dependent
  `visibleWhen` predicates (which hide child fields when skip is on)
  display the correct effective default from first render.
- `skyline.group_proteins: true` — paired with `defaultOverride: true` on
  the meta. The upstream schema defaults this to `false`; the builder
  flips it. `alwaysEmit` is gated on `skylineNotSkipped`, so the
  generated config writes `group_proteins = true` whenever Skyline is
  running.
- `qc_report.report_format: ['html']` — paired with
  `defaultOverride: ['html']` and `alwaysEmit` gated on
  `qcReportNotSkipped`. The schema declares no default; the builder ships
  an "HTML only" stance. Pre-seeded so the `qc-report-format-required`
  cross-field rule (§5) sees a valid selection from first render.

- `diann.site_scoring: true` — matches the workflow/schema default. Not
  `alwaysEmit`. The seed exists because `BooleanToggle` draws a value that is
  not `true` as off: without it the switch showed off beside "Default: on",
  and turning it off took two clicks (found in the browser, 2026-12-24). A
  boolean field whose default is `true` needs a seed for this reason;
  `msconvert.do_simasspectra` and `encyclopedia.save_output`, both advanced,
  have none and still show off.
- the six settings of the Peptides and charges section (§15), with the schema's
  defaults — `alwaysEmit`, and seeded so that the form shows what the file will hold.
- `msconvert.do_demultiplex: true` — matches the workflow/schema default.
  Not `alwaysEmit`; the seed exists so the toggle shows the value the
  workflow would actually use, and so the `vendor-raw-demultiplex` rule
  (§5) fires on the untouched case. Without the seed the value reads
  `undefined`, the rule stays silent, and the builder happily emits a
  config with `use_vendor_raw = true` and no demultiplex line — which the
  workflow then rejects at startup, since its own default is `true`.

If you change what's pre-seeded, bump `CURRENT_STORE_VERSION` so the
`persist.migrate` step resets stale browser drafts to the new default.
(Currently `13`; v10 pre-seeded `msconvert.do_demultiplex`; v9 changed
batch-map entries from `{name, path}` to `{name, paths[]}`; v8 added the
persisted `metadata` table, see §12.)

v11 to v13 are real migrations: a v10, v11 or v12 draft is **kept**. v11:
`dropStaleNulls` (`params/nullPolicy.ts`) removes the touched nulls that an
upload used to store and no longer does (§9, Value coercion). v12:
`migrateLegacyModifications` (`params/legacyModifications.ts`) takes out what
the workflow stops on since its modification parameters, the same function an
upload uses (§13). It cannot show a dialog, so what it changed goes into
`migrationNotes`, which `MigrationNotice` lists above the form until the user
dismisses it (`reset` and `loadFromConfig` clear it). A kept draft is also
given the seed that v12 added (`diann.site_scoring`), which a reset would
have brought with it. Any older version still
resets. v13 only gives a v10, v11 or v12 draft the seeds of §15; it converts
nothing. Write a migration like these, instead of a reset, when a change makes
some stored values invalid but leaves the shape alone.

### 4. Emit-only-touched invariant (DO NOT BREAK)

`emitConfig(state)` outputs **only paths where `touched[path] === true`**,
PLUS any params for which `isAlwaysEmit(meta, state)` returns true (either
the `alwaysEmit: true` flag or an `alwaysEmit` predicate that fires for the
current state — see the list in section 1).
A param the user never edited and that isn't active under `alwaysEmit` is
*not* emitted, even if its current value equals the schema default. The
workflow's own `nextflow.config` supplies defaults; this app generates
an **override** file. Schema defaults are shown in the UI as placeholder
+ `Default: X` hint, but never written to state until the user types.

For `alwaysEmit` params: the emitter takes the value from
`state.values[path]` if present (even when not touched — e.g. seeded by
`createDefaultState`), otherwise falls back to `getEffectiveDefault(meta)`. A number
field that was emptied holds `undefined`, which counts as not present.

**Touched is not "shown".** `collectEntries` does not look at `visibleWhen`:
a value typed into a field that another setting has since hidden stays in
the store and is **still written** (engine-specific parameters after the
engine was changed, `panorama.*` after upload was turned off, QC and Skyline
children after a skip). The workflow ignores those, as far as checked. Only a
mode switch clears such values (§2).

**The one exception is Carafe** (`isLeftoverCarafeValue` in `emitConfig.ts`).
The workflow runs Carafe whenever one of its four inputs is set, and rejects
two at once, so a leftover here changes what runs. A path in the `use_carafe`
entry's `affects` list is written only while its field is shown: Carafe on,
and for the four inputs and the glob / regex the matching `carafe.source`.
The values stay in the store, so turning Carafe back on restores them. The
gate reads the fields' own `visibleWhen`; for `carafe.spectra_glob` /
`_regex` that is the glob-regex pair's, not the toggle's (the toggle lists
them in `affects` too, and is what `VIRTUAL_PARENT_BY_AFFECTED_PATH`
returns). If a new parameter can switch a workflow branch on by merely being
set, gate it the same way; do not rely on its field being hidden.

**`modifications.fixed` is held back while a question is open.** It is
`alwaysEmit`, but while an old configuration's question is unanswered
(`FIXED_QUESTION_KEY` in `values` and the field not touched, §13) the line is
left out, so that the preview's text does not answer for the user. The
download is blocked meanwhile.

Verbatim text in `state.preservedOuterText` (captured from a previously
uploaded config — see §9) is appended after the closing `}` of
`params { }` under a banner. This is the one exception to "only emit
what's modelled in metadata": it's user-provided source carried through
without re-parsing.

Touched paths with no `ParamMeta` AND no `VIRTUAL_PARENT_BY_AFFECTED_PATH`
fallback — typically hidden / infrastructure params like `images.diann`
loaded verbatim from an upload — emit into a synthetic "Preserved from
uploaded config" sub-block at the end of `params { }`, namespace-collapsed
the same way real sections are (so `images.diann` + `images.proteowizard`
render as one `images { … }` block). They share `state.values` /
`state.touched` with regular paths; only the routing in `groupBySection`
distinguishes them.

**Such a path is written only if the schema has it** (`isNotAParameter` in
`emitConfig.ts`, asked in `collectEntries`). `values` also holds keys that
are no parameters: the wizard's `quant_input_format` (§10), which is
touched, and `FIXED_QUESTION_KEY` (§13), which is not. Until 2026-12-26 a
touched one went into the "Preserved" sub-block (a wizard-made config of
v0.1.11 has `quant_input_format = '…'` there), and the workflow warns about
a parameter it does not know. A new key of the form's own needs no gate; a
key that must reach the file needs a `ParamMeta` or a schema entry.

**Always-emitted `standard` execution profile** (a second exception to
"emit only modelled params"). After `params { }`, the emitter appends a
`profiles { standard { … } }` block (see `renderProfilesBlock` in
`emitConfig.ts`) so users always have a visible, commented place to set
local-run resources. It carries `process.executor`,
`process.resourceLimits = [ cpus, memory, time ]`, and the two cache-dir
`params.*`. The values come from five form fields —
`max_cpus` / `max_memory` / `max_time` / `mzml_cache_directory` /
`panorama_cache_directory` (listed in `PROFILE_PARAM_PATHS`) — which are
**routed out of `params { }` entirely** (`collectEntries` skips them) and
into this profile. The profile is built from `state.values[path]` if set,
else `getEffectiveDefault(meta)`; the two cache dirs use `defaultOverride`
(`mzml_cache` / `raw_cache`) because the schema defaults are the upstream
author's absolute cluster paths.

Two worlds, branched on `hasPreservedProfilesBlock(state.preservedOuterText)`
(exported from `paramMetadata.ts` — a structural `/profiles\s*\{/` test, so
any inner profile name counts):
- **We own the profiles layer** (fresh config, or uploaded config with no
  `profiles { }`): the generated `standard` profile is emitted; the five
  form fields are visible.
- **The user owns it** (uploaded config already has a `profiles { }`): the
  generated profile is **suppressed** (we never override the user's
  profiles, which may have arbitrary names like `slurm` / `aws`); their
  block round-trips verbatim via `preservedOuterText`. The five form fields
  are hidden (`visibleWhen: noPreservedProfiles`) and `PreservedBlocksNotice`
  explains resources are managed in their own profiles section.

### 5. Validation

Two layers, both running on every state change:

1. **Per-widget Zod schemas** (`fieldSchemas.ts`) — applied only to *visible*
   and *touched* fields. Type-shape correctness.
2. **Hand-rolled cross-field rules** (`crossFieldRules.ts`) — 71 rules, each
   with `id`, `severity: 'error' | 'warning'`, and a `check(state)` returning
   `null` or `{ message, fields }`. Rule IDs are stable and referenced by
   tests. Rules 20-26 are the metadata-membership rules (`metadata-*-valid`):
   they no-op unless a metadata table is loaded, then error if a selected
   value isn't a column / replicate / control-value present in it — see §12.
   The fourteen rules of `modificationRules.ts` (`modifications-*`, the site
   scoring warning and the four
   `*-modification-options`) mirror the workflow's startup checks on
   modifications — see §13. The fourteen of `ospreyRules.ts` (`osprey-*`,
   ten errors and four warnings) mirror its checks of an Osprey search — see
   §14. The eleven of `digestionRules.ts` mirror its checks on the peptides to
   look for — see §15.

`batch-names-valid` mirrors `normalize_batch_map()` + `validate_batch_names()`
in the workflow's `modules/utils.nf`: surrounding whitespace is **trimmed**
(by the workflow, and by `normalizeQuantSpectraDir` on emit), so names are
compared trimmed and only separators / control chars are rejected. It adds a
uniqueness check the workflow gets for free — a Groovy Map can't hold
duplicate keys, but the form's entry list can, and the emitter's name→path
map would silently keep only the last one. Keep the two in sync: if the
workflow's rule changes, change this rule too.

`vendor-raw-engine` mirrors a startup check in the workflow's `main.nf`:
`use_vendor_raw` with EncyclopeDIA or Cascadia is an **error** (it was a
warning until the workflow started rejecting the combination). DIA-NN, Osprey and
no-search (`search_engine: null`) are allowed, and the rule is silent under
`msconvert_only`, where `msconvert-only-vendor-raw` applies instead. Keep it
in sync with the workflow, like `batch-names-valid`.

`diann-search-params-managed-flags` mirrors `check_diann_search_params()` in
the workflow's `main.nf`: with DIA-NN as the engine (and not `msconvert_only`),
`diann.search_params` may not hold `--mass-acc`, `--mass-acc-ms1`, `--window`
(the workflow passes them from `diann.mass_acc` and the other tolerance
fields) or any flag in `DIANN_MANAGED_FLAGS` (flags the workflow passes itself
or that would break one of its DIA-NN steps). Whole-token match. The issue's
`fields` name the replacement fields, including the `diann.chrom_lib_*` ones
when empirical-library spectra are set. The flag list is copied from the
workflow; keep the two in sync.

`diann-chrom-lib-tolerances-unused` (a **warning**) mirrors the `log.warn`
at the end of the same workflow function, with its caller's gate: a DIA-NN
search, not `msconvert_only`, no empirical-library spectra, and at least one
`diann.chrom_lib_*` value set. Those three fields are hidden in that state,
so the issue's first field is `chromatogram_library_spectra_dir` and the
message says how to remove the values (Edit in the config preview).

`pdc-gene-data-requires-group-by-gene` mirrors a startup check in the
workflow's `main.nf` (audit item R72, 2026-12-07): `pdc.gene_level_data`
without `skyline.group_by_gene` is an **error**, because the gene report step
takes only a QC database built per gene. It has the workflow's gate: silent
under `msconvert_only`, with `skyline.skip`, and when neither report runs.
"Runs" is read as the generated file will say it: `qc_report.skip` is always
written, so anything but `true` means the QC report runs, while
`batch_report.skip` is written only when set and the workflow skips by
default, so only `false` means the batch report runs. It is not gated on PDC
mode: the field is hidden outside it, but a value left there is still
written (§4) and the workflow's check does not ask for a PDC run, so the
message then says to remove the line with Edit in the config preview. Keep it
in sync with the workflow.

Rules read `state.values` whatever the visibility of the field. A rule on a
Carafe parameter must gate on `use_carafe` and on `carafe.source`, as the
emitter does (§4), or it reports a value that is not written. "The Carafe
step runs" is `carafeStepRuns` (`paramMetadata.ts`), not the switch alone:
with Osprey the switch names training files (§14).

`batch-mode-engine`: named batches need DIA-NN or Osprey (general mode), a
PDC batch file DIA-NN. `fasta-required-when-searching` includes Osprey, which
needs the FASTA with a library of the user's too.

`runValidation(state) → ValidationReport`. The download / copy buttons
gate on `report.isDownloadable` (no error-severity issues anywhere).
Warnings render in the summary but do not block.

**Reaching the field behind an issue.** Validation looks at `visibleWhen`
only, never at the tier, so a blocking error can sit on an advanced-tier
field while "Show advanced options" is off and the field is not rendered
(typical after an upload: an old `diann.search_params` holding `--mass-acc`).
`ValidationSummary` takes a `revealAdvanced` prop for this, and passes the
issue's `fields` to `goToField` (`src/lib/goToField.ts`). With the option
set, an issue that names, anywhere in its `fields`, an advanced field that
only the toggle keeps off the page turns `store.showAdvanced` on (inside
`flushSync`, so the field is rendered before the lookup). `goToField` then
scrolls to **the first named field that is on the page**, not to
`fields[0]`: a rule can name a field its own condition hides
(`panorama-import-prereqs` fires exactly when `panorama.import_skyline` is
hidden). `FormPane` sets the prop; the wizard's Review screen does not,
because it has no form behind it and the wizard never flips
`store.showAdvanced` (§10). A field hidden by `visibleWhen` stays hidden,
and the toggle is left alone when it would reveal nothing. The workflow
graph's click-to-focus (§7) goes through the same function.

`useFormState()` and `useValidation()` (`src/hooks/useValidation.ts`) hand
the predicates `preservedOuterText` as well as mode / values / touched.
Build a `FormState` for a `visibleWhen` any other way and
`noPreservedProfiles` silently reads "no profiles block".

A field that can be required (`requiredWhen`) must be `tier: 'common'`
(tested in `requiredWhen.test.ts`; `qc_report.report_format` is the listed
exception, being pre-seeded with a valid value).
Don't swap this for "render an advanced field while it has an error": the
field would unmount on the keystroke that clears the error, mid-edit.

### 6. Groovy emitter

Pure function `emitConfig(state, options?) → string`. Highest-stakes
correctness boundary in the app. Order of operations:

1. Filter to touched entries (plus any `alwaysEmit` paths).
2. Normalize the `quant_spectra_dir` tagged union (`{kind: 'single'|'list'|'batch-map', ...}`)
   to its concrete shape.
2a. Write the two modification lists in one form (`normalizeModificationList`:
   table order, the residue letters of one modification in one entry,
   `Phospho@STY`). A list with an entry outside the table is left as it is; a
   value that is no list is left out, so `modifications.fixed = null`, which
   the workflow refuses, cannot be written.
2b. **Percent-encode URL field values** (`encodeUrl.ts`, applied in
   `collectEntries` after normalization). For URL-bearing fields only —
   every `file-or-url` widget plus the explicit `URL_BEARING_EXTRA_PATHS`
   set (`panorama.upload_url`, `quant_spectra_dir`, `skyline.skyr_file`) —
   each string leaf (also array elements / batch-map values) is run through
   `encodeUrlValue`. That helper touches a value **only when it has a
   `scheme://` prefix** (so bare local paths like `/data/My Lab/x.raw` are
   left exactly as typed) and delegates encoding to the platform `new
   URL().href`: spaces → `%20`, double-encoding-safe (an existing `%20` /
   `%40` passes through), `@` and other URL-significant chars kept, and it
   falls through unchanged on malformed input (the constructor throws). It
   is idempotent, so parse→emit round-trips are stable. To add a URL field
   that isn't `file-or-url`, add its path to `URL_BEARING_EXTRA_PATHS`.
3. Skip *virtual* entries that don't write a real path.
4. **Group entries by UI section** (in `sections.ts` order). Sections with
   no emitted entries are dropped. Each entry's section comes from either
   its direct `paramMetadata` entry OR its parent virtual entry in
   `VIRTUAL_PARENT_BY_AFFECTED_PATH` (e.g. `quant_spectra_glob`
   inherits the `input-general` section from its `glob-regex-pair`
   parent). Anything that lands in neither bucket goes into a synthetic
   "preserved" group emitted at the end of `params { }` under a
   `// === Preserved from uploaded config ===` banner — typically
   uploaded hidden / infra params with no UI control (see §9). Only
   schema paths get this far: a touched key in neither bucket that the
   schema lacks was left out in step 1 (§4).
5. Within each section, build a namespace tree and emit:
   - **block form** (`pdc { ... }`) when a namespace has ≥2 emitted
     children at the same level, otherwise dotted form (`pdc.study_id = 'X'`).
   - a section banner comment (`// === Title === \n // blurb…`) before
     the section's contents.
   - a per-param comment (`// Label — help text…`) above every leaf
     assignment, wrapped at `COMMENT_BODY_WIDTH` (81 cols of content
     after the `// ` prefix). Affected sub-paths without their own
     metadata entry (e.g. `quant_spectra_glob`) are emitted without a
     per-param comment.
6. Always prepend the header comment with version + UTC timestamp.

Ordering is **section-driven, then metadata-order within a section**.
There is no longer any "scalars first" hoisting at the top of `params { }`
— a `pdc { ... }` block now appears wherever the input-pdc section
falls, even if other sections contain only scalars.

Each namespace prefix (`pdc.`, `carafe.`, `encyclopedia.`, …) lives in
exactly one section, with one exception: `diann.site_scoring` is in the
Modifications section (§13), where it is written as one dotted line, while
the other `diann.*` parameters are in the search section. If you add a
parameter that breaks the invariant, the same namespace would render as two
separate blocks (e.g. `pdc { ... }` twice in different sections). Groovy DSL
accepts this but it's noisy — prefer assigning new params to the section
that owns their namespace.

Tested via **golden files** in `src/emit/__tests__/golden/*.config`. To add
a scenario: create a new `.config` file, add a test that constructs the
matching state via `makeState({...})` and asserts equality with the file.
Output is byte-stable when `version` and `timestamp` are passed as options.
When you change anything that affects rendering (e.g. wording of a
section blurb, label, or help text; section order; banner format) you
must regenerate every golden — a tiny temporary test that writes
`emit(state)` to disk is the fastest way to do this.

### 7. Workflow graph (live DAG visualization)

The right column of the app exposes three tabs: **Config preview** (the Groovy
override emitter, default tab), **Workflow graph** (an SVG visualization
of the Nextflow DAG that *would actually run* given the current form state),
and **Metadata** (the uploaded sample-metadata spreadsheet — see §12).

Architecture mirrors the emitter:

- **`src/workflow/computeWorkflowGraph.ts`** — pure function
  `(state: FormState) → WorkflowGraph`. **No React, no store, no DOM imports.**
  Reads `state.values` and `state.mode` directly; **does NOT consult `state.touched`**
  (the graph reflects the workflow that would run for the current values, not
  what's been emitted to the config).
- **`src/workflow/layout.ts`** — assigns `(x, y)` centers to nodes by re-indexing
  used stages to a contiguous row sequence, returns viewBox dimensions.
- **`src/components/workflow/WorkflowGraphSvg.tsx`** — hand-written SVG.
  No `<canvas>`, no D3/Visx/ReactFlow. Process nodes are rounded rectangles;
  file nodes are rectangles with a dog-ear cut (polygon path) in the top-right
  corner to evoke a document.
- **`src/components/workflow/WorkflowGraphPane.tsx`** — pane wrapper. Hugs
  intrinsic content height (don't change to `h-full` — that reintroduces a
  large empty whitespace gap below the graph since unlike PreviewPane the SVG
  has a fixed natural height).
- **`AppShell.tsx`** owns the active-tab state
  (`'preview' | 'graph' | 'metadata'`, defaults to `'preview'`; the third
  Metadata tab is §12). The mobile show/hide toggle wraps the entire tabbed
  area, preserving prior behavior. All non-preview tabs are disabled while
  the preview is in edit mode (they'd unmount `PreviewPane` and lose the
  buffer).

**Active-only graph**: only nodes that will actually run / be consumed are
emitted. Unselected branches (the other search engines, FASTA in Cascadia
mode, the user library when Carafe is supplying one, optional inputs the user
hasn't filled) are omitted entirely — *not* faded. This keeps the graph
focused on "what's about to run." There are only two node statuses:

- `active` — process will execute / file is provided. Accent fill.
- `required-missing` — user-supplied input that's needed but not set.
  Same chrome as a filled file node, but the filename slot renders `?`
  in red (`MISSING_LABEL_COLOR` in `WorkflowGraphSvg.tsx`). The descriptive
  sublabel ("Spectra files", "FASTA database", etc.) is shown in its
  normal position.

**Skyline template special case**: the workflow uses a built-in default
template if the user doesn't supply one, so the template node is always
'active' when Skyline runs — labeled `Default template` when unset, the
filename when set.

**Click-to-focus**: input file nodes that carry a `formPath` are clickable
(also keyboard-activatable via Enter/Space). A click scrolls the matching
`#field-<path>` into view, focuses the first input within it, and briefly
flashes the field's background (`.wf-field-flash` keyframes in
`index.css`). It goes through `goToField` with `revealAdvanced`, so a node
whose field is advanced-tier (`skyline.template_file`, `skyline.skyr_file`)
turns "Show advanced options" on first. Process and output nodes have no `formPath` and remain
non-interactive. The Carafe-input node has a special fallback: when
`carafe.source` is unset, its `formPath` is `'carafe.source'` itself
(the source-selector dropdown) so the click always lands somewhere
useful; once a source is picked, `formPath` switches to that source's
specific value field.

**Edge routing**: edges that span 2+ rows are routed with a cubic bezier
that bows past the central column of intermediate nodes. The `apexX` is
placed `APEX_CLEARANCE` (24px) outside the obstacle envelope; the
control-point x is back-solved from `apexX` because for a cubic with
both control points at the same x, the curve's midpoint sits only ~75%
of the way out toward that x. Side selection picks whichever side
minimizes total endpoint travel. If both endpoints already sit clearly
to the same side of the obstacle, the curve falls back to a plain
straight bezier (cleaner). Adjacent rows always use the simple bezier
since there are no obstacles in between. **Don't replace this with
orthogonal/Manhattan routing through side channels** — the user
explicitly rejected that approach as "not natural" because the lines
flowed out to the page edges and back in.

**Conditional gating** is hand-coded in `computeWorkflowGraph.ts` against
`state.values`. Do **not** try to reuse `requiredWhen` from `paramMetadata.ts`
— the form's "required" semantics differ from the workflow's. If the workflow
adds a new conditional process, edit `computeWorkflowGraph.ts` and add a
matching scenario test in `__tests__/computeWorkflowGraph.test.ts`.

**Sub-process granularity** — the graph models conditional sub-processes that
actually fire, not just top-level branches:
- `Convert to mzML` (msconvert) appears only when RAW files are present AND
  `use_vendor_raw` is not set, whatever the engine: the workflow's input
  resolution skips msconvert without looking at the engine. Vendor RAW with
  EncyclopeDIA or Cascadia is rejected by the workflow at startup and by the
  `vendor-raw-engine` rule here, so in a valid config only DIA-NN and
  no-search reach that branch. Carafe spectra always trigger msconvert for
  RAW (Carafe ignores `use_vendor_raw`).
- `Extract Bruker` (unzip) appears only when `.d.zip` files are present.
  EncyclopeDIA/Cascadia don't accept `.d.zip` so the node is suppressed for
  them.
- `Predict library (DIA-NN)` appears only when DIA-NN runs without a
  user library and without Carafe.
- `Convert .blib → .dlib` and `Convert .dlib → TSV` appear when the user's
  library file extension forces them. Never with Osprey, which reads a
  `.blib`, a `.tsv` and a `.parquet` itself.
- **Osprey** (§14): without a library, `Predict library` (`process.osprey-predict`,
  sublabel `Osprey`) makes `output.predicted-library` (`.blib`), which
  `Osprey search` (`process.osprey`, one node for the four steps the workflow
  splits the search into) is given with the prepared spectra;
  `output.osprey-results` goes to Skyline. The search is not given the FASTA.
  With training files (the Carafe switch on, no library):
  `Predict training library` (`process.osprey-training-library`) →
  `Tune prediction models` (`process.osprey-tune`, which is also given the
  training spectra) → `Tuned models` (`output.osprey-model`) → `Predict
  library`, on stages 3, 3.3, 3.6 and 3.8. The training input reuses
  `input.carafe-spectra` (sublabel `Training files`); it goes through
  msconvert unless `use_vendor_raw` is set (Carafe's always does) and is
  never unzipped. No `process.carafe`, no empirical-library node. In the
  code `carafe` means "the Carafe step runs" (the switch on, engine not
  Osprey). The Panorama upload gets the result, the predicted library and
  the tuned models.
- `Convert library → .dlib` (`process.carafe-to-dlib`, sublabel `EncyclopeDIA`)
  appears when Carafe makes the library and the engine is EncyclopeDIA: the
  library Carafe writes for EncyclopeDIA is a table EncyclopeDIA cannot search,
  so the workflow converts it first (`ENCYCLOPEDIA_CARAFE_TSV_TO_DLIB`, workflow
  audit item C5, fixed 2026-12-04). Its output (`output.carafe-dlib`) is what
  the search and the empirical-library build are given. With DIA-NN there is
  no such step. No `spectral_library` is needed for this combination, which is
  what the wizard and the `encyclopedia-requires-library` rule already said.
- Empirical-library build (`Build empirical library`, with sublabel
  `EncyclopeDIA` or `DIA-NN (subset search)`) appears when
  `chromatogram_library_spectra_dir` is set and the engine supports it
  (Cascadia ignores it). The user-facing concept is "empirical library";
  the underlying schema path still uses the legacy `chromatogram_library_*`
  names, and EncyclopeDIA's tooling still calls its build step
  "chromatogram." Don't rename the schema keys.
- `Calibrate tolerances` (`process.diann-calibrate`, sublabel `DIA-NN`) appears
  before the DIA-NN search unless all three of `diann.mass_acc`,
  `diann.mass_acc_ms1` and `diann.scan_window` are set (a finite number each).
  It takes the prepared spectra and the library the search will use (the
  empirical library when there is one) and feeds the search node directly, a
  process-to-process edge. `process.diann-narrow-calibrate` (sublabel
  `DIA-NN (subset search)`) does the same for the DIA-NN empirical-library
  search, gated on the three `diann.chrom_lib_*` values. The two sets are
  independent, as in the workflow (`subworkflows/diann/calibrate.nf`). The
  nodes sit on half stages (6.5 and 4.5): `layout.ts` sorts stages numerically
  and re-indexes them, so a half stage is a row of its own with no
  renumbering. Carafe's own DIA-NN search is never calibrated and has no node.
- `Annotate doc` appears when replicate metadata is set or in PDC mode.
- `Minimize doc` appears only when `skyline.minimize == true`.
- `Quantity tables` (`process.quant-tables`, output `output.quant-tables`)
  appears whenever a Skyline document is made, whatever `qc_report.skip` and
  `batch_report.skip` say: since 2026-12 the workflow always writes the
  unnormalized precursor and protein tables (`SKYLINE_EXPORT_QUANT_REPORT`
  and `WRITE_QUANT_TABLES`, one node here; there is no parameter for it). It
  reads the final document (the minimized or annotated one when there is
  one) and its output has an edge to the Panorama upload, because the tables
  are uploaded. The QC and batch reports are not uploaded and have no such
  edge.

File types are inferred from spectra paths' extensions (`.raw`, `.mzML`,
`.d.zip`); when types can't be determined (directory without glob) the
detector returns `uncertain` which conservatively triggers msconvert.

**Carafe override**: when `use_carafe === true`, the user spectral-library
input node is omitted entirely (Carafe overrides `params.spectral_library`
in the workflow with a warning). The library-consuming process gets its
edge from the Carafe-generated library output instead.

**Rendering rules to keep in mind**:
- Edges are filtered against the final node set; a "edge integrity" test
  guards this. Don't emit dangling edges.
- All SVG hand-written. Adding a chart library would violate the no-UI-libs
  rule and add weight that hand-rolled paths don't need.

### 8. Widget catalog

Each widget is a memoized React component receiving `WidgetProps`:

| Widget                | Used for                                          |
| --------------------- | ------------------------------------------------- |
| `text`, `file-or-url` | `TextInput`                                       |
| `textarea`            | `TextareaInput`                                   |
| `number`              | `NumberInput`                                     |
| `boolean`             | `BooleanToggle` (switch-style)                    |
| `enum`                | `EnumSelect` (native `<select>`)                  |
| `multi-enum`          | `MultiEnumChecks` (checkbox group)                |
| `string-list`         | `StringListInput` (chip-style)                    |
| `glob-regex-pair`     | virtual — pairs `*_glob` + `*_regex` mutex'd; a regex is written with `<glob> = null` (§14) |
| `batch-map`           | virtual — list of `{name, paths[]}` rows          |
| `spectra-source`      | virtual — radio for single / list / batch-map     |
| `metadata-single`     | `MetadataSingleSelect` — select when metadata loaded, else `TextInput` |
| `metadata-multi`      | `MetadataMultiSelect` — checkbox group when loaded, else `StringListInput` |
| `modification-list`   | `ModificationPicker` — checkboxes over the workflow's table (§13) |

Virtual widgets have `virtual: true` and list real schema paths in `affects`
so the coverage test sees them as accounted for.

The two `metadata-*` widgets carry a `metadataSource: 'columns' |
'replicates' | 'control-values'` on their `ParamMeta` and read
`store.metadata` to source options; with no table loaded they delegate to
the free-text widget (their pre-metadata behavior). They store the same
value shapes as `text` / `string-list`, so emit and the round-trip are
unaffected. `metadata-multi` is in the list-storing-widget set in
`mapToState.ts` (alongside `string-list` / `multi-enum`). See §12.
`modification-list` is in that set too.

### 9. Config upload (parse → state restoration)

The inverse of the emit pipeline. The "Load config…" button in the header
lets users upload an existing `pipeline.config` and have its values
restored into the form. All parsing happens in the browser; nothing is
sent anywhere.

**Pipeline:**

```
text → checkWellFormedness (HARD GATE — rejects on any syntax error)
     → parseConfig (lex + parse + locate params { } + flatten)
     → mapToState (classify + coerce + infer mode/carafe)
     → loadFromConfig (atomic store replace)
```

The well-formedness check is a pre-flight gate run by `UploadControl`
**before** `parseConfig`. If it reports any issue the upload is rejected
outright — no partial state load. This exists because the lexer and
parser both recover from typos (the lexer emits a STRING token for
`'unterm` plus an error; the parser skips stray tokens via `recover()`
to the next IDENT/RBRACE/EOF). Without the gate, a file with a single
syntax error would silently load only the salvageable entries, leaving
the user with a half-loaded form and no signal that anything was lost.

**Modules** (`src/parse/`):
- `groovyLexer.ts` — tokenizer for the Groovy subset we accept (single,
  double, and triple-quoted strings with `\\ \' \" \n \r \t \b \f \0`
  escapes; integers, decimals, scientific notation, `_` digit
  separators, type suffixes `L G F D I`; `// /* */` comments; `;`,
  which the parser takes after a statement and nowhere else, as Nextflow
  does: the workflow's example configuration ended lines with it until 2026).
  Rejects GString interpolation (`${...}`) — there's no way to
  evaluate it statically.
- `groovyParser.ts` — recursive-descent parser into a small AST of
  `block`, `assignment`, and `directive` nodes. Error recovery: every
  parse failure pushes a `ParseError` and resyncs at the next IDENT /
  RBRACE / EOF. **A block ends at the brace that matches its opening one**,
  counted over the tokens before parsing (`matchBraces`), never at the first
  brace the recovery meets: outer blocks hold Groovy we don't model (quoted
  selectors, closures), and until 2026-12-29 one of those cut the block and
  dropped the rest of the file without a word (audit item R108). Distinguishes list literals (`[1,2,3]`) from map
  literals (`['k':'v']`) by lookahead on `KEY ':' `. `directive` is
  the Nextflow method-call form (`includeConfig 'path'`) — whitelisted
  by name in `FILE_SCOPE_DIRECTIVES` so typos like `fasta '/db'` still
  error loudly. To add a new directive, append its bare identifier to
  that set; the parser will then capture it with start/end offsets
  identical to a block.
- `wellFormedness.ts` — `checkWellFormedness(source) → { isWellFormed,
  issues }`. Internally runs `lex` + a brace/bracket balance pass +
  `parseTokens`, aggregates and dedupes the errors, and decorates each
  with a pre-built source-line snippet (line + caret indicator) for
  rendering in `<pre>`. **Deliberately app-agnostic** — depends only on
  the other parse-stack modules and `types.ts`, so it's reusable from
  any other GUI built on the same Groovy subset.

  Strictness is split into two tiers:
    * **File-wide** (enforced everywhere, including outer blocks):
      unterminated strings, unterminated `/* */` comments, and
      brace/bracket balance. These break the lexer's ability to find
      subsequent tokens (or, for balance, our ability to locate block
      boundaries) — any of them anywhere in the file is fatal.
    * **Scoped to `params { }`** (NOT enforced in outer blocks like
      `process { }`, `profiles { }`): GString interpolation,
      unexpected characters, invalid number literals, and every parse
      error (missing `=`, expected-value with wrong token, unclosed
      lists/maps, etc.).

  The scoping matters because outer blocks round-trip verbatim via
  `parseConfig.collectOuterScope` — their contents may use the full
  Groovy / Nextflow grammar (Nextflow selectors `withName:NAME { … }`
  / `withLabel:LABEL { … }`, dotted reference values like
  `params.max_cpus`, GString interpolation `"${params.outdir}/x"`,
  closures, operators). We don't model any of that, so we
  don't get to call it "malformed". The scope is computed by walking
  the parsed AST for a `params` block (two-pass top-level-first, same
  strategy as `parseConfig.findParamsBlock`) and using its line range
  to filter scoped issues. If no params block is found, scoped issues
  are dropped entirely — downstream `parseConfig` will produce its own
  "no params { } block found" diagnostic. To re-use the module for a
  different config grammar, change the `SCOPED_BLOCK_NAME` constant
  inside the module.

  Balance pass does NOT pop on mismatch so one stray closer doesn't
  cascade into two errors.
- `parseConfig.ts` — orchestrator. Locates the first `params { }` block
  via two-pass search (prefer top-level over nested wrappers like
  `profiles { standard { params { } } }`). Supports the
  `params.pdc { ... }` shorthand (segments after `params` become a
  prefix). Flattens block + dotted forms into a single `(path, value)`
  entry list. Deduplicates with last-wins. Outer scope is split into two
  buckets: `preservedOuterBlocks` (named braced blocks like `process { }`
  / `profiles { }` AND whitelisted method-call directives like
  `includeConfig 'path'`, captured verbatim as source slices via the
  start/end offsets the parser attaches to `AstBlock` / `AstDirective`)
  and `ignoredTopLevelAssignments` (bare `foo = 'x'` at file scope,
  still discarded — there's no good way to round-trip them without
  evaluating the RHS).
- `mapToState.ts` — entries → `FormState` + `UploadReport`. The most
  judgment-heavy module; see decisions below.

**Path classification** (in `mapToState.classify`):
1. `IGNORED_PARAM_PATHS` membership → `ignored-param` (discarded).
2. Not in `schemaDerived` → `unknown-param` (discarded).
3. Has direct `ParamMeta` with `surfaceHidden: true` → coerce normally
   (deliberate surface of a hidden schema path, e.g. `images.diann`).
4. Schema entry has `hidden: true` → `hidden-preserved`: loaded into
   state.values + touched, reported as `hidden-param-preserved`
   (informational, sky-blue in dialog). The emitter routes them to the
   "preserved" sub-block inside `params { }` since there's no
   `ParamMeta` driving section assignment.
5. Has direct `ParamMeta` → coerce normally.
6. Has no direct `ParamMeta` but is the target of some virtual entry's
   `affects` list (`quant_spectra_glob`, `chromatogram_library_spectra_glob`,
   `carafe.spectra_glob` / `carafe.spectra_regex`) → look up the
   parent virtual via `VIRTUAL_PARENT_BY_AFFECTED_PATH` and coerce
   using that meta. Without this fallback, upload would flag these
   as `unknown-param` and the form's glob-regex-pair widgets would
   silently lose user-set values on round-trip.

**Recognized UI virtuals** (`use_carafe`, `carafe.source`) are pulled
out of the entry stream up front so they're not flagged as unknown —
they feed the carafe inference instead. Other virtual paths in
`paramMetadata` (e.g. `quant_spectra_files`) shouldn't appear in real
files; if they do, they're flagged as unknown.

The same `VIRTUAL_PARENT_BY_AFFECTED_PATH` map is built independently
in `mapToState.ts` and `emit/emitConfig.ts` — kept duplicated rather
than extracted to avoid coupling the parse and emit pipelines. If you
change `affects` semantics, update both.

**Value coercion** is shape-driven against `schemaDerived[path].shape`:
- `boolean`, `integer`, `number`, `string`, `enum`: strict; mismatches
  drop the value with a `type-mismatch` / `enum-mismatch` issue.
- `null` on a form parameter is decided by `nullPolicy(path, schema)` in
  `src/params/nullPolicy.ts`, before `coerce` runs. `= null` is how the
  workflow's own `nextflow.config` writes an unset parameter, so such lines
  are common. A touched null must not sit in the store: everything keyed on
  `values` / `touched` would read it as set (the per-field validators, which
  reject null and block download; mode inference, where `pdc.study_id =
  null` selected PDC mode; Carafe inference; the wizard's radios). Four
  outcomes:
  - **value** — `search_engine` only (`NULL_VALUED_PARAM_PATHS`): null is
    no-search mode, loaded and emitted as such.
  - **unset** — nothing is loaded: no value, no `touched`, no issue, not
    counted in `loadedCount`, so not written back. For a non-boolean whose
    schema default is null and whose `ParamMeta` has no `defaultOverride`
    (the line overrides nothing), and for a boolean the form shows as off.
  - **false** — a boolean the form shows as on (`getEffectiveDefault` is
    `true`: `msconvert.do_demultiplex`, `batch_report.skip`,
    `skyline.group_proteins`, …). Null is falsy in the workflow, so `false`
    is loaded and touched, with a `null-read-as-false` note.
  - **reject** — any other field, where the form would write its own default
    in place of the null (`skyline.document_name`, `diann.search_params`,
    `qc_report.report_format`, whose override is `['html']`). The line is
    dropped with a `type-mismatch` issue, shown as discarded.
  Hidden-preserved params are not affected by any of this: they load and
  re-emit verbatim, null included. The same policy cleans a saved draft
  (§3, v11).
- Range bounds are non-fatal: keep the value, record `range-violation`.
- `string-or-list` coerces based on the matching widget kind. List-storing
  widgets (`string-list` AND `multi-enum`, e.g. `qc_report.report_format`)
  want an array; everything else wants a scalar:
  - list-storing widget + scalar string in file → wrap in 1-element
    array (`string-coerced-to-list`).
  - list-storing widget + array → kept as-is.
  - scalar widget + array in file → keep the first element
    (`list-truncated-to-string` if length > 1).
- `quant_spectra_dir` is special — the inverse of the emitter's
  `normalizeQuantSpectraDir`. String → `{kind:'single'}`, array →
  `{kind:'list'}`, object → `{kind:'batch-map'}`. A batch-map value may be
  a string or a list of strings; both load as `paths[]`.

**Mode inference**: `pdc.study_id` present → `'pdc'`, else `'general'`.
If both PDC and general inputs are present, PDC wins and a
`mode-ambiguity` issue is reported. Other `pdc.*` keys without
`pdc.study_id` do NOT flip the mode (they could be inert leftovers).

**`use_carafe` inference**:
- Explicit `use_carafe = true|false` in the file is authoritative.
- Otherwise: any `carafe.*` path present → `true`. The three Carafe
  modification parameters the workflow removed do not count: they are taken
  aside before this (below).

**Configurations from before the modification parameters** (§13): the three
removed Carafe parameters are taken out of the entry stream before
classification (they are in no schema and would be `unknown-param`), and
after the Carafe inference `migrateLegacyModifications` rewrites the loaded
state. Each change is a `legacy-modifications` issue with its sentence.

**`carafe.source` inference**: if not explicit in the file, inferred
from which carafe input field is set (`carafe.spectra_file` →
`'file'`, `carafe.spectra_dir` → `'dir'`,  `carafe.pdc_files` →
`'pdc-files'`, `carafe.pdc_n_files` → `'pdc-sample'`). A mismatch
between explicit `carafe.source` and the inferred value is reported as
`carafe-source-mismatch`; the explicit value still wins in state.

**Touched semantics**: every successfully loaded path becomes
`touched: true`. The user committed to the value by writing it in the
file. This includes `alwaysEmit`-eligible paths if they appear. A `null`
that is unset or rejected (see Value coercion) is not loaded, so not touched.

**`UploadReport` issue kinds**:
- *Discarded* (red in the dialog): `unknown-param`, `ignored-param`,
  `type-mismatch`, `enum-mismatch`, `unsupported-value` (a value in
  `HIDDEN_ENUM_VALUES`; none at present).
- *Preserved* (sky-blue info): `hidden-param-preserved` — loaded into
  state and re-emitted into the params { } "preserved" sub-block.
- *Loaded with notes* (amber): `range-violation`,
  `string-coerced-to-list`, `list-truncated-to-string`,
  `mode-ambiguity`, `carafe-source-mismatch`, `null-read-as-false`,
  `empty-option-string` (`carafe.cli_options` or `osprey.training_params` set to
  `''`, which the form will not write, §14),
  `carafe-multiple-inputs` (the file sets more than one of the four Carafe
  inputs; the form selects one source and the emitter writes only that
  input, §4, so the note names the ones that will not be written),
  `legacy-modifications` (something an older configuration had was taken out
  or rewritten, §13), `osprey-carafe-unused` (an Osprey configuration with
  training files sets a parameter of the Carafe step, which the form will
  not write, §14).
- Plus parse-time `duplicates` (amber), `preservedOuterBlocks` (info /
  sky-blue — covers both braced blocks AND directives like
  `includeConfig`), and `ignoredTopLevelAssignments` (amber) rendered
  separately.

**Outer-scope preservation** — both named braced blocks alongside
`params { }` (`process { }`, `profiles { }`, `docker { }`, etc.) AND
whitelisted method-call directives like `includeConfig 'path'` survive
a round-trip verbatim:
1. `parseConfig` slices their source text via the start/end offsets the
   parser captures on `AstBlock` / `AstDirective` and exposes them as
   `preservedOuterBlocks` on `ParseResult` (one bucket — directives are
   stored alongside blocks since they ride the same pipeline).
2. `mapToState(entries, preservedOuterBlocks)` concatenates the slices
   with one blank line between them and writes them to
   `state.preservedOuterText` (optional field on `FormState`,
   undefined when there's nothing to preserve). Report carries
   `preservedOuterBlockNames` for the dialog summary.
3. `emitConfig` appends them after the closing `}` of `params { }`
   under a `// === Preserved from uploaded config ===` banner. Verbatim
   — the captured text is not re-formatted or re-validated.
4. The form pane shows `PreservedBlocksNotice` (sky-blue, with a
   collapsible "Show content" pre) above the section list while
   `preservedOuterText` is non-empty. The same component also lists any
   hidden-preserved param paths in state — see "Hidden-param
   preservation" below.
5. `reset` clears the field; `loadFromConfig` replaces it; the wrapping
   `profiles { }` around a chosen nested `params { }` is *not*
   preserved (re-emitting it would duplicate everything in `params`).

**Hidden-param preservation** — schema-`hidden` params (e.g. `images.*`
container pinnings, `output_directories`) are loaded verbatim instead
of discarded so power-user customizations round-trip:
1. `classify` returns `hidden-preserved` (see classification list above).
2. Value goes into `state.values` and `state.touched` like any other
   path. The form doesn't render them — there's no `ParamMeta`.
3. `emit` routes them to a synthetic "Preserved from uploaded config"
   sub-block at the end of `params { }` (since they have no section
   assignment), with namespace collapse (`images.diann` +
   `images.proteowizard` → one `images { ... }` block).
4. `PreservedBlocksNotice` enumerates them as code-styled chips.
5. `reset` clears them along with all other state.values.

**Store integration**: a `loadFromConfig(loaded)` action atomically
replaces `mode`, `values`, `touched`, `preservedOuterText`. Loaded
values are layered ON TOP of `createDefaultState()` seeds so paths the
file doesn't mention (e.g. `qc_report.skip` if absent) still read
sensible defaults. Bypasses `setMode`'s clearing logic — the loaded
state is already mode-coherent for the target mode. Resets
`activeSection`; preserves `showAdvanced` (UI density preference).
`reset` must explicitly set `preservedOuterText: undefined` because
Zustand's `set` merges with current state and `createDefaultState`
doesn't carry the field.

**UI** (`src/components/upload/`):
- `UploadControl.tsx` — header button next to Reset, hidden file
  input, lifecycle state. Uses `FileReader` rather than
  `File.text()` for jsdom compat. Runs `checkWellFormedness` first
  and short-circuits to `UploadErrorDialog` (syntax-errors variant)
  on failure. Otherwise calls `parseConfig`, then passes
  `parsed.preservedOuterBlocks` into `mapToState` as the second arg.
- `UploadDialog.tsx` — preview modal: summary, replace warning when
  current touched, collapsible discarded (red) + advisory (amber) +
  preserved (sky-blue, info tone) issue groups, Cancel / Load.
  Escape cancels.
- `UploadErrorDialog.tsx` — two variants discriminated by
  `variant.kind`. `'syntax-errors'` renders the per-issue list with
  source snippets (4-char gutter + caret indicator) for files that
  failed the well-formedness gate. `'no-params-block'` is the
  pre-existing variant for files that parsed cleanly but had no
  `params { }` content. Same chrome (title, Close, Escape) either way.
  The syntax-errors variant ALSO renders an "Import" secondary button
  (with warning copy explaining the risk) when `onProceedAnyway` is
  provided — letting the user override a false-positive in our checker. The
  bypass is intentionally NOT offered on the no-params-block variant
  (there's nothing to import). UploadControl stashes the file text on
  the error state so the bypass can resume the post-gate pipeline
  (`parseConfig` → `mapToState` → preview dialog) without re-reading
  the file.
- `src/components/form/PreservedBlocksNotice.tsx` — informational
  banner shown in the form pane (between `ValidationSummary` and the
  section list). Renders when `state.preservedOuterText` is non-empty
  OR when any touched path in state is schema-hidden. Shows a
  collapsible "Show outer-scope content" pre for the verbatim text and
  enumerates hidden-preserved param paths as code chips.

**Round-trip stability** — two properties verified by
`src/parse/__tests__/roundtrip.test.ts`:
1. **Idempotency** for every emit golden: parse → emit → parse → emit
   produces the same bytes as the first emit. This is the user-facing
   property — a load + re-download converges after one cycle.
2. **Byte-stable** parse → emit reproduces the original golden — now only
   for `preserved-outer-blocks.config`. The always-emitted `standard`
   profile (§4) breaks byte-stability for ordinary goldens: it is generated
   under an "Execution profile" banner, but on re-upload the parser captures
   it into `preservedOuterText`, so the second emit re-renders it under the
   generic "Preserved from uploaded config" banner. Identical content, only
   the banner relabels — so those goldens are idempotency-only (they still
   converge after one cycle, verified by property 1).
   `preserved-outer-blocks.config` already carries its own `profiles { }`
   block, which suppresses the generated profile, so there's no banner to
   relabel and it stays byte-stable. (Two other reasons a golden could be
   idempotency-only: stripped emit-test states and the engine-predicate
   `alwaysEmit` asymmetry — see the "Hard rules" gotcha below.)

### 10. Wizard (guided form entry)

An opt-in step-by-step alternative to the form. Triggered by the "Start
wizard…" header button (next to "Load config…"). Replaces the
form/preview layout while active; finishing drops the user back into the
form view with state intact. Reads and writes the same Zustand store as
the form — there is no parallel "wizard state" to keep in sync.

**File layout** (all under `src/components/wizard/`):

- `Wizard.tsx` — container. Owns the local `currentScreenId` and snaps
  to a still-applicable screen if the active subset shrinks.
- `WizardChrome.tsx` — left progress strip with clickable completed
  steps, current title, Back / Next / Finish / Exit buttons.
- `WizardRadioCards.tsx` — generic radio-card group for the top-level
  branching questions (mode, engine, library strategy, etc.).
- `WizardAdvancedSection.tsx` — per-screen "Advanced options" expander
  with local open state (does NOT flip `store.showAdvanced`).
- `flow.ts` — screen catalog. Each screen exports `id`, `title`,
  `shortLabel`, `shouldShow(state)`, optional `canAdvance(state)`, and
  `Component`. The wizard renders only screens whose `shouldShow`
  returns true; skipped screens drop out of the progress strip too.
- `screens/*.tsx` — one file per screen (Mode, InputData,
  ConversionOnly, InputFormat, VendorRaw, SearchEngine, Fasta,
  LibraryStrategy, CarafeInput, EmpiricalLibrary, Digestion, Modifications, Skyline,
  ReplicateMetadata, Reports, Panorama, Execution, Review).

**Branching examples** (see `flow.ts` for the full set):

- The Input format screen asks `Thermo .raw` / `Bruker .d.zip` / `mzML`
  and stores the choice in `state.values['quant_input_format']` (a
  wizard-only key, touched like anything `setValue` stores; the emitter
  leaves it out because it has no `ParamMeta` and the schema has no such
  parameter, §4). The Vendor RAW screen is
  shown only when format=raw — `.d.zip` and `mzML` skip it entirely.
- On General-mode entry, the Input format screen runs a one-shot
  detection from file extensions via `dominantFormat(facts)` (from
  `src/lib/spectraFormat.ts`) and pre-seeds the radio when
  unambiguous. PDC mode has no paths to inspect so the user must pick.
- PDC mode hides Replicate-metadata and Empirical-library.
  Vendor RAW now appears in PDC too when the user declares format=raw
  (`use_vendor_raw`'s `visibleWhen: inGeneral` was dropped from
  paramMetadata so the toggle is mode-agnostic).
- Cascadia hides FASTA, Library strategy, Carafe input, and Empirical
  library entirely. The Search engine screen turns the Carafe switch off for it
  (since 2026-12-31: left on, Review asked for a Carafe input that no screen had),
  and on again when another engine is picked and no library was chosen.
- **Osprey** (§14) hides Empirical library. On the Search engine screen an
  engine is disabled by what was answered before (`enginesAllowed`): Bruker
  `.d.zip` and PDC mode leave DIA-NN alone, vendor RAW read directly and named
  batches leave DIA-NN and Osprey; an engine that is ruled out is moved to
  DIA-NN. The Library strategy screen has three cards for Osprey: "Predict,
  tuned on your files" (the Carafe switch, recommended), "Predict without
  tuning", "Upload my own library", with `carafe.use_gpu` and
  `osprey.library_params` under "Advanced prediction options". The Carafe
  input screen is titled "Training files" (`textWhen` of a `WizardScreen`,
  applied by `visibleWizardScreens`) and shows the file fields and
  `osprey.training_params`, none of the Carafe step's options. The Empirical
  library screen stays for Osprey while a value is set there (chosen for
  another engine earlier in the walk): the form refuses it, and that screen
  is the wizard's only place to take it back.
- msconvert-only hides everything between Conversion-scope and
  Panorama.
- The Peptides and charges screen (the six fields of §15) comes after the
  library screens and before Modifications, for every engine.
- The Modifications screen (the four fields of the form's section) comes
  after the library screens, because what makes the library decides which
  modifications can be chosen. It is shown for every engine, Cascadia
  included.

**Demultiplex routing.** `msconvert.do_demultiplex` is a single global
setting that applies to every stream the workflow msconverts, and it
is **mutually exclusive with `use_vendor_raw`** — demultiplexing
overlapping (staggered) DIA windows is done by msconvert's
`demultiplex` filter, and vendor RAW skips msconvert entirely, so
DIA-NN and Skyline would read overlapped spectra undeconvolved. The
workflow rejects the combination at startup; here it is the
`vendor-raw-demultiplex` error rule (§5).

Because of that, the Vendor RAW screen surfaces demultiplex in **both**
branches:

- "Convert RAW to mzML first" — the ordinary question, in a neutral box.
- "Feed RAW directly to the search engine" (DIA-NN or Osprey) — same field, in a box that turns red
  when the value is `true`, explaining the conflict. It has to be
  answerable here: an error does not block wizard Next (it surfaces on
  Review), and `setValue` marks a path touched permanently, so a user
  who enabled demultiplex under "convert" and then switched to "direct"
  still emits `msconvert.do_demultiplex = true`. Hiding the field would
  leave them with an unresolvable error.

The Carafe Input screen no longer surfaces demultiplex at all. It used
to, via `showDemultiplexHere()`, for format=raw + vendor RAW — exactly
the combination that is now rejected.

`msconvert.do_simasspectra` and `msconvert.mz_shift_ppm` always live
inside an Advanced expander adjacent to demultiplex, on the convert
branch only.

**Field reuse**: each screen renders existing widgets via `<Field
path="...">` so the dropdowns, glob/regex pair, batch map, etc. behave
identically to the form. Advanced-tier fields rendered inside
`<WizardAdvancedSection>` pass `bypassTier` to `Field` so they appear
without flipping the global `showAdvanced` toggle. For the same reason the
Review screen renders `<ValidationSummary />` without `revealAdvanced` (§5).

**Selection state for derived choices** (library strategy, optional
empirical library, optional replicate metadata): the wizard reads
`state.touched[path]` rather than `isNonEmptyString(value)` to decide
which radio is selected. This is so a user who picks "Upload my own
library" — which seeds `spectral_library: ''` and marks it touched —
keeps the Upload radio selected while they're mid-edit of an empty
path. Switching radios always uses `clearValue` first, which removes
both the value and the touched flag, so the discriminator resets
cleanly.

**`canAdvance` gating**: the Next button is disabled when the current
screen's `canAdvance(state)` returns false. Used to enforce required
inputs for the screen the user is on (e.g. FASTA path, PDC study ID,
Carafe input matching the selected source). It does NOT block on
errors elsewhere in the state — those are surfaced on the Review
screen via the existing `ValidationSummary`.

**Default state interaction**: `createDefaultState()` seeds
`use_carafe: true`, so the Library-strategy screen lands with Carafe
preselected on a fresh wizard. The radio shows "Predict from FASTA"
with the "Recommended" badge so the user understands the cheaper
option. For DIA-NN, `readStrategy` falls back to `'predict'` when
neither Carafe nor an uploaded library is active — without this,
clicking "Predict" would clear `use_carafe` and leave no radio
selected (because predict is the absence of the other two flags).

### 11. Editable preview (in-place text editing)

The Config-preview pane doubles as a lightweight text editor. The
**Edit** button (in `PreviewActions`) snapshots the current
`emitConfig(state)` into a transient `draft` buffer and switches the
pane from the read-only `GroovyHighlighter` to the **`CodeEditor`**
overlay (a syntax-highlighted editable view). This is **Option A**:
edits round-trip *through state* — the text is never the source of
truth.

- **Suspended projection**: while editing, the live `emitConfig` is not
  rendered (only the `draft` is), so a form change can't clobber the
  buffer. The buffer seeds once on entering edit mode and only changes
  on keystrokes.
- **Apply** runs the shared `runLoadPipeline(draft)` (`src/parse/loadPipeline.ts`
  — the same gate→parse→map used by upload):
    * `syntax-errors` / `no-params` → reuse `UploadErrorDialog`; stay in
      edit mode so the user can fix it (no "Import anyway" bypass here —
      the gate must hold for hand edits).
    * `ok` with notices (issues / duplicates / preserved outer blocks /
      ignored top-level assignments) → reuse `UploadDialog` with
      `source="edit"` (relabels title→"Apply edited configuration?",
      button→"Apply", and the caller passes `confirmReplace={false}`).
      Confirm → `loadFromConfig`; Cancel → stay editing.
    * `ok` with zero notices → commit silently via `loadFromConfig`.
- **Cancel** discards the buffer and resumes the live view.
- **Contract / canonicalization**: Apply re-parses, so it is **lossy**
  exactly like upload — unknown (non-schema) params and any comments
  *inside* `params { }` are dropped; ordering/comments/banners
  regenerate. Outer blocks + hidden params still round-trip (§9).
- **Known interaction (decision (a), accepted + surfaced)**: for a fresh
  config the emitted text contains the generated `standard` profile
  (§4). On Apply the parser captures it into `preservedOuterText`, which
  flips `hasPreservedProfilesBlock` true — so on re-emit the profile is
  re-rendered under the "Preserved from uploaded config" banner and the
  five execution form fields hide (`visibleWhen: noPreservedProfiles`).
  So **Edit→Apply with no changes is not a perfect no-op** for a fresh
  config (config-equivalent, idempotent thereafter). The notices dialog
  surfaces this as "1 item preserved verbatim" rather than hiding it.
- **Shell guarding** (`AppShell`): editing state is mirrored up via
  `PreviewPane`'s `onEditingChange` callback. While editing, AppShell
  disables the Workflow-graph tab (so `PreviewPane` can't unmount and
  lose the buffer), Reset, Start-wizard, and Load-config (`UploadControl`
  gained a `disabled` prop), and dims the `FormPane` with a
  pointer-events overlay. Download/Copy are hidden in the edit toolbar —
  you Apply first, then download from the read-only view (so downloads
  always reflect validated, state-derived output).
- **`CodeEditor` overlay** (`src/components/preview/CodeEditor.tsx`):
  syntax highlighting in an editable area is impossible with a bare
  `<textarea>` (single text color), and editor libraries (CodeMirror /
  Monaco) are barred by hard rules #4/#8. So it's the hand-rolled
  overlay: a **transparent-text `<textarea>` sits exactly on top of a
  highlighted `<pre>`** (rendered via `highlightTokens` — the shared
  helper extracted from `GroovyHighlighter`). The user edits the
  textarea (`text-transparent` + `caret-slate-100`) and sees the colored
  `<pre>` through it. Both layers are full-content-size inside ONE
  scrolling parent, so they scroll together with **no JS scroll-sync**.
  Alignment invariants (verified by `scripts/edit-diag.mjs`):
    * Both layers MUST share `HIGHLIGHT_FONT_CLASSES` (exported from
      `GroovyHighlighter`) + identical `px-3 py-3` padding, or the caret
      drifts off the glyphs.
    * The `<pre>` is in-flow (drives the box height/width, so the pane
      doesn't collapse — the same mechanism the read-only `<pre>` uses);
      the `<textarea>` is `absolute inset-0` over it.
    * The outer `overflow-auto` div is the **sole scroller**; the
      textarea is `overflow-hidden` so it never adds a second scrollbar.
    * A trailing `\n` in a `white-space: pre` block has no height, so a
      zero-width space is appended to the highlight source when the value
      ends in a newline (or is empty) — otherwise the highlight layer is
      one line shorter than the textarea and the bottom drifts.
- **Sticky-stacking-context gotcha (don't regress —
  `scripts/edit-diag.mjs` guards it)**:
    * The preview column is `position: sticky` → a stacking context. A
      dialog rendered inside the aside is trapped at `z:auto` there, so
      the form-dim overlay (`z-10`, which lands in the *root* stacking
      context) paints over it and washes it out. Fix: both dialogs are
      `createPortal`'d to `document.body`.

### 12. Sample-metadata upload (CSV/TSV)

An optional, **GUI-only** feature: users upload a sample-metadata table
(one column per metadata field, one row per sample) via "Load metadata…"
in the header. It is **never emitted into the config** — it drives
metadata-aware form pickers + cross-field validation and can be
re-downloaded after cleaning. Independent of (and coexists with) the
config-upload feature (§9); loading a config preserves loaded metadata and
vice versa.

**Not the workflow's own check.** Since 2026-12-04 the workflow validates and repairs
`replicate_metadata` itself at the start of every run, with `metadata-validate`
(repository `mriffle/nf-skyline-dia-ms-metadata-validate`, the third project in the
umbrella directory; its README lists the rules). The cleaner here is independent of it and
older, and the two do not agree everywhere: this one rejects an empty column name where the
workflow drops an empty unnamed column, trims every cell where the workflow leaves values
alone, and moves or re-cases a `Replicate` column where the workflow stops the run. Neither
is wrong for its job, but a file this GUI rejects may be one the workflow accepts.
Aligning them is an open decision; do not change either to match without asking.

**Core modules** (`src/metadata/`, app-agnostic except `options.ts`):
- `parseDelimited.ts` — hand-rolled RFC-4180-ish parser → grid of fields
  (handles quoting, embedded delimiters/newlines, CRLF, BOM). Only lexical
  error it raises is an unterminated quoted field; structural checks live
  in the validator. Quotes are special only at field start (lenient).
- `validateMetadata.ts` — `detectFormat` (extension, else sniff tabs vs
  commas in the header) → parse → structural checks → clean table +
  warnings. **Rejects** (errors, no table loads): empty file, header-only
  (no data rows), ragged rows, empty/duplicate column names, no/ambiguous
  `Replicate` column. **Cleans + warns** (table still loads): trims every
  header/cell (warn with sample list), moves a non-first `Replicate` column
  to the front, normalizes `Replicate` casing (case-insensitive match), and
  flags duplicate replicate names. Errors carry a source-line snippet where
  applicable.
- `serializeMetadata.ts` — inverse of the parser; renders the **cleaned**
  table back to CSV/TSV in its original `format` with RFC-4180 quoting.
  `parse(serialize(table))` round-trips. Used by the Download button.
- `options.ts` — `variableColumns` (all columns except `Replicate`),
  `replicateNames`, `columnValues`, and `optionsForSource(table, source,
  controlKey?)`. **Single source of truth** shared by the picker widgets
  and the validation rules.

**Data model**: `MetadataTable = { fileName, format: 'csv'|'tsv',
columns: string[] (Replicate first, unique), rows: Record<col,string>[] }`.
Stored as the optional `metadata` field on `FormState` (so cross-field
rules read `s.metadata`), persisted (store v8), wiped on Reset (explicit
`metadata: undefined` — same Zustand-merge gotcha as `preservedOuterText`).
Actions: `loadMetadata` / `clearMetadata`. Emit + parse ignore it entirely.

**UI**:
- `UploadMetadataControl` (header button, mirrors `UploadControl`:
  FileReader, dialog lifecycle) → `MetadataUploadDialog` (confirm + warning
  summary) or `MetadataErrorDialog` (snippet errors, **no** import-anyway
  bypass). On confirm → `loadMetadata` + auto-switch to the Metadata tab.
- `MetadataPane` (third right-pane tab) — sticky-header / sticky-first-col
  spreadsheet, Download + Clear actions, empty-state prompt.

**Metadata-driven fields**: seven `qc_report.*` / `batch_report.*` fields
use the `metadata-single` / `metadata-multi` widgets with a `metadataSource`
(see §8). They drive: PCA color vars + covariate vars + batch1/batch2 +
control key (`columns`), exclude replicates (`replicates`), control values
(`control-values` — the distinct values of whatever column `control_key`
names). With no table loaded they're free text (unchanged). The
`metadata-*-valid` cross-field rules (§5, rules 20-26) enforce membership
**only when a table is loaded** (error severity, gated on the relevant
`*.skip`), so a stale value from an uploaded config blocks download. The
wizard's QC/batch screens render these via `<Field>`, so the pickers light
up there automatically — no wizard changes.

### 13. Modifications (the workflow's PTM parameters, 2026-12)

The workflow states modifications once, for every program: `modifications.fixed`,
`modifications.variable`, `modifications.max_variable`, and `diann.site_scoring`.
It writes the options of DIA-NN, Carafe and Skyline from them and stops at
startup on anything it cannot honour. Its side is `modules/modifications.nf`,
`docs/source/modifications.rst` and `PTM-PLAN.md` (section 4 is this work).

**The form.** A "Modifications" section after "Spectral library", four
common-tier fields, and a wizard screen with the same four (§10).
`diann.site_scoring` is shown wherever the workflow's DIA-NN steps run
(`workflowRunsDiann`: a DIA-NN search, or Carafe without a peptide-results
file, whose training search is given the modifications by this setting
whatever the engine). It is in this section, not with the other `diann.*` fields:
the one namespace that lives in two sections (§6), by decision. It is written
dotted, on its own line.

**The table is a hand copy** (`params/modifications.ts`, `MODIFICATION_TABLE`)
of `modification_table()` in the workflow (whether each program has a row, not its number in that program's table). With it:
the parser (`parseModificationEntries`: `Phospho@STY` is three rows, `GlyGly`
is `GG`), the canonical way to write a list, and the facts the checks go by,
each read **as the generated file will state it**: `searchEngineOf` (unset is
the `diann` the file names), `librarySourceOf`
(`modification_library_source()`), `modificationSupported`, `diannIsVersion2`
(a tag without a version counts as DIA-NN 2).

Carafe is the one place with two readings. `carafeOn` is the switch;
`carafeInputWritten` is the emitter's Carafe gate (§4), what the file will
hold. The rules and the picker go by the switch: with Carafe on and its input
not yet filled in, they already read the run as Carafe's, so that no message
or note names DIA-NN's predictor meanwhile. That is safe because such a form
cannot be downloaded (`carafe-source-required`,
`carafe-input-matches-source`): wherever a file can leave, the two agree, and
a test holds that. `carafeInputWritten` is for reading a configuration that
was loaded (did its old Carafe settings have an effect?). Nothing checks the copy against the workflow. To compare them, dump
both tables and diff; that was done on 2026-12-24 (18 rows, identical).

**The picker** (`ModificationPicker`, widget `modification-list`) is needed
because the schema's pattern accepts entries the workflow refuses
(`Acetyl@N-term`, an unknown name), so free text is not enough. One checkbox
per row, grouped by modification. The fixed list offers `Carbamidomethyl@C`
only (plus whatever else a loaded file had, so that it can be unticked). An
entry the table lacks is shown as a red chip with a remove button and blocks
the download. An entry is boxes or a chip, never both: one that is wrong in
part (`Oxidation@MW`) is a chip as a whole and ticks nothing, or its box
could not be unticked (the entry would be written back). Rows the library source of the current state cannot do are
greyed out but stay tickable: the user may be about to change the library.
So are the two that a `.blib` library cannot be searched with
(`refusedWithBlib`), and the note under the picker then says so. The reason
is the label's `title` and the checkbox's `aria-description`; the grey is
`text-slate-500`, dark enough to read.
An unset fixed list shows the default ticked without a value in the store.
Each row is a name column and a column of boxes that wraps on its own, so a
narrow window does not push a box under the name.

**`modifications.fixed` is always written** (`alwaysEmit: true`), `[]`
included (`emptyListIsValue`). Two reasons: `[]` left out would silently
become carbamidomethyl C, and a file that always states it is what lets an
old file be told from a new one (below). Never `null`: the workflow refuses
it. An upload drops `= null` (§9, `reject`) and the emitter leaves out
anything that is no list.

**Rules** (`validation/modificationRules.ts`), each a startup check of
`check_modifications()` or `check_shared_options_in_strings()`, all
silent under `msconvert_only` like the workflow:

| Rule | Refuses |
| --- | --- |
| `modifications-entries-known` | an entry that is not `<name>@<sites>` or not in the table |
| `modifications-fixed-supported` | a fixed modification other than `Carbamidomethyl@C` |
| `modifications-fixed-and-variable` | one entry in both lists (also against the default fixed list) |
| `modifications-same-mass` | two modifications of one whole-number mass on one residue; the protein N-terminus shares every residue |
| `modifications-blib-conversion` | `Trimethyl` or `Glu->pyro-Glu@N-term:E` with a `.blib` of the user's and a DIA-NN or EncyclopeDIA search |
| `modifications-cascadia-fixed` | Cascadia without the default fixed modification |
| `modifications-library-source` | a modification the program that makes the library cannot do (`Acetyl@Protein_N-term` with Carafe and EncyclopeDIA included) |
| `modifications-diann-five` | more than five `--var-mod` options for a DIA-NN 1.x library prediction |
| `diann-fasta-digest-modification-options` | a modification option in `diann.fasta_digest_params` (DIA-NN search, or the Carafe step runs) |
| `diann-search-params-modification-options` | the same in `diann.search_params` (DIA-NN search), except `--mod`, which is allowed there |
| `carafe-cli-modification-options` | `-fixMod`, `-varMod`, `-maxVar`, `-mode`, `-user_var_mods`, `-mod2mass` in `carafe.cli_options`, in the three spellings Carafe's parser takes (when the Carafe step runs) |
| `osprey-library-params-modification-options` | `--fix-mod`, `--var-mod`, `--max-var` in `osprey.library_params`, in every Osprey search, read as Osprey reads them (`--name=value`, an underscore for a hyphen) |
| `modifications-fixed-confirm` | downloading before an old configuration's question is answered (below) |

One more rule is a **warning** and refuses nothing:
`diann-site-scoring-needs-diann-2`. Site scoring is on by default and the
default DIA-NN image is 1.8.1, with which the workflow cannot use it, so
whoever ticks a variable modification and changes nothing else gets it: the
switch shown and on, a variable modification, and a 1.x image (a tag without
a version counts as DIA-NN 2). It says that the modified peptides are
searched all the same and that positions are not scored. The workflow prints
the same in a line at startup, for a DIA-NN search; the form says it wherever
the switch is shown, so also for Carafe's training search with another
engine. The two modification browser scripts count the banner's errors
(`issues`) apart from its warnings (`warnings`) for this reason.

Keep the messages short: the validation banner is sticky, and four long
messages covered most of a window. Its list also scrolls inside 30% of the
window's height, so that it cannot cover the field a click goes to (the form
column is only 240 px wide at a 1024 px window). A message says what is refused and what
to do; the workflow's longer explanation is in its docs. The banner and the
question render their text through `OptionText`, which keeps an option name
(`--unimod4`) from being broken at a hyphen; so do the help popovers.
Monospace text has ligatures off (`index.css`): JetBrains Mono would draw the
`->` of `Gln->pyro-Glu` as an arrow.

`modifications.max_variable` outside 1 to 5 is the field's own check (the
schema's bounds). Not mirrored, because they cannot be: the checks of a
Skyline template of the user's, which the workflow makes in `SKYLINE_ADD_LIB`
from the template's contents, after the search. The option lists and the
table are copied from the workflow; keep them in sync.

**Old configurations** (`params/legacyModifications.ts`). Every file of the
builder up to v0.1.11 is stopped by the new workflow (since 2026-12-31 also for the digestion options in the same two
strings, which are not converted: §15): it has `--unimod4` in
`diann.fasta_digest_params` (DIA-NN searches) and `-fixMod 1` in
`carafe.cli_options` (Carafe), both always written, and may set the three
Carafe modification parameters the workflow removed. One function,
`migrateLegacyModifications`, serves the upload (§9) and the draft migration
(§3, v12):

- The three Carafe parameters are removed. `include_phosphorylation = true`
  becomes `Phospho@STY` and `include_oxidized_methionine = true` becomes
  `Oxidation@M` in `modifications.variable`, and `-maxVar N` of
  `max_mod_option` becomes `modifications.max_variable` (when it is not 1 and
  a modification was asked for). Not carried over when the configuration set
  no Carafe input (Carafe did not run, so they asked for nothing), or when it
  has a `modifications.variable` of its own.
- `--unimod4` and `-fixMod <value>` are removed from their strings. Other
  refused options stay, for the rules to report.
- **The one question.** A digest string that was set and has no `--unimod4`,
  in a configuration that used it and does not state `modifications.fixed`,
  probably meant samples that are not alkylated (so did `-fixMod` with
  another value than 1). The function then sets `FIXED_QUESTION_KEY`
  (`modifications.fixed_question`) in `values` to the reason. That key is not
  a parameter: it is never touched, so never written. While it is set and
  `modifications.fixed` is not touched (`fixedQuestionOpen`), the picker shows
  the two answers as buttons in place of its checkbox,
  `modifications-fixed-confirm` blocks the download, and the emitter leaves
  the line out (§4). Edit then Apply in the preview keeps an open question
  (`carryOpenFixedQuestion` in `PreviewPane`), because the text need not hold
  what it was asked for; a `modifications.fixed` line typed there answers it.
- The digest string alone does not ask when the configuration has one of the six
  settings of §15: it is then one for the new workflow, whose digest string is
  empty by default (maintainer's decision, 2026-12-31). `-fixMod` with another value than 1 still asks.
- The question is asked whatever the mode, `msconvert_only` included (the
  other rules are silent there): while it is open the line is not written,
  and the form says it always is.
- Text applied from the preview's editor opens no question of its own
  (`askAboutFixedModification: false` through `runLoadPipeline`): it began as
  this version's text, so a `modifications.fixed` line that is gone was
  deleted there and means the default.
- Each change is one sentence: a `legacy-modifications` upload issue, or a
  line of `migrationNotes` for a draft.

**Osprey** has its column in the table since 2026-12-27 (it was left out
while the form hid Osprey): `librarySourceOf` is `'osprey'` for an Osprey
search without a library, whatever the Carafe switch says, and
`osprey-library-params-modification-options` refuses `--fix-mod`, `--var-mod`
and `--max-var` in `osprey.library_params` in every Osprey search. See §14.

**The workflow graph does not change**: no step was added for modifications.

**How it was checked against the workflow** (2026-12-24, workflow branch
`ptm-params`, `9c83e7c`). Nothing does this automatically, so repeat it after
a change to the rules or to the workflow's checks: write files with
`emitConfig` for a set of states (a `tsx` script outside the repository is
enough), record `runValidation` for each, and give each file to a stub run in
a copy of the workflow (`git archive` into a scratch folder; `nextflow run
<copy> -stub-run -c <file> -c <copy>/test-resources/ci.config`, with absolute
paths to its `test-resources` inputs). A file the form calls valid must
complete; a setting the form refuses must be stopped, for the same reason.
That day: 22 valid files completed, 26 refused ones were stopped with the
matching message, and four files written by v0.1.11 were stopped as they
were and completed after a load and a write by this version. The generator
for those 56 files, the script that runs one and the results are kept in
`../nf-skyline-dia-ms-test/gui-proof/` of the umbrella directory. Two more were
built and downloaded in a real browser (`scripts/modifications-check.mjs
--proof`) and completed.

### 14. Osprey (the workflow's fourth search engine, 2026-12)

Osprey is the DIA search engine of ProteoWizard; the workflow runs it with
`search_engine = 'osprey'`. Its side is `subworkflows/osprey/`,
`modules/osprey.nf`, the startup checks `check_osprey_params()`,
`check_osprey_training_params()` and `check_osprey_option_syntax()` in
`main.nf`, `docs/source/osprey.rst`, and "Osprey branch" in
`SPECIFICATION.md`. The form hid Osprey until 2026-12-27 (one release was
planned for the modification parameters alone); it is offered since.

**What Osprey is to the form.** A search with a FASTA (always, also with a
library). Without `spectral_library` Osprey predicts its library; with one
(`.blib`, DIA-NN `.tsv`, DIA-NN 2 `.parquet`) it searches that. Thermo `.raw`
and mzML only: no Bruker input, no empirical-library search, no PDC study.
Named batches and `use_vendor_raw` work, as with DIA-NN.

**The Carafe switch names training files.** With Osprey the workflow reads
`carafe.spectra_file` / `carafe.spectra_dir` (with its glob or regex) as the
files Osprey tunes its own prediction models on, and the Carafe step does not
run. The form keeps one control for one config key (maintainer's decision,
2026-12-27): `use_carafe`, `carafe.source` and the file fields are the same
store keys, shown under Osprey's names through `textWhen` (§1): "Tune
Osprey's prediction on your files", "Training file", heading "Osprey
training files". What was typed stays when the engine is changed. From that
follows, everywhere:

- **`carafeStepRuns`** (`paramMetadata.ts`: the switch on and the engine not
  Osprey) is "Carafe runs"; `carafeEnabled` / `carafeOn` is the switch alone.
  `workflowRunsDiann` uses the first, so an Osprey run with training files
  shows no DIA-NN image, tolerance, digest string or site scoring field.
- The four parameters of the Carafe step (`carafe.peptide_results_file`,
  `carafe.carafe_fasta`, `carafe.diann_fasta`, `carafe.cli_options`) are shown
  only when `carafeStepRuns`. The workflow stops an Osprey run with training
  files that sets one (a `cli_options` that is not the default), and the
  form needs no rule for that: the emitter does not write a Carafe value
  whose field is not shown (§4), so no file of the form holds one. An upload
  that has them says so (`osprey-carafe-unused`, an advisory issue).
- `carafe.use_gpu` applies to every Osprey step that predicts or tunes, with
  or without training files: it is shown when the switch is on or Osprey
  predicts, under "Osprey: use GPU for prediction".
- A rule on a Carafe string (`carafe-cli-modification-options`, the digest
  string's rule, `modifications-diann-five`) goes by `carafeStepRuns`.
  `librarySourceOf` returns `'osprey'` or `'user'` for an Osprey search,
  never `'carafe'`.

**The eleven `osprey.*` fields** are all in the "Search engine" section,
group "Osprey", so that the file has one `osprey { }` block (§6). Common:
`osprey.resolution`, `osprey.fragment_tolerance`, `osprey.fragment_unit`.
Advanced: the three FDR thresholds, `osprey.fdr_level`,
`osprey.shared_peptides`, and the three option strings.

**The option strings are written only when edited** (`osprey.search_params`,
`osprey.library_params`, `osprey.training_params`; maintainer's decision,
2026-12-27), unlike DIA-NN's and Carafe's, which are `alwaysEmit`. A default
that is written into every file cannot be changed in the workflow without
stopping those files: that is how `--unimod4` came to be in every file of
v0.1.11 (§13). `osprey.library_params` and `osprey.training_params` are shown
in every Osprey search, also where the run does not use them (beside a
library; without training files): the workflow checks all three strings in
every Osprey search, and a field that hid itself would leave an error with
nowhere to go.

One consequence: **"no options" cannot be asked for** where the workflow has a
default. An emptied field is "not set", as everywhere in the form, and the
workflow's default applies. In the workflow `osprey.training_params = ''` is
something else: Osprey's own defaults in place of the workflow's. A file that says so, for
`osprey.training_params` or `carafe.cli_options`, gets a note at the load
(`empty-option-string`) that the line will not be written.
`osprey.library_params` and `diann.fasta_digest_params` are empty by default
since 2026-12-31 (§15), so for them it says nothing new. `diann.search_params`
keeps an empty value, being `alwaysEmit`.

**Rules** (`validation/ospreyRules.ts`), each a startup check of the
workflow, all silent unless the engine is Osprey and under `msconvert_only`:

| Rule | Refuses |
| --- | --- |
| `osprey-search-params-options` | in `osprey.search_params`: an option with a field of its own (the issue names the field), an input, output or step option, a prediction, tuning or modification option, an option for the peptides to look for |
| `osprey-library-params-options` | in `osprey.library_params`: a search, input/output or tuning option, `--decoys-in-library` |
| `osprey-training-params-options` | in `osprey.training_params`: anything but a tuning option (the options for the peptides to look for included) |
| `osprey-option-syntax` | in any of the three: an option Osprey does not have there, a word that belongs to no option, an option without its value |
| `osprey-no-empirical-library` | `chromatogram_library_spectra_dir` set (the field stays on the page, as for Cascadia, so that it can be cleared) |
| `osprey-library-format` | a `spectral_library` that is not `.blib`, `.tsv` or `.parquet` |
| `osprey-fasta-name` | a `fasta` not named `.fasta` / `.fa` when Osprey predicts |
| `osprey-fragment-tolerance-unit` | the tolerance without its unit, or the unit without the tolerance |
| `osprey-training-and-library` | training files beside a `spectral_library` |
| `osprey-training-file-type` | a `carafe.spectra_file` that is not `.raw` or `.mzML` |

`osprey-option-syntax` checks a string only when the string holds no
misplaced option (the three rules above it, and for the library string the
modification rule of §13): the workflow reaches its syntax check of a string
only then, and one option gets one message.

Four **warnings** are the lines the workflow prints at startup and does not
stop on (all four by the maintainer's decision, 2026-12-27):
`osprey-instrument-assumed` (no library, no training files, and
`osprey.library_params` without `--ms-instrument` or `--nce`: Osprey predicts
for an Eclipse at NCE 27), `osprey-library-without-decoys` (a library and no
`--decoys-in-library` in `osprey.search_params`), `osprey-memory-cap` (the
cap of the generated profile under 16 GB, which the form's default of 12 GB
is; silent when an uploaded config owns the profiles block),
`osprey-instrument-with-training` (`--nce` or `--ms-instrument` beside
training files). A form with Osprey, the switch off and nothing else set
therefore shows two warnings (the instrument and the memory cap); a fresh
form, where the switch is on, shows the memory cap and the error that asks
for the training files. Not
shown: the workflow's note that `--model-diagnostics` and `--fdrbench` write
reports it does not publish.

**The option lists are a hand copy** (`params/ospreyOptions.ts`) of the eight
lists in `check_osprey_params()` and `check_osprey_option_syntax()`, for
Osprey 26.1.2.361, with a port of the two functions that read an option
string (`tokenizeOptions` splits as Groovy's `tokenize()` does: a no-break
space is no separator). A new Osprey image means new options on both sides.

The workflow moved from Osprey 26.1.1.348 to 26.1.2.361 on 2026-12-28, and
the copy with it. That version has four more options. `--check-for-updates`,
`--update` and `--update-notice` make Osprey look for a newer version of
itself and exit: they are in `OSPREY_IO_AND_STEPS`, refused in all three
strings. `--decoy-method` (how Osprey makes a decoy) is in no list on
either side, so `osprey-option-syntax` calls it an option that cannot be
set there, as the workflow does; where it may go is an open design
question, in the planned enhancements at the end of the workflow's audit
file. The vendored schema has the new image tags. Checked the same day
against the workflow's tree as committed in `808dd20` (branch `osprey`): the eight lists identical and 900
option strings read the same (`compare-osprey-options.sh`), the stub runs
of `gui-proof/` with three cases added for the new options
(`no-osprey-search-update-notice`, `no-osprey-library-check-for-updates`,
`no-osprey-search-decoy-method`), and the two Osprey browser scripts; the
records are in `gui-proof/records/`, with `osprey-361` in their names.

**Not mirrored**: Bruker files found when the workflow lists a directory (the
wizard disables Osprey for `.d.zip`; the form has no rule, as for EncyclopeDIA
and Cascadia), and the file types in `carafe.spectra_dir`.

**Upload.** An Osprey configuration loads like any other, with one
difference in the Carafe inference (§9): with Osprey only a file parameter
(`carafe.spectra_file`, `carafe.spectra_dir`) turns the switch on, not any
`carafe.*` line. `carafe.use_gpu` is a setting of its own there, and the
form writes files that set it alone; read the old way, such a file loaded
with the switch on and no training file. The dialog's summary calls the
switch "Osprey training files" (`UploadReport.ospreyEngine`).

**Small things that came with it.** The schema's `exclusiveMinimum` (the
three FDR thresholds and the fragment tolerance may not be 0) is carried by
the codegen into `schemaDerived` and checked by the number field; before,
only `minimum` and `maximum` were. `ParamMeta.clearable` gives a select a
"(not set)" option once a value was picked (`osprey.fragment_unit` only: the
tolerance and its unit are set together or not at all, so "neither" must be
reachable again). `EnumSelect` shows a stored value in the schema's other
spelling (`'Osprey'`, `'EncyclopeDIA'`) as its option; the store keeps the
spelling of the file. `textWhen` can also replace the placeholder.

**How it was checked against the workflow** (2026-12-27, workflow branch
`osprey`, `be30054`). Nothing does this automatically; repeat it after a
change to the rules or to the workflow's checks. The scripts are in
`../nf-skyline-dia-ms-test/gui-proof/` of the umbrella directory (its
`README.md`):

- `compare-osprey-options.sh`: the eight lists, taken from `main.nf`, against
  the copy (identical), and the workflow's own `check_osprey_option_syntax()`
  (its text, in one Nextflow run) against the port on 900 generated option
  strings, problem for problem (737 refused, 163 accepted, none read
  differently). `compare-table.sh` compares the table of modifications,
  Osprey's column included.
- Stub runs of files written with `emitConfig` (`gen.mts`, `run-one.sh`,
  `check-runs.py`; `run-one.sh` replaces the caps and cache directories of
  the profile the form writes, so a case about that profile is run with
  `run-own-profile.sh`): 52 Osprey settings beside the 56 of §13.
  The 25 the form calls valid completed; the 27 it refuses were stopped, each
  with the workflow's message for the rule that refused it; the 56 older ones
  as before.
- `scripts/osprey-differential.mjs`: 140 configurations built in a browser
  (`--seed 20261227 --count 80`, and `--seed 31 --count 60 --clean 0.8`): 69
  completed, 68 were stopped for the reason the form gave, 3 were not counted
  (the training switch on and no file chosen); no disagreement in either
  direction.
- `scripts/osprey-check.mjs` in a browser, written and first run by an
  independent subagent: 167 checks (154 since 2026-12-29, when the workflow
  merged some of the test configs it loads). Every Osprey rule fires, leads to its
  field and clears; the 20 configs of the workflow's negative matrix that
  have a rule are refused for the matching reason; nine configurations built
  in the browser complete and five refused ones are stopped with the matching
  message. Its first run found five defects of this work, fixed since (an FDR
  of 0 let out; `carafe.use_gpu` alone turning the switch on at a load; the
  capital spelling shown as `diann`; a `.dlib` placeholder; two wizard
  texts). It also found three defects older than this work, on paths an
  Osprey user takes, which were fixed on this branch on 2026-12-28 at the
  maintainer's word (below). Three checks still fail, on things that were
  left as they are (audit items R104, R103 and R102): the wizard's "Upload my own library" goes on with the
  path left empty (as it does for DIA-NN), the label of a glob/regex pair
  names no control, and a `carafe.spectra_dir` given as a list of
  directories is cut to its first at a load, with a note (the field takes one
  path; `test-osprey-training-files.config` has two). The log is in
  `gui-proof/records/`.

**The issues found are in the workflow's audit file**
(`AUDIT-2026-04-14.md` in `nf-skyline-dia-ms`, branch `osprey`), which is the
backlog of both repositories: R94 to R96 are the three fixed here, R97 to
R106 the open ones named in this section, and R54 has an addition. Look
there before taking one up.

**Three older defects fixed with it** (2026-12-28, audit items R94 to R96; none is Osprey's, all were
found by the browser check of this work):

- **A regex is written with `<glob> = null` beside it.** "Use regex" on a
  file-matching field wrote the regex alone. The workflow's globs have a
  default (`'*.raw'`) and `get_file_regex()` stops on a glob and a regex
  together, so every such file was stopped: the regex option had never
  worked. `collectEntries` (step 3) now adds `<glob> = null` for each regex
  it writes (`GLOB_REGEX_PAIRS` in `paramMetadata.ts`, from the
  `glob-regex-pair` entries), with a comment that says why, and `mapToState`
  reads `<glob> = null` beside a regex without a note (alone it is still
  refused: the workflow then has neither). The store never holds the null.
- **An emptied profile field is the default again.** A field of the generated
  profile that was typed into and cleared keeps its key in `values`
  (`undefined` for a number, `''` for text). `profileLiteral` took that for
  the value: `memory: ''`, which Nextflow refuses, and for the CPUs an
  exception in the emitter that blanked the page. `profileValue` (exported
  from `emitConfig.ts`) reads unset, null and empty as "not set", and the
  `osprey-memory-cap` rule reads the cap the same way.
- **A batch is `{ name, paths }`.** Three places still read the `{ name, path }`
  of before a batch could span directories: `inputDataCanAdvance` (the
  wizard's Next stayed disabled for every batch map), `summarizeQuantSpectra`
  in the graph (the spectra node showed "?"), and `factsForQuantSpectra` in
  `lib/spectraFormat.ts` (the file types of the batches were not seen, so the
  wizard's format guess and the graph's msconvert and unzip nodes ignored
  them).

**The second, independent review** (2026-12-28, a subagent in a browser and
reading the change against the workflow; 42 stub runs of its own): no major
issue in ordinary use, the rules and help texts agree with the workflow. What
it found and what became of it: an empty Osprey option string dropped at a
load without a note (the note above); the wizard's dead end with
empirical-library spectra and Osprey (the screen stays, §10); the glob/regex
radios not following a load (`GlobRegexPair` now takes its mode from the
store while a value is there, and from the last click while both boxes are
empty); a profile field of spaces only (read as empty); two labels that said
Carafe for training files. **Left, and reported to the maintainer** (audit items R54, R99 and R100)**:** a value
that fails the schema in a field of an engine that is not chosen is still
written and stops the run (`osprey.run_fdr = 0` typed under Osprey, then the
engine changed; `cascadia.score_threshold = 7` under DIA-NN does the same: the
workflow's audit item R54, open by decision); `max_cpus` of 0 or a memory cap
without a unit are let out; under `msconvert_only` the form still asks for
the training files, which the workflow does not need there (it asked for a
FASTA and a spectral library too, until 2026-12-29).

**The third review** (2026-12-28, of the fixes that followed the second): no
major issue. Minor findings, reported to the maintainer and not fixed (a fix
would need a review of its own; audit items R97, R98, R99, R101 and R103):

- In the wizard with Osprey, taking the empirical-library value back on the
  Empirical library screen removes that screen from the flow while it is
  shown, and `Wizard.tsx` then falls back to the first screen. The value is
  cleared correctly. (`Wizard.tsx` says that a `shouldShow` never depends on a
  value edited on its own screen; this one now does.)
- An Osprey file without a training file that sets parameters of the Carafe
  step loads them without the `osprey-carafe-unused` note, which is gated on
  the training switch. They are not written, and the workflow ignores them
  there.
- A memory cap or walltime with a space around it (` 12.GB `) is written as
  typed and stops the run at its first task.
- A file the form wrote, loaded again, has its profile as a preserved block:
  the five profile fields are off the page and `osprey-memory-cap` is silent
  (older design, §9).
- With a glob and a regex both set (by a load only), the regex cannot be kept
  through the radios; the preview's editor can.

### 15. Peptides and charges (`digestion.*`, `precursors.*`, 2026-12-31)

The workflow states once which peptides to look for: `digestion.enzyme`,
`.missed_cleavages`, `.min_length`, `.max_length`, `precursors.min_charge`,
`.max_charge`. It writes the options of DIA-NN, Carafe, Osprey, EncyclopeDIA and
Skyline from them, and stops at startup on what it cannot honour. Its side is
`modules/digestion.nf`, `docs/source/digestion.rst` and `DIGESTION-PLAN.md`
(section 7 is this work).

**The form.** A "Peptides and charges" section between "Spectral library" and
"Modifications", six common-tier fields shown for every engine, and a wizard screen
with the same six (§10). The enzyme select shows what each enzyme cuts
(`ENZYME_OPTIONS` in `params/digestion.ts`).

**All six are always written** (`alwaysEmit`, seeded; maintainer's decision,
as in the workflow's example configuration): a file says what was searched, and a later
change of a default does not reach it.

**`diann.fasta_digest_params` and `carafe.cli_options` are written only when
edited** since the same day, like Osprey's option strings (§14). They hold only
extras now, and a default that is written into every file is what made every
file of v0.1.11 unusable.

**Nothing old is converted** (maintainer's decision). Every file of v0.1.11 with
DIA-NN or Carafe has digestion options in one or both strings. After a load, or
in a kept draft, the string is in its field as it was, and a rule refuses it
and says that the configuration should be made again. Emptying the two fields
makes a valid file with the new settings' defaults. (The conversion of
the modification options, §13, stays as it was.)

**Rules** (`validation/digestionRules.ts`), all silent under `msconvert_only`:

| Rule | Refuses |
| --- | --- |
| `digestion-length-range`, `precursors-charge-range` | a lowest value above its highest |
| `diann-fasta-digest-digestion-options` | `--cut` and the other five in `diann.fasta_digest_params` (a DIA-NN search, or the Carafe step runs; the field is shown wherever this is checked) |
| `diann-search-params-digestion-options` | the same in `diann.search_params` (a DIA-NN search) |
| `carafe-cli-digestion-options` | `-enzyme` and the other five in `carafe.cli_options`, in Carafe's three spellings (the Carafe step runs) |
| `osprey-library-params-digestion-options` | `--enzyme` and the other five in `osprey.library_params`, in Osprey's spellings (every Osprey search) |
| `encyclopedia-quant-digestion-options`, `encyclopedia-chromatogram-digestion-options` | `-enzyme` in the two EncyclopeDIA strings |
| `library-option-not-in-skyline` | `--semi` (DIA-NN), `-I2L` (Carafe) or `--i2l` (Osprey) in the string of the program that predicts the library, unless the Skyline document is skipped |

Two **warnings** are lines the workflow prints: `first-methionine-not-in-skyline`
(`--met-excision`, `-clip_n_m`, `--clip-n-m`) and `digestion-lengths-no-effect` (lengths
that are not the default with a library of the user's or with Cascadia; silent
with a Skyline template of the user's, whose contents decide it). In
`osprey.search_params` and `osprey.training_params` the six options are refused
by the Osprey rules of §14. The names of the enzymes and the limits are the fields'
own checks, from the schema.

**Not mirrored**, because it cannot be: the comparison with a Skyline template of
the user's. The template field's help says what must agree.

**The workflow graph does not change.**

**How it is checked against the workflow.** In `../nf-skyline-dia-ms-test/gui-proof/`:
`compare-digestion.py` (the options of the four programs, the enzymes with the rule in
each label, and the vendored schema), the `digestion` cases of `gen.mts` with
`run-all.sh`, and `scripts/digestion-differential.mjs`.

## Hard rules / invariants

1. **Emit only touched paths.** Never auto-write defaults into state.
2. **The schema is the type authority; `paramMetadata.ts` is the UX
   authority.** Type/default/enum facts always come from
   `schemaDerived.generated.ts`.
3. **Hidden schema params must not appear in the UI** — except when a
   `ParamMeta` opts in via `surfaceHidden: true` (see §1; currently
   `images.diann`). The codegen sets `hidden: true` from the schema; the
   coverage test enforces this with the surfaceHidden caveat.
   `IGNORED_PARAM_PATHS` is the explicit allow-list for params that exist
   in the schema but are intentionally not surfaced (e.g. `aws.batch.*`).
4. **No external component libraries.** Tailwind primitives only — no
   shadcn, Radix, MUI, Headless UI, Mantine, Framer Motion, etc.
5. **No state libraries other than Zustand.**
6. **Strict TypeScript** — no `any`. Use `unknown` + narrowing. `tsconfig`
   has `noUncheckedIndexedAccess`, `noImplicitOverride`, etc.
7. **All emit output is byte-stable** given fixed `version` + `timestamp`
   options. Don't introduce nondeterminism (Sets, Map iteration, etc.) in
   the emit pipeline.
8. **Be efficient with the bundle.** No fixed size ceiling, but don't add
   bloat: prefer hand-rolled SVG / small utilities over heavy npm
   dependencies, especially UI/chart libraries. Run `npm run build` after
   adding a dependency and check the gzipped JS line — a sudden jump of
   tens of KB warrants justification.
9. **Schema lives at the repo root** (`./nextflow_schema.json`), not at
   `../nextflow_schema.json` — this repo is standalone, not a subfolder.
10. **Upload runs the well-formedness gate first.** `UploadControl` must
    call `checkWellFormedness` BEFORE `parseConfig`/`mapToState` and
    short-circuit on any issue. Don't be tempted to "just use the parser's
    errors" — the lexer and parser both intentionally recover from typos
    so they can still report multiple problems in one pass; that recovery
    drops content silently and is unacceptable as a load gate. The gate
    is overridable by the user via the "Import" button on the
    syntax-errors dialog (in case the checker has a false positive on
    valid syntax), but the default path always rejects. The
    well-formedness module is also app-agnostic (zero project-specific
    imports) so it can be lifted into other config GUIs as-is — keep it
    that way.

## Schema sync workflow

When the upstream workflow's schema changes:

```bash
npm run update-schema     # fetches from upstream + runs regen
npm test                  # coverage test will fail if new params unaccounted for
```

`update-schema` reads the workflow's `main`. When the workflow work is on a
branch that is not merged, copy its `nextflow_schema.json` to the repo root by
hand and run `npm run regen-schema` (done so for the modification parameters,
from branch `ptm-params`).

When the coverage test fails: add the new param to `paramMetadata.ts`
(with section, tier, help, widget, visibility predicates as needed) or
add it to `IGNORED_PARAM_PATHS`. Then re-run tests.

## Conventions for adding things

### New cross-field rule
1. Append to `crossFieldRules.ts` with a new stable `id`.
2. Add a test pair in `crossFieldRules.test.ts`: one firing case, one silent case.
3. If the rule says "X is required when Y", also add a `requiredWhen`
   predicate to the matching `ParamMeta` entry so the asterisk appears in
   the UI.

### New emit golden scenario
1. Create `src/emit/__tests__/golden/<name>.config` with the exact expected
   output (including the fixed-version/timestamp header).
2. Add a test in `emitConfig.test.ts` that constructs the state and
   asserts equality.

### New parameter (after a schema change)
1. `npm run update-schema` (or `regen-schema` if you've edited the vendored
   schema manually).
2. Coverage test fails listing missing paths.
3. Add a `ParamMeta` entry in the appropriate section of `paramMetadata.ts`
   with `section`, `tier`, `label`, `help`, `widget`, plus `visibleWhen` /
   `requiredWhen` if conditional. Conditional visibility is the only
   "disabled" mechanism — there is no `enabledWhen`; if a field shouldn't
   be edited given other state, hide it via `visibleWhen`.
4. If the new param shouldn't be surfaced: add it to `IGNORED_PARAM_PATHS`
   with a comment explaining why.

### New widget kind
1. Add to the `Widget` union in `paramMetadata.ts`.
2. Implement in `src/components/widgets/`.
3. Add a dispatch case in `Field.tsx`.
4. Add to the `Widget` table in this CLAUDE.md.

### New `UploadIssue` kind
1. Add the variant to the `UploadIssue` union in `src/parse/mapToState.ts`.
2. Decide whether it's a discard or advisory issue and update
   `isDiscardIssue` in `src/components/upload/UploadDialog.tsx`.
3. Add a `formatIssue` case there too — what the user sees in the dialog.
4. Add a firing test in `src/parse/__tests__/mapToState.test.ts`.

### Schema default disagrees with workflow's runtime default
If `npm run update-schema` pulls in a default that doesn't match the value
the workflow actually uses (check the workflow's `nextflow.config`), don't
patch the vendored schema — set `defaultOverride: <real default>` on the
matching `ParamMeta` entry. Leave a short comment explaining why. The
emitter and validator still see the schema default; only the displayed
`Default: X` hint and the input placeholder pick up the override.

### Changing the seeded default state
If you change `createDefaultState()` in `src/state/formState.ts` (e.g.
pre-seeding a new virtual value, changing initial mode), bump
`CURRENT_STORE_VERSION` so `persist.migrate` resets existing browser
drafts to the new defaults. Update the corresponding store test that
asserts `values: { ... }` and the `parsed.version` check in the
persistence test.

### Making a parameter always appear in the generated config
Set `alwaysEmit` on its `ParamMeta` entry — either `true` for unconditional
always-emit, or a `(state) => boolean` predicate when it should only emit
under certain form state (e.g. engine- or feature-gated params). The
emitter includes the param whenever `isAlwaysEmit(meta, state)` is true,
regardless of `touched`. Combine with `defaultOverride` if the UI default
differs from the schema default, and pre-seed the value in
`createDefaultState` so cross-field validators that read it work from
first render.

When you add an `alwaysEmit` field:
- Re-evaluate every golden file in `src/emit/__tests__/golden/` — for
  unconditional `alwaysEmit: true` the field appears in every emit, and
  even a predicate-gated entry will affect many scenarios. Either way,
  most goldens will change.
- The `Default: X` hint is auto-suppressed by `Field.tsx` for
  `alwaysEmit` fields.

### New wizard screen
1. Add a file under `src/components/wizard/screens/` exporting the
   screen component (and a `<name>CanAdvance(state)` function if Next
   should be gated by per-screen validation).
2. Add the screen to the `WizardScreenId` union and the `wizardScreens`
   array in `src/components/wizard/flow.ts`, in the desired flow order.
   Provide `shouldShow(state)` if the screen is conditional (skipped
   for some modes/engines/feature flags) and the optional
   `canAdvance(state)`.
3. Reuse existing widgets via `<Field path="…">`. Render advanced-tier
   fields inside `<WizardAdvancedSection>` and pass `bypassTier` to
   each so they appear without flipping `store.showAdvanced`.
4. For top-level branching questions, use `<WizardRadioCards>` and
   derive the selected option from `state.values` / `state.touched`
   (don't track a separate "user clicked" state — the wizard reads
   from the store on every render).
5. If your screen toggles a virtual flag like `use_carafe` that has an
   `affects` list, remember the radio's selected state must remain
   readable from `state` alone after a click — see the
   "Selection state for derived choices" note in Architecture §10.
6. Run `node scripts/wizard-smoke.mjs --port 5173` and
   `node scripts/wizard-smoke-branches.mjs --port 5173` to verify the
   end-to-end walk and the branch-skipping logic.

## Gotchas

- **`__APP_VERSION__`** is a Vite `define` injected at build time. Tests run
  outside Vite, so `vitest.config.ts` also defines it. If you add code that
  references `__APP_VERSION__` and tests start failing with "is not defined",
  ensure both configs have it.
- **`localStorage` in tests** requires `// @vitest-environment jsdom` at the
  top of the test file.
- **`act()` warnings** are silenced via
  `globalThis.IS_REACT_ACT_ENVIRONMENT = true` in `src/test/setup.ts`.
- **Mode toggle in tests**: prefer `useStore.getState().setMode('pdc')`
  directly. The UI toggle path goes through `window.confirm`, which jsdom
  defaults to returning false on.
- **`metadata` leaks across tests via `setState`.** Zustand's
  `useStore.setState(createDefaultState())` *merges*, and
  `createDefaultState()` has no `metadata` key — so a table loaded by one
  test survives into the next. Reset it explicitly in `beforeEach`:
  `useStore.setState({ ...createDefaultState(), metadata: undefined })`
  (same gotcha the real `reset` action handles).
- **The `quant_spectra_dir` value is a tagged union**, not a plain string.
  Always one of `{kind: 'single', path}`, `{kind: 'list', paths}`, or
  `{kind: 'batch-map', entries}`. The emitter normalizes this to the
  correct Groovy shape. A batch-map entry is `{name, paths: string[]}` — a
  batch may draw from several directories. The emitter writes a bare string
  for a one-path batch and a Groovy list for a multi-path one, so
  single-path batch maps render exactly as they did before multi-path
  support existed (which is what keeps the older goldens byte-identical).
- **Don't commit `tsconfig.tsbuildinfo`** (it's in `.gitignore` but rsync
  can drag it in if you ever copy from elsewhere).
- **Empty `params { }` block** is intentional when nothing is touched
  (and no `alwaysEmit` paths produce a value). The emitter produces
  `params { }` on one line in that case.
- **Section blurbs and per-param `label`/`help` text are emitted into
  the generated config as comments** by the emitter. Edits to
  `sections.ts` blurbs or to `paramMetadata.ts` label/help strings will
  invalidate every emit golden — regenerate them after any such change.
- **The hint under `carafe.cli_options` is the schema's default** since 2026-12
  (the workflow put the real default there and tests that it matches its
  config). The `defaultOverride` copy that stood in for it is gone; do not
  bring one back, a copy here drifts.
- **A modification rule must read the state as the file will state it**, not
  as the form shows it: use the helpers of `params/modifications.ts`
  (`searchEngineOf`, `carafeInputWritten`, `librarySourceOf`,
  `variableModificationsOf`, ...). The workflow checks an option string only
  when the run has its program, so a leftover in a hidden field must not
  fire a rule (§13).
- **The emitted comments name the refused options** (`--unimod4`, `-fixMod`
  are in the help text of the option strings). A test that asserts a written
  file is free of them must look at the settings, not at the whole text.
- **Engine-predicate `alwaysEmit` asymmetry**: `diann.search_params`,
  `encyclopedia.{quant,chromatogram}.params`,
  `cascadia.use_gpu`, `cascadia.score_threshold` use a
  `searchEngineIs(...)` predicate for `alwaysEmit`. The predicate
  inspects `state.values['search_engine']` — if `search_engine` is NOT
  in `state.values` (only present via the unconditional `alwaysEmit:
  true + defaultOverride` path), the predicate returns false and those
  engine-specific defaults are NOT emitted. After upload, the loader
  always puts `search_engine` in `state.values`, so re-emit produces a
  more verbose config than some emit-test fixtures predicted. This is
  why `roundtrip.test.ts` uses idempotency for the goldens whose source
  state was stripped, and byte-equality only for the realistic ones.
- **A changed schema default does not reach configs already made** for an
  always-emit field. The form writes the field's value into every config it
  produces, so an existing config holds the old default as an explicit
  setting; uploading it restores that value and the next download writes it
  again. This happened on 2026-12-01 with `diann.fasta_digest_params` (always written until 2026-12-31): the
  workflow's default gained `--max-pr-charge 3` (charge-4 precursors were
  searched and then dropped by the default Skyline template), and every
  DIA-NN config made before that keeps the old string until the user edits
  the field or deletes the line. Say so in the release notes when such a
  default changes. The exception is 2026-12, when both always-written
  strings lost an option the workflow now stops on: there the upload and the
  draft migration take the option out (§13). Regenerate the goldens that contain the default
  (`REGEN_GOLDENS=1 npx vitest run src/emit/__tests__/emitConfig.test.ts`)
  and check the diff is that string only.
- **Upload uses `FileReader`, not `File.text()`** in
  `UploadControl.tsx`. The `.text()` method isn't reliably available
  in jsdom across vitest versions; `FileReader` is universally
  supported.
- **Carafe enabled-by-default** means the form is invalid on first load
  until the user picks a Carafe input source (or turns Carafe off). This
  is intentional — Carafe is the recommended library path. Existing tests
  that exercise the user-supplied-library scenarios must explicitly set
  `use_carafe: false`.
- **`search_engine` is `alwaysEmit`-marked and pre-seeded to 'diann'.**
  Tests that construct a `FormState` directly (e.g. via `makeState({...})`
  in `emitConfig.test.ts`) get the alwaysEmit behavior automatically and
  will see `search_engine = 'diann'` in their golden files even if the
  test doesn't set it. If a test scenario means a different engine (e.g.
  Cascadia), the test should set `search_engine` explicitly to match.
- **No-search mode is no longer reachable via the UI.** The "(no search)"
  option was removed from `EnumSelect` because the user wants a search
  engine always selected. The underlying validation rule
  `no-search-requires-library` and the emitter's null handling still
  exist (for testing and for users who hand-edit the generated config),
  but the form cannot produce `search_engine: null` through any control.
- **DIA-NN tolerance fields** (`diann.mass_acc`, `diann.mass_acc_ms1`,
  `diann.scan_window`, the three `diann.chrom_lib_*`, and
  `diann.calibration_n_files`) are plain optional numbers in the `search`
  section's `DIA-NN` group. Nothing is pre-seeded and none is `alwaysEmit`:
  unset means "the workflow calibrates", so an untouched field must emit
  nothing. Visibility differs on purpose. The three wide-window fields use
  `workflowRunsDiann`: DIA-NN is the engine, **or** Carafe is on without a
  peptide-results file, because Carafe's own DIA-NN search runs whatever the
  engine is and takes these values when all three are set. `images.diann` and
  `diann.fasta_digest_params` use the same predicate: Carafe's library
  prediction and search run in that image and with those digest flags
  (`workflows/carafe.nf`). `diann.fasta_digest_params` is written
  only when edited (§15). The `chrom_lib_*`
  fields use `diannNarrowSearch` (DIA-NN and empirical-library spectra set).
  The wizard shows the wide ones on the Search engine screen and the
  `chrom_lib_*` ones on the Empirical library screen as well, since the
  spectra are chosen there, after the Search engine screen. The help text of
  `diann.search_params` tells users not to put the three flags there; it is
  emitted as a comment, so it is in four goldens.
- **`carafe.use_gpu`** (workflow, 2026-12-04) is the Carafe counterpart of
  `cascadia.use_gpu`: advanced tier, `Carafe options` group, `alwaysEmit` on
  `carafeEnabled`, and in the `use_carafe` toggle's `affects` list, so the
  Carafe emit gate (§4) covers it. It adds no workflow process: the same
  `CARAFE` step runs in another image (`images.carafe_gpu`, hidden like the
  other images), so the workflow graph is unchanged. Its help text is in the
  `pdc-carafe-sample` golden.
- **Notification params live in the `panorama` section** under the
  `Notifications` group (`email`, `slack.enabled`), both advanced-tier and
  form-only. Groups form from *adjacent* `ParamMeta` entries, so a new
  notification param must sit next to them. Neither adds a workflow process,
  so neither appears in the workflow graph.
- **`Field` accepts a `bypassTier` prop.** The form pane gates advanced
  fields on `store.showAdvanced`; the wizard renders advanced fields
  inside its per-screen `<WizardAdvancedSection>` with `bypassTier`
  so the global toggle stays unaffected. Visibility predicates
  (`visibleWhen`) are still honored.

## Testing strategy — what's worth testing and what isn't

| Surface                              | Tested? | Why                                  |
| ------------------------------------ | ------- | ------------------------------------ |
| `emitConfig` golden files            | YES     | Output correctness IS the product    |
| `groovyLiteral` escape edge cases    | YES     | Quote/backslash edge cases           |
| Every cross-field validation rule    | YES     | One firing + one silent test each    |
| Per-widget Zod schemas               | LIGHT   | Zod is itself tested                 |
| `requiredWhen` predicates            | YES     | They drive visible required markers  |
| Metadata coverage gate               | YES     | Highest-leverage drift detector      |
| Trickiest widgets (BatchMap, ModeToggle, GlobRegexPair, SpectraSourceRadio) | YES | Hand-tested interactions |
| A regex with `<glob> = null`, emptied profile fields, batches as `{ name, paths }` | YES | The three fixes of §14: each pair, the load back, each of the five profile fields, the wizard's Next, the graph |
| `computeWorkflowGraph` scenarios     | YES     | Each conditional gate has a test     |
| Full form snapshots                  | NO      | High churn, low signal               |
| Zustand store internals              | LIGHT   | Smoke + mode-switch + loadFromConfig |
| Groovy lexer / parser / parseConfig  | YES     | Every shape the emitter produces     |
| `mapToState` issue categorization    | YES     | One firing test per UploadIssue kind |
| `checkWellFormedness` (each malformed shape) | YES | Pre-flight gate must not let real syntax errors through |
| `checkWellFormedness` (emit goldens) | YES     | Regression guard: emitter output must always be well-formed |
| `checkWellFormedness` outer-block tolerance | YES | Nextflow process selectors, dotted refs, GString in outer blocks must NOT fail the gate |
| URL percent-encoding (`encodeUrl`)   | YES     | Spaces→%20, no double-encode, local paths untouched |
| Round-trip (parse → emit) idempotency| YES     | Per emit golden                      |
| Round-trip byte-stable               | PARTIAL | Only preserved-outer-blocks now — see §9 |
| Upload UI flow (UploadControl)       | YES     | Button → preview → load → store; both error variants |
| Editable preview (PreviewPane)       | YES     | Edit→Apply round-trip: clean / notices-confirm / syntax-reject / cancel |
| CodeEditor overlay                   | YES     | Textarea binding + highlight layer sync; alignment is visual (edit-diag) |
| Metadata parse/validate/serialize    | YES     | Delimiter sniff, quotes, trim/dedup/Replicate-first, round-trip — §12 |
| Metadata picker widgets + pane       | YES     | Free-text fallback vs constrained picker; spreadsheet + download/clear |
| Metadata membership rules            | YES     | One firing + one silent per `metadata-*-valid` rule |
| Upload of `= null` lines             | YES     | One policy swept over every form field (value / unset / false / reject); whatever loads passes its validator and is downloadable |
| Validation banner → field            | YES     | Click reveals advanced fields then scrolls to the first named field on the page; `visibleWhen` and the wizard Review screen left alone |
| Graph node → field                   | YES     | Same path as the banner; advanced targets are revealed |
| Carafe emit gate                     | YES     | Every path behind the toggle, each source, restore on re-enable; other hidden fields still written |
| Keys that are no parameters          | YES     | The wizard's `quant_input_format` (also through the store), a made-up key: not written; an uploaded hidden parameter still is |
| Store migration v10 → v11            | YES     | Draft kept, stale nulls removed; older versions reset |
| Fields under a preserved `profiles`  | YES     | Hidden and not validated (hooks pass `preservedOuterText`) |
| Modification table, parser, run facts | YES    | Rows per program, every refused way to write an entry, library source per engine |
| Modification rules                   | YES     | Firing + silent per rule, the gates (msconvert_only, unused strings), every refused option |
| `modifications.fixed = []`           | YES     | Reaches the file, round-trips, never `null`; golden `general-diann-no-fixed` |
| Old configs (upload) and drafts (v12) | YES    | Each conversion, the question, a v0.1.11 file loaded and written back |
| Modification picker, notice, wizard screen | YES | Ticking, entries outside the table, the two answers |
| Peptides and charges: settings, rules, drafts, wizard | YES | Always written, emptied numbers, every refused option per program and spelling, the gates, a v0.1.11 file refused and then emptied |
| Osprey option lists and syntax port  | YES     | The lists against each other and the schema; every kind of problem in a string |
| Osprey rules                         | YES     | Firing + silent per rule, the gate, the workflow's own stub configs as cases |
| Osprey in the form, upload, graph, wizard | YES | The relabelled Carafe fields, what is and is not written, load-check-write-load, each graph shape, the engine cards |
| Peptides and charges against the real workflow | MANUAL | `compare-digestion.py`, stub runs, the differential script — §15 |
| Osprey against the real workflow     | MANUAL  | Lists, the syntax function, stub runs, the differential and browser scripts — §14 |
| Form rules against the real workflow | MANUAL  | Stub runs of generated files in a copy of the workflow — §13 |
| Modifications in a real browser      | MANUAL  | `scripts/modifications-check.mjs` and `-2.mjs`, with assertions |
| Form against workflow, random cases  | MANUAL  | `scripts/modifications-differential.mjs`, seeded, stub runs |
| Visual regression (SVG)              | MANUAL  | `scripts/visual-check.mjs` on demand |

Current count: **1102 tests across 46 files**. Run `npm test` before pushing.

Every meaningful new feature should grow tests. Every golden-file scenario
change should regenerate the golden bytes (compare carefully — the diff
should match what you intended to change).

## Deployment

- GitHub Pages, served by `.github/workflows/deploy.yml`.
- **Trigger**: a published GitHub Release (or manual `workflow_dispatch`).
  Pushes to `main` do NOT deploy — version is meant to be bumped
  deliberately by cutting a release.
- **Version source**: the release tag name (e.g. `v1.2.3`) is passed to
  the build via the `APP_VERSION` env var. `vite.config.ts` strips the
  leading `v` and injects the result as `__APP_VERSION__`, which surfaces
  in the footer (`v1.2.3`) and the emit header comment. For local builds
  and `npm run dev` (no `APP_VERSION` set) the version falls back to the
  sentinel `0.0.1-dev` so a non-release bundle is visually obvious.
  `package.json`'s `version` field is no longer load-bearing — it can
  stay at any value without affecting deployment.
- Build runs `typecheck`, `test`, then `build`. All three must pass for
  the deploy step to run.
- **One-time manual setup**: in the repo's GitHub settings, set
  **Settings → Pages → Source: GitHub Actions**.
- Vite `base: '/nf-skyline-dia-ms-config-gui/'` matches the deployed URL
  slug. If the repo is renamed, update `vite.config.ts`.

## What NOT to do

- Don't fetch `nextflow_schema.json` at runtime. It's a build-time input,
  not an HTTP dependency.
- Don't auto-prefill input values with schema defaults. Use placeholders
  + the `Default: X` hint instead.
- Don't expose hidden / legacy params (e.g. `skyline_document_name` top-level
  alias) in the UI.
- Don't add form fields for credentials. The generated config is uploaded to
  Panorama as-is by the workflow, so secrets never belong in it. Credentials
  live in Nextflow secrets on the user's machine; the form surfaces only the
  switch that uses them and the help text gives the `nextflow secrets set`
  command with a placeholder. Example: `slack.enabled` is a field, the Slack
  webhook URL (`SLACK_WEBHOOK_URL` secret) is not.
- Don't add UI libraries. Tailwind primitives + small custom components only.
- Don't break the byte-stability of emit output. If you need new nondeterministic
  state, route it through emit options instead.
- Don't commit `dist/`, `node_modules/`, or `tsconfig.tsbuildinfo`.
- Don't add features when fixing bugs. Fix the bug, ship.
- Don't write multi-paragraph code comments. Most code shouldn't need
  comments at all.
