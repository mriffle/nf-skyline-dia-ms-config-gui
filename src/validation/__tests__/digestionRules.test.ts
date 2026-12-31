import { describe, expect, it } from 'vitest';
import type { FormState } from '../../params/paramMetadata';
import { DIGESTION_OPTIONS } from '../../params/digestion';
import { createDefaultState } from '../../state/formState';
import { digestionRules } from '../digestionRules';
import { runValidation } from '../runValidation';

// Each rule mirrors a startup check of the workflow: check_digestion() in
// modules/digestion.nf and check_shared_options_in_strings() in
// modules/modifications.nf. The names in brackets are its stub configs.

function makeState(values: Record<string, unknown> = {}): FormState {
  const touched: Record<string, boolean> = {};
  for (const k of Object.keys(values)) touched[k] = true;
  return { mode: 'general', values: { ...createDefaultState().values, ...values }, touched };
}
const firing = (values: Record<string, unknown>): string[] =>
  digestionRules.filter((r) => r.check(makeState(values)) !== null).map((r) => r.id);
const check = (id: string, values: Record<string, unknown>) => digestionRules.find((r) => r.id === id)!.check(makeState(values));

const DIANN = { search_engine: 'diann', use_carafe: false };
const LIBRARY = { ...DIANN, spectral_library: '/lib.tsv' };
const CARAFE = { use_carafe: true, 'carafe.source': 'file', 'carafe.spectra_file': '/train.mzML' };
const OSPREY = { search_engine: 'osprey', use_carafe: false };
const CASCADIA = { search_engine: 'cascadia', use_carafe: false };
const ENCYCLOPEDIA = { search_engine: 'encyclopedia', use_carafe: false, spectral_library: '/l.dlib' };
const NO_SEARCH = { search_engine: null, use_carafe: false, spectral_library: '/l.blib' };

describe('the rule list', () => {
  it('has unique ids; two are warnings', () => {
    expect(new Set(digestionRules.map((r) => r.id)).size).toBe(digestionRules.length);
    expect(digestionRules.filter((r) => r.severity === 'warning').map((r) => r.id)).toEqual([
      'first-methionine-not-in-skyline',
      'digestion-lengths-no-effect',
    ]);
  });

  it('is silent for the defaults of every engine and library source', () => {
    for (const run of [DIANN, LIBRARY, { ...DIANN, ...CARAFE }, { search_engine: 'encyclopedia', ...CARAFE }, OSPREY,
      { ...OSPREY, ...CARAFE }, { ...OSPREY, spectral_library: '/l.blib' }, CASCADIA, ENCYCLOPEDIA, NO_SEARCH, {}]) {
      expect(firing(run), JSON.stringify(run)).toEqual([]);
    }
  });

  it('checks nothing under msconvert_only, as the workflow', () => {
    expect(
      firing({
        ...DIANN,
        msconvert_only: true,
        'digestion.min_length': 20,
        'digestion.max_length': 9,
        'diann.fasta_digest_params': "--cut 'K*' --semi --met-excision",
      }),
    ).toEqual([]);
  });
});

describe('the ranges (test-digestion-values)', () => {
  it('refuses a lowest value above its highest', () => {
    const length = check('digestion-length-range', { 'digestion.min_length': 20, 'digestion.max_length': 9 });
    expect(length).toEqual({
      message: 'The shortest peptide (20) cannot be above the longest (9).',
      fields: ['digestion.min_length', 'digestion.max_length'],
    });
    const charge = check('precursors-charge-range', { 'precursors.min_charge': 4, 'precursors.max_charge': 2 });
    expect(charge?.fields).toEqual(['precursors.min_charge', 'precursors.max_charge']);
  });

  it('takes one value for both ends, and reads an emptied field as its default', () => {
    expect(firing({ 'digestion.min_length': 12, 'digestion.max_length': 12, 'precursors.min_charge': 3 })).toEqual([]);
    expect(firing({ 'digestion.min_length': 31, 'digestion.max_length': undefined })).toEqual(['digestion-length-range']);
  });
});

describe('what the fields themselves refuse (test-digestion-schema)', () => {
  it('a value outside the limits, a fraction, and an enzyme that is not in the list', () => {
    const report = runValidation(
      makeState({
        ...DIANN,
        'digestion.enzyme': 'pepsin',
        'digestion.missed_cleavages': 6,
        'digestion.min_length': 6,
        'digestion.max_length': 51,
        'precursors.min_charge': 0,
        'precursors.max_charge': 2.5,
      }),
    );
    expect(Object.keys(report.fieldErrors).sort()).toEqual([
      'digestion.enzyme', 'digestion.max_length', 'digestion.min_length', 'digestion.missed_cleavages',
      'precursors.max_charge', 'precursors.min_charge',
    ]);
  });
});

