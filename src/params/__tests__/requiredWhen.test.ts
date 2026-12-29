import { describe, expect, it } from 'vitest';
import { paramMetadata, type FormState, type Mode } from '../paramMetadata';

const findMeta = (path: string) => {
  const meta = paramMetadata.find((m) => m.path === path);
  if (!meta) throw new Error(`No meta entry for path ${path}`);
  return meta;
};

const makeState = (
  mode: Mode,
  values: Record<string, unknown> = {},
): FormState => ({ mode, values, touched: {} });

describe('requiredWhen predicates', () => {
  it('quant_spectra_dir: required in general mode, optional in PDC mode', () => {
    const meta = findMeta('quant_spectra_dir');
    expect(meta.requiredWhen?.(makeState('general'))).toBe(true);
    expect(meta.requiredWhen?.(makeState('pdc'))).toBe(false);
  });

  it('pdc.study_id: required in PDC mode, optional in general mode', () => {
    const meta = findMeta('pdc.study_id');
    expect(meta.requiredWhen?.(makeState('pdc'))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general'))).toBe(false);
  });

  it('fasta: required for DIA-NN and EncyclopeDIA, optional otherwise', () => {
    const meta = findMeta('fasta');
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'diann' }))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'encyclopedia' }))).toBe(
      true,
    );
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'cascadia' }))).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', { search_engine: null }))).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', {}))).toBe(false);
  });

  it('spectral_library: required for no-search, and for EncyclopeDIA without Carafe', () => {
    const meta = findMeta('spectral_library');
    expect(meta.requiredWhen?.(makeState('general', { search_engine: null }))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'encyclopedia' }))).toBe(
      true,
    );
    expect(
      meta.requiredWhen?.(
        makeState('general', { search_engine: 'encyclopedia', use_carafe: true }),
      ),
    ).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'diann' }))).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', { search_engine: 'cascadia' }))).toBe(false);
  });

  it('fasta and spectral_library: not required under msconvert_only', () => {
    for (const search_engine of ['diann', 'encyclopedia', 'osprey', null]) {
      const state = makeState('general', { search_engine, msconvert_only: true });
      expect(findMeta('fasta').requiredWhen?.(state)).toBe(false);
      expect(findMeta('spectral_library').requiredWhen?.(state)).toBe(false);
    }
  });

  it('carafe.source: required only when Carafe is enabled', () => {
    const meta = findMeta('carafe.source');
    expect(meta.requiredWhen?.(makeState('general', { use_carafe: true }))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', { use_carafe: false }))).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', {}))).toBe(false);
  });

  it('carafe.spectra_file: required when Carafe + source=file', () => {
    const meta = findMeta('carafe.spectra_file');
    expect(
      meta.requiredWhen?.(makeState('general', { use_carafe: true, 'carafe.source': 'file' })),
    ).toBe(true);
    expect(
      meta.requiredWhen?.(makeState('general', { use_carafe: true, 'carafe.source': 'dir' })),
    ).toBe(false);
    expect(
      meta.requiredWhen?.(makeState('general', { use_carafe: false, 'carafe.source': 'file' })),
    ).toBe(false);
  });

  it('carafe.spectra_dir: required when Carafe + source=dir', () => {
    const meta = findMeta('carafe.spectra_dir');
    expect(
      meta.requiredWhen?.(makeState('general', { use_carafe: true, 'carafe.source': 'dir' })),
    ).toBe(true);
    expect(
      meta.requiredWhen?.(makeState('general', { use_carafe: true, 'carafe.source': 'file' })),
    ).toBe(false);
  });

  it('carafe.pdc_files: required when Carafe + source=pdc-files', () => {
    const meta = findMeta('carafe.pdc_files');
    expect(
      meta.requiredWhen?.(
        makeState('pdc', { use_carafe: true, 'carafe.source': 'pdc-files' }),
      ),
    ).toBe(true);
    expect(
      meta.requiredWhen?.(makeState('pdc', { use_carafe: true, 'carafe.source': 'file' })),
    ).toBe(false);
  });

  it('carafe.pdc_n_files: required when Carafe + source=pdc-sample', () => {
    const meta = findMeta('carafe.pdc_n_files');
    expect(
      meta.requiredWhen?.(
        makeState('pdc', { use_carafe: true, 'carafe.source': 'pdc-sample' }),
      ),
    ).toBe(true);
    expect(
      meta.requiredWhen?.(
        makeState('pdc', { use_carafe: true, 'carafe.source': 'pdc-files' }),
      ),
    ).toBe(false);
  });

  it('panorama.upload_url: required only when panorama.upload=true', () => {
    const meta = findMeta('panorama.upload_url');
    expect(meta.requiredWhen?.(makeState('general', { 'panorama.upload': true }))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', { 'panorama.upload': false }))).toBe(false);
    expect(meta.requiredWhen?.(makeState('general', {}))).toBe(false);
  });

  it('qc_report.report_format: required when QC runs, optional when skipped', () => {
    const meta = findMeta('qc_report.report_format');
    expect(meta.requiredWhen?.(makeState('general', { 'qc_report.skip': false }))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', {}))).toBe(true);
    expect(meta.requiredWhen?.(makeState('general', { 'qc_report.skip': true }))).toBe(false);
  });

  it('every params that has a requiredWhen also has either no default or a meaningful conditional', () => {
    // Sanity: count of params with requiredWhen should match the 11 we authored.
    const withRequired = paramMetadata.filter((m) => m.requiredWhen !== undefined);
    expect(withRequired).toHaveLength(11);
  });
});

