// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { previewClearTargetsForModeChange, useStore } from '../store';
import { createDefaultState } from '../formState';
import { emitConfig } from '../../emit/emitConfig';
import { runValidation } from '../../validation/runValidation';
import { computeWorkflowGraph } from '../../workflow/computeWorkflowGraph';

beforeEach(() => {
  localStorage.clear();
  useStore.setState({ ...createDefaultState(), migrationNotes: undefined });
});

describe('store basics', () => {
  it('starts in general mode with Carafe enabled, search_engine pre-seeded, qc/batch skip seeded', () => {
    const s = useStore.getState();
    expect(s.mode).toBe('general');
    expect(s.values).toEqual({
      use_carafe: true,
      search_engine: 'diann',
      'qc_report.skip': false,
      'qc_report.report_format': ['html'],
      'batch_report.skip': true,
      'skyline.group_proteins': true,
      'msconvert.do_demultiplex': true,
      'diann.site_scoring': true,
      'digestion.enzyme': 'trypsin',
      'digestion.missed_cleavages': 1,
      'digestion.min_length': 8,
      'digestion.max_length': 30,
      'precursors.min_charge': 2,
      'precursors.max_charge': 3,
    });
    expect(s.touched).toEqual({});
    expect(s.showAdvanced).toBe(false);
  });

  it('setValue marks the path touched and stores the value', () => {
    useStore.getState().setValue('fasta', '/path/to/db.fasta');
    const s = useStore.getState();
    expect(s.values['fasta']).toBe('/path/to/db.fasta');
    expect(s.touched['fasta']).toBe(true);
  });

  it('clearValue removes both the value and the touched flag', () => {
    const { setValue, clearValue } = useStore.getState();
    setValue('fasta', '/x.fasta');
    clearValue('fasta');
    const s = useStore.getState();
    expect(s.values['fasta']).toBeUndefined();
    expect(s.touched['fasta']).toBeUndefined();
  });

  it('toggleAdvanced flips the advanced flag', () => {
    useStore.getState().toggleAdvanced();
    expect(useStore.getState().showAdvanced).toBe(true);
    useStore.getState().toggleAdvanced();
    expect(useStore.getState().showAdvanced).toBe(false);
  });

  it('reset restores defaults', () => {
    const { setValue, toggleAdvanced, reset } = useStore.getState();
    setValue('fasta', '/x.fasta');
    toggleAdvanced();
    reset();
    const s = useStore.getState();
    expect(s.values).toEqual({
      use_carafe: true,
      search_engine: 'diann',
      'qc_report.skip': false,
      'qc_report.report_format': ['html'],
      'batch_report.skip': true,
      'skyline.group_proteins': true,
      'msconvert.do_demultiplex': true,
      'diann.site_scoring': true,
      'digestion.enzyme': 'trypsin',
      'digestion.missed_cleavages': 1,
      'digestion.min_length': 8,
      'digestion.max_length': 30,
      'precursors.min_charge': 2,
      'precursors.max_charge': 3,
    });
    expect(s.touched).toEqual({});
    expect(s.showAdvanced).toBe(false);
    expect(s.mode).toBe('general');
  });
});

describe("the wizard's spectra format (quant_input_format)", () => {
  // The wizard stores its answer with setValue, so the key is touched. It is
  // the wizard's own note, not a parameter of the workflow.
  it('is not written to the config, and stays in the state for the wizard and the workflow graph', () => {
    const before = emitConfig(useStore.getState(), { timestamp: new Date(0) });
    useStore.getState().setValue('quant_input_format', 'raw');
    const s = useStore.getState();
    expect(s.values['quant_input_format']).toBe('raw');
    expect(s.touched['quant_input_format']).toBe(true);
    const out = emitConfig(s, { timestamp: new Date(0) });
    expect(out).not.toContain('quant_input_format');
    expect(out).not.toContain('Preserved from uploaded config');
    expect(out).toBe(before);
  });

  it('is still what the workflow graph of a PDC study goes by', () => {
    const { setMode, setValue } = useStore.getState();
    setMode('pdc');
    setValue('pdc.study_id', 'PDC000504');
    const has = (id: string): boolean =>
      computeWorkflowGraph(useStore.getState()).nodes.some((n) => n.id === id);
    setValue('quant_input_format', 'mzml');
    expect(has('process.msconvert')).toBe(false);
    setValue('quant_input_format', 'raw');
    expect(has('process.msconvert')).toBe(true);
    const out = emitConfig(useStore.getState());
    expect(out).toContain("pdc.study_id = 'PDC000504'");
    expect(out).not.toContain('quant_input_format');
  });
});

