// How the workflow reads the option strings of its programs, for the rules
// that refuse an option there. A port of option_string_words() in the
// workflow's modules/modifications.nf.

import type { FormState } from './paramMetadata';
import { getEffectiveDefault, paramMetadataByPath } from './paramMetadata';

export type OptionProgram = 'DIA-NN' | 'Carafe' | 'Osprey' | 'EncyclopeDIA';

// The string as the run gets it: the field's value, else the default.
export function optionStringOf(s: FormState, path: string): string {
  const v = s.values[path];
  if (typeof v === 'string') return v;
  const meta = paramMetadataByPath[path];
  const fallback = meta ? getEffectiveDefault(meta) : undefined;
  return typeof fallback === 'string' ? fallback : '';
}

// The words of a string, with each option in the spelling the lists have.
export function optionWords(program: OptionProgram, text: string): string[] {
  const words = text.split(/\s+/).filter((t) => t !== '');
  const name = (t: string): string => (t.includes('=') ? t.slice(0, t.indexOf('=')) : t);
  // Carafe's parser takes -name=value and --name for -name.
  if (program === 'Carafe') return words.map(name).map((t) => (t.startsWith('--') ? t.slice(1) : t));
  // Osprey reads --name=value as --name, and an underscore in a long option
  // as a hyphen.
  if (program === 'Osprey') return words.map(name).map((t) => (t.startsWith('--') ? t.replace(/_/g, '-') : t));
  return words;
}
