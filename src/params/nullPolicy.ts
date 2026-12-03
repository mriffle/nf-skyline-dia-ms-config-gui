// What `x = null` means for a form parameter. One policy, used when a config
// is uploaded (mapToState) and when a saved draft is migrated (store).
//
// The workflow's nextflow.config writes an unset parameter as `x = null`, so
// such lines are common in hand-made configs. The form cannot hold null in a
// field (search_engine apart), and the file it writes is an override file.

import { schemaDerived } from './schemaDerived.generated';
import type { SchemaDerivedEntry } from './schemaTypes';
import {
  NULL_VALUED_PARAM_PATHS,
  getEffectiveDefault,
  paramMetadataByPath,
} from './paramMetadata';

export type NullPolicy =
  // null is a value of its own: load it (search_engine = null, no-search mode).
  | 'value'
  // The line sets nothing: treat it as absent.
  | 'unset'
  // A boolean the form would otherwise show as on: null is falsy in the
  // workflow, so load false.
  | 'false'
  // The form would write something else in its place: drop it, and say so.
  | 'reject';

export function nullPolicy(path: string, schema: SchemaDerivedEntry): NullPolicy {
  if (NULL_VALUED_PARAM_PATHS.has(path)) return 'value';
  const meta = paramMetadataByPath[path];
  if (schema.shape.kind === 'boolean') {
    const effective = meta ? getEffectiveDefault(meta) : schema.defaultValue;
    return effective === true ? 'false' : 'unset';
  }
  if (schema.defaultValue !== null) return 'reject';
  // A defaultOverride is the effective default where the schema declares
  // none (qc_report.report_format is ['html']).
  const override = meta?.defaultOverride;
  return override === undefined || override === null ? 'unset' : 'reject';
}

// A parameter the form models. Schema-hidden parameters loaded from an upload
// are carried verbatim, null included, unless a ParamMeta surfaces them.
function isFormParam(path: string): boolean {
  const schema = schemaDerived[path];
  if (!schema) return false;
  return !schema.hidden || paramMetadataByPath[path]?.surfaceHidden === true;
}

// Applies the policy to nulls already in form state. Drafts saved before the
// policy existed can hold a touched null, which the field validators reject.
export function dropStaleNulls(
  values: Readonly<Record<string, unknown>>,
  touched: Readonly<Record<string, boolean>>,
): { values: Record<string, unknown>; touched: Record<string, boolean> } {
  const nextValues: Record<string, unknown> = { ...values };
  const nextTouched: Record<string, boolean> = { ...touched };
  for (const [path, value] of Object.entries(values)) {
    if (value !== null || !isFormParam(path)) continue;
    const policy = nullPolicy(path, schemaDerived[path]!);
    if (policy === 'value') continue;
    if (policy === 'false') {
      nextValues[path] = false;
      continue;
    }
    delete nextValues[path];
    delete nextTouched[path];
  }
  return { values: nextValues, touched: nextTouched };
}