describe('mode switch clears the now-invisible branch', () => {
  it('switching general -> pdc clears any general-only values that were set', () => {
    const { setValue, setMode } = useStore.getState();
    setValue('quant_spectra_dir', { kind: 'single', path: '/data' });
    setValue('replicate_metadata', '/m.csv');
    setValue('fasta', '/db.fasta');

    setMode('pdc');
    const s = useStore.getState();

    expect(s.mode).toBe('pdc');
    expect(s.values['quant_spectra_dir']).toBeUndefined();
    expect(s.values['replicate_metadata']).toBeUndefined();
    expect(s.values['fasta']).toBe('/db.fasta');
    expect(s.touched['fasta']).toBe(true);
    expect(s.touched['quant_spectra_dir']).toBeUndefined();
  });

  it('switching pdc -> general clears pdc.* values', () => {
    const { setValue, setMode } = useStore.getState();
    setMode('pdc');
    setValue('pdc.study_id', 'PDC000504');
    setValue('pdc.n_raw_files', 10);
    setValue('fasta', '/db.fasta');

    setMode('general');
    const s = useStore.getState();

    expect(s.mode).toBe('general');
    expect(s.values['pdc.study_id']).toBeUndefined();
    expect(s.values['pdc.n_raw_files']).toBeUndefined();
    expect(s.values['fasta']).toBe('/db.fasta');
  });

  it('previewClearTargetsForModeChange surfaces what would be cleared without mutating state', () => {
    const { setValue, setMode } = useStore.getState();
    setValue('quant_spectra_dir', { kind: 'single', path: '/x' });
    setValue('fasta', '/db.fasta');

    const targets = previewClearTargetsForModeChange(useStore.getState(), 'pdc');
    expect(targets).toContain('quant_spectra_dir');
    expect(targets).not.toContain('fasta');
    expect(useStore.getState().mode).toBe('general');

    setMode('pdc');
    expect(useStore.getState().values['quant_spectra_dir']).toBeUndefined();
  });

  it('no-op when target mode equals current mode', () => {
    const { setValue, setMode } = useStore.getState();
    setValue('quant_spectra_dir', { kind: 'single', path: '/x' });
    setMode('general');
    expect(useStore.getState().values['quant_spectra_dir']).toEqual({
      kind: 'single',
      path: '/x',
    });
  });

  it('clears carafe.source when its PDC-only value is invalid in general mode', () => {
    const { setValue, setMode } = useStore.getState();
    setMode('pdc');
    setValue('carafe.source', 'pdc-sample');
    setValue('carafe.pdc_n_files', 3);

    setMode('general');
    const s = useStore.getState();
    expect(s.values['carafe.source']).toBeUndefined();
    expect(s.touched['carafe.source']).toBeUndefined();
  });

  it('preserves carafe.source when the value is still valid (file/dir) after switching to general', () => {
    const { setValue, setMode } = useStore.getState();
    setMode('pdc');
    setValue('carafe.source', 'dir');

    setMode('general');
    expect(useStore.getState().values['carafe.source']).toBe('dir');
  });
});

