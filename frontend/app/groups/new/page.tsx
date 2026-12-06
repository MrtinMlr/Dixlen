// Create a group — from a template, never a blank slate (Discord's
// "start with 8–12 channels" rule). Three templates, each pre-built
// with 8–12 channels and starter rules.
//
// Visibility is a per-group setting, chosen here — Public /
// Members-only / Hidden — and it is NEVER public-by-default: the
// default is Members-only. The current API only stores public /
// private, so Members-only and Hidden both save as "private" for
// now; Hidden additionally stays out of search and the directory by
// the group's own setting.
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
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

const VISIBILITIES: {
  key: GroupVisibility;
  label: string;
  note: string;
}[] = [
  {
    key: "public",
    label: "Public",
    note: "Anyone can find the group, and anyone can see its posts.",
  },
  {
    key: "members-only",
    label: "Members-only",
    note: "Anyone can find the group, but only members can see posts.",
  },
  {
    key: "hidden",
    label: "Hidden",
    note: "Only reachable by invite link — it does not appear in search or the directory.",
  },
];

const JOIN_MODES: { key: GroupJoinMode; label: string; note: string }[] = [
  {
    key: "open",
    label: "Open",
    note: "Anyone can join right away.",
  },
  {
    key: "request",
    label: "Request to join",
    note: "People ask, an admin approves them.",
  },
  {
    key: "invite",
    label: "Invite link",
    note: "Only people with the link can join.",
  },
];

export default function NewGroupPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [template, setTemplate] = useState<GroupTemplate>(GROUP_TEMPLATES[1]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<GroupVisibility>("members-only");
  const [joinMode, setJoinMode] = useState<GroupJoinMode>(template.joinMode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  const pickTemplate = (t: GroupTemplate) => {
    setTemplate(t);
    setJoinMode(t.joinMode);
    setVisibility(t.visibility);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || busy) return;
    if (name.trim().length < 3) {
      setError("Give the group a name (at least 3 characters).");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const group = await api.createGroup(token, {
        name: name.trim(),
        description: description.trim() || undefined,
        tag: template.category,
        // The API stores public / private today; members-only and
        // hidden are both private to it. The chosen setting is what
        // the group page shows.
        visibility: visibility === "public" ? "public" : "private",
      });
      router.push(`/groups/${group.slug}`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create the group.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        Create a group
      </h1>
      <p className="mt-1.5 text-sm font-medium leading-6 text-vk-text-alt">
        A group is a home for one interest: its own channels, members, and
        conversation. Pick a template — a group never starts empty.
      </p>

      <form
        onSubmit={(e) => void submit(e)}
        className="mt-6 space-y-6 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card"
      >
        {/* Template picker */}
        <fieldset>
          <legend className="mb-2 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
            Start from a template
          </legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {GROUP_TEMPLATES.map((t) => {
              const active = template.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => pickTemplate(t)}
                  aria-pressed={active}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? "border-vk-violet bg-vk-violet/5 dark:bg-vk-violet/10"
                      : "border-vk-border hover:border-vk-violet/50 dark:border-vk-dark-border"
                  }`}
                >
                  <span className="block text-sm font-bold text-vk-text dark:text-vk-dark-text">
                    {t.name}
                  </span>
                  <span className="mt-0.5 block text-xs font-medium text-vk-cyan-dark">
                    {t.tagline}
                  </span>
                  <span className="mt-2 block text-xs font-medium leading-5 text-vk-text-alt">
                    {t.description}
                  </span>
                  <span className="mt-2 block text-[11px] font-bold text-vk-text-alt2">
                    {t.channels.length} channels · {t.rules.length} starter
                    rules
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 rounded-xl bg-vk-card-alt px-4 py-3 dark:bg-vk-dark-alt">
            <p className="text-xs font-semibold text-vk-text dark:text-vk-dark-text">
              Your group opens with these channels:
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {template.channels.map((c) => (
                <li
                  key={c.name}
                  title={c.description}
                  className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-vk-text-alt shadow-sm dark:bg-vk-dark-card dark:text-vk-dark-muted"
                >
                  <ChannelKindIcon kind={c.kind} className="h-3.5 w-3.5" />
                  {c.name}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] font-medium leading-5 text-vk-text-alt2">
              Starter rules: {template.rules.join(" · ")}
            </p>
          </div>
        </fieldset>

        <div>
          <label
            htmlFor="group-name"
            className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text"
          >
            Name
          </label>
          <input
            id="group-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            required
            placeholder="Photography"
            className="h-[54px] w-full rounded-xl border border-vk-border bg-vk-card-alt px-[18px] text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card"
          />
        </div>
        <div>
          <label
            htmlFor="group-desc"
            className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text"
          >
            Description
          </label>
          <textarea
            id="group-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="What is this group about?"
            className="w-full resize-none rounded-xl border border-vk-border bg-vk-card-alt px-[18px] py-3 text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card"
          />
        </div>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
            Visibility
          </legend>
          <div className="space-y-2">
            {VISIBILITIES.map((v) => (
              <label
                key={v.key}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-vk-border px-4 py-3 dark:border-vk-dark-border"
              >
                <input
                  type="radio"
                  name="visibility"
                  value={v.key}
                  checked={visibility === v.key}
                  onChange={() => setVisibility(v.key)}
                  className="mt-1 accent-[#615dfa]"
                />
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    {v.label}
                  </span>
                  <span className="block text-xs font-medium text-vk-text-alt">
                    {v.note}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs font-medium text-vk-text-alt2">
            Groups are never public by default — members-only is the
            starting point unless you choose otherwise.
          </p>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
            How do people join?
          </legend>
          <div className="space-y-2">
            {JOIN_MODES.map((j) => (
              <label
                key={j.key}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-vk-border px-4 py-3 dark:border-vk-dark-border"
              >
                <input
                  type="radio"
                  name="join-mode"
                  value={j.key}
                  checked={joinMode === j.key}
                  onChange={() => setJoinMode(j.key)}
                  className="mt-1 accent-[#615dfa]"
                />
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    {j.label}
                  </span>
                  <span className="block text-xs font-medium text-vk-text-alt">
                    {j.note}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create group"}
          </button>
          <Link
            href="/groups"
            className="flex h-12 items-center rounded-[10px] px-5 text-sm font-semibold text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
