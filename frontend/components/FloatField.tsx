"use client";

// Labelled input for the auth forms. The label is always visible
// above the field (never placeholder-only, never floating), so the
// field still makes sense once it is filled and autofill is easy to
// check. Uncontrolled on purpose: the sign-in form must work before
// client JS hydrates (plain form POST to the server action), and a
// controlled input cannot be typed into without JS. Callers that want
// live validation pass onChange/onBlur and track the value themselves
// without taking over the input. The `name` is what the server action
// reads; the client handler reads the same FormData. The component
// keeps its old name so callers do not move.
//
// Password fields get a show/hide eye toggle. Before hydration the
// toggle is inert and the field is a plain password input, so the
// no-JS path is unchanged.

import { useState, type ChangeEventHandler, type FocusEventHandler } from "react";

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="m4 4 16 16" />}
    </svg>
  );
}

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
  placeholder,
  error,
  onChange,
  onBlur,
  autoCapitalize,
  spellCheck,
  inputMode,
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
  placeholder?: string;
  /** Live validation message; shown under the field when set. */
  error?: string;
  onChange?: ChangeEventHandler<HTMLInputElement>;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  autoCapitalize?: string;
  spellCheck?: boolean;
  inputMode?: "text" | "email" | "numeric" | "search" | "tel" | "url";
}) {
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="dx-label">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={isPassword && shown ? "text" : type}
          autoComplete={autoComplete}
          required={required}
          defaultValue={defaultValue}
          maxLength={maxLength}
          minLength={minLength}
          placeholder={placeholder}
          onChange={onChange}
          onBlur={onBlur}
          autoCapitalize={autoCapitalize}
          spellCheck={spellCheck}
          inputMode={inputMode}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`dx-input ${isPassword ? "pr-12" : ""} ${
            error ? "border-vk-error focus:border-vk-error" : ""
          }`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            aria-controls={id}
            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
          >
            <EyeIcon off={shown} />
          </button>
        )}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${id}-error`}
          className="mt-1.5 text-[13px] font-medium leading-5 text-vk-error dark:text-vk-error-light"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
