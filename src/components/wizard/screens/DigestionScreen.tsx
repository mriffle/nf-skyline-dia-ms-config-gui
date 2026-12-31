import { DIGESTION_PATHS } from '../../../params/digestion';
import { Field } from '../../form/Field';

export function DigestionScreen() {
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">
        State once which peptides to look for: the workflow gives this to the program that predicts
        the spectral library, if one does, and to Skyline. With a library of your own, set it to what
        is in the library. The defaults suit most tryptic samples.
      </p>
      {DIGESTION_PATHS.map((path) => (
        <Field key={path} path={path} />
      ))}
    </div>
  );
}
