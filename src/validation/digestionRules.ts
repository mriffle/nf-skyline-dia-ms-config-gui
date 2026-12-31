// The workflow's startup checks on the peptides to look for, as rules.
//
// Mirrors check_digestion() (modules/digestion.nf) and the digestion half of
// check_shared_options_in_strings() (modules/modifications.nf), with their
// gates: nothing is checked under msconvert_only, and an option string is
// checked only when the run has the program it belongs to. Nothing checks
// these rules against the workflow: a change there is a change here.
//
// The names of the enzymes and the limits of the numbers are the fields' own
// checks (the schema). Not mirrored, because it cannot be: the comparison
// with a Skyline template of the user's, which needs the file.

import type { FormState } from '../params/paramMetadata';
import { carafeStepRuns } from '../params/paramMetadata';
import { DIGESTION_OPTIONS, digestionDefault, digestionValue, type DigestionPath } from '../params/digestion';
import { librarySourceOf, searchEngineOf, type LibrarySource } from '../params/modifications';
import { optionStringOf, optionWords, type OptionProgram } from '../params/optionStrings';
import type { CrossFieldRule } from './crossFieldRules';

const checked = (s: FormState): boolean => s.values['msconvert_only'] !== true;
const documentIsMade = (s: FormState): boolean => s.values['skyline.skip'] !== true;

function rangeRule(id: string, low: DigestionPath, high: DigestionPath, lowText: string, highText: string): CrossFieldRule {
  return {
    id,
    severity: 'error',
    check: (s) => {
      if (!checked(s)) return null;
      const from = digestionValue(s, low);
      const to = digestionValue(s, high);
      if (typeof from !== 'number' || typeof to !== 'number' || from <= to) return null;
      return { message: `The ${lowText} (${from}) cannot be above the ${highText} (${to}).`, fields: [low, high] };
    },
  };
}

function optionRule(
  id: string,
  path: string,
  label: string,
  program: OptionProgram,
  used: (s: FormState) => boolean,
): CrossFieldRule {
  const options = DIGESTION_OPTIONS[program];
  return {
    id,
    severity: 'error',
    check: (s) => {
      if (!checked(s) || !used(s)) return null;
      const words = optionWords(program, optionStringOf(s, path));
      const found = Object.keys(options).filter((o) => words.includes(o));
      if (found.length === 0) return null;
      return {
        message:
          `${found.join(', ')} cannot be set in the ${label}: the workflow writes ` +
          `${found.length === 1 ? 'it' : 'them'} itself and stops when it finds one there. Remove ` +
          `${found.length === 1 ? 'it (with its value)' : 'them (with their values)'} and use the Peptides and ` +
          'charges section. A configuration from an older version should be made again.',
        fields: [path, ...new Set(found.map((o) => options[o]!))],
      };
    },
  };
}

const isEngine = (engine: string) => (s: FormState) => searchEngineOf(s) === engine;

// An option with which the program that predicts the library makes peptides
// that Skyline does not, so that they would be missing from the document.
interface PeptideOption {
  readonly path: string;
  readonly label: string;
  readonly program: OptionProgram;
  readonly option: string;
  readonly text: string;
}

const DIGEST = { path: 'diann.fasta_digest_params', label: 'DIA-NN library prediction options', program: 'DIA-NN' } as const;
const CARAFE = { path: 'carafe.cli_options', label: 'Carafe CLI options', program: 'Carafe' } as const;
const OSPREY = { path: 'osprey.library_params', label: 'Osprey library prediction options', program: 'Osprey' } as const;

const ISOLEUCINE = 'It turns every isoleucine into leucine.';
const NOT_IN_SKYLINE: Partial<Record<LibrarySource, PeptideOption>> = {
  diann: { ...DIGEST, option: '--semi', text: 'Semi-specific digestion is not supported for a predicted library.' },
  carafe: { ...CARAFE, option: '-I2L', text: ISOLEUCINE },
  osprey: { ...OSPREY, option: '--i2l', text: ISOLEUCINE },
};
const FIRST_METHIONINE: Partial<Record<LibrarySource, PeptideOption>> = {
  diann: { ...DIGEST, option: '--met-excision', text: '' },
  carafe: { ...CARAFE, option: '-clip_n_m', text: '' },
  osprey: { ...OSPREY, option: '--clip-n-m', text: '' },
};

