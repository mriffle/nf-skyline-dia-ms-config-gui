// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { SearchEngineScreen } from '../screens/SearchEngineScreen';
import { createDefaultState } from '../../../state/formState';
import { useStore } from '../../../state/store';
import { runValidation } from '../../../validation/runValidation';

beforeEach(() => {
  localStorage.clear();
  act(() => useStore.setState({ ...createDefaultState(), migrationNotes: undefined }));
});

const pick = (name: RegExp): void => {
  fireEvent.click(screen.getByRole('radio', { name }));
};
const carafe = (): unknown => useStore.getState().values['use_carafe'];
const errors = (): string[] =>
  runValidation(useStore.getState()).crossFieldIssues.filter((i) => i.severity === 'error').map((i) => i.ruleId);

describe('the Search engine screen and the Carafe switch', () => {
  it('Cascadia turns Carafe off, so that Review does not ask for its input', () => {
    render(<SearchEngineScreen />);
    expect(carafe()).toBe(true);
    pick(/Cascadia/);
    expect(carafe()).toBe(false);
    expect(errors()).not.toContain('carafe-source-required');
  });

  it('also when Cascadia was chosen before the wizard was opened', () => {
    act(() => useStore.getState().setValue('search_engine', 'cascadia'));
    render(<SearchEngineScreen />);
    expect(carafe()).toBe(false);
  });

  it('another engine after it brings the default back, but not over a library of the user\'s', () => {
    render(<SearchEngineScreen />);
    pick(/Cascadia/);
    pick(/EncyclopeDIA/);
    expect(carafe()).toBe(true);
    act(() => {
      useStore.getState().setValue('use_carafe', false);
      useStore.getState().setValue('spectral_library', '/l.dlib');
    });
    pick(/Cascadia/);
    pick(/EncyclopeDIA/);
    expect(carafe()).toBe(false);
  });

  it('an engine that is ruled out by an earlier answer brings it back too', () => {
    const { unmount } = render(<SearchEngineScreen />);
    pick(/Cascadia/);
    unmount();
    act(() => useStore.getState().setValue('quant_input_format', 'dzip'));
    render(<SearchEngineScreen />);
    expect(useStore.getState().values['search_engine']).toBe('diann');
    expect(carafe()).toBe(true);
  });

  it('leaves a choice between the other engines alone', () => {
    act(() => useStore.getState().setValue('use_carafe', false));
    render(<SearchEngineScreen />);
    pick(/EncyclopeDIA/);
    expect(carafe()).toBe(false);
  });
});
