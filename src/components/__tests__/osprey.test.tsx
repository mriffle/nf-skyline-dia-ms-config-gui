// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { Field } from '../form/Field';
import { Section } from '../form/Section';
import { useStore } from '../../state/store';
import { createDefaultState } from '../../state/formState';
import { sections } from '../../params/sections';
import { paramMetadataByPath, resolveText } from '../../params/paramMetadata';
import { visibleWizardScreens } from '../wizard/flow';
import { SearchEngineScreen } from '../wizard/screens/SearchEngineScreen';
import { LibraryStrategyScreen, libraryStrategyCanAdvance } from '../wizard/screens/LibraryStrategyScreen';
import { CarafeInputScreen } from '../wizard/screens/CarafeInputScreen';

// Osprey in the form and in the wizard (CLAUDE.md §14). The rules have their
// own tests (validation/__tests__/ospreyRules.test.ts).

const set = (path: string, value: unknown): void => act(() => useStore.getState().setValue(path, value));
const values = (): Record<string, unknown> => useStore.getState().values;
const section = (id: string) => sections.find((s) => s.id === id)!;
const labels = (): string[] => Array.from(document.querySelectorAll('label')).map((l) => l.textContent ?? '');
const shown = (text: string): boolean => labels().some((l) => l.includes(text));

beforeEach(() => {
  localStorage.clear();
  act(() => {
    useStore.setState({ ...createDefaultState(), migrationNotes: undefined, showAdvanced: false });
  });
  set('use_carafe', false);
  set('search_engine', 'osprey');
});

describe('the search section with Osprey', () => {
  it('shows the Osprey settings under their own heading, and none of another engine', () => {
    act(() => useStore.setState({ showAdvanced: true }));
    render(<Section section={section('search')} />);
    expect(screen.getByRole('heading', { name: 'Osprey' })).toBeInTheDocument();
    for (const label of [
      'Osprey: resolution',
      'Osprey: fragment tolerance',
      'Osprey: fragment tolerance unit',
      'Osprey: run-level FDR',
      'Osprey: experiment-level FDR',
      'Osprey: protein FDR',
      'Osprey: FDR level',
      'Osprey: shared peptides',
      'Osprey search parameters',
      'Osprey library prediction options',
      'Osprey tuning options',
    ]) {
      expect(shown(label), label).toBe(true);
    }
    expect(shown('DIA-NN')).toBe(false);
    expect(shown('EncyclopeDIA')).toBe(false);
    expect(shown('Cascadia')).toBe(false);
  });

  it('keeps the eight less common settings behind "Show advanced options"', () => {
    render(<Section section={section('search')} />);
    expect(shown('Osprey: resolution')).toBe(true);
    expect(shown('Osprey: fragment tolerance')).toBe(true);
    expect(shown('Osprey: run-level FDR')).toBe(false);
    expect(shown('Osprey search parameters')).toBe(false);
  });

  it('shows no Osprey setting with another engine', () => {
    set('search_engine', 'diann');
    act(() => useStore.setState({ showAdvanced: true }));
    render(<Section section={section('search')} />);
    expect(shown('Osprey')).toBe(false);
  });

  it('offers the resolution and the unit from the schema, and writes what is picked', () => {
    render(<Field path="osprey.resolution" />);
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['auto', 'hram', 'unit']));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'hram' } });
    expect(values()['osprey.resolution']).toBe('hram');
    expect(useStore.getState().touched['osprey.resolution']).toBe(true);
  });
});

describe('the engine select', () => {
  it("shows Osprey for the capital spelling a file may have, and keeps that spelling", () => {
    set('search_engine', 'Osprey');
    render(<Field path="search_engine" />);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('osprey');
    expect(values()['search_engine']).toBe('Osprey');
  });

  it('does the same for the other engines with two spellings', () => {
    set('search_engine', 'EncyclopeDIA');
    render(<Field path="search_engine" />);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('encyclopedia');
  });
});

describe('the spectral library field', () => {
  it('suggests a library Osprey reads, not a .dlib', () => {
    render(<Field path="spectral_library" />);
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', '/path/to/library.blib');
  });

  it('keeps its own suggestion with another engine', () => {
    set('search_engine', 'diann');
    render(<Field path="spectral_library" />);
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', '/path/to/library.dlib');
  });
});

describe('the glob and regex radios of a file-matching field', () => {
  const radio = (name: string): HTMLInputElement => screen.getByRole('radio', { name }) as HTMLInputElement;

  it('follow a value that arrives while the field is on the page (a config that is loaded)', () => {
    render(<Field path="quant_spectra_files" />);
    expect(radio('Use glob').checked).toBe(true);
    set('quant_spectra_regex', '^a.+\\.raw$');
    expect(radio('Use regex').checked).toBe(true);
    act(() => useStore.getState().clearValue('quant_spectra_regex'));
    set('quant_spectra_glob', '*.mzML');
    expect(radio('Use glob').checked).toBe(true);
  });

  it('keep the radio that was clicked while both boxes are empty, and clear the other value on a switch', () => {
    render(<Field path="quant_spectra_files" />);
    fireEvent.click(radio('Use regex'));
    expect(radio('Use regex').checked).toBe(true);
    set('quant_spectra_regex', 'x');
    fireEvent.click(radio('Use glob'));
    expect(radio('Use glob').checked).toBe(true);
    expect('quant_spectra_regex' in values()).toBe(false);
  });
});

