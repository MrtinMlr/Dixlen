"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiError } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";

export default function NewGroupPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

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
        visibility,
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
        A group is a home for one interest: its own feed, members, and
        conversation.
      </p>

      <form
        onSubmit={(e) => void submit(e)}
        className="mt-6 space-y-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card"
      >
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
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-vk-border px-4 py-3 dark:border-vk-dark-border">
              <input
                type="radio"
                name="visibility"
                value="public"
                checked={visibility === "public"}
                onChange={() => setVisibility("public")}
                className="mt-1 accent-[#615dfa]"
              />
              <span>
                <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  Public
                </span>
                <span className="block text-xs font-medium text-vk-text-alt">
                  Anyone can find the group and join.
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-vk-border px-4 py-3 dark:border-vk-dark-border">
              <input
                type="radio"
                name="visibility"
                value="private"
                checked={visibility === "private"}
                onChange={() => setVisibility("private")}
                className="mt-1 accent-[#615dfa]"
              />
              <span>
                <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  Private
                </span>
                <span className="block text-xs font-medium text-vk-text-alt">
                  Only members can see posts.
                </span>
              </span>
            </label>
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
