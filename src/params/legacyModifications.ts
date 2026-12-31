// What a configuration made before the workflow's modification parameters
// (2026-12) needs before it can be written back: the workflow stops on the
// three Carafe modification parameters it removed, and on the two options
// that every file of the builder had in its option strings (`--unimod4` in
// diann.fasta_digest_params, `-fixMod 1` in carafe.cli_options).
//
// One function, used when a config is uploaded (mapToState) and when a draft
// saved by the browser is migrated (store). It takes the old settings out,
// carries over what they asked for, and says what it did.

import type { FormState, Mode } from './paramMetadata';
import { DIGESTION_PATHS } from './digestion';
import { carafeInputWritten, searchEngineOf } from './modifications';

export const REMOVED_CARAFE_PARAMS: readonly string[] = [
  'carafe.include_phosphorylation',
  'carafe.include_oxidized_methionine',
  'carafe.max_mod_option',
];

// Set (to the reason, a sentence) when the old configuration may have meant
// "no fixed modification" and the user has to say. Not a parameter: it is
// never touched, so never written. The `modifications-fixed-confirm` rule
// blocks the download while it is set and modifications.fixed is not touched.
export const FIXED_QUESTION_KEY = 'modifications.fixed_question';

// True while the question is open: asked, and the fixed modification not
// chosen since.
export function fixedQuestionOpen(s: FormState): boolean {
  return typeof s.values[FIXED_QUESTION_KEY] === 'string' && s.touched['modifications.fixed'] !== true;
}

// The state to load when the text of the preview's editor is applied. The
// question is in the form, not in the text, and the text need not hold what
// it was asked for (a `-fixMod 0` was taken out of carafe.cli_options when
// the configuration was loaded). So an open question stays open, unless the
// edited text states modifications.fixed, which answers it.
export function carryOpenFixedQuestion(current: FormState, next: FormState): FormState {
  if (!fixedQuestionOpen(current)) return next;
  if ('modifications.fixed' in next.values || FIXED_QUESTION_KEY in next.values) return next;
  return {
    ...next,
    values: { ...next.values, [FIXED_QUESTION_KEY]: current.values[FIXED_QUESTION_KEY] },
  };
}

export interface LegacyResult {
  readonly values: Record<string, unknown>;
  readonly touched: Record<string, boolean>;
  // One sentence per change, for the upload dialog or the draft notice.
  readonly notes: readonly string[];
}

function tokens(text: string): string[] {
  return text.split(/\s+/).filter((t) => t !== '');
}

// A Carafe option as its parser reads it: `-name=value` and `--name` are
// `-name`.
function carafeOptionName(token: string): string {
  const name = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
  return name.startsWith('--') ? name.slice(1) : name;
}

// carafe.cli_options without its -fixMod option. `value` is what the option
// was given, null when the string had none.
function withoutFixMod(text: string): { text: string; value: string | null } {
  const input = tokens(text);
  const kept: string[] = [];
  let value: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const token = input[i]!;
    if (carafeOptionName(token) !== '-fixMod') {
      kept.push(token);
      continue;
    }
    if (token.includes('=')) {
      value = token.slice(token.indexOf('=') + 1);
    } else if (i + 1 < input.length && !input[i + 1]!.startsWith('-')) {
      value = input[i + 1]!;
      i++;
    } else {
      value = '';
    }
  }
  return { text: kept.join(' '), value };
}

/**
 * @param legacy The three removed Carafe parameters as the old configuration
 *               set them, keyed by path. An upload hands them over here (they
 *               are in no schema); a draft has them in `values`, from where
 *               they are taken too.
 */
