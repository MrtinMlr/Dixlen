"use client";

// Real conversation thread. A static export cannot prerender real
// conversation ids (they are created at runtime on the backend), so
// the id travels in the query string and this one page serves every
// real thread.
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "../../../lib/auth";
import { loginHref } from "../../../lib/login-href";
import { RealThread } from "../RealChat";

function RealThreadPageInner() {
  const params = useSearchParams();
  const { realUser, loading } = useAuth();
  const id = params.get("id") ?? "";

  if (loading) {
    return <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">Loading…</p>;
  }
  if (!realUser) {
    return (
      <div className="dx-card mx-auto max-w-md px-5 py-6 text-center">
        <h1 className="text-base font-bold text-vk-text dark:text-vk-dark-text">Sign in with a real account</h1>
        <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          This is a real conversation. Sign in with your real account to
          open it.
        </p>
        <Link href={loginHref()} className="dx-btn dx-btn-primary mt-4">
          Go to sign in
        </Link>
      </div>
    );
  }
  if (!id) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        No conversation selected.{" "}
        <Link href="/messages" className="font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline">
          Back to messages
        </Link>
      </p>
    );
  }
  return (
    <RealThread
      id={id}
      username={params.get("u")}
      displayName={params.get("n")}
      kind={params.get("k")}
      title={params.get("t")}
    />
  );
}

export default function RealThreadPage() {
  return (
    <Suspense>
      <RealThreadPageInner />
    </Suspense>
  );
}
