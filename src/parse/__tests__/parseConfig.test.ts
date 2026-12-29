import { describe, expect, it } from 'vitest';
import { parseConfig } from '../parseConfig';
import { checkWellFormedness } from '../wellFormedness';
import type { ParsedEntry } from '../types';

function entryMap(entries: readonly ParsedEntry[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const e of entries) out[e.path] = e.value;
  return out;
}

describe('parseConfig — basic structure', () => {
  it('reports no params block when input is empty', () => {
    const r = parseConfig('');
    expect(r.errors).toEqual([]);
    expect(r.hadParamsBlock).toBe(false);
    expect(r.entries).toEqual([]);
  });

  it('reports no params block when input has only comments', () => {
    const r = parseConfig('// just a comment\n/* and a block */');
    expect(r.errors).toEqual([]);
    expect(r.hadParamsBlock).toBe(false);
  });

  it('finds an empty params block', () => {
    const r = parseConfig('params { }');
    expect(r.errors).toEqual([]);
    expect(r.hadParamsBlock).toBe(true);
    expect(r.entries).toEqual([]);
  });

  it('records top-level assignments outside params as ignored', () => {
    const r = parseConfig(`
      foo = 'bar'
      params { x = 1 }
    `);
    expect(r.errors).toEqual([]);
    expect(r.ignoredTopLevelAssignments.map((a) => a.name)).toEqual(['foo']);
    expect(r.preservedOuterBlocks).toEqual([]);
    expect(entryMap(r.entries)).toEqual({ x: 1 });
  });
});

describe('parseConfig — assignments and blocks', () => {
  it('parses scalar assignments of every supported type', () => {
    const r = parseConfig(`
      params {
        s = 'hello'
        n = 42
        d = 1.5
        b = true
        z = null
      }
    `);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({
      s: 'hello',
      n: 42,
      d: 1.5,
      b: true,
      z: null,
    });
  });

  it('flattens dotted name into the same path as a block form', () => {
    const dotted = parseConfig(`params { pdc.study_id = 'PDC1' }`);
    const blocky = parseConfig(`params { pdc { study_id = 'PDC1' } }`);
    expect(entryMap(dotted.entries)).toEqual({ 'pdc.study_id': 'PDC1' });
    expect(entryMap(blocky.entries)).toEqual({ 'pdc.study_id': 'PDC1' });
  });

  it('mixes dotted and block forms in the same namespace', () => {
    const r = parseConfig(`
      params {
        pdc.study_id = 'PDC1'
        pdc {
          batch_file = '/x.tsv'
        }
      }
    `);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({
      'pdc.study_id': 'PDC1',
      'pdc.batch_file': '/x.tsv',
    });
  });

  it('handles nested blocks more than two deep', () => {
    const r = parseConfig(`
      params {
        encyclopedia {
          quant {
            params = '-flag'
          }
        }
      }
    `);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({
      'encyclopedia.quant.params': '-flag',
    });
  });

  it('supports the params.foo { } shorthand', () => {
    const r = parseConfig(`params.pdc { study_id = 'X' }`);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({ 'pdc.study_id': 'X' });
  });
});

describe('parseConfig — semicolons', () => {
  const read = (source: string) => {
    const r = parseConfig(source);
    expect(r.errors).toEqual([]);
    return Object.fromEntries(r.entries.map((e) => [e.path, e.value]));
  };

  it('takes one after a statement: before a comment, doubled, after a list or a block', () => {
    expect(
      read(
        [
          'params {',
          '    msconvert.do_demultiplex = true;          // whether to demultiplex',
          "    fasta = '/db;1.fasta';;",
          "    quant_spectra_dir = ['/a', '/b'];",
          '    pdc { n_raw_files = 3; };',
          '}',
        ].join('\n'),
      ),
    ).toEqual({
      'msconvert.do_demultiplex': true,
      fasta: '/db;1.fasta',
      quant_spectra_dir: ['/a', '/b'],
      'pdc.n_raw_files': 3,
    });
  });

  it('takes one between two statements on a line', () => {
    expect(read("params { fasta = '/a'; email = 'b' }")).toEqual({ fasta: '/a', email: 'b' });
  });

  it('keeps an outer block that has them as it is', () => {
    const block = "process {\n    cpus = 2;\n    withName:X { memory = '4 GB'; }\n}";
    const r = parseConfig(`${block}\nparams { fasta = '/a'; }\n`);
    expect(r.preservedOuterBlocks.map((b) => b.text)).toEqual([block]);
    expect(r.entries.map((e) => e.path)).toEqual(['fasta']);
  });
});

