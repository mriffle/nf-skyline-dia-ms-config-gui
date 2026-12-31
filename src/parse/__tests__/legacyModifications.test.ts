// Loading a configuration made before the workflow's modification parameters
// (2026-12). The workflow stops on the three Carafe modification parameters
// it removed, on `--unimod4` in diann.fasta_digest_params and on `-fixMod` in
// carafe.cli_options; every file of the builder up to v0.1.11 had the last
// two. What comes back out must hold none of them, and keep what the old
// file asked for.

import { describe, expect, it } from 'vitest';
import { emitConfig } from '../../emit/emitConfig';
import { FIXED_QUESTION_KEY, carryOpenFixedQuestion } from '../../params/legacyModifications';
import { createDefaultState } from '../../state/formState';
import { runValidation } from '../../validation/runValidation';
import { mapToState, type UploadIssue } from '../mapToState';
import { runLoadPipeline } from '../loadPipeline';
import type { ParsedEntry, ParsedValue } from '../types';

function e(path: string, value: ParsedValue, line = 1): ParsedEntry {
  return { path, value, line, col: 1 };
}

const notes = (issues: readonly UploadIssue[]): string[] =>
  issues.flatMap((i) => (i.kind === 'legacy-modifications' ? [i.text] : []));

// The settings of a written file, without its comments (which name the options).
function settings(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

const OLD_DIGEST = "--cut 'K*,R*,!*P' --unimod4 --missed-cleavages 1 --min-pep-len 8 --min-pr-charge 2 --max-pr-charge 3 --max-pep-len 30";
const NEW_DIGEST = "--cut 'K*,R*,!*P' --missed-cleavages 1 --min-pep-len 8 --min-pr-charge 2 --max-pr-charge 3 --max-pep-len 30";
const CARAFE_INPUT = [e('carafe.spectra_file', '/train.mzML')];

describe('the three removed Carafe parameters', () => {
  it('are never loaded, and are not reported as unknown', () => {
    const r = mapToState([
      e('search_engine', 'diann'),
      ...CARAFE_INPUT,
      e('carafe.include_phosphorylation', false),
      e('carafe.include_oxidized_methionine', false),
      e('carafe.max_mod_option', '-maxVar 1'),
    ]);
    for (const gone of ['carafe.include_phosphorylation', 'carafe.include_oxidized_methionine', 'carafe.max_mod_option']) {
      expect(gone in r.state.values).toBe(false);
      expect(gone in r.state.touched).toBe(false);
    }
    expect(r.report.issues.some((i) => i.kind === 'unknown-param')).toBe(false);
    expect(notes(r.report.issues)).toHaveLength(1);
    expect(notes(r.report.issues)[0]).toContain('Nothing is written instead');
    expect('modifications.variable' in r.state.values).toBe(false);
  });

  it('include_phosphorylation = true becomes Phospho@STY', () => {
    const r = mapToState([e('search_engine', 'diann'), ...CARAFE_INPUT, e('carafe.include_phosphorylation', true)]);
    expect(r.state.values['modifications.variable']).toEqual(['Phospho@STY']);
    expect(r.state.touched['modifications.variable']).toBe(true);
    expect('modifications.max_variable' in r.state.values).toBe(false);
    expect(notes(r.report.issues)[0]).toContain("modifications.variable = ['Phospho@STY']");
  });

  it('both switches and -maxVar 2 become the two entries and max_variable = 2', () => {
    const r = mapToState([
      e('search_engine', 'encyclopedia'),
      ...CARAFE_INPUT,
      e('carafe.include_phosphorylation', true),
      e('carafe.include_oxidized_methionine', true),
      e('carafe.max_mod_option', '-maxVar 2'),
    ]);
    expect(r.state.values['modifications.variable']).toEqual(['Oxidation@M', 'Phospho@STY']);
    expect(r.state.values['modifications.max_variable']).toBe(2);
    expect(settings(emitConfig(r.state))).toContain("variable = ['Oxidation@M', 'Phospho@STY']");
  });

  it('-maxVar 1, the old default, writes no max_variable', () => {
    const r = mapToState([
      ...CARAFE_INPUT,
      e('carafe.include_oxidized_methionine', true),
      e('carafe.max_mod_option', '-maxVar 1'),
    ]);
    expect(r.state.values['modifications.variable']).toEqual(['Oxidation@M']);
    expect('modifications.max_variable' in r.state.values).toBe(false);
  });

  it('a max_mod_option without a variable modification asks for nothing', () => {
    const r = mapToState([...CARAFE_INPUT, e('carafe.max_mod_option', '-maxVar 3')]);
    expect('modifications.max_variable' in r.state.values).toBe(false);
    expect('modifications.variable' in r.state.values).toBe(false);
  });

  it('are not carried over without a Carafe input, where they had no effect', () => {
    const r = mapToState([
      e('search_engine', 'diann'),
      e('carafe.include_phosphorylation', true),
      e('carafe.max_mod_option', '-maxVar 2'),
    ]);
    expect('modifications.variable' in r.state.values).toBe(false);
    expect('modifications.max_variable' in r.state.values).toBe(false);
    expect(notes(r.report.issues)[0]).toContain('Not carried over');
    // They no longer switch Carafe on by being there.
    expect(r.state.values['use_carafe']).toBe(false);
  });

  it("leave the file's own modifications.variable alone", () => {
    const r = mapToState([
      ...CARAFE_INPUT,
      e('carafe.include_phosphorylation', true),
      e('modifications.variable', ['Oxidation@M']),
    ]);
    expect(r.state.values['modifications.variable']).toEqual(['Oxidation@M']);
    expect(notes(r.report.issues)[0]).toContain('is kept');
  });
});

describe('the two old options', () => {
  it('--unimod4 is taken out of diann.fasta_digest_params, with a note', () => {
    const r = mapToState([e('search_engine', 'diann'), e('diann.fasta_digest_params', OLD_DIGEST)]);
    expect(r.state.values['diann.fasta_digest_params']).toBe(NEW_DIGEST);
    expect(notes(r.report.issues)).toHaveLength(1);
    expect(notes(r.report.issues)[0]).toContain('--unimod4 was removed');
    // No question: the old file had the option, which is the default now.
    expect(FIXED_QUESTION_KEY in r.state.values).toBe(false);
  });

  it('-fixMod 1 is taken out of carafe.cli_options with its value, in each spelling', () => {
    for (const [old, kept] of [
      ['-fdr 0.01 -fixMod 1 -clip_n_m', '-fdr 0.01 -clip_n_m'],
      ['-fixMod=1 -clip_n_m', '-clip_n_m'],
      ['-clip_n_m --fixMod 1', '-clip_n_m'],
    ] as const) {
      const r = mapToState([...CARAFE_INPUT, e('carafe.cli_options', old)]);
      expect(r.state.values['carafe.cli_options']).toBe(kept);
      expect(notes(r.report.issues)[0]).toContain('-fixMod 1 was removed');
      expect(FIXED_QUESTION_KEY in r.state.values).toBe(false);
    }
  });

  it('other refused options stay, for the rules to report', () => {
    const r = mapToState([
      e('search_engine', 'diann'),
      ...CARAFE_INPUT,
      e('diann.fasta_digest_params', '--unimod4 --var-mod UniMod:35,15.994915,M'),
      e('carafe.cli_options', '-fixMod 1 -varMod 2'),
    ]);
    expect(r.state.values['diann.fasta_digest_params']).toBe('--var-mod UniMod:35,15.994915,M');
    expect(r.state.values['carafe.cli_options']).toBe('-varMod 2');
    const fired = runValidation(r.state).crossFieldIssues.map((i) => i.ruleId);
    expect(fired).toContain('diann-fasta-digest-modification-options');
    expect(fired).toContain('carafe-cli-modification-options');
  });
});

describe('the case where the user is asked', () => {
  const asked = (entries: readonly ParsedEntry[]): boolean => {
    const r = mapToState(entries);
    return runValidation(r.state).crossFieldIssues.some((i) => i.ruleId === 'modifications-fixed-confirm');
  };
  const NO_UNIMOD4 = e('diann.fasta_digest_params', "--cut 'K*,R*,!*P' --missed-cleavages 1");

  it('is not asked of a configuration for the new workflow, which has one of the six settings', () => {
    for (const text of ['--met-excision', '']) {
      const old = [e('search_engine', 'diann'), e('diann.fasta_digest_params', text)];
      expect(FIXED_QUESTION_KEY in mapToState(old).state.values, text).toBe(true);
      for (const setting of [e('digestion.enzyme', 'lys-c'), e('precursors.max_charge', 4)]) {
        expect(FIXED_QUESTION_KEY in mapToState([...old, setting]).state.values, text).toBe(false);
      }
    }
    // -fixMod 0 says it in words.
    const asked = mapToState([...CARAFE_INPUT, e('digestion.enzyme', 'lys-c'), e('carafe.cli_options', '-fixMod 0')]);
    expect(FIXED_QUESTION_KEY in asked.state.values).toBe(true);
  });

  it('asks when an old digest string had no --unimod4', () => {
    const r = mapToState([e('search_engine', 'diann'), NO_UNIMOD4]);
    expect(r.state.values[FIXED_QUESTION_KEY]).toBe('diann.fasta_digest_params has no --unimod4');
    // Not a parameter: never touched, never written.
    expect(r.state.touched[FIXED_QUESTION_KEY]).toBeUndefined();
    expect(emitConfig(r.state)).not.toContain('fixed_question');
    // Until the user has answered, the text does not answer for them: applied
    // as it is from the preview's editor, the question stays open.
    expect(settings(emitConfig(r.state))).not.toMatch(/modifications/);
    const again = runLoadPipeline(emitConfig(r.state));
    if (again.kind !== 'ok') throw new Error(again.kind);
    expect(FIXED_QUESTION_KEY in carryOpenFixedQuestion(r.state, again.mapped.state).values).toBe(true);
    const answered = {
      ...r.state,
      values: { ...r.state.values, 'modifications.fixed': [] },
      touched: { ...r.state.touched, 'modifications.fixed': true },
    };
    expect(settings(emitConfig(answered))).toContain('modifications.fixed = []');
    expect(notes(r.report.issues)[0]).toContain('you are asked to choose');
    expect(runValidation(r.state).isDownloadable).toBe(false);
  });

  it('asks when Carafe uses the string, whatever the search engine', () => {
    expect(asked([e('search_engine', 'encyclopedia'), ...CARAFE_INPUT, NO_UNIMOD4])).toBe(true);
  });

  it('does not ask when the string was not used', () => {
    expect(asked([e('search_engine', 'encyclopedia'), e('spectral_library', '/l.dlib'), NO_UNIMOD4])).toBe(false);
  });

  it('does not ask when the file states the fixed modification, as every file of this version does', () => {
    expect(asked([e('search_engine', 'diann'), NO_UNIMOD4, e('modifications.fixed', ['Carbamidomethyl@C'])])).toBe(false);
    expect(asked([e('search_engine', 'diann'), NO_UNIMOD4, e('modifications.fixed', [])])).toBe(false);
  });

  it('asks when Carafe was given another -fixMod than 1', () => {
    const r = mapToState([...CARAFE_INPUT, e('carafe.cli_options', '-fixMod 0 -clip_n_m')]);
    expect(r.state.values['carafe.cli_options']).toBe('-clip_n_m');
    expect(r.state.values[FIXED_QUESTION_KEY]).toBe('carafe.cli_options had -fixMod 0');
  });
});

describe('an open question, and Edit then Apply in the preview', () => {
  // The question came from `-fixMod 0`, which the load took out of the string,
  // in a run whose digest string is not written: the text of the preview has
  // no trace of why it was asked.
  const load = () =>
    mapToState([
      e('search_engine', 'encyclopedia'),
      ...CARAFE_INPUT,
      e('carafe.cli_options', '-fixMod 0 -clip_n_m'),
    ]).state;
  const reapply = (current: ReturnType<typeof load>) => {
    const outcome = runLoadPipeline(emitConfig(current));
    if (outcome.kind !== 'ok') throw new Error(outcome.kind);
    return { fromText: outcome.mapped.state, loaded: carryOpenFixedQuestion(current, outcome.mapped.state) };
  };

  it('the text alone would lose the question; it is carried over', () => {
    const current = load();
    expect(current.values[FIXED_QUESTION_KEY]).toBe('carafe.cli_options had -fixMod 0');
    const { fromText, loaded } = reapply(current);
    expect(FIXED_QUESTION_KEY in fromText.values).toBe(false);
    expect(loaded.values[FIXED_QUESTION_KEY]).toBe('carafe.cli_options had -fixMod 0');
    expect(runValidation(loaded).crossFieldIssues.map((i) => i.ruleId)).toContain('modifications-fixed-confirm');
  });

  it('a modifications.fixed line typed into the text answers it', () => {
    const current = load();
    const text = emitConfig(current).replace('params {', 'params {\n    modifications.fixed = []');
    const outcome = runLoadPipeline(text);
    if (outcome.kind !== 'ok') throw new Error(outcome.kind);
    const loaded = carryOpenFixedQuestion(current, outcome.mapped.state);
    expect(FIXED_QUESTION_KEY in loaded.values).toBe(false);
    expect(loaded.values['modifications.fixed']).toEqual([]);
  });

  it('text from the editor opens no question of its own: a deleted line is the default', () => {
    // This version's own text, with the modifications.fixed line deleted.
    const text = "params {\n    search_engine = 'diann'\n    diann.fasta_digest_params = '--missed-cleavages 1'\n}\n";
    const asUpload = runLoadPipeline(text);
    const asEdit = runLoadPipeline(text, { askAboutFixedModification: false });
    if (asUpload.kind !== 'ok' || asEdit.kind !== 'ok') throw new Error('load failed');
    expect(FIXED_QUESTION_KEY in asUpload.mapped.state.values).toBe(true);
    expect(FIXED_QUESTION_KEY in asEdit.mapped.state.values).toBe(false);
    expect(asEdit.mapped.report.issues).toEqual([]);
    expect(emitConfig(asEdit.mapped.state)).toContain("modifications.fixed = ['Carbamidomethyl@C']");
  });

  it('nothing is carried once the question was answered, or when none was asked', () => {
    const current = load();
    const answered = {
      ...current,
      values: { ...current.values, 'modifications.fixed': ['Carbamidomethyl@C'] },
      touched: { ...current.touched, 'modifications.fixed': true },
    };
    expect(FIXED_QUESTION_KEY in reapply(answered).loaded.values).toBe(false);
    const plain = mapToState([e('search_engine', 'diann'), e('fasta', '/db.fasta')]).state;
    expect(carryOpenFixedQuestion(plain, plain)).toBe(plain);
  });
});

describe('a file of the released builder', () => {
  // As v0.1.11 wrote a DIA-NN configuration with Carafe and phosphorylation.
  const RELEASED = `
params {
    fasta = '/db.fasta'
    quant_spectra_dir = '/data/wide'
    search_engine = 'diann'
    diann {
        search_params = '--qvalue 0.01'
        fasta_digest_params = '${OLD_DIGEST.replace(/'/g, "\\'")}'
    }
    carafe {
        spectra_file = '/train/a.mzML'
        cli_options = '-fdr 0.01 -enzyme 2 -miss_c 1 -fixMod 1 -clip_n_m -minLength 7'
        use_gpu = false
        include_phosphorylation = true
        max_mod_option = '-maxVar 2'
    }
    qc_report.skip = false
}
`;

  // The modification settings are converted. The options for the peptides in
  // its two strings are not (configurations from before are not supported):
  // both fields say so, and nothing is dropped.
  it('converts the modifications, and refuses the digestion options of the two strings', () => {
    const outcome = runLoadPipeline(RELEASED);
    if (outcome.kind !== 'ok') throw new Error(`load failed: ${outcome.kind}`);
    const { report } = outcome.mapped;
    // As the store loads it: on top of the seeds of a new form.
    const state = {
      ...outcome.mapped.state,
      values: { ...createDefaultState().values, ...outcome.mapped.state.values },
    };
    expect(notes(report.issues)).toHaveLength(3);
    expect(report.issues.filter((i) => i.kind === 'unknown-param')).toEqual([]);
    const validation = runValidation(state);
    expect(validation.fieldErrors).toEqual({});
    expect(validation.crossFieldIssues.map((i) => [i.ruleId, i.severity])).toEqual([
      ['diann-fasta-digest-digestion-options', 'error'],
      ['carafe-cli-digestion-options', 'error'],
      ['first-methionine-not-in-skyline', 'warning'],
      ['diann-site-scoring-needs-diann-2', 'warning'],
    ]);
    expect(validation.isDownloadable).toBe(false);

    const out = settings(emitConfig(state));
    expect(out).not.toMatch(/include_phosphorylation|include_oxidized_methionine|max_mod_option|--unimod4|-fixMod/);
    expect(out).toContain("fixed = ['Carbamidomethyl@C']");
    expect(out).toContain("variable = ['Phospho@STY']");
    expect(out).toContain('max_variable = 2');
    expect(out).toContain("cli_options = '-fdr 0.01 -enzyme 2 -miss_c 1 -clip_n_m -minLength 7'");
    expect(out).toContain(NEW_DIGEST.replace(/'/g, "\\'"));

    // With the two fields emptied the file can be made, with the defaults of
    // the new settings and without the two lines.
    const emptied = {
      ...state,
      values: { ...state.values, 'diann.fasta_digest_params': '', 'carafe.cli_options': '' },
    };
    expect(runValidation(emptied).isDownloadable).toBe(true);
    const made = settings(emitConfig(emptied));
    expect(made).not.toMatch(/fasta_digest_params|cli_options/);
    expect(made).toContain("enzyme = 'trypsin'");

    // Loading what was written changes nothing more.
    const again = runLoadPipeline(emitConfig(state));
    if (again.kind !== 'ok') throw new Error(`reload failed: ${again.kind}`);
    expect(notes(again.mapped.report.issues)).toEqual([]);
    expect(again.mapped.state.values['modifications.variable']).toEqual(['Phospho@STY']);
  });
});
