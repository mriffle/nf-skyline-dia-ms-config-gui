// Osprey's options as the workflow's startup checks sort them, and the two
// functions those checks read an option string with. A hand copy of the lists
// in check_osprey_params() and of check_osprey_option_syntax() and
// osprey_option_tokens() in the workflow's main.nf: nothing checks one
// against the other, so a change there is a change here. The lists are those
// of Osprey 26.1.2.361; a newer Osprey image means new options in both places.
// See CLAUDE.md §14 for how the copy is compared with the workflow.

// Search options that have a parameter of their own, and the field.
export const OSPREY_OWN_PARAMS: Readonly<Record<string, string>> = {
  '--resolution': 'osprey.resolution',
  '--fragment-tolerance': 'osprey.fragment_tolerance',
  '--fragment-unit': 'osprey.fragment_unit',
  '--run-fdr': 'osprey.run_fdr',
  '--experiment-fdr': 'osprey.experiment_fdr',
  '--protein-fdr': 'osprey.protein_fdr',
  '--fdr-level': 'osprey.fdr_level',
  '--shared-peptides': 'osprey.shared_peptides',
};

// Inputs, outputs, the step, and options that would break the hand-off
// between the workflow's Osprey steps. The workflow passes them itself.
export const OSPREY_IO_AND_STEPS: readonly string[] = [
  '-i', '--input', '--input-list', '-l', '--library', '-o', '--output', '--fasta',
  '--task', '--task-files', '--work-dir', '--output-dir', '--cache-dir', '--threads',
  '--parallel-files', '--parallel-files-caching', '--parallel-files-scoring',
  '--parallel-files-rescoring', '--spectra-cache', '--demux', '--keep-scores-parquet',
  '--training-export', '--training-export-xics', '--training-search', '--decoy-pairing-manifest', '--culture',
  '--export-library', '--log-file', '--precursors', '--training-input',
  '--training-input-list', '--device', '--torch-runtimes', '--install-cuda-runtime', '-h', '--help', '-v', '--version',
  // Osprey 26.1.2.361: the three make Osprey look for a newer version of itself and exit.
  '--check-for-updates', '--update', '--update-notice',
];

// Options of library prediction: osprey.library_params. Those that say which
// peptides to predict are not among them: DIGESTION_OPTIONS in digestion.ts,
// refused in all three strings.
export const OSPREY_LIBRARY_ONLY: readonly string[] = [
  '--clip-n-m', '--min-pep-mz', '--max-pep-mz', '--i2l', '--nce', '--ms-instrument', '--rt-max', '--ccs',
  '--model', '--rt-model', '--pretrained', '--lf-frag-mz-min',
  '--lf-frag-mz-max', '--lf-top-n-frag', '--lf-min-n-frag', '--lf-frag-n-min',
  '--activation', '--analyzer', '--entrapment', '--entrapment-fasta', '--entrapment-in-targets',
];

// The modification options of library prediction, which the workflow writes
// from the modification parameters. Refused in all three strings.
export const OSPREY_MODIFICATION_OPTIONS: readonly string[] = ['--fix-mod', '--var-mod', '--max-var'];

// Options of tuning the prediction models: osprey.training_params.
export const OSPREY_TUNING_ONLY: readonly string[] = [
  '--tf', '--cor', '--n-ion-min', '--c-ion-min', '--nf', '--min-n', '--valid',
  '--no-masking', '--seed', '--rt-align', '--rt-select', '--rt-reference',
  '--training-export-max-q', '--training-export-claimant-q',
];

// What osprey.search_params may hold, with the logging options below.
export const OSPREY_SEARCH_ONLY: readonly string[] = [
  '--no-prefilter', '--reconciliation-compaction-fdr', '--protein-boost', '--protein-bonus',
  '--feature-set', '--decoys-in-library', '--strip-entrapment', '--model-diagnostics',
  '--fdrbench', '--fdrbench-per-run', '--fdrbench-pass',
];

// Allowed in each of the three strings.
export const OSPREY_LOGGING: readonly string[] = [
  '--verbose', '--timestamp', '--memstamp', '--diskstamp', '--perf-stats',
];

// Options that take no value.
export const OSPREY_FLAGS: readonly string[] = [
  '--clip-n-m', '--i2l', '--ccs', '--valid', '--no-masking', '--no-prefilter', '--decoys-in-library',
  '--strip-entrapment', '--model-diagnostics', '--fdrbench-per-run', '--verbose', '--timestamp',
  '--memstamp', '--diskstamp', '--perf-stats',
];

// Groovy's String.tokenize(): split at spaces, tabs, line ends and form
// feeds, and at nothing else (a no-break space stays inside its word).
export function tokenizeOptions(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  return String(value)
    .split(/[ \t\n\r\f]+/)
    .filter((t) => t !== '');
}

// One word as an option name, the way Osprey reads it: `--name=value` is
// `--name`, and an underscore in a long option is a hyphen.
function optionName(token: string): string {
  const name = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
  return name.startsWith('--') ? name.replace(/_/g, '-') : name;
}

// The option names in a string of Osprey options. osprey_option_tokens().
export function ospreyOptionTokens(value: unknown): string[] {
  return tokenizeOptions(value)
    .filter((t) => t.startsWith('-'))
    .map(optionName);
}

// What is wrong with a string of Osprey options: an option that is not in
// `allowed`, a word that belongs to no option, an option without its value.
// check_osprey_option_syntax(), with its messages shortened.
export function ospreyOptionSyntaxProblems(value: unknown, allowed: readonly string[]): string[] {
  const problems: string[] = [];
  // The option whose value must come next.
  let needsValue: string | null = null;
  // The last option takes a value or none.
  let mayHaveValue = false;
  for (const token of tokenizeOptions(value)) {
    // A negative number is a value, not an option.
    const isOption = token.startsWith('-') && !/^-[0-9.]/.test(token);
    if (isOption) {
      if (needsValue !== null) problems.push(`${needsValue} has no value`);
      const option = optionName(token);
      const known = allowed.includes(option);
      if (!known) problems.push(`${token} is not an Osprey option that can be set there (check its spelling)`);
      const takesValue = !OSPREY_FLAGS.includes(option) && !token.includes('=');
      needsValue = takesValue && known && option !== '--entrapment' ? option : null;
      // After an unknown option, do not complain about its value as well.
      mayHaveValue = takesValue && needsValue === null;
    } else if (needsValue !== null || mayHaveValue) {
      needsValue = null;
      mayHaveValue = false;
    } else {
      problems.push(`${token} belongs to no option (Osprey would ignore it)`);
    }
  }
  if (needsValue !== null) problems.push(`${needsValue} has no value`);
  return problems;
}
