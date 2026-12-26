// Round-trip tests for the upload pipeline.
//
// Two properties are verified separately:
//
// 1. **Idempotency** (for every golden): parse → emit → parse → emit
//    produces the same output as the first emit. This is the property
//    users experience: load a file, click download — load that, click
//    download again — get the same bytes the second time. Always must
//    hold.
//
// 2. **Byte-stable round-trip** (for a subset of goldens): parse → emit
//    reproduces the original golden byte-for-byte. This only works for
//    goldens whose source test state contained every alwaysEmit-eligible
//    field — i.e., realistic full-app outputs. Some emitter goldens were
//    constructed with stripped test states (e.g. escape-edges sets only
//    `diann.fasta_digest_params` and relies on `search_engine` being
//    absent from state.values so the `diann.search_params` alwaysEmit
//    predicate doesn't fire). After loading, `search_engine` is in
//    state.values, so the predicate fires on re-emit and adds
//    `diann.search_params` (default value). That's correct behavior but
//    breaks byte-equality. The subset below captures the goldens that
//    don't hit that quirk.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emitConfig, type EmitOptions } from '../../emit/emitConfig';
import { parseConfig } from '../parseConfig';
import { mapToState } from '../mapToState';

const GOLDEN_DIR = join(__dirname, '../../emit/__tests__/golden');

// Match the version + timestamp the goldens were emitted with so the
// only diffs come from real parser/mapper bugs, not header drift.
const FIXED_OPTIONS: EmitOptions = {
  version: '1.0.0-test',
  timestamp: new Date('2026-01-15T12:00:00.000Z'),
};

// Goldens that survive a byte-stable round trip.
//
// The always-emitted `standard` execution profile breaks byte-stability for
// ordinary goldens: it is generated under an "Execution profile" banner, but
// on re-upload the parser captures it into preservedOuterText, so the second
// emit re-renders it under the generic "Preserved from uploaded config"
// banner instead. The content is identical; only the banner relabels. So
// those goldens are idempotency-only (still converge after one cycle —
// verified above).
//
// preserved-outer-blocks.config is the exception: it already carries its own
// profiles { } block, which suppresses the generated profile, so there is no
// banner to relabel and it stays byte-stable.
const BYTE_STABLE_GOLDENS = new Set(['preserved-outer-blocks.config']);

function loadGoldens(): { name: string; content: string }[] {
  return readdirSync(GOLDEN_DIR)
    .filter((f) => f.endsWith('.config'))
    .sort()
    .map((name) => ({
      name,
      content: readFileSync(join(GOLDEN_DIR, name), 'utf8'),
    }));
}

function loadAndEmit(content: string): string {
  const parsed = parseConfig(content);
  expect(parsed.errors).toEqual([]);
  expect(parsed.hadParamsBlock).toBe(true);
  const mapped = mapToState(parsed.entries, parsed.preservedOuterBlocks);
  const hardIssues = mapped.report.issues.filter(
    (i) =>
      i.kind === 'type-mismatch' ||
      i.kind === 'enum-mismatch' ||
      i.kind === 'unknown-param',
  );
  expect(hardIssues).toEqual([]);
  return emitConfig(mapped.state, FIXED_OPTIONS);
}

describe('round-trip — idempotency: a second load + emit matches the first', () => {
  const goldens = loadGoldens();

  it('has goldens to round-trip', () => {
    expect(goldens.length).toBeGreaterThan(0);
  });

  for (const { name, content } of goldens) {
    it(`${name} → idempotent`, () => {
      const firstEmit = loadAndEmit(content);
      const secondEmit = loadAndEmit(firstEmit);
      expect(secondEmit).toBe(firstEmit);
    });
  }
});

describe('round-trip — byte-stable on goldens with realistic full state', () => {
  for (const name of BYTE_STABLE_GOLDENS) {
    it(`${name} → parse + emit reproduces the original byte-for-byte`, () => {
      const content = readFileSync(join(GOLDEN_DIR, name), 'utf8');
      const reEmitted = loadAndEmit(content);
      expect(reEmitted).toBe(content);
    });
  }
});

