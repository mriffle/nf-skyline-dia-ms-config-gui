import { describe, expect, it } from 'vitest';
import type { FormState, Mode } from '../../params/paramMetadata';
import { crossFieldRules } from '../crossFieldRules';
import { ospreyRules } from '../ospreyRules';
import { runValidation } from '../runValidation';

// Each rule mirrors a startup check of check_osprey_params() or
// check_osprey_training_params() in the workflow's main.nf. The cases follow
// the workflow's stub configs (test-resources/test-osprey-*.config) where one
// exists; the name of the config is in the test's title.

function makeState(
  values: Record<string, unknown> = {},
  mode: Mode = 'general',
  preservedOuterText?: string,
): FormState {
  const touched: Record<string, boolean> = {};
  for (const k of Object.keys(values)) touched[k] = true;
  return { mode, values, touched, preservedOuterText };
}

function check(id: string, values: Record<string, unknown>) {
  const rule = ospreyRules.find((r) => r.id === id);
  if (!rule) throw new Error(`unknown rule: ${id}`);
  return rule.check(makeState(values));
}

// The Osprey rules that fire, errors and warnings apart.
function firing(values: Record<string, unknown>, severity: 'error' | 'warning' = 'error'): string[] {
  const s = makeState(values);
  return ospreyRules.filter((r) => r.severity === severity && r.check(s) !== null).map((r) => r.id);
}

// Every error of the whole rule list, Osprey's or not.
function allErrors(values: Record<string, unknown>, mode: Mode = 'general'): string[] {
  const s = makeState(values, mode);
  return crossFieldRules.filter((r) => r.severity === 'error' && r.check(s) !== null).map((r) => r.id);
}

// What a file needs beside the engine, and the seed of the form that the QC
// report rule reads.
const INPUT = {
  quant_spectra_dir: { kind: 'single', path: '/data/raw' },
  'qc_report.report_format': ['html'],
};
const OSPREY = { ...INPUT, search_engine: 'osprey', fasta: '/db/human.fasta', use_carafe: false };
const TRAINING = {
  ...OSPREY,
  use_carafe: true,
  'carafe.source': 'file',
  'carafe.spectra_file': '/data/raw/sample_05.raw',
};
const LIBRARY = { ...OSPREY, spectral_library: '/lib/test.blib' };

describe('the rule list', () => {
  it('has unique ids, ten errors and four warnings', () => {
    expect(new Set(ospreyRules.map((r) => r.id)).size).toBe(ospreyRules.length);
    expect(ospreyRules.filter((r) => r.severity === 'error')).toHaveLength(10);
    expect(ospreyRules.filter((r) => r.severity === 'warning').map((r) => r.id)).toEqual([
      'osprey-instrument-assumed',
      'osprey-library-without-decoys',
      'osprey-memory-cap',
      'osprey-instrument-with-training',
    ]);
  });

  it('refuses nothing for the plain Osprey shapes (test-osprey, -training, -library, -params, -vendor-raw)', () => {
    expect(allErrors(OSPREY)).toEqual([]);
    expect(allErrors(TRAINING)).toEqual([]);
    expect(allErrors(LIBRARY)).toEqual([]);
    expect(
      allErrors({
        ...OSPREY,
        'osprey.library_params': '--clip_n_m --ms-instrument Astral --nce 25',
        'osprey.resolution': 'hram',
        'osprey.fragment_tolerance': 15,
        'osprey.fragment_unit': 'ppm',
        'osprey.run_fdr': 0.05,
        'osprey.experiment_fdr': 0.02,
        'osprey.protein_fdr': 0.05,
        'osprey.fdr_level': 'both',
        'osprey.shared_peptides': 'razor',
        'osprey.search_params': '--protein-boost off',
      }),
    ).toEqual([]);
    expect(allErrors({ ...OSPREY, use_vendor_raw: true, 'msconvert.do_demultiplex': false })).toEqual([]);
    expect(
      allErrors({
        ...TRAINING,
        'carafe.source': 'dir',
        'carafe.spectra_dir': '/data/train',
        'osprey.library_params': '--lf-top-n-frag 12',
        'osprey.training_params': '--tf rt --cor 0.9',
      }),
    ).toEqual([]);
  });

  it('is silent for the other engines, whatever the osprey.* values', () => {
    const bad = {
      'osprey.search_params': '--threads 4 nonsense',
      'osprey.library_params': '--device gpu',
      'osprey.training_params': '--miss-c 1',
      'osprey.fragment_tolerance': 20,
      chromatogram_library_spectra_dir: '/narrow',
    };
    for (const engine of ['diann', 'encyclopedia', 'cascadia', null]) {
      const s = makeState({ ...OSPREY, ...bad, search_engine: engine });
      expect(ospreyRules.filter((r) => r.check(s) !== null).map((r) => r.id), String(engine)).toEqual([]);
    }
  });

  it('checks nothing under msconvert_only, as the workflow', () => {
    const s = makeState({ ...OSPREY, msconvert_only: true, 'osprey.search_params': '--threads 4' });
    expect(ospreyRules.filter((r) => r.check(s) !== null)).toEqual([]);
  });

  it('reads the engine in either spelling', () => {
    expect(firing({ ...OSPREY, search_engine: 'Osprey', 'osprey.search_params': '--threads 4' })).toEqual([
      'osprey-search-params-options',
    ]);
  });
});

