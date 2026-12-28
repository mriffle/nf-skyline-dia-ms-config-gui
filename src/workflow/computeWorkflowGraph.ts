// Pure function: FormState -> WorkflowGraph.
//
// Mirrors the shape of emitConfig.ts (no React, no DOM, no store imports).
// Reads `state.values` directly — does NOT consult `state.touched`. The
// graph reflects the workflow that *would run* for the current values.
//
// Only nodes that will actually execute (or files that will actually be
// consumed/produced) appear in the graph. Conditional sub-processes are
// modeled granularly: msconvert only when RAW files are present and the
// engine doesn't ingest vendor RAW directly; unzip only when `.d.zip`
// is present; DIA-NN library prediction only when DIA-NN runs without
// a library and without Carafe; library conversions when applicable
// (a user's .blib or .dlib, and Carafe's library for EncyclopeDIA);
// DIA-NN tolerance calibration before each DIA-NN search whose mass
// accuracies and scan window are not all set.

import type { FormState } from '../params/paramMetadata';
import type { GraphEdge, GraphNode, WorkflowGraph } from './types';
import {
  emptyFacts,
  factsForQuantSpectra,
  factsFromPaths,
  type SpectraTypeFacts,
} from '../lib/spectraFormat';

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

const isNonEmptyString = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;

const lastSegment = (s: string): string => {
  const cleaned = s.replace(/[\\/]+$/, '');
  const slash = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return slash === -1 ? cleaned : cleaned.slice(slash + 1);
};

const basenameOf = (s: string): string => {
  const last = lastSegment(s);
  return last.length > 0 ? last : s;
};

const truncate = (s: string, max = 28): string =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

interface FileSlot {
  readonly filled: boolean;
  readonly label: string;
}

function summarizeQuantSpectra(value: unknown): FileSlot {
  if (value === null || typeof value !== 'object') {
    return { filled: false, label: '?' };
  }
  const v = value as { kind?: unknown; path?: unknown; paths?: unknown; entries?: unknown };
  if (v.kind === 'single' && isNonEmptyString(v.path)) {
    return { filled: true, label: truncate(basenameOf(v.path)) };
  }
  if (v.kind === 'list' && Array.isArray(v.paths)) {
    const paths = v.paths.filter((p): p is string => typeof p === 'string' && p.length > 0);
    if (paths.length === 0) return { filled: false, label: '?' };
    if (paths.length === 1) return { filled: true, label: truncate(basenameOf(paths[0]!)) };
    return { filled: true, label: `${paths.length} paths` };
  }
  if (v.kind === 'batch-map' && Array.isArray(v.entries)) {
    // A batch has a name and one or more paths ({ name, paths }).
    const valid = v.entries.filter((e) => {
      if (e === null || typeof e !== 'object') return false;
      const r = e as { name?: unknown; paths?: unknown };
      return isNonEmptyString(r.name) && Array.isArray(r.paths) && r.paths.some(isNonEmptyString);
    });
    if (valid.length === 0) return { filled: false, label: '?' };
    return { filled: true, label: `${valid.length} batch${valid.length === 1 ? '' : 'es'}` };
  }
  return { filled: false, label: '?' };
}

function summarizeStringPath(value: unknown): FileSlot {
  if (!isNonEmptyString(value)) return { filled: false, label: '?' };
  return { filled: true, label: truncate(basenameOf(value)) };
}

function summarizeStringList(value: unknown): FileSlot {
  if (Array.isArray(value)) {
    const items = value.filter((v): v is string => typeof v === 'string' && v.length > 0);
    if (items.length === 0) return { filled: false, label: '?' };
    if (items.length === 1) return { filled: true, label: truncate(basenameOf(items[0]!)) };
    return { filled: true, label: `${items.length} files` };
  }
  if (isNonEmptyString(value)) {
    return { filled: true, label: truncate(basenameOf(value)) };
  }
  return { filled: false, label: '?' };
}

// ---------------------------------------------------------------------------
// File-type detection — used to gate msconvert / unzip / library conversions
// ---------------------------------------------------------------------------

function quantSpectraFactsFor(state: FormState): SpectraTypeFacts {
  return factsForQuantSpectra(
    state.values['quant_spectra_dir'],
    state.values['quant_spectra_glob'],
  );
}

function factsForNarrowSpectra(state: FormState): SpectraTypeFacts {
  const v = state.values['chromatogram_library_spectra_dir'];
  const glob = state.values['chromatogram_library_spectra_glob'];
  if (Array.isArray(v)) {
    const paths = v.filter((p): p is string => typeof p === 'string' && p.length > 0);
    return factsFromPaths(paths, glob);
  }
  if (isNonEmptyString(v)) return factsFromPaths([v], glob);
  return emptyFacts();
}

// PDC files can be any of the three formats. The wizard / form's
// `quant_input_format` declaration disambiguates; absent that, fall back
// to vendor RAW (the most common case) but keep `uncertain` so downstream
// code knows we're guessing.
function factsFromInputFormat(state: FormState): SpectraTypeFacts {
  const fmt = state.values['quant_input_format'];
  if (fmt === 'mzml') {
    return { hasRaw: false, hasMzml: true, hasDzip: false, uncertain: false, empty: false };
  }
  if (fmt === 'dzip') {
    return { hasRaw: false, hasMzml: false, hasDzip: true, uncertain: false, empty: false };
  }
  if (fmt === 'raw') {
    return { hasRaw: true, hasMzml: false, hasDzip: false, uncertain: false, empty: false };
  }
  // Unknown format declared — assume raw (PDC's most common case) but
  // mark uncertain so msconvert/unzip gating treats it conservatively.
  return { hasRaw: true, hasMzml: false, hasDzip: false, uncertain: true, empty: false };
}

