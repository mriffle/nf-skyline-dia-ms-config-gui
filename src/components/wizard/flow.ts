// Wizard flow definitions. Each screen declares its identity, whether it
// applies given the current state (shouldShow), and whether the user can
// advance from it (canAdvance). The wizard container computes the active
// subset of screens by filtering on shouldShow.
//
// Screens that don't apply to the user's choices (e.g. the FASTA screen
// for Cascadia, the Carafe-input screen when Carafe is off) drop out of
// the flow entirely — they are not shown, not counted in the progress
// strip, and clicking Back/Next skips them.

import type { ComponentType } from 'react';
import type { FormState } from '../../params/paramMetadata';
import { ModeScreen, modeCanAdvance } from './screens/ModeScreen';
import { InputDataScreen, inputDataCanAdvance } from './screens/InputDataScreen';
import { ConversionOnlyScreen } from './screens/ConversionOnlyScreen';
import {
  InputFormatScreen,
  inputFormatCanAdvance,
} from './screens/InputFormatScreen';
import { VendorRawScreen } from './screens/VendorRawScreen';
import { SearchEngineScreen, searchEngineCanAdvance } from './screens/SearchEngineScreen';
import { FastaScreen, fastaCanAdvance } from './screens/FastaScreen';
import {
  LibraryStrategyScreen,
  libraryStrategyCanAdvance,
} from './screens/LibraryStrategyScreen';
import {
  CarafeInputScreen,
  carafeInputCanAdvance,
} from './screens/CarafeInputScreen';
import { EmpiricalLibraryScreen } from './screens/EmpiricalLibraryScreen';
import { DigestionScreen } from './screens/DigestionScreen';
import { ModificationsScreen } from './screens/ModificationsScreen';
import { SkylineScreen } from './screens/SkylineScreen';
import { ReplicateMetadataScreen } from './screens/ReplicateMetadataScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { PanoramaScreen, panoramaCanAdvance } from './screens/PanoramaScreen';
import { ExecutionScreen } from './screens/ExecutionScreen';
import { ReviewScreen } from './screens/ReviewScreen';

export type WizardScreenId =
  | 'mode'
  | 'input'
  | 'conversion-only'
  | 'input-format'
  | 'vendor-raw'
  | 'engine'
  | 'fasta'
  | 'library-strategy'
  | 'carafe-input'
  | 'empirical-library'
  | 'digestion'
  | 'modifications'
  | 'skyline'
  | 'replicate-metadata'
  | 'reports'
  | 'panorama'
  | 'execution'
  | 'review';

export interface WizardScreen {
  readonly id: WizardScreenId;
  readonly title: string;
  // Short label for the progress strip.
  readonly shortLabel: string;
  // Another title and short label for some states: with Osprey the Carafe
  // input screen asks for training files. visibleWizardScreens applies it.
  readonly textWhen?: (state: FormState) => { readonly title: string; readonly shortLabel: string } | null;
  // Whether this screen is part of the active flow given the user's state.
  readonly shouldShow: (state: FormState) => boolean;
  // Whether the user can advance from this screen given the current state.
  // Undefined = always advanceable.
  readonly canAdvance?: (state: FormState) => boolean;
  readonly Component: ComponentType;
}

// --- Predicate helpers ---------------------------------------------------

const isGeneral = (s: FormState): boolean => s.mode === 'general';
const isPdc = (s: FormState): boolean => s.mode === 'pdc';
const isMsconvertOnly = (s: FormState): boolean => s.values['msconvert_only'] === true;
const isCarafeEnabled = (s: FormState): boolean => s.values['use_carafe'] === true;
const isSkylineSkipped = (s: FormState): boolean => s.values['skyline.skip'] === true;

function readSearchEngine(state: FormState): string | null {
  const v = state.values['search_engine'];
  if (v === null) return null;
  if (typeof v !== 'string') return null;
  return v.toLowerCase();
}

const isCascadia = (s: FormState): boolean => readSearchEngine(s) === 'cascadia';
const isOsprey = (s: FormState): boolean => readSearchEngine(s) === 'osprey';

const hasEmpiricalSpectra = (s: FormState): boolean => {
  const v = s.values['chromatogram_library_spectra_dir'];
  return (typeof v === 'string' && v !== '') || (Array.isArray(v) && v.length > 0);
};

const isRawFormat = (s: FormState): boolean =>
  s.values['quant_input_format'] === 'raw';

// --- Screen catalog ------------------------------------------------------