describe('osprey-search-params-options', () => {
  it('refuses an option the workflow passes itself (test-osprey-search-params-threads)', () => {
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--threads 4' });
    expect(issue?.message).toContain('--threads: the workflow passes it itself');
    expect(issue?.fields).toEqual(['osprey.search_params']);
  });

  it('names the field of an option that has one (test-osprey-search-params-threads)', () => {
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--run-fdr 0.05' });
    expect(issue?.message).toContain('--run-fdr');
    expect(issue?.fields).toEqual(['osprey.search_params', 'osprey.run_fdr']);
  });

  it('sends a prediction option to the library options (test-osprey-search-params-threads)', () => {
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--nce 25' });
    expect(issue?.message).toContain('--nce: put it in the Osprey library prediction options');
    expect(issue?.fields).toContain('osprey.library_params');
  });

  it('sends an option for the peptides to its own section (test-osprey-search-params-threads, test-digestion-osprey-search-option)', () => {
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--miss_c=2 --max-pep-charge 4' });
    expect(issue?.message).toContain('--miss-c, --max-pep-charge: use the Peptides and charges section');
    expect(issue?.fields).toEqual(['osprey.search_params', 'digestion.missed_cleavages', 'precursors.max_charge']);
  });

  it('sends a tuning option to the tuning options (test-osprey-search-params-threads)', () => {
    const issue = check('osprey-search-params-options', { ...TRAINING, 'osprey.search_params': '--cor 0.8' });
    expect(issue?.message).toContain('--cor: put it in the Osprey tuning options');
  });

  it('sends a modification option to the Modifications section (test-osprey-search-params-threads)', () => {
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--var-mod 2' });
    expect(issue?.message).toContain('--var-mod: use the Modifications section');
  });

  it('refuses --keep-scores-parquet (test-osprey-search-params-threads) and says what to use for --demux', () => {
    expect(firing({ ...OSPREY, 'osprey.search_params': '--keep-scores-parquet' })).toEqual([
      'osprey-search-params-options',
    ]);
    const issue = check('osprey-search-params-options', { ...OSPREY, 'osprey.search_params': '--demux' });
    expect(issue?.message).toContain('use msconvert');
  });

  it('reads --name=value and an underscore as Osprey does', () => {
    expect(firing({ ...OSPREY, 'osprey.search_params': '--run_fdr=0.05' })).toEqual(['osprey-search-params-options']);
  });

  it('allows --decoys-in-library and the search options without a field', () => {
    expect(firing({ ...LIBRARY, 'osprey.search_params': '--decoys-in-library --protein-boost off' })).toEqual([]);
  });
});

describe('osprey-library-params-options', () => {
  it('refuses the device (test-osprey-library-params-device)', () => {
    const issue = check('osprey-library-params-options', { ...OSPREY, 'osprey.library_params': '--nce 25 --device gpu' });
    expect(issue?.message).toContain('--device cannot be set in the Osprey library prediction options');
  });

  it('refuses a search option, a tuning option and --decoys-in-library', () => {
    for (const option of ['--run-fdr 0.05', '--cor 0.8', '--decoys-in-library']) {
      expect(firing({ ...OSPREY, 'osprey.library_params': `--nce 25 ${option}` }), option).toEqual([
        'osprey-library-params-options',
      ]);
    }
  });

  it('is checked with a library of the user\'s too: the workflow checks the string in every Osprey search', () => {
    expect(firing({ ...LIBRARY, 'osprey.library_params': '--device gpu' })).toEqual(['osprey-library-params-options']);
  });

  it('leaves the modification options to the rule of the Modifications section', () => {
    const values = { ...OSPREY, 'osprey.library_params': '--nce 25 --fix-mod 1 --var-mod 2,7,8,9 --max-var 2' };
    expect(firing(values)).toEqual([]);
    expect(allErrors(values)).toEqual(['osprey-library-params-modification-options']);
    // The same for the options of the Peptides and charges section.
    expect(allErrors({ ...OSPREY, 'osprey.library_params': '--enzyme 1' })).toEqual(['osprey-library-params-digestion-options']);
  });
});

