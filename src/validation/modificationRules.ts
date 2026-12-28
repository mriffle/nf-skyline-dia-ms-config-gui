// The workflow's startup checks on the modification parameters, as rules.
//
// Mirrors check_modifications() and check_modification_options_in_strings()
// in the workflow's modules/modifications.nf, with their gates: nothing is
// checked under msconvert_only, and an option string is checked only when the
// run has the program it belongs to. Everything is read as the generated file
// will state it (params/modifications.ts). Nothing checks these rules against
// the workflow: a change there is a change here.
//
// Not mirrored, because they cannot be: the checks of a Skyline template of
// the user's, which the workflow makes from the template's contents after
// the search (SKYLINE_ADD_LIB).

import type { FormState } from '../params/paramMetadata';
import { carafeStepRuns, getEffectiveDefault, paramMetadataByPath } from '../params/paramMetadata';
import {
  DEFAULT_FIXED_ENTRY,
  LIBRARY_SOURCE_PROGRAM,
  diannImageOf,
  diannIsVersion2,
  diannVersionText,
  fixedModificationsOf,
  librarySourceOf,
  modificationSupported,
  refusedWithBlib,
  searchEngineOf,
  variableModificationsOf,
  type ModificationRow,
} from '../params/modifications';
import { FIXED_QUESTION_KEY, fixedQuestionOpen } from '../params/legacyModifications';
import type { CrossFieldRule } from './crossFieldRules';

const FIXED = 'modifications.fixed';
const VARIABLE = 'modifications.variable';

const checked = (s: FormState): boolean => s.values['msconvert_only'] !== true;

const quote = (entries: readonly string[]): string => entries.join(', ');

// The two lists hold only entries of the table.
const ruleEntriesKnown: CrossFieldRule = {
  id: 'modifications-entries-known',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const fixed = fixedModificationsOf(s).problems;
    const variable = variableModificationsOf(s).problems;
    if (fixed.length === 0 && variable.length === 0) return null;
    const fields = [...(fixed.length > 0 ? [FIXED] : []), ...(variable.length > 0 ? [VARIABLE] : [])];
    return {
      message:
        `${[...fixed, ...variable].map((p) => p.message).join(' ')} ` +
        'The workflow stops on such an entry. Remove it in the Modifications section.',
      fields,
    };
  },
};

const ruleFixedSupported: CrossFieldRule = {
  id: 'modifications-fixed-supported',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const other = fixedModificationsOf(s).rows.filter((r) => r.entry !== DEFAULT_FIXED_ENTRY);
    if (other.length === 0) return null;
    return {
      message:
        `${quote(other.map((r) => r.entry))} is not supported as a fixed modification yet: the workflow ` +
        'takes carbamidomethylated cysteine or none.',
      fields: [FIXED],
    };
  },
};

const ruleFixedAndVariable: CrossFieldRule = {
  id: 'modifications-fixed-and-variable',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const variable = variableModificationsOf(s).rows;
    const both = fixedModificationsOf(s).rows.filter((r) => variable.some((v) => v.entry === r.entry));
    if (both.length === 0) return null;
    return {
      message:
        `${quote(both.map((r) => r.entry))} is both a fixed and a variable modification. To search the ` +
        'residue with and without it, untick it as a fixed modification; otherwise untick it as a variable one.',
      fields: [FIXED, VARIABLE],
    };
  },
};

// The residue two sites of the table share, or null. The protein N-terminus
// is the first residue of any peptide to Skyline and in a .blib, so it shares
// every residue.
function sharedResidue(first: string, second: string): string | null {
  const residueOf = (site: string): string => (site.startsWith('N-term:') ? site.slice(7) : site);
  if (first === 'Protein_N-term' && second === 'Protein_N-term') return null;
  if (first === 'Protein_N-term') return residueOf(second);
  if (second === 'Protein_N-term') return residueOf(first);
  return residueOf(first) === residueOf(second) ? residueOf(first) : null;
}

