// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { Field } from '../form/Field';
import { MigrationNotice } from '../form/MigrationNotice';
import { useStore } from '../../state/store';
import { createDefaultState } from '../../state/formState';
import { FIXED_QUESTION_KEY } from '../../params/legacyModifications';
import { visibleWizardScreens } from '../wizard/flow';
import { paramMetadata } from '../../params/paramMetadata';

beforeEach(() => {
  localStorage.clear();
  act(() => {
    useStore.setState({ ...createDefaultState(), migrationNotes: undefined });
    useStore.getState().setValue('use_carafe', false);
  });
});

const values = (): Record<string, unknown> => useStore.getState().values;
const box = (entry: string): HTMLInputElement =>
  screen.getByRole('checkbox', { name: entry }) as HTMLInputElement;

describe('modification picker — variable modifications', () => {
  it('offers every row of the table and starts with none', () => {
    render(<Field path="modifications.variable" />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(18);
    expect(screen.getAllByRole('checkbox').every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    expect('modifications.variable' in values()).toBe(false);
  });

  it('writes the canonical list as boxes are ticked, and takes an entry out again', () => {
    render(<Field path="modifications.variable" />);
    fireEvent.click(box('Phospho@Y'));
    fireEvent.click(box('Oxidation@M'));
    fireEvent.click(box('Phospho@S'));
    expect(values()['modifications.variable']).toEqual(['Oxidation@M', 'Phospho@SY']);
    expect(useStore.getState().touched['modifications.variable']).toBe(true);
    fireEvent.click(box('Phospho@Y'));
    fireEvent.click(box('Oxidation@M'));
    expect(values()['modifications.variable']).toEqual(['Phospho@S']);
  });

  it('shows a loaded list, however it was written', () => {
    act(() => useStore.getState().setValue('modifications.variable', ['GlyGly@K', 'Phospho@TS']));
    render(<Field path="modifications.variable" />);
    expect(box('GG@K').checked).toBe(true);
    expect(box('Phospho@S').checked).toBe(true);
    expect(box('Phospho@T').checked).toBe(true);
    expect(box('Phospho@Y').checked).toBe(false);
  });

  it('shows an entry the table lacks, and lets it be removed', () => {
    act(() => useStore.getState().setValue('modifications.variable', ['Oxidation@M', 'Sulfo@Y']));
    render(<Field path="modifications.variable" />);
    expect(screen.getByText('Sulfo@Y')).toBeInTheDocument();
    // Ticking a box keeps it; only its own button removes it.
    fireEvent.click(box('GG@K'));
    expect(values()['modifications.variable']).toEqual(['Oxidation@M', 'GG@K', 'Sulfo@Y']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sulfo@Y' }));
    expect(values()['modifications.variable']).toEqual(['Oxidation@M', 'GG@K']);
    expect(screen.queryByText('Sulfo@Y')).toBeNull();
  });

  it('an entry the table lacks in part is a chip as a whole, and its good part is not ticked', () => {
    // Ticked as well, the Oxidation M box could not be unticked: the entry
    // would be written back and tick it again.
    act(() => useStore.getState().setValue('modifications.variable', ['Oxidation@MW', 'Phospho@S']));
    render(<Field path="modifications.variable" />);
    expect(screen.getByText('Oxidation@MW')).toBeInTheDocument();
    expect(box('Oxidation@M').checked).toBe(false);
    expect(box('Phospho@S').checked).toBe(true);
    fireEvent.click(box('Oxidation@M'));
    expect(box('Oxidation@M').checked).toBe(true);
    fireEvent.click(box('Oxidation@M'));
    expect(box('Oxidation@M').checked).toBe(false);
    expect(values()['modifications.variable']).toEqual(['Phospho@S', 'Oxidation@MW']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Oxidation@MW' }));
    expect(values()['modifications.variable']).toEqual(['Phospho@S']);
  });

  it('greys what a .blib library cannot be searched with, and says so', () => {
    act(() => useStore.getState().setValue('spectral_library', '/lib.blib'));
    render(<Field path="modifications.variable" />);
    expect(box('Trimethyl@K')).toHaveAttribute('aria-description', 'Trimethyl@K cannot be searched with a .blib library');
    expect(box('Glu->pyro-Glu@N-term:E')).toHaveAttribute('aria-description');
    expect(box('Methyl@K')).not.toHaveAttribute('aria-description');
    expect(screen.getByText(/except the greyed-out ones, which cannot be searched with a \.blib library/)).toBeInTheDocument();
    act(() => useStore.getState().setValue('spectral_library', '/lib.dlib'));
    expect(box('Trimethyl@K')).not.toHaveAttribute('aria-description');
    expect(screen.queryByText(/except the greyed-out ones/)).toBeNull();
  });

  it('tells a screen reader why a row is greyed', () => {
    render(<Field path="modifications.variable" />);
    expect(box('Acetyl@K')).toHaveAttribute('aria-description', "DIA-NN's library predictor cannot do Acetyl@K");
    expect(box('Oxidation@M')).not.toHaveAttribute('aria-description');
  });

  it('says what makes the library', () => {
    render(<Field path="modifications.variable" />);
    expect(screen.getByText(/made by DIA-NN's library predictor/)).toBeInTheDocument();
    // The Carafe switch decides, also before a Carafe input is chosen.
    act(() => useStore.getState().setValue('use_carafe', true));
    expect(screen.getByText(/made by Carafe\./)).toBeInTheDocument();
    act(() => useStore.getState().setValue('use_carafe', false));
    act(() => useStore.getState().setValue('spectral_library', '/lib.tsv'));
    expect(screen.getByText(/a spectral library of your own/)).toBeInTheDocument();
  });
});

describe('modification picker — fixed modifications', () => {
  it('offers carbamidomethyl C only, ticked by default without a value in the store', () => {
    render(<Field path="modifications.fixed" />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(box('Carbamidomethyl@C').checked).toBe(true);
    expect('modifications.fixed' in values()).toBe(false);
  });

  it('unticking writes an empty list, which is "none"', () => {
    render(<Field path="modifications.fixed" />);
    fireEvent.click(box('Carbamidomethyl@C'));
    expect(values()['modifications.fixed']).toEqual([]);
    fireEvent.click(box('Carbamidomethyl@C'));
    expect(values()['modifications.fixed']).toEqual(['Carbamidomethyl@C']);
  });

  it('shows another fixed modification of a loaded file, so that it can be unticked', () => {
    act(() => useStore.getState().setValue('modifications.fixed', ['Carbamidomethyl@C', 'Oxidation@M']));
    render(<Field path="modifications.fixed" />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    fireEvent.click(box('Oxidation@M'));
    expect(values()['modifications.fixed']).toEqual(['Carbamidomethyl@C']);
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  it('asks when an old configuration may have meant none, and takes either answer', () => {
    const ask = (): void =>
      act(() =>
        useStore.setState({
          ...createDefaultState(),
          values: { ...createDefaultState().values, [FIXED_QUESTION_KEY]: 'diann.fasta_digest_params has no --unimod4' },
        }),
      );
    ask();
    const { unmount, container } = render(<Field path="modifications.fixed" />);
    expect(container.textContent).toContain('diann.fasta_digest_params has no --unimod4. That used to mean');
    // No ticked box under the question: nothing is chosen yet.
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'No fixed modification' }));
    expect(values()['modifications.fixed']).toEqual([]);
    expect(box('Carbamidomethyl@C').checked).toBe(false);
    expect(screen.queryByRole('button', { name: 'No fixed modification' })).toBeNull();
    unmount();

    ask();
    render(<Field path="modifications.fixed" />);
    fireEvent.click(screen.getByRole('button', { name: 'Carbamidomethylated cysteine' }));
    expect(values()['modifications.fixed']).toEqual(['Carbamidomethyl@C']);
    expect(useStore.getState().touched['modifications.fixed']).toBe(true);
  });
});

describe('the other fields of the Modifications section', () => {
  it('shows DIA-NN site scoring for a DIA-NN search only, on by default, off with one click', () => {
    const { unmount } = render(<Field path="diann.site_scoring" />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(useStore.getState().touched['diann.site_scoring']).toBeUndefined();
    fireEvent.click(screen.getByRole('switch'));
    expect(values()['diann.site_scoring']).toBe(false);
    unmount();
    act(() => useStore.getState().setValue('search_engine', 'encyclopedia'));
    render(<Field path="diann.site_scoring" />);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('shows it with another engine too when Carafe runs its own DIA-NN search', () => {
    // The workflow gives that search the modifications by this setting.
    act(() => {
      useStore.getState().setValue('search_engine', 'encyclopedia');
      useStore.getState().setValue('use_carafe', true);
    });
    const { unmount } = render(<Field path="diann.site_scoring" />);
    expect(screen.getByRole('switch')).toBeInTheDocument();
    unmount();
    // Not with Cascadia, whose library is its own model's (the Carafe switch
    // is on by default there, with no field to turn it off in the wizard).
    act(() => useStore.getState().setValue('search_engine', 'cascadia'));
    const cascadia = render(<Field path="diann.site_scoring" />);
    expect(screen.queryByRole('switch')).toBeNull();
    cascadia.unmount();
    act(() => useStore.getState().setValue('search_engine', 'encyclopedia'));
    // Not when Carafe is handed a search result: no DIA-NN step runs then.
    act(() => useStore.getState().setValue('carafe.peptide_results_file', '/results.tsv'));
    render(<Field path="diann.site_scoring" />);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('has the four fields, all in the common tier', () => {
    const fields = paramMetadata.filter((m) => m.section === 'modifications');
    expect(fields.map((m) => m.path)).toEqual([
      'modifications.fixed',
      'modifications.variable',
      'modifications.max_variable',
      'diann.site_scoring',
    ]);
    expect(fields.every((m) => m.tier === 'common')).toBe(true);
  });
});

describe('the search engine select', () => {
  it('offers the four engines of the schema, each once', () => {
    render(<Field path="search_engine" />);
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['diann', 'encyclopedia', 'cascadia', 'osprey']);
  });
});

describe('the wizard', () => {
  const ids = (): string[] => visibleWizardScreens(useStore.getState()).map((s) => s.id);

  it('has a Modifications screen after the library screens, before Skyline', () => {
    const screens = ids();
    expect(screens.indexOf('modifications')).toBeGreaterThan(screens.indexOf('empirical-library'));
    expect(screens.indexOf('modifications')).toBe(screens.indexOf('skyline') - 1);
  });

  it('keeps it for Cascadia and drops it for a conversion-only run', () => {
    act(() => useStore.getState().setValue('search_engine', 'cascadia'));
    expect(ids()).toContain('modifications');
    act(() => useStore.getState().setValue('msconvert_only', true));
    expect(ids()).not.toContain('modifications');
  });
});

describe('migration notice', () => {
  it('lists what the migration of a draft changed, until dismissed', () => {
    const { container } = render(<MigrationNotice />);
    expect(container).toBeEmptyDOMElement();
    act(() => useStore.setState({ migrationNotes: ['--unimod4 was removed', 'another change'] }));
    expect(screen.getByText('--unimod4 was removed')).toBeInTheDocument();
    expect(screen.getByText('another change')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(container).toBeEmptyDOMElement();
    expect(useStore.getState().migrationNotes).toBeUndefined();
    // From the browser's storage, so it may be anything: no crash.
    act(() => useStore.setState({ migrationNotes: 'not a list' as unknown as string[] }));
    expect(container).toBeEmptyDOMElement();
  });
});
