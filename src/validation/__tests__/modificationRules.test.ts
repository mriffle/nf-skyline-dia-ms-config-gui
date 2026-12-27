import { describe, expect, it } from 'vitest';
import type { FormState, Mode } from '../../params/paramMetadata';
import { MODIFICATION_TABLE, carafeInputWritten, librarySourceOf } from '../../params/modifications';
import { FIXED_QUESTION_KEY } from '../../params/legacyModifications';
import { modificationRules } from '../modificationRules';
import { runValidation } from '../runValidation';

// Each rule mirrors a startup check of the workflow's modules/modifications.nf.
// The cases below follow the workflow's negative stub configs
// (test-resources/test-modifications-*.config) where one exists.

function makeState(values: Record<string, unknown> = {}, mode: Mode = 'general'): FormState {
  const touched: Record<string, boolean> = {};
  for (const k of Object.keys(values)) touched[k] = true;
  return { mode, values, touched };
}

function check(id: string, values: Record<string, unknown>, mode: Mode = 'general') {
  const rule = modificationRules.find((r) => r.id === id);
  if (!rule) throw new Error(`unknown rule: ${id}`);
  return rule.check(makeState(values, mode));
}

// Every modification rule that fires for a state.
function firing(values: Record<string, unknown>, mode: Mode = 'general'): string[] {
  const s = makeState(values, mode);
  return modificationRules.filter((r) => r.check(s) !== null).map((r) => r.id);
}

const DIANN = { search_engine: 'diann', use_carafe: false };
const DIANN_LIBRARY = { ...DIANN, spectral_library: '/lib.tsv' };
const CARAFE = { use_carafe: true, 'carafe.source': 'file', 'carafe.spectra_file': '/train.mzML' };
const DIANN_2 = { 'images.diann': 'my/diann:2.3.0' };

describe('the rule list', () => {
  it('has unique ids; all are errors but the one warning', () => {
    expect(new Set(modificationRules.map((r) => r.id)).size).toBe(modificationRules.length);
    expect(modificationRules.filter((r) => r.severity !== 'error').map((r) => r.id)).toEqual([
      'diann-site-scoring-needs-diann-2',
    ]);
  });

  it('is silent for the defaults of every engine and library source', () => {
    expect(firing(DIANN)).toEqual([]);
    expect(firing(DIANN_LIBRARY)).toEqual([]);
    expect(firing({ search_engine: 'diann', ...CARAFE })).toEqual([]);
    expect(firing({ search_engine: 'encyclopedia', ...CARAFE })).toEqual([]);
    expect(firing({ search_engine: 'encyclopedia', use_carafe: false, spectral_library: '/l.dlib' })).toEqual([]);
    expect(firing({ search_engine: 'cascadia', use_carafe: false })).toEqual([]);
    expect(firing({ search_engine: null, use_carafe: false, spectral_library: '/l.blib' })).toEqual([]);
    // A state with nothing in it: the file names DIA-NN.
    expect(firing({})).toEqual([]);
  });

  it('checks nothing under msconvert_only, as the workflow', () => {
    expect(
      firing({
        ...DIANN,
        msconvert_only: true,
        'modifications.fixed': ['Oxidation@M'],
        'modifications.variable': ['Sulfo@Y', 'Oxidation@M', 'Acetyl@K', 'Trimethyl@K'],
        'diann.fasta_digest_params': '--unimod4',
        'diann.search_params': '--var-mod x',
        [FIXED_QUESTION_KEY]: 'x',
      }),
    ).toEqual([]);
  });
});

