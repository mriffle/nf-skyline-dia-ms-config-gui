import { Field } from '../../form/Field';

export function ModificationsScreen() {
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">
        State the modifications once: the workflow gives them to the program that makes the
        spectral library, to the search engine and to Skyline. The default, carbamidomethylated
        cysteine and no variable modification, suits most samples.
      </p>
      <Field path="modifications.fixed" />
      <Field path="modifications.variable" />
      <Field path="modifications.max_variable" />
      <Field path="diann.site_scoring" />
    </div>
  );
}