describe('loadFromConfig (upload)', () => {
  it('replaces form state and marks loaded paths touched', () => {
    const { setValue, loadFromConfig } = useStore.getState();
    setValue('fasta', '/old.fasta');
    setValue('email', 'old@example.com');

    loadFromConfig({
      mode: 'general',
      values: {
        fasta: '/new.fasta',
        quant_spectra_dir: { kind: 'single', path: '/data' },
      },
      touched: { fasta: true, quant_spectra_dir: true },
    });

    const s = useStore.getState();
    expect(s.values['fasta']).toBe('/new.fasta');
    expect(s.values['quant_spectra_dir']).toEqual({ kind: 'single', path: '/data' });
    // The previously-touched email is gone — replace, not merge.
    expect(s.values['email']).toBeUndefined();
    expect(s.touched).toEqual({ fasta: true, quant_spectra_dir: true });
  });

  it('preserves the createDefaultState seeds when the file does not mention them', () => {
    const { loadFromConfig } = useStore.getState();
    loadFromConfig({
      mode: 'general',
      values: { fasta: '/db.fasta' },
      touched: { fasta: true },
    });
    const s = useStore.getState();
    // Seeds remain available so the form reads sensible defaults.
    expect(s.values['use_carafe']).toBe(true);
    expect(s.values['search_engine']).toBe('diann');
    expect(s.values['qc_report.skip']).toBe(false);
    expect(s.values['skyline.group_proteins']).toBe(true);
    // Seeds are not marked touched — only the loaded path is.
    expect(s.touched).toEqual({ fasta: true });
  });

  it('loaded values override seeds where they overlap', () => {
    const { loadFromConfig } = useStore.getState();
    loadFromConfig({
      mode: 'general',
      values: {
        search_engine: 'encyclopedia',
        use_carafe: false,
      },
      touched: { search_engine: true, use_carafe: true },
    });
    const s = useStore.getState();
    expect(s.values['search_engine']).toBe('encyclopedia');
    expect(s.values['use_carafe']).toBe(false);
  });

  it('switches mode without firing setMode\'s clearing logic', () => {
    const { loadFromConfig } = useStore.getState();
    // A loaded PDC config shouldn't trigger general-mode clearing of
    // its own pdc.* values.
    loadFromConfig({
      mode: 'pdc',
      values: { 'pdc.study_id': 'PDC1', 'pdc.n_raw_files': 5 },
      touched: { 'pdc.study_id': true, 'pdc.n_raw_files': true },
    });
    const s = useStore.getState();
    expect(s.mode).toBe('pdc');
    expect(s.values['pdc.study_id']).toBe('PDC1');
    expect(s.values['pdc.n_raw_files']).toBe(5);
  });

  it('resets activeSection but preserves showAdvanced', () => {
    const { setActiveSection, setShowAdvanced, loadFromConfig } = useStore.getState();
    setActiveSection('search');
    setShowAdvanced(true);

    loadFromConfig({
      mode: 'general',
      values: { fasta: '/x.fasta' },
      touched: { fasta: true },
    });

    const s = useStore.getState();
    expect(s.activeSection).toBe(null);
    expect(s.showAdvanced).toBe(true);
  });

  it('loads preservedOuterText from the upload', () => {
    const { loadFromConfig } = useStore.getState();
    loadFromConfig({
      mode: 'general',
      values: { fasta: '/db.fasta' },
      touched: { fasta: true },
      preservedOuterText: 'process { cpus = 4 }',
    });
    expect(useStore.getState().preservedOuterText).toBe('process { cpus = 4 }');
  });

  it('reset clears preservedOuterText', () => {
    const { loadFromConfig, reset } = useStore.getState();
    loadFromConfig({
      mode: 'general',
      values: { fasta: '/db.fasta' },
      touched: { fasta: true },
      preservedOuterText: 'process { cpus = 4 }',
    });
    expect(useStore.getState().preservedOuterText).toBe('process { cpus = 4 }');
    reset();
    expect(useStore.getState().preservedOuterText).toBeUndefined();
  });
});

