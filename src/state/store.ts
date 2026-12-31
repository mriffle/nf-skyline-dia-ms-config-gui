import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Mode, SectionId } from '../params/paramMetadata';
import { paramMetadata, type FormState } from '../params/paramMetadata';
import { dropStaleNulls } from '../params/nullPolicy';
import { digestionDefaults } from '../params/digestion';
import { migrateLegacyModifications } from '../params/legacyModifications';
import type { MetadataTable } from '../metadata/types';
import {
  CURRENT_STORE_VERSION,
  createDefaultState,
  type StoreState,
} from './formState';

export const STORAGE_KEY = 'nf-skyline-dia-ms.config-builder.v1';

export interface StoreActions {
  setValue: (path: string, value: unknown) => void;
  clearValue: (path: string) => void;
  setMode: (mode: Mode) => void;
  toggleAdvanced: () => void;
  setShowAdvanced: (show: boolean) => void;
  setActiveSection: (id: SectionId | null) => void;
  reset: () => void;
  // Replace form state with the result of an upload. Bypasses setMode's
  // mode-change clearing because the loaded state is already coherent
  // for its target mode. Layers loaded values on top of createDefaultState
  // seeds so paths the file doesn't mention still read as defaults.
  loadFromConfig: (loaded: FormState) => void;
  // Store / clear the uploaded sample-metadata table. Orthogonal to the
  // config — does not touch values/touched/mode.
  loadMetadata: (table: MetadataTable) => void;
  clearMetadata: () => void;
  dismissMigrationNotes: () => void;
}

export type Store = StoreState & StoreActions;

const isVisible = (
  meta: (typeof paramMetadata)[number],
  state: FormState
): boolean => (meta.visibleWhen ? meta.visibleWhen(state) : true);

const collectClearTargets = (oldState: FormState, newState: FormState): string[] => {
  const targets = new Set<string>();
  for (const meta of paramMetadata) {
    if (!isVisible(meta, oldState)) continue;
    if (isVisible(meta, newState)) continue;
    if (meta.virtual && meta.affects) {
      for (const path of meta.affects) targets.add(path);
      targets.add(meta.path);
    } else {
      targets.add(meta.path);
    }
  }
  return [...targets];
};

