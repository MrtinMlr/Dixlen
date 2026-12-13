// Messages: your real conversations only, from the backend
// (RealChat.tsx). There is no sample/demo inbox — an account with
// no conversations gets the honest empty state in RealMessagesList,
// and signed-out visitors are asked to sign in.
"use client";

import Link from "next/link";
import { useAuth } from "../../lib/auth";
import { loginHref } from "../../lib/login-href";
import { RealMessagesList } from "./RealChat";

export default function MessagesPage() {
  const { realUser, loading } = useAuth();

  if (loading) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  if (!realUser) {
    return (
      <div className="dx-card mx-auto max-w-md px-5 py-6 text-center">
        <h1 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Sign in to see your messages
        </h1>
        <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Your conversations are tied to your account. Sign in to read
          and reply.
        </p>
        <Link href={loginHref()} className="dx-btn dx-btn-primary mt-4">
          Go to sign in
        </Link>
      </div>
    );
  }

  return <RealMessagesList />;
}
