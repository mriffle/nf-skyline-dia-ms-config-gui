// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Mode } from '../../../params/paramMetadata';
import { useStore } from '../../../state/store';
import { createDefaultState } from '../../../state/formState';
import { FormPane } from '../../layout/FormPane';
import { ReviewScreen } from '../../wizard/screens/ReviewScreen';

// jsdom has no scrollIntoView; record what the banner scrolls to.
const scrolledTo: Element[] = [];
const prototype = Element.prototype as { scrollIntoView?: Element['scrollIntoView'] };

beforeEach(() => {
  localStorage.clear();
  scrolledTo.length = 0;
  prototype.scrollIntoView = function (this: Element): void {
    scrolledTo.push(this);
  };
  useStore.setState({
    ...createDefaultState(),
    metadata: undefined,
    preservedOuterText: undefined,
  });
});

afterEach(() => {
  delete prototype.scrollIntoView;
});

// Seeds plus the given values, each marked touched (as after an upload).
function seed(values: Record<string, unknown>, mode: Mode = 'general'): void {
  const base = createDefaultState();
  const touched: Record<string, boolean> = {};
  for (const k of Object.keys(values)) touched[k] = true;
  useStore.setState({ mode, values: { ...base.values, ...values }, touched });
}

const field = (path: string): HTMLElement | null => document.getElementById(`field-${path}`);
const issue = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
const showAdvanced = (): boolean => useStore.getState().showAdvanced;

describe('ValidationSummary — reaching the field behind an issue', () => {
  it('reveals advanced options for a cross-field error on an advanced field, then scrolls to it', () => {
    // An old config with a flag the workflow now manages itself.
    seed({ 'diann.search_params': '--qvalue 0.01 --mass-acc 10' });
    render(<FormPane />);
    expect(showAdvanced()).toBe(false);
    expect(field('diann.search_params')).toBeNull();

    fireEvent.click(issue(/--mass-acc cannot be set in the DIA-NN search parameters/));

    expect(showAdvanced()).toBe(true);
    const el = field('diann.search_params');
    expect(el).not.toBeNull();
    expect(scrolledTo).toEqual([el]);
  });

  it('does the same for a per-field error on an advanced field', () => {
    seed({ 'diann.calibration_n_files': 0 });
    render(<FormPane />);
    expect(field('diann.calibration_n_files')).toBeNull();

    fireEvent.click(issue(/DIA-NN calibration files: Must be ≥ 1\./));

    expect(showAdvanced()).toBe(true);
    const el = field('diann.calibration_n_files');
    expect(el).not.toBeNull();
    expect(scrolledTo).toEqual([el]);
  });

  it('reveals an advanced field the issue names even when it scrolls to a common one', () => {
    // The field that needs filling (carafe.pdc_files) is advanced; the issue
    // points at the source selector first.
    seed({ 'carafe.source': 'pdc-files' }, 'pdc');
    render(<FormPane />);
    expect(field('carafe.pdc_files')).toBeNull();

    fireEvent.click(issue(/Carafe PDC file list is required\./));

    expect(showAdvanced()).toBe(true);
    expect(field('carafe.pdc_files')).not.toBeNull();
    expect(scrolledTo).toEqual([field('carafe.source')]);
  });

  it('leaves advanced options off when the issue names only common fields', () => {
    seed({ 'carafe.source': 'file' });
    render(<FormPane />);

    fireEvent.click(issue(/Carafe input file is required\./));

    expect(showAdvanced()).toBe(false);
    expect(scrolledTo).toEqual([field('carafe.source')]);
  });

  it('leaves a field hidden by visibleWhen hidden, and advanced options off', () => {
    // carafe.pdc_files is advanced but only exists in PDC mode. Advanced
    // options would not bring it back, so they are not turned on for it.
    seed({ 'carafe.source': 'pdc-files' });
    render(<FormPane />);

    fireEvent.click(issue(/Carafe PDC file list is required\./));

    expect(showAdvanced()).toBe(false);
    expect(field('carafe.pdc_files')).toBeNull();
  });

  it('scrolls straight to the field when advanced options are already on', () => {
    seed({ 'diann.search_params': '--qvalue 0.01 --mass-acc 10' });
    useStore.getState().setShowAdvanced(true);
    render(<FormPane />);

    fireEvent.click(issue(/--mass-acc cannot be set in the DIA-NN search parameters/));

    expect(scrolledTo).toEqual([field('diann.search_params')]);
  });

  it("does not touch the form's advanced toggle from the wizard's Review screen", () => {
    seed({ 'diann.search_params': '--qvalue 0.01 --mass-acc 10' });
    render(<ReviewScreen />);

    fireEvent.click(issue(/--mass-acc cannot be set in the DIA-NN search parameters/));

    expect(showAdvanced()).toBe(false);
    expect(scrolledTo).toEqual([]);
  });
});
