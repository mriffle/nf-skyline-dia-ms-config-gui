// The workflow's startup checks of an Osprey search, as rules.
//
// Mirrors check_osprey_params() and check_osprey_training_params() in the
// workflow's main.nf, with their gate: an Osprey search that is not
// msconvert_only. Everything is read as the generated file will state it.
// Nothing checks these rules against the workflow: a change there is a change
// here (CLAUDE.md §14 says how the two were compared).
//
// The modification options in osprey.library_params are the business of
// modificationRules.ts, and those that say which peptides to predict that of
// digestionRules.ts, as they are check_modifications()'s in the workflow.
//
// Not mirrored: the four carafe.* parameters that stop an Osprey run with
// training files (peptide_results_file, carafe_fasta, diann_fasta, a changed
// cli_options). Their fields are not shown with Osprey, and the emitter does
// not write a Carafe value whose field is not shown, so no file of this form
// can hold one. And Bruker input, which the workflow finds when it lists the
// files.

import type { FormState } from '../params/paramMetadata';
import { hasPreservedProfilesBlock } from '../params/paramMetadata';
import { carafeOn, searchEngineOf, spectralLibraryOf } from '../params/modifications';
import { DIGESTION_OPTIONS } from '../params/digestion';
import { optionStringOf } from '../params/optionStrings';
import { profileValue } from '../emit/emitConfig';
import {
  OSPREY_IO_AND_STEPS,
  OSPREY_LIBRARY_ONLY,
  OSPREY_LOGGING,
  OSPREY_MODIFICATION_OPTIONS,
  OSPREY_OWN_PARAMS,
  OSPREY_SEARCH_ONLY,
  OSPREY_TUNING_ONLY,
  ospreyOptionSyntaxProblems,
  ospreyOptionTokens,
} from '../params/ospreyOptions';
import type { CrossFieldRule } from './crossFieldRules';

const SEARCH = 'osprey.search_params';
const LIBRARY = 'osprey.library_params';
const TRAINING = 'osprey.training_params';
const DECOYS = '--decoys-in-library';
const DIGESTION = Object.keys(DIGESTION_OPTIONS.Osprey);

const SEARCH_LABEL = 'Osprey search parameters';
const LIBRARY_LABEL = 'Osprey library prediction options';
const TRAINING_LABEL = 'Osprey tuning options';

// An Osprey search: the gate of every check here.
const checked = (s: FormState): boolean =>
  searchEngineOf(s) === 'osprey' && s.values['msconvert_only'] !== true;

const isSet = (v: unknown): boolean => v !== undefined && v !== null && v !== '';

function nonEmptyString(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

const list = (options: readonly string[]): string => options.join(', ');
const one = (options: readonly string[]): boolean => options.length === 1;

// The options of each kind that a string holds and may not.
function misplacedInSearch(s: FormState) {
  const tokens = ospreyOptionTokens(optionStringOf(s, SEARCH));
  const held = (options: readonly string[]) => options.filter((o) => tokens.includes(o));
  return {
    own: held(Object.keys(OSPREY_OWN_PARAMS)),
    io: held(OSPREY_IO_AND_STEPS),
    library: held(OSPREY_LIBRARY_ONLY),
    modifications: held(OSPREY_MODIFICATION_OPTIONS),
    digestion: held(DIGESTION),
    tuning: held(OSPREY_TUNING_ONLY),
  };
}

function misplacedInLibrary(s: FormState): string[] {
  const tokens = ospreyOptionTokens(optionStringOf(s, LIBRARY));
  return [...Object.keys(OSPREY_OWN_PARAMS), ...OSPREY_IO_AND_STEPS, ...OSPREY_TUNING_ONLY, DECOYS].filter(
    (o) => tokens.includes(o),
  );
}

function misplacedInTraining(s: FormState): string[] {
  const tokens = ospreyOptionTokens(optionStringOf(s, TRAINING));
  return [
    ...Object.keys(OSPREY_OWN_PARAMS),
    ...OSPREY_IO_AND_STEPS,
    ...OSPREY_LIBRARY_ONLY,
    ...OSPREY_MODIFICATION_OPTIONS,
    ...DIGESTION,
    DECOYS,
  ].filter((o) => tokens.includes(o));
}

// osprey.search_params may not hold an option that has a field of its own,
// one the workflow passes itself, or one of another step.
const ruleSearchParamsOptions: CrossFieldRule = {
  id: 'osprey-search-params-options',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const found = misplacedInSearch(s);
    const parts: string[] = [];
    const fields: string[] = [SEARCH];
    if (found.own.length > 0) {
      parts.push(`${list(found.own)}: use the field of ${one(found.own) ? 'that setting' : 'those settings'} instead.`);
      fields.push(...found.own.map((o) => OSPREY_OWN_PARAMS[o]!));
    }
    if (found.io.length > 0) {
      parts.push(
        `${list(found.io)}: the workflow passes ${one(found.io) ? 'it' : 'them'} itself, or ` +
          `${one(found.io) ? 'it' : 'they'} would break the hand-off between its Osprey steps.` +
          (found.io.includes('--demux') ? ' To demultiplex overlapping windows, use msconvert.' : ''),
      );
    }
    if (found.library.length > 0) {
      parts.push(`${list(found.library)}: put ${one(found.library) ? 'it' : 'them'} in the ${LIBRARY_LABEL}.`);
      fields.push(LIBRARY);
    }
    if (found.modifications.length > 0) {
      parts.push(`${list(found.modifications)}: use the Modifications section.`);
      fields.push('modifications.variable', 'modifications.fixed');
    }
    if (found.digestion.length > 0) {
      parts.push(`${list(found.digestion)}: use the Peptides and charges section.`);
      fields.push(...found.digestion.map((o) => DIGESTION_OPTIONS.Osprey[o]!));
    }
    if (found.tuning.length > 0) {
      parts.push(`${list(found.tuning)}: put ${one(found.tuning) ? 'it' : 'them'} in the ${TRAINING_LABEL}.`);
      fields.push(TRAINING);
    }
    if (parts.length === 0) return null;
    return {
      message: `The ${SEARCH_LABEL} hold options that cannot be set there; the workflow stops on them. ${parts.join(' ')}`,
      fields,
    };
  },
};

