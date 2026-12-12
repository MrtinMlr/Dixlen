"use client";

import { useEffect } from "react";
import { assetUrl } from "../lib/asset";

// Registers public/sw.js in production only (dev/HMR must never be
// served stale chunks). assetUrl() carries the /Dixlen basePath on
// GitHub Pages and is the identity at a domain root, so the worker
// URL and its scope are right in both deployments.
//
// Update flow: when a new worker is installed and waiting (and this
// page is already controlled by the old one), ask it to activate via
// SKIP_WAITING. Activation cleans old caches; the open tab is NOT
// force-reloaded — the next navigation gets the fresh shell.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    let cancelled = false;
    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register(
          assetUrl("/sw.js"),
          { scope: assetUrl("/") },
        );
        if (cancelled) return;

        const activateWaiting = () => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        };
        activateWaiting();
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed") activateWaiting();
          });
        });
        // Check for a newer worker on each load; the browser also
        // revalidates sw.js itself (served with no cache headers on
        // Pages, so this stays cheap).
        void registration.update().catch(() => {});
      } catch {
        // Registration failure (unsupported browser, file://, …) must
        // never break the app: Dixlen works fine without the worker.
      }
    };

    // Register after load so it never competes with first paint.
    if (document.readyState === "complete") {
      void register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
