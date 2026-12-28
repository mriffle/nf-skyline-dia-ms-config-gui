// The workflow's table of modifications, and the facts of a configuration
// that its startup checks go by. A hand copy of modules/modifications.nf in
// the workflow (modification_table(), parse_modification_entries(),
// modification_library_source(), modification_supported()): nothing checks
// one against the other, so a change there is a change here.
//
// The columns hold whether a program has the modification, not its number in
// that program's table: the builder writes no program options.

import type { FormState } from './paramMetadata';
import { schemaDerived } from './schemaDerived.generated';

export interface ModificationRow {
  // How the user writes it: <UniMod title>@<site>.
  readonly entry: string;
  readonly name: string;
  readonly site: string;
  readonly unimod: number;
  readonly mass: number;
  // DIA-NN's site code for --var-mod; null when DIA-NN has none for the site.
  readonly diannSite: string | null;
  // Whether DIA-NN's library predictor knows the modification.
  readonly diannPredicts: boolean;
  // Whether Carafe has it in its table.
  readonly carafe: boolean;
  // Whether Cascadia's model searches it.
  readonly cascadia: boolean;
  // Whether Osprey's library predictor has it.
  readonly osprey: boolean;
  // What the picker calls the site.
  readonly siteLabel: string;
}

function row(
  name: string,
  site: string,
  unimod: number,
  mass: number,
  diannSite: string | null,
  diannPredicts: boolean,
  carafe: boolean,
  cascadia: boolean,
  osprey: boolean,
  siteLabel: string,
): ModificationRow {
  return {
    entry: `${name}@${site}`,
    name,
    site,
    unimod,
    mass,
    diannSite,
    diannPredicts,
    carafe,
    cascadia,
    osprey,
    siteLabel,
  };
}

// In the order of the workflow's table, which is the order of everything
// derived from it.
export const MODIFICATION_TABLE: readonly ModificationRow[] = [
  row('Carbamidomethyl', 'C', 4, 57.021464, 'C', true, true, true, true, 'C'),
  row('Oxidation', 'M', 35, 15.994915, 'M', true, true, true, true, 'M'),
  row('Phospho', 'S', 21, 79.966331, 'S', true, true, false, true, 'S'),
  row('Phospho', 'T', 21, 79.966331, 'T', true, true, false, true, 'T'),
  row('Phospho', 'Y', 21, 79.966331, 'Y', true, true, false, true, 'Y'),
  row('GG', 'K', 121, 114.042927, 'K', true, true, false, true, 'K'),
  row('Deamidated', 'N', 7, 0.984016, 'N', true, true, true, true, 'N'),
  row('Deamidated', 'Q', 7, 0.984016, 'Q', true, true, true, true, 'Q'),
  row('Acetyl', 'Protein_N-term', 1, 42.010565, '*n', true, true, false, true, 'protein N-terminus'),
  row('Acetyl', 'K', 1, 42.010565, 'K', false, true, false, true, 'K'),
  row('Gln->pyro-Glu', 'N-term:Q', 28, -17.026549, null, false, false, false, true, 'Q at a peptide N-terminus'),
  row('Glu->pyro-Glu', 'N-term:E', 27, -18.010565, null, false, false, false, true, 'E at a peptide N-terminus'),
  row('Methyl', 'K', 34, 14.01565, 'K', false, false, false, false, 'K'),
  row('Methyl', 'R', 34, 14.01565, 'R', false, false, false, false, 'R'),
  row('Dimethyl', 'K', 36, 28.0313, 'K', false, false, false, false, 'K'),
  row('Dimethyl', 'R', 36, 28.0313, 'R', false, false, false, false, 'R'),
  row('Trimethyl', 'K', 37, 42.04695, 'K', false, false, false, false, 'K'),
  row('Trimethyl', 'R', 37, 42.04695, 'R', false, false, false, false, 'R'),
];

// Names that are accepted for a UniMod title.
const NAME_ALIASES: Readonly<Record<string, string>> = { GlyGly: 'GG' };

export const DEFAULT_FIXED_ENTRY = 'Carbamidomethyl@C';

const KNOWN_NAMES: readonly string[] = [...new Set(MODIFICATION_TABLE.map((r) => r.name))];

export interface ModificationProblem {
  // The entry as it is in the list.
  readonly text: string;
  readonly message: string;
}

export interface ParsedModifications {
  // The rows asked for, in the order of the table and each once.
  readonly rows: readonly ModificationRow[];
  // Entries that are not written as <name>@<sites> or are not in the table.
  readonly problems: readonly ModificationProblem[];
}

