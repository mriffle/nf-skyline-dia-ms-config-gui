// Says what was changed in a draft that the browser had saved with an older
// version of the builder (store.ts, migrate). Stays until dismissed.

import { useStore } from '../../state/store';

export function MigrationNotice() {
  const notes = useStore((s) => s.migrationNotes);
  const dismiss = useStore((s) => s.dismissMigrationNotes);
  // Read from the browser's storage, so not trusted to be a list.
  if (!Array.isArray(notes) || notes.length === 0) return null;
  return (
    <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
      <p className="text-sm font-semibold text-amber-900">
        Your saved draft was updated for the workflow&apos;s modification parameters
      </p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] text-amber-900">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={dismiss}
        className="mt-2 rounded text-[12px] font-medium text-amber-800 underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-amber-400"
      >
        Dismiss
      </button>
    </div>
  );
}
