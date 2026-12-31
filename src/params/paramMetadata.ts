// UX overlay for nf-skyline-dia-ms parameters. Schema facts (types, defaults,
// enums, hidden, min/max) live in schemaDerived.generated.ts; everything in
// this file is hand-authored: section, tier, label, help, widget, and
// visibility / enablement predicates.

import { schemaDerived } from './schemaDerived.generated';
import type { SchemaDerivedEntry } from './schemaTypes';
import type { MetadataTable } from '../metadata/types';
import type { MetadataSource } from '../metadata/options';

export type Mode = 'general' | 'pdc';

export interface FormState {
  readonly mode: Mode;
  readonly values: Record<string, unknown>;
  readonly touched: Record<string, boolean>;
  // Verbatim text of outer blocks captured from an uploaded config
  // (process { }, profiles { }, etc.). Appended after the generated
  // params { } block on emit. Empty / absent when nothing was uploaded
  // or after a Reset.
  readonly preservedOuterText?: string;
  // Cleaned, validated sample-metadata table uploaded via "Load
  // metadata…". A pure GUI artifact: it drives metadata-aware form
  // pickers + cross-field validation and is NEVER emitted into the
  // generated config (emit reads only mode/values/touched/
  // preservedOuterText). Independent of any config upload — orthogonal
  // artifacts that coexist. Absent until the user uploads metadata; wiped
  // on Reset.
  readonly metadata?: MetadataTable;
}

export type Widget =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'enum'
  | 'multi-enum'
  | 'file-or-url'
  | 'string-list'
  | 'glob-regex-pair'
  | 'batch-map'
  | 'spectra-source'
  // Metadata-aware pickers. When a metadata table is loaded they offer a
  // constrained select (single) / checkbox group (multi) sourced from the
  // table; otherwise they fall back to a free-text input / chip list.
  | 'metadata-single'
  | 'metadata-multi'
  // Checkboxes over the workflow's table of modifications
  // (params/modifications.ts). Stores a list of `<name>@<sites>` entries.
  | 'modification-list';

export type SectionId =
  | 'essentials'
  | 'input-general'
  | 'input-pdc'
  | 'search'
  | 'library'
  | 'digestion'
  | 'modifications'
  | 'fasta-skyline'
  | 'metadata'
  | 'msconvert'
  | 'qc-reporting'
  | 'panorama'
  | 'execution';

// The texts of a field that textWhen may replace.
export interface ParamText {
  readonly label?: string;
  readonly help?: string;
  readonly group?: string;
  readonly placeholder?: string;
}

export interface ParamMeta {
  readonly path: string;
  readonly section: SectionId;
  readonly label: string;
  readonly help: string;
  readonly tier: 'common' | 'advanced';
  readonly widget: Widget;
  readonly visibleWhen?: (s: FormState) => boolean;
  // True when this field is conditionally required for the form to validate
  // in the given state. Used to render a required-marker on the field label
  // and set aria-required on the input. Returning false here does not weaken
  // any cross-field validation rule — it is presentation only.
  readonly requiredWhen?: (s: FormState) => boolean;
  readonly placeholder?: string;
  // For an enum that may be left unset: the select offers "(not set)" once
  // a value was picked, so that the choice can be taken back. Without it a
  // select cannot be emptied again. osprey.fragment_unit, which must be
  // set with the tolerance or not at all.
  readonly clearable?: boolean;
  readonly examples?: readonly string[];
  readonly group?: string;
  // Label, help and group that depend on the state, for a parameter that
  // means something else in another run: with Osprey the carafe.* file
  // parameters name the files its prediction models are tuned on. Returns
  // the texts to use in place of the ones above, or null. Read them with
  // resolveText(), never directly: the field, its group heading and the
  // comment above the line in the generated file all go through it.
  readonly textWhen?: (s: FormState) => ParamText | null;
  readonly virtual?: boolean;
  readonly affects?: readonly string[];
  // For metadata-single / metadata-multi widgets: which aspect of the
  // uploaded metadata table supplies this field's options (column names,
  // replicate names, or the values of the control-key column). Ignored
  // when no metadata is loaded (the widget falls back to free text).
  readonly metadataSource?: MetadataSource;
  // Override the schema's default value for UI display only (placeholder +
  // "Default: X" hint). Use sparingly — only when the upstream
  // nextflow_schema.json default disagrees with the workflow's actual
  // nextflow.config default. Has no effect on emit or validation.
  readonly defaultOverride?: unknown;
  // When true, this param is emitted in the output config regardless of
  // whether the user has touched it. Used for parameters important enough
  // that the generated config should always make them explicit (e.g.
  // search_engine). The emitted value is the user's value if present, else
  // the effective default. Field UI suppresses the "Default: X" hint for
  // alwaysEmit fields since the value is always present.
  //
  // May also be a predicate to gate the always-emit behavior on form state
  // (e.g. DIA-NN-specific params only emit when search_engine === 'diann').
  // When the predicate returns false, the param falls back to the normal
  // emit-only-touched rule.
  readonly alwaysEmit?: boolean | ((s: FormState) => boolean);
  // An empty list is a value of its own for this parameter and is written
  // (modifications.fixed = [] is "no fixed modification", not "use the
  // default"). Everywhere else a field emptied by the user is left out.
  readonly emptyListIsValue?: boolean;
  // Opt-in to bind a ParamMeta entry to a schema path marked hidden: true.
  // The hard rule is that hidden schema params don't appear in the UI; set
  // this when a specific hidden param is deliberately surfaced (e.g.
  // `images.diann` — users routinely override the DIA-NN container to a
  // newer self-built image because of DIA-NN's strict licensing on
  // distributed binaries). Loosens the coverage test and routes upload
  // through the regular ok-classify path so the value populates the form
  // instead of landing in the preserved sub-block.
  readonly surfaceHidden?: boolean;
}

// Infra knobs power users override in their own profile config, plus the
// deprecated top-level panorama_upload alias and the URL of the default
// Skyline template (overridden via skyline.template_file when needed).
export const IGNORED_PARAM_PATHS: ReadonlySet<string> = new Set([
  'aws.batch.cliPath',
  'aws.batch.logsGroup',
  'aws.batch.maxConnections',
  'aws.batch.connectionTimeout',
  'aws.batch.uploadStorageClass',
  'aws.batch.storageEncryption',
  'aws.batch.retryMode',
  'aws.region',
  'panorama.domain',
  'panorama.public.key',
  'default_skyline_template_file',
  // Legacy / deprecated aliases not surfaced in the UI. The schema does not
  // mark these hidden, but the workflow treats them as legacy.
  'panorama_upload',
]);

// Enum values of the schema that the form does not offer and an upload does
// not load. None at present: Osprey was hidden this way until the builder
// learned it (CLAUDE.md §14). Kept for the next value of that kind.
export const HIDDEN_ENUM_VALUES: Readonly<Record<string, readonly string[]>> = {};

export function isHiddenEnumValue(path: string, value: unknown): boolean {
  return typeof value === 'string' && (HIDDEN_ENUM_VALUES[path]?.includes(value) ?? false);
}

// Form fields for which null is a value of its own rather than "not set".
// search_engine = null is the workflow's no-search mode.
export const NULL_VALUED_PARAM_PATHS: ReadonlySet<string> = new Set(['search_engine']);

// --- Visibility predicate helpers ---------------------------------------

const inGeneral = (s: FormState) => s.mode === 'general';
const inPdc = (s: FormState) => s.mode === 'pdc';

// Conversion only: no search runs, so none of its inputs is required.
function msconvertOnly(s: FormState): boolean {
  return s.values['msconvert_only'] === true;
}

function searchEngineIs(...engines: readonly string[]) {
  const set = new Set(engines.map((e) => e.toLowerCase()));
  return (s: FormState) => {
    const raw = s.values['search_engine'];
    if (typeof raw !== 'string') return false;
    return set.has(raw.toLowerCase());
  };
}

