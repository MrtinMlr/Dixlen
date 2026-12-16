"use client";
import { useState, type ReactNode } from "react";
export default function FaqSearch({children}:{children:ReactNode}){
 const [q,setQ]=useState("");
 return <div>
  <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search help…" aria-label="Search help"
   className="mb-4 w-full rounded-xl border border-vk-border bg-transparent px-4 py-3 dark:border-vk-dark-border"
   ref={el=>{ if(!el) return; const root=el.parentElement; root?.querySelectorAll("section").forEach(s=>{ (s as HTMLElement).style.display = !q || s.textContent?.toLowerCase().includes(q.toLowerCase()) ? "" : "none"; }); }} />
  {children}
  {q && <p className="text-sm opacity-70">Filtering for “{q}”. No match? See Contact.</p>}
 </div>;
}