describe('osprey-training-params-options', () => {
  it('refuses a prediction option (test-osprey-training-params-library-option)', () => {
    const issue = check('osprey-training-params-options', { ...TRAINING, 'osprey.training_params': '--cor 0.8 --nce 25 --miss-c 1' });
    expect(issue?.message).toContain('--nce, --miss-c cannot be set in the Osprey tuning options');
  });

  it('refuses a modification option, a search option and an input', () => {
    for (const option of ['--var-mod 2', '--run-fdr 0.05', '--training-input a.raw', '--decoys-in-library']) {
      expect(firing({ ...TRAINING, 'osprey.training_params': option }), option).toEqual([
        'osprey-training-params-options',
      ]);
    }
  });
});

describe('osprey-option-syntax', () => {
  it('refuses an option that is not known (test-osprey-search-params-unknown-option)', () => {
    const issue = check('osprey-option-syntax', { ...OSPREY, 'osprey.search_params': '--no-prefliter' });
    expect(issue?.message).toContain('Osprey search parameters: --no-prefliter is not an Osprey option');
    expect(issue?.fields).toEqual(['osprey.search_params']);
  });

  it('refuses a word that belongs to no option (test-osprey-library-params-stray-word)', () => {
    const issue = check('osprey-option-syntax', {
      ...OSPREY,
      'osprey.library_params': '--nce 25 lf-top-n-frag 10',
    });
    expect(issue?.message).toContain('Osprey library prediction options: lf-top-n-frag belongs to no option');
    expect(issue?.fields).toEqual(['osprey.library_params']);
  });

  it('reports each of the three strings that is wrong', () => {
    const issue = check('osprey-option-syntax', {
      ...TRAINING,
      'osprey.search_params': '--protein-boost',
      'osprey.library_params': '--enzime 1',
      'osprey.training_params': 'cor 0.8',
    });
    expect(issue?.fields).toEqual(['osprey.search_params', 'osprey.library_params', 'osprey.training_params']);
  });

  it('does not call a misplaced option unknown: one message for it, from the other rule', () => {
    expect(firing({ ...OSPREY, 'osprey.search_params': '--threads 4' })).toEqual(['osprey-search-params-options']);
    expect(firing({ ...OSPREY, 'osprey.library_params': '--device gpu' })).toEqual(['osprey-library-params-options']);
    expect(firing({ ...TRAINING, 'osprey.training_params': '--miss-c 1' })).toEqual(['osprey-training-params-options']);
  });

  it('accepts an emptied field: the workflow then uses its default', () => {
    expect(firing({ ...OSPREY, 'osprey.library_params': '', 'osprey.search_params': '' })).toEqual([]);
  });
});

describe('inputs Osprey cannot use', () => {
  it('refuses empirical-library spectra (test-osprey-chromatogram-library)', () => {
    expect(firing({ ...OSPREY, chromatogram_library_spectra_dir: '/data/narrow' })).toEqual(['osprey-no-empirical-library']);
    expect(firing({ ...OSPREY, chromatogram_library_spectra_dir: ['/a', '/b'] })).toEqual(['osprey-no-empirical-library']);
    expect(firing({ ...OSPREY, chromatogram_library_spectra_dir: '' })).toEqual([]);
  });

  it('refuses a library it does not read (test-osprey-library-dlib)', () => {
    for (const library of ['/l/test.dlib', '/l/test.elib', '/l/test.speclib', '/l/test.BLIB']) {
      expect(firing({ ...OSPREY, spectral_library: library }), library).toEqual(['osprey-library-format']);
    }
    for (const library of ['/l/test.blib', '/l/lib.tsv', '/l/lib.parquet']) {
      expect(firing({ ...OSPREY, spectral_library: library }), library).toEqual([]);
    }
  });

  it('refuses a FASTA Osprey predicts nothing from (test-osprey-fasta-name), unless a library is given', () => {
    expect(firing({ ...OSPREY, fasta: '/db/test.faa' })).toEqual(['osprey-fasta-name']);
    expect(firing({ ...OSPREY, fasta: '/db/test.fasta.gz' })).toEqual(['osprey-fasta-name']);
    expect(firing({ ...OSPREY, fasta: '/db/TEST.FA' })).toEqual([]);
    expect(firing({ ...LIBRARY, fasta: '/db/test.faa' })).toEqual([]);
  });

  it('wants the fragment tolerance and its unit together (test-osprey-fragment-tolerance-no-unit)', () => {
    const noUnit = check('osprey-fragment-tolerance-unit', { ...OSPREY, 'osprey.fragment_tolerance': 20 });
    expect(noUnit?.message).toContain('the unit is missing');
    expect(noUnit?.fields[0]).toBe('osprey.fragment_unit');
    const noTolerance = check('osprey-fragment-tolerance-unit', { ...OSPREY, 'osprey.fragment_unit': 'ppm' });
    expect(noTolerance?.message).toContain('the tolerance is missing');
    expect(firing({ ...OSPREY, 'osprey.fragment_tolerance': 20, 'osprey.fragment_unit': 'ppm' })).toEqual([]);
    // A field that was emptied again counts as not set.
    expect(firing({ ...OSPREY, 'osprey.fragment_tolerance': '', 'osprey.fragment_unit': undefined })).toEqual([]);
  });
});