const withoutKeys = <T,>(obj: Record<string, T>, keys: string[]): Record<string, T> => {
  if (keys.length === 0) return obj;
  const next = { ...obj };
  for (const k of keys) delete next[k];
  return next;
};

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      ...createDefaultState(),

      setValue: (path, value) =>
        set((s) => ({
          values: { ...s.values, [path]: value },
          touched: { ...s.touched, [path]: true },
        })),

      clearValue: (path) =>
        set((s) => ({
          values: withoutKeys(s.values, [path]),
          touched: withoutKeys(s.touched, [path]),
        })),

      setMode: (mode) => {
        const current = get();
        if (current.mode === mode) return;
        const oldState: FormState = {
          mode: current.mode,
          values: current.values,
          touched: current.touched,
        };
        const trialState: FormState = { ...oldState, mode };
        const toClear = [...collectClearTargets(oldState, trialState)];
        // carafe.source stays visible across modes, but its PDC-only options
        // (pdc-files / pdc-sample) are not rendered in general mode. Drop the
        // selected value if it would no longer be available.
        if (mode === 'general') {
          const src = current.values['carafe.source'];
          if (src === 'pdc-files' || src === 'pdc-sample') {
            toClear.push('carafe.source');
          }
        }
        set({
          mode,
          values: withoutKeys(current.values, toClear),
          touched: withoutKeys(current.touched, toClear),
        });
      },

      toggleAdvanced: () => set((s) => ({ showAdvanced: !s.showAdvanced })),
      setShowAdvanced: (show) => set({ showAdvanced: show }),
      setActiveSection: (id) => set({ activeSection: id }),

      // Zustand's set merges with current state, so we must explicitly
      // clear preservedOuterText and metadata (neither is a field on
      // createDefaultState) to ensure an uploaded outer-block bundle and
      // any loaded metadata get wiped on Reset.
      reset: () =>
        set({
          ...createDefaultState(),
          preservedOuterText: undefined,
          metadata: undefined,
          migrationNotes: undefined,
        }),

      loadFromConfig: (loaded) => {
        const baseline = createDefaultState();
        set({
          mode: loaded.mode,
          values: { ...baseline.values, ...loaded.values },
          touched: loaded.touched,
          preservedOuterText: loaded.preservedOuterText,
          // Reset transient navigation so the form scrolls to the top.
          // showAdvanced is intentionally preserved — it's a UI density
          // preference, not config state. metadata is intentionally NOT
          // set here: it's orthogonal to the config and survives a config
          // load (Zustand merges, preserving the existing field).
          activeSection: null,
          // The notes are about the draft that this load replaces.
          migrationNotes: undefined,
        });
      },

      loadMetadata: (table) => set({ metadata: table }),
      clearMetadata: () => set({ metadata: undefined }),
      dismissMigrationNotes: () => set({ migrationNotes: undefined }),
    }),
    {
      name: STORAGE_KEY,
      version: CURRENT_STORE_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        mode: s.mode,
        values: s.values,
        touched: s.touched,
        preservedOuterText: s.preservedOuterText,
        metadata: s.metadata,
        showAdvanced: s.showAdvanced,
        activeSection: s.activeSection,
        storeVersion: s.storeVersion,
        migrationNotes: s.migrationNotes,
      }),
      // What is in the browser's storage may be damaged. A draft without its
      // two maps (values: null blanked the page) is dropped for the defaults.
      merge: (persisted, current) => {
        const draft = persisted as Partial<StoreState> | null | undefined;
        const isMap = (v: unknown): boolean => v !== null && typeof v === 'object' && !Array.isArray(v);
        if (!draft || !isMap(draft) || !isMap(draft.values) || !isMap(draft.touched)) return current;
        return { ...current, ...draft };
      },
      migrate: (persisted, version) => {
        if (version === CURRENT_STORE_VERSION) return persisted as StoreState;
        // v10, v11 and v12 drafts are kept. Before v11 an uploaded `x = null` was
        // stored as a touched null, which the field validators reject. Before
        // v12 a draft could hold what the workflow stops on since its
        // modification parameters (params/legacyModifications.ts).
        const draft = persisted as Partial<StoreState> | null;
        // A v12 draft only lacks the seeds that v13 added.
        if (version === 12 && draft && draft.values && draft.touched) {
          return {
            ...(draft as StoreState),
            values: { ...digestionDefaults(), ...draft.values },
            storeVersion: CURRENT_STORE_VERSION,
          };
        }
        if ((version === 10 || version === 11) && draft && draft.values && draft.touched) {
          const cleaned =
            version === 10
              ? dropStaleNulls(draft.values, draft.touched)
              : { values: draft.values, touched: draft.touched };
          const migrated = migrateLegacyModifications(
            draft.mode === 'pdc' ? 'pdc' : 'general',
            cleaned.values,
            cleaned.touched,
          );
          return {
            ...(draft as StoreState),
            // A kept draft has no value for the seeds that v12 and v13 added.
            values: { 'diann.site_scoring': true, ...digestionDefaults(), ...migrated.values },
            touched: migrated.touched,
            ...(migrated.notes.length > 0 ? { migrationNotes: migrated.notes } : {}),
            storeVersion: CURRENT_STORE_VERSION,
          };
        }
        return createDefaultState();
      },
    }
  )
);

export const previewClearTargetsForModeChange = (
  current: FormState,
  newMode: Mode
): string[] => {
  if (current.mode === newMode) return [];
  return collectClearTargets(current, { ...current, mode: newMode });
};