export const wizardScreens: readonly WizardScreen[] = [
  {
    id: 'mode',
    title: 'Where are your spectra?',
    shortLabel: 'Mode',
    shouldShow: () => true,
    canAdvance: modeCanAdvance,
    Component: ModeScreen,
  },
  {
    id: 'input',
    title: 'Input data',
    shortLabel: 'Inputs',
    shouldShow: () => true,
    canAdvance: inputDataCanAdvance,
    Component: InputDataScreen,
  },
  {
    id: 'conversion-only',
    title: 'What do you want to do?',
    shortLabel: 'Workflow scope',
    shouldShow: () => true,
    Component: ConversionOnlyScreen,
  },
  {
    id: 'input-format',
    title: 'Spectra file format',
    shortLabel: 'File format',
    shouldShow: () => true,
    canAdvance: inputFormatCanAdvance,
    Component: InputFormatScreen,
  },
  {
    id: 'vendor-raw',
    title: 'Vendor RAW handling',
    shortLabel: 'Vendor RAW',
    // Only shown for Thermo .raw inputs. .d.zip is unzipped (no msconvert),
    // mzML is used as-is.
    shouldShow: (s) => !isMsconvertOnly(s) && isRawFormat(s),
    Component: VendorRawScreen,
  },
  {
    id: 'engine',
    title: 'Search engine',
    shortLabel: 'Engine',
    shouldShow: (s) => !isMsconvertOnly(s),
    canAdvance: searchEngineCanAdvance,
    Component: SearchEngineScreen,
  },
  {
    id: 'fasta',
    title: 'Background FASTA',
    shortLabel: 'FASTA',
    shouldShow: (s) => !isMsconvertOnly(s) && !isCascadia(s),
    canAdvance: fastaCanAdvance,
    Component: FastaScreen,
  },
  {
    id: 'library-strategy',
    title: 'Spectral library',
    shortLabel: 'Library',
    shouldShow: (s) => !isMsconvertOnly(s) && !isCascadia(s),
    canAdvance: libraryStrategyCanAdvance,
    Component: LibraryStrategyScreen,
  },
  {
    id: 'carafe-input',
    title: 'Carafe input',
    shortLabel: 'Carafe input',
    // With Osprey the same switch and fields name the files it tunes its own
    // prediction on; the Carafe step does not run.
    textWhen: (s) => (isOsprey(s) ? { title: 'Training files', shortLabel: 'Training files' } : null),
    shouldShow: (s) => !isMsconvertOnly(s) && !isCascadia(s) && isCarafeEnabled(s),
    canAdvance: carafeInputCanAdvance,
    Component: CarafeInputScreen,
  },
  {
    id: 'empirical-library',
    title: 'Empirical library',
    shortLabel: 'Empirical lib',
    // Cascadia ignores empirical-library spectra and Osprey has no such
    // search (the workflow stops when they are set); PDC mode doesn't expose
    // narrow inputs in the form today.
    // With Osprey the screen stays while a value is set there (chosen for
    // another engine earlier in the walk): the form refuses it, and this is
    // the wizard's only place to take it back.
    shouldShow: (s) =>
      !isMsconvertOnly(s) && !isCascadia(s) && isGeneral(s) && (!isOsprey(s) || hasEmpiricalSpectra(s)),
    Component: EmpiricalLibraryScreen,
  },
  {
    id: 'digestion',
    title: 'Peptides and charges',
    shortLabel: 'Peptides',
    shouldShow: (s) => !isMsconvertOnly(s),
    Component: DigestionScreen,
  },
  {
    id: 'modifications',
    title: 'Modifications',
    shortLabel: 'Modifications',
    // After the library screens: what makes the library decides which
    // modifications can be chosen.
    shouldShow: (s) => !isMsconvertOnly(s),
    Component: ModificationsScreen,
  },
  {
    id: 'skyline',
    title: 'Skyline document',
    shortLabel: 'Skyline',
    shouldShow: (s) => !isMsconvertOnly(s),
    Component: SkylineScreen,
  },
  {
    id: 'replicate-metadata',
    title: 'Replicate metadata',
    shortLabel: 'Metadata',
    shouldShow: (s) =>
      !isMsconvertOnly(s) && !isSkylineSkipped(s) && isGeneral(s),
    Component: ReplicateMetadataScreen,
  },
  {
    id: 'reports',
    title: 'QC and batch reports',
    shortLabel: 'Reports',
    shouldShow: (s) => !isMsconvertOnly(s) && !isSkylineSkipped(s),
    Component: ReportsScreen,
  },
  {
    id: 'panorama',
    title: 'Panorama upload',
    shortLabel: 'Panorama',
    shouldShow: () => true,
    canAdvance: panoramaCanAdvance,
    Component: PanoramaScreen,
  },
  {
    id: 'execution',
    title: 'Execution and output',
    shortLabel: 'Execution',
    shouldShow: () => true,
    Component: ExecutionScreen,
  },
  {
    id: 'review',
    title: 'Review your config',
    shortLabel: 'Review',
    shouldShow: () => true,
    Component: ReviewScreen,
  },
];

// Excludes review from "configuration screens"; review is terminal.
export const visibleWizardScreens = (state: FormState): readonly WizardScreen[] =>
  wizardScreens
    .filter((s) => s.shouldShow(state))
    .map((s) => {
      const text = s.textWhen ? s.textWhen(state) : null;
      return text ? { ...s, ...text } : s;
    });

// Convenience predicates exported so screens can match the flow's logic.
export const wizardPredicates = {
  isGeneral,
  isPdc,
  isMsconvertOnly,
  isCarafeEnabled,
  isSkylineSkipped,
  isCascadia,
  isOsprey,
  isRawFormat,
  readSearchEngine,
};