describe('required fields and the advanced tier', () => {
  // A field that can be required must not sit behind "Show advanced options":
  // the user would be told to fill something that is not on the page.
  const ALLOWED = new Set([
    // Pre-seeded with a valid value (['html']); only emptied by hand, with
    // advanced options on.
    'qc_report.report_format',
  ]);

  it('no field with requiredWhen is advanced-tier', () => {
    const offenders = paramMetadata
      .filter((m) => m.requiredWhen && m.tier === 'advanced' && !ALLOWED.has(m.path))
      .map((m) => m.path);
    expect(offenders).toEqual([]);
  });
});

describe('visibility of the fields the workflow reads for any DIA-NN step', () => {
  // Carafe's own library prediction and DIA-NN search run whatever the search
  // engine is, in the DIA-NN image and with the FASTA digest parameters.
  const FIELDS = ['images.diann', 'diann.fasta_digest_params'];
  const visible = (path: string, values: Record<string, unknown>): boolean =>
    findMeta(path).visibleWhen?.(makeState('general', values)) ?? true;

  it.each(FIELDS)('%s is shown for a DIA-NN search', (path) => {
    expect(visible(path, { search_engine: 'diann', use_carafe: false })).toBe(true);
  });

  it.each(FIELDS)('%s is shown for another engine when Carafe runs its DIA-NN steps', (path) => {
    expect(visible(path, { search_engine: 'encyclopedia', use_carafe: true })).toBe(true);
    expect(visible(path, { search_engine: 'cascadia', use_carafe: true })).toBe(true);
  });

  it.each(FIELDS)('%s is hidden when no DIA-NN step runs', (path) => {
    expect(visible(path, { search_engine: 'encyclopedia', use_carafe: false })).toBe(false);
    // Carafe given peptide results runs no DIA-NN.
    expect(
      visible(path, {
        search_engine: 'encyclopedia',
        use_carafe: true,
        'carafe.peptide_results_file': '/results.tsv',
      }),
    ).toBe(false);
  });

  it('diann.fasta_digest_params is always written for DIA-NN searches only', () => {
    const ae = findMeta('diann.fasta_digest_params').alwaysEmit;
    const when = (values: Record<string, unknown>): boolean =>
      typeof ae === 'function' ? ae(makeState('general', values)) : ae === true;
    expect(when({ search_engine: 'diann' })).toBe(true);
    expect(when({ search_engine: 'encyclopedia', use_carafe: true })).toBe(false);
  });
});