// The switch "Generate a library with Carafe". With Osprey the same switch
// and the same carafe.* file parameters name the files Osprey tunes its own
// prediction models on, and the Carafe step does not run (CLAUDE.md §14).
const carafeEnabled = (s: FormState) => s.values['use_carafe'] === true;

function carafeSourceIs(value: string) {
  return (s: FormState) => carafeEnabled(s) && s.values['carafe.source'] === value;
}

const isOsprey = searchEngineIs('osprey', 'Osprey');

// The Carafe step itself runs: the switch is on and the engine is not Osprey.
// carafe_step_runs() in the workflow's modules/modifications.nf.
export const carafeStepRuns = (s: FormState) => carafeEnabled(s) && !isOsprey(s);

// Osprey predicts the library: an Osprey search with no library given.
const ospreyPredicts = (s: FormState) => {
  if (!isOsprey(s)) return false;
  const library = s.values['spectral_library'];
  return !(typeof library === 'string' && library.trim() !== '');
};

// The workflow's own DIA-NN steps run: the main search, or the library
// prediction and small DIA-NN search Carafe needs when no peptide-results file
// is supplied. Those two run whatever the search engine is, in the DIA-NN
// image, with the FASTA digest parameters and the wide-window tolerances.
// Not with Osprey, where the Carafe step does not run.
const workflowRunsDiann = (s: FormState) => {
  if (searchEngineIs('diann', 'DiaNN')(s)) return true;
  const peptideResults = s.values['carafe.peptide_results_file'];
  const hasPeptideResults = typeof peptideResults === 'string' && peptideResults.trim() !== '';
  return carafeStepRuns(s) && !hasPeptideResults;
};

// For textWhen: these texts with Osprey, the entry's own otherwise.
function withOsprey(text: ParamText) {
  return (s: FormState): ParamText | null => (isOsprey(s) ? text : null);
}

// A DIA-NN narrow-window (empirical-library) search will run.
const diannNarrowSearch = (s: FormState) => {
  if (!searchEngineIs('diann', 'DiaNN')(s)) return false;
  const narrow = s.values['chromatogram_library_spectra_dir'];
  return (
    (typeof narrow === 'string' && narrow.trim() !== '') ||
    (Array.isArray(narrow) && narrow.length > 0)
  );
};

const skylineNotSkipped = (s: FormState) => s.values['skyline.skip'] !== true;

const qcReportNotSkipped = (s: FormState) => s.values['qc_report.skip'] !== true;