describe('localStorage persistence', () => {
  it('persists state to localStorage on changes', async () => {
    useStore.getState().setValue('fasta', '/persisted.fasta');
    await new Promise((r) => setTimeout(r, 0));
    const raw = localStorage.getItem('nf-skyline-dia-ms.config-builder.v1');
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.state.values.fasta).toBe('/persisted.fasta');
    expect(parsed.version).toBe(13);
  });

  const persistedDraft = (version: number, state: Record<string, unknown>): void => {
    localStorage.setItem(
      'nf-skyline-dia-ms.config-builder.v1',
      JSON.stringify({ version, state }),
    );
  };

  it('keeps a v10 draft and removes the nulls an upload no longer loads', async () => {
    // Before v11 an uploaded `x = null` was stored as a touched null.
    persistedDraft(10, {
      ...createDefaultState(),
      storeVersion: 10,
      values: {
        ...createDefaultState().values,
        search_engine: null,
        fasta: '/kept.fasta',
        'diann.mass_acc': null,
        'skyline.document_name': null,
        'images.proteowizard': null,
      },
      touched: {
        search_engine: true,
        fasta: true,
        'diann.mass_acc': true,
        'skyline.document_name': true,
        'images.proteowizard': true,
      },
      showAdvanced: true,
    });
    await useStore.persist.rehydrate();
    const s = useStore.getState();
    expect(s.values['fasta']).toBe('/kept.fasta');
    expect(s.showAdvanced).toBe(true);
    expect(s.storeVersion).toBe(13);
    // Not set where null is the default; dropped where the form has another default.
    expect('diann.mass_acc' in s.values).toBe(false);
    expect('skyline.document_name' in s.values).toBe(false);
    // No-search mode and a hidden parameter keep their null.
    expect(s.values['search_engine']).toBe(null);
    expect(s.values['images.proteowizard']).toBe(null);
    expect(s.touched).toEqual({ search_engine: true, fasta: true, 'images.proteowizard': true });
  });

  // v12: the workflow's modification parameters. A draft is kept, and what
  // the workflow now stops on is taken out of it.
  it('keeps a v11 draft, takes the removed Carafe parameters and the two old options out, and says so', async () => {
    persistedDraft(11, {
      ...createDefaultState(),
      storeVersion: 11,
      values: {
        ...createDefaultState().values,
        fasta: '/kept.fasta',
        'carafe.source': 'file',
        'carafe.spectra_file': '/train/a.mzML',
        'carafe.include_phosphorylation': true,
        'carafe.include_oxidized_methionine': false,
        'carafe.max_mod_option': '-maxVar 2',
        'carafe.cli_options': '-fdr 0.05 -fixMod 1 -clip_n_m',
        'diann.fasta_digest_params': "--cut 'K*,R*,!*P' --unimod4 --missed-cleavages 2",
      },
      touched: {
        fasta: true,
        'carafe.source': true,
        'carafe.spectra_file': true,
        'carafe.include_phosphorylation': true,
        'carafe.include_oxidized_methionine': true,
        'carafe.max_mod_option': true,
        'carafe.cli_options': true,
        'diann.fasta_digest_params': true,
      },
    });
    await useStore.persist.rehydrate();
    const s = useStore.getState();
    expect(s.storeVersion).toBe(13);
    expect(s.values['fasta']).toBe('/kept.fasta');
    for (const gone of [
      'carafe.include_phosphorylation',
      'carafe.include_oxidized_methionine',
      'carafe.max_mod_option',
    ]) {
      expect(gone in s.values).toBe(false);
      expect(gone in s.touched).toBe(false);
    }
    expect(s.values['modifications.variable']).toEqual(['Phospho@STY']);
    expect(s.values['modifications.max_variable']).toBe(2);
    expect(s.touched['modifications.variable']).toBe(true);
    expect(s.values['carafe.cli_options']).toBe('-fdr 0.05 -clip_n_m');
    expect(s.values['diann.fasta_digest_params']).toBe("--cut 'K*,R*,!*P' --missed-cleavages 2");
    expect(s.migrationNotes).toHaveLength(3);
    // What the migrated draft writes is free of everything the workflow stops on.
    // (The comments of the file name the options; the settings must not.)
    const out = emitConfig(s)
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(out).not.toMatch(/include_phosphorylation|include_oxidized_methionine|max_mod_option|--unimod4|-fixMod/);
    expect(runValidation(s).crossFieldIssues.filter((i) => i.ruleId.includes('modification'))).toEqual([]);

    useStore.getState().dismissMigrationNotes();
    expect(useStore.getState().migrationNotes).toBeUndefined();
  });

  it('a v11 draft with nothing old in it is kept as it is, without a note', async () => {
    persistedDraft(11, {
      ...createDefaultState(),
      storeVersion: 11,
      values: { ...createDefaultState().values, fasta: '/kept.fasta' },
      touched: { fasta: true },
    });
    await useStore.persist.rehydrate();
    const s = useStore.getState();
    expect(s.values).toEqual({ ...createDefaultState().values, fasta: '/kept.fasta' });
    expect(s.touched).toEqual({ fasta: true });
    expect(s.migrationNotes).toBeUndefined();
  });

  it('gives a kept draft the seed that v12 added, so that the site scoring switch shows on', async () => {
    // As a v11 browser saved it: no diann.site_scoring among its values.
    // Nor the six settings that v13 added.
    const v11Values: Record<string, unknown> = Object.fromEntries(
      Object.entries({ ...createDefaultState().values, fasta: '/kept.fasta' }).filter(([k]) => !/^(digestion|precursors)\./.test(k)),
    );
    delete v11Values['diann.site_scoring'];
    persistedDraft(11, { ...createDefaultState(), storeVersion: 11, values: v11Values, touched: { fasta: true } });
    await useStore.persist.rehydrate();
    expect(useStore.getState().values).toEqual({ ...createDefaultState().values, fasta: '/kept.fasta' });
    expect(useStore.getState().touched).toEqual({ fasta: true });
    // A draft that had turned it off keeps that.
    persistedDraft(11, {
      ...createDefaultState(),
      storeVersion: 11,
      values: { ...v11Values, 'diann.site_scoring': false },
      touched: { 'diann.site_scoring': true },
    });
    await useStore.persist.rehydrate();
    expect(useStore.getState().values['diann.site_scoring']).toBe(false);
  });

  it('keeps a v12 draft, gives it the seeds v13 added, and converts nothing', async () => {
    // As a v12 browser saved it: none of the six settings among its values.
    const v12Values = Object.fromEntries(
      Object.entries(createDefaultState().values).filter(([k]) => !/^(digestion|precursors)\./.test(k)),
    );
    const digest = "--cut 'K*,R*,!*P' --missed-cleavages 2";
    persistedDraft(12, {
      ...createDefaultState(),
      storeVersion: 12,
      values: { ...v12Values, fasta: '/kept.fasta', 'diann.fasta_digest_params': digest },
      touched: { fasta: true, 'diann.fasta_digest_params': true },
    });
    await useStore.persist.rehydrate();
    const s = useStore.getState();
    expect(s.storeVersion).toBe(13);
    expect(s.values).toEqual({ ...createDefaultState().values, fasta: '/kept.fasta', 'diann.fasta_digest_params': digest });
    expect(s.touched).toEqual({ fasta: true, 'diann.fasta_digest_params': true });
    expect(s.migrationNotes).toBeUndefined();
    // The string is refused, not changed, and no question of v12 is asked again.
    const ids = runValidation(s).crossFieldIssues.map((i) => i.ruleId);
    expect(ids).toContain('diann-fasta-digest-digestion-options');
    expect(ids).not.toContain('modifications-fixed-confirm');
  });

  it('a v11 draft whose digest string had lost --unimod4 asks for the fixed modification', async () => {
    persistedDraft(11, {
      ...createDefaultState(),
      storeVersion: 11,
      // None of the six settings of v13 among them, as in every v11 draft.
      values: {
        ...Object.fromEntries(Object.entries(createDefaultState().values).filter(([k]) => !/^(digestion|precursors)\./.test(k))),
        use_carafe: false,
        'diann.fasta_digest_params': "--cut 'K*,R*,!*P' --missed-cleavages 1",
      },
      touched: { use_carafe: true, 'diann.fasta_digest_params': true },
    });
    await useStore.persist.rehydrate();
    const asked = (): boolean =>
      runValidation(useStore.getState()).crossFieldIssues.some(
        (i) => i.ruleId === 'modifications-fixed-confirm',
      );
    expect(asked()).toBe(true);
    expect(useStore.getState().migrationNotes).toHaveLength(1);
    useStore.getState().setValue('modifications.fixed', []);
    expect(asked()).toBe(false);
    expect(emitConfig(useStore.getState())).toContain('modifications.fixed = []');
  });

  it('reset and loadFromConfig clear the migration notes', () => {
    useStore.setState({ migrationNotes: ['x'] });
    useStore.getState().loadFromConfig({ mode: 'general', values: {}, touched: {} });
    expect(useStore.getState().migrationNotes).toBeUndefined();
    useStore.setState({ migrationNotes: ['x'] });
    useStore.getState().reset();
    expect(useStore.getState().migrationNotes).toBeUndefined();
  });

  it('drops a damaged draft for the defaults instead of breaking the page', async () => {
    for (const state of [
      { ...createDefaultState(), values: null },
      { ...createDefaultState(), touched: null },
      { ...createDefaultState(), values: 'text' },
      { ...createDefaultState(), values: [] },
      null,
    ]) {
      useStore.setState({ ...createDefaultState(), migrationNotes: undefined });
      localStorage.setItem(
        'nf-skyline-dia-ms.config-builder.v1',
        JSON.stringify({ version: 13, state }),
      );
      await useStore.persist.rehydrate();
      const s = useStore.getState();
      expect(s.values).toEqual(createDefaultState().values);
      expect(s.touched).toEqual({});
      // The form can be drawn from it.
      expect(() => runValidation(s)).not.toThrow();
      expect(() => emitConfig(s)).not.toThrow();
    }
  });

  it('still resets a draft older than v10', async () => {
    persistedDraft(9, {
      ...createDefaultState(),
      storeVersion: 9,
      values: { fasta: '/old.fasta' },
      touched: { fasta: true },
    });
    await useStore.persist.rehydrate();
    const s = useStore.getState();
    expect('fasta' in s.values).toBe(false);
    expect(s.touched).toEqual({});
  });
});

