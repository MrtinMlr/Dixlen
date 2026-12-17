"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { listRealPosts, type RealPost } from "../../lib/posts-api";
import { postHref } from "../../lib/profile-link";
export default function WatchPage(){
 const [posts,setPosts]=useState<RealPost[]>([]); const [err,setErr]=useState("");
 useEffect(()=>{listRealPosts({limit:30}).then(p=>setPosts(p.filter(x=>x.kind==="reel"))).catch(()=>setErr("Videos could not be loaded."));},[]);
 return <main className="mx-auto w-full max-w-5xl px-1 py-4">
  <h1 className="text-2xl font-black">Watch</h1>
  <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">Long video and live will live here. Live is not connected yet — no fake streams.</p>
  <section className="mt-4 rounded-3xl bg-vk-highlight p-4 dark:bg-vk-dark-alt"><h2 className="font-bold">Live</h2><p className="text-sm">Not connected yet. When live opens, live rooms appear above videos here.</p></section>
  {err&&<p role="alert" className="mt-4 text-sm font-semibold">{err}</p>}
  <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
   {posts.map(p=><Link key={p.id} href={postHref(p.id)} className="overflow-hidden rounded-3xl bg-vk-highlight dark:bg-vk-dark-alt">
     {p.media_url?<video src={p.media_url} poster={p.poster_url??undefined} muted playsInline preload="metadata" className="aspect-video w-full object-cover"/>:<div className="aspect-video"/>}
     <div className="p-3"><p className="line-clamp-2 text-sm font-bold">{p.caption||"Untitled video"}</p><p className="text-xs text-vk-text-alt">@{p.author.username} · {p.view_count??0} views</p></div></Link>)}
  </div>
  {!err&&posts.length===0&&<p className="py-10 text-center text-sm">No videos yet. Publish a reel and it appears here too.</p>}
 </main>;
}
