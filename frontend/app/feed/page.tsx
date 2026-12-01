import { redirect } from "next/navigation";

// The feed moved back to / (login gate, 2026-12-01): /feed is kept as a
// redirect so older links do not break.
export default function FeedRedirect() {
  redirect("/");
}