describe('training files', () => {
  it('cannot be combined with a library of the user\'s (test-osprey-training-and-library)', () => {
    expect(firing({ ...TRAINING, spectral_library: '/lib/test.blib' })).toEqual(['osprey-training-and-library']);
  });

  it('must be .raw or .mzML (test-osprey-training-dzip)', () => {
    expect(firing({ ...TRAINING, 'carafe.spectra_file': '/d/test_bruker1.d.zip' })).toEqual(['osprey-training-file-type']);
    expect(firing({ ...TRAINING, 'carafe.spectra_file': '/d/a.mzML' })).toEqual([]);
    expect(firing({ ...TRAINING, 'carafe.spectra_file': '/d/a.mzml' })).toEqual(['osprey-training-file-type']);
  });

  it('are called training files when a glob and a regex are both set for their directory', () => {
    const s = makeState({
      ...TRAINING,
      'carafe.source': 'dir',
      'carafe.spectra_dir': '/data/train',
      'carafe.spectra_glob': '*.raw',
      'carafe.spectra_regex': 'x',
    });
    const issue = crossFieldRules.find((r) => r.id === 'glob-xor-regex-carafe')!.check(s);
    expect(issue?.message).toBe('Training file matching: set either a glob or a regex, not both.');
  });

  it('are asked for in their own words when the switch is on and nothing is chosen', () => {
    const s = makeState({ ...OSPREY, use_carafe: true });
    const issue = crossFieldRules.find((r) => r.id === 'carafe-source-required')!.check(s);
    expect(issue?.message).toContain('training files');
    const noFile = makeState({ ...OSPREY, use_carafe: true, 'carafe.source': 'file' });
    expect(crossFieldRules.find((r) => r.id === 'carafe-input-matches-source')!.check(noFile)?.message).toBe(
      'The Osprey training file is required.',
    );
  });
});

