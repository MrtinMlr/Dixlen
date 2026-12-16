"use client";
import { useEffect, useState } from "react";
import { PublicPage, PublicSection } from "../../components/PublicPage";
const API = process.env.NEXT_PUBLIC_API_URL || "https://dixlen-api.dixlen.workers.dev";
export default function StatusPage() {
  const [state, setState] = useState<"checking"|"ok"|"down">("checking");
  const [at, setAt] = useState("");
  useEffect(() => { fetch(`${API}/health`).then(r=>setState(r.ok?"ok":"down")).catch(()=>setState("down")).finally(()=>setAt(new Date().toLocaleTimeString())); }, []);
  return <PublicPage title="Status" intro="Live check from your browser. No historical uptime is published." current="/status">
    <PublicSection title="API"><p>{state==="checking"?"Checking…":state==="ok"?"Operational":"Unreachable from here"}{at?` · checked ${at}`:""}</p></PublicSection>
  </PublicPage>;
}