const ruleSameMass: CrossFieldRule = {
  id: 'modifications-same-mass',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const all = [...fixedModificationsOf(s).rows, ...variableModificationsOf(s).rows];
    const pairs: string[] = [];
    all.forEach((first, index) => {
      for (const second of all.slice(index + 1)) {
        const residue = sharedResidue(first.site, second.site);
        if (residue === null || first.name === second.name) continue;
        const mass = Math.round(first.mass);
        if (mass !== Math.round(second.mass)) continue;
        pairs.push(
          `${first.entry} and ${second.entry} (both ${residue}[${mass >= 0 ? '+' : ''}${mass}]` +
            (first.site === second.site ? '' : ' at the start of a peptide') +
            ')',
        );
      }
    });
    if (pairs.length === 0) return null;
    return {
      message:
        `Two modifications of the same whole-number mass on one residue: ${pairs.join('; ')}. Skyline ` +
        'cannot tell them apart, and every such peptide would be in the document twice. Remove one of them.',
      fields: [VARIABLE],
    };
  },
};

// Trimethyl, and pyro-Glu from glutamic acid, come out of the conversion of a
// .blib with the wrong mass.
const ruleBlibConversion: CrossFieldRule = {
  id: 'modifications-blib-conversion',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const engine = searchEngineOf(s);
    const refused = [...fixedModificationsOf(s).rows, ...variableModificationsOf(s).rows].filter((r) =>
      refusedWithBlib(r, s),
    );
    if (refused.length === 0) return null;
    return {
      message:
        `${quote(refused.map((r) => r.entry))} cannot be searched with a .blib library and ` +
        `${engine === 'diann' ? 'DIA-NN' : 'EncyclopeDIA'}: the library's conversion gives these peptides ` +
        'the wrong mass. Give the library as ' +
        (engine === 'diann' ? 'a .dlib, a DIA-NN .tsv or, with DIA-NN 2, a .parquet.' : 'a .dlib or an .elib.'),
      fields: [VARIABLE, 'spectral_library'],
    };
  },
};

const ruleCascadiaFixed: CrossFieldRule = {
  id: 'modifications-cascadia-fixed',
  severity: 'error',
  check: (s) => {
    if (!checked(s) || librarySourceOf(s) !== 'cascadia') return null;
    if (fixedModificationsOf(s).rows.some((r) => r.entry === DEFAULT_FIXED_ENTRY)) return null;
    return {
      message:
        'Cascadia needs carbamidomethylated cysteine as the fixed modification: its model reads every ' +
        'cysteine as carbamidomethylated, so the Skyline document must as well.',
      fields: [FIXED, 'search_engine'],
    };
  },
};

// A modification that the program which makes the library cannot do.
const ruleLibrarySource: CrossFieldRule = {
  id: 'modifications-library-source',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const source = librarySourceOf(s);
    if (source === 'user') return null;
    const engine = searchEngineOf(s);
    const fixed = fixedModificationsOf(s).rows;
    const variable = variableModificationsOf(s).rows;
    const refused = [...fixed, ...variable].filter((r) => !modificationSupported(r, source, engine));
    if (refused.length === 0) return null;
    let message = `${LIBRARY_SOURCE_PROGRAM[source]} cannot do ${quote(refused.map((r) => r.entry))}`;
    if (source === 'diann') {
      message +=
        ', and in this configuration it predicts the spectral library. A library of your own may hold any modification of the list.';
    } else if (source === 'carafe') {
      message += ', and in this configuration it makes the spectral library.';
      if (refused.some((r) => r.entry === 'Acetyl@Protein_N-term' && r.carafe)) {
        message += ' It can do Acetyl@Protein_N-term for a DIA-NN search only, not for EncyclopeDIA.';
      }
      message += ' With Carafe off, a library of your own may hold any modification of the list.';
    } else if (source === 'osprey') {
      message +=
        ', and in this configuration it predicts the spectral library. A library of your own may hold any modification of the list.';
    } else {
      message += ', which cannot be told what to search.';
    }
    const inFixed = refused.some((r) => fixed.some((f) => f.entry === r.entry));
    const inVariable = refused.some((r) => variable.some((v) => v.entry === r.entry));
    return {
      message,
      fields: [...(inVariable ? [VARIABLE] : []), ...(inFixed ? [FIXED] : [])],
    };
  },
};

// DIA-NN's --var-mod options for a list of rows: one per modification that
// DIA-NN has a site code for.
function diannVarModCount(rows: readonly ModificationRow[]): number {
  return new Set(rows.filter((r) => r.diannSite !== null).map((r) => r.name)).size;
}