// "No fixed modification" is an empty list. It must come back out as one: left
// out, it would silently become the workflow's default, carbamidomethyl C.
describe('round-trip — modifications.fixed = []', () => {
  const source = (fixed: string): string =>
    ['params {', "    search_engine = 'diann'", "    fasta = '/db.fasta'", `    modifications.fixed = ${fixed}`, '}', ''].join('\n');

  it('an empty fixed list is loaded as one and written back as one', () => {
    const parsed = parseConfig(source('[]'));
    expect(parsed.errors).toEqual([]);
    const mapped = mapToState(parsed.entries, parsed.preservedOuterBlocks);
    expect(mapped.report.issues).toEqual([]);
    expect(mapped.state.values['modifications.fixed']).toEqual([]);
    expect(mapped.state.touched['modifications.fixed']).toBe(true);
    const first = emitConfig(mapped.state, FIXED_OPTIONS);
    expect(first).toContain('modifications.fixed = []');
    // And again, from what was written.
    const second = loadAndEmit(first);
    expect(second).toContain('modifications.fixed = []');
    expect(loadAndEmit(second)).toBe(second);
  });

  it('the default comes back as the default', () => {
    expect(loadAndEmit(source("['Carbamidomethyl@C']"))).toContain("modifications.fixed = ['Carbamidomethyl@C']");
  });

  it('null is not loaded and never written: the workflow refuses it', () => {
    const parsed = parseConfig(source('null'));
    const mapped = mapToState(parsed.entries, parsed.preservedOuterBlocks);
    expect('modifications.fixed' in mapped.state.values).toBe(false);
    expect(mapped.report.issues.map((i) => i.kind)).toEqual(['type-mismatch']);
    const out = emitConfig(mapped.state, FIXED_OPTIONS);
    expect(out).toContain("modifications.fixed = ['Carbamidomethyl@C']");
    expect(out).not.toContain('fixed = null');
  });
});

// `x = null` on a parameter whose default is null is how the workflow's own
// nextflow.config writes "unset". It loads as not set, so the line is not
// written back: the output is an override file and the line overrode nothing.
describe('round-trip — "= null" on a parameter whose default is null', () => {
  const SOURCE = [
    'params {',
    "    search_engine = 'diann'",
    "    fasta = '/db.fasta'",
    "    quant_spectra_dir = '/data/wide'",
    '    spectral_library = null',
    '    email = null',
    '    diann {',
    '        mass_acc = null',
    '        mass_acc_ms1 = 15',
    '        scan_window = null',
    '    }',
    '    msconvert.mz_shift_ppm = null',
    '}',
    '',
  ].join('\n');

  it('drops the null lines and keeps the rest', () => {
    // Assignment lines only: help-text comments may mention anything.
    const assignments = loadAndEmit(SOURCE)
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(assignments).not.toMatch(/= null/);
    expect(assignments).not.toMatch(/\bmass_acc =/);
    expect(assignments).not.toMatch(/scan_window|spectral_library|email|mz_shift_ppm/);
    expect(assignments).toContain('mass_acc_ms1 = 15');
    expect(assignments).toContain("fasta = '/db.fasta'");
  });

  // SOURCE has no profiles { } block, so the first emit generates one and the
  // second relabels its banner (see the header note); stable from there on.
  it('converges like any other config', () => {
    const secondEmit = loadAndEmit(loadAndEmit(SOURCE));
    expect(loadAndEmit(secondEmit)).toBe(secondEmit);
  });

  it('still writes search_engine = null, whose default is not null', () => {
    const emitted = loadAndEmit(SOURCE.replace("search_engine = 'diann'", 'search_engine = null'));
    expect(emitted).toContain('search_engine = null');
  });
});
