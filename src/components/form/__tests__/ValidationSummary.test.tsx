// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Mode } from '../../../params/paramMetadata';
import { useStore } from '../../../state/store';
import { createDefaultState } from '../../../state/formState';
import { goToField } from '../../../lib/goToField';
import { FormPane } from '../../layout/FormPane';
import { WorkflowGraphPane } from '../../workflow/WorkflowGraphPane';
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

  it('goes to the first named field that is on the page, not to a hidden first one', () => {
    // The rule fires when import is on while upload is off or Skyline is
    // skipped, which is exactly when its first field, panorama.import_skyline,
    // is hidden by visibleWhen. skyline.skip, named third, is advanced.
    seed({ 'panorama.import_skyline': true, 'panorama.upload': false });
    render(<FormPane />);
    expect(field('skyline.skip')).toBeNull();

    fireEvent.click(issue(/Panorama Skyline import requires upload to be enabled/));

    expect(field('panorama.import_skyline')).toBeNull();
    expect(scrolledTo).toEqual([field('panorama.upload')]);
    // An advanced field the issue names is revealed even when the scroll
    // goes to a common one.
    expect(showAdvanced()).toBe(true);
    expect(field('skyline.skip')).not.toBeNull();
  });

  it('shows a required PDC Carafe field without advanced options', () => {
    seed({ 'carafe.source': 'pdc-files' }, 'pdc');
    render(<FormPane />);

    expect(field('carafe.pdc_files')).not.toBeNull();
    fireEvent.click(issue(/Carafe PDC file list is required\./));
    expect(showAdvanced()).toBe(false);
    expect(scrolledTo).toEqual([field('carafe.source')]);
  });

  it('takes a warning about values in hidden fields to the field that governs them', () => {
    seed({ 'diann.chrom_lib_mass_acc': 10 });
    render(<FormPane />);
    expect(field('diann.chrom_lib_mass_acc')).toBeNull();

    fireEvent.click(issue(/diann\.chrom_lib_mass_acc is set, but there is no empirical-library search/));

    expect(scrolledTo).toEqual([field('chromatogram_library_spectra_dir')]);
    expect(showAdvanced()).toBe(false);
  });

  it('leaves advanced options off when the issue names only common fields', () => {
    seed({ 'carafe.source': 'file' });
    render(<FormPane />);

    fireEvent.click(issue(/Carafe input file is required\./));

    expect(showAdvanced()).toBe(false);
    expect(scrolledTo).toEqual([field('carafe.source')]);
  });

  it('leaves a field hidden by visibleWhen hidden, and advanced options off', () => {
    // skyline.fasta is advanced but hidden while Skyline is skipped. Advanced
    // options would not bring it back, so they are not turned on for it.
    seed({ 'skyline.skip': true });
    render(<FormPane />);

    expect(goToField(['skyline.fasta', 'fasta'], { revealAdvanced: true })).toBe('fasta');

    expect(showAdvanced()).toBe(false);
    expect(field('skyline.fasta')).toBeNull();
    expect(scrolledTo).toEqual([field('fasta')]);
  });

  it('goes nowhere, and says so, when no named field is on the page', () => {
    seed({ 'skyline.skip': true });
    render(<FormPane />);

    expect(goToField(['skyline.fasta'], { revealAdvanced: true })).toBeNull();
    expect(scrolledTo).toEqual([]);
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

describe('WorkflowGraphPane — reaching the field behind an input node', () => {
  const node = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
  const renderBoth = (): void => {
    render(
      <>
        <FormPane />
        <WorkflowGraphPane />
      </>,
    );
  };

  it('reveals advanced options for the Skyline template node, then focuses its field', () => {
    seed({ use_carafe: false });
    renderBoth();
    expect(field('skyline.template_file')).toBeNull();

    fireEvent.click(node(/Skyline template: jump to form field/));

    expect(showAdvanced()).toBe(true);
    const el = field('skyline.template_file');
    expect(el).not.toBeNull();
    expect(scrolledTo).toEqual([el]);
    expect(el!.contains(document.activeElement)).toBe(true);
  });

  it('does the same for the Skyline report-template node', () => {
    seed({ use_carafe: false, 'skyline.skyr_file': ['/reports/a.skyr'] });
    renderBoth();

    fireEvent.click(node(/Skyline reports: jump to form field/));

    expect(showAdvanced()).toBe(true);
    expect(scrolledTo).toEqual([field('skyline.skyr_file')]);
  });

  it('leaves advanced options off for a node whose field is common', () => {
    seed({ use_carafe: false });
    renderBoth();

    fireEvent.click(node(/FASTA database: jump to form field/));

    expect(showAdvanced()).toBe(false);
    expect(scrolledTo).toEqual([field('fasta')]);
  });
});
