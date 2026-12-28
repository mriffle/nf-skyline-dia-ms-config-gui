import { describe, expect, it } from 'vitest';
import type { FormState } from '../../../params/paramMetadata';
import { inputDataCanAdvance } from '../screens/InputDataScreen';

// Next on the wizard's Input data screen. A batch is { name, paths }: read as
// { name, path }, as it was before a batch could span directories, Next
// stayed disabled for every batch map and the wizard could not be walked
// with named batches.

const state = (quant: unknown): FormState => ({
  mode: 'general',
  values: { quant_spectra_dir: quant },
  touched: { quant_spectra_dir: true },
});

describe('inputDataCanAdvance', () => {
  it('goes on with a single directory and with a list', () => {
    expect(inputDataCanAdvance(state({ kind: 'single', path: '/data' }))).toBe(true);
    expect(inputDataCanAdvance(state({ kind: 'list', paths: ['/a', '/b'] }))).toBe(true);
    expect(inputDataCanAdvance(state({ kind: 'single', path: '' }))).toBe(false);
  });

  it('goes on with named batches once one has a name and a path', () => {
    const batches = (name: string, paths: string[]) => ({ kind: 'batch-map', entries: [{ name, paths }] });
    expect(inputDataCanAdvance(state(batches('Plate1', ['/data/plate1'])))).toBe(true);
    expect(inputDataCanAdvance(state(batches('Plate1', ['', '/data/plate1b'])))).toBe(true);
    expect(inputDataCanAdvance(state(batches('Plate1', [''])))).toBe(false);
    expect(inputDataCanAdvance(state(batches('', ['/data/plate1'])))).toBe(false);
    expect(inputDataCanAdvance(state({ kind: 'batch-map', entries: [] }))).toBe(false);
  });

  it('asks a PDC study for its identifier', () => {
    const pdc: FormState = { mode: 'pdc', values: { 'pdc.study_id': 'PDC000504' }, touched: {} };
    expect(inputDataCanAdvance(pdc)).toBe(true);
    expect(inputDataCanAdvance({ ...pdc, values: {} })).toBe(false);
  });
});
