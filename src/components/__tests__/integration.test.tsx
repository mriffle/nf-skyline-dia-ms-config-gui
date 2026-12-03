// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { AppShell } from '../layout/AppShell';
import { useStore } from '../../state/store';
import { createDefaultState } from '../../state/formState';
import { runLoadPipeline } from '../../parse/loadPipeline';

beforeEach(() => {
  localStorage.clear();
  useStore.setState(createDefaultState());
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
const loadConfigText = (text: string): void => {
  const outcome = runLoadPipeline(text);
  if (outcome.kind !== 'ok') throw new Error(`unexpected load outcome: ${outcome.kind}`);
  act(() => {
    useStore.getState().loadFromConfig(outcome.mapped.state);
  });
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

  it('still blocks download for null on a field whose default is not null', () => {
    render(<AppShell />);
    loadConfigText(config('    diann.calibration_n_files = null'));

    expect(
      screen.getByText(/DIA-NN calibration files: Must be a number\./),
    ).toBeInTheDocument();
    expect(findDownloadButton()).toBeDisabled();
  });
});