describe('the fragment tolerance unit', () => {
  it('can be taken back: "neither" is a state the form must be able to return to', () => {
    render(<Field path="osprey.fragment_unit" />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    // Nothing picked yet: the placeholder, and no way to pick "not set".
    expect(screen.queryByRole('option', { name: '(not set)' })).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'ppm' } });
    expect(values()['osprey.fragment_unit']).toBe('ppm');
    fireEvent.change(select, { target: { value: '' } });
    expect(values()['osprey.fragment_unit']).toBeUndefined();
  });

  it('is the only select with that choice', () => {
    set('osprey.resolution', 'hram');
    render(<Field path="osprey.resolution" />);
    expect(screen.queryByRole('option', { name: '(not set)' })).not.toBeInTheDocument();
  });
});

describe('the library section with Osprey: the Carafe switch names training files', () => {
  it('reads as tuning, with the file fields under an Osprey heading', () => {
    set('use_carafe', true);
    set('carafe.source', 'file');
    render(<Section section={section('library')} />);
    expect(shown("Tune Osprey's prediction on your files")).toBe(true);
    expect(shown('Generate a library with Carafe')).toBe(false);
    expect(screen.getByRole('heading', { name: 'Osprey training files' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Carafe input' })).not.toBeInTheDocument();
    expect(shown('Training file')).toBe(true);
    expect(shown('Carafe: single spectra file')).toBe(false);
  });

  it('has no field of the Carafe step, which does not run', () => {
    set('use_carafe', true);
    set('carafe.source', 'dir');
    act(() => useStore.setState({ showAdvanced: true }));
    render(<Section section={section('library')} />);
    expect(shown('Training files directory')).toBe(true);
    expect(shown('Training file matching')).toBe(true);
    for (const gone of ['Carafe: peptide results file', 'Carafe FASTA', 'Carafe DIA-NN FASTA', 'Carafe CLI options']) {
      expect(shown(gone), gone).toBe(false);
    }
    expect(shown('Osprey: use GPU for prediction')).toBe(true);
  });

  it('shows the same fields under their Carafe names with another engine', () => {
    set('search_engine', 'diann');
    set('use_carafe', true);
    set('carafe.source', 'file');
    act(() => useStore.setState({ showAdvanced: true }));
    render(<Section section={section('library')} />);
    expect(shown('Generate a library with Carafe')).toBe(true);
    expect(shown('Carafe: single spectra file')).toBe(true);
    expect(shown('Carafe CLI options')).toBe(true);
    expect(shown('Carafe: use GPU')).toBe(true);
  });

  it('offers the GPU without training files while Osprey predicts, and not beside a library', () => {
    act(() => useStore.setState({ showAdvanced: true }));
    const { unmount } = render(<Section section={section('library')} />);
    expect(shown('Osprey: use GPU for prediction')).toBe(true);
    unmount();
    set('spectral_library', '/lib/a.blib');
    render(<Section section={section('library')} />);
    expect(shown('Osprey: use GPU for prediction')).toBe(false);
  });

  it('hides the DIA-NN settings that a Carafe run shows: no DIA-NN step runs for Osprey', () => {
    set('use_carafe', true);
    const state = useStore.getState();
    for (const path of ['images.diann', 'diann.mass_acc', 'diann.fasta_digest_params', 'diann.site_scoring']) {
      expect(paramMetadataByPath[path]!.visibleWhen!(state), path).toBe(false);
    }
    set('search_engine', 'encyclopedia');
    expect(paramMetadataByPath['diann.site_scoring']!.visibleWhen!(useStore.getState())).toBe(true);
  });

  it('marks the FASTA as required', () => {
    expect(paramMetadataByPath['fasta']!.requiredWhen!(useStore.getState())).toBe(true);
  });
});

describe('resolveText', () => {
  it('gives the entry\'s own texts without textWhen, and for another engine', () => {
    const meta = paramMetadataByPath['carafe.spectra_file']!;
    set('search_engine', 'diann');
    expect(resolveText(meta, useStore.getState())).toEqual({ label: meta.label, help: meta.help, group: meta.group });
    const plain = paramMetadataByPath['fasta']!;
    expect(resolveText(plain, useStore.getState()).label).toBe('Background FASTA');
  });

  it('gives Osprey\'s texts with Osprey, keeping what textWhen leaves out', () => {
    const library = paramMetadataByPath['spectral_library']!;
    const text = resolveText(library, useStore.getState());
    expect(text.label).toBe(library.label);
    expect(text.help).toContain('.parquet');
  });
});

describe('the wizard with Osprey', () => {
  const ids = (): string[] => visibleWizardScreens(useStore.getState()).map((s) => s.id);
  const title = (id: string): string | undefined =>
    visibleWizardScreens(useStore.getState()).find((s) => s.id === id)?.title;

  it('has no empirical-library screen, and keeps FASTA, library and modifications', () => {
    const screens = ids();
    expect(screens).not.toContain('empirical-library');
    for (const id of ['fasta', 'library-strategy', 'modifications', 'skyline']) expect(screens, id).toContain(id);
    expect(screens).not.toContain('carafe-input');
  });

  it('asks for training files on the screen that asks for the Carafe input with another engine', () => {
    set('use_carafe', true);
    expect(ids()).toContain('carafe-input');
    expect(title('carafe-input')).toBe('Training files');
    set('search_engine', 'diann');
    expect(title('carafe-input')).toBe('Carafe input');
  });

  it('keeps the empirical-library screen while a value is set there, so that it can be taken back', () => {
    set('chromatogram_library_spectra_dir', '/data/narrow');
    expect(ids()).toContain('empirical-library');
    act(() => useStore.getState().clearValue('chromatogram_library_spectra_dir'));
    expect(ids()).not.toContain('empirical-library');
  });

  it('offers Osprey as a fourth engine', () => {
    set('search_engine', 'diann');
    render(<SearchEngineScreen />);
    const cards = screen.getAllByRole('radio');
    expect(cards).toHaveLength(4);
    fireEvent.click(screen.getByRole('radio', { name: /^Osprey/ }));
    expect(values()['search_engine']).toBe('osprey');
    expect(shown('Osprey: resolution')).toBe(true);
  });

  it('leaves DIA-NN and Osprey for vendor RAW read directly, and for named batches', () => {
    set('use_vendor_raw', true);
    const { unmount } = render(<SearchEngineScreen />);
    expect(screen.getByText('DIA-NN or Osprey required:')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Osprey/ })).not.toBeDisabled();
    expect(screen.getByRole('radio', { name: /^EncyclopeDIA/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^Cascadia/ })).toBeDisabled();
    expect(values()['search_engine']).toBe('osprey');
    unmount();
    set('use_vendor_raw', false);
    set('quant_spectra_dir', { kind: 'batch-map', entries: [{ name: 'A', paths: ['/a'] }] });
    render(<SearchEngineScreen />);
    expect(screen.getByRole('radio', { name: /^Osprey/ })).not.toBeDisabled();
    expect(screen.getByRole('radio', { name: /^EncyclopeDIA/ })).toBeDisabled();
  });

  it('leaves DIA-NN alone for Bruker .d.zip and for a PDC study, and moves the engine there', () => {
    set('quant_input_format', 'dzip');
    const { unmount } = render(<SearchEngineScreen />);
    expect(screen.getByText('DIA-NN required:')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Osprey/ })).toBeDisabled();
    expect(values()['search_engine']).toBe('diann');
    unmount();
    set('quant_input_format', 'raw');
    set('search_engine', 'osprey');
    act(() => useStore.getState().setMode('pdc'));
    render(<SearchEngineScreen />);
    expect(screen.getByRole('radio', { name: /^Osprey/ })).toBeDisabled();
    expect(values()['search_engine']).toBe('diann');
  });

  it('gives Osprey three ways to a library, tuning first', () => {
    render(<LibraryStrategyScreen />);
    const cards = screen.getAllByRole('radio').map((r) => r.closest('label')?.textContent ?? '');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toContain('Predict, tuned on your files');
    expect(cards[0]).toContain('Recommended');
    expect(cards[1]).toContain('Predict without tuning');
    expect(cards[2]).toContain('Upload my own library');
    expect(screen.queryByText(/Generate with Carafe/)).not.toBeInTheDocument();
  });

  it('maps the three onto the switch and the library, and can go on from each', () => {
    render(<LibraryStrategyScreen />);
    // Without the switch and without a library, "without tuning" is what is selected.
    expect((screen.getByRole('radio', { name: /^Predict without tuning/ }) as HTMLInputElement).checked).toBe(true);
    expect(libraryStrategyCanAdvance(useStore.getState())).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /^Predict, tuned on your files/ }));
    expect(values()['use_carafe']).toBe(true);
    expect(libraryStrategyCanAdvance(useStore.getState())).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /^Upload my own library/ }));
    expect(values()['use_carafe']).toBe(false);
    expect(shown('Spectral library')).toBe(true);
    // As for DIA-NN, a library field left empty is no library: Osprey predicts.
    expect(libraryStrategyCanAdvance(useStore.getState())).toBe(true);
    set('spectral_library', '/lib/a.blib');
    expect(libraryStrategyCanAdvance(useStore.getState())).toBe(true);
  });

  it('asks for the training files in Osprey\'s words, without the options of the Carafe step', () => {
    set('use_carafe', true);
    set('carafe.source', 'file');
    render(<CarafeInputScreen />);
    expect(screen.getByText(/Osprey tunes its prediction models on/)).toBeInTheDocument();
    expect(shown('Training file')).toBe(true);
    expect(shown('Carafe')).toBe(false);
  });
});