// Groovy in a block outside params { } that the parser does not model. A brace in
// it was once taken for the end of the block: the block was cut there and the rest
// of the file dropped, params { } too when that came later, without a word
// (audit item R108 of the workflow).
describe('parseConfig — outer blocks are kept whole, whatever is in them', () => {
  const PARAMS = "params {\n    fasta = '/a'\n    email = 'b'\n}";
  const NEXT = 'executor {\n    queueSize = 5\n}';
  const inside: ReadonlyArray<readonly [string, string]> = [
    ['a quoted selector', "withName: 'DIANN_FIRST_PASS' {\n        cpus = 4\n    }"],
    ['a double-quoted selector', 'withLabel: "big" { cpus = 4 }'],
    ['a selector with a pattern', "withName: '~A|B' { cpus = 4 }"],
    ['a plain selector', 'withName:X { cpus = 4 }'],
    ['a closure', 'memory = { 4.GB * task.attempt }'],
    ['a closure in a selector', "withName: 'X' {\n        memory = { task.attempt > 1 ? 8.GB : 4.GB }\n    }"],
    ['a closure in a closure', "errorStrategy = { task.attempt < 3 ? { 'retry' }() : 'finish' }"],
    ['a closure in a map', "publishDir = [ path: { \"${params.out}/x\" }, mode: 'copy' ]"],
    ['an if', 'if (params.x) { cpus = 2 } else { cpus = 3 }'],
    ['a brace in a string', "beforeScript = 'x() { echo; '"],
  ];

  it.each(inside)('%s', (_name, statement) => {
    const process = `process {\n    ${statement}\n    maxForks = 1\n}`;
    const profiles = `profiles {\n    mine {\n        ${process}\n    }\n}`;
    for (const block of [process, profiles]) {
      for (const parts of [[block, NEXT, PARAMS], [PARAMS, block, NEXT], [block, PARAMS, NEXT]]) {
        const source = parts.join('\n\n');
        expect(checkWellFormedness(source).issues).toEqual([]);
        const r = parseConfig(source);
        expect(r.entries.map((e) => e.path)).toEqual(['fasta', 'email']);
        expect(r.preservedOuterBlocks.map((b) => b.text)).toEqual([block, NEXT]);
      }
    }
  });

  it('a closure as a top-level value does not end the file', () => {
    const r = parseConfig(`process.memory = { 4.GB * task.attempt }\n${PARAMS}\n${NEXT}`);
    expect(r.entries).toHaveLength(2);
    expect(r.preservedOuterBlocks.map((b) => b.text)).toEqual([NEXT]);
    expect(r.ignoredTopLevelAssignments.map((a) => a.name)).toEqual(['process.memory']);
  });

  it('inside params { } the same things are still refused', () => {
    for (const statement of ['a = { 1 }', "withName: 'X' { a = 1 }", 'a = [1, { 2 }]']) {
      expect(checkWellFormedness(`params {\n  ${statement}\n  b = 1\n}`).isWellFormed).toBe(false);
    }
  });
});

describe('parseConfig — collection values', () => {
  it('parses an empty list', () => {
    const r = parseConfig(`params { x = [] }`);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual([]);
  });

  it('parses an empty map [:]', () => {
    const r = parseConfig(`params { x = [:] }`);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual({});
  });

  it('parses a single-line list of strings', () => {
    const r = parseConfig(`params { x = ['a', 'b', 'c'] }`);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual(['a', 'b', 'c']);
  });

  it('parses a multi-line list of strings (trailing-comma tolerant)', () => {
    const r = parseConfig(`
      params {
        x = [
          'one',
          'two',
          'three',
        ]
      }
    `);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual(['one', 'two', 'three']);
  });

  it('parses a single-line map with quoted keys', () => {
    const r = parseConfig(`params { x = ['a': 1, 'b': 2] }`);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual({ a: 1, b: 2 });
  });

  it('parses the batch-map shape we emit (multi-line, quoted keys)', () => {
    const r = parseConfig(`
      params {
        quant_spectra_dir = [
          'PlateA': '/data/A',
          'PlateB': '/data/B',
          'PlateC': '/data/C'
        ]
      }
    `);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual({
      PlateA: '/data/A',
      PlateB: '/data/B',
      PlateC: '/data/C',
    });
  });

  it('parses unquoted identifier keys in a map', () => {
    const r = parseConfig(`params { x = [a: 1, b: 2] }`);
    expect(r.errors).toEqual([]);
    expect(r.entries[0]?.value).toEqual({ a: 1, b: 2 });
  });
});