export function migrateLegacyModifications(
  mode: Mode,
  inValues: Readonly<Record<string, unknown>>,
  inTouched: Readonly<Record<string, boolean>>,
  legacy: Readonly<Record<string, unknown>> = {},
  // False for text from the preview's editor: it began as this version's own
  // text, so a missing modifications.fixed line was deleted there and means
  // the default, not an old configuration.
  askAboutFixed = true,
): LegacyResult {
  const values: Record<string, unknown> = { ...inValues };
  const touched: Record<string, boolean> = { ...inTouched };
  const notes: string[] = [];

  const old: Record<string, unknown> = { ...legacy };
  for (const path of REMOVED_CARAFE_PARAMS) {
    if (path in values) {
      if (touched[path] === true) old[path] = values[path];
      delete values[path];
      delete touched[path];
    }
  }

  // Read before anything is added: whether the old configuration ran Carafe,
  // and whether it used the digest string.
  const before: FormState = { mode, values: { ...values }, touched: { ...touched } };
  const carafeRan = carafeInputWritten(before);
  const engine = searchEngineOf(before);
  const hadFixed = 'modifications.fixed' in values;
  // One of these settings makes it a configuration for the new workflow, whose
  // digest string is empty by default: no --unimod4 there says nothing.
  const isNew = DIGESTION_PATHS.some((p) => p in values);

  // --- The three Carafe parameters -----------------------------------------
  const removed = REMOVED_CARAFE_PARAMS.filter((p) => p in old);
  if (removed.length > 0) {
    const wanted: string[] = [];
    if (old['carafe.include_oxidized_methionine'] === true) wanted.push('Oxidation@M');
    if (old['carafe.include_phosphorylation'] === true) wanted.push('Phospho@STY');
    const names = removed.join(', ');
    const gone =
      `${names} ${removed.length === 1 ? 'was' : 'were'} removed: the workflow no longer has ` +
      `${removed.length === 1 ? 'this parameter' : 'these parameters'} and stops on ` +
      `${removed.length === 1 ? 'it' : 'them'}.`;
    if (wanted.length === 0) {
      notes.push(`${gone} Nothing is written instead: no variable modification is the default.`);
    } else if (!carafeRan) {
      notes.push(
        `${gone} Not carried over: the configuration sets no Carafe input, so Carafe did not run ` +
          'and the setting had no effect. Choose variable modifications in the Modifications section ' +
          'if you want them.',
      );
    } else if (touched['modifications.variable'] === true) {
      notes.push(`${gone} The configuration's own modifications.variable is kept.`);
    } else {
      values['modifications.variable'] = wanted;
      touched['modifications.variable'] = true;
      let said = `${gone} Written instead: modifications.variable = [${wanted.map((w) => `'${w}'`).join(', ')}]`;
      const maxOption = old['carafe.max_mod_option'];
      const match = typeof maxOption === 'string' ? /-maxVar\s+(\d+)/.exec(maxOption) : null;
      if (match && Number(match[1]) !== 1 && touched['modifications.max_variable'] !== true) {
        values['modifications.max_variable'] = Number(match[1]);
        touched['modifications.max_variable'] = true;
        said += ` and modifications.max_variable = ${Number(match[1])}`;
      }
      notes.push(
        `${said}. The modifications now go to the search engine and to Skyline as well, not to Carafe alone.`,
      );
    }
  }

  // --- --unimod4 in diann.fasta_digest_params ------------------------------
  const reasons: string[] = [];
  const digest = values['diann.fasta_digest_params'];
  if (typeof digest === 'string' && touched['diann.fasta_digest_params'] === true) {
    const all = tokens(digest);
    if (all.includes('--unimod4')) {
      values['diann.fasta_digest_params'] = all.filter((t) => t !== '--unimod4').join(' ');
      notes.push(
        '--unimod4 was removed from diann.fasta_digest_params: the workflow writes it itself now, from ' +
          'modifications.fixed (carbamidomethylated cysteine, the default), and stops when it finds it in that line.',
      );
    } else if (!hadFixed && !isNew && (engine === 'diann' || carafeRan)) {
      reasons.push('diann.fasta_digest_params has no --unimod4');
    }
  }

  // --- -fixMod in carafe.cli_options ---------------------------------------
  const cli = values['carafe.cli_options'];
  if (typeof cli === 'string' && touched['carafe.cli_options'] === true) {
    const stripped = withoutFixMod(cli);
    if (stripped.value !== null) {
      values['carafe.cli_options'] = stripped.text;
      notes.push(
        `-fixMod${stripped.value === '' ? '' : ` ${stripped.value}`} was removed from carafe.cli_options: ` +
          'the workflow writes it itself now, from modifications.fixed, and stops when it finds it in that line.',
      );
      if (stripped.value !== '1' && !hadFixed && carafeRan) {
        reasons.push(`carafe.cli_options had -fixMod ${stripped.value}`.trim());
      }
    }
  }

  if (reasons.length > 0 && askAboutFixed) {
    const reason = reasons.join(' and ');
    values[FIXED_QUESTION_KEY] = reason;
    notes.push(
      `${reason}, which used to mean that cysteine is not carbamidomethylated. The fixed modification is ` +
        'modifications.fixed now, and its default is carbamidomethylated cysteine: you are asked to choose ' +
        'in the Modifications section before the configuration can be downloaded.',
    );
  }

  return { values, touched, notes };
}
