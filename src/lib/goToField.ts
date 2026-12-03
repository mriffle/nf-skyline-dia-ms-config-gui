// Bring a form field into view from somewhere else on the page: an issue in
// the validation banner, an input node of the workflow graph.

import { flushSync } from 'react-dom';
import { paramMetadataByPath, type FormState } from '../params/paramMetadata';
import { useStore } from '../state/store';

export interface GoToFieldOptions {
  // Turn "Show advanced options" on first when a named field needs it. Only
  // where the form is on the page; the wizard must not flip the form's toggle.
  readonly revealAdvanced?: boolean;
  // Flash the field and focus its first input (graph clicks).
  readonly focus?: boolean;
}

// An advanced-tier field that the advanced toggle alone keeps off the page
// (the other half of Section's isRenderable). A field hidden by visibleWhen
// stays hidden whatever the toggle says.
function isAdvancedOnly(path: string, state: FormState): boolean {
  const meta = paramMetadataByPath[path];
  if (!meta || meta.tier !== 'advanced') return false;
  return meta.visibleWhen ? meta.visibleWhen(state) : true;
}

// Scrolls to the first of `paths` that is on the page. An issue can name a
// field its own condition hides (panorama.import_skyline while upload is
// off), so the first name is not always there. Returns the path it went to.
export function goToField(
  paths: readonly string[],
  { revealAdvanced = false, focus = false }: GoToFieldOptions = {},
): string | null {
  const store = useStore.getState();
  if (revealAdvanced && !store.showAdvanced) {
    const state: FormState = {
      mode: store.mode,
      values: store.values,
      touched: store.touched,
      preservedOuterText: store.preservedOuterText,
    };
    if (paths.some((p) => isAdvancedOnly(p, state))) {
      // Render the advanced fields now, so the target exists to scroll to.
      flushSync(() => store.setShowAdvanced(true));
    }
  }
  for (const path of paths) {
    const el = document.getElementById(`field-${path}`);
    if (!el) continue;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (focus) {
      el.classList.add('wf-field-flash');
      window.setTimeout(() => el.classList.remove('wf-field-flash'), 1200);
      const focusable = el.querySelector<HTMLElement>(
        'input:not([type="hidden"]), select, textarea, button',
      );
      if (focusable) focusable.focus({ preventScroll: true });
    }
    return path;
  }
  return null;
}
