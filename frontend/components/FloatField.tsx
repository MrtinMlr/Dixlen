// Floating-label input (Dixlen form-box style): the label sits on the
// border once the field is focused or filled.
//
// Uncontrolled on purpose: the sign-in form must work before client JS
// hydrates (plain form POST to the server action), and a controlled
// input cannot be typed into without JS. The `name` is what the server
// action reads; the client submit handler reads the same FormData.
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
}) {
  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required={required}
        defaultValue={defaultValue}
        placeholder=" "
        maxLength={maxLength}
        minLength={minLength}
        className="peer h-[54px] w-full rounded-xl border border-vk-border bg-white px-[18px] text-base font-semibold text-vk-text outline-none focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 bg-white px-1 text-sm font-medium text-vk-text-alt2 transition-[top,color,font-size] peer-focus:top-0 peer-focus:text-xs peer-focus:font-semibold peer-focus:text-vk-violet peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:text-xs peer-[:not(:placeholder-shown)]:font-semibold dark:bg-vk-dark-card"
      >
        {label}
      </label>
    </div>
  );
}
