"use client";

// Your own profile, at a fixed route (the static export cannot
// prerender a page per real username). One profile system
// (Martin, 2026-12-19): the same best-of RealProfileView as
// everyone else, seeded instantly from cache/stored account so
// there is no 1-2s loading flash, then refreshed from the bundle.

import { useAuth } from "../../lib/auth";
import ProfileClient from "../u/[username]/ProfileClient";

export default function OwnProfilePage() {
  const { user, realUser } = useAuth();
  const username = realUser?.username ?? user?.username;
  if (!username) return null;
  return <ProfileClient key={username} username={username} />;
}