describe('rule: modifications-entries-known', () => {
  const id = 'modifications-entries-known';
  it('fires on an entry that is not in the table, naming its list', () => {
    const r = check(id, { ...DIANN, 'modifications.variable': ['Oxidation@M', 'Sulfo@Y'] });
    expect(r).not.toBeNull();
    expect(r!.message).toContain('Sulfo');
    expect(r!.fields).toEqual(['modifications.variable']);
    expect(check(id, { ...DIANN, 'modifications.fixed': ['Carbamidomethyl@X'] })!.fields).toEqual([
      'modifications.fixed',
    ]);
    // Accepted by the schema's pattern, refused by the workflow's table.
    expect(check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@N-term'] })).not.toBeNull();
  });
  it('is silent for entries of the table, however they are written', () => {
    expect(check(id, { ...DIANN, 'modifications.variable': ['Phospho@YS', 'GlyGly@K'] })).toBeNull();
  });
});

describe('rule: modifications-fixed-supported', () => {
  const id = 'modifications-fixed-supported';
  it('fires on a fixed modification other than Carbamidomethyl@C', () => {
    const r = check(id, { ...DIANN, 'modifications.fixed': ['Carbamidomethyl@C', 'Oxidation@M'] });
    expect(r!.message).toContain('Oxidation@M');
    expect(r!.message).not.toContain('Carbamidomethyl@C is');
  });
  it('is silent for the default, for none, and when unset', () => {
    expect(check(id, { ...DIANN, 'modifications.fixed': ['Carbamidomethyl@C'] })).toBeNull();
    expect(check(id, { ...DIANN, 'modifications.fixed': [] })).toBeNull();
    expect(check(id, DIANN)).toBeNull();
  });
});

describe('rule: modifications-fixed-and-variable', () => {
  const id = 'modifications-fixed-and-variable';
  it('fires when one entry is in both lists, also against the default fixed list', () => {
    expect(
      check(id, {
        ...DIANN,
        'modifications.fixed': ['Carbamidomethyl@C'],
        'modifications.variable': ['Carbamidomethyl@C'],
      }),
    ).not.toBeNull();
    expect(check(id, { ...DIANN, 'modifications.variable': ['Carbamidomethyl@C', 'Oxidation@M'] })).not.toBeNull();
  });
  it('is silent for carbamidomethyl as a variable modification with no fixed one', () => {
    expect(
      check(id, { ...DIANN, 'modifications.fixed': [], 'modifications.variable': ['Carbamidomethyl@C', 'Oxidation@M'] }),
    ).toBeNull();
  });
});

describe('rule: modifications-same-mass', () => {
  const id = 'modifications-same-mass';
  it('fires for acetyl and trimethyl on lysine', () => {
    const r = check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@K', 'Trimethyl@K'] });
    expect(r!.message).toContain('K[+42]');
    expect(r!.message).not.toContain('at the start of a peptide');
  });
  it('fires for the protein N-terminal acetyl with trimethyl on K or R', () => {
    const k = check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@Protein_N-term', 'Trimethyl@K'] });
    expect(k!.message).toContain('K[+42] at the start of a peptide');
    const r = check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@Protein_N-term', 'Trimethyl@R'] });
    expect(r!.message).toContain('R[+42] at the start of a peptide');
  });
  it('is silent for one name on two sites, and for different masses on one residue', () => {
    expect(check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@Protein_N-term', 'Acetyl@K'] })).toBeNull();
    expect(check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Trimethyl@K', 'Trimethyl@R'] })).toBeNull();
    expect(check(id, { ...DIANN_LIBRARY, 'modifications.variable': ['Acetyl@K', 'Methyl@K', 'Dimethyl@K', 'GG@K'] })).toBeNull();
    expect(
      check(id, { ...DIANN_LIBRARY, 'modifications.variable': MODIFICATION_TABLE.filter((r) => r.name !== 'Trimethyl').map((r) => r.entry) }),
    ).toBeNull();
  });
});

describe('rule: modifications-blib-conversion', () => {
  const id = 'modifications-blib-conversion';
  const blib = { use_carafe: false, spectral_library: '/lib.blib' };
  it('fires for trimethyl and for pyro-Glu from E with a .blib and DIA-NN or EncyclopeDIA', () => {
    for (const engine of ['diann', 'encyclopedia']) {
      for (const entry of ['Trimethyl@K', 'Trimethyl@R', 'Glu->pyro-Glu@N-term:E']) {
        const r = check(id, { ...blib, search_engine: engine, 'modifications.variable': [entry] });
        expect(r, `${engine} ${entry}`).not.toBeNull();
        expect(r!.fields).toContain('spectral_library');
      }
    }
  });
  it('is silent for another format, another modification, no search, and when Carafe makes the library', () => {
    const mods = { 'modifications.variable': ['Trimethyl@K', 'Glu->pyro-Glu@N-term:E'] };
    expect(check(id, { ...blib, spectral_library: '/lib.dlib', search_engine: 'diann', ...mods })).toBeNull();
    expect(check(id, { ...blib, search_engine: null, ...mods })).toBeNull();
    expect(
      check(id, { ...blib, search_engine: 'diann', 'modifications.variable': ['Gln->pyro-Glu@N-term:Q', 'Methyl@K'] }),
    ).toBeNull();
    // The library is ignored beside a Carafe input; another rule refuses the request.
    expect(check(id, { ...blib, ...CARAFE, search_engine: 'diann', ...mods })).toBeNull();
  });
});

describe('rule: modifications-cascadia-fixed', () => {
  const id = 'modifications-cascadia-fixed';
  it('fires for Cascadia without the default fixed modification', () => {
    expect(check(id, { search_engine: 'cascadia', 'modifications.fixed': [] })).not.toBeNull();
  });
  it('is silent for Cascadia with it, and for another engine without it', () => {
    expect(check(id, { search_engine: 'cascadia' })).toBeNull();
    expect(check(id, { ...DIANN, 'modifications.fixed': [] })).toBeNull();
  });
});

describe('rule: modifications-library-source', () => {
  const id = 'modifications-library-source';
  const variable = (list: string[]) => ({ 'modifications.variable': list });

  it("fires for what DIA-NN's predictor cannot do", () => {
    const r = check(id, { ...DIANN, ...variable(['Oxidation@M', 'Acetyl@K']) });
    expect(r!.message).toContain("DIA-NN's library predictor cannot do Acetyl@K");
    expect(r!.message).not.toContain('cannot do Oxidation@M');
    expect(r!.fields).toEqual(['modifications.variable']);
    expect(check(id, { ...DIANN, ...variable(['Methyl@K']) })).not.toBeNull();
    expect(check(id, { ...DIANN, ...variable(['Gln->pyro-Glu@N-term:Q']) })).not.toBeNull();
  });

  it('accepts everything the DIA-NN predictor knows', () => {
    expect(
      check(id, { ...DIANN, ...variable(['Oxidation@M', 'Phospho@STY', 'GG@K', 'Deamidated@NQ', 'Acetyl@Protein_N-term']) }),
    ).toBeNull();
  });

  it('fires for what Carafe cannot do, whatever the search engine', () => {
    for (const engine of ['diann', 'encyclopedia', null]) {
      expect(check(id, { search_engine: engine, ...CARAFE, ...variable(['Methyl@K']) })).not.toBeNull();
      expect(check(id, { search_engine: engine, ...CARAFE, ...variable(['Gln->pyro-Glu@N-term:Q']) })).not.toBeNull();
      expect(check(id, { search_engine: engine, ...CARAFE, ...variable(['Acetyl@K', 'Phospho@STY', 'GG@K']) })).toBeNull();
    }
  });

  it('a Carafe input decides also beside a library of the user', () => {
    expect(
      check(id, { search_engine: 'diann', spectral_library: '/l.tsv', ...CARAFE, ...variable(['Methyl@K']) }),
    ).not.toBeNull();
  });

  it('refuses Acetyl@Protein_N-term for Carafe with EncyclopeDIA only', () => {
    const r = check(id, { search_engine: 'encyclopedia', ...CARAFE, ...variable(['Acetyl@Protein_N-term']) });
    expect(r!.message).toContain('for a DIA-NN search only');
    expect(check(id, { search_engine: 'diann', ...CARAFE, ...variable(['Acetyl@Protein_N-term']) })).toBeNull();
  });

  it("fires for what Cascadia's model does not search", () => {
    expect(check(id, { search_engine: 'cascadia', ...variable(['Phospho@STY']) })).not.toBeNull();
    expect(check(id, { search_engine: 'cascadia', ...variable(['Acetyl@Protein_N-term']) })).not.toBeNull();
    expect(check(id, { search_engine: 'cascadia', ...variable(['Oxidation@M', 'Deamidated@NQ']) })).toBeNull();
  });

  it('accepts every modification with a library of the user', () => {
    const all = variable(MODIFICATION_TABLE.filter((r) => r.entry !== 'Carbamidomethyl@C').map((r) => r.entry));
    expect(check(id, { ...DIANN_LIBRARY, ...all })).toBeNull();
    expect(check(id, { search_engine: 'encyclopedia', use_carafe: false, spectral_library: '/l.dlib', ...all })).toBeNull();
    expect(check(id, { search_engine: null, use_carafe: false, spectral_library: '/l.blib', ...all })).toBeNull();
  });
});

describe('rule: modifications-diann-five', () => {
  const id = 'modifications-diann-five';
  // Six --var-mod options: carbamidomethyl as a variable modification beside
  // the five others the predictor knows.
  const six = {
    'modifications.fixed': [],
    'modifications.variable': ['Carbamidomethyl@C', 'Oxidation@M', 'Phospho@STY', 'GG@K', 'Deamidated@NQ', 'Acetyl@Protein_N-term'],
  };
  const five = { 'modifications.variable': ['Oxidation@M', 'Phospho@STY', 'GG@K', 'Deamidated@NQ', 'Acetyl@Protein_N-term'] };

  it('fires for six with the default DIA-NN 1.8.1 image', () => {
    const r = check(id, { ...DIANN, ...six });
    expect(r!.message).toContain('DIA-NN 1.8.1');
    expect(r!.message).toContain('6 variable');
  });
  it('is silent for five, for six with DIA-NN 2, and for a tag without a version', () => {
    expect(check(id, { ...DIANN, ...five })).toBeNull();
    expect(check(id, { ...DIANN, ...six, ...DIANN_2 })).toBeNull();
    expect(check(id, { ...DIANN, ...six, 'images.diann': 'my/diann:latest' })).toBeNull();
  });
  it('does not count a library of the user, where DIA-NN predicts nothing', () => {
    expect(check(id, { ...DIANN_LIBRARY, ...six })).toBeNull();
  });
  it('counts modifications, not sites', () => {
    expect(check(id, { ...DIANN, 'modifications.variable': ['Phospho@S', 'Phospho@T', 'Phospho@Y', 'Deamidated@N', 'Deamidated@Q', 'Oxidation@M'] })).toBeNull();
  });
});

describe('rules: modification options in the option strings', () => {
  const DIGEST = 'diann-fasta-digest-modification-options';
  const SEARCH = 'diann-search-params-modification-options';
  const CLI = 'carafe-cli-modification-options';

  const DIANN_REFUSED = [
    '--unimod4', '--fixed-mod', '--var-mod', '--unimod35', '--var-mods', '--monitor-mod',
    '--unimod1-var', '--unimod1-fixed', '--lib-fixed-mod', '--peptidoforms', '--no-peptidoforms',
    '--proteoforms', '--mod-no-scoring',
  ];

  it('refuses every modification option of DIA-NN in both DIA-NN strings', () => {
    for (const option of DIANN_REFUSED) {
      const text = `--cut 'K*,R*' ${option} 1`;
      expect(check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': text }), option).not.toBeNull();
      expect(check(SEARCH, { ...DIANN, 'diann.search_params': text }), option).not.toBeNull();
    }
  });

  it('allows --mod in the search parameters and nowhere else', () => {
    expect(check(SEARCH, { ...DIANN, 'diann.search_params': '--mod UniMod:999,1.5' })).toBeNull();
    expect(check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': '--mod UniMod:999,1.5' })).not.toBeNull();
  });

  it('compares whole tokens, and is silent for the defaults', () => {
    expect(check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': '--met-excision --unimod41 --var-modx' })).toBeNull();
    expect(check(DIGEST, DIANN)).toBeNull();
    expect(check(SEARCH, DIANN)).toBeNull();
    expect(check(CLI, { search_engine: 'diann', ...CARAFE })).toBeNull();
  });

  it('names the option and the string, and points at the field', () => {
    const r = check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': '--unimod4 --var-mods 2' });
    expect(r!.message).toContain('--unimod4, --var-mods');
    expect(r!.fields[0]).toBe('diann.fasta_digest_params');
  });

  it('checks the digest string in a DIA-NN search and wherever Carafe makes the library', () => {
    const text = { 'diann.fasta_digest_params': '--unimod4' };
    expect(check(DIGEST, { ...DIANN_LIBRARY, ...text })).not.toBeNull();
    expect(check(DIGEST, { search_engine: 'encyclopedia', ...CARAFE, ...text })).not.toBeNull();
    expect(check(DIGEST, { search_engine: null, ...CARAFE, ...text })).not.toBeNull();
    // A string of a program the run does not have is left alone.
    expect(check(DIGEST, { search_engine: 'encyclopedia', use_carafe: false, ...text })).toBeNull();
    expect(check(DIGEST, { search_engine: 'cascadia', use_carafe: false, ...text })).toBeNull();
  });

  it('checks the search parameters in a DIA-NN search only', () => {
    const text = { 'diann.search_params': '--var-mod UniMod:21,79.966331,STY' };
    expect(check(SEARCH, { search_engine: 'encyclopedia', ...CARAFE, ...text })).toBeNull();
    expect(check(SEARCH, { ...DIANN, ...text })).not.toBeNull();
  });

  it("refuses Carafe's modification options in each spelling its parser takes", () => {
    const run = { search_engine: 'diann', ...CARAFE };
    for (const option of ['-fixMod', '-varMod', '-maxVar', '-mode', '-user_var_mods', '-mod2mass']) {
      expect(check(CLI, { ...run, 'carafe.cli_options': `-fdr 0.01 ${option} 2` }), option).not.toBeNull();
      expect(check(CLI, { ...run, 'carafe.cli_options': `-fdr 0.01 ${option}=2` }), option).not.toBeNull();
      expect(check(CLI, { ...run, 'carafe.cli_options': `-fdr 0.01 -${option} 2` }), option).not.toBeNull();
    }
    expect(check(CLI, { ...run, 'carafe.cli_options': '-fdr 0.01 -clip_n_m -miss_c 1' })).toBeNull();
  });

  it('leaves the Carafe string alone when Carafe is off', () => {
    const text = { 'carafe.cli_options': '-fixMod 1' };
    expect(check(CLI, { ...DIANN, ...text })).toBeNull();
    expect(check(CLI, { search_engine: 'diann', ...CARAFE, ...text })).not.toBeNull();
  });

  it('gives short messages, and says which options have no setting', () => {
    const one = check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': '--unimod4' })!.message;
    expect(one).toContain('Remove it (with its value) and use the Modifications section instead.');
    expect(one.length).toBeLessThan(260);
    const mixed = check(SEARCH, { ...DIANN, 'diann.search_params': '--var-mod x --monitor-mod y' })!.message;
    expect(mixed).toContain('The workflow has no setting for --monitor-mod.');
    const none = check(DIGEST, { ...DIANN, 'diann.fasta_digest_params': '--mod UniMod:999,1.5' })!.message;
    expect(none).not.toContain('use the Modifications section instead');
    expect(none).toContain('The workflow has no setting for --mod.');
  });
});

describe('Carafe: the rules go by the switch, the file by the input', () => {
  // With the switch on and the input not yet given, the rules already read
  // the run as Carafe's, so that no message names another program while the
  // user fills in the Carafe input. That is safe because such a form cannot
  // be downloaded: wherever a file can leave, the switch and the file agree.
  const pending: [string, Record<string, unknown>, Mode][] = [
    ['no source', { use_carafe: true }, 'general'],
    ['file, no path', { use_carafe: true, 'carafe.source': 'file' }, 'general'],
    ['dir, no path', { use_carafe: true, 'carafe.source': 'dir', 'carafe.spectra_file': '/other.mzML' }, 'general'],
    ['pdc-files, none', { use_carafe: true, 'carafe.source': 'pdc-files', 'pdc.study_id': 'PDC000123' }, 'pdc'],
    ['pdc-sample, none', { use_carafe: true, 'carafe.source': 'pdc-sample', 'pdc.study_id': 'PDC000123' }, 'pdc'],
    ['a PDC source outside PDC mode', { use_carafe: true, 'carafe.source': 'pdc-sample', 'carafe.pdc_n_files': 2 }, 'general'],
  ];
  const base = { search_engine: 'diann', fasta: '/db.fasta', quant_spectra_dir: { kind: 'single', path: '/data' } };

  it('reads the run as Carafe as soon as the switch is on', () => {
    for (const [name, values, mode] of pending) {
      const s = makeState({ ...base, ...values, 'modifications.variable': ['Acetyl@K', 'Methyl@K'] }, mode);
      expect(librarySourceOf(s), name).toBe('carafe');
      const r = modificationRules.find((x) => x.id === 'modifications-library-source')!.check(s);
      expect(r!.message, name).toContain('Carafe cannot do Methyl@K');
      expect(r!.message, name).not.toContain('Acetyl@K');
    }
  });

  it('a form with the switch on and no Carafe input written cannot be downloaded', () => {
    for (const [name, values, mode] of pending) {
      const s = makeState({ ...base, ...values }, mode);
      expect(carafeInputWritten(s), name).toBe(false);
      expect(runValidation(s).isDownloadable, name).toBe(false);
    }
    const written = makeState({ ...base, ...CARAFE });
    expect(carafeInputWritten(written)).toBe(true);
    expect(runValidation({ ...written, values: { ...written.values, 'qc_report.skip': true } }).isDownloadable).toBe(true);
  });
});

describe('rule: diann-site-scoring-needs-diann-2 (a warning)', () => {
  const id = 'diann-site-scoring-needs-diann-2';
  const PHOSPHO = { 'modifications.variable': ['Phospho@STY'] };

  it('fires for a variable modification with the default image and the switch left on', () => {
    const r = check(id, { ...DIANN, ...PHOSPHO });
    expect(r!.message).toContain('needs a DIA-NN 2 image');
    expect(r!.message).toContain('DIA-NN 1.8.1');
    expect(r!.fields).toEqual(['diann.site_scoring', 'images.diann']);
    // Also with the switch seeded or set to on, and with a library of the user's.
    expect(check(id, { ...DIANN, ...PHOSPHO, 'diann.site_scoring': true })).not.toBeNull();
    expect(check(id, { ...DIANN_LIBRARY, ...PHOSPHO })).not.toBeNull();
    expect(check(id, { ...DIANN, ...PHOSPHO, 'images.diann': 'my/diann:1.9.2' })).not.toBeNull();
  });

  it('does not block the download', () => {
    const s = makeState({
      ...DIANN,
      ...PHOSPHO,
      fasta: '/db.fasta',
      quant_spectra_dir: { kind: 'single', path: '/data' },
      'qc_report.skip': true,
    });
    const report = runValidation(s);
    expect(report.crossFieldIssues.map((i) => [i.ruleId, i.severity])).toEqual([[id, 'warning']]);
    expect(report.isDownloadable).toBe(true);
  });

  it('is silent with the switch off, with a DIA-NN 2 image or a tag without a version, and without a variable modification', () => {
    expect(check(id, { ...DIANN, ...PHOSPHO, 'diann.site_scoring': false })).toBeNull();
    expect(check(id, { ...DIANN, ...PHOSPHO, ...DIANN_2 })).toBeNull();
    expect(check(id, { ...DIANN, ...PHOSPHO, 'images.diann': 'my/diann:latest' })).toBeNull();
    expect(check(id, DIANN)).toBeNull();
    expect(check(id, { ...DIANN, 'modifications.variable': [] })).toBeNull();
  });

  it('follows the switch: shown for the Carafe training search with another engine, not otherwise', () => {
    expect(check(id, { search_engine: 'encyclopedia', ...CARAFE, ...PHOSPHO })).not.toBeNull();
    expect(check(id, { search_engine: null, ...CARAFE, ...PHOSPHO })).not.toBeNull();
    // Carafe is handed a search result: no DIA-NN step runs.
    expect(
      check(id, { search_engine: 'encyclopedia', ...CARAFE, ...PHOSPHO, 'carafe.peptide_results_file': '/r.tsv' }),
    ).toBeNull();
    expect(
      check(id, { search_engine: 'encyclopedia', use_carafe: false, spectral_library: '/l.dlib', ...PHOSPHO }),
    ).toBeNull();
    expect(check(id, { search_engine: 'cascadia', 'modifications.variable': ['Oxidation@M'] })).toBeNull();
  });

  it('is silent under msconvert_only', () => {
    expect(check(id, { ...DIANN, ...PHOSPHO, msconvert_only: true })).toBeNull();
  });
});

describe('rule: modifications-fixed-confirm', () => {
  const id = 'modifications-fixed-confirm';
  // The marker is in values and never touched (params/legacyModifications.ts).
  const withQuestion = (touchFixed: boolean): FormState => ({
    mode: 'general',
    values: {
      ...DIANN,
      [FIXED_QUESTION_KEY]: 'diann.fasta_digest_params has no --unimod4',
      ...(touchFixed ? { 'modifications.fixed': [] } : {}),
    },
    touched: { search_engine: true, ...(touchFixed ? { 'modifications.fixed': true } : {}) },
  });
  const rule = modificationRules.find((r) => r.id === id)!;

  it('fires until the fixed modification is chosen, and blocks the download', () => {
    const r = rule.check(withQuestion(false));
    expect(r!.fields).toEqual(['modifications.fixed']);
    expect(r!.message).toContain('diann.fasta_digest_params has no --unimod4');
    expect(runValidation(withQuestion(false)).isDownloadable).toBe(false);
  });
  it('asks under msconvert_only too: the line is held back until it is answered', () => {
    const s = withQuestion(false);
    const converting = { ...s, values: { ...s.values, msconvert_only: true } };
    expect(rule.check(converting)).not.toBeNull();
    expect(modificationRules.filter((r) => r.check(converting) !== null).map((r) => r.id)).toEqual([id]);
  });

  it('is silent once it is, and when nothing was asked', () => {
    expect(rule.check(withQuestion(true))).toBeNull();
    expect(check(id, DIANN)).toBeNull();
  });
});
