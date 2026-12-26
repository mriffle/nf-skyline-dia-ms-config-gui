import { describe, expect, it } from 'vitest';
import type { FormState, Mode } from '../paramMetadata';
import {
  MODIFICATION_TABLE,
  canonicalModificationEntries,
  carafeInputWritten,
  diannIsVersion2,
  diannVersionText,
  librarySourceOf,
  modificationSupported,
  normalizeModificationList,
  parseModificationEntries,
  searchEngineOf,
} from '../modifications';

function makeState(values: Record<string, unknown> = {}, mode: Mode = 'general'): FormState {
  const touched: Record<string, boolean> = {};
  for (const k of Object.keys(values)) touched[k] = true;
  return { mode, values, touched };
}

const entries = (value: unknown): string[] => parseModificationEntries(value).rows.map((r) => r.entry);

describe('the copy of the workflow table', () => {
  it('has the 18 rows of the workflow, each entry once', () => {
    expect(MODIFICATION_TABLE).toHaveLength(18);
    expect(new Set(MODIFICATION_TABLE.map((r) => r.entry)).size).toBe(18);
  });

  it('gives each program the modifications the workflow documents for it', () => {
    const can = (pick: (r: (typeof MODIFICATION_TABLE)[number]) => boolean): string[] =>
      MODIFICATION_TABLE.filter(pick).map((r) => r.entry);
    expect(can((r) => r.diannPredicts)).toEqual([
      'Carbamidomethyl@C', 'Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'GG@K',
      'Deamidated@N', 'Deamidated@Q', 'Acetyl@Protein_N-term',
    ]);
    expect(can((r) => r.carafe)).toEqual([
      'Carbamidomethyl@C', 'Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y', 'GG@K',
      'Deamidated@N', 'Deamidated@Q', 'Acetyl@Protein_N-term', 'Acetyl@K',
    ]);
    expect(can((r) => r.cascadia)).toEqual([
      'Carbamidomethyl@C', 'Oxidation@M', 'Deamidated@N', 'Deamidated@Q',
    ]);
    // DIA-NN has no site code for a residue at the peptide N-terminus only.
    expect(can((r) => r.diannSite === null)).toEqual(['Gln->pyro-Glu@N-term:Q', 'Glu->pyro-Glu@N-term:E']);
  });
});

describe('parseModificationEntries', () => {
  it('reads residue letters as one row each, in the order of the table', () => {
    expect(entries(['Phospho@YTS', 'Oxidation@M'])).toEqual([
      'Oxidation@M', 'Phospho@S', 'Phospho@T', 'Phospho@Y',
    ]);
    expect(entries(['Phospho@S', 'Phospho@T', 'Phospho@Y'])).toEqual(entries(['Phospho@STY']));
  });

  it('accepts GlyGly for GG, and the terminus sites', () => {
    expect(entries(['GlyGly@K'])).toEqual(['GG@K']);
    expect(entries(['Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q'])).toEqual([
      'Acetyl@Protein_N-term', 'Gln->pyro-Glu@N-term:Q',
    ]);
  });

  it('reports what the workflow refuses', () => {
    const problems = (v: unknown): number => parseModificationEntries(v).problems.length;
    expect(problems(['Oxidation'])).toBe(1); // not <name>@<sites>
    expect(problems(['Oxidation@m'])).toBe(1); // not a site
    expect(problems(['Sulfo@Y'])).toBe(1); // unknown name
    expect(problems(['oxidation@M'])).toBe(1); // case must match
    expect(problems(['Oxidation@K'])).toBe(1); // no such row
    // The schema's pattern lets these two through; the table has no such row.
    expect(problems(['Acetyl@N-term'])).toBe(1);
    expect(problems(['Phospho@N-term:S'])).toBe(1);
    expect(problems(['Oxidation@M', 'Phospho@STY'])).toBe(0);
    expect(parseModificationEntries(['oxidation@M']).problems[0]!.message).toContain("'Oxidation'");
  });

  it('keeps the rows an entry does have when one of its sites is not in the table', () => {
    const parsed = parseModificationEntries(['Phospho@STK']);
    expect(parsed.rows.map((r) => r.entry)).toEqual(['Phospho@S', 'Phospho@T']);
    expect(parsed.problems).toHaveLength(1);
  });

  it('reads no list as no modification', () => {
    expect(parseModificationEntries(undefined)).toEqual({ rows: [], problems: [] });
    expect(parseModificationEntries(null)).toEqual({ rows: [], problems: [] });
  });
});