function factsForCarafeSpectra(state: FormState): SpectraTypeFacts {
  const source = state.values['carafe.source'];
  if (source === 'file') {
    const p = state.values['carafe.spectra_file'];
    if (isNonEmptyString(p)) return factsFromPaths([p], null);
    return emptyFacts();
  }
  if (source === 'dir') {
    const p = state.values['carafe.spectra_dir'];
    const glob = state.values['carafe.spectra_glob'];
    if (isNonEmptyString(p)) return factsFromPaths([p], glob);
    return emptyFacts();
  }
  if (source === 'pdc-files' || source === 'pdc-sample') {
    // PDC carafe input shares format with the main PDC study (the
    // workflow downloads whichever format the study has).
    return factsFromInputFormat(state);
  }
  return emptyFacts();
}

// ---------------------------------------------------------------------------
// Library extension detection
// ---------------------------------------------------------------------------

type LibraryExt = 'blib' | 'dlib' | 'tsv' | 'unknown';

function detectLibraryExt(value: unknown): LibraryExt {
  if (!isNonEmptyString(value)) return 'unknown';
  const lower = value.toLowerCase().trim();
  if (lower.endsWith('.blib')) return 'blib';
  if (lower.endsWith('.dlib')) return 'dlib';
  if (lower.endsWith('.tsv') || lower.endsWith('.tsv.gz')) return 'tsv';
  return 'unknown';
}

// ---------------------------------------------------------------------------
// Engine + flag predicates
// ---------------------------------------------------------------------------

type SearchEngine = 'diann' | 'encyclopedia' | 'cascadia' | 'osprey' | null;

function readSearchEngine(state: FormState): SearchEngine {
  const v = state.values['search_engine'];
  if (v === null) return null;
  if (typeof v !== 'string') return 'diann';
  const lower = v.toLowerCase();
  if (lower === 'diann') return 'diann';
  if (lower === 'encyclopedia') return 'encyclopedia';
  if (lower === 'cascadia') return 'cascadia';
  if (lower === 'osprey') return 'osprey';
  return 'diann';
}

const isMsconvertOnly = (s: FormState): boolean => s.values['msconvert_only'] === true;
const isCarafeEnabled = (s: FormState): boolean => s.values['use_carafe'] === true;

// A DIA-NN search is calibrated first unless all three of its tolerance
// parameters are set (workflow: subworkflows/diann/calibrate.nf).
const isNumberSet = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
const diannCalibrationNeeded = (s: FormState, paths: readonly string[]): boolean =>
  paths.some((p) => !isNumberSet(s.values[p]));
const DIANN_WIDE_TOLERANCES = ['diann.mass_acc', 'diann.mass_acc_ms1', 'diann.scan_window'];
const DIANN_NARROW_TOLERANCES = [
  'diann.chrom_lib_mass_acc',
  'diann.chrom_lib_mass_acc_ms1',
  'diann.chrom_lib_scan_window',
];
const isUseVendorRaw = (s: FormState): boolean => s.values['use_vendor_raw'] === true;
const isSkylineSkipped = (s: FormState): boolean => s.values['skyline.skip'] === true;
const isQcSkipped = (s: FormState): boolean => s.values['qc_report.skip'] === true;
const isBatchSkipped = (s: FormState): boolean => s.values['batch_report.skip'] === true;
const isPanoramaUpload = (s: FormState): boolean => s.values['panorama.upload'] === true;
const isSkylineMinimize = (s: FormState): boolean => s.values['skyline.minimize'] === true;
const hasReplicateMetadata = (s: FormState): boolean =>
  isNonEmptyString(s.values['replicate_metadata']);

// ---------------------------------------------------------------------------
// Graph construction
// ---------------------------------------------------------------------------

interface MutableGraph {
  readonly nodes: GraphNode[];
  readonly edges: GraphEdge[];
}

function addNode(g: MutableGraph, n: GraphNode): void {
  g.nodes.push(n);
}

function addEdge(g: MutableGraph, from: string, to: string): void {
  g.edges.push({ from, to });
}

// Whether a stream of spectra would trigger msconvert. RAW files go through
// msconvert unless use_vendor_raw is set. Uncertain inputs (directories
// without globs) conservatively assume RAW may be present.
function streamNeedsMsconvert(
  facts: SpectraTypeFacts,
  useVendorRaw: boolean,
  isCarafeStream: boolean,
): boolean {
  if (facts.empty) return false;
  const couldHaveRaw = facts.hasRaw || facts.uncertain;
  if (!couldHaveRaw) return false;
  // Carafe always needs mzML, regardless of use_vendor_raw.
  if (isCarafeStream) return true;
  // The workflow skips msconvert whenever use_vendor_raw is set, without
  // looking at the engine. Vendor RAW with EncyclopeDIA or Cascadia is
  // rejected at startup (the vendor-raw-engine rule), so only DIA-NN, Osprey
  // and no-search get this far.
  return !useVendorRaw;
}

function streamNeedsUnzip(facts: SpectraTypeFacts, engine: SearchEngine): boolean {
  if (facts.empty) return false;
  // EncyclopeDIA, Cascadia and Osprey reject .d.zip outright at validation; if
  // such files are present with those engines the workflow errors. We still
  // render the unzip node when DIA-NN or no-search is active.
  if (engine === 'encyclopedia' || engine === 'cascadia' || engine === 'osprey') return false;
  return facts.hasDzip; // uncertain doesn't trigger; .d.zip is conspicuous
}

