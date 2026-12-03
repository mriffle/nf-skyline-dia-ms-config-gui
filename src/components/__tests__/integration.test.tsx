// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { AppShell } from '../layout/AppShell';
import { useStore } from '../../state/store';
import { createDefaultState } from '../../state/formState';
import { runLoadPipeline } from '../../parse/loadPipeline';
import type { UploadReport } from '../../parse/mapToState';

beforeEach(() => {
  localStorage.clear();
  useStore.setState({
    ...createDefaultState(),
    metadata: undefined,
    preservedOuterText: undefined,
  });
});

const setValue = (path: string, value: unknown): void => {
  act(() => {
    useStore.getState().setValue(path, value);
  });
};

const findDownloadButton = (): HTMLButtonElement => {
  const buttons = screen.getAllByRole('button', { name: /^download$/i });
  return buttons[0]! as HTMLButtonElement;
};

// What "Load config…" does once the user confirms: text → state → store.
// Returns the report the upload dialog would show.
const loadConfigText = (text: string): UploadReport => {
  const outcome = runLoadPipeline(text);
  if (outcome.kind !== 'ok') throw new Error(`unexpected load outcome: ${outcome.kind}`);
  act(() => {
    useStore.getState().loadFromConfig(outcome.mapped.state);
  });
  return outcome.mapped.report;
};

describe('happy-path integration', () => {
  it('disables Download until a minimal valid config is set; enables it once valid', () => {
    render(<AppShell />);
    expect(findDownloadButton()).toBeDisabled();

    // Carafe defaults to enabled; turn it off for this user-supplied-library
    // scenario so the test exercises only the minimum DIA-NN inputs.
    setValue('use_carafe', false);
    setValue('quant_spectra_dir', { kind: 'single', path: '/data/wide' });
    setValue('search_engine', 'diann');
    setValue('fasta', '/db.fasta');
    setValue('spectral_library', '/lib.dlib');

    expect(findDownloadButton()).not.toBeDisabled();
  });

  it('shows a validation summary when fields are missing', () => {
    render(<AppShell />);
    setValue('search_engine', 'diann');

    // ValidationSummary renders a "{N} error(s)" header when issues are present.
    expect(screen.getByText(/\d+\s+errors?/i)).toBeInTheDocument();
    expect(findDownloadButton()).toBeDisabled();
  });

  it('renders preview content and a byte/line label', () => {
    render(<AppShell />);
    setValue('search_engine', 'diann');
    setValue('fasta', '/db.fasta');

    expect(screen.getByText(/bytes ·/i)).toBeInTheDocument();
  });

  it('supports PDC mode via the store directly (UI toggle covered separately)', () => {
    render(<AppShell />);

    act(() => {
      useStore.getState().setMode('pdc');
    });
    setValue('use_carafe', false);
    setValue('pdc.study_id', 'PDC000504');
    setValue('search_engine', 'diann');
    setValue('fasta', '/db.fasta');

    expect(findDownloadButton()).not.toBeDisabled();
  });
});

// The workflow's own nextflow.config writes an unset parameter as `= null`,
// so a config that does the same must load and be downloadable.
describe('loading a config that writes unset parameters as null', () => {
  const VALID_LINES = [
    "    search_engine = 'diann'",
    "    fasta = '/db.fasta'",
    "    quant_spectra_dir = '/data/wide'",
  ];
  const config = (...lines: string[]): string =>
    ['params {', ...VALID_LINES, ...lines, '}', ''].join('\n');

  it('is downloadable, with no validation error', () => {
    render(<AppShell />);
    loadConfigText(
      config(
        '    diann.mass_acc = null',
        '    diann.mass_acc_ms1 = null',
        '    diann.scan_window = null',
        '    diann.chrom_lib_mass_acc = null',
        '    diann.chrom_lib_mass_acc_ms1 = null',
        '    diann.chrom_lib_scan_window = null',
        '    spectral_library = null',
        '    replicate_metadata = null',
        '    files_per_quant_batch = null',
        '    skyline.skyr_file = null',
        '    pdc {',
        '        study_id = null',
        '        n_raw_files = null',
        '    }',
        '    carafe {',
        '        spectra_file = null',
        '        spectra_dir = null',
        '        pdc_files = null',
        '    }',
      ),
    );

    expect(screen.queryByText(/\d+\s+errors?/i)).not.toBeInTheDocument();
    expect(findDownloadButton()).not.toBeDisabled();
    expect(useStore.getState().mode).toBe('general');
  });

  it('does not block download for null where the default is something else', () => {
    // Dropped at upload with a notice; before, the null was loaded and the
    // field validator blocked download ("Expected string, received null").
    render(<AppShell />);
    const report = loadConfigText(
      config(
        '    diann.calibration_n_files = null',
        '    diann.search_params = null',
        '    skyline.document_name = null',
        '    use_vendor_raw = null',
        '    msconvert.do_demultiplex = null',
      ),
    );

    expect(screen.queryByText(/\d+\s+errors?/i)).not.toBeInTheDocument();
    expect(findDownloadButton()).not.toBeDisabled();
    expect(report.issues.map((i) => i.kind).sort()).toEqual([
      'null-read-as-false',
      'type-mismatch',
      'type-mismatch',
      'type-mismatch',
    ]);
    expect(useStore.getState().values['msconvert.do_demultiplex']).toBe(false);
  });
});

