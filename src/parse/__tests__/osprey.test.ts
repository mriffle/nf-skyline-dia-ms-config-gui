import { describe, expect, it } from 'vitest';
import { emitConfig } from '../../emit/emitConfig';
import type { FormState } from '../../params/paramMetadata';
import { createDefaultState } from '../../state/formState';
import { runValidation } from '../../validation/runValidation';
import { runLoadPipeline } from '../loadPipeline';

// Osprey configurations as a user would write them by hand, after the
// workflow's own stub configs (test-resources/test-osprey-*.config; the name
// is in each test's title). Loaded, checked, written, and loaded again.

const OPTIONS = { version: '1.0.0-test', timestamp: new Date('2026-01-15T12:00:00.000Z') };

// The state the form has after the file was loaded: the store puts what was
// loaded over its own seeds (loadFromConfig).
function load(text: string) {
  const outcome = runLoadPipeline(text);
  if (outcome.kind !== 'ok') throw new Error(`not loaded: ${outcome.kind}`);
  const { state, report } = outcome.mapped;
  return { report, state: { ...state, values: { ...createDefaultState().values, ...state.values } } };
}

// The params block of a written file. The profile after it is the form's own
// on the first write and a preserved block once that file is loaded again.
const paramsBlock = (written: string): string => written.slice(0, written.indexOf('\n}\n'));

function errors(state: FormState): string[] {
  return runValidation(state)
    .crossFieldIssues.filter((i) => i.severity === 'error')
    .map((i) => i.ruleId);
}

// Load, write, load again: the second state must be the first.
function roundTrip(text: string): { state: FormState; written: string } {
  const first = load(text);
  const written = emitConfig(first.state, OPTIONS);
  const second = load(written);
  expect(second.report.issues).toEqual([]);
  expect(paramsBlock(emitConfig(second.state, OPTIONS))).toBe(paramsBlock(written));
  return { state: first.state, written };
}

const HEAD = `
    search_engine = 'osprey'
    quant_spectra_dir = '/data/wide-window'
    quant_spectra_glob = '*.raw'
    fasta = '/data/test.fasta'
`;

describe('an Osprey configuration written by hand', () => {
  it('test-osprey: the engine and a FASTA', () => {
    const { state, written } = roundTrip(`params {${HEAD}}`);
    expect(state.values['search_engine']).toBe('osprey');
    expect(state.values['use_carafe']).toBe(false);
    expect(errors(state)).toEqual([]);
    expect(written).toContain("search_engine = 'osprey'");
  });

  it('test-osprey-params: every osprey.* parameter', () => {
    const { state, written } = roundTrip(`params {${HEAD}
    osprey.library_params = '--enzyme 1 --miss-c 2 --ms-instrument Astral --nce 25'
    osprey.resolution = 'hram'
    osprey.fragment_tolerance = 15
    osprey.fragment_unit = 'ppm'
    osprey.run_fdr = 0.05
    osprey.experiment_fdr = 0.02
    osprey.protein_fdr = 0.05
    osprey.fdr_level = 'both'
    osprey.shared_peptides = 'razor'
    osprey.search_params = '--protein-boost off'
}`);
    expect(errors(state)).toEqual([]);
    expect(written).toContain("library_params = '--enzyme 1 --miss-c 2 --ms-instrument Astral --nce 25'");
    expect(written).toContain('fragment_tolerance = 15');
    expect(written).toContain("shared_peptides = 'razor'");
    expect(written).toContain("search_params = '--protein-boost off'");
  });

  it('test-osprey-training-files: training files in two directories, with a regex', () => {
    const { state, written } = roundTrip(`params {${HEAD}
    carafe.spectra_dir = ['/data/wide-window', '/data/narrow-window']
    carafe.spectra_regex = '^test_(wide3|narrow1)\\\\.raw$'
    osprey.library_params = '--enzyme 1 --miss-c 2'
    osprey.training_params = '--tf rt --cor 0.9'
    osprey.run_fdr = 0.05
}`);
    expect(state.values['use_carafe']).toBe(true);
    expect(state.values['carafe.source']).toBe('dir');
    expect(written).toContain("training_params = '--tf rt --cor 0.9'");
    expect(written).toContain('// Training files directory');
  });

  it('test-osprey-training-gpu and -vendor-raw: a training file, the GPU, vendor RAW', () => {
    const { state, written } = roundTrip(`params {${HEAD}
    carafe.spectra_file = '/data/narrow-window/test_narrow1.raw'
    carafe.use_gpu = true
    use_vendor_raw = true
    msconvert.do_demultiplex = false
}`);
    expect(errors(state)).toEqual([]);
    expect(state.values['carafe.source']).toBe('file');
    expect(written).toContain('use_gpu = true');
    expect(written).toContain('use_vendor_raw = true');
  });

  it('test-osprey-library: a library of the user\'s', () => {
    const { state } = roundTrip(`params {${HEAD}
    spectral_library = '/data/test.blib'
}`);
    expect(errors(state)).toEqual([]);
    expect(runValidation(state).crossFieldIssues.map((i) => i.ruleId)).toContain('osprey-library-without-decoys');
  });

  it('test-osprey-panorama-upload: named batches', () => {
    const { state } = roundTrip(`params {
    search_engine = 'osprey'
    quant_spectra_dir = ['Plate1': '/data/mzml-window', 'Plate2': '/data/wide-window']
    fasta = '/data/test.fasta'
}`);
    expect(errors(state)).toEqual([]);
  });
});

