import type { FormState, Mode } from '../params/paramMetadata';
import type { SectionId } from '../params/paramMetadata';

export interface StoreState extends FormState {
  readonly showAdvanced: boolean;
  readonly activeSection: SectionId | null;
  readonly storeVersion: number;
}

// Bump when the default-state shape changes in a way that should reset
// existing persisted drafts.
//   v2: Carafe defaults to enabled.
//   v3: search_engine pre-seeded to 'diann' (paired with alwaysEmit).
//   v4: qc_report.skip / batch_report.skip pre-seeded so the toggles reflect
//       their effective defaults from first render.
//   v5: skyline.group_proteins pre-seeded to true to match the new
//       defaultOverride (builder ships a "group by default" stance).
//   v6: preservedOuterText added to persisted state for outer-block
//       round-trip support.
//   v7: qc_report.report_format pre-seeded to ['html'] (paired with
//       defaultOverride + alwaysEmit) so QC reports default to HTML only.
//   v8: metadata (uploaded sample-metadata table) added to persisted state.
//   v9: batch-map entries changed from { name, path } to { name, paths[] }
//       so a batch can draw from more than one directory.
//   v10: msconvert.do_demultiplex pre-seeded to true (the workflow default) so
//        the toggle and the vendor-raw-demultiplex rule see the value the
//        workflow would actually use.
//   v11: no change of shape. A v10 draft is kept and migrated: nulls that an
//        upload no longer loads (params/nullPolicy.ts) are removed from it.
export const CURRENT_STORE_VERSION = 11;

export const createDefaultState = (): StoreState => ({
  mode: 'general',
  // Carafe is the recommended path; default it to enabled. The user can turn
  // it off via the "Generate a library with Carafe" toggle.
  //
  // search_engine is pre-seeded so the validator and required-field logic
  // see a real value from first render (rather than undefined). The
  // matching ParamMeta has `alwaysEmit: true`, so this value is also
  // written to the generated config even if the user never touches it.
  //
  // qc_report.skip is pre-seeded to false (and alwaysEmit) so the builder
  // ships a "run QC by default" stance that overrides the upstream schema
  // default of true. batch_report.skip is pre-seeded to true to match the
  // upstream default — the seed only exists so the toggle and dependent
  // enabledWhen predicates reflect that default on first render.
  //
  // qc_report.report_format is pre-seeded to ['html'] (paired with
  // defaultOverride + alwaysEmit on the meta) so a fresh config defaults
  // to HTML-only QC reports and the cross-field rule sees a valid
  // selection from first render.
  //
  // msconvert.do_demultiplex is pre-seeded to true to match the workflow
  // default. Not emitted unless touched -- the seed exists so the toggle
  // shows the value the workflow would actually use, and so the
  // vendor-raw-demultiplex rule fires on the untouched-but-effectively-on
  // case (which the workflow rejects).
  values: {
    use_carafe: true,
    search_engine: 'diann',
    'qc_report.skip': false,
    'qc_report.report_format': ['html'],
    'batch_report.skip': true,
    'skyline.group_proteins': true,
    'msconvert.do_demultiplex': true,
  },
  touched: {},
  showAdvanced: false,
  activeSection: null,
  storeVersion: CURRENT_STORE_VERSION,
});

export type { Mode };