// A value left in a Carafe field after Carafe was turned off, or after another
// input source was chosen, must not reach the config: the workflow runs Carafe
// whenever one of its inputs is set, and rejects two at once.
describe('Carafe values left behind in the form', () => {
  const previewText = (): string =>
    document.querySelector('[aria-label="Config preview"]')?.textContent ?? '';

  const validBase = (): void => {
    setValue('quant_spectra_dir', { kind: 'single', path: '/data/wide' });
    setValue('search_engine', 'diann');
    setValue('fasta', '/db.fasta');
  };

  it('are not written after Carafe is turned off, and come back when it is turned on', () => {
    render(<AppShell />);
    validBase();
    setValue('carafe.source', 'file');
    setValue('carafe.spectra_file', '/data/train.mzML');
    expect(previewText()).toContain('/data/train.mzML');

    setValue('use_carafe', false);
    expect(previewText()).not.toContain('carafe');
    expect(findDownloadButton()).not.toBeDisabled();

    setValue('use_carafe', true);
    expect(previewText()).toContain('/data/train.mzML');
  });

  it('are not written for a source that is no longer selected', () => {
    render(<AppShell />);
    validBase();
    setValue('carafe.source', 'file');
    setValue('carafe.spectra_file', '/data/train.mzML');
    setValue('carafe.source', 'dir');
    setValue('carafe.spectra_dir', '/data/train');

    expect(previewText()).toContain("spectra_dir = '/data/train'");
    expect(previewText()).not.toContain('/data/train.mzML');
    expect(findDownloadButton()).not.toBeDisabled();
  });
});

// The resource and cache fields feed the generated `standard` profile. They
// are hidden while an uploaded config brings its own profiles { } block.
describe('an uploaded config with its own profiles block', () => {
  const PROFILE_FIELDS = [
    'max_cpus',
    'max_memory',
    'max_time',
    'mzml_cache_directory',
    'panorama_cache_directory',
  ];
  const withProfiles = (...paramLines: string[]): string =>
    [
      'params {',
      "    search_engine = 'diann'",
      "    fasta = '/db.fasta'",
      "    quant_spectra_dir = '/data/wide'",
      "    spectral_library = '/lib.dlib'",
      ...paramLines,
      '}',
      'profiles {',
      '    slurm { process.executor = \'slurm\' }',
      '}',
      '',
    ].join('\n');
  const field = (path: string): HTMLElement | null => document.getElementById(`field-${path}`);

  it('hides those fields, with advanced options on', () => {
    render(<AppShell />);
    act(() => useStore.getState().setShowAdvanced(true));
    for (const p of PROFILE_FIELDS) expect(field(p), p).not.toBeNull();

    loadConfigText(withProfiles());

    for (const p of PROFILE_FIELDS) expect(field(p), p).toBeNull();
    // The rest of the section is still there.
    expect(field('result_dir')).not.toBeNull();
  });

  it('does not validate a value in one of them', () => {
    render(<AppShell />);
    loadConfigText(withProfiles('    max_cpus = 4'));
    act(() => useStore.getState().setValue('max_cpus', 'not a number'));

    // The value is still written to params { } (the config preview shows it),
    // but a field that is not on the page reports no error.
    expect(screen.queryByText(/\d+\s+errors?/i)).not.toBeInTheDocument();
    expect(findDownloadButton()).not.toBeDisabled();
  });
});