describe('what the other rules say about an Osprey run', () => {
  it('needs a FASTA, with a library of the user\'s too', () => {
    expect(allErrors({ ...LIBRARY, fasta: undefined })).toEqual(['fasta-required-when-searching']);
  });

  it('may have named batches, which EncyclopeDIA may not', () => {
    const batches = { kind: 'batch-map', entries: [{ name: 'Plate1', paths: ['/a'] }, { name: 'Plate2', paths: ['/b'] }] };
    expect(allErrors({ ...OSPREY, quant_spectra_dir: batches })).toEqual([]);
    expect(allErrors({ ...OSPREY, search_engine: 'encyclopedia', spectral_library: '/l.dlib', quant_spectra_dir: batches })).toContain(
      'batch-mode-engine',
    );
  });

  it('may read vendor RAW directly, but not with demultiplexing (test-vendor-raw-demultiplex)', () => {
    expect(allErrors({ ...OSPREY, use_vendor_raw: true, 'msconvert.do_demultiplex': true })).toEqual(['vendor-raw-demultiplex']);
  });

  it('is refused for a PDC study', () => {
    expect(allErrors({ ...OSPREY, 'pdc.study_id': 'PDC000504' }, 'pdc')).toContain(
      'pdc-forces-diann',
    );
  });

  it('does not check the strings of the Carafe step, which does not run (test-modifications-osprey)', () => {
    expect(
      allErrors({
        ...TRAINING,
        'diann.fasta_digest_params': "--cut 'K*,R*,!*P' --unimod4 --missed-cleavages 1",
        'carafe.cli_options': '-fixMod 1',
      }),
    ).toEqual([]);
  });

  it('takes the modifications Osprey can predict, and refuses the others (test-modifications-osprey and -unsupported, test-osprey-library)', () => {
    expect(
      allErrors({
        ...TRAINING,
        'modifications.variable': ['Oxidation@M', 'Phospho@STY', 'Gln->pyro-Glu@N-term:Q', 'Acetyl@K'],
        'modifications.max_variable': 2,
      }),
    ).toEqual([]);
    expect(allErrors({ ...OSPREY, 'modifications.variable': ['Oxidation@M', 'Methyl@K'] })).toEqual([
      'modifications-library-source',
    ]);
    expect(allErrors({ ...LIBRARY, 'modifications.variable': ['Methyl@K', 'Trimethyl@R'] })).toEqual([]);
  });

  it('refuses the shared options in the library string in either spelling (test-modifications-osprey-library-option-spelling)', () => {
    expect(
      allErrors({
        ...OSPREY,
        'osprey.library_params':
          '--enzyme=1 --miss_c 1 --min-length 8 --max_length=30 --min_pep_charge 2 --max-pep-charge 3 --fix_mod=1 --var-mod=2,7,8,9 --max_var 2',
      }),
    ).toEqual(['osprey-library-params-digestion-options', 'osprey-library-params-modification-options']);
  });
});

describe('the warnings', () => {
  it('osprey-instrument-assumed: no library, no training, and the string names neither', () => {
    expect(firing(OSPREY, 'warning')).toContain('osprey-instrument-assumed');
    const issue = check('osprey-instrument-assumed', { ...OSPREY, 'osprey.library_params': '--nce 25' });
    expect(issue?.message).toContain('an Orbitrap Eclipse,');
    expect(issue?.message).not.toContain('NCE 27');
    expect(
      check('osprey-instrument-assumed', { ...OSPREY, 'osprey.library_params': '--ms-instrument Astral --nce 25' }),
    ).toBeNull();
    expect(check('osprey-instrument-assumed', TRAINING)).toBeNull();
    expect(check('osprey-instrument-assumed', LIBRARY)).toBeNull();
  });

  it('osprey-library-without-decoys: a library and no --decoys-in-library', () => {
    expect(firing(LIBRARY, 'warning')).toContain('osprey-library-without-decoys');
    expect(check('osprey-library-without-decoys', { ...LIBRARY, 'osprey.search_params': '--decoys-in-library' })).toBeNull();
    expect(check('osprey-library-without-decoys', OSPREY)).toBeNull();
  });

  it('osprey-memory-cap: the cap of the generated profile, under 16 GB', () => {
    // Unset: the form writes the default cap, 12 GB.
    expect(check('osprey-memory-cap', OSPREY)?.message).toContain('12.GB');
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: '16.GB' })).toBeNull();
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: '64 GB' })).toBeNull();
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: '15999 MB' })).not.toBeNull();
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: '1.TB' })).toBeNull();
    // Not a memory string: the field's own business.
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: 'lots' })).toBeNull();
  });

  it('osprey-memory-cap reads an emptied field as the default the profile will have', () => {
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: '' })?.message).toContain('12.GB');
    expect(check('osprey-memory-cap', { ...OSPREY, max_memory: undefined })?.message).toContain('12.GB');
  });

  it('osprey-memory-cap is silent when an uploaded configuration brings its own profiles', () => {
    const rule = ospreyRules.find((r) => r.id === 'osprey-memory-cap')!;
    expect(rule.check(makeState(OSPREY, 'general', 'profiles {\n  standard { }\n}'))).toBeNull();
  });

  it('osprey-instrument-with-training: --nce or --ms-instrument beside training files', () => {
    const issue = check('osprey-instrument-with-training', { ...TRAINING, 'osprey.library_params': '--nce 25' });
    expect(issue?.message).toContain('--nce applies only to the library the training files are searched with');
    expect(issue?.message).toContain('Remove it');
    expect(check('osprey-instrument-with-training', TRAINING)).toBeNull();
    expect(check('osprey-instrument-with-training', { ...OSPREY, 'osprey.library_params': '--nce 25' })).toBeNull();
  });

  it('block nothing: a form with only warnings can be downloaded', () => {
    const report = runValidation(makeState(OSPREY));
    expect(report.isDownloadable).toBe(true);
  });
});
