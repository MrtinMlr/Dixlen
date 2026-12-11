// Labelled input for the auth forms. The label is always visible
// above the field (never placeholder-only, never floating), so the
// field still makes sense once it is filled and autofill is easy to
// check. Uncontrolled on purpose: the sign-in form must work before
// client JS hydrates (plain form POST to the server action), and a
// controlled input cannot be typed into without JS. The `name` is
// what the server action reads; the client handler reads the same
// FormData. The component keeps its old name so callers do not move.
export function FloatField({
  id,
  name,
  label,
  type,
  autoComplete,
  required,
  defaultValue,
  maxLength,
  minLength,
  hint,
}: {
  id: string;
  name: string;
  label: string;
  type: string;
  autoComplete?: string;
  required?: boolean;
  defaultValue?: string;
  maxLength?: number;
  minLength?: number;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="dx-label">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required={required}
        defaultValue={defaultValue}
        maxLength={maxLength}
        minLength={minLength}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="dx-input"
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
