import { describe, expect, it } from 'vitest';
import { DIGESTION_OPTIONS, DIGESTION_PATHS, ENZYME_OPTIONS, digestionDefaults } from '../digestion';
import { OSPREY_LIBRARY_ONLY } from '../ospreyOptions';
import { schemaDerived } from '../schemaDerived.generated';

describe('the peptides and charges settings', () => {
  it('are all of digestion.* and precursors.* in the schema, each with a default', () => {
    const inSchema = Object.keys(schemaDerived).filter((p) => /^(digestion|precursors)\./.test(p));
    expect([...DIGESTION_PATHS].sort()).toEqual(inSchema.sort());
    expect(digestionDefaults()).toEqual({
      'digestion.enzyme': 'trypsin',
      'digestion.missed_cleavages': 1,
      'digestion.min_length': 8,
      'digestion.max_length': 30,
      'precursors.min_charge': 2,
      'precursors.max_charge': 3,
    });
  });

  it('offers exactly the enzymes of the schema', () => {
    const shape = schemaDerived['digestion.enzyme']!.shape;
    expect(shape.kind === 'enum' ? shape.values : []).toEqual(ENZYME_OPTIONS.map((o) => o.value));
  });

  // Written out here, so that a slip in the table is seen by npm test and not
  // only by the comparison with the workflow. In the order of DIGESTION_PATHS.
  it('has the option of each program for each setting', () => {
    const named = (options: readonly string[]) => Object.fromEntries(options.map((o, i) => [o, DIGESTION_PATHS[i]]));
    expect(DIGESTION_OPTIONS).toEqual({
      'DIA-NN': named(['--cut', '--missed-cleavages', '--min-pep-len', '--max-pep-len', '--min-pr-charge', '--max-pr-charge']),
      Carafe: named(['-enzyme', '-miss_c', '-minLength', '-maxLength', '-min_pep_charge', '-max_pep_charge']),
      Osprey: named(['--enzyme', '--miss-c', '--min-length', '--max-length', '--min-pep-charge', '--max-pep-charge']),
      EncyclopeDIA: { '-enzyme': 'digestion.enzyme' },
    });
  });

  it('says what each enzyme cuts', () => {
    expect(ENZYME_OPTIONS.map((o) => o.label)).toEqual([
      'trypsin (after K and R, not before P)',
      'trypsin/p (after K and R, also before P)',
      'lys-c (after K, not before P)',
      'lys-c/p (after K, also before P)',
      'lys-n (before K)',
      'arg-c (after R, not before P)',
      'asp-n (before D)',
      'glu-c (after E only, also before P)',
      'chymotrypsin (after F, W, Y and L, not before P)',
    ]);
  });

  it('are no longer among the options osprey.library_params may hold', () => {
    expect(Object.keys(DIGESTION_OPTIONS.Osprey).filter((o) => OSPREY_LIBRARY_ONLY.includes(o))).toEqual([]);
  });
});