// True when uploaded outer-scope text already defines a profiles { } block.
// In that case the user owns the profiles layer: the generator must not emit
// its own `standard` profile (no override), and the resource/cache fields
// that feed that profile are hidden from the form. Matched structurally — any
// profile name counts, since we don't (and shouldn't) parse the names.
export function hasPreservedProfilesBlock(text: string | undefined): boolean {
  if (!text) return false;
  return /(^|\n)[ \t]*profiles[ \t]*\{/.test(text);
}

// The resource/cache fields are emitted into the generated `standard`
// profile, not params { }. They only make sense when we own the profiles
// layer, so they're hidden once an uploaded config brings its own profiles.
const noPreservedProfiles = (s: FormState) => !hasPreservedProfilesBlock(s.preservedOuterText);

// --- Metadata ------------------------------------------------------------
//
// Order: by section, then by intra-section logical order.

export const paramMetadata: readonly ParamMeta[] = [
  // =====================================================================
  // essentials
  // =====================================================================
  {
    path: 'fasta',
    section: 'essentials',
    label: 'Background FASTA',
    help: 'Protein sequence database (.fasta / .fa). Required for DIA-NN, EncyclopeDIA and Osprey. Cascadia generates its own FASTA from identifications. Osprey predicts a library only from a file whose name ends in .fasta or .fa.',
    tier: 'common',
    widget: 'file-or-url',
    placeholder: '/path/to/proteins.fasta',
    requiredWhen: (s) =>
      !msconvertOnly(s) && searchEngineIs('diann', 'encyclopedia', 'osprey')(s),
  },

  // =====================================================================
  // input-general
  // =====================================================================
  {
    path: 'quant_spectra_dir',
    section: 'input-general',
    label: 'Quantitative spectra',
    help: 'Wide-window DIA spectra to quantify. Accepts a single path, a list of paths, or a named batch map. Local paths and Panorama WebDAV URLs are supported.',
    tier: 'common',
    widget: 'spectra-source',
    virtual: true,
    affects: ['quant_spectra_dir'],
    visibleWhen: inGeneral,
    requiredWhen: inGeneral,
  },
  {
    path: 'quant_spectra_files',
    section: 'input-general',
    label: 'Quant spectra file matching',
    help: 'Restrict which files inside each quant path are used. Provide a glob (e.g. *.raw) or a regex.',
    tier: 'common',
    widget: 'glob-regex-pair',
    virtual: true,
    affects: ['quant_spectra_glob', 'quant_spectra_regex'],
    visibleWhen: inGeneral,
  },
  {
    path: 'chromatogram_library_spectra_dir',
    section: 'input-general',
    label: 'Empirical-library spectra',
    help: 'Optional spectra used to build an empirical library before the main quantitative search. Typically narrow-window GPF acquisitions, pooled samples, or a subset of the files to be quantified. Single path or list. Supported by EncyclopeDIA (builds a chromatogram library / .elib) and DIA-NN (runs a subset search to refine the library). Not with Osprey, which has no such search: the workflow stops when this is set.',
    tier: 'common',
    widget: 'file-or-url',
    placeholder: '/path/to/empirical-library-spectra or https://panorama.../WebDAV/...',
    visibleWhen: inGeneral,
  },
  {
    path: 'chromatogram_library_files',
    section: 'input-general',
    label: 'Empirical-library file matching',
    help: 'Glob or regex applied inside the empirical-library spectra path.',
    tier: 'common',
    widget: 'glob-regex-pair',
    virtual: true,
    affects: ['chromatogram_library_spectra_glob', 'chromatogram_library_spectra_regex'],
    visibleWhen: inGeneral,
  },
  {
    path: 'use_vendor_raw',
    section: 'input-general',
    label: 'Use vendor RAW directly',
    help: 'Skip msconvert and feed vendor RAW files straight to the search engine. Supported by DIA-NN and by Osprey (Thermo .raw files only). Cannot be used with overlapping (staggered) DIA windows, since demultiplexing them requires msconvert.',
    tier: 'common',
    widget: 'boolean',
  },
  {
    path: 'vendor_raw_copy',
    section: 'input-general',
    label: 'Copy vendor RAW files',
    help: 'When using vendor RAW, copy rather than hard-link them into the work directory. Required on filesystems that do not support hard links.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: (s) => s.values['use_vendor_raw'] === true,
  },
  {
    path: 'files_per_quant_batch',
    section: 'input-general',
    label: 'Files per quant batch (random sample)',
    help: 'If set, randomly sample this many quant spectra files per batch instead of using all of them. Intended for testing the workflow without having to download every file at the given location. Seed comes from the random-file seed.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: inGeneral,
  },
  {
    path: 'files_per_chrom_lib',
    section: 'input-general',
    label: 'Files per empirical library (random sample)',
    help: 'If set, randomly sample this many empirical-library spectra files instead of using all of them. Intended for testing the workflow without having to download every file at the given location. Seed comes from the random-file seed.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: inGeneral,
  },

  // =====================================================================
  // input-pdc
  // =====================================================================
  {
    path: 'pdc.study_id',
    section: 'input-pdc',
    label: 'PDC study ID',
    help: 'NCI Proteomic Data Commons study identifier. When set, the workflow downloads spectra and metadata directly from PDC and bypasses the general spectra inputs.',
    tier: 'common',
    widget: 'text',
    placeholder: 'PDC000000',
    visibleWhen: inPdc,
    requiredWhen: inPdc,
  },
  {
    path: 'pdc.n_raw_files',
    section: 'input-pdc',
    label: 'Number of RAW files',
    help: 'Limit the download to the first N RAW files in the study. Intended for testing the workflow without downloading the entire dataset; leave unset for production runs.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.study_name',
    section: 'input-pdc',
    label: 'Study name override',
    help: 'Override the Skyline document name used when the default of "final" is otherwise replaced by the PDC study name.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.metadata_tsv',
    section: 'input-pdc',
    label: 'Metadata TSV',
    help: 'Optional pre-fetched PDC metadata TSV (or JSON). Skips the PDC metadata query.',
    tier: 'advanced',
    widget: 'file-or-url',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.batch_file',
    section: 'input-pdc',
    label: 'PDC batch file',
    help: 'TSV with file_name and batch columns assigning each downloaded PDC file to a named batch. Activates per-batch Skyline documents.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.gene_level_data',
    section: 'input-pdc',
    label: 'Gene-level data',
    help: 'Path to PDC gene-level data; when set the workflow exports gene-level QC reports if QC generation is enabled. Needs "Group by gene" (FASTA and Skyline section) to be on: the reports are made from a QC database built per gene, and the workflow stops at startup without it.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.s3_download',
    section: 'input-pdc',
    label: 'Download via S3',
    help: 'Pull PDC files from S3 instead of the default HTTPS endpoints. Faster on AWS Batch with network access.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: inPdc,
  },
  {
    path: 'pdc.client_args',
    section: 'input-pdc',
    label: 'PDC client extra args',
    help: 'Extra arguments passed verbatim to the PDC client. Used for niche client options.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: inPdc,
  },

  // =====================================================================
  // search
  // =====================================================================
  {
    path: 'search_engine',
    section: 'search',
    label: 'Search engine',
    help: 'Which search engine to run. PDC mode requires DIA-NN. Osprey reads .mzML and Thermo .raw files, not Bruker data, and has no empirical-library search. Always written to the generated config — this is a load-bearing parameter so we keep it explicit.',
    tier: 'common',
    widget: 'enum',
    // The workflow schema declares 'encyclopedia' as the default; the
    // builder UI exposes DIA-NN as the default because it is the more
    // common starting point and is required for PDC mode.
    defaultOverride: 'diann',
    alwaysEmit: true,
  },
  {
    path: 'images.diann',
    section: 'search',
    label: 'DIA-NN Docker image',
    help: 'Override the Docker image used to run DIA-NN. The workflow ships with DIA-NN 1.8.1 — the last version released under a permissive license that allows redistribution on Docker Hub. Newer versions are free to download from the DIA-NN authors but must be built into a Docker image yourself. With another search engine, this is the image of the DIA-NN steps Carafe runs when it is given no peptide-results file. Build instructions: https://nf-carafe-ai-ms.readthedocs.io/en/latest/custom_diann.html',
    tier: 'common',
    widget: 'text',
    // Carafe's library prediction and DIA-NN search run in this image too.
    visibleWhen: workflowRunsDiann,
    surfaceHidden: true,
    group: 'DIA-NN',
  },
  {
    path: 'diann.mass_acc',
    section: 'search',
    label: 'DIA-NN MS2 mass accuracy (ppm)',
    help: "MS2 mass accuracy in ppm (DIA-NN's --mass-acc) for the search of the files to be quantified. Every DIA-NN step of the search uses the same value. Leave unset to have the workflow calibrate this from the largest files, which adds run time. DIA-NN's README (2.3 and later) gives 15 for timsTOF and 10 for Orbitrap Astral. When all three wide-window values are set they are also passed to Carafe's own DIA-NN search. With another search engine that is all these three fields do: nothing is calibrated, and they have no effect unless all three are set.",
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: workflowRunsDiann,
    group: 'DIA-NN',
  },
  {
    path: 'diann.mass_acc_ms1',
    section: 'search',
    label: 'DIA-NN MS1 mass accuracy (ppm)',
    help: "MS1 mass accuracy in ppm (DIA-NN's --mass-acc-ms1) for the search of the files to be quantified. Leave unset to have the workflow calibrate this from the largest files. DIA-NN's README (2.3 and later) gives 15 for timsTOF and 4 for Orbitrap Astral.",
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: workflowRunsDiann,
    group: 'DIA-NN',
  },
  {
    path: 'diann.scan_window',
    section: 'search',
    label: 'DIA-NN scan window',
    help: "Scan window radius (DIA-NN's --window), a whole number: roughly the number of DIA cycles during the elution of an average peptide. Leave unset to have the workflow calibrate this from the largest files.",
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: workflowRunsDiann,
    group: 'DIA-NN',
  },
  {
    path: 'diann.chrom_lib_mass_acc',
    section: 'search',
    label: 'Empirical-library search: MS2 mass accuracy (ppm)',
    help: 'As the DIA-NN MS2 mass accuracy, for the search of the empirical-library spectra. The two searches never use each other\'s values: what DIA-NN arrives at depends on the library searched as well as on the instrument. Leave unset to have the workflow calibrate this from the largest files.',
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: diannNarrowSearch,
    group: 'DIA-NN',
  },
  {
    path: 'diann.chrom_lib_mass_acc_ms1',
    section: 'search',
    label: 'Empirical-library search: MS1 mass accuracy (ppm)',
    help: 'As the DIA-NN MS1 mass accuracy, for the search of the empirical-library spectra. Leave unset to have the workflow calibrate this from the largest files.',
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: diannNarrowSearch,
    group: 'DIA-NN',
  },
  {
    path: 'diann.chrom_lib_scan_window',
    section: 'search',
    label: 'Empirical-library search: scan window',
    help: 'As the DIA-NN scan window, for the search of the empirical-library spectra. Leave unset to have the workflow calibrate this from the largest files.',
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: diannNarrowSearch,
    group: 'DIA-NN',
  },
  {
    path: 'diann.search_params',
    section: 'search',
    label: 'DIA-NN search parameters',
    help: 'Command-line flags appended to DIA-NN search invocations. Do not put --mass-acc, --mass-acc-ms1 or --window here; use the mass accuracy and scan window fields. Do not put here an option for the peptides to look for (--cut, --max-pr-charge and the like) or a modification option (--var-mod, --unimod4, --peptidoforms and the like) either: use the Peptides and charges and the Modifications sections.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: searchEngineIs('diann', 'DiaNN'),
    // Surfaced in every DIA-NN config so users see exactly which flags ran.
    alwaysEmit: searchEngineIs('diann', 'DiaNN'),
    group: 'DIA-NN',
  },
  {
    path: 'diann.fasta_digest_params',
    section: 'search',
    label: 'DIA-NN library prediction options',
    help: 'Further flags for DIA-NN when it predicts a library from the FASTA. Also used, whatever the search engine, by the library prediction Carafe runs when it is given no peptide-results file. Do not put here an option for the peptides to predict (--cut, --missed-cleavages, --min-pep-len, --max-pep-len, --min-pr-charge, --max-pr-charge) or a modification option (--unimod4, --var-mod, --var-mods and the like): the workflow writes them from the Peptides and charges and the Modifications sections. --semi is refused when a Skyline document is made.',
    tier: 'advanced',
    widget: 'text',
    // Shown wherever the workflow uses it (workflows/carafe.nf passes it to
    // Carafe's own prediction), and with Carafe also where it is not used (a
    // peptide results file is given): the workflow checks it there too, and a
    // hidden field would leave its error with nowhere to go. Written only when
    // edited: it is empty by default.
    visibleWhen: (s) => workflowRunsDiann(s) || carafeStepRuns(s),
    group: 'DIA-NN',
  },
  {
    path: 'diann.calibration_n_files',
    section: 'search',
    label: 'DIA-NN calibration files',
    help: 'How many files each calibration uses when a mass accuracy or the scan window is left unset. The largest files of the search are taken; all of them when the search has fewer.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: searchEngineIs('diann', 'DiaNN'),
    group: 'DIA-NN',
  },
  {
    path: 'encyclopedia.quant.params',
    section: 'search',
    label: 'EncyclopeDIA quant parameters',
    help: 'Flags for the wide-window quantification step.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: searchEngineIs('encyclopedia', 'EncyclopeDIA'),
    alwaysEmit: searchEngineIs('encyclopedia', 'EncyclopeDIA'),
    group: 'EncyclopeDIA',
  },
  {
    path: 'encyclopedia.chromatogram.params',
    section: 'search',
    label: 'EncyclopeDIA empirical-library parameters',
    help: 'Flags for the EncyclopeDIA empirical-library build (the "chromatogram" step that emits the .elib).',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: searchEngineIs('encyclopedia', 'EncyclopeDIA'),
    alwaysEmit: searchEngineIs('encyclopedia', 'EncyclopeDIA'),
    group: 'EncyclopeDIA',
  },
  {
    path: 'encyclopedia.save_output',
    section: 'search',
    label: 'Save per-file EncyclopeDIA outputs',
    help: 'Persist .dia / .features.txt outputs per input file. Disable to save disk space; the empirical library is always retained.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: searchEngineIs('encyclopedia', 'EncyclopeDIA'),
    group: 'EncyclopeDIA',
  },
  {
    path: 'cascadia.use_gpu',
    section: 'search',
    label: 'Cascadia: use GPU',
    help: 'Enable GPU acceleration for Cascadia. Requires a CUDA-capable device in the execution environment.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: searchEngineIs('cascadia', 'CascaDIA', 'Cascadia'),
    alwaysEmit: searchEngineIs('cascadia', 'CascaDIA', 'Cascadia'),
    group: 'Cascadia',
  },
  {
    path: 'cascadia.score_threshold',
    section: 'search',
    label: 'Cascadia: score threshold',
    help: 'Minimum prediction score retained after Cascadia inference. Value between 0 and 1.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: searchEngineIs('cascadia', 'CascaDIA', 'Cascadia'),
    alwaysEmit: searchEngineIs('cascadia', 'CascaDIA', 'Cascadia'),
    group: 'Cascadia',
  },
  {
    path: 'osprey.resolution',
    section: 'search',
    label: 'Osprey: resolution',
    help: "How Osprey scores spectra: 'hram' (Orbitrap, Astral and TOF instruments), 'unit' (ion traps such as the Stellar), or 'auto', which measures it from each MS file. Set it when the files come from more than one instrument, so that every file is scored the same way.",
    tier: 'common',
    widget: 'enum',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.fragment_tolerance',
    section: 'search',
    label: 'Osprey: fragment tolerance',
    help: 'Fragment m/z tolerance, in the unit of the next field. Set both or neither. With neither, Osprey uses its default for the resolution: 10 ppm for high-resolution data, 0.5 m/z for unit resolution.',
    tier: 'common',
    widget: 'number',
    placeholder: 'not set',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.fragment_unit',
    section: 'search',
    label: 'Osprey: fragment tolerance unit',
    help: "The unit of the fragment tolerance: 'ppm' or 'mz'. Set both or neither.",
    tier: 'common',
    widget: 'enum',
    clearable: true,
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.run_fdr',
    section: 'search',
    label: 'Osprey: run-level FDR',
    help: 'The run-level FDR threshold (above 0, at most 1). With training files, their identifications at this threshold are what the prediction models are trained on.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.experiment_fdr',
    section: 'search',
    label: 'Osprey: experiment-level FDR',
    help: 'A precursor is reported, and is in the library Skyline imports, when its q-value across all the runs is at most this (above 0, at most 1).',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.protein_fdr',
    section: 'search',
    label: 'Osprey: protein FDR',
    help: 'The protein-group q-value at which Osprey counts a group as found. Used when Osprey chooses the peptides that align the retention times of the runs, and for the counts in its log. It is not a filter: a precursor that passes the experiment-level FDR is in the library Skyline imports whatever its protein group.',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.fdr_level',
    section: 'search',
    label: 'Osprey: FDR level',
    help: "Which experiment-level q-value the experiment-level FDR applies to: 'precursor', 'peptide' (over all charge states of the peptide) or 'both' (the larger of the two).",
    tier: 'advanced',
    widget: 'enum',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.shared_peptides',
    section: 'search',
    label: 'Osprey: shared peptides',
    help: "How a peptide shared by several protein groups counts in protein inference: 'all' (toward every group), 'razor' (toward the group with the most unique peptides) or 'unique' (toward none).",
    tier: 'advanced',
    widget: 'enum',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.search_params',
    section: 'search',
    label: 'Osprey search parameters',
    help: 'Further Osprey options, passed to every search step. Do not put here an option that has a field above, a library prediction or tuning option (those have the two fields below), an option for the peptides to predict, a modification option, or an option the workflow passes itself (the inputs and outputs, --task, --threads, --spectra-cache, --demux). To demultiplex overlapping windows, use msconvert. --decoys-in-library says that a spectral library of your own holds its decoys.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.library_params',
    section: 'search',
    label: 'Osprey library prediction options',
    help: 'Further options for Osprey when it predicts the library. Without training files, add --ms-instrument and --nce for your instrument and method (Osprey assumes an Eclipse at NCE 27); with training files leave both out. Do not put here an option for the peptides to predict (--enzyme, --miss-c, --min-length, --max-length, --min-pep-charge, --max-pep-charge) or a modification option (--fix-mod, --var-mod, --max-var): the workflow writes them from the Peptides and charges and the Modifications sections. Not used with a spectral library of your own.',
    tier: 'advanced',
    widget: 'text',
    // Written only when edited, unlike the option strings of the other
    // engines: a default that is written into every file cannot be changed
    // in the workflow without stopping those files (CLAUDE.md §14).
    // Shown in every Osprey search, as the next one is: the workflow checks
    // both strings whether or not the run uses them, so a field that hid
    // itself would leave an error with nowhere to go.
    visibleWhen: isOsprey,
    group: 'Osprey',
  },
  {
    path: 'osprey.training_params',
    section: 'search',
    label: 'Osprey tuning options',
    help: 'The options of tuning the prediction models on the training files. The default trains on identifications whose fragments correlate at 0.8 or better, and leaves out the b1 and y1 ions. Only tuning options may be given here. Not used without training files.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: isOsprey,
    group: 'Osprey',
  },

  // =====================================================================
  // library (spectral library + Carafe)
  // =====================================================================
  {
    path: 'spectral_library',
    section: 'library',
    label: 'Spectral library',
    help: 'Pre-built spectral library to feed the search engine. Accepts .blib, .dlib, or .elib. Required for no-search mode.',
    tier: 'common',
    widget: 'file-or-url',
    placeholder: '/path/to/library.dlib',
    textWhen: withOsprey({
      placeholder: '/path/to/library.blib',
      help: 'A spectral library for Osprey to search: a .blib, a DIA-NN .tsv library or a DIA-NN 2 .parquet library. Leave empty to have Osprey predict a library from the FASTA, which is the recommended way: for a library without decoys Osprey makes the decoys itself, and more false matches then pass its FDR thresholds.',
    }),
    requiredWhen: (s) =>
      !msconvertOnly(s) &&
      (s.values['search_engine'] === null ||
        (searchEngineIs('encyclopedia')(s) && !carafeEnabled(s))),
  },
  {
    path: 'use_carafe',
    section: 'library',
    label: 'Generate a library with Carafe',
    help: 'Run Carafe to generate a spectral library before search. When enabled, the Carafe-generated library overrides the user-supplied library.',
    tier: 'common',
    widget: 'boolean',
    virtual: true,
    textWhen: withOsprey({
      label: "Tune Osprey's prediction on your files",
      help: 'Have Osprey tune its prediction models on DIA files from your instrument before it predicts the library. Recommended: Osprey then also reads the instrument and the collision energy from the files, which it otherwise assumes (an Orbitrap Eclipse at NCE 27). One file is usual, and it may be one of the files to be quantified. Carafe itself does not run with Osprey. Cannot be combined with a spectral library of your own: nothing is predicted then.',
    }),
    affects: [
      'carafe.spectra_file',
      'carafe.spectra_dir',
      'carafe.spectra_glob',
      'carafe.spectra_regex',
      'carafe.pdc_files',
      'carafe.pdc_n_files',
      'carafe.peptide_results_file',
      'carafe.carafe_fasta',
      'carafe.diann_fasta',
      'carafe.cli_options',
      'carafe.use_gpu',
    ],
  },
  {
    path: 'carafe.source',
    section: 'library',
    label: 'Carafe input source',
    help: 'Which Carafe input mode to use: a single spectra file, a directory of spectra, an explicit PDC file list, or a random PDC sample. The four modes are mutually exclusive.',
    tier: 'common',
    widget: 'enum',
    virtual: true,
    visibleWhen: carafeEnabled,
    requiredWhen: carafeEnabled,
    group: 'Carafe input',
    textWhen: withOsprey({
      label: 'Training files',
      help: 'Whether Osprey tunes its prediction models on a single file or on the files of a directory.',
      group: 'Osprey training files',
    }),
  },
  {
    path: 'carafe.spectra_file',
    section: 'library',
    label: 'Carafe: single spectra file',
    help: 'A single .mzML, .raw, or Bruker .d.zip file. Local path or authenticated Panorama URL.',
    tier: 'common',
    widget: 'file-or-url',
    visibleWhen: (s) => carafeEnabled(s) && carafeSourceIs('file')(s),
    requiredWhen: carafeSourceIs('file'),
    group: 'Carafe input',
    textWhen: withOsprey({
      label: 'Training file',
      help: 'A single .raw or .mzML file (not Bruker data). It may be one of the files to be quantified; one that is not is used for the tuning only. Local path or Panorama URL.',
      group: 'Osprey training files',
    }),
  },
  {
    path: 'carafe.spectra_dir',
    section: 'library',
    label: 'Carafe: spectra directory',
    help: 'Directory of spectra. Local, authenticated Panorama, or Panorama Public. Filtered with the glob/regex below.',
    tier: 'common',
    widget: 'file-or-url',
    visibleWhen: (s) => carafeEnabled(s) && carafeSourceIs('dir')(s),
    requiredWhen: carafeSourceIs('dir'),
    group: 'Carafe input',
    textWhen: withOsprey({
      label: 'Training files directory',
      help: 'Directory of .raw or .mzML files. Local, authenticated Panorama, or Panorama Public. Filtered with the glob/regex below. Several training files should come from one method.',
      group: 'Osprey training files',
    }),
  },
  {
    path: 'carafe.spectra_files',
    section: 'library',
    label: 'Carafe: spectra file matching',
    help: 'Glob or regex applied inside the Carafe spectra directory. Only used when the input source is a directory.',
    tier: 'advanced',
    widget: 'glob-regex-pair',
    virtual: true,
    affects: ['carafe.spectra_glob', 'carafe.spectra_regex'],
    visibleWhen: (s) => carafeEnabled(s) && carafeSourceIs('dir')(s),
    group: 'Carafe input',
    textWhen: withOsprey({
      label: 'Training file matching',
      help: 'Glob or regex applied inside the training files directory. Only used when the training files are a directory.',
      group: 'Osprey training files',
    }),
  },
  {
    path: 'carafe.pdc_files',
    section: 'library',
    label: 'Carafe: explicit PDC file list',
    help: 'List of PDC file names to feed Carafe. Requires PDC mode. Files outside the main quant subset are downloaded additionally for Carafe only.',
    // Required once this source is chosen, so not behind the advanced toggle.
    tier: 'common',
    widget: 'string-list',
    visibleWhen: (s) => carafeEnabled(s) && inPdc(s) && carafeSourceIs('pdc-files')(s),
    requiredWhen: carafeSourceIs('pdc-files'),
    group: 'Carafe input',
  },
  {
    path: 'carafe.pdc_n_files',
    section: 'library',
    label: 'Carafe: PDC random sample size',
    help: 'Randomly sample this many files from the main PDC quant set as Carafe input. Subset of the main quant set, so no extra downloads occur. Requires PDC mode.',
    tier: 'common',
    widget: 'number',
    visibleWhen: (s) => carafeEnabled(s) && inPdc(s) && carafeSourceIs('pdc-sample')(s),
    requiredWhen: carafeSourceIs('pdc-sample'),
    group: 'Carafe input',
  },
  {
    path: 'carafe.peptide_results_file',
    section: 'library',
    label: 'Carafe: peptide results file',
    help: 'Pre-computed peptide-results input for Carafe. If omitted, a DIA-NN build-lib + search step generates it.',
    tier: 'advanced',
    widget: 'file-or-url',
    // Not with Osprey: the Carafe step does not run, and the workflow stops
    // an Osprey run with training files that sets one of these.
    visibleWhen: carafeStepRuns,
    group: 'Carafe inputs (optional)',
  },
  {
    path: 'carafe.carafe_fasta',
    section: 'library',
    label: 'Carafe FASTA',
    help: 'Override the FASTA used by Carafe itself. Falls back to the main FASTA when unset.',
    tier: 'advanced',
    widget: 'file-or-url',
    // Not with Osprey: the Carafe step does not run, and the workflow stops
    // an Osprey run with training files that sets one of these.
    visibleWhen: carafeStepRuns,
    group: 'Carafe inputs (optional)',
  },
  {
    path: 'carafe.diann_fasta',
    section: 'library',
    label: 'Carafe DIA-NN FASTA',
    help: 'Override the FASTA used by the internal DIA-NN build-lib step when generating peptide results. Falls back to the main FASTA when unset.',
    tier: 'advanced',
    widget: 'file-or-url',
    // Not with Osprey: the Carafe step does not run, and the workflow stops
    // an Osprey run with training files that sets one of these.
    visibleWhen: carafeStepRuns,
    group: 'Carafe inputs (optional)',
  },
  {
    path: 'carafe.cli_options',
    section: 'library',
    label: 'Carafe CLI options',
    help: 'Extra Carafe command-line options. Do not set -ms, -db, -i, -se, -lf_type or -device here; the workflow manages those. Do not set an option for the peptides to predict (-enzyme, -miss_c, -minLength, -maxLength, -min_pep_charge, -max_pep_charge) or a modification option (-fixMod, -varMod, -maxVar, -mode, -user_var_mods, -mod2mass) either: the workflow writes them from the Peptides and charges and the Modifications sections, and stops when it finds one here. What you write takes the place of the whole default.',
    tier: 'advanced',
    widget: 'textarea',
    // Not with Osprey, as the three above: there the workflow stops on a
    // value that is not the default.
    visibleWhen: carafeStepRuns,
    // Written only when edited: a default that is in every file cannot be
    // changed in the workflow without stopping those files (CLAUDE.md §15).
    group: 'Carafe options',
  },
  {
    path: 'carafe.use_gpu',
    section: 'library',
    label: 'Carafe: use GPU',
    help: 'Run Carafe on an NVIDIA GPU, which is several times faster. The workflow then uses the Carafe GPU image (a download of about 3.5 GB instead of 0.85 GB) and gives the container access to the GPU. Requires an NVIDIA GPU and driver in the execution environment (and the NVIDIA Container Toolkit under Docker); the RTX 50 series is not supported by Carafe 2.2.0. If Carafe finds no usable GPU it runs on the CPU, and the workflow prints a warning.',
    tier: 'advanced',
    widget: 'boolean',
    // With Osprey it applies to every step that predicts or tunes, with or
    // without training files, so it is shown whenever Osprey predicts.
    visibleWhen: (s) => carafeEnabled(s) || ospreyPredicts(s),
    // Written into every Carafe-enabled config, as cascadia.use_gpu is for
    // Cascadia, so that the choice of device is visible in the file.
    alwaysEmit: carafeEnabled,
    group: 'Carafe options',
    textWhen: withOsprey({
      label: 'Osprey: use GPU for prediction',
      help: 'Have Osprey predict the library, and tune its models, on an NVIDIA GPU. The workflow then runs those steps in the Osprey GPU image (a download of about 4.3 GB instead of 0.3 GB) and gives the container access to the GPU. Requires an NVIDIA GPU with a driver for CUDA 12.8 (release 570 or later), and the NVIDIA Container Toolkit under Docker. The search itself does not use a GPU. If Osprey cannot use the GPU the step runs on the CPU, and the workflow prints a warning.',
      group: 'Osprey prediction',
    }),
  },

  // =====================================================================
  // digestion (which peptides to look for)
  // =====================================================================
  // All six are always written, so that a file says what was searched and a
  // later change of a default does not reach it.
  {
    path: 'digestion.enzyme',
    section: 'digestion',
    label: 'Enzyme',
    help: 'What cut the proteins. The workflow gives it to every program that needs it: the one that predicts the spectral library (DIA-NN, Carafe or Osprey), EncyclopeDIA and Skyline.',
    tier: 'common',
    widget: 'enum',
    alwaysEmit: true,
  },
  {
    path: 'digestion.missed_cleavages',
    section: 'digestion',
    label: 'Missed cleavages',
    help: 'The most cleavage sites inside one peptide that were not cut (0 to 5). Each one more makes a predicted library larger and the search slower.',
    tier: 'common',
    widget: 'number',
    alwaysEmit: true,
  },
  {
    path: 'digestion.min_length',
    section: 'digestion',
    label: 'Shortest peptide',
    help: 'The shortest peptide to predict, in residues (7 to 50). With a spectral library of your own or with Cascadia nothing is predicted, and peptides of any length that are found are kept, unless a Skyline template of your own picks peptides by filter.',
    tier: 'common',
    widget: 'number',
    alwaysEmit: true,
  },
  {
    path: 'digestion.max_length',
    section: 'digestion',
    label: 'Longest peptide',
    help: 'The longest peptide to predict, in residues (7 to 50). What is said of the shortest peptide holds here too.',
    tier: 'common',
    widget: 'number',
    alwaysEmit: true,
  },
  {
    path: 'precursors.min_charge',
    section: 'digestion',
    label: 'Lowest precursor charge',
    help: 'The lowest precursor charge to look for (1 to 4).',
    tier: 'common',
    widget: 'number',
    alwaysEmit: true,
  },
  {
    path: 'precursors.max_charge',
    section: 'digestion',
    label: 'Highest precursor charge',
    help: 'The highest precursor charge to look for (1 to 4). Charge 4 makes a predicted library about 40% larger. Cascadia always looks for charges 2 to 4; Skyline keeps those asked for here.',
    tier: 'common',
    widget: 'number',
    alwaysEmit: true,
  },

  // =====================================================================
  // modifications
  // =====================================================================
  {
    path: 'modifications.fixed',
    section: 'modifications',
    label: 'Fixed modifications',
    help: 'Modifications that are on every copy of a residue. Carbamidomethylated cysteine (the default, for alkylated samples) or none; no other fixed modification is supported in this version. Always written to the generated config, so that the file says which of the two was meant.',
    tier: 'common',
    widget: 'modification-list',
    alwaysEmit: true,
    emptyListIsValue: true,
  },
  {
    path: 'modifications.variable',
    section: 'modifications',
    label: 'Variable modifications',
    help: 'Modifications that are on some copies of a residue. The default is none. The workflow gives them to every program of the run: the program that predicts the library, the search engine and Skyline. Which ones can be chosen depends on what makes the spectral library (DIA-NN, Carafe, Osprey, Cascadia, or a library of your own, which may hold any of them). Each one makes the library larger and the search slower; ask for the modifications the experiment is about.',
    tier: 'common',
    widget: 'modification-list',
  },
  {
    path: 'modifications.max_variable',
    section: 'modifications',
    label: 'Maximum variable modifications per peptide',
    help: 'The most variable modifications on one peptide, all kinds together (1 to 5). Not used without a variable modification. The predicted library grows very fast with it: phosphorylation with 3 is about 12 times the library without modifications.',
    tier: 'common',
    widget: 'number',
  },
  {
    path: 'diann.site_scoring',
    section: 'modifications',
    label: 'DIA-NN site scoring',
    help: 'Whether DIA-NN scores where on the peptide a variable modification sits, and reports a modified peptide only where the evidence supports that position. Used only with a variable modification and a DIA-NN 2 image: DIA-NN 1.8.1, the default image, has no site scoring the workflow can use. With it DIA-NN reports fewer positional isomers. With another search engine it applies to the DIA-NN search that makes the training data of Carafe.',
    tier: 'common',
    widget: 'boolean',
    // The DIA-NN search, and the search that makes Carafe's training data
    // with another engine (workflows/carafe.nf gives it the modifications by
    // this setting). Not with Cascadia, whose library is its own model's: the
    // Carafe switch is on by default and has no field to turn it off in the
    // wizard's Cascadia branch.
    visibleWhen: (s) => !searchEngineIs('cascadia', 'CascaDIA', 'Cascadia')(s) && workflowRunsDiann(s),
  },

  // =====================================================================
  // fasta-skyline (Skyline only — Background FASTA lives in essentials)
  // =====================================================================
  {
    path: 'skyline.template_file',
    section: 'fasta-skyline',
    label: 'Skyline template',
    help: 'Skyline document template (.sky.zip). If unset, the default template at default_skyline_template_file is fetched from GitHub. A template of your own must have the enzyme, missed cleavages and charges of the Peptides and charges section, and its peptide lengths if it picks peptides by filter. When they differ the workflow stops and says which lines to change.',
    tier: 'advanced',
    widget: 'file-or-url',
  },
  {
    path: 'skyline.document_name',
    section: 'fasta-skyline',
    label: 'Skyline document name',
    help: 'Basename of the final Skyline document. In PDC mode, the default of "final" is automatically replaced with the study name.',
    tier: 'common',
    widget: 'text',
  },
  {
    path: 'skyline.skip',
    section: 'fasta-skyline',
    label: 'Skip Skyline document',
    help: 'Skip Skyline document creation entirely. Not compatible with no-search mode.',
    tier: 'advanced',
    widget: 'boolean',
  },
  {
    path: 'skyline.fasta',
    section: 'fasta-skyline',
    label: 'Skyline FASTA override',
    help: 'Optional FASTA imported into the Skyline document instead of the main FASTA. Falls back to the main FASTA when unset.',
    tier: 'advanced',
    widget: 'file-or-url',
    visibleWhen: (s) => s.values['skyline.skip'] !== true,
  },
  {
    path: 'skyline.skyr_file',
    section: 'fasta-skyline',
    label: 'Skyline .skyr report files',
    help: 'One or more Skyline report-template (.skyr) files to apply at the end of the workflow. Local path or authenticated Panorama URL.',
    tier: 'advanced',
    widget: 'string-list',
    visibleWhen: (s) => s.values['skyline.skip'] !== true,
  },
  {
    path: 'skyline.minimize',
    section: 'fasta-skyline',
    label: 'Minimize Skyline document',
    help: 'Run the Skyline minimize step on the final document to shrink its size.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: (s) => s.values['skyline.skip'] !== true,
  },
  {
    path: 'skyline.group_proteins',
    section: 'fasta-skyline',
    label: 'Group proteins',
    help: 'Combine proteins that match the same set of peptides into one protein group in the Skyline document. Has no effect when "Group by gene" is on.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: skylineNotSkipped,
    // Schema default is false; builder ships a "group by default" stance.
    defaultOverride: true,
    // Surfaced in every Skyline-running config so the protein-grouping stance
    // is explicit in the generated file.
    alwaysEmit: skylineNotSkipped,
  },
  {
    path: 'skyline.group_by_gene',
    section: 'fasta-skyline',
    label: 'Group by gene',
    help: 'Associate peptides with genes instead of proteins: the Skyline document has one entry per gene name in the FASTA, and proteins that share a gene name are combined. Works with or without protein parsimony. The QC report database is then built per gene as well, which the PDC gene reports ("Gene-level data") need.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: skylineNotSkipped,
    alwaysEmit: skylineNotSkipped,
  },
  {
    path: 'skyline.protein_parsimony',
    section: 'fasta-skyline',
    label: 'Protein parsimony',
    help: 'Apply Skyline protein parsimony to remove redundant protein assignments. With "Group by gene", parsimony is applied to genes.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: skylineNotSkipped,
    alwaysEmit: skylineNotSkipped,
  },
  {
    path: 'skyline.use_hardlinks',
    section: 'fasta-skyline',
    label: 'Use hardlinks',
    help: 'Use hard links when staging files into the Skyline work directory. Disable on filesystems that do not support hard links.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: (s) => s.values['skyline.skip'] !== true,
  },

  // =====================================================================
  // metadata
  // =====================================================================
  {
    path: 'replicate_metadata',
    section: 'metadata',
    label: 'Replicate metadata',
    help: 'Per-replicate annotations applied to the Skyline document. TSV or CSV; local path, authenticated Panorama, or Panorama Public. The workflow checks the file at the start of the run: it repairs blank rows and empty unnamed columns, and stops for problems it cannot repair, such as a repeated column name or an MS file with no row.',
    tier: 'common',
    widget: 'file-or-url',
    visibleWhen: inGeneral,
  },

  // =====================================================================
  // msconvert
  // =====================================================================
  {
    path: 'msconvert_only',
    section: 'msconvert',
    label: 'msconvert-only mode',
    help: 'Convert spectra with msconvert and exit before search, Skyline, QC, and Panorama upload of analysis outputs.',
    tier: 'advanced',
    widget: 'boolean',
  },
  {
    path: 'msconvert.do_demultiplex',
    section: 'msconvert',
    label: 'Demultiplex',
    help: 'Set to true if the raw file needs to be demultiplexed (the DIA windows overlap). Demultiplexing is done by msconvert, so this cannot be used together with vendor RAW.',
    tier: 'common',
    widget: 'boolean',
  },
  {
    path: 'msconvert.do_simasspectra',
    section: 'msconvert',
    label: 'simAsSpectra',
    help: 'Treat SIM scans as spectra during msconvert conversion.',
    tier: 'advanced',
    widget: 'boolean',
  },
  {
    path: 'msconvert.mz_shift_ppm',
    section: 'msconvert',
    label: 'm/z shift (ppm)',
    help: 'Apply a fixed m/z shift in ppm to every spectrum during conversion. Leave unset for no shift.',
    tier: 'advanced',
    widget: 'number',
  },

  // =====================================================================
  // qc-reporting
  // =====================================================================
  {
    path: 'qc_report.skip',
    section: 'qc-reporting',
    label: 'Skip QC report',
    help: 'Skip QC-report generation. The builder defaults this to off so QC runs unless you opt out.',
    tier: 'common',
    widget: 'boolean',
    group: 'QC report',
    // The upstream schema defaults this to `true` (skip), but the builder
    // ships a friendlier "run QC by default" stance. Paired with alwaysEmit
    // so the override is written explicitly to the generated config.
    defaultOverride: false,
    alwaysEmit: true,
  },
  {
    path: 'qc_report.report_format',
    section: 'qc-reporting',
    label: 'QC report format',
    help: 'Which QC report formats to render. At least one of HTML or PDF must be selected; defaults to HTML only.',
    tier: 'advanced',
    widget: 'multi-enum',
    visibleWhen: qcReportNotSkipped,
    requiredWhen: qcReportNotSkipped,
    // The schema declares no default (null); the builder ships an
    // "HTML only" stance. Paired with alwaysEmit (gated on QC running)
    // so the chosen formats are always written explicitly.
    defaultOverride: ['html'],
    alwaysEmit: qcReportNotSkipped,
    group: 'QC report',
  },
  {
    path: 'qc_report.normalization_method',
    section: 'qc-reporting',
    label: 'Normalization method',
    help: 'Normalization applied to quantitative values shown in the QC report. Default is median; set DirectLFQ for DirectLFQ.',
    tier: 'advanced',
    widget: 'enum',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.imputation_method',
    section: 'qc-reporting',
    label: 'Imputation method',
    help: 'Imputation strategy for missing values in the QC report. Currently only KNN is supported.',
    tier: 'advanced',
    widget: 'enum',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.exclude_replicates',
    section: 'qc-reporting',
    label: 'Exclude replicates',
    help: 'Replicate names to exclude from normalization and batch correction.',
    tier: 'advanced',
    widget: 'metadata-multi',
    metadataSource: 'replicates',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.exclude_projects',
    section: 'qc-reporting',
    label: 'Exclude projects',
    help: 'Project / batch names to exclude from normalization and batch correction.',
    tier: 'advanced',
    widget: 'string-list',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.standard_proteins',
    section: 'qc-reporting',
    label: 'Standard proteins',
    help: 'Protein names whose retention times are plotted in the QC report.',
    tier: 'advanced',
    widget: 'string-list',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.color_vars',
    section: 'qc-reporting',
    label: 'PCA color variables',
    help: 'Metadata variables used to color the QC PCA plots. Leave blank to not color the PCA plots.',
    tier: 'common',
    widget: 'metadata-multi',
    metadataSource: 'columns',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.export_tables',
    section: 'qc-reporting',
    label: 'Export QC tables',
    help: 'Export normalized precursor and protein quantity matrices alongside the rendered QC report. The unnormalized quantities do not need this option or the QC report: every run that makes a Skyline document writes them to the quant_tables folder of the results.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.precursor_report_template',
    section: 'qc-reporting',
    label: 'Precursor report template',
    help: 'Skyline .skyr template used to export precursor-quality data for the QC report.',
    tier: 'advanced',
    widget: 'file-or-url',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'qc_report.replicate_report_template',
    section: 'qc-reporting',
    label: 'Replicate report template',
    help: 'Skyline .skyr template used to export replicate-quality data for the QC report.',
    tier: 'advanced',
    widget: 'file-or-url',
    visibleWhen: (s) => s.values['qc_report.skip'] !== true,
    group: 'QC report',
  },
  {
    path: 'batch_report.skip',
    section: 'qc-reporting',
    label: 'Skip batch report',
    help: 'Skip the separate batch-effect / covariate report. Defaults to true.',
    tier: 'common',
    widget: 'boolean',
    group: 'Batch report',
  },
  {
    path: 'batch_report.batch1',
    section: 'qc-reporting',
    label: 'Batch variable 1',
    help: 'Replicate-metadata key for the first batch level. Falls back to the project name when unset.',
    tier: 'advanced',
    widget: 'metadata-single',
    metadataSource: 'columns',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },
  {
    path: 'batch_report.batch2',
    section: 'qc-reporting',
    label: 'Batch variable 2',
    help: 'Replicate-metadata key for the second batch level.',
    tier: 'advanced',
    widget: 'metadata-single',
    metadataSource: 'columns',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },
  {
    path: 'batch_report.covariate_vars',
    section: 'qc-reporting',
    label: 'Covariate variables',
    help: 'Replicate-metadata keys used as covariates for batch correction.',
    tier: 'advanced',
    widget: 'metadata-multi',
    metadataSource: 'columns',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },
  {
    path: 'batch_report.control_key',
    section: 'qc-reporting',
    label: 'Control key',
    help: 'Replicate-metadata key indicating control replicates for CV-distribution plots.',
    tier: 'advanced',
    widget: 'metadata-single',
    metadataSource: 'columns',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },
  {
    path: 'batch_report.control_values',
    section: 'qc-reporting',
    label: 'Control values',
    help: 'Values of the control key marking a replicate as a control.',
    tier: 'advanced',
    widget: 'metadata-multi',
    metadataSource: 'control-values',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },
  {
    path: 'batch_report.plot_ext',
    section: 'qc-reporting',
    label: 'Standalone plot extension',
    help: 'File extension for standalone plots. Leave unset to skip standalone-plot output.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: (s) => s.values['batch_report.skip'] !== true,
    group: 'Batch report',
  },

  // =====================================================================
  // panorama
  // =====================================================================
  {
    path: 'panorama.upload',
    section: 'panorama',
    label: 'Upload to Panorama',
    help: 'Upload converted spectra, search outputs, FASTA, library, Skyline documents, and reports to PanoramaWeb at the end of the run.',
    tier: 'common',
    widget: 'boolean',
  },
  {
    path: 'panorama.upload_url',
    section: 'panorama',
    label: 'Panorama upload URL',
    help: 'WebDAV URL of the Panorama folder that will receive uploaded files.',
    tier: 'common',
    widget: 'text',
    requiredWhen: (s) => s.values['panorama.upload'] === true,
    placeholder: 'https://panoramaweb.org/_webdav/.../%40files/',
    visibleWhen: (s) => s.values['panorama.upload'] === true,
  },
  {
    path: 'panorama.import_skyline',
    section: 'panorama',
    label: 'Import Skyline into Panorama',
    help: 'After files upload, trigger Panorama to import the Skyline document into its internal database. Requires upload enabled and Skyline not skipped.',
    tier: 'advanced',
    widget: 'boolean',
    visibleWhen: (s) =>
      s.values['panorama.upload'] === true && s.values['skyline.skip'] !== true,
  },
  {
    path: 'email',
    section: 'panorama',
    label: 'Notification email',
    help: 'Email address to notify on workflow completion. Requires the executor to be configured for mail; leave blank to disable.',
    tier: 'advanced',
    widget: 'text',
    group: 'Notifications',
  },
  {
    // Only the on/off switch is a parameter. The webhook URL is a credential and is
    // deliberately not a field: the workflow reads it from a Nextflow secret, and the
    // generated config is uploaded to Panorama as-is.
    path: 'slack.enabled',
    section: 'panorama',
    label: 'Slack notifications',
    help: "Send a Slack message when the run starts and when it ends (success or failure). Needs a one-time setup on the computer that runs Nextflow: create a Slack incoming webhook, then run: nextflow secrets set SLACK_WEBHOOK_URL '<your webhook URL>'. Never put the webhook URL in this config. If the secret is missing or Slack cannot be reached, the run continues and logs a warning. Setup steps: https://nf-skyline-dia-ms.readthedocs.io/en/latest/how_to_install.html",
    tier: 'advanced',
    widget: 'boolean',
    group: 'Notifications',
  },

  // =====================================================================
  // execution
  // =====================================================================
  {
    path: 'result_dir',
    section: 'execution',
    label: 'Results directory',
    help: 'Where workflow results are written, relative to the Nextflow launch directory unless absolute.',
    tier: 'advanced',
    widget: 'text',
  },
  {
    path: 'report_dir',
    section: 'execution',
    label: 'Report directory',
    help: 'Where Nextflow timeline, report, and trace files are written.',
    tier: 'advanced',
    widget: 'text',
  },
  {
    path: 'max_cpus',
    section: 'execution',
    label: 'Maximum CPUs per task',
    help: 'Upper bound on CPUs any single task may request. Written into the generated standard profile (process.resourceLimits).',
    tier: 'advanced',
    widget: 'number',
    visibleWhen: noPreservedProfiles,
  },
  {
    path: 'max_memory',
    section: 'execution',
    label: 'Maximum memory per task',
    help: 'Upper bound on memory any single task may request. Nextflow memory-spec string, e.g. 12.GB or 250.GB. Written into the generated standard profile.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: noPreservedProfiles,
  },
  {
    path: 'max_time',
    section: 'execution',
    label: 'Maximum walltime per task',
    help: 'Upper bound on time any single task may request. Nextflow time-spec string, e.g. 240.h. Written into the generated standard profile.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: noPreservedProfiles,
  },
  {
    path: 'random_file_seed',
    section: 'execution',
    label: 'Random-file sampling seed',
    help: 'Seed for files_per_quant_batch / files_per_chrom_lib / carafe.pdc_n_files random sampling. Pin for reproducibility.',
    tier: 'advanced',
    widget: 'number',
  },
  {
    path: 'mzml_cache_directory',
    section: 'execution',
    label: 'mzML cache directory',
    help: 'Where msconvert-produced mzMLs are cached across runs. Written into the generated standard profile.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: noPreservedProfiles,
    // The schema default is an absolute path on the upstream author's cluster
    // (/data/mass_spec/...) — useless for a general user. Ship a sane relative
    // default in the generated profile instead.
    defaultOverride: 'mzml_cache',
  },
  {
    path: 'panorama_cache_directory',
    section: 'execution',
    label: 'Panorama download cache directory',
    help: 'Where downloaded Panorama files are cached across runs. Written into the generated standard profile.',
    tier: 'advanced',
    widget: 'text',
    visibleWhen: noPreservedProfiles,
    // Schema default is an upstream-cluster absolute path; ship a relative one.
    defaultOverride: 'raw_cache',
  },
];

// --- Indices --------------------------------------------------------------

export const paramMetadataByPath: Readonly<Record<string, ParamMeta>> = Object.freeze(
  paramMetadata.reduce<Record<string, ParamMeta>>((acc, meta) => {
    acc[meta.path] = meta;
    return acc;
  }, {}),
);

// The glob and the regex of each "file matching" field (a glob-regex-pair
// widget: affects[0] is the glob, affects[1] the regex). The workflow takes
// one of the two and its default glob is '*.raw', so a regex is written with
// `<glob> = null` beside it (emitConfig), and an upload reads that pair back.
export const GLOB_REGEX_PAIRS: readonly (readonly [string, string])[] = paramMetadata
  .filter((m) => m.widget === 'glob-regex-pair' && (m.affects?.length ?? 0) === 2)
  .map((m) => [m.affects![0]!, m.affects![1]!] as const);

export function getSchemaEntry(path: string): SchemaDerivedEntry | undefined {
  return schemaDerived[path];
}

// Resolves the effective default for UI presentation:
// 1. `meta.defaultOverride` if set (used when the upstream schema is out of
//    sync with the workflow's runtime config default).
// 2. `schemaDerived[meta.path].defaultValue` otherwise.
// Returns undefined if neither yields a value.
export function getEffectiveDefault(meta: ParamMeta): unknown {
  if (meta.defaultOverride !== undefined) return meta.defaultOverride;
  if (meta.virtual) return undefined;
  return schemaDerived[meta.path]?.defaultValue;
}

// The label, help and group of a field in the given state: the entry's own,
// or what its textWhen puts in their place (Osprey's reading of the carafe.*
// file parameters). Everything that shows or writes one of the three reads
// it here.
export function resolveText(
  meta: ParamMeta,
  state: FormState,
): {
  readonly label: string;
  readonly help: string;
  readonly group: string | undefined;
  readonly placeholder: string | undefined;
} {
  const other = meta.textWhen ? meta.textWhen(state) : null;
  return {
    label: other?.label ?? meta.label,
    help: other?.help ?? meta.help,
    group: other?.group ?? meta.group,
    placeholder: other?.placeholder ?? meta.placeholder,
  };
}

// Resolves whether a param is currently in always-emit mode given form state.
// Boolean flags answer directly; predicates are evaluated against the state.
export function isAlwaysEmit(meta: ParamMeta, state: FormState): boolean {
  const ae = meta.alwaysEmit;
  if (ae === true) return true;
  if (typeof ae === 'function') return ae(state);
  return false;
}