// The rows a list of entries asks for. `Phospho@STY` and the three entries
// `Phospho@S`, `Phospho@T`, `Phospho@Y` give the same rows. An entry with a
// site the table lacks contributes the rows it does have, as in the workflow,
// and a problem.
export function parseModificationEntries(value: unknown): ParsedModifications {
  const entries: readonly unknown[] = Array.isArray(value) ? value : [];
  const wanted = new Set<string>();
  const problems: ModificationProblem[] = [];
  for (const raw of entries) {
    const text = typeof raw === 'string' ? raw : String(raw);
    const match = /^([^@\s]+)@(\S+)$/.exec(text);
    if (!match) {
      problems.push({ text, message: `'${text}' is not written as <name>@<sites>.` });
      continue;
    }
    const givenName = match[1]!;
    const siteText = match[2]!;
    const name = NAME_ALIASES[givenName] ?? givenName;
    let sites: string[];
    if (/^[A-Z]+$/.test(siteText)) {
      sites = [...new Set(siteText.split(''))];
    } else if (
      siteText === 'Protein_N-term' ||
      siteText === 'N-term' ||
      /^N-term:[A-Z]$/.test(siteText)
    ) {
      sites = [siteText];
    } else {
      problems.push({ text, message: `'${text}': '${siteText}' is not a site.` });
      continue;
    }
    if (!KNOWN_NAMES.includes(name)) {
      const sameLetters = KNOWN_NAMES.find((n) => n.toLowerCase() === name.toLowerCase());
      problems.push({
        text,
        message:
          `'${text}': no modification named '${givenName}' is in the workflow's table.` +
          (sameLetters ? ` Names are written as UniMod writes them: '${sameLetters}'.` : ''),
      });
      continue;
    }
    for (const site of sites) {
      const found = MODIFICATION_TABLE.find((r) => r.name === name && r.site === site);
      if (found) {
        wanted.add(found.entry);
      } else {
        const has = MODIFICATION_TABLE.filter((r) => r.name === name)
          .map((r) => r.entry)
          .join(', ');
        problems.push({
          text,
          message: `'${text}': the workflow's table has no '${name}@${site}'. It has ${has}.`,
        });
      }
    }
  }
  return { rows: MODIFICATION_TABLE.filter((r) => wanted.has(r.entry)), problems };
}

// One way to write a set of rows: the modifications in the order of the
// table, the residue letters of one modification in one entry (`Phospho@STY`).
export function canonicalModificationEntries(rows: readonly ModificationRow[]): string[] {
  const wanted = new Set(rows.map((r) => r.entry));
  const out: string[] = [];
  const done = new Set<string>();
  for (const r of MODIFICATION_TABLE) {
    if (!wanted.has(r.entry) || done.has(r.entry)) continue;
    if (!/^[A-Z]$/.test(r.site)) {
      out.push(r.entry);
      done.add(r.entry);
      continue;
    }
    const letters = MODIFICATION_TABLE.filter(
      (o) => o.name === r.name && /^[A-Z]$/.test(o.site) && wanted.has(o.entry),
    );
    for (const o of letters) done.add(o.entry);
    out.push(`${r.name}@${letters.map((o) => o.site).join('')}`);
  }
  return out;
}

// A list as the file gets it: canonical when every entry is in the table,
// as it is otherwise (validation then blocks the download).
export function normalizeModificationList(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const parsed = parseModificationEntries(value);
  if (parsed.problems.length > 0) return value;
  return canonicalModificationEntries(parsed.rows);
}

// ---------------------------------------------------------------------------
// Facts of a configuration, read as the generated file will state them
// ---------------------------------------------------------------------------

function writtenString(s: FormState, path: string): string | null {
  const v = s.values[path];
  return s.touched[path] === true && typeof v === 'string' && v !== '' ? v : null;
}

// The search engine as the workflow compares it: lower case, 'null' for a run
// without a search. An unset field is written as 'diann' (search_engine is
// always written, and that is the builder's default).
export function searchEngineOf(s: FormState): string {
  const v = s.values['search_engine'];
  if (v === null) return 'null';
  if (typeof v !== 'string') return 'diann';
  return v.toLowerCase().trim();
}

// True when the file sets a Carafe input, which is what makes the workflow
// run Carafe. Follows the emitter's Carafe gate: Carafe on, and the input of
// the selected source. Used to read a configuration that was loaded
// (legacyModifications.ts); for the form's own state see carafeOn.
export function carafeInputWritten(s: FormState): boolean {
  if (s.values['use_carafe'] !== true) return false;
  const source = s.values['carafe.source'];
  if (source === 'file') return writtenString(s, 'carafe.spectra_file') !== null;
  if (source === 'dir') return writtenString(s, 'carafe.spectra_dir') !== null;
  if (s.mode !== 'pdc') return false;
  if (source === 'pdc-files') {
    const v = s.values['carafe.pdc_files'];
    return (
      s.touched['carafe.pdc_files'] === true &&
      ((typeof v === 'string' && v !== '') || (Array.isArray(v) && v.length > 0))
    );
  }
  if (source === 'pdc-sample') {
    return s.touched['carafe.pdc_n_files'] === true && typeof s.values['carafe.pdc_n_files'] === 'number';
  }
  return false;
}