describe('a file of the form itself, loaded again', () => {
  it('test-osprey-gpu: the GPU without training files stays without training files', () => {
    const { state, written } = roundTrip(`params {${HEAD}
    carafe.use_gpu = true
}`);
    expect(state.values['use_carafe']).toBe(false);
    expect(errors(state)).toEqual([]);
    expect(written).toContain('carafe.use_gpu = true');
  });

  it('keeps the capital spelling of the engine that the schema allows', () => {
    const { state, written } = roundTrip(`params {${HEAD.replace("'osprey'", "'Osprey'")}}`);
    expect(errors(state)).toEqual([]);
    expect(written).toContain("search_engine = 'Osprey'");
  });
});

describe('an Osprey option string that a file sets to nothing', () => {
  // '' asks for Osprey's own defaults, not the workflow's. The form reads an
  // empty field as "not set" and writes no line, so it says so at the load.
  it('is said at the upload, for the two strings whose default is not empty', () => {
    const mapped = load(`params {${HEAD}
    osprey.library_params = ''
    osprey.training_params = ''
    osprey.search_params = ''
}`);
    expect(mapped.report.issues).toEqual([
      { kind: 'osprey-empty-option-string', paths: ['osprey.library_params', 'osprey.training_params'] },
    ]);
    const written = emitConfig(mapped.state, OPTIONS);
    expect(written).not.toContain('library_params');
    expect(written).not.toContain('training_params');
  });

  it('is not said of a string that holds options', () => {
    const mapped = load(`params {${HEAD}    osprey.library_params = '--enzyme 1'\n}`);
    expect(mapped.report.issues).toEqual([]);
  });
});

describe('a value the schema refuses', () => {
  it('an FDR of 0 and a negative tolerance are field errors, and the form cannot be downloaded', () => {
    const { state } = load(`params {${HEAD}
    osprey.run_fdr = 0
    osprey.fragment_tolerance = -5
    osprey.fragment_unit = 'ppm'
}`);
    const report = runValidation(state);
    expect(Object.keys(report.fieldErrors).sort()).toEqual(['osprey.fragment_tolerance', 'osprey.run_fdr']);
    expect(report.isDownloadable).toBe(false);
  });
});