// DIA-NN 1.x uses the first five --var-mod options of its library prediction
// and drops the rest.
const ruleDiannFive: CrossFieldRule = {
  id: 'modifications-diann-five',
  severity: 'error',
  check: (s) => {
    if (!checked(s)) return null;
    const image = diannImageOf(s);
    if (diannIsVersion2(image)) return null;
    const source = librarySourceOf(s);
    const variable = variableModificationsOf(s).rows;
    let predicted: readonly ModificationRow[] = [];
    if (source === 'diann') {
      predicted = variable;
    } else if (source === 'carafe') {
      // The search that makes Carafe's training data, unless Carafe is handed
      // a search result.
      const results = s.values['carafe.peptide_results_file'];
      const handed =
        s.touched['carafe.peptide_results_file'] === true && typeof results === 'string' && results !== '';
      if (!handed) predicted = variable.filter((r) => r.diannPredicts && r.entry !== 'GG@K');
    }
    const count = diannVarModCount(predicted);
    if (count <= 5) return null;
    return {
      message:
        `${count} variable modifications are asked for, and DIA-NN ${diannVersionText(image)} takes at most ` +
        'five when it predicts a library. Ask for five or fewer, or use a DIA-NN 2 image.',
      fields: [VARIABLE, 'images.diann'],
    };
  },
};

// ---------------------------------------------------------------------------
// Modification options in the option strings
// ---------------------------------------------------------------------------

// Each refused option, and whether the Modifications section has a setting
// that takes its place.
const DIANN_OPTIONS: Readonly<Record<string, boolean>> = {
  '--unimod4': true,
  '--fixed-mod': true,
  '--var-mod': true,
  '--unimod35': true,
  '--var-mods': true,
  '--monitor-mod': false,
  '--unimod1-var': true,
  '--unimod1-fixed': true,
  '--lib-fixed-mod': false,
  '--peptidoforms': true,
  '--no-peptidoforms': true,
  '--proteoforms': false,
  '--mod-no-scoring': true,
};

const OSPREY_OPTIONS: Readonly<Record<string, boolean>> = {
  '--fix-mod': true,
  '--var-mod': true,
  '--max-var': true,
};

const CARAFE_OPTIONS: Readonly<Record<string, boolean>> = {
  '-fixMod': true,
  '-varMod': true,
  '-maxVar': true,
  '-mode': true,
  '-user_var_mods': false,
  '-mod2mass': false,
};

// The string as the file gets it: the field's value, else the default.
function stringOf(s: FormState, path: string): string {
  const v = s.values[path];
  if (typeof v === 'string') return v;
  const meta = paramMetadataByPath[path];
  const fallback = meta ? getEffectiveDefault(meta) : undefined;
  return typeof fallback === 'string' ? fallback : '';
}

function optionRule(
  id: string,
  path: string,
  label: string,
  program: 'DIA-NN' | 'Carafe' | 'Osprey',
  options: Readonly<Record<string, boolean>>,
  used: (s: FormState) => boolean,
): CrossFieldRule {
  return {
    id,
    severity: 'error',
    check: (s) => {
      if (!checked(s) || !used(s)) return null;
      let tokens = stringOf(s, path)
        .split(/\s+/)
        .filter((t) => t !== '');
      if (program === 'Carafe') {
        // Carafe's parser takes -name=value and --name for -name.
        tokens = tokens
          .map((t) => (t.includes('=') ? t.slice(0, t.indexOf('=')) : t))
          .map((t) => (t.startsWith('--') ? t.slice(1) : t));
      }
      if (program === 'Osprey') {
        // Osprey reads --name=value as --name, and an underscore in a long
        // option as a hyphen.
        tokens = tokens
          .map((t) => (t.includes('=') ? t.slice(0, t.indexOf('=')) : t))
          .map((t) => (t.startsWith('--') ? t.replace(/_/g, '-') : t));
      }
      const found = Object.keys(options).filter((o) => tokens.includes(o));
      if (found.length === 0) return null;
      const noSetting = found.filter((o) => options[o] !== true);
      return {
        message:
          `${found.join(', ')} cannot be set in the ${label}: the workflow writes the modification options of ` +
          `${program} itself and stops when it finds one there. Remove ` +
          `${found.length === 1 ? 'it (with its value)' : 'them (with their values)'}` +
          (noSetting.length < found.length ? ' and use the Modifications section instead.' : '.') +
          (noSetting.length > 0 ? ` The workflow has no setting for ${noSetting.join(', ')}.` : ''),
        fields: [path, VARIABLE, FIXED],
      };
    },
  };
}