describe('parseConfig — wrappers', () => {
  it('finds params nested inside profiles { name { params { } } }', () => {
    const r = parseConfig(`
      profiles {
        standard {
          params {
            fasta = '/db.fasta'
          }
        }
      }
    `);
    expect(r.errors).toEqual([]);
    expect(r.hadParamsBlock).toBe(true);
    expect(entryMap(r.entries)).toEqual({ fasta: '/db.fasta' });
    // The wrapping profiles block is not preserved — it contains the
    // chosen params block, so re-emitting it verbatim would duplicate
    // everything we already loaded.
    expect(r.preservedOuterBlocks).toEqual([]);
  });

  it('prefers a top-level params block over a nested one', () => {
    const r = parseConfig(`
      profiles { other { params { foo = 'nested' } } }
      params { foo = 'top' }
    `);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({ foo: 'top' });
    expect(r.preservedOuterBlocks.map((b) => b.name)).toEqual(['profiles']);
  });

  it('preserves top-level non-params blocks alongside the chosen params', () => {
    const r = parseConfig(`
      process { cpus = 4 }
      params { x = 1 }
    `);
    expect(r.errors).toEqual([]);
    expect(r.preservedOuterBlocks.map((b) => b.name)).toEqual(['process']);
    expect(r.preservedOuterBlocks[0]?.text).toBe('process { cpus = 4 }');
    expect(entryMap(r.entries)).toEqual({ x: 1 });
  });

  it('preserves a top-level includeConfig directive', () => {
    const r = parseConfig(
      `params { x = 1 }\nincludeConfig '/net/maccoss/includes/nextflow-dia.include'\n`,
    );
    expect(r.errors).toEqual([]);
    expect(r.preservedOuterBlocks.map((b) => b.name)).toEqual(['includeConfig']);
    expect(r.preservedOuterBlocks[0]?.text).toBe(
      "includeConfig '/net/maccoss/includes/nextflow-dia.include'",
    );
    expect(entryMap(r.entries)).toEqual({ x: 1 });
  });

  it('still errors on a plain `name "string"` typo (only includeConfig is whitelisted)', () => {
    const r = parseConfig(
      `params { good = 1 }\nfasta '/looks-like-a-typo'\n`,
    );
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.preservedOuterBlocks).toEqual([]);
  });
});

describe('parseConfig — duplicates and recovery', () => {
  it('keeps the last occurrence and reports duplicates', () => {
    const r = parseConfig(`
      params {
        fasta = '/first.fasta'
        fasta = '/second.fasta'
      }
    `);
    expect(r.errors).toEqual([]);
    expect(entryMap(r.entries)).toEqual({ fasta: '/second.fasta' });
    expect(r.duplicates.length).toBe(1);
    const dup = r.duplicates[0]!;
    expect(dup.path).toBe('fasta');
    expect(dup.firstValue).toBe('/first.fasta');
    expect(dup.finalValue).toBe('/second.fasta');
  });

  it('records a parse error and keeps going on missing equals', () => {
    const r = parseConfig(`
      params {
        broken
        good = 1
      }
    `);
    expect(r.errors.length).toBeGreaterThan(0);
    // 'good = 1' should still parse cleanly.
    expect(entryMap(r.entries)).toEqual({ good: 1 });
  });

  it('records errors but recovers when a list is unterminated mid-file', () => {
    const r = parseConfig(`
      params {
        x = [1, 2,
        good = 1
      }
    `);
    expect(r.errors.length).toBeGreaterThan(0);
    // Recovery should at least find the next valid assignment without crashing.
    expect(r.hadParamsBlock).toBe(true);
  });

  it('reports lex errors (e.g. GString) alongside a non-empty result', () => {
    const r = parseConfig(`
      params {
        good = 'plain'
        bad = "hi \${x}"
      }
    `);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0]?.message).toMatch(/GString/);
    // The good entry still loads.
    expect(entryMap(r.entries).good).toBe('plain');
  });
});

describe('parseConfig — line/col are reported on entries', () => {
  it('records line and col for each assignment', () => {
    const r = parseConfig(`params {\n  fasta = '/a'\n  pdc.study_id = 'B'\n}`);
    expect(r.errors).toEqual([]);
    const fasta = r.entries.find((e) => e.path === 'fasta');
    const pdc = r.entries.find((e) => e.path === 'pdc.study_id');
    expect(fasta?.line).toBe(2);
    expect(pdc?.line).toBe(3);
  });
});
