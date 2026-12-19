#!/usr/bin/env node
// Generates platform tokens from design/tokens.json. Edit tokens.json only.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const raw = readFileSync(join(root, "design/tokens.json"), "utf8");
const t = JSON.parse(raw);
const hash = createHash("sha256").update(raw).digest("hex").slice(0, 12);
const args = new Set(process.argv.slice(2));
const target = process.argv.find((a) => a.startsWith("--target="))?.split("=")[1] || "all";
const check = args.has("--check");
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/Ms$/, "-ms");
const pascal = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cssVars = (obj, prefix) => Object.entries(obj).map(([k, v]) => `  --dixlen-${prefix}-${kebab(k)}: ${typeof v === "number" && !["leadingTight","leadingSnug","leadingBody","weightRegular","weightMedium","weightSemibold","weightBold","sheetSnapHalf","sheetSnapFull","exploreColumns","exploreAspectRatio","storyPreviousZone","quickShareScale","iconStroke"].includes(k) ? (k.endsWith("Ms") ? `${v}ms` : `${v}px`) : v};`).join("\n");

function css() {
  return `/* GENERATED from design/tokens.json (${hash}). Do not edit. */\n:root {\n${cssVars(t.color.light, "color")}\n${cssVars(t.typography, "type")}\n${cssVars(t.spacing, "space")}\n${cssVars(t.radius, "radius")}\n${cssVars(t.motion, "motion")}\n${cssVars(t.component, "component")}\n  --dixlen-story-ring: linear-gradient(135deg, ${t.color.storyRing.join(", ")});\n  --dixlen-cover-gradient: linear-gradient(135deg, ${t.color.coverGradient.join(", ")});\n}\n.dark {\n${cssVars(t.color.dark, "color")}\n}\n`;
}

function kotlinColor(hex) {
  return `Color(0xFF${hex.slice(1).toUpperCase()})`;
}
function kotlin() {
  const colors = (name, obj) => `    object ${name} : Palette {\n${Object.entries(obj).map(([k, v]) => `        override val ${pascal(k)} = ${kotlinColor(v)}`).join("\n")}\n    }`;
  const nums = (name, obj, suffix) => `    object ${name} {\n${Object.entries(obj).filter(([, v]) => typeof v === "number").map(([k, v]) => `        val ${/^\d+$/.test(k) ? `S${k}` : pascal(k)} = ${v}${suffix}`).join("\n")}\n    }`;
  const type = Object.fromEntries(Object.entries(t.typography).filter(([k]) => !["fontFamily","leadingTight","leadingSnug","leadingBody","weightRegular","weightMedium","weightSemibold","weightBold"].includes(k)));
  const componentDp = Object.fromEntries(Object.entries(t.component).filter(([k]) => !["iconStroke","sheetSnapHalf","sheetSnapFull","exploreColumns","exploreAspectRatio","storyPreviousZone","quickShareScale"].includes(k)));
  const palette = `    interface Palette {\n${Object.keys(t.color.light).map((k) => `        val ${pascal(k)}: Color`).join("\n")}\n    }`;
  return `package com.dixlen.android\n\n// GENERATED from design/tokens.json (${hash}). Do not edit.\nimport androidx.compose.ui.graphics.Color\nimport androidx.compose.ui.unit.dp\nimport androidx.compose.ui.unit.sp\n\nobject DesignTokens {\n${palette}\n${colors("Light", t.color.light)}\n${colors("Dark", t.color.dark)}\n    val StoryRing = listOf(${t.color.storyRing.map(kotlinColor).join(", ")})\n    val CoverGradient = listOf(${t.color.coverGradient.map(kotlinColor).join(", ")})\n${nums("Type", type, ".sp")}\n${nums("Spacing", t.spacing, ".dp")}\n${nums("Radius", t.radius, ".dp")}\n    object Motion {\n${Object.entries(t.motion).map(([k, v]) => `        const val ${pascal(k)} = ${v}`).join("\n")}\n    }\n${nums("Component", componentDp, ".dp")}\n    object ComponentValue {\n        const val IconStroke = ${t.component.iconStroke}f\n        const val SheetSnapHalf = ${t.component.sheetSnapHalf}f\n        const val SheetSnapFull = ${t.component.sheetSnapFull}f\n        const val ExploreColumns = ${t.component.exploreColumns}\n        const val ExploreAspectRatio = ${t.component.exploreAspectRatio}f\n        const val StoryPreviousZone = ${t.component.storyPreviousZone}f\n        const val QuickShareScale = ${t.component.quickShareScale}f\n    }\n}\n`;
}

const outputs = [];
if (target === "all" || target === "web") outputs.push([existsSync(join(root, "frontend")) ? "frontend/app/design-tokens.css" : "design/design-tokens.css", css()]);
if (target === "all" || target === "android") outputs.push([existsSync(join(root, "app")) ? "app/src/main/java/com/dixlen/android/DesignTokens.kt" : "design/DesignTokens.kt", kotlin()]);
let stale = false;
for (const [rel, content] of outputs) {
  const path = join(root, rel);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) { console.error(`stale: ${rel}`); stale = true; }
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`generated ${rel}`);
  }
}
if (stale) process.exit(1);
