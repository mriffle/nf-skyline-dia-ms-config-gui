// Hooks: the form state as the pure functions take it, and the memoized
// validation report derived from it.

import { useMemo } from 'react';
import { useStore } from '../state/store';
import type { FormState } from '../params/paramMetadata';
import { runValidation } from '../validation/runValidation';
import type { ValidationReport } from '../validation/types';

export function useValidation(): ValidationReport {
  const mode = useStore((s) => s.mode);
  const values = useStore((s) => s.values);
  const touched = useStore((s) => s.touched);
  const preservedOuterText = useStore((s) => s.preservedOuterText);
  const metadata = useStore((s) => s.metadata);
  return useMemo(
    () => runValidation({ mode, values, touched, preservedOuterText, metadata }),
    [mode, values, touched, preservedOuterText, metadata],
  );
}

// Everything a visibleWhen / requiredWhen predicate may read.
// preservedOuterText is part of it: the resource and cache fields are hidden
// while an uploaded config brings its own profiles { } block.
export function useFormState(): FormState {
  const mode = useStore((s) => s.mode);
  const values = useStore((s) => s.values);
  const touched = useStore((s) => s.touched);
  const preservedOuterText = useStore((s) => s.preservedOuterText);
  return { mode, values, touched, preservedOuterText };
}
