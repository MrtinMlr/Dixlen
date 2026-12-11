// Create a group. Three grouped steps on one page: template, name and
// description, who can see it and how people join. Smart defaults do
// the work (members-only visibility, template channels and rules), one
// primary action (Create group), and nothing the user typed is lost
// when validation or the request fails.
//
// Honest scope: the API saves name, description, category and public
// or private today. Template channels, starter rules and join mode are
// preview settings and are labelled as not saved yet.
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiError } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import {
  GROUP_TEMPLATES,
  type GroupTemplate,
  type GroupVisibility,
  type GroupJoinMode,
} from "../../../lib/demo-groups";
import { ChannelKindIcon } from "../../../components/ChannelRow";
import { IconCheck } from "../../../components/icons";

const VISIBILITIES: { key: GroupVisibility; label: string; note: string }[] = [
  {
    key: "members-only",
    label: "Members-only",
    note: "Anyone can find the group, but only members can see posts. Recommended.",
  },
  {
    key: "public",
    label: "Public",
    note: "Anyone can find the group, and anyone can see its posts.",
  },
  {
    key: "hidden",
    label: "Hidden",
    note: "Only reachable by invite link. It does not appear in search or the directory.",
  },
];

const JOIN_MODES: { key: GroupJoinMode; label: string; note: string }[] = [
  { key: "open", label: "Open", note: "Anyone can join right away, after accepting the rules." },
  { key: "request", label: "Request to join", note: "People ask, an admin approves them." },
  { key: "invite", label: "Invite link", note: "Only people with the link can join." },
];

function StepHeading({
  step,
  title,
  note,
}: {
  step: number;
  title: string;
  note: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vk-violet text-[13px] font-bold text-white"
      >
        {step}
      </span>
      <div>
        <h2 className="text-base font-semibold leading-7 text-vk-text dark:text-vk-dark-text">
          {title}
        </h2>
        <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          {note}
        </p>
      </div>
    </div>
  );
}

