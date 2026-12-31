import { describe, expect, it } from 'vitest';
import { paramMetadata, type FormState } from '../../params/paramMetadata';
import { schemaDerived } from '../../params/schemaDerived.generated';
import { createDefaultState } from '../../state/formState';
import { runValidation } from '../../validation/runValidation';
import { mapToState, type UploadIssue } from '../mapToState';
import type { ParsedEntry, ParsedValue } from '../types';

function e(path: string, value: ParsedValue, line = 1): ParsedEntry {
  return { path, value, line, col: 1 };
}

function issueKinds(issues: readonly UploadIssue[]): string[] {
  return issues.map((i) => i.kind);
}

function findIssue<K extends UploadIssue['kind']>(
  issues: readonly UploadIssue[],
  kind: K,
): Extract<UploadIssue, { kind: K }> | undefined {
  return issues.find((i) => i.kind === kind) as
    | Extract<UploadIssue, { kind: K }>
    | undefined;
}

describe('mapToState — happy paths', () => {
  it('loads a minimal general-mode config', () => {
    const r = mapToState([
      e('fasta', '/db.fasta'),
      e('quant_spectra_dir', '/data/wide'),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.mode).toBe('general');
    expect(r.state.values['fasta']).toBe('/db.fasta');
    expect(r.state.values['quant_spectra_dir']).toEqual({
      kind: 'single',
      path: '/data/wide',
    });
    expect(r.state.values['search_engine']).toBe('diann');
    expect(r.state.touched['fasta']).toBe(true);
    expect(r.state.touched['search_engine']).toBe(true);
    // use_carafe inferred false (no carafe.* in file).
    expect(r.state.values['use_carafe']).toBe(false);
    expect(r.state.touched['use_carafe']).toBe(true);
    expect(r.report.loadedCount).toBe(3);
  });

  it('loads a list-form quant_spectra_dir', () => {
    const r = mapToState([e('quant_spectra_dir', ['/a', '/b'])]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['quant_spectra_dir']).toEqual({
      kind: 'list',
      paths: ['/a', '/b'],
    });
  });

  it('loads a batch-map quant_spectra_dir', () => {
    const r = mapToState([
      e('quant_spectra_dir', { PlateA: '/data/A', PlateB: '/data/B' }),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['quant_spectra_dir']).toEqual({
      kind: 'batch-map',
      entries: [
        { name: 'PlateA', paths: ['/data/A'] },
        { name: 'PlateB', paths: ['/data/B'] },
      ],
    });
  });

  it('loads a batch-map whose values are lists of directories', () => {
    const r = mapToState([
      e('quant_spectra_dir', { PlateA: ['/data/A1', '/data/A2'], PlateB: '/data/B' }),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['quant_spectra_dir']).toEqual({
      kind: 'batch-map',
      entries: [
        { name: 'PlateA', paths: ['/data/A1', '/data/A2'] },
        { name: 'PlateB', paths: ['/data/B'] },
      ],
    });
  });

  it('loads booleans, integers, numbers, strings, null', () => {
    const r = mapToState([
      e('qc_report.skip', false),
      e('slack.enabled', true),
      e('max_cpus', 16),
      e('cascadia.score_threshold', 0.7),
      e('email', 'me@example.com'),
      e('search_engine', null),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['qc_report.skip']).toBe(false);
    expect(r.state.values['slack.enabled']).toBe(true);
    expect(r.state.values['max_cpus']).toBe(16);
    expect(r.state.values['cascadia.score_threshold']).toBe(0.7);
    expect(r.state.values['email']).toBe('me@example.com');
    expect(r.state.values['search_engine']).toBe(null);
  });
});

describe('mapToState — path classification', () => {
  it('reports IGNORED_PARAM_PATHS entries as ignored-param', () => {
    const r = mapToState([e('aws.region', 'us-east-1')]);
    expect(issueKinds(r.report.issues)).toContain('ignored-param');
    expect(r.state.values['aws.region']).toBeUndefined();
  });

  it('loads schema-hidden entries and reports hidden-param-preserved', () => {
    const r = mapToState([e('images.proteowizard', 'custom/pwiz:1.0')]);
    const hit = findIssue(r.report.issues, 'hidden-param-preserved');
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('images.proteowizard');
    // The hidden param IS loaded into state so it round-trips into the
    // generated config — power users with custom image pins shouldn't
    // lose them on download.
    expect(r.state.values['images.proteowizard']).toBe('custom/pwiz:1.0');
    expect(r.state.touched['images.proteowizard']).toBe(true);
  });

  it('loads surfaceHidden ParamMeta entries through the regular UI path', () => {
    // images.diann is hidden in the schema but ParamMeta opts in via
    // surfaceHidden so the value populates the form field and is NOT
    // flagged as hidden-preserved.
    const r = mapToState([e('images.diann', 'quay.io/user/diann:2.0')]);
    expect(issueKinds(r.report.issues)).not.toContain('hidden-param-preserved');
    expect(r.state.values['images.diann']).toBe('quay.io/user/diann:2.0');
    expect(r.state.touched['images.diann']).toBe(true);
  });

  it('reports paths not in schema as unknown-param', () => {
    const r = mapToState([e('not.a.real.path', 'whatever')]);
    const hit = findIssue(r.report.issues, 'unknown-param');
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('not.a.real.path');
    expect(hit?.rawValue).toBe('whatever');
    expect(r.state.values['not.a.real.path']).toBeUndefined();
  });

  it('loads glob/regex paths exposed only via a virtual parent (no direct ParamMeta)', () => {
    // quant_spectra_glob, chromatogram_library_spectra_glob, and the carafe
    // glob/regex pair are reachable through the glob-regex-pair widgets'
    // `affects` lists, not as their own ParamMeta entries. Without the
    // virtual-parent fallback in classify(), upload would flag these as
    // unknown-param and silently drop user-set glob values.
    const r = mapToState([
      e('quant_spectra_glob', '*.mzML'),
      e('chromatogram_library_spectra_glob', '*.raw'),
      e('carafe.spectra_glob', '*.d.zip'),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['quant_spectra_glob']).toBe('*.mzML');
    expect(r.state.values['chromatogram_library_spectra_glob']).toBe('*.raw');
    expect(r.state.values['carafe.spectra_glob']).toBe('*.d.zip');
    expect(r.state.touched['quant_spectra_glob']).toBe(true);
  });
});

describe('mapToState — type / enum / range', () => {
  it('reports type-mismatch for boolean field given a string', () => {
    const r = mapToState([e('qc_report.skip', 'yes')]);
    const hit = findIssue(r.report.issues, 'type-mismatch');
    expect(hit).toBeDefined();
    expect(hit?.path).toBe('qc_report.skip');
    expect(hit?.gotType).toBe('string');
    expect(r.state.values['qc_report.skip']).toBeUndefined();
  });

  it('reports type-mismatch for integer field given a decimal', () => {
    const r = mapToState([e('max_cpus', 1.5)]);
    expect(issueKinds(r.report.issues)).toContain('type-mismatch');
    expect(r.state.values['max_cpus']).toBeUndefined();
  });

  it('reports enum-mismatch for unknown enum value', () => {
    const r = mapToState([e('search_engine', 'mascot')]);
    const hit = findIssue(r.report.issues, 'enum-mismatch');
    expect(hit).toBeDefined();
    expect(hit?.allowed.length).toBeGreaterThan(0);
  });

  it('reports range-violation for value below minimum but keeps the value', () => {
    const r = mapToState([e('carafe.pdc_n_files', 0)]);
    const hit = findIssue(r.report.issues, 'range-violation');
    expect(hit).toBeDefined();
    expect(hit?.value).toBe(0);
    // Range violations are non-fatal — value still loads so the form's
    // validator can take over.
    expect(r.state.values['carafe.pdc_n_files']).toBe(0);
  });

  it('reports range-violation for value above maximum', () => {
    const r = mapToState([e('cascadia.score_threshold', 1.5)]);
    const hit = findIssue(r.report.issues, 'range-violation');
    expect(hit).toBeDefined();
    expect(hit?.max).toBe(1);
  });
});

describe('mapToState — string-or-list coercion', () => {
  it('keeps a single string for a file-or-url widget (carafe.spectra_dir)', () => {
    const r = mapToState([e('carafe.spectra_dir', '/dir/of/spectra')]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['carafe.spectra_dir']).toBe('/dir/of/spectra');
  });

  it('truncates a list to its first element when the widget is single-string', () => {
    const r = mapToState([
      e('chromatogram_library_spectra_dir', ['/one', '/two', '/three']),
    ]);
    const hit = findIssue(r.report.issues, 'list-truncated-to-string');
    expect(hit).toBeDefined();
    expect(hit?.kept).toBe('/one');
    expect(r.state.values['chromatogram_library_spectra_dir']).toBe('/one');
  });

  it('wraps a single string into a list for a string-list widget (carafe.pdc_files)', () => {
    const r = mapToState([e('carafe.pdc_files', 'just-one.raw')]);
    const hit = findIssue(r.report.issues, 'string-coerced-to-list');
    expect(hit).toBeDefined();
    expect(r.state.values['carafe.pdc_files']).toEqual(['just-one.raw']);
  });

  it('keeps an array for a string-list widget unchanged', () => {
    const r = mapToState([e('carafe.pdc_files', ['a.raw', 'b.raw'])]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['carafe.pdc_files']).toEqual(['a.raw', 'b.raw']);
  });

  it('keeps an array for a multi-enum widget (qc_report.report_format)', () => {
    const r = mapToState([e('qc_report.report_format', ['html', 'pdf'])]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['qc_report.report_format']).toEqual(['html', 'pdf']);
  });

  it('wraps a scalar string into a list for a multi-enum widget', () => {
    const r = mapToState([e('qc_report.report_format', 'html')]);
    const hit = findIssue(r.report.issues, 'string-coerced-to-list');
    expect(hit).toBeDefined();
    expect(r.state.values['qc_report.report_format']).toEqual(['html']);
  });
});

describe('mapToState — modifications', () => {
  it('loads the two lists as written, entries outside the table included', () => {
    const r = mapToState([
      e('modifications.fixed', []),
      e('modifications.variable', ['Phospho@STY', 'Sulfo@Y']),
      e('modifications.max_variable', 2),
      e('diann.site_scoring', false),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['modifications.fixed']).toEqual([]);
    expect(r.state.values['modifications.variable']).toEqual(['Phospho@STY', 'Sulfo@Y']);
    expect(r.state.values['modifications.max_variable']).toBe(2);
    expect(r.state.values['diann.site_scoring']).toBe(false);
    // The entry the table lacks is kept for the user to see, and blocks the download.
    const fired = runValidation(r.state).crossFieldIssues.map((i) => i.ruleId);
    expect(fired).toContain('modifications-entries-known');
  });

  it('wraps a single entry in a list (the workflow takes a list only)', () => {
    const r = mapToState([e('modifications.variable', 'Oxidation@M')]);
    expect(r.state.values['modifications.variable']).toEqual(['Oxidation@M']);
    expect(issueKinds(r.report.issues)).toEqual(['string-coerced-to-list']);
  });

  it('does not load null into either list', () => {
    const r = mapToState([e('modifications.fixed', null), e('modifications.variable', null)]);
    expect('modifications.fixed' in r.state.values).toBe(false);
    expect('modifications.variable' in r.state.values).toBe(false);
    expect(issueKinds(r.report.issues)).toEqual(['type-mismatch', 'type-mismatch']);
  });

  it('keeps max_variable outside 1 to 5 with a note; the field then reports it', () => {
    const r = mapToState([e('modifications.max_variable', 9)]);
    expect(r.state.values['modifications.max_variable']).toBe(9);
    expect(issueKinds(r.report.issues)).toEqual(['range-violation']);
    expect(runValidation(r.state).fieldErrors['modifications.max_variable']).toBeDefined();
  });
});

describe('mapToState — Osprey', () => {
  it("loads search_engine = 'osprey', in either spelling", () => {
    for (const engine of ['osprey', 'Osprey']) {
      const r = mapToState([e('search_engine', engine, 4), e('fasta', '/db.fasta')]);
      expect(r.state.values['search_engine']).toBe(engine);
      expect(r.report.issues).toEqual([]);
    }
  });

  it('loads the osprey.* parameters into their fields', () => {
    const r = mapToState([
      e('search_engine', 'osprey'),
      e('osprey.resolution', 'hram'),
      e('osprey.library_params', '--enzyme 1'),
      e('osprey.run_fdr', 0.01),
    ]);
    expect(r.report.issues).toEqual([]);
    expect(r.state.values['osprey.resolution']).toBe('hram');
    expect(r.state.values['osprey.library_params']).toBe('--enzyme 1');
    expect(r.state.values['osprey.run_fdr']).toBe(0.01);
    expect(r.state.touched['osprey.library_params']).toBe(true);
  });

  it('reads a carafe.* file parameter as the training switch, as for Carafe', () => {
    const r = mapToState([
      e('search_engine', 'osprey'),
      e('fasta', '/db.fasta'),
      e('carafe.spectra_file', '/data/a.raw'),
    ]);
    expect(r.state.values['use_carafe']).toBe(true);
    expect(r.state.values['carafe.source']).toBe('file');
    expect(r.state.values['carafe.spectra_file']).toBe('/data/a.raw');
  });

  it('leaves the training switch off for an Osprey configuration without one', () => {
    const r = mapToState([e('search_engine', 'osprey'), e('fasta', '/db.fasta')]);
    expect(r.state.values['use_carafe']).toBe(false);
  });

  it('does not turn the switch on for carafe.use_gpu alone: with Osprey it is a setting of its own', () => {
    const r = mapToState([e('search_engine', 'osprey'), e('fasta', '/db.fasta'), e('carafe.use_gpu', true)]);
    expect(r.state.values['use_carafe']).toBe(false);
    expect(r.state.values['carafe.use_gpu']).toBe(true);
    expect(r.report.inferredCarafeEnabled).toBe(false);
    expect(r.report.ospreyEngine).toBe(true);
    // With another engine any carafe.* line still means Carafe, as before.
    const diann = mapToState([e('search_engine', 'diann'), e('fasta', '/db.fasta'), e('carafe.use_gpu', true)]);
    expect(diann.state.values['use_carafe']).toBe(true);
    expect(diann.report.ospreyEngine).toBe(false);
  });

  it('lists Osprey among the allowed values of a mismatch', () => {
    const r = mapToState([e('search_engine', 'comet')]);
    const issue = findIssue(r.report.issues, 'enum-mismatch');
    expect(issue!.allowed).toContain('osprey');
    expect(issue!.allowed).toContain('diann');
  });
});

describe('mapToState — mode inference', () => {
  it('detects general mode by default', () => {
    const r = mapToState([e('fasta', '/db.fasta')]);
    expect(r.state.mode).toBe('general');
    expect(r.report.modeAmbiguous).toBe(false);
  });

  it('detects PDC mode when pdc.study_id is set', () => {
    const r = mapToState([
      e('pdc.study_id', 'PDC000001'),
      e('search_engine', 'diann'),
    ]);
    expect(r.state.mode).toBe('pdc');
    expect(r.report.modeAmbiguous).toBe(false);
  });

  it('reports mode-ambiguity when both PDC and general inputs are present', () => {
    const r = mapToState([
      e('pdc.study_id', 'PDC000001'),
      e('quant_spectra_dir', '/data/wide'),
      e('search_engine', 'diann'),
    ]);
    expect(r.state.mode).toBe('pdc');
    expect(r.report.modeAmbiguous).toBe(true);
    const hit = findIssue(r.report.issues, 'mode-ambiguity');
    expect(hit).toBeDefined();
    expect(hit?.pdcPaths).toContain('pdc.study_id');
    expect(hit?.generalPaths).toContain('quant_spectra_dir');
  });

  it('does not flag pdc.* without study_id as PDC mode', () => {
    // pdc.s3_download alone (no study_id) shouldn't flip the mode —
    // we treat the study_id as the canonical PDC signal.
    const r = mapToState([
      e('pdc.s3_download', true),
      e('quant_spectra_dir', '/data/wide'),
    ]);
    expect(r.state.mode).toBe('general');
  });
});

describe('mapToState — carafe inference', () => {
  it('infers use_carafe=false when no carafe.* paths are present', () => {
    const r = mapToState([e('fasta', '/db.fasta')]);
    expect(r.report.inferredCarafeEnabled).toBe(false);
    expect(r.state.values['use_carafe']).toBe(false);
    expect(r.report.inferredCarafeSource).toBe(null);
  });

  it('infers use_carafe=true when any carafe.* path is present', () => {
    const r = mapToState([
      e('carafe.cli_options', '-fdr 0.01'),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.inferredCarafeEnabled).toBe(true);
    expect(r.state.values['use_carafe']).toBe(true);
  });

  it('infers carafe.source from carafe.spectra_file', () => {
    const r = mapToState([
      e('carafe.spectra_file', '/in.raw'),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.inferredCarafeSource).toBe('file');
    expect(r.state.values['carafe.source']).toBe('file');
  });

  it('infers carafe.source from carafe.spectra_dir', () => {
    const r = mapToState([
      e('carafe.spectra_dir', '/dir'),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.inferredCarafeSource).toBe('dir');
    expect(r.state.values['carafe.source']).toBe('dir');
  });

  it('infers carafe.source from carafe.pdc_files', () => {
    const r = mapToState([
      e('pdc.study_id', 'PDC1'),
      e('carafe.pdc_files', ['a.raw', 'b.raw']),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.inferredCarafeSource).toBe('pdc-files');
  });

  it('infers carafe.source from carafe.pdc_n_files', () => {
    const r = mapToState([
      e('pdc.study_id', 'PDC1'),
      e('carafe.pdc_n_files', 5),
      e('search_engine', 'diann'),
    ]);
    expect(r.report.inferredCarafeSource).toBe('pdc-sample');
  });

  it('uses an explicit carafe.source over inference', () => {
    const r = mapToState([
      e('carafe.source', 'dir'),
      e('carafe.spectra_dir', '/dir'),
      e('search_engine', 'diann'),
    ]);
    expect(r.state.values['carafe.source']).toBe('dir');
  });

  it('reports carafe-source-mismatch when explicit source contradicts the data', () => {
    const r = mapToState([
      e('carafe.source', 'file'),
      e('carafe.spectra_dir', '/dir'),
      e('search_engine', 'diann'),
    ]);
    const hit = findIssue(r.report.issues, 'carafe-source-mismatch');
    expect(hit).toBeDefined();
    expect(hit?.sourceFromFile).toBe('file');
    expect(hit?.sourceInferred).toBe('dir');
    // The explicit value wins in state.
    expect(r.state.values['carafe.source']).toBe('file');
  });

  it('reports a file that sets more than one Carafe input', () => {
    // The workflow rejects this; the form selects one and writes only that.
    const r = mapToState([
      e('carafe.spectra_dir', '/dir'),
      e('carafe.spectra_file', '/a.mzML'),
      e('search_engine', 'diann'),
    ]);
    expect(r.state.values['carafe.source']).toBe('file');
    const hit = findIssue(r.report.issues, 'carafe-multiple-inputs');
    expect(hit?.used).toBe('carafe.spectra_file');
    expect([...(hit?.paths ?? [])].sort()).toEqual(['carafe.spectra_dir', 'carafe.spectra_file']);
  });

  it('does not report a single Carafe input', () => {
    const r = mapToState([e('carafe.spectra_dir', '/dir'), e('carafe.spectra_glob', '*.raw')]);
    expect(findIssue(r.report.issues, 'carafe-multiple-inputs')).toBeUndefined();
  });
});

describe('mapToState — preserved outer blocks', () => {
  it('leaves state.preservedOuterText absent when no outer blocks were passed', () => {
    const r = mapToState([e('fasta', '/db.fasta')]);
    expect(r.state.preservedOuterText).toBeUndefined();
    expect(r.report.preservedOuterBlockNames).toEqual([]);
  });

  it('concatenates outer-block text in the order received', () => {
    const r = mapToState(
      [e('fasta', '/db.fasta')],
      [
        { name: 'process', text: 'process { cpus = 4 }', line: 1, col: 1 },
        { name: 'docker', text: 'docker { enabled = true }', line: 3, col: 1 },
      ],
    );
    expect(r.state.preservedOuterText).toBe(
      'process { cpus = 4 }\n\ndocker { enabled = true }',
    );
    expect(r.report.preservedOuterBlockNames).toEqual(['process', 'docker']);
  });
});

describe('mapToState — touched semantics', () => {
  it('marks every loaded path touched', () => {
    const r = mapToState([
      e('fasta', '/db.fasta'),
      e('search_engine', 'diann'),
      e('max_cpus', 8),
    ]);
    expect(r.state.touched).toEqual({
      fasta: true,
      search_engine: true,
      max_cpus: true,
      use_carafe: true,
    });
  });
});

// `x = null` is how the workflow's own nextflow.config writes an unset
// parameter. Where null is the parameter's default the line sets nothing, so
// it must load as "not set": no value, not touched, nothing for the
// validator, the inference or the emitter to pick up.
describe('mapToState — null on a form parameter', () => {
  const TOLERANCE_FIELDS = [
    'diann.mass_acc',
    'diann.mass_acc_ms1',
    'diann.scan_window',
    'diann.chrom_lib_mass_acc',
    'diann.chrom_lib_mass_acc_ms1',
    'diann.chrom_lib_scan_window',
  ];

  it('leaves the DIA-NN tolerance fields unset, with nothing to report', () => {
    const r = mapToState([
      e('search_engine', 'diann'),
      ...TOLERANCE_FIELDS.map((p) => e(p, null)),
    ]);
    for (const p of TOLERANCE_FIELDS) {
      expect(p in r.state.values, p).toBe(false);
      expect(p in r.state.touched, p).toBe(false);
    }
    expect(r.report.issues).toEqual([]);
    expect(r.report.loadedCount).toBe(1);
  });

  it('applies one policy to null on every form field, whatever its widget', () => {
    // Every real schema path the form can write, with its effective default:
    // direct entries plus the glob / regex paths reached through a virtual
    // entry's `affects`.
    const formPaths = new Map<string, unknown>();
    for (const meta of paramMetadata) {
      for (const p of meta.affects ?? []) {
        const schema = schemaDerived[p];
        if (schema && !formPaths.has(p)) formPaths.set(p, schema.defaultValue);
      }
    }
    for (const meta of paramMetadata) {
      const schema = schemaDerived[meta.path];
      if (!schema) continue;
      formPaths.set(meta.path, meta.defaultOverride ?? schema.defaultValue);
    }
    const seen = { unset: 0, readAsFalse: 0, dropped: 0, kept: 0 };
    for (const [p, effectiveDefault] of formPaths) {
      const r = mapToState([e(p, null)]);
      const isBoolean = schemaDerived[p]?.shape.kind === 'boolean';
      if (p === 'search_engine') {
        // The one field where null is a value: no-search mode.
        expect(r.state.values[p], p).toBe(null);
        expect(r.state.touched[p], p).toBe(true);
        seen.kept++;
      } else if (isBoolean && effectiveDefault === true) {
        // On by default, and null is falsy in the workflow.
        expect(r.state.values[p], p).toBe(false);
        expect(r.state.touched[p], p).toBe(true);
        expect(issueKinds(r.report.issues), p).toEqual(['null-read-as-false']);
        seen.readAsFalse++;
      } else if (isBoolean || effectiveDefault === null) {
        // The line sets nothing.
        expect(p in r.state.values, p).toBe(false);
        expect(p in r.state.touched, p).toBe(false);
        expect(r.report.issues, p).toEqual([]);
        expect(r.report.loadedCount, p).toBe(0);
        seen.unset++;
      } else {
        // The form would write its own default in place of the null.
        expect(p in r.state.values, p).toBe(false);
        expect(p in r.state.touched, p).toBe(false);
        expect(issueKinds(r.report.issues), p).toEqual(['type-mismatch']);
        seen.dropped++;
      }
      // Whatever the policy, nothing loaded may fail its field's validator.
      const loaded: FormState = {
        ...r.state,
        values: { ...createDefaultState().values, ...r.state.values },
      };
      expect(runValidation(loaded).fieldErrors, p).toEqual({});
    }
    // Guard against the sweep going vacuous after a schema change.
    expect(seen.kept).toBe(1);
    expect(seen.unset).toBeGreaterThan(40);
    expect(seen.readAsFalse).toBeGreaterThan(3);
    expect(seen.dropped).toBeGreaterThan(15);
  });

  it('does not select PDC mode for pdc.study_id = null', () => {
    const r = mapToState([
      e('pdc.study_id', null),
      e('pdc.n_raw_files', null),
      e('quant_spectra_dir', '/data/wide'),
    ]);
    expect(r.state.mode).toBe('general');
    expect(r.report.modeAmbiguous).toBe(false);
    expect(r.report.issues).toEqual([]);
  });

  it('does not turn Carafe on for carafe.* lines that are all null', () => {
    const r = mapToState([
      e('carafe.spectra_file', null),
      e('carafe.spectra_dir', null),
      e('carafe.spectra_regex', null),
      e('carafe.pdc_n_files', null),
      e('fasta', '/db.fasta'),
    ]);
    expect(r.state.values['use_carafe']).toBe(false);
    expect(r.report.inferredCarafeEnabled).toBe(false);
    expect('carafe.source' in r.state.values).toBe(false);
  });

  it('keeps null as a value on search_engine only', () => {
    const r = mapToState([e('search_engine', null)]);
    expect(r.state.values['search_engine']).toBe(null);
    expect(r.state.touched['search_engine']).toBe(true);
    expect(r.report.issues).toEqual([]);
  });

  it('drops null where the default is something else, and says so', () => {
    const r = mapToState([
      e('search_engine', 'diann'),
      e('diann.calibration_n_files', null),
      e('skyline.document_name', null),
      e('diann.search_params', null),
      // Schema default is null, but the form's default (defaultOverride) is ['html'].
      e('qc_report.report_format', null),
    ]);
    const dropped = [
      'diann.calibration_n_files',
      'skyline.document_name',
      'diann.search_params',
      'qc_report.report_format',
    ];
    for (const p of dropped) {
      expect(p in r.state.values, p).toBe(false);
      expect(p in r.state.touched, p).toBe(false);
    }
    expect(r.report.issues.map((i) => ('path' in i ? [i.kind, i.path] : [i.kind]))).toEqual(
      dropped.map((p) => ['type-mismatch', p]),
    );
    expect(r.report.loadedCount).toBe(1);
  });

  it('reads null on a boolean as off: not set, or false where the default is on', () => {
    const r = mapToState([
      // Written as null in the workflow's own nextflow.config.
      e('use_vendor_raw', null),
      e('msconvert_only', null),
      // Off by default.
      e('skyline.skip', null),
      // On by default in the workflow; null turns them off there.
      e('msconvert.do_demultiplex', null),
      e('batch_report.skip', null),
      // Off in the schema, on in the form (defaultOverride).
      e('skyline.group_proteins', null),
      // On in the schema, off in the form.
      e('qc_report.skip', null),
    ]);
    for (const p of ['use_vendor_raw', 'msconvert_only', 'skyline.skip', 'qc_report.skip']) {
      expect(p in r.state.values, p).toBe(false);
      expect(p in r.state.touched, p).toBe(false);
    }
    const readAsFalse = ['msconvert.do_demultiplex', 'batch_report.skip', 'skyline.group_proteins'];
    for (const p of readAsFalse) {
      expect(r.state.values[p], p).toBe(false);
      expect(r.state.touched[p], p).toBe(true);
    }
    expect(r.report.issues.map((i) => ('path' in i ? [i.kind, i.path] : [i.kind]))).toEqual(
      readAsFalse.map((p) => ['null-read-as-false', p]),
    );
    expect(r.report.loadedCount).toBe(3);
  });

  it('leaves hidden parameters verbatim, null included', () => {
    const r = mapToState([e('images.proteowizard', null)]);
    expect(r.state.values['images.proteowizard']).toBe(null);
    expect(r.state.touched['images.proteowizard']).toBe(true);
    expect(issueKinds(r.report.issues)).toEqual(['hidden-param-preserved']);
  });

  it('still loads a value written on the same parameters', () => {
    const r = mapToState([e('diann.mass_acc', 10.5), e('diann.scan_window', 8)]);
    expect(r.state.values['diann.mass_acc']).toBe(10.5);
    expect(r.state.values['diann.scan_window']).toBe(8);
    expect(r.state.touched['diann.mass_acc']).toBe(true);
  });

  it('an empty carafe.cli_options, which would ask for Carafe\'s own defaults, is said and not written', () => {
    const r = mapToState([e('carafe.spectra_file', '/t.mzML'), e('carafe.cli_options', '')]);
    expect(r.report.issues).toEqual([{ kind: 'empty-option-string', paths: ['carafe.cli_options'] }]);
    // Empty is the default of these two.
    const none = mapToState([e('diann.fasta_digest_params', ''), e('osprey.library_params', '')]);
    expect(none.report.issues.filter((x) => x.kind === 'empty-option-string')).toEqual([]);
  });
});