export function computeWorkflowGraph(state: FormState): WorkflowGraph {
  const g: MutableGraph = { nodes: [], edges: [] };
  const engine = readSearchEngine(state);
  const msconvertOnly = isMsconvertOnly(state);
  // The switch "Generate a library with Carafe". With Osprey it names the
  // files Osprey tunes its own prediction models on, and the Carafe step does
  // not run: `carafe` is "the Carafe step runs" from here on.
  const carafeSwitch = isCarafeEnabled(state);
  const carafe = carafeSwitch && engine !== 'osprey';
  const useVendorRaw = isUseVendorRaw(state);
  const skylineSkip = isSkylineSkipped(state);
  const qcSkip = isQcSkipped(state);
  const batchSkip = isBatchSkipped(state);
  const panorama = isPanoramaUpload(state);
  const skylineMinimize = isSkylineMinimize(state);
  const isPdc = state.mode === 'pdc';

  // For msconvert-only mode the workflow short-circuits; we always show
  // msconvert in that mode (it's the whole point).
  const wideFacts = isPdc ? factsFromInputFormat(state) : quantSpectraFactsFor(state);
  const narrowFacts = factsForNarrowSpectra(state);
  const carafeFacts = factsForCarafeSpectra(state);

  // -----------------------------------------------------------------
  // Stage 0 — User-supplied input files
  // -----------------------------------------------------------------

  if (isPdc) {
    const studyId = state.values['pdc.study_id'];
    const filled = isNonEmptyString(studyId);
    addNode(g, {
      id: 'input.spectra',
      kind: 'input-file',
      label: filled ? truncate(String(studyId)) : '?',
      sublabel: 'PDC study',
      status: filled ? 'active' : 'required-missing',
      stage: 0,
      formPath: 'pdc.study_id',
    });
  } else {
    const summary = summarizeQuantSpectra(state.values['quant_spectra_dir']);
    addNode(g, {
      id: 'input.spectra',
      kind: 'input-file',
      label: summary.filled ? summary.label : '?',
      sublabel: 'Spectra files',
      status: summary.filled ? 'active' : 'required-missing',
      stage: 0,
      formPath: 'quant_spectra_dir',
    });
  }

  const fastaRelevant = !msconvertOnly && engine !== 'cascadia';
  if (fastaRelevant) {
    const slot = summarizeStringPath(state.values['fasta']);
    addNode(g, {
      id: 'input.fasta',
      kind: 'input-file',
      label: slot.filled ? slot.label : '?',
      sublabel: 'FASTA database',
      status: slot.filled ? 'active' : 'required-missing',
      stage: 0,
      formPath: 'fasta',
    });
  }

  const librarySlot = summarizeStringPath(state.values['spectral_library']);
  const libraryRelevant = !msconvertOnly && engine !== 'cascadia' && !carafe;
  const libraryRequired = engine === 'encyclopedia' || engine === null;
  // Osprey tunes its prediction on the training files: the switch is on, and
  // no library is given (with one nothing is predicted, and the form refuses
  // the two together).
  const ospreyTraining =
    engine === 'osprey' && carafeSwitch && !librarySlot.filled && !msconvertOnly;
  if (libraryRelevant && (librarySlot.filled || libraryRequired)) {
    addNode(g, {
      id: 'input.library',
      kind: 'input-file',
      label: librarySlot.filled ? librarySlot.label : '?',
      sublabel: 'Spectral library',
      status: librarySlot.filled ? 'active' : 'required-missing',
      stage: 0,
      formPath: 'spectral_library',
    });
  }

  if (!isPdc && !msconvertOnly && !skylineSkip && hasReplicateMetadata(state)) {
    const slot = summarizeStringPath(state.values['replicate_metadata']);
    addNode(g, {
      id: 'input.replicate-metadata',
      kind: 'input-file',
      label: slot.label,
      sublabel: 'Replicate metadata',
      status: 'active',
      stage: 0,
      formPath: 'replicate_metadata',
    });
  }

  if (!skylineSkip && !msconvertOnly) {
    const slot = summarizeStringPath(state.values['skyline.template_file']);
    addNode(g, {
      id: 'input.skyline-template',
      kind: 'input-file',
      label: slot.filled ? slot.label : 'Default template',
      sublabel: 'Skyline template',
      status: 'active',
      stage: 0,
      formPath: 'skyline.template_file',
    });
  }

  // The form stores a list (string-list widget); a bare string is accepted too.
  const skyrSlot = summarizeStringList(state.values['skyline.skyr_file']);
  const skyrFilled = skyrSlot.filled;
  if (!skylineSkip && !msconvertOnly && skyrFilled) {
    addNode(g, {
      id: 'input.skyr',
      kind: 'input-file',
      label: skyrSlot.label,
      sublabel: 'Skyline reports',
      status: 'active',
      stage: 0,
      formPath: 'skyline.skyr_file',
    });
  }

  if ((carafe || ospreyTraining) && !msconvertOnly) {
    const source = state.values['carafe.source'];
    let slot: FileSlot = { filled: false, label: '?' };
    // Prefer the specific source-value field when source is set; fall back
    // to the source-selector field so the node is always clickable.
    let formPath: string = 'carafe.source';
    if (source === 'file') {
      slot = summarizeStringPath(state.values['carafe.spectra_file']);
      formPath = 'carafe.spectra_file';
    } else if (source === 'dir') {
      slot = summarizeStringPath(state.values['carafe.spectra_dir']);
      formPath = 'carafe.spectra_dir';
    } else if (source === 'pdc-files') {
      slot = summarizeStringList(state.values['carafe.pdc_files']);
      formPath = 'carafe.pdc_files';
    } else if (source === 'pdc-sample') {
      const n = state.values['carafe.pdc_n_files'];
      const filled = typeof n === 'number' && Number.isFinite(n) && n > 0;
      slot = { filled, label: filled ? `${n} PDC files` : '?' };
      formPath = 'carafe.pdc_n_files';
    }
    addNode(g, {
      id: 'input.carafe-spectra',
      kind: 'input-file',
      label: slot.filled ? slot.label : '?',
      sublabel: ospreyTraining ? 'Training files' : 'Carafe input',
      status: slot.filled ? 'active' : 'required-missing',
      stage: 0,
      formPath,
    });
  }

  const narrow = state.values['chromatogram_library_spectra_dir'];
  const narrowRelevant =
    !msconvertOnly && (engine === 'encyclopedia' || engine === 'diann');
  const narrowSet = isNonEmptyString(narrow) || (Array.isArray(narrow) && narrow.length > 0);
  if (narrowRelevant && narrowSet) {
    const slot = summarizeStringPath(narrow);
    addNode(g, {
      id: 'input.narrow',
      kind: 'input-file',
      label: slot.filled ? slot.label : truncate(String(narrow)),
      sublabel: 'Empirical-library spectra',
      status: 'active',
      stage: 0,
      formPath: 'chromatogram_library_spectra_dir',
    });
  }

  // -----------------------------------------------------------------
  // Stage 1 — Spectra preparation (conditional)
  // -----------------------------------------------------------------

  // For msconvert-only mode the user has explicitly opted in to running
  // msconvert; render it unconditionally so the graph reflects the mode.
  // Otherwise gate on what file types are present.
  const wideNeedsMsconvert =
    msconvertOnly || streamNeedsMsconvert(wideFacts, useVendorRaw, false);
  const wideNeedsUnzip = msconvertOnly
    ? wideFacts.hasDzip
    : streamNeedsUnzip(wideFacts, engine);
  const narrowNeedsMsconvert =
    narrowRelevant && narrowSet && streamNeedsMsconvert(narrowFacts, useVendorRaw, false);
  const narrowNeedsUnzip =
    narrowRelevant && narrowSet && streamNeedsUnzip(narrowFacts, engine);
  // Osprey reads a .raw training file itself with use_vendor_raw, as it does
  // the files to be quantified; Carafe always needs mzML. Osprey takes no
  // Bruker data, so its training files are never unzipped.
  const carafeNeedsMsconvert =
    (carafe && !msconvertOnly && streamNeedsMsconvert(carafeFacts, useVendorRaw, true)) ||
    (ospreyTraining && streamNeedsMsconvert(carafeFacts, useVendorRaw, false));
  const carafeNeedsUnzip = carafe && !msconvertOnly && carafeFacts.hasDzip;

  const anyNeedsMsconvert = wideNeedsMsconvert || narrowNeedsMsconvert || carafeNeedsMsconvert;
  const anyNeedsUnzip = wideNeedsUnzip || narrowNeedsUnzip || carafeNeedsUnzip;
  const widePreparedExists = wideNeedsMsconvert || wideNeedsUnzip;
  const narrowPreparedExists = narrowNeedsMsconvert || narrowNeedsUnzip;
  const carafePreparedExists = carafeNeedsMsconvert || carafeNeedsUnzip;

  if (anyNeedsUnzip) {
    addNode(g, {
      id: 'process.unzip',
      kind: 'process',
      label: 'Extract Bruker',
      sublabel: '.d.zip → .d',
      status: 'active',
      stage: 1,
    });
  }
  if (anyNeedsMsconvert) {
    addNode(g, {
      id: 'process.msconvert',
      kind: 'process',
      label: 'Convert to mzML',
      sublabel: 'msconvert',
      status: 'active',
      stage: 1,
    });
  }

  // Prepared-spectra outputs only exist when at least one prep step ran on
  // the corresponding stream. For each stream, downstream processes consume
  // the prepared output if it exists, else the raw input directly.
  if (widePreparedExists) {
    addNode(g, {
      id: 'output.wide-prepared',
      kind: 'output-file',
      label: 'Prepared spectra',
      sublabel: '.mzML',
      status: 'active',
      stage: 2,
    });
    if (wideNeedsUnzip) {
      addEdge(g, 'input.spectra', 'process.unzip');
      addEdge(g, 'process.unzip', 'output.wide-prepared');
    }
    if (wideNeedsMsconvert) {
      addEdge(g, 'input.spectra', 'process.msconvert');
      addEdge(g, 'process.msconvert', 'output.wide-prepared');
    }
  }
  if (narrowPreparedExists) {
    addNode(g, {
      id: 'output.narrow-prepared',
      kind: 'output-file',
      label: 'Prepared empirical',
      sublabel: '.mzML',
      status: 'active',
      stage: 2,
    });
    if (narrowNeedsUnzip) {
      addEdge(g, 'input.narrow', 'process.unzip');
      addEdge(g, 'process.unzip', 'output.narrow-prepared');
    }
    if (narrowNeedsMsconvert) {
      addEdge(g, 'input.narrow', 'process.msconvert');
      addEdge(g, 'process.msconvert', 'output.narrow-prepared');
    }
  }
  if (carafePreparedExists) {
    addNode(g, {
      id: 'output.carafe-prepared',
      kind: 'output-file',
      label: ospreyTraining ? 'Prepared training' : 'Prepared Carafe',
      sublabel: '.mzML',
      status: 'active',
      stage: 2,
    });
    if (carafeNeedsUnzip) {
      addEdge(g, 'input.carafe-spectra', 'process.unzip');
      addEdge(g, 'process.unzip', 'output.carafe-prepared');
    }
    if (carafeNeedsMsconvert) {
      addEdge(g, 'input.carafe-spectra', 'process.msconvert');
      addEdge(g, 'process.msconvert', 'output.carafe-prepared');
    }
  }

  // Resolve "where wide spectra come from for downstream consumers".
  const wideSpectraSource = widePreparedExists ? 'output.wide-prepared' : 'input.spectra';
  const narrowSpectraSource = narrowPreparedExists
    ? 'output.narrow-prepared'
    : narrowSet
      ? 'input.narrow'
      : null;
  const carafeSpectraSource = carafePreparedExists
    ? 'output.carafe-prepared'
    : carafe || ospreyTraining
      ? 'input.carafe-spectra'
      : null;

  // -----------------------------------------------------------------
  // msconvert-only short-circuit — no search/skyline/etc.
  // -----------------------------------------------------------------

  if (msconvertOnly) {
    if (panorama) {
      addNode(g, {
        id: 'process.panorama-upload',
        kind: 'process',
        label: 'Panorama upload',
        status: 'active',
        stage: 3,
      });
      addEdge(g, wideSpectraSource, 'process.panorama-upload');
    }
    return { nodes: g.nodes, edges: filterDanglingEdges(g.nodes, g.edges) };
  }

  // -----------------------------------------------------------------
  // Stage 3 — Library preparation
  // -----------------------------------------------------------------

  // Track which node provides the library that gets fed to wide-window
  // search (or to the narrow-window sub-search if narrow runs first).
  let libraryForSearch: string | null = null;

  if (carafe) {
    addNode(g, {
      id: 'process.carafe',
      kind: 'process',
      label: 'Generate library',
      sublabel: 'Carafe',
      status: 'active',
      stage: 3,
    });
    if (carafeSpectraSource) addEdge(g, carafeSpectraSource, 'process.carafe');
    if (fastaRelevant) addEdge(g, 'input.fasta', 'process.carafe');

    addNode(g, {
      id: 'output.carafe-library',
      kind: 'output-file',
      label: 'Generated library',
      sublabel: '.tsv',
      status: 'active',
      stage: 4,
    });
    addEdge(g, 'process.carafe', 'output.carafe-library');
    libraryForSearch = 'output.carafe-library';

    // DIA-NN reads Carafe's library as it is. EncyclopeDIA cannot: the library
    // Carafe writes for it is a table, which the workflow converts to a .dlib
    // first (ENCYCLOPEDIA_CARAFE_TSV_TO_DLIB), using the FASTA.
    if (engine === 'encyclopedia') {
      addNode(g, {
        id: 'process.carafe-to-dlib',
        kind: 'process',
        label: 'Convert library → .dlib',
        sublabel: 'EncyclopeDIA',
        status: 'active',
        stage: 4.3,
      });
      addEdge(g, 'output.carafe-library', 'process.carafe-to-dlib');
      if (fastaRelevant) addEdge(g, 'input.fasta', 'process.carafe-to-dlib');

      addNode(g, {
        id: 'output.carafe-dlib',
        kind: 'output-file',
        label: 'Converted library',
        sublabel: '.dlib',
        status: 'active',
        stage: 4.6,
      });
      addEdge(g, 'process.carafe-to-dlib', 'output.carafe-dlib');
      libraryForSearch = 'output.carafe-dlib';
    }
  } else if (engine === 'diann' && !librarySlot.filled) {
    // DIA-NN predicts a library from the FASTA when none is supplied.
    addNode(g, {
      id: 'process.diann-build-lib',
      kind: 'process',
      label: 'Predict library',
      sublabel: 'DIA-NN',
      status: 'active',
      stage: 3,
    });
    addEdge(g, 'input.fasta', 'process.diann-build-lib');

    addNode(g, {
      id: 'output.predicted-library',
      kind: 'output-file',
      label: 'Predicted library',
      sublabel: '.tsv',
      status: 'active',
      stage: 4,
    });
    addEdge(g, 'process.diann-build-lib', 'output.predicted-library');
    libraryForSearch = 'output.predicted-library';
  } else if (engine === 'osprey' && !librarySlot.filled) {
    // Osprey predicts a library from the FASTA when none is supplied
    // (OSPREY_PREDICT_LIBRARY). With training files it first predicts a
    // library to search them with and tunes its models on what it finds
    // there (OSPREY_PREDICT_TRAINING_LIBRARY, OSPREY_TUNE_MODEL), then
    // predicts with the tuned models. The Carafe step does not run.
    if (ospreyTraining) {
      addNode(g, {
        id: 'process.osprey-training-library',
        kind: 'process',
        label: 'Predict training library',
        sublabel: 'Osprey',
        status: 'active',
        stage: 3,
      });
      addEdge(g, 'input.fasta', 'process.osprey-training-library');

      addNode(g, {
        id: 'process.osprey-tune',
        kind: 'process',
        label: 'Tune prediction models',
        sublabel: 'Osprey',
        status: 'active',
        stage: 3.3,
      });
      addEdge(g, 'process.osprey-training-library', 'process.osprey-tune');
      if (carafeSpectraSource) addEdge(g, carafeSpectraSource, 'process.osprey-tune');

      addNode(g, {
        id: 'output.osprey-model',
        kind: 'output-file',
        label: 'Tuned models',
        sublabel: 'osprey.model.zip',
        status: 'active',
        stage: 3.6,
      });
      addEdge(g, 'process.osprey-tune', 'output.osprey-model');
    }

    addNode(g, {
      id: 'process.osprey-predict',
      kind: 'process',
      label: 'Predict library',
      sublabel: 'Osprey',
      status: 'active',
      stage: ospreyTraining ? 3.8 : 3,
    });
    addEdge(g, 'input.fasta', 'process.osprey-predict');
    if (ospreyTraining) addEdge(g, 'output.osprey-model', 'process.osprey-predict');

    addNode(g, {
      id: 'output.predicted-library',
      kind: 'output-file',
      label: 'Predicted library',
      sublabel: '.blib',
      status: 'active',
      stage: 4,
    });
    addEdge(g, 'process.osprey-predict', 'output.predicted-library');
    libraryForSearch = 'output.predicted-library';
  } else if (libraryRelevant && librarySlot.filled) {
    // User library — may need format conversion before it reaches the engine.
    // Osprey reads a .blib, a .tsv and a .parquet itself: no conversion.
    const ext = detectLibraryExt(state.values['spectral_library']);
    if (ext === 'blib' && (engine === 'diann' || engine === 'encyclopedia')) {
      addNode(g, {
        id: 'process.blib-to-dlib',
        kind: 'process',
        label: 'Convert .blib → .dlib',
        sublabel: 'EncyclopeDIA',
        status: 'active',
        stage: 3,
      });
      addEdge(g, 'input.library', 'process.blib-to-dlib');
      addEdge(g, 'input.fasta', 'process.blib-to-dlib');

      addNode(g, {
        id: 'output.converted-dlib',
        kind: 'output-file',
        label: 'Converted library',
        sublabel: '.dlib',
        status: 'active',
        stage: 4,
      });
      addEdge(g, 'process.blib-to-dlib', 'output.converted-dlib');
      libraryForSearch = 'output.converted-dlib';
    } else {
      libraryForSearch = 'input.library';
    }

    // DIA-NN can't read .dlib directly — convert to TSV if we ended up with
    // a .dlib (either user-supplied or just-converted from .blib).
    if (engine === 'diann') {
      const endsAsDlib =
        ext === 'dlib' || libraryForSearch === 'output.converted-dlib';
      if (endsAsDlib) {
        addNode(g, {
          id: 'process.dlib-to-tsv',
          kind: 'process',
          label: 'Convert .dlib → TSV',
          sublabel: 'EncyclopeDIA',
          status: 'active',
          stage: 3,
        });
        addEdge(g, libraryForSearch ?? 'input.library', 'process.dlib-to-tsv');

        addNode(g, {
          id: 'output.tsv-library',
          kind: 'output-file',
          label: 'TSV library',
          sublabel: 'DIA-NN',
          status: 'active',
          stage: 4,
        });
        addEdge(g, 'process.dlib-to-tsv', 'output.tsv-library');
        libraryForSearch = 'output.tsv-library';
      }
    }
  } else if (libraryRelevant) {
    // Library is required but not filled — the input.library node already
    // shows the red "?" — feed it to search to flag the missing-input edge.
    libraryForSearch = 'input.library';
  }

  // -----------------------------------------------------------------
  // Stage 5 — Empirical-library build (optional)
  // -----------------------------------------------------------------

  // When empirical-library spectra (narrow-window GPF, pooled samples, or a
  // subset of the quant files) are configured and the engine supports them,
  // a pre-search runs that produces an empirical library used for the wide
  // search.
  let wideSearchLibrary = libraryForSearch;
  if (narrowSet && narrowSpectraSource) {
    if (engine === 'encyclopedia') {
      addNode(g, {
        id: 'process.narrow-elib',
        kind: 'process',
        label: 'Build empirical library',
        sublabel: 'EncyclopeDIA',
        status: 'active',
        stage: 5,
      });
      addEdge(g, narrowSpectraSource, 'process.narrow-elib');
      addEdge(g, 'input.fasta', 'process.narrow-elib');
      if (libraryForSearch) addEdge(g, libraryForSearch, 'process.narrow-elib');

      addNode(g, {
        id: 'output.chrom-library',
        kind: 'output-file',
        label: 'Empirical library',
        sublabel: '.elib',
        status: 'active',
        stage: 6,
      });
      addEdge(g, 'process.narrow-elib', 'output.chrom-library');
      wideSearchLibrary = 'output.chrom-library';
    } else if (engine === 'diann') {
      addNode(g, {
        id: 'process.diann-narrow',
        kind: 'process',
        label: 'Build empirical library',
        sublabel: 'DIA-NN (subset search)',
        status: 'active',
        stage: 5,
      });
      addEdge(g, narrowSpectraSource, 'process.diann-narrow');
      addEdge(g, 'input.fasta', 'process.diann-narrow');
      if (libraryForSearch) addEdge(g, libraryForSearch, 'process.diann-narrow');

      // The narrow-window search is calibrated on its own files, against the
      // library it searches, unless all three diann.chrom_lib_* values are set.
      // A half stage puts the node on a row of its own above the search.
      if (diannCalibrationNeeded(state, DIANN_NARROW_TOLERANCES)) {
        addNode(g, {
          id: 'process.diann-narrow-calibrate',
          kind: 'process',
          label: 'Calibrate tolerances',
          sublabel: 'DIA-NN (subset search)',
          status: 'active',
          stage: 4.5,
        });
        addEdge(g, narrowSpectraSource, 'process.diann-narrow-calibrate');
        if (libraryForSearch) addEdge(g, libraryForSearch, 'process.diann-narrow-calibrate');
        addEdge(g, 'process.diann-narrow-calibrate', 'process.diann-narrow');
      }

      addNode(g, {
        id: 'output.narrow-library',
        kind: 'output-file',
        label: 'Empirical library',
        sublabel: '.tsv',
        status: 'active',
        stage: 6,
      });
      addEdge(g, 'process.diann-narrow', 'output.narrow-library');
      wideSearchLibrary = 'output.narrow-library';
    }
  }

  // -----------------------------------------------------------------
  // Stage 7 — Wide-window search (only the selected one)
  // -----------------------------------------------------------------

  const searchStage = 7;
  const searchOutputStage = 8;

  if (engine === 'diann') {
    addNode(g, {
      id: 'process.diann',
      kind: 'process',
      label: 'DIA-NN search',
      status: 'active',
      stage: searchStage,
    });
    addEdge(g, wideSpectraSource, 'process.diann');
    addEdge(g, 'input.fasta', 'process.diann');
    if (wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.diann');

    // Calibration of the main search, against the library it searches (the
    // empirical library when there is one), unless all three values are set.
    if (diannCalibrationNeeded(state, DIANN_WIDE_TOLERANCES)) {
      addNode(g, {
        id: 'process.diann-calibrate',
        kind: 'process',
        label: 'Calibrate tolerances',
        sublabel: 'DIA-NN',
        status: 'active',
        stage: 6.5,
      });
      addEdge(g, wideSpectraSource, 'process.diann-calibrate');
      if (wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.diann-calibrate');
      addEdge(g, 'process.diann-calibrate', 'process.diann');
    }

    addNode(g, {
      id: 'output.diann-results',
      kind: 'output-file',
      label: 'Search results',
      sublabel: 'DIA-NN',
      status: 'active',
      stage: searchOutputStage,
    });
    addEdge(g, 'process.diann', 'output.diann-results');
  } else if (engine === 'encyclopedia') {
    addNode(g, {
      id: 'process.encyclopedia',
      kind: 'process',
      label: 'EncyclopeDIA search',
      status: 'active',
      stage: searchStage,
    });
    addEdge(g, wideSpectraSource, 'process.encyclopedia');
    addEdge(g, 'input.fasta', 'process.encyclopedia');
    if (wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.encyclopedia');

    addNode(g, {
      id: 'output.encyclopedia-results',
      kind: 'output-file',
      label: 'Search results',
      sublabel: 'EncyclopeDIA',
      status: 'active',
      stage: searchOutputStage,
    });
    addEdge(g, 'process.encyclopedia', 'output.encyclopedia-results');
  } else if (engine === 'cascadia') {
    addNode(g, {
      id: 'process.cascadia',
      kind: 'process',
      label: 'Cascadia search',
      status: 'active',
      stage: searchStage,
    });
    addEdge(g, wideSpectraSource, 'process.cascadia');

    addNode(g, {
      id: 'output.cascadia-results',
      kind: 'output-file',
      label: 'Search results',
      sublabel: 'Cascadia',
      status: 'active',
      stage: searchOutputStage,
    });
    addEdge(g, 'process.cascadia', 'output.cascadia-results');

    addNode(g, {
      id: 'output.cascadia-fasta',
      kind: 'output-file',
      label: 'Generated FASTA',
      sublabel: 'Cascadia',
      status: 'active',
      stage: searchOutputStage,
    });
    addEdge(g, 'process.cascadia', 'output.cascadia-fasta');
  } else if (engine === 'osprey') {
    // One node for the four steps the workflow splits Osprey's search into
    // (scoring and re-scoring per file, and the two FDR steps). They are
    // given the MS files and the library, not the FASTA. The result is
    // osprey.blib, which Skyline imports.
    addNode(g, {
      id: 'process.osprey',
      kind: 'process',
      label: 'Osprey search',
      status: 'active',
      stage: searchStage,
    });
    addEdge(g, wideSpectraSource, 'process.osprey');
    if (wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.osprey');

    addNode(g, {
      id: 'output.osprey-results',
      kind: 'output-file',
      label: 'Search results',
      sublabel: 'Osprey',
      status: 'active',
      stage: searchOutputStage,
    });
    addEdge(g, 'process.osprey', 'output.osprey-results');
  } else {
    addNode(g, {
      id: 'process.no-search',
      kind: 'process',
      label: '(no search)',
      sublabel: 'library passthrough',
      status: 'active',
      stage: searchStage,
    });
    if (wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.no-search');
  }

  // -----------------------------------------------------------------
  // Stage 9 — Skyline document
  // -----------------------------------------------------------------

  if (!skylineSkip) {
    addNode(g, {
      id: 'process.skyline',
      kind: 'process',
      label: 'Build Skyline doc',
      status: 'active',
      stage: 9,
    });
    addEdge(g, wideSpectraSource, 'process.skyline');
    if (engine === 'cascadia') {
      addEdge(g, 'output.cascadia-fasta', 'process.skyline');
    } else if (fastaRelevant) {
      addEdge(g, 'input.fasta', 'process.skyline');
    }
    if (engine === 'diann') addEdge(g, 'output.diann-results', 'process.skyline');
    else if (engine === 'encyclopedia') addEdge(g, 'output.encyclopedia-results', 'process.skyline');
    else if (engine === 'cascadia') addEdge(g, 'output.cascadia-results', 'process.skyline');
    else if (engine === 'osprey') addEdge(g, 'output.osprey-results', 'process.skyline');
    else if (engine === null && wideSearchLibrary) addEdge(g, wideSearchLibrary, 'process.skyline');
    addEdge(g, 'input.skyline-template', 'process.skyline');

    let skylineDoc = 'output.skyline-doc';
    addNode(g, {
      id: 'output.skyline-doc',
      kind: 'output-file',
      label: 'Skyline document',
      sublabel: '.sky.zip',
      status: 'active',
      stage: 10,
    });
    addEdge(g, 'process.skyline', 'output.skyline-doc');

    // Annotate — only when metadata is available (general mode + replicate
    // metadata, OR PDC mode which provides annotations from study metadata).
    if (hasReplicateMetadata(state) || isPdc) {
      addNode(g, {
        id: 'process.skyline-annotate',
        kind: 'process',
        label: 'Annotate doc',
        sublabel: 'metadata',
        status: 'active',
        stage: 11,
      });
      addEdge(g, skylineDoc, 'process.skyline-annotate');
      if (!isPdc) addEdge(g, 'input.replicate-metadata', 'process.skyline-annotate');

      addNode(g, {
        id: 'output.skyline-annotated',
        kind: 'output-file',
        label: 'Annotated doc',
        sublabel: '.sky.zip',
        status: 'active',
        stage: 12,
      });
      addEdge(g, 'process.skyline-annotate', 'output.skyline-annotated');
      skylineDoc = 'output.skyline-annotated';
    }

    // Minimize — gated on params.skyline.minimize (default false).
    if (skylineMinimize) {
      addNode(g, {
        id: 'process.skyline-minimize',
        kind: 'process',
        label: 'Minimize doc',
        status: 'active',
        stage: 13,
      });
      addEdge(g, skylineDoc, 'process.skyline-minimize');

      addNode(g, {
        id: 'output.skyline-minimized',
        kind: 'output-file',
        label: 'Minimized doc',
        sublabel: '.sky.zip',
        status: 'active',
        stage: 14,
      });
      addEdge(g, 'process.skyline-minimize', 'output.skyline-minimized');
      skylineDoc = 'output.skyline-minimized';
    }

    // -----------------------------------------------------------------
    // Stage 15 — Reporting (parallel siblings)
    // -----------------------------------------------------------------

    // The quantity tables: written whenever a document is made, whatever the QC
    // and batch report settings (workflow processes SKYLINE_EXPORT_QUANT_REPORT
    // and WRITE_QUANT_TABLES, one node here).
    addNode(g, {
      id: 'process.quant-tables',
      kind: 'process',
      label: 'Quantity tables',
      status: 'active',
      stage: 15,
    });
    addEdge(g, skylineDoc, 'process.quant-tables');
    addNode(g, {
      id: 'output.quant-tables',
      kind: 'output-file',
      label: 'Quantities',
      sublabel: 'TSV',
      status: 'active',
      stage: 16,
    });
    addEdge(g, 'process.quant-tables', 'output.quant-tables');

    if (skyrFilled) {
      addNode(g, {
        id: 'process.skyline-reports',
        kind: 'process',
        label: 'Skyline reports',
        status: 'active',
        stage: 15,
      });
      addEdge(g, skylineDoc, 'process.skyline-reports');
      addEdge(g, 'input.skyr', 'process.skyline-reports');
      addNode(g, {
        id: 'output.skyline-reports',
        kind: 'output-file',
        label: 'Reports',
        sublabel: 'TSV',
        status: 'active',
        stage: 16,
      });
      addEdge(g, 'process.skyline-reports', 'output.skyline-reports');
    }

    if (!qcSkip) {
      addNode(g, {
        id: 'process.qc-report',
        kind: 'process',
        label: 'QC report',
        status: 'active',
        stage: 15,
      });
      addEdge(g, skylineDoc, 'process.qc-report');
      addNode(g, {
        id: 'output.qc-report',
        kind: 'output-file',
        label: 'QC report',
        sublabel: 'HTML/PDF',
        status: 'active',
        stage: 16,
      });
      addEdge(g, 'process.qc-report', 'output.qc-report');
    }

    if (!batchSkip) {
      addNode(g, {
        id: 'process.batch-report',
        kind: 'process',
        label: 'Batch report',
        status: 'active',
        stage: 15,
      });
      addEdge(g, skylineDoc, 'process.batch-report');
      addNode(g, {
        id: 'output.batch-report',
        kind: 'output-file',
        label: 'Batch report',
        sublabel: 'HTML',
        status: 'active',
        stage: 16,
      });
      addEdge(g, 'process.batch-report', 'output.batch-report');
    }
  }

  // -----------------------------------------------------------------
  // Stage 17 — Panorama upload
  // -----------------------------------------------------------------

  if (panorama) {
    addNode(g, {
      id: 'process.panorama-upload',
      kind: 'process',
      label: 'Panorama upload',
      status: 'active',
      stage: 17,
    });
    addEdge(g, wideSpectraSource, 'process.panorama-upload');
    if (engine === 'diann') addEdge(g, 'output.diann-results', 'process.panorama-upload');
    if (engine === 'encyclopedia') addEdge(g, 'output.encyclopedia-results', 'process.panorama-upload');
    if (engine === 'cascadia') {
      addEdge(g, 'output.cascadia-results', 'process.panorama-upload');
      addEdge(g, 'output.cascadia-fasta', 'process.panorama-upload');
    }
    if (engine === 'osprey') {
      // The result, and when Osprey predicted, the predicted library and the
      // tuned models. (An edge to a node that is not there is dropped.)
      addEdge(g, 'output.osprey-results', 'process.panorama-upload');
      addEdge(g, 'output.predicted-library', 'process.panorama-upload');
      addEdge(g, 'output.osprey-model', 'process.panorama-upload');
    }
    if (carafe) addEdge(g, 'output.carafe-library', 'process.panorama-upload');
    if (!skylineSkip) addEdge(g, 'output.skyline-doc', 'process.panorama-upload');
    // The quantity tables are uploaded with the document. The QC and batch
    // reports are not, so they have no edge here.
    if (!skylineSkip) addEdge(g, 'output.quant-tables', 'process.panorama-upload');
  }

  return { nodes: g.nodes, edges: filterDanglingEdges(g.nodes, g.edges) };
}

function filterDanglingEdges(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): GraphEdge[] {
  const ids = new Set(nodes.map((n) => n.id));
  return edges.filter((e) => ids.has(e.from) && ids.has(e.to));
}