const ruleLibraryParamsOptions: CrossFieldRule = {
  id: 'osprey-library-params-options',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const found = misplacedInLibrary(s);
    if (found.length === 0) return null;
    return {
      message:
        `${list(found)} cannot be set in the ${LIBRARY_LABEL}, which hold only the options of library ` +
        'prediction (instrument, collision energy, fragments). Search options have fields of their own or go in the ' +
        `${SEARCH_LABEL}, tuning options in the ${TRAINING_LABEL}; the inputs, the outputs and the device ` +
        "are the workflow's.",
      fields: [LIBRARY],
    };
  },
};

const ruleTrainingParamsOptions: CrossFieldRule = {
  id: 'osprey-training-params-options',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const found = misplacedInTraining(s);
    if (found.length === 0) return null;
    return {
      message:
        `${list(found)} cannot be set in the ${TRAINING_LABEL}, which hold only the options of tuning the ` +
        `prediction models. Prediction options go in the ${LIBRARY_LABEL}, search options have fields of ` +
        `their own or go in the ${SEARCH_LABEL}, and modifications, peptides and charges have sections of their own.`,
      fields: [TRAINING],
    };
  },
};

// An option Osprey does not have, a word that belongs to no option, an option
// without its value. The workflow reaches this check of a string only when
// the string holds no misplaced option (above), so neither does this rule:
// a misplaced option is not also called unknown.
const ruleOptionSyntax: CrossFieldRule = {
  id: 'osprey-option-syntax',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const parts: string[] = [];
    const fields: string[] = [];
    const inspect = (path: string, label: string, allowed: readonly string[]): void => {
      const problems = ospreyOptionSyntaxProblems(optionStringOf(s, path), [...allowed, ...OSPREY_LOGGING]);
      if (problems.length === 0) return;
      parts.push(`${label}: ${problems.join('; ')}.`);
      fields.push(path);
    };
    const search = misplacedInSearch(s);
    if (Object.values(search).every((found) => found.length === 0)) {
      inspect(SEARCH, SEARCH_LABEL, OSPREY_SEARCH_ONLY);
    }
    const libraryTokens = ospreyOptionTokens(optionStringOf(s, LIBRARY));
    const libraryHasShared = [...OSPREY_MODIFICATION_OPTIONS, ...DIGESTION].some((o) => libraryTokens.includes(o));
    if (misplacedInLibrary(s).length === 0 && !libraryHasShared) {
      inspect(LIBRARY, LIBRARY_LABEL, OSPREY_LIBRARY_ONLY);
    }
    if (misplacedInTraining(s).length === 0) {
      inspect(TRAINING, TRAINING_LABEL, OSPREY_TUNING_ONLY);
    }
    if (parts.length === 0) return null;
    return {
      message: `${parts.join(' ')} The workflow stops on this.`,
      fields,
    };
  },
};

