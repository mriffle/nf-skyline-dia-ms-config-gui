// Checkboxes over the workflow's table of modifications, for
// modifications.fixed and modifications.variable. Stores a list of
// `<name>@<sites>` entries, as the config file has it.

import { memo } from 'react';
import { useFormState } from '../../hooks/useValidation';
import {
  DEFAULT_FIXED_ENTRY,
  LIBRARY_SOURCE_PROGRAM,
  MODIFICATION_TABLE,
  canonicalModificationEntries,
  librarySourceOf,
  modificationSupported,
  parseModificationEntries,
  refusedWithBlib,
  searchEngineOf,
  type ModificationRow,
} from '../../params/modifications';
import { FIXED_QUESTION_KEY, fixedQuestionOpen } from '../../params/legacyModifications';
import { OptionText } from '../form/OptionText';
import type { WidgetProps } from './types';

const FIXED_PATH = 'modifications.fixed';

// What the picker calls a modification.
const MODIFICATION_LABELS: Readonly<Record<string, string>> = {
  Carbamidomethyl: 'Carbamidomethyl',
  Oxidation: 'Oxidation',
  Phospho: 'Phospho',
  GG: 'GlyGly (GG)',
  Deamidated: 'Deamidated',
  Acetyl: 'Acetyl',
  'Gln->pyro-Glu': 'Pyro-Glu from Gln',
  'Glu->pyro-Glu': 'Pyro-Glu from Glu',
  Methyl: 'Methyl',
  Dimethyl: 'Dimethyl',
  Trimethyl: 'Trimethyl',
};

function ModificationPickerImpl({ meta, value, onChange, disabled, inputId }: WidgetProps) {
  const state = useFormState();
  const isFixed = meta.path === FIXED_PATH;
  // An unset fixed list is the workflow's default.
  const list: readonly unknown[] = Array.isArray(value)
    ? value
    : isFixed
      ? [DEFAULT_FIXED_ENTRY]
      : [];
  // An entry is ticked boxes or a red chip, never both: one the table lacks
  // in any part (`Oxidation@MW`) is a chip as a whole. Were its good part
  // ticked as well, unticking that box would write the entry back and tick it
  // again.
  const texts = list.map((e) => (typeof e === 'string' ? e : String(e)));
  const isKnown = (text: string): boolean => parseModificationEntries([text]).problems.length === 0;
  const parsed = parseModificationEntries(texts.filter(isKnown));
  const selected = new Set(parsed.rows.map((r) => r.entry));
  const unknown = [...new Set(texts.filter((text) => !isKnown(text)))];

  const source = librarySourceOf(state);
  const engine = searchEngineOf(state);
  // The fixed list offers what the workflow takes as a fixed modification.
  const offered = isFixed
    ? MODIFICATION_TABLE.filter((r) => r.entry === DEFAULT_FIXED_ENTRY || selected.has(r.entry))
    : MODIFICATION_TABLE;
  const names = [...new Set(offered.map((r) => r.name))];

  const write = (rows: readonly ModificationRow[], keepUnknown: readonly string[]): void => {
    onChange([...canonicalModificationEntries(rows), ...keepUnknown]);
  };

  const toggle = (r: ModificationRow): void => {
    if (disabled) return;
    const next = selected.has(r.entry)
      ? parsed.rows.filter((o) => o.entry !== r.entry)
      : [...parsed.rows, r];
    write(next, unknown);
  };

  const question = isFixed ? state.values[FIXED_QUESTION_KEY] : undefined;
  const asks = isFixed && fixedQuestionOpen(state);

  return (
    <div id={inputId} role="group" aria-label={meta.label} className="space-y-2 pt-1">
      {asks ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
          <p className="text-[13px] text-amber-900">
            In the configuration that was loaded, <OptionText text={String(question)} />. That used to mean that cysteine is
            not carbamidomethylated. Which is it?
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-800 hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-accent-500"
              onClick={() => onChange([DEFAULT_FIXED_ENTRY])}
            >
              Carbamidomethylated cysteine
            </button>
            <button
              type="button"
              className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-800 hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-accent-500"
              onClick={() => onChange([])}
            >
              No fixed modification
            </button>
          </div>
        </div>
      ) : null}
      {/* While the question is open nothing is chosen yet: the two buttons
          are the answer, and a ticked box under them would read as one. */}
      {asks ? null : (
        <ul className="space-y-1.5">
          {names.map((name) => (
            // Name and boxes side by side; where the field is too narrow for
            // that (the form column is 240 px at a 1024 px window) the boxes
            // go under the name as a group. The boxes wrap among themselves.
            <li key={name} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="w-32 shrink-0 text-sm text-slate-700 sm:w-40">
                {MODIFICATION_LABELS[name] ?? name}
              </span>
              <div className="flex min-w-[11rem] flex-1 flex-wrap gap-x-4 gap-y-1">
                {offered
                  .filter((r) => r.name === name)
                  .map((r) => {
                    const id = `${inputId}-${r.entry}`;
                    const why = refusedWithBlib(r, state)
                      ? `${r.entry} cannot be searched with a .blib library`
                      : !modificationSupported(r, source, engine)
                        ? `${LIBRARY_SOURCE_PROGRAM[source]} cannot do ${r.entry}`
                        : null;
                    return (
                      <label
                        key={r.entry}
                        htmlFor={id}
                        title={why ?? r.entry}
                        className={[
                          'inline-flex items-center gap-1.5 text-sm',
                          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                          // Grey, and still dark enough to read (4.8:1 on white).
                          why !== null || disabled ? 'text-slate-500' : 'text-slate-800',
                        ].join(' ')}
                      >
                        <input
                          id={id}
                          type="checkbox"
                          aria-label={r.entry}
                          aria-description={why ?? undefined}
                          className="h-4 w-4 shrink-0 rounded border-slate-300 text-accent-500 focus:ring-accent-500"
                          checked={selected.has(r.entry)}
                          disabled={disabled}
                          onChange={() => toggle(r)}
                        />
                        <span>{r.siteLabel}</span>
                      </label>
                    );
                  })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {unknown.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {unknown.map((text) => (
            <li
              key={text}
              className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-[13px] text-red-800"
            >
              <span className="font-mono">{text}</span>
              <span>is not in the list</span>
              <button
                type="button"
                aria-label={`Remove ${text}`}
                className="rounded-full px-1 text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-accent-500"
                onClick={() =>
                  write(
                    parsed.rows,
                    unknown.filter((u) => u !== text),
                  )
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {isFixed ? null : (
        <p className="text-[12px] text-slate-500">
          {source === 'user'
            ? `With a spectral library of your own every modification of the list is accepted${
                offered.some((r) => refusedWithBlib(r, state))
                  ? ', except the greyed-out ones, which cannot be searched with a .blib library'
                  : ''
              }. Name the ones the library holds: Skyline leaves out a peptide with a modification that is not named.`
            : `In this configuration the spectral library is made by ${LIBRARY_SOURCE_PROGRAM[source]}. Greyed-out modifications are ones it cannot do.`}
        </p>
      )}
    </div>
  );
}

export const ModificationPicker = memo(ModificationPickerImpl);
