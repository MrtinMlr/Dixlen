"use client";

// Guest limitations banner. A guest session is a real but ephemeral
// account (backend migration 0026): no password, no recovery code,
// no two-factor, no account deletion, and it expires on its own.
// There is no guest-upgrade endpoint yet, so "Create account" starts
// a separate account -- the banner says plainly that guest posts and
// follows do not move over, instead of promising a conversion that
// does not exist. Dismissal lasts for this tab session only.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { realApi } from "../lib/real-api";
import { IconInfoCircle, IconX } from "./icons";

const DISMISS_KEY = "dixlen:guest-banner-dismissed";

export function GuestBanner({ className = "" }: { className?: string }) {
  const { realUser } = useAuth();
  const [dismissed, setDismissed] = useState(true);
  const [open,setOpen]=useState(false); const [username,setUsername]=useState(''); const [password,setPassword]=useState(''); const [msg,setMsg]=useState('');

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (!realUser?.is_guest || dismissed) return null;

  const expires = realUser.guest_expires_at
    ? new Date(realUser.guest_expires_at)
    : null;
  const expiryText =
    expires && !Number.isNaN(expires.getTime())
      ? ` It expires on ${expires.toLocaleDateString(undefined, {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}.`
      : " It expires on its own.";

  return (
    <section
      aria-label="Guest account limitations"
      className={`relative rounded-2xl border border-vk-violet/25 bg-vk-violet-soft px-4 py-3 pr-12 dark:border-vk-violet/40 dark:bg-vk-violet/15 ${className}`}
    >
      <div className="flex items-start gap-3">
        <IconInfoCircle className="mt-0.5 h-5 w-5 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            You are exploring as a guest
          </h2>
          <p className="mt-0.5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            This guest account has no password, recovery code or
            two-factor sign-in, and it cannot be deleted or recovered
            if you sign out.{expiryText} Upgrade this guest account to keep your posts and follows.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button onClick={()=>setOpen(!open)} className="dx-btn dx-btn-primary min-h-11 px-4">Upgrade account</button>
            <Link
              href="/login"
              className="dx-btn dx-btn-secondary min-h-11 px-4"
            >
              Log in
            </Link>
          </div>
          {open && <form className="mt-3 flex flex-wrap gap-2" onSubmit={async e=>{e.preventDefault();try{const r:any=await realApi('/me/upgrade-guest',{method:'POST',body:{username,password}});setMsg(`Upgraded. Save your recovery code: ${r.recovery_code}`);}catch(err:any){setMsg(err.message||'Upgrade failed');}}}>
            <input required value={username} onChange={e=>setUsername(e.target.value)} placeholder="Username" className="rounded-lg border px-3 py-2 text-black"/>
            <input required type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Password (8+)" className="rounded-lg border px-3 py-2 text-black"/>
            <button className="dx-btn dx-btn-primary min-h-11 px-4">Save</button>
          </form>}
          {msg && <p className="mt-2 text-sm font-semibold">{msg}</p>}
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss guest notice for this session"
        onClick={() => {
          setDismissed(true);
          try {
            window.sessionStorage.setItem(DISMISS_KEY, "1");
          } catch {
            /* dismissal still applies to this render */
          }
        }}
        className="dx-icon-btn absolute right-1 top-1"
      >
        <IconX className="h-4 w-4" />
      </button>
    </section>
  );
}