const ruleNoEmpiricalLibrary: CrossFieldRule = {
  id: 'osprey-no-empirical-library',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const v = s.values['chromatogram_library_spectra_dir'];
    const set = nonEmptyString(v) !== null || (Array.isArray(v) && v.length > 0);
    if (!set) return null;
    return {
      message:
        'Osprey has no empirical-library search, and the workflow stops when empirical-library spectra are ' +
        'set. Clear that field, or use DIA-NN or EncyclopeDIA.',
      fields: ['chromatogram_library_spectra_dir', 'search_engine'],
    };
  },
};

const ruleLibraryFormat: CrossFieldRule = {
  id: 'osprey-library-format',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const library = spectralLibraryOf(s);
    if (library === null) return null;
    if (['.blib', '.tsv', '.parquet'].some((ext) => library.endsWith(ext))) return null;
    return {
      message:
        'Osprey reads a .blib, a DIA-NN .tsv or a DIA-NN 2 .parquet library, not an EncyclopeDIA library ' +
        '(.dlib, .elib) or a DIA-NN .speclib file. Leave the library empty to have Osprey predict one from ' +
        'the FASTA.',
      fields: ['spectral_library', 'search_engine'],
    };
  },
};

// Osprey predicts a library only from a file named .fasta or .fa.
const ruleFastaName: CrossFieldRule = {
  id: 'osprey-fasta-name',
  severity: 'error',
  check: (s) => {
    if (!checked(s) || spectralLibraryOf(s) !== null) return null;
    const fasta = nonEmptyString(s.values['fasta']);
    if (fasta === null || /\.(fa|fasta)$/.test(fasta.toLowerCase())) return null;
    return {
      message:
        'Osprey predicts a library only from a FASTA whose name ends in .fasta or .fa. Rename the file ' +
        '(and decompress it if it is compressed).',
      fields: ['fasta'],
    };
  },
};

const ruleFragmentToleranceUnit: CrossFieldRule = {
  id: 'osprey-fragment-tolerance-unit',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const tolerance = isSet(s.values['osprey.fragment_tolerance']);
    const unit = isSet(s.values['osprey.fragment_unit']);
    if (tolerance === unit) return null;
    return {
      message:
        `Set the Osprey fragment tolerance and its unit together, or neither: the ${tolerance ? 'unit' : 'tolerance'} ` +
        'is missing. With neither, Osprey uses its default for the resolution.',
      fields: tolerance
        ? ['osprey.fragment_unit', 'osprey.fragment_tolerance']
        : ['osprey.fragment_tolerance', 'osprey.fragment_unit'],
    };
  },
};

// With Osprey the switch names training files, and nothing is predicted when
// a library is given.
const ruleTrainingAndLibrary: CrossFieldRule = {
  id: 'osprey-training-and-library',
  severity: 'error',
  check: (s) => {
    if (!checked(s) || !carafeOn(s) || spectralLibraryOf(s) === null) return null;
    return {
      message:
        'With Osprey, training files and a spectral library of your own cannot be combined: nothing is ' +
        'predicted when a library is given. Turn the tuning off to search your library, or clear the ' +
        'library to have Osprey predict one.',
      fields: ['use_carafe', 'spectral_library'],
    };
  },
};

const ruleTrainingFileType: CrossFieldRule = {
  id: 'osprey-training-file-type',
  severity: 'error',
  check: (s) => {
    if (!checked(s) || !carafeOn(s) || s.values['carafe.source'] !== 'file') return null;
    const file = nonEmptyString(s.values['carafe.spectra_file']);
    if (file === null || file.endsWith('.raw') || file.endsWith('.mzML')) return null;
    return {
      message: 'The Osprey training file must be a .raw or .mzML file: Osprey cannot use Bruker data.',
      fields: ['carafe.spectra_file'],
    };
  },
};

// ---------------------------------------------------------------------------
// Warnings: what the workflow prints at startup and does not stop on
// ---------------------------------------------------------------------------

