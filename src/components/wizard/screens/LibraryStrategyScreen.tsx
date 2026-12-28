import type { FormState } from '../../../params/paramMetadata';
import { useStore } from '../../../state/store';
import { useFormState } from '../../../hooks/useValidation';
import { Field } from '../../form/Field';
import { WizardAdvancedSection } from '../WizardAdvancedSection';
import { WizardRadioCards } from '../WizardRadioCards';

// 'carafe' is the switch "Generate a library with Carafe". With Osprey the
// same switch means "predict, tuned on your files": Osprey tunes its own
// models on the files, and the Carafe step does not run.
type Strategy = 'predict' | 'upload' | 'carafe';

type Engine = 'diann' | 'encyclopedia' | 'cascadia' | 'osprey';

function readEngine(state: FormState): Engine | null {
  const v = state.values['search_engine'];
  if (typeof v !== 'string') return null;
  const lower = v.toLowerCase();
  if (lower === 'diann') return 'diann';
  if (lower === 'encyclopedia') return 'encyclopedia';
  if (lower === 'cascadia') return 'cascadia';
  if (lower === 'osprey') return 'osprey';
  return null;
}

function isNonEmptyString(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

function readStrategy(state: FormState, engine: Engine | null): Strategy | null {
  if (state.values['use_carafe'] === true) return 'carafe';
  // Upload is identified by `touched` (not just a non-empty value) so the
  // selection sticks while the user is mid-edit of an empty library path.
  if (state.touched['spectral_library'] === true) return 'upload';
  // For DIA-NN and Osprey, "predict from FASTA" is the only remaining
  // option — make that the implied selection so users get visual feedback
  // after clicking it (and after the initial use_carafe=true default is
  // turned off).
  if (engine === 'diann' || engine === 'osprey') return 'predict';
  // EncyclopeDIA must explicitly upload or pick Carafe.
  return null;
}

export function LibraryStrategyScreen() {
  const state = useFormState();
  const setValue = useStore((s) => s.setValue);
  const clearValue = useStore((s) => s.clearValue);

  const engine = readEngine(state);
  const current = readStrategy(state, engine);

  const onChange = (next: Strategy): void => {
    if (next === 'predict') {
      setValue('use_carafe', false);
      clearValue('spectral_library');
    } else if (next === 'upload') {
      setValue('use_carafe', false);
      // Mark as touched but empty so the file-or-url widget shows. The user
      // fills the path via the field below.
      if (!isNonEmptyString(state.values['spectral_library'])) {
        setValue('spectral_library', '');
      }
    } else {
      setValue('use_carafe', true);
      clearValue('spectral_library');
    }
  };

  const options =
    engine === 'osprey'
      ? ([
          {
            value: 'carafe' as const,
            label: 'Predict, tuned on your files',
            description:
              'Osprey predicts the library from the FASTA with models it first tunes on DIA files from your instrument. It also reads the instrument and the collision energy from them. You will pick the files on the next screen.',
            note: 'Recommended',
          },
          {
            value: 'predict' as const,
            label: 'Predict without tuning',
            description:
              'Osprey predicts the library with its pretrained models, for an Orbitrap Eclipse at NCE 27 unless the prediction options below say otherwise.',
          },
          {
            value: 'upload' as const,
            label: 'Upload my own library',
            description:
              'Provide a .blib, a DIA-NN .tsv or a DIA-NN 2 .parquet library. Osprey makes the decoys for it itself, and more false matches then pass than with a library it predicts.',
          },
        ] as const)
      : engine === 'encyclopedia'
      ? ([
          {
            value: 'upload' as const,
            label: 'Upload my own library',
            description:
              'Provide a .blib, .dlib, or .elib file. EncyclopeDIA converts formats automatically when needed.',
          },
          {
            value: 'carafe' as const,
            label: 'Generate with Carafe',
            description:
              'Run Carafe before the search to build a custom library. You will pick its input spectra on the next screen.',
            note: 'Recommended',
          },
        ] as const)
      : ([
          {
            value: 'predict' as const,
            label: 'Predict from FASTA',
            description:
              'DIA-NN generates its own spectral library from the FASTA. No upload needed.',
          },
          {
            value: 'upload' as const,
            label: 'Upload my own library',
            description:
              'Provide a .blib, .dlib, .elib, or .tsv library. Converted automatically as needed.',
          },
          {
            value: 'carafe' as const,
            label: 'Generate with Carafe',
            description:
              'Run Carafe before the search to build a custom library. Overrides any uploaded library.',
            note: 'Recommended',
          },
        ] as const);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {engine === 'osprey'
          ? 'Osprey can predict its own library from the FASTA, with or without tuning its prediction models on your files first, or search a library you provide.'
          : engine === 'encyclopedia'
          ? 'EncyclopeDIA always needs a spectral library. Either provide one or let Carafe generate one.'
          : 'DIA-NN can predict its own library from the FASTA, accept a library you provide, or use one generated by Carafe.'}
      </p>
      <WizardRadioCards<Strategy>
        ariaLabel="Library strategy"
        value={current}
        onChange={onChange}
        options={options}
      />
      {current === 'upload' ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <Field path="spectral_library" />
        </div>
      ) : null}
      {engine === 'osprey' && current !== 'upload' && current !== null ? (
        <WizardAdvancedSection label="Advanced prediction options">
          <Field path="carafe.use_gpu" bypassTier />
          <Field path="osprey.library_params" bypassTier />
        </WizardAdvancedSection>
      ) : null}
    </div>
  );
}

export function libraryStrategyCanAdvance(state: FormState): boolean {
  const engine = readEngine(state);
  if (engine === 'cascadia') return true;
  const carafe = state.values['use_carafe'] === true;
  if (carafe) return true;
  const libSet = isNonEmptyString(state.values['spectral_library']);
  if (libSet) return true;
  // DIA-NN and Osprey with predict-from-FASTA are valid; EncyclopeDIA
  // requires a library or Carafe.
  return engine === 'diann' || engine === 'osprey';
}