export default function NewGroupPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [template, setTemplate] = useState<GroupTemplate>(GROUP_TEMPLATES[1]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<GroupVisibility>("members-only");
  const [joinMode, setJoinMode] = useState<GroupJoinMode>(template.joinMode);
  // Once the user picks visibility or join mode themselves, changing
  // template must not silently overwrite that choice.
  const [visibilityTouched, setVisibilityTouched] = useState(false);
  const [joinTouched, setJoinTouched] = useState(false);
  const [nameError, setNameError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  const pickTemplate = (t: GroupTemplate) => {
    setTemplate(t);
    if (!joinTouched) setJoinMode(t.joinMode);
    if (!visibilityTouched) setVisibility(t.visibility);
  };

  const validateName = (): boolean => {
    if (name.trim().length < 3) {
      setNameError("Give the group a name with at least 3 characters.");
      return false;
    }
    setNameError("");
    return true;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || busy) return;
    if (!validateName()) {
      nameRef.current?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const group = await api.createGroup(token, {
        name: name.trim(),
        description: description.trim() || undefined,
        tag: template.category,
        // The API stores public or private today; members-only and
        // hidden are both private to it.
        visibility: visibility === "public" ? "public" : "private",
      });
      router.push(`/groups/${group.slug}`);
    } catch (err) {
      // Input stays exactly as typed so the user can fix and retry.
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not create the group. Your details are still here, try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading…
      </p>
    );
  }

  const visibilityLabel =
    VISIBILITIES.find((v) => v.key === visibility)?.label ?? visibility;
  const joinLabel = JOIN_MODES.find((j) => j.key === joinMode)?.label ?? joinMode;

  const radioCard = (checked: boolean) =>
    `flex min-h-11 cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-3 transition-colors ${
      checked
        ? "border-vk-violet bg-vk-violet/5 dark:bg-vk-violet/10"
        : "border-vk-border hover:bg-vk-card-alt dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
    }`;

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
        Create a group
      </h1>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Three short steps. Defaults are already set, so you can change
        only what matters.
      </p>

      <form onSubmit={(e) => void submit(e)} noValidate className="mt-5 space-y-4">
        <section className="dx-card p-4 sm:p-6">
          <StepHeading
            step={1}
            title="Start from a template"
            note="A group never starts empty. The template sets up starter channels and rules."
          />
          <fieldset className="mt-4">
            <legend className="sr-only">Template</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {GROUP_TEMPLATES.map((t) => {
                const active = template.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => pickTemplate(t)}
                    aria-pressed={active}
                    className={`min-h-11 rounded-[10px] border p-4 text-left transition-colors ${
                      active
                        ? "border-vk-violet bg-vk-violet/5 dark:bg-vk-violet/10"
                        : "border-vk-border hover:bg-vk-card-alt dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {t.name}
                      {active && <IconCheck className="h-4 w-4 shrink-0 text-vk-violet" />}
                    </span>
                    <span className="mt-0.5 block text-[13px] font-medium text-vk-violet">
                      {t.tagline}
                    </span>
                    <span className="mt-2 block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                      {t.description}
                    </span>
                    <span className="mt-2 block text-xs text-vk-text-alt2 dark:text-vk-dark-muted">
                      {t.channels.length} channels · {t.rules.length} starter rules
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="mt-4 rounded-[10px] bg-vk-card-alt px-4 py-3 dark:bg-vk-dark-alt">
            <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              {template.name} opens with these channels
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {template.channels.map((c) => (
                <li
                  key={c.name}
                  title={c.description}
                  className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-vk-text-alt dark:bg-vk-dark-card dark:text-vk-dark-muted"
                >
                  <ChannelKindIcon kind={c.kind} className="h-3.5 w-3.5" />
                  {c.name}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Starter rules: {template.rules.join(" · ")}
            </p>
          </div>
        </section>

        <section className="dx-card p-4 sm:p-6">
          <StepHeading
            step={2}
            title="Name your group"
            note="People should know what the group is about from the name and one line."
          />
          <div className="mt-4">
            <label htmlFor="group-name" className="dx-label">
              Name
            </label>
            <input
              ref={nameRef}
              id="group-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError("");
              }}
              onBlur={() => {
                if (name.trim()) validateName();
              }}
              maxLength={100}
              placeholder="Photography"
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? "group-name-error" : undefined}
              className="dx-input"
            />
            {nameError && (
              <p id="group-name-error" role="alert" className="mt-1.5 text-sm font-medium text-vk-error">
                {nameError}
              </p>
            )}
          </div>
          <div className="mt-4">
            <label htmlFor="group-desc" className="dx-label">
              Description <span className="font-normal text-vk-text-alt dark:text-vk-dark-muted">(optional)</span>
            </label>
            <textarea
              id="group-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="What is this group about, and who is it for?"
              className="dx-input resize-none"
            />
          </div>
        </section>

        <section className="dx-card p-4 sm:p-6">
          <StepHeading
            step={3}
            title="Who can see it, and how people join"
            note="Groups are never public by default. Members-only is the starting point."
          />
          <fieldset className="mt-4">
            <legend className="dx-label">Visibility</legend>
            <div className="space-y-2">
              {VISIBILITIES.map((v) => (
                <label key={v.key} className={radioCard(visibility === v.key)}>
                  <input
                    type="radio"
                    name="visibility"
                    value={v.key}
                    checked={visibility === v.key}
                    onChange={() => {
                      setVisibility(v.key);
                      setVisibilityTouched(true);
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#615dfa]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {v.label}
                    </span>
                    <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                      {v.note}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="mt-5">
            <legend className="dx-label">How do people join?</legend>
            <div className="space-y-2">
              {JOIN_MODES.map((j) => (
                <label key={j.key} className={radioCard(joinMode === j.key)}>
                  <input
                    type="radio"
                    name="join-mode"
                    value={j.key}
                    checked={joinMode === j.key}
                    onChange={() => {
                      setJoinMode(j.key);
                      setJoinTouched(true);
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#615dfa]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {j.label}
                    </span>
                    <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                      {j.note}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="mt-3 text-[13px] leading-5 text-vk-text-alt2 dark:text-vk-dark-muted">
            Preview only for now: template channels, starter rules and join
            mode are not saved yet. Name, description, category and
            visibility are saved.
          </p>
        </section>

        {error && (
          <p
            role="alert"
            className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
          >
            {error}
          </p>
        )}

        <div className="dx-card flex flex-wrap items-center gap-3 p-4 sm:p-5">
          <p className="min-w-0 flex-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <span className="font-semibold text-vk-text dark:text-vk-dark-text">
              {name.trim() || "Your group"}
            </span>{" "}
            · {template.name} · {visibilityLabel} · {joinLabel}
          </p>
          <Link href="/groups" className="dx-btn dx-btn-secondary">
            Cancel
          </Link>
          <button type="submit" disabled={busy} className="dx-btn dx-btn-primary">
            {busy ? "Creating…" : "Create group"}
          </button>
        </div>
      </form>
    </div>
  );
}
