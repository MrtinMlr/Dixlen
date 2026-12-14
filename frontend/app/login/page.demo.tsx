// Demo login page — the static-export variant of app/login/page.tsx.
// No server actions, no cookies(), no searchParams: the export build
// cannot have any of those, so this page renders the client-side demo
// form instead. The build script swaps this file in over page.tsx for
// the demo build only; the normal build is untouched.
import { Suspense } from "react";
import { DemoSignInForm } from "../../components/AuthForms";
import { LandingShell } from "../../components/LandingShell";

export default function DemoLoginPage() {
  return (
    <LandingShell active="login">
      <Suspense>
        <DemoSignInForm />
      </Suspense>
    </LandingShell>
  );
}
