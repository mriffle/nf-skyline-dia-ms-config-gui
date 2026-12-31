// Which peptides the run looks for: the workflow's digestion.* and
// precursors.* parameters. A hand copy of what modules/digestion.nf and
// digestion_option_parameters() (modules/modifications.nf) in the workflow
// have: nothing checks one against the other, so a change there is a change
// here (CLAUDE.md §15). The limits and defaults come from the schema.

import type { FormState } from './paramMetadata';
import { schemaDerived } from './schemaDerived.generated';
import type { OptionProgram } from './optionStrings';

export const DIGESTION_PATHS = [
  'digestion.enzyme',
  'digestion.missed_cleavages',
  'digestion.min_length',
  'digestion.max_length',
  'precursors.min_charge',
  'precursors.max_charge',
] as const;

export type DigestionPath = (typeof DIGESTION_PATHS)[number];

export const digestionDefault = (path: DigestionPath): unknown => schemaDerived[path]?.defaultValue;

// The defaults, for the seed of a new form: the generated file always states
// all six.
export const digestionDefaults = (): Record<string, unknown> =>
  Object.fromEntries(DIGESTION_PATHS.map((p) => [p, digestionDefault(p)]));

// A setting as the file will state it: the field's value, else the default
// (a number field that was emptied holds undefined).
export const digestionValue = (s: FormState, path: DigestionPath): unknown => s.values[path] ?? digestionDefault(path);

// The enzymes by what they cut: enzyme_table() in the workflow.
export const ENZYME_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'trypsin', label: 'trypsin (after K and R, not before P)' },
  { value: 'trypsin/p', label: 'trypsin/p (after K and R, also before P)' },
  { value: 'lys-c', label: 'lys-c (after K, not before P)' },
  { value: 'lys-c/p', label: 'lys-c/p (after K, also before P)' },
  { value: 'lys-n', label: 'lys-n (before K)' },
  { value: 'arg-c', label: 'arg-c (after R, not before P)' },
  { value: 'asp-n', label: 'asp-n (before D)' },
  { value: 'glu-c', label: 'glu-c (after E only, also before P)' },
  { value: 'chymotrypsin', label: 'chymotrypsin (after F, W, Y and L, not before P)' },
];

// Each program's own options for these settings, and the setting that has
// taken the place of each. The workflow writes them and stops when it finds
// one in an option string.
export const DIGESTION_OPTIONS: Readonly<Record<OptionProgram, Readonly<Record<string, DigestionPath>>>> = {
  'DIA-NN': {
    '--cut': 'digestion.enzyme',
    '--missed-cleavages': 'digestion.missed_cleavages',
    '--min-pep-len': 'digestion.min_length',
    '--max-pep-len': 'digestion.max_length',
    '--min-pr-charge': 'precursors.min_charge',
    '--max-pr-charge': 'precursors.max_charge',
  },
  Carafe: {
    '-enzyme': 'digestion.enzyme',
    '-miss_c': 'digestion.missed_cleavages',
    '-minLength': 'digestion.min_length',
    '-maxLength': 'digestion.max_length',
    '-min_pep_charge': 'precursors.min_charge',
    '-max_pep_charge': 'precursors.max_charge',
  },
  Osprey: {
    '--enzyme': 'digestion.enzyme',
    '--miss-c': 'digestion.missed_cleavages',
    '--min-length': 'digestion.min_length',
    '--max-length': 'digestion.max_length',
    '--min-pep-charge': 'precursors.min_charge',
    '--max-pep-charge': 'precursors.max_charge',
  },
  EncyclopeDIA: { '-enzyme': 'digestion.enzyme' },
};
