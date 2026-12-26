// Text that names command-line options (`--unimod4`, `-fixMod`). A browser may
// break a line after a hyphen, which splits an option in two; each option is
// kept on one line here.

interface OptionTextProps {
  readonly text: string;
}

export function OptionText({ text }: OptionTextProps) {
  return (
    <>
      {text.split(/(\s+)/).map((part, i) =>
        /^--?[A-Za-z]/.test(part) ? (
          <span key={i} className="whitespace-nowrap">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
