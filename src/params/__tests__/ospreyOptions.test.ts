import { describe, expect, it } from 'vitest';
import {
  OSPREY_FLAGS,
  OSPREY_IO_AND_STEPS,
  OSPREY_LIBRARY_ONLY,
  OSPREY_LOGGING,
  OSPREY_MODIFICATION_OPTIONS,
  OSPREY_OWN_PARAMS,
  OSPREY_SEARCH_ONLY,
  OSPREY_TUNING_ONLY,
  ospreyOptionSyntaxProblems,
  ospreyOptionTokens,
  tokenizeOptions,
} from '../ospreyOptions';
import { schemaDerived } from '../schemaDerived.generated';

// The lists and the two functions are a hand copy of the workflow's main.nf
// (check_osprey_params(), check_osprey_option_syntax(),
// osprey_option_tokens()). The cases follow the workflow's stub configs
// (test-resources/test-osprey-*.config) where one exists.

const SEARCH = [...OSPREY_SEARCH_ONLY, ...OSPREY_LOGGING];
const LIBRARY = [...OSPREY_LIBRARY_ONLY, ...OSPREY_LOGGING];
const TRAINING = [...OSPREY_TUNING_ONLY, ...OSPREY_LOGGING];

describe('the option lists', () => {
  it('put no option in two lists', () => {
    const all = [
      ...Object.keys(OSPREY_OWN_PARAMS),
      ...OSPREY_IO_AND_STEPS,
      ...OSPREY_LIBRARY_ONLY,
      ...OSPREY_MODIFICATION_OPTIONS,
      ...OSPREY_TUNING_ONLY,
      ...OSPREY_SEARCH_ONLY,
      ...OSPREY_LOGGING,
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it('name a field of the schema for each option that has one', () => {
    for (const path of Object.values(OSPREY_OWN_PARAMS)) {
      expect(schemaDerived[path], path).toBeDefined();
    }
  });

  it('know every flag as an option of one of the three strings', () => {
    const allowed = [...SEARCH, ...OSPREY_LIBRARY_ONLY, ...OSPREY_TUNING_ONLY];
    for (const flag of OSPREY_FLAGS) expect(allowed, flag).toContain(flag);
  });
});

describe('tokenizeOptions', () => {
  it('splits like Groovy tokenize(): spaces, tabs and line ends, nothing else', () => {
    expect(tokenizeOptions('  --a 1\t--b\n2  ')).toEqual(['--a', '1', '--b', '2']);
    expect(tokenizeOptions('--a 1')).toEqual(['--a 1']);
    expect(tokenizeOptions(null)).toEqual([]);
    expect(tokenizeOptions(undefined)).toEqual([]);
    expect(tokenizeOptions('')).toEqual([]);
  });
});

describe('ospreyOptionTokens', () => {
  it('keeps the option names: --name=value is --name, an underscore a hyphen', () => {
    expect(ospreyOptionTokens('--enzyme 1 --miss-c 1 --fix_mod=1 --var-mod=2,7,8,9 --max_var 2')).toEqual([
      '--enzyme',
      '--miss-c',
      '--fix-mod',
      '--var-mod',
      '--max-var',
    ]);
  });

  it('leaves a short option as it is, and takes a negative number for an option name, as the workflow', () => {
    expect(ospreyOptionTokens('-i a_b.raw -5')).toEqual(['-i', '-5']);
  });
});

describe('ospreyOptionSyntaxProblems', () => {
  it('accepts the defaults of the workflow', () => {
    expect(ospreyOptionSyntaxProblems(schemaDerived['osprey.library_params']!.defaultValue, LIBRARY)).toEqual([]);
    expect(ospreyOptionSyntaxProblems(schemaDerived['osprey.training_params']!.defaultValue, TRAINING)).toEqual([]);
    expect(ospreyOptionSyntaxProblems(null, SEARCH)).toEqual([]);
  });

  it('accepts what the positive stub configs set', () => {
    expect(ospreyOptionSyntaxProblems('--protein-boost off', SEARCH)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--enzyme 1 --miss-c 2 --ms-instrument Astral --nce 25', LIBRARY)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--tf rt --cor 0.9', TRAINING)).toEqual([]);
  });

  it('refuses an option that is not known (test-osprey-search-params-unknown-option)', () => {
    const problems = ospreyOptionSyntaxProblems('--no-prefliter', SEARCH);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('--no-prefliter is not an Osprey option');
  });

  it('refuses a word that belongs to no option (test-osprey-library-params-stray-word)', () => {
    const problems = ospreyOptionSyntaxProblems('--enzyme 1 --miss-c 1 max-length 25', LIBRARY);
    expect(problems).toEqual([
      'max-length belongs to no option (Osprey would ignore it)',
      '25 belongs to no option (Osprey would ignore it)',
    ]);
  });

  it('refuses an option without its value, in the middle and at the end', () => {
    expect(ospreyOptionSyntaxProblems('--enzyme --miss-c 1', LIBRARY)).toEqual(['--enzyme has no value']);
    expect(ospreyOptionSyntaxProblems('--enzyme 1 --miss-c', LIBRARY)).toEqual(['--miss-c has no value']);
  });

  it('takes --name=value as an option with its value', () => {
    expect(ospreyOptionSyntaxProblems('--enzyme=1 --miss-c=1', LIBRARY)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--enzyme=1 2', LIBRARY)).toEqual([
      '2 belongs to no option (Osprey would ignore it)',
    ]);
  });

  it('takes a flag without a value, and a word after it as a stray', () => {
    expect(ospreyOptionSyntaxProblems('--decoys-in-library --no-prefilter', SEARCH)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--decoys-in-library true', SEARCH)).toEqual([
      'true belongs to no option (Osprey would ignore it)',
    ]);
  });

  it('takes a negative number for a value, not for an option', () => {
    expect(ospreyOptionSyntaxProblems('--protein-bonus -0.5', SEARCH)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--protein-bonus -.5', SEARCH)).toEqual([]);
  });

  it('lets --entrapment stand with or without a value', () => {
    expect(ospreyOptionSyntaxProblems('--entrapment', LIBRARY)).toEqual([]);
    expect(ospreyOptionSyntaxProblems('--entrapment 2 --miss-c 1', LIBRARY)).toEqual([]);
  });

  it('does not complain about the value of an option it does not know', () => {
    const problems = ospreyOptionSyntaxProblems('--bogus 3', SEARCH);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('--bogus');
  });

  it('reads an underscore in a long option as a hyphen', () => {
    expect(ospreyOptionSyntaxProblems('--miss_c 1 --min_length 8', LIBRARY)).toEqual([]);
  });
});
