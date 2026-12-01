// Demo register page — the static-export variant of
// app/register/page.tsx. No server actions, no cookies(): the export
// build cannot have any of those, so this page renders the client-side
// demo form instead. The build script swaps this file in over page.tsx
// for the demo build only; the normal build is untouched.
import { Suspense } from "react";
import { DemoRegisterForm } from "../../components/AuthForms";
import { LandingShell } from "../../components/LandingShell";

export default function DemoRegisterPage() {
  return (
    <LandingShell active="register">
      <Suspense>
        <DemoRegisterForm />
      </Suspense>
    </LandingShell>
  );
}
