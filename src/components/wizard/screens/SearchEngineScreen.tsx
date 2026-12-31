import { useEffect } from 'react';
import type { FormState } from '../../../params/paramMetadata';
import { useStore } from '../../../state/store';
import { useFieldValue } from '../../../hooks/useFieldValue';
import { useFormState } from '../../../hooks/useValidation';
import { Field } from '../../form/Field';
import { WizardAdvancedSection } from '../WizardAdvancedSection';
import { WizardRadioCards } from '../WizardRadioCards';

type Engine = 'diann' | 'encyclopedia' | 'cascadia' | 'osprey';

function readEngine(value: unknown): Engine | null {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase();
  if (lower === 'diann') return 'diann';
  if (lower === 'encyclopedia') return 'encyclopedia';
  if (lower === 'cascadia') return 'cascadia';
  if (lower === 'osprey') return 'osprey';
  return null;
}

function quantSpectraKind(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  const k = (value as { kind?: unknown }).kind;
  return typeof k === 'string' ? k : null;
}

function isDzipFormat(state: FormState): boolean {
  return state.values['quant_input_format'] === 'dzip';
}

const ALL_ENGINES: readonly Engine[] = ['diann', 'encyclopedia', 'cascadia', 'osprey'];

// Which engines the earlier answers leave, and why the others are out.
// Bruker .d.zip and a PDC study leave DIA-NN alone; vendor RAW read directly
// and named batches leave DIA-NN and Osprey.
function enginesAllowed(state: FormState): {
  readonly allowed: readonly Engine[];
  readonly reason?: string;
} {
  // .d.zip applies in both General and PDC: EncyclopeDIA, Cascadia and
  // Osprey reject Bruker .d.zip at workflow validation.
  if (isDzipFormat(state)) {
    return {
      allowed: ['diann'],
      reason:
        'Bruker .d.zip is only supported by DIA-NN. EncyclopeDIA, Cascadia and Osprey reject it.',
    };
  }
  if (state.mode === 'pdc') {
    return {
      allowed: ['diann'],
      reason: 'PDC mode requires DIA-NN — only DIA-NN is supported for PDC studies.',
    };
  }
  if (state.values['use_vendor_raw'] === true) {
    return {
      allowed: ['diann', 'osprey'],
      reason:
        'You chose to feed vendor RAW directly. Only DIA-NN and Osprey read vendor RAW without conversion.',
    };
  }
  if (quantSpectraKind(state.values['quant_spectra_dir']) === 'batch-map') {
    return {
      allowed: ['diann', 'osprey'],
      reason:
        'Named-batch quant input is searched in one search, with a Skyline document per batch — only DIA-NN and Osprey support this.',
    };
  }
  return { allowed: ALL_ENGINES };
}

export function SearchEngineScreen() {
  const state = useFormState();
  const setValue = useStore((s) => s.setValue);
  const { value } = useFieldValue('search_engine');
  const current = readEngine(value);

  const { allowed, reason } = enginesAllowed(state);
  const restricted = allowed.length < ALL_ENGINES.length;
  const currentAllowed = current !== null && allowed.includes(current);

  const onChange = (next: Engine): void => {
    // Another engine after Cascadia: Carafe is back at its default (below), which
    // the library screen shows.
    if (current === 'cascadia' && next !== 'cascadia' && state.touched['spectral_library'] !== true) {
      setValue('use_carafe', true);
    }
    setValue('search_engine', next);
  };

  // If the current engine is one the earlier answers rule out, snap to
  // DIA-NN (always allowed) so the user can't proceed in an invalid state.
  // (This also unblocks canAdvance.)
  useEffect(() => {
    if (restricted && !currentAllowed) {
      onChange('diann');
    }
  });

  // Cascadia uses no spectral library, and the wizard has no library screen for
  // it, so the Carafe switch (on by default) goes off here: left on, it would ask
  // for an input that no screen of this path has.
  const carafe = state.values['use_carafe'] === true;
  useEffect(() => {
    if (current === 'cascadia' && currentAllowed && carafe) setValue('use_carafe', false);
  }, [current, currentAllowed, carafe, setValue]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Pick the search engine. Each one has different requirements for the
        background FASTA and spectral library.
      </p>
      {restricted ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          <span className="font-medium">
            {allowed.includes('osprey') ? 'DIA-NN or Osprey required: ' : 'DIA-NN required: '}
          </span>
          {reason}
        </div>
      ) : null}
      <WizardRadioCards<Engine>
        ariaLabel="Search engine"
        value={current}
        onChange={onChange}
        options={[
          {
            value: 'diann',
            label: 'DIA-NN',
            description:
              'General-purpose, fast. Accepts vendor RAW directly. Can predict a library from FASTA or use one you provide.',
          },
          {
            value: 'encyclopedia',
            label: 'EncyclopeDIA',
            description:
              'Library-centric. Requires either a spectral library you provide or one generated by Carafe.',
            disabled: !allowed.includes('encyclopedia'),
          },
          {
            value: 'cascadia',
            label: 'Cascadia',
            description:
              'De novo. Generates its own FASTA; ignores spectral libraries. GPU-friendly.',
            disabled: !allowed.includes('cascadia'),
          },
          {
            value: 'osprey',
            label: 'Osprey',
            description:
              'The search engine of ProteoWizard. Reads mzML and Thermo .raw (not Bruker data). Predicts its own library from the FASTA, tuned on your files if you name some, or uses one you provide.',
            disabled: !allowed.includes('osprey'),
          },
        ]}
      />
      <Field path="images.diann" />
      <Field path="diann.mass_acc" />
      <Field path="diann.mass_acc_ms1" />
      <Field path="diann.scan_window" />
      <Field path="diann.chrom_lib_mass_acc" />
      <Field path="diann.chrom_lib_mass_acc_ms1" />
      <Field path="diann.chrom_lib_scan_window" />
      <Field path="osprey.resolution" />
      <Field path="osprey.fragment_tolerance" />
      <Field path="osprey.fragment_unit" />
      <WizardAdvancedSection>
        <p className="text-[12px] text-slate-500">
          Engine-specific parameters appear when their engine is selected.
        </p>
        <Field path="diann.search_params" bypassTier />
        <Field path="diann.fasta_digest_params" bypassTier />
        <Field path="diann.calibration_n_files" bypassTier />
        <Field path="encyclopedia.quant.params" bypassTier />
        <Field path="encyclopedia.chromatogram.params" bypassTier />
        <Field path="encyclopedia.save_output" bypassTier />
        <Field path="cascadia.use_gpu" bypassTier />
        <Field path="cascadia.score_threshold" bypassTier />
        <Field path="osprey.run_fdr" bypassTier />
        <Field path="osprey.experiment_fdr" bypassTier />
        <Field path="osprey.protein_fdr" bypassTier />
        <Field path="osprey.fdr_level" bypassTier />
        <Field path="osprey.shared_peptides" bypassTier />
        <Field path="osprey.search_params" bypassTier />
      </WizardAdvancedSection>
    </div>
  );
}

export function searchEngineCanAdvance(state: FormState): boolean {
  return readEngine(state.values['search_engine']) !== null;
}