// Without a library and without training files Osprey predicts for an
// instrument and a collision energy nobody chose.
const ruleInstrumentAssumed: CrossFieldRule = {
  id: 'osprey-instrument-assumed',
  severity: 'warning',
  check: (s) => {
    if (!checked(s) || carafeOn(s) || spectralLibraryOf(s) !== null) return null;
    const tokens = ospreyOptionTokens(optionStringOf(s, LIBRARY));
    const assumed = [
      ...(tokens.includes('--ms-instrument') ? [] : ['an Orbitrap Eclipse']),
      ...(tokens.includes('--nce') ? [] : ['a collision energy of NCE 27']),
    ];
    if (assumed.length === 0) return null;
    return {
      message:
        `Osprey will predict the library for ${assumed.join(' and ')}, which may not be yours. Name a ` +
        'training file (recommended: Osprey reads both from it), or add --ms-instrument and --nce to the ' +
        `${LIBRARY_LABEL}.`,
      fields: ['use_carafe', LIBRARY],
    };
  },
};

const ruleLibraryWithoutDecoys: CrossFieldRule = {
  id: 'osprey-library-without-decoys',
  severity: 'warning',
  check: (s) => {
    if (!checked(s) || spectralLibraryOf(s) === null) return null;
    if (ospreyOptionTokens(optionStringOf(s, SEARCH)).includes(DECOYS)) return null;
    return {
      message:
        'Osprey will make the decoys for your spectral library itself. In tests more false matches then ' +
        'passed: an estimated 1.2 to 1.6% of the precursors at a threshold of 1%. A library Osprey predicts ' +
        `does not have this problem. If your library holds its decoys, add ${DECOYS} to the ${SEARCH_LABEL}.`,
      fields: ['spectral_library', SEARCH],
    };
  },
};

// A Nextflow memory string in bytes, or null when it is not one this reads.
function memoryBytes(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*\.?\s*([KMGTPE]?)B?\s*$/i.exec(value);
  if (match === null) return null;
  const power = ' KMGTPE'.indexOf((match[2] ?? '').toUpperCase() || ' ');
  return Number(match[1]) * 1024 ** power;
}

// The cap this form writes into its standard profile. With an uploaded
// profiles block the cap is the user's and is not known here.
const ruleMemoryCap: CrossFieldRule = {
  id: 'osprey-memory-cap',
  severity: 'warning',
  check: (s) => {
    if (!checked(s) || hasPreservedProfilesBlock(s.preservedOuterText)) return null;
    // As the profile will have it: an emptied field is the default again.
    const cap = profileValue(s, 'max_memory');
    const bytes = memoryBytes(cap);
    if (bytes === null || bytes >= 16 * 1024 ** 3) return null;
    return {
      message:
        `The memory cap is ${String(cap)} per task, and Osprey's scoring steps ask for at least 16 GB: an ` +
        'Orbitrap Astral file against a whole-proteome library ran out of memory under 12 GB. Raise ' +
        '"Maximum memory per task" to at least 16.GB if the machine allows it.',
      fields: ['max_memory'],
    };
  },
};

// With training files the instrument and the collision energy come from them.
const ruleInstrumentWithTraining: CrossFieldRule = {
  id: 'osprey-instrument-with-training',
  severity: 'warning',
  check: (s) => {
    if (!checked(s) || !carafeOn(s)) return null;
    const tokens = ospreyOptionTokens(optionStringOf(s, LIBRARY));
    const given = ['--nce', '--ms-instrument'].filter((o) => tokens.includes(o));
    if (given.length === 0) return null;
    const notes = [
      ...(given.includes('--nce')
        ? ['--nce applies only to the library the training files are searched with']
        : []),
      ...(given.includes('--ms-instrument')
        ? ['--ms-instrument is used in place of the instrument Osprey reads from the training files']
        : []),
    ];
    return {
      message:
        `With training files, ${notes.join(', and ')}. Remove ${one(given) ? 'it' : 'them'} from the ` +
        `${LIBRARY_LABEL} to have Osprey use what the files record.`,
      fields: [LIBRARY],
    };
  },
};

export const ospreyRules: readonly CrossFieldRule[] = [
  ruleSearchParamsOptions,
  ruleLibraryParamsOptions,
  ruleTrainingParamsOptions,
  ruleOptionSyntax,
  ruleNoEmpiricalLibrary,
  ruleLibraryFormat,
  ruleFastaName,
  ruleFragmentToleranceUnit,
  ruleTrainingAndLibrary,
  ruleTrainingFileType,
  ruleInstrumentAssumed,
  ruleLibraryWithoutDecoys,
  ruleMemoryCap,
  ruleInstrumentWithTraining,
];