describe('an Osprey configuration the workflow stops', () => {
  const refused: ReadonlyArray<readonly [string, string, string]> = [
    ['test-osprey-search-params-threads', "osprey.search_params = '--threads 4'", 'osprey-search-params-options'],
    ['test-osprey-search-params-unknown-option', "osprey.search_params = '--no-prefliter'", 'osprey-option-syntax'],
    ['test-osprey-library-params-device', "osprey.library_params = '--enzyme 1 --device gpu'", 'osprey-library-params-options'],
    ['test-osprey-library-params-stray-word', "osprey.library_params = '--enzyme 1 --miss-c 1 max-length 25'", 'osprey-option-syntax'],
    ['test-osprey-fragment-tolerance-no-unit', 'osprey.fragment_tolerance = 20', 'osprey-fragment-tolerance-unit'],
    ['test-osprey-chromatogram-library', "chromatogram_library_spectra_dir = '/data/narrow-window'", 'osprey-no-empirical-library'],
    ['test-osprey-library-dlib', "spectral_library = '/data/test.dlib'", 'osprey-library-format'],
    [
      'test-modifications-osprey-library-option-spelling',
      "osprey.library_params = '--enzyme 1 --miss-c 1 --fix_mod=1 --var-mod=2,7,8,9 --max_var 2'",
      'osprey-library-params-modification-options',
    ],
    ['test-modifications-osprey-unsupported', "modifications.variable = ['Oxidation@M', 'Methyl@K']", 'modifications-library-source'],
  ];
  for (const [name, line, rule] of refused) {
    it(`${name}: loaded, and refused by ${rule}`, () => {
      const { state } = load(`params {${HEAD}    ${line}\n}`);
      expect(errors(state)).toEqual([rule]);
    });
  }

  it('test-osprey-fasta-name: a FASTA Osprey predicts nothing from', () => {
    const { state } = load(`params {${HEAD.replace('test.fasta', 'test.faa')}}`);
    expect(errors(state)).toEqual(['osprey-fasta-name']);
  });

  it('test-osprey-training-and-library: training files beside a library', () => {
    const { state } = load(`params {${HEAD}
    carafe.spectra_dir = '/data/wide-window'
    carafe.spectra_glob = 'test_wide2.raw'
    spectral_library = '/data/test.blib'
}`);
    expect(errors(state)).toEqual(['osprey-training-and-library']);
  });

  it('test-osprey-training-dzip: a Bruker training file', () => {
    const { state } = load(`params {${HEAD}
    carafe.spectra_file = '/data/dzip-window/test_bruker1.d.zip'
}`);
    expect(errors(state)).toEqual(['osprey-training-file-type']);
  });
});

describe('test-osprey-training-carafe-options: a parameter of the Carafe step in an Osprey configuration', () => {
  const text = `params {${HEAD}
    carafe.spectra_dir = '/data/wide-window'
    carafe.spectra_glob = 'test_wide2.raw'
    carafe.cli_options = '-cor 0.9'
    carafe.carafe_fasta = '/data/other.fasta'
}`;

  it('is said at the upload, and the new file is without it', () => {
    const mapped = load(text);
    expect(mapped.report.issues).toEqual([
      { kind: 'osprey-carafe-unused', paths: ['carafe.carafe_fasta', 'carafe.cli_options'] },
    ]);
    // Nothing blocks: what the workflow would stop on is not written.
    expect(errors(mapped.state)).toEqual([]);
    const written = emitConfig(mapped.state, OPTIONS);
    expect(written).not.toContain('cli_options');
    expect(written).not.toContain('carafe_fasta');
    expect(written).toContain("spectra_dir = '/data/wide-window'");
  });

  it('is not said of the default option string, or with another engine', () => {
    const withDiann = load(text.replace("'osprey'", "'diann'"));
    expect(withDiann.report.issues.map((i) => i.kind)).not.toContain('osprey-carafe-unused');
    const plain = load(`params {${HEAD}    carafe.spectra_file = '/data/a.raw'\n}`);
    expect(plain.report.issues).toEqual([]);
  });
});