describe('canonical form', () => {
  it('writes the residue letters of one modification in one entry, in table order', () => {
    const rows = parseModificationEntries(['Phospho@Y', 'Acetyl@K', 'Phospho@S', 'Acetyl@Protein_N-term', 'Methyl@R', 'Methyl@K']).rows;
    expect(canonicalModificationEntries(rows)).toEqual([
      'Phospho@SY', 'Acetyl@Protein_N-term', 'Acetyl@K', 'Methyl@KR',
    ]);
  });

  it('is stable: the canonical list parses to the same rows', () => {
    const all = canonicalModificationEntries(MODIFICATION_TABLE);
    expect(entries(all)).toEqual(MODIFICATION_TABLE.map((r) => r.entry));
    expect(normalizeModificationList(all)).toEqual(all);
  });

  it('leaves a list with an entry outside the table as it is', () => {
    expect(normalizeModificationList(['Phospho@Y', 'Sulfo@Y', 'Phospho@S'])).toEqual(['Phospho@Y', 'Sulfo@Y', 'Phospho@S']);
    expect(normalizeModificationList([])).toEqual([]);
  });
});

describe('what makes the library', () => {
  const CARAFE = { use_carafe: true, 'carafe.source': 'file', 'carafe.spectra_file': '/t.mzML' };

  it('follows modification_library_source() of the workflow', () => {
    expect(librarySourceOf(makeState({ search_engine: 'diann' }))).toBe('diann');
    expect(librarySourceOf(makeState({ search_engine: 'DiaNN' }))).toBe('diann');
    expect(librarySourceOf(makeState({ search_engine: 'diann', spectral_library: '/l.tsv' }))).toBe('user');
    expect(librarySourceOf(makeState({ search_engine: 'encyclopedia', spectral_library: '/l.dlib' }))).toBe('user');
    expect(librarySourceOf(makeState({ search_engine: null, spectral_library: '/l.blib' }))).toBe('user');
    expect(librarySourceOf(makeState({ search_engine: 'cascadia' }))).toBe('cascadia');
    expect(librarySourceOf(makeState({ search_engine: 'cascadia', ...CARAFE }))).toBe('cascadia');
    // A Carafe input decides, also beside a library and also without a search.
    expect(librarySourceOf(makeState({ search_engine: 'diann', spectral_library: '/l.tsv', ...CARAFE }))).toBe('carafe');
    expect(librarySourceOf(makeState({ search_engine: 'encyclopedia', ...CARAFE }))).toBe('carafe');
    expect(librarySourceOf(makeState({ search_engine: null, ...CARAFE }))).toBe('carafe');
  });

  it('goes by the Carafe switch, also before the Carafe input is given', () => {
    expect(librarySourceOf(makeState({ search_engine: 'diann', use_carafe: true }))).toBe('carafe');
    expect(librarySourceOf(makeState({ search_engine: 'diann', use_carafe: false, 'carafe.spectra_file': '/t.mzML' }))).toBe('diann');
  });

  it('counts a Carafe input only when the file will have it', () => {
    expect(carafeInputWritten(makeState(CARAFE))).toBe(true);
    expect(carafeInputWritten(makeState({ ...CARAFE, use_carafe: false }))).toBe(false);
    // The input of another source than the selected one is not written.
    expect(carafeInputWritten(makeState({ ...CARAFE, 'carafe.source': 'dir' }))).toBe(false);
    expect(carafeInputWritten(makeState({ use_carafe: true }))).toBe(false);
    const sample = { use_carafe: true, 'carafe.source': 'pdc-sample', 'carafe.pdc_n_files': 3 };
    expect(carafeInputWritten(makeState(sample, 'pdc'))).toBe(true);
    expect(carafeInputWritten(makeState(sample, 'general'))).toBe(false);
  });

  it('reads an unset search engine as the DIA-NN the file will name', () => {
    expect(searchEngineOf(makeState())).toBe('diann');
    expect(searchEngineOf(makeState({ search_engine: null }))).toBe('null');
  });

  it('refuses Acetyl@Protein_N-term for Carafe with an EncyclopeDIA search only', () => {
    const acetyl = MODIFICATION_TABLE.find((r) => r.entry === 'Acetyl@Protein_N-term')!;
    expect(modificationSupported(acetyl, 'carafe', 'diann')).toBe(true);
    expect(modificationSupported(acetyl, 'carafe', 'null')).toBe(true);
    expect(modificationSupported(acetyl, 'carafe', 'encyclopedia')).toBe(false);
  });

  it('accepts every row for a library of the user', () => {
    expect(MODIFICATION_TABLE.every((r) => modificationSupported(r, 'user', 'diann'))).toBe(true);
  });
});

describe('DIA-NN version of an image', () => {
  it('reads the version from the tag; a tag without one counts as DIA-NN 2', () => {
    expect(diannIsVersion2('quay.io/protio/diann:1.8.1')).toBe(false);
    expect(diannIsVersion2('quay.io/protio/diann:1.9.2')).toBe(false);
    expect(diannIsVersion2('my/diann:2.3.0')).toBe(true);
    expect(diannIsVersion2('localhost:5000/diann:2.1')).toBe(true);
    expect(diannIsVersion2('my/diann:latest')).toBe(true);
    expect(diannIsVersion2('my/diann')).toBe(true);
    expect(diannVersionText('quay.io/protio/diann:1.8.1')).toBe('1.8.1');
    expect(diannVersionText('my/diann:latest')).toBe('latest');
  });
});
