// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { Field } from '../form/Field';
import { DigestionScreen } from '../wizard/screens/DigestionScreen';
import { visibleWizardScreens } from '../wizard/flow';
import { emitConfig } from '../../emit/emitConfig';
import { createDefaultState } from '../../state/formState';
import { useStore } from '../../state/store';

// The Peptides and charges section and its wizard screen (CLAUDE.md §15).

beforeEach(() => {
  localStorage.clear();
  act(() => useStore.setState({ ...createDefaultState(), migrationNotes: undefined }));
});

const written = (): string => emitConfig(useStore.getState());

describe('the fields', () => {
  it('show the defaults from the start, the enzyme with what it cuts', () => {
    render(<DigestionScreen />);
    const enzyme = screen.getByLabelText('Enzyme') as HTMLSelectElement;
    expect(enzyme.value).toBe('trypsin');
    expect(enzyme.selectedOptions[0]!.text).toBe('trypsin (after K and R, not before P)');
    expect(enzyme.options).toHaveLength(9);
    const number = (label: string): string => (screen.getByLabelText(label) as HTMLInputElement).value;
    expect(['Missed cleavages', 'Shortest peptide', 'Longest peptide', 'Lowest precursor charge', 'Highest precursor charge'].map(number))
      .toEqual(['1', '8', '30', '2', '3']);
  });

  it('write what is chosen; an emptied number is the default again', () => {
    render(<DigestionScreen />);
    fireEvent.change(screen.getByLabelText('Enzyme'), { target: { value: 'lys-c' } });
    fireEvent.change(screen.getByLabelText('Highest precursor charge'), { target: { value: '4' } });
    expect(written()).toContain("enzyme = 'lys-c'");
    expect(written()).toContain('max_charge = 4');
    fireEvent.change(screen.getByLabelText('Highest precursor charge'), { target: { value: '' } });
    expect(written()).toContain('max_charge = 3');
  });

  it('say when a value is outside what the workflow takes', () => {
    render(<Field path="precursors.max_charge" />);
    fireEvent.change(screen.getByLabelText('Highest precursor charge'), { target: { value: '5' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Must be ≤ 4.');
  });
});

describe('the wizard', () => {
  const ids = (): string[] => visibleWizardScreens(useStore.getState()).map((s) => s.id);

  it('asks after the library screens and before the modifications, for every engine', () => {
    for (const engine of ['diann', 'encyclopedia', 'cascadia', 'osprey']) {
      act(() => useStore.getState().setValue('search_engine', engine));
      expect(ids()[ids().indexOf('modifications') - 1], engine).toBe('digestion');
    }
    act(() => useStore.getState().setValue('msconvert_only', true));
    expect(ids()).not.toContain('digestion');
  });
});