describe('metadata', () => {
  const table = {
    fileName: 'm.csv',
    format: 'csv' as const,
    columns: ['Replicate', 'Batch'],
    rows: [{ Replicate: 'S1', Batch: 'B1' }],
  };

  it('loadMetadata stores the table; clearMetadata removes it', () => {
    const { loadMetadata, clearMetadata } = useStore.getState();
    loadMetadata(table);
    expect(useStore.getState().metadata).toEqual(table);
    clearMetadata();
    expect(useStore.getState().metadata).toBeUndefined();
  });

  it('reset clears the loaded metadata', () => {
    const { loadMetadata, reset } = useStore.getState();
    loadMetadata(table);
    reset();
    expect(useStore.getState().metadata).toBeUndefined();
  });

  it('loadFromConfig preserves loaded metadata (orthogonal artifacts)', () => {
    const { loadMetadata, loadFromConfig } = useStore.getState();
    loadMetadata(table);
    loadFromConfig({
      mode: 'general',
      values: { fasta: '/db.fasta' },
      touched: { fasta: true },
    });
    expect(useStore.getState().metadata).toEqual(table);
  });

  it('does not change values/touched/mode', () => {
    const { setValue, loadMetadata } = useStore.getState();
    setValue('fasta', '/db.fasta');
    loadMetadata(table);
    const s = useStore.getState();
    expect(s.values['fasta']).toBe('/db.fasta');
    expect(s.touched['fasta']).toBe(true);
    expect(s.mode).toBe('general');
  });

  it('persists metadata to localStorage', async () => {
    useStore.getState().loadMetadata(table);
    await new Promise((r) => setTimeout(r, 0));
    const raw = localStorage.getItem('nf-skyline-dia-ms.config-builder.v1');
    const parsed = JSON.parse(raw!);
    expect(parsed.state.metadata).toEqual(table);
  });
});
