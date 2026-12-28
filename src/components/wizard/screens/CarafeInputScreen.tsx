import type { FormState } from '../../../params/paramMetadata';
import { useFormState } from '../../../hooks/useValidation';
import { Field } from '../../form/Field';
import { WizardAdvancedSection } from '../WizardAdvancedSection';

export function CarafeInputScreen() {
  const state = useFormState();
  const engine = state.values['search_engine'];

  // With Osprey this screen asks for the files Osprey tunes its own
  // prediction models on: the same fields, under their Osprey names. The
  // Carafe step does not run, so its options are not here.
  if (typeof engine === 'string' && engine.toLowerCase() === 'osprey') {
    return (
      <div className="space-y-5">
        <p className="text-sm text-slate-600">
          Choose the DIA files Osprey tunes its prediction models on: one
          file, or the files of a directory. One file is usual, and it may be
          one of the files to be quantified.
        </p>
        <Field path="carafe.source" />
        <Field path="carafe.spectra_file" />
        <Field path="carafe.spectra_dir" />
        <Field path="carafe.spectra_files" bypassTier />
        <WizardAdvancedSection label="Advanced tuning options">
          <Field path="osprey.training_params" bypassTier />
        </WizardAdvancedSection>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">
        Choose which spectra Carafe should use to build the library. The four
        source modes are mutually exclusive.
        {state.mode !== 'pdc'
          ? ' (PDC-based sources are available only in PDC mode.)'
          : null}
      </p>
      <Field path="carafe.source" />
      <Field path="carafe.spectra_file" />
      <Field path="carafe.spectra_dir" />
      {/* These three are tier:'advanced' in paramMetadata because the
          form treats them as niche, but in the wizard they ARE the
          primary input field for their selected Carafe source mode —
          render them with bypassTier so they appear at the top level. */}
      <Field path="carafe.spectra_files" bypassTier />
      <Field path="carafe.pdc_files" bypassTier />
      <Field path="carafe.pdc_n_files" bypassTier />
      <WizardAdvancedSection label="Advanced Carafe options">
        <Field path="carafe.peptide_results_file" bypassTier />
        <Field path="carafe.carafe_fasta" bypassTier />
        <Field path="carafe.diann_fasta" bypassTier />
        <Field path="carafe.use_gpu" bypassTier />
        <Field path="carafe.cli_options" bypassTier />
      </WizardAdvancedSection>
    </div>
  );
}

function isNonEmptyString(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

function isStringOrNonEmptyArray(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(isNonEmptyString);
  return isNonEmptyString(v);
}

export function carafeInputCanAdvance(state: FormState): boolean {
  const src = state.values['carafe.source'];
  switch (src) {
    case 'file':
      return isNonEmptyString(state.values['carafe.spectra_file']);
    case 'dir':
      return isNonEmptyString(state.values['carafe.spectra_dir']);
    case 'pdc-files':
      return isStringOrNonEmptyArray(state.values['carafe.pdc_files']);
    case 'pdc-sample': {
      const v = state.values['carafe.pdc_n_files'];
      return typeof v === 'number' && Number.isInteger(v) && v >= 1;
    }
    default:
      return false;
  }
}