// True when the Carafe switch is on: Carafe makes the library of the run.
// The form cannot be downloaded with the switch on and no Carafe input
// written (the `carafe-source-required` and `carafe-input-matches-source`
// rules), so wherever a file can leave the form this is carafeInputWritten.
// The rules and the picker go by the switch, so that they do not name
// another program while the user is still filling in the Carafe input.
// With Osprey the same switch names training files and the Carafe step does
// not run: for "Carafe runs" see carafeStepRuns in paramMetadata.ts.
export function carafeOn(s: FormState): boolean {
  return s.values['use_carafe'] === true;
}

export function spectralLibraryOf(s: FormState): string | null {
  return writtenString(s, 'spectral_library');
}

export type LibrarySource = 'diann' | 'carafe' | 'osprey' | 'cascadia' | 'user';

// What makes the spectral library of the run, which decides whose list a
// modification must be in.
export function librarySourceOf(s: FormState): LibrarySource {
  const engine = searchEngineOf(s);
  if (engine === 'cascadia') return 'cascadia';
  // Osprey predicts its own library unless it is given one, whatever the
  // switch says: with Osprey the switch names training files, and the Carafe
  // step does not run.
  if (engine === 'osprey') return spectralLibraryOf(s) === null ? 'osprey' : 'user';
  if (carafeOn(s)) return 'carafe';
  if (engine === 'diann' && spectralLibraryOf(s) === null) return 'diann';
  return 'user';
}

export const LIBRARY_SOURCE_PROGRAM: Readonly<Record<LibrarySource, string>> = {
  diann: "DIA-NN's library predictor",
  carafe: 'Carafe',
  osprey: "Osprey's library predictor",
  cascadia: "Cascadia's model",
  user: 'a spectral library of your own',
};

// Whether the program that makes the library can do a row. A library of the
// user's is searched as it is, so every row is accepted for it.
export function modificationSupported(
  r: ModificationRow,
  source: LibrarySource,
  engine: string,
): boolean {
  if (source === 'diann') return r.diannPredicts;
  if (source === 'carafe') {
    // Carafe stops when it writes a protein N-terminal acetyl in
    // EncyclopeDIA's library format.
    if (r.entry === 'Acetyl@Protein_N-term' && engine === 'encyclopedia') return false;
    return r.carafe;
  }
  if (source === 'osprey') return r.osprey;
  if (source === 'cascadia') return r.cascadia;
  return true;
}

// The one exception to "a library of the user's may hold anything": the
// converter that a .blib goes through before a DIA-NN or an EncyclopeDIA
// search gives trimethyl, and pyro-Glu from glutamic acid, the wrong mass.
export function refusedWithBlib(r: ModificationRow, s: FormState): boolean {
  if (r.name !== 'Trimethyl' && r.entry !== 'Glu->pyro-Glu@N-term:E') return false;
  const engine = searchEngineOf(s);
  return (
    librarySourceOf(s) === 'user' &&
    (engine === 'diann' || engine === 'encyclopedia') &&
    (spectralLibraryOf(s) ?? '').endsWith('.blib')
  );
}

// The DIA-NN image of the configuration: the field's value, else the
// workflow's default.
export function diannImageOf(s: FormState): string {
  return writtenString(s, 'images.diann') ?? String(schemaDerived['images.diann']?.defaultValue ?? '');
}

// True for DIA-NN 2 and later. A tag with no recognizable version counts as
// one, as in the workflow.
export function diannIsVersion2(image: string): boolean {
  const tag = image.split(':').filter((t) => t !== '').pop() ?? '';
  const match = /(\d+)\.(\d+)/.exec(tag);
  return match === null || Number(match[1]) >= 2;
}

// The DIA-NN version as the image tag writes it, for a message.
export function diannVersionText(image: string): string {
  const tag = image.split(':').filter((t) => t !== '').pop() ?? '';
  const match = /\d+(\.\d+)+/.exec(tag);
  return match ? match[0] : tag;
}

// The two lists of a configuration. An unset fixed list is the default.
export function fixedModificationsOf(s: FormState): ParsedModifications {
  const v = s.values['modifications.fixed'];
  return parseModificationEntries(Array.isArray(v) ? v : [DEFAULT_FIXED_ENTRY]);
}

// The variable list is written only when it was set.
export function variableModificationsOf(s: FormState): ParsedModifications {
  return parseModificationEntries(
    s.touched['modifications.variable'] === true ? s.values['modifications.variable'] : [],
  );
}