const ruleDigestOptions = optionRule(
  'diann-fasta-digest-modification-options',
  'diann.fasta_digest_params',
  'DIA-NN FASTA digest parameters',
  'DIA-NN',
  // --mod only declares a name to DIA-NN; it is allowed in the search
  // parameters and nowhere else.
  { ...DIANN_OPTIONS, '--mod': false },
  // Not for an Osprey run with training files: the Carafe step, and the
  // DIA-NN search before it, do not run there.
  (s) => searchEngineOf(s) === 'diann' || carafeStepRuns(s),
);

const ruleSearchOptions = optionRule(
  'diann-search-params-modification-options',
  'diann.search_params',
  'DIA-NN search parameters',
  'DIA-NN',
  DIANN_OPTIONS,
  (s) => searchEngineOf(s) === 'diann',
);

const ruleCarafeOptions = optionRule(
  'carafe-cli-modification-options',
  'carafe.cli_options',
  'Carafe CLI options',
  'Carafe',
  CARAFE_OPTIONS,
  carafeStepRuns,
);

// In every Osprey search, whether or not Osprey predicts: the workflow
// checks the string of a program the run has.
const ruleOspreyLibraryOptions = optionRule(
  'osprey-library-params-modification-options',
  'osprey.library_params',
  'Osprey library prediction options',
  'Osprey',
  OSPREY_OPTIONS,
  (s) => searchEngineOf(s) === 'osprey',
);

// An older configuration may have meant "no fixed modification"
// (params/legacyModifications.ts). The user has to say; the picker of the
// fixed modifications shows the two answers.
const ruleFixedConfirm: CrossFieldRule = {
  id: 'modifications-fixed-confirm',
  severity: 'error',
  // Not gated on msconvert_only like the others: while the question is open
  // the fixed modification is not written, and the form says it always is.
  check: (s) => {
    if (!fixedQuestionOpen(s)) return null;
    const reason = String(s.values[FIXED_QUESTION_KEY]);
    return {
      message:
        `Choose the fixed modification. In the configuration that was loaded, ${reason}, which used to mean ` +
        'that cysteine is not carbamidomethylated.',
      fields: [FIXED],
    };
  },
};

// A warning, not an error: nothing is refused. Site scoring is on by default
// and the default DIA-NN image is 1.8.1, with which the workflow cannot use
// it, so whoever picks a variable modification and changes nothing else is
// here. The workflow says the same in a line at startup (for a DIA-NN
// search); the form says it wherever the switch is shown, which includes the
// DIA-NN search that makes Carafe's training data with another engine.
const SITE_SCORING = 'diann.site_scoring';

const ruleSiteScoringNeedsDiann2: CrossFieldRule = {
  id: 'diann-site-scoring-needs-diann-2',
  severity: 'warning',
  check: (s) => {
    if (!checked(s)) return null;
    const shown = paramMetadataByPath[SITE_SCORING]?.visibleWhen?.(s) ?? true;
    // Unset is on: that is the workflow's default.
    if (!shown || s.values[SITE_SCORING] === false) return null;
    if (variableModificationsOf(s).rows.length === 0) return null;
    const image = diannImageOf(s);
    if (diannIsVersion2(image)) return null;
    return {
      message:
        `DIA-NN site scoring is on, but it needs a DIA-NN 2 image and this configuration uses DIA-NN ` +
        `${diannVersionText(image)}. The modified peptides are searched all the same; where on a peptide a ` +
        'modification sits is not scored.',
      fields: [SITE_SCORING, 'images.diann'],
    };
  },
};

export const modificationRules: readonly CrossFieldRule[] = [
  ruleFixedConfirm,
  ruleEntriesKnown,
  ruleFixedSupported,
  ruleFixedAndVariable,
  ruleSameMass,
  ruleBlibConversion,
  ruleCascadiaFixed,
  ruleLibrarySource,
  ruleDiannFive,
  ruleDigestOptions,
  ruleSearchOptions,
  ruleCarafeOptions,
  ruleOspreyLibraryOptions,
  ruleSiteScoringNeedsDiann2,
];