function heldOption(s: FormState, table: Partial<Record<LibrarySource, PeptideOption>>): PeptideOption | null {
  if (!checked(s) || !documentIsMade(s)) return null;
  const entry = table[librarySourceOf(s)];
  if (!entry || !optionWords(entry.program, optionStringOf(s, entry.path)).includes(entry.option)) return null;
  return entry;
}

const ruleNotInSkyline: CrossFieldRule = {
  id: 'library-option-not-in-skyline',
  severity: 'error',
  check: (s) => {
    const held = heldOption(s, NOT_IN_SKYLINE);
    if (!held) return null;
    return {
      message:
        `${held.option} cannot be set in the ${held.label}. ${held.text} Skyline would leave those peptides out ` +
        'of the document. Remove it, or skip the Skyline document.',
      fields: [held.path, 'skyline.skip'],
    };
  },
};

// The two warnings are lines the workflow prints at startup.
const ruleFirstMethionine: CrossFieldRule = {
  id: 'first-methionine-not-in-skyline',
  severity: 'warning',
  check: (s) => {
    const held = heldOption(s, FIRST_METHIONINE);
    if (!held) return null;
    return {
      message:
        `${held.option} in the ${held.label} adds peptides from the start of a protein without its first ` +
        'methionine. Skyline cannot make them, so they will be in the search results and not in the document.',
      fields: [held.path],
    };
  },
};

const ruleLengthsNoEffect: CrossFieldRule = {
  id: 'digestion-lengths-no-effect',
  severity: 'warning',
  check: (s) => {
    if (!checked(s)) return null;
    const source = librarySourceOf(s);
    if (source !== 'user' && source !== 'cascadia') return null;
    // Whether a template of the user's applies its lengths is in the file.
    const template = s.values['skyline.template_file'];
    if (typeof template === 'string' && template !== '') return null;
    const lengths = ['digestion.min_length', 'digestion.max_length'] as const;
    if (lengths.every((p) => digestionValue(s, p) === digestionDefault(p))) return null;
    return {
      message:
        'The peptide lengths have no effect in this configuration: they say which peptides to predict, and ' +
        (source === 'cascadia' ? 'Cascadia decides by itself what it looks for.' : 'the spectral library is yours.') +
        ' Peptides of any length that are found are kept.',
      fields: [...lengths],
    };
  },
};

export const digestionRules: readonly CrossFieldRule[] = [
  rangeRule('digestion-length-range', 'digestion.min_length', 'digestion.max_length', 'shortest peptide', 'longest'),
  rangeRule('precursors-charge-range', 'precursors.min_charge', 'precursors.max_charge', 'lowest charge', 'highest'),
  optionRule(
    'diann-fasta-digest-digestion-options',
    DIGEST.path,
    DIGEST.label,
    DIGEST.program,
    (s) => searchEngineOf(s) === 'diann' || carafeStepRuns(s),
  ),
  optionRule('diann-search-params-digestion-options', 'diann.search_params', 'DIA-NN search parameters', 'DIA-NN', isEngine('diann')),
  optionRule('carafe-cli-digestion-options', CARAFE.path, CARAFE.label, CARAFE.program, carafeStepRuns),
  optionRule('osprey-library-params-digestion-options', OSPREY.path, OSPREY.label, OSPREY.program, isEngine('osprey')),
  optionRule(
    'encyclopedia-quant-digestion-options',
    'encyclopedia.quant.params',
    'EncyclopeDIA quant parameters',
    'EncyclopeDIA',
    isEngine('encyclopedia'),
  ),
  optionRule(
    'encyclopedia-chromatogram-digestion-options',
    'encyclopedia.chromatogram.params',
    'EncyclopeDIA empirical-library parameters',
    'EncyclopeDIA',
    isEngine('encyclopedia'),
  ),
  ruleNotInSkyline,
  ruleFirstMethionine,
  ruleLengthsNoEffect,
];