describe('the options in the option strings', () => {
  const STRINGS = [
    ['diann-fasta-digest-digestion-options', 'diann.fasta_digest_params', 'DIA-NN', DIANN],
    ['diann-search-params-digestion-options', 'diann.search_params', 'DIA-NN', DIANN],
    ['carafe-cli-digestion-options', 'carafe.cli_options', 'Carafe', { ...DIANN, ...CARAFE }],
    ['osprey-library-params-digestion-options', 'osprey.library_params', 'Osprey', OSPREY],
    ['encyclopedia-quant-digestion-options', 'encyclopedia.quant.params', 'EncyclopeDIA', ENCYCLOPEDIA],
    ['encyclopedia-chromatogram-digestion-options', 'encyclopedia.chromatogram.params', 'EncyclopeDIA', ENCYCLOPEDIA],
  ] as const;

  it.each(STRINGS)('%s refuses each option and names its field', (id, path, program, run) => {
    for (const [option, field] of Object.entries(DIGESTION_OPTIONS[program])) {
      const issue = check(id, { ...run, [path]: `--other 1 ${option} 2` });
      expect(issue?.fields, option).toEqual([path, field]);
      expect(issue?.message).toContain('should be made again');
      // A whole word only.
      expect(firing({ ...run, [path]: `${option}x 2` }), option).toEqual([]);
    }
  });

  it('reads the spellings Carafe and Osprey take (test-modifications-carafe-cli-option, -osprey-library-option-spelling)', () => {
    for (const text of ['-miss_c=1', '--miss_c 1', '--miss_c=1']) {
      expect(firing({ ...DIANN, ...CARAFE, 'carafe.cli_options': text }), text).toEqual(['carafe-cli-digestion-options']);
    }
    for (const text of ['--miss_c 1', '--miss-c=1', '--miss_c=1']) {
      expect(firing({ ...OSPREY, 'osprey.library_params': text }), text).toEqual(['osprey-library-params-digestion-options']);
    }
  });

  it('checks a string only when the run has its program', () => {
    const digest = { 'diann.fasta_digest_params': "--cut 'K*'" };
    expect(firing({ ...LIBRARY, ...digest })).toEqual(['diann-fasta-digest-digestion-options']);
    // Every Osprey search, also one of a library of the user's.
    expect(firing({ ...OSPREY, spectral_library: '/l.blib', 'osprey.library_params': '--enzyme 1' })).toEqual(['osprey-library-params-digestion-options']);
    expect(firing({ search_engine: 'encyclopedia', ...CARAFE, ...digest })).toEqual(['diann-fasta-digest-digestion-options']);
    expect(firing({ ...ENCYCLOPEDIA, ...digest })).toEqual([]);
    expect(firing({ ...OSPREY, ...CARAFE, ...digest, 'carafe.cli_options': '-enzyme 1' })).toEqual([]);
    expect(firing({ ...DIANN, 'carafe.cli_options': '-enzyme 1', 'osprey.library_params': '--enzyme 1' })).toEqual([]);
    expect(firing({ ...OSPREY, 'encyclopedia.quant.params': '-enzyme Lys-C', 'diann.search_params': '--cut K*' })).toEqual([]);
  });
});

describe('an option that makes peptides Skyline does not', () => {
  const REFUSED = [
    [DIANN, 'diann.fasta_digest_params', '--semi'],
    [{ ...DIANN, ...CARAFE }, 'carafe.cli_options', '--I2L'],
    [OSPREY, 'osprey.library_params', '--i2l'],
  ] as const;

  it.each(REFUSED)('is refused when a document is made (test-digestion-values, -carafe-isoleucine, -osprey-isoleucine) %#', (run, path, option) => {
    expect(firing({ ...run, [path]: option })).toEqual(['library-option-not-in-skyline']);
    // test-modifications-skyline-skip
    expect(firing({ ...run, [path]: option, 'skyline.skip': true })).toEqual([]);
  });

  it('is not refused where that program does not make the library (test-modifications-carafe, test-osprey-library)', () => {
    expect(firing({ ...DIANN, ...CARAFE, 'diann.fasta_digest_params': '--semi' })).toEqual([]);
    expect(firing({ ...LIBRARY, 'diann.fasta_digest_params': '--semi' })).toEqual([]);
    expect(firing({ ...OSPREY, spectral_library: '/l.blib', 'osprey.library_params': '--i2l' })).toEqual([]);
  });

  it('is a warning for the first methionine', () => {
    for (const [run, path, option] of [
      [DIANN, 'diann.fasta_digest_params', '--met-excision'],
      [{ ...DIANN, ...CARAFE }, 'carafe.cli_options', '-clip_n_m'],
      [OSPREY, 'osprey.library_params', '--clip_n_m'],
    ] as const) {
      expect(firing({ ...run, [path]: option })).toEqual(['first-methionine-not-in-skyline']);
      expect(firing({ ...run, [path]: option, 'skyline.skip': true })).toEqual([]);
    }
  });
});

describe('digestion-lengths-no-effect', () => {
  const LONG = { 'digestion.max_length': 40 };
  it('warns where nothing is predicted (test-cascadia, test-modifications-diann-library)', () => {
    for (const run of [LIBRARY, CASCADIA, ENCYCLOPEDIA, NO_SEARCH, { ...OSPREY, spectral_library: '/l.blib' }]) {
      expect(firing({ ...run, ...LONG }), JSON.stringify(run)).toEqual(['digestion-lengths-no-effect']);
    }
    expect(check('digestion-lengths-no-effect', { ...LIBRARY, ...LONG })?.message).toContain('the spectral library is yours');
    expect(check('digestion-lengths-no-effect', { ...CASCADIA, ...LONG })?.message).toContain('Cascadia decides by itself');
    for (const run of [DIANN, { ...DIANN, ...CARAFE }, OSPREY]) expect(firing({ ...run, ...LONG })).toEqual([]);
  });

  it('says nothing with a template of the user\'s, which may apply its lengths (test-template-applies-lengths)', () => {
    expect(firing({ ...LIBRARY, ...LONG, 'skyline.template_file': '/t.sky.zip' })).toEqual([]);
  });
});
