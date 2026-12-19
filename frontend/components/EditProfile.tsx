"use client";
// Edit profile (Martin, 2026-12-19): Instagram-style full page —
// one profile photo (no extra avatar feature), Name, Username,
// Pronouns, Bio, Links, Banners (profile cover), Gender,
// AI-generated label and professional switch. All real backend
// state (PATCH /me, migration 0035). Photo/banner use the in-app
// media picker + crop editor.
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import {
  MAX_BIO_CHARS, deleteAvatar, getPublicProfile, getStoredRealProfile,
  humanDeleteError, patchMe, uploadAvatar, uploadMedia, type RealProfile,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";
import { Avatar } from "./Avatar";
import { ImageEditorSheet, MediaPickerSheet } from "./MediaPicker";
import { IconCamera, IconChevronLeft, IconGallery, IconX } from "./icons";

const GENDERS = [
  { value: "", label: "Prefer not to say" },
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "nonbinary", label: "Non-binary" },
  { value: "custom", label: "Custom" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];
const fieldInput = "w-full bg-transparent text-base font-medium text-vk-text outline-none placeholder:font-normal placeholder:text-vk-text-alt2 disabled:opacity-50 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <label className="block rounded-2xl border border-vk-border px-4 py-2.5 focus-within:border-vk-violet dark:border-vk-dark-border">
        <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{label}</span>
        {children}
      </label>
      {hint && <p className="mt-1.5 px-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">{hint}</p>}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (n: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${checked ? "bg-vk-violet" : "bg-black/20 dark:bg-white/25"}`}>
      <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? "left-[24px]" : "left-1"}`} />
    </button>
  );
}

export function EditProfile({ open, onClose, onSaved }: {
  open: boolean; onClose: () => void; onSaved?: (profile: RealProfile) => void;
}) {
  const { realUser } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [pronouns, setPronouns] = useState("");
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<string[]>([]);
  const [gender, setGender] = useState("");
  const [aiLabel, setAiLabel] = useState(false);
  const [professional, setProfessional] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [avatarPicker, setAvatarPicker] = useState(false);
  const [bannerPicker, setBannerPicker] = useState(false);
  const [cameraFile, setCameraFile] = useState<File | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const touchedRef = useRef(new Set<string>());
  const touch = (k: string) => touchedRef.current.add(k);

  useEffect(() => {
    if (!open) return;
    touchedRef.current = new Set();
    const stored = getStoredRealProfile();
    setDisplayName(stored?.display_name ?? realUser?.display_name ?? "");
    setUsername(realUser?.username ?? "");
    setPronouns(stored?.pronouns ?? "");
    setBio(stored?.bio ?? "");
    setLinks(stored?.bio_links ?? []);
    setGender(stored?.gender ?? "");
    setAiLabel(Boolean(stored?.ai_generated_label));
    setProfessional(Boolean(stored?.is_professional));
    setAvatarUrl(stored?.avatar_url ?? null);
    setCoverUrl(stored?.cover_url ?? null);
    setAvatarFile(null); setPreviewUrl(null);
    setCoverFile(null); setCoverPreviewUrl(null); setRemoveCover(false);
    setError(""); setNotice(""); setPhotoSheet(false); setConfirmRemove(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (realUser?.username) {
      getPublicProfile(realUser.username).then((p) => {
        const t = touchedRef.current;
        if (!t.has("displayName")) setDisplayName(p.display_name ?? "");
        if (!t.has("pronouns")) setPronouns(p.pronouns ?? "");
        if (!t.has("bio")) setBio(p.bio ?? "");
        if (!t.has("links")) setLinks(p.bio_links ?? []);
        if (!t.has("gender")) setGender(p.gender ?? "");
        if (!t.has("aiLabel")) setAiLabel(Boolean(p.ai_generated_label));
        if (!t.has("professional")) setProfessional(Boolean(p.is_professional));
        if (!t.has("avatar")) setAvatarUrl(p.avatar_url ?? null);
        if (!t.has("cover")) setCoverUrl(p.cover_url ?? null);
      }).catch(() => undefined);
    }
    return () => { document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => () => { if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl); }, [coverPreviewUrl]);

  if (!open) return null;

  const chooseAvatar = (file: File) => {
    touch("avatar"); setAvatarFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setAvatarPicker(false); setPhotoSheet(false); setCameraFile(null);
  };
  const chooseCover = (file: File) => {
    touch("cover"); setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
    setRemoveCover(false); setBannerPicker(false);
  };
  const removePhoto = async () => {
    if (removing) return;
    if (previewUrl && !avatarUrl) {
      setAvatarFile(null); setPreviewUrl(null);
      setConfirmRemove(false); setPhotoSheet(false); return;
    }
    setRemoving(true); setError("");
    try {
      const profile = await deleteAvatar();
      setAvatarUrl(null); setAvatarFile(null); setPreviewUrl(null);
      setConfirmRemove(false); setPhotoSheet(false);
      setNotice("Profile photo removed.");
      if (profile) onSaved?.(profile);
    } catch (err) { setError(humanDeleteError(err, "profile photo")); }
    finally { setRemoving(false); }
  };

  const save = async () => {
    if (!realUser || saving) return;
    const name = displayName.trim();
    if (!name || name.length > 50) { setError("Name must be 1 to 50 characters."); return; }
    if (bio.length > MAX_BIO_CHARS) { setError(`Bio must be at most ${MAX_BIO_CHARS} characters.`); return; }
    const nextUsername = username.trim().toLowerCase().replace(/^@/, "");
    if (nextUsername.length < 5 && nextUsername !== realUser.username) {
      setError("Usernames under 5 characters are premium and will be available to buy later."); return;
    }
    const cleanLinks: string[] = [];
    for (const raw of links) {
      const value = raw.trim(); if (!value) continue;
      const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
      let parsed: URL;
      try { parsed = new URL(withScheme); } catch { setError(`“${value}” is not a valid link.`); return; }
      if (parsed.protocol !== "https:") { setError("Profile links must start with https://"); return; }
      cleanLinks.push(parsed.toString());
    }
    if (cleanLinks.length > 5) { setError("You can add up to 5 links."); return; }
    setError(""); setSaving(true);
    try {
      if (avatarFile) {
        const uploaded = await uploadAvatar(avatarFile);
        setAvatarUrl(uploaded.avatar_url); setAvatarFile(null); setPreviewUrl(null);
      }
      let coverKey: string | null | undefined;
      if (coverFile) coverKey = (await uploadMedia(coverFile)).key;
      else if (removeCover) coverKey = null;
      const profile = await patchMe({
        display_name: name, username: nextUsername, pronouns: pronouns.trim(),
        bio: bio.trim(), bio_links: cleanLinks, gender,
        ai_generated_label: aiLabel, is_professional: professional,
        ...(coverKey !== undefined ? { cover_key: coverKey } : {}),
      });
      setCoverUrl(profile.cover_url ?? null);
      setCoverFile(null); setCoverPreviewUrl(null); setRemoveCover(false);
      onSaved?.(profile); onClose();
    } catch (err) {
      setError(err instanceof RealApiError ? err.message : "Could not save your profile. Try again.");
    } finally { setSaving(false); }
  };

  const shownCover = coverPreviewUrl ?? (removeCover ? null : coverUrl);
  const linkCount = links.filter((l) => l.trim()).length;
  const nextChange = (realUser as { next_username_change_at?: number } | null)?.next_username_change_at;

  return (
    <div className="fixed inset-0 z-[90] bg-white dark:bg-vk-dark-bg" role="dialog" aria-modal="true" aria-label="Edit profile">
      <div className="mx-auto flex h-full w-full max-w-[560px] flex-col">
        <div className="flex items-center gap-1 px-2 pb-1 pt-[calc(0.5rem+env(safe-area-inset-top))]">
          <button type="button" onClick={onClose} aria-label="Back" className="dx-icon-btn shrink-0">
            <IconChevronLeft className="h-6 w-6" />
          </button>
          <h2 className="min-w-0 flex-1 text-lg font-bold text-vk-text dark:text-vk-dark-text">Edit profile</h2>
          <button type="button" disabled={saving || !displayName.trim()} onClick={() => void save()}
            className="min-h-11 shrink-0 rounded-full px-4 text-[15px] font-bold text-vk-violet-ink disabled:opacity-40 dark:text-vk-violet-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>

        {!realUser ? (
          <p className="mx-4 mt-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm leading-6 text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
            Profile editing needs an account. Log in to edit your profile.
          </p>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="flex flex-col items-center pt-3">
              <button type="button" onClick={() => setPhotoSheet(true)} aria-label="Edit profile picture"
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet">
                {previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local cropped preview
                  <img src={previewUrl} alt="New profile photo preview" className="h-[104px] w-[104px] rounded-full object-cover" />
                ) : (
                  <Avatar username={realUser.username} displayName={displayName || realUser.display_name}
                    avatarUrl={avatarUrl} size="lg" ring={false} />
                )}
              </button>
              <button type="button" onClick={() => setPhotoSheet(true)}
                className="mt-1 min-h-11 px-3 text-[15px] font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Edit picture
              </button>
              {notice && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{notice}</p>}
            </div>

            <Field label="Name">
              <input type="text" value={displayName} maxLength={50} autoComplete="name" disabled={saving}
                onChange={(e) => { touch("displayName"); setDisplayName(e.target.value); }}
                className={fieldInput} aria-label="Name" />
            </Field>
            <Field label="Username"
              hint={`You can change your username once every 15 days. Usernames under 5 characters are premium and will be available to buy later.${nextChange && nextChange > Date.now() ? ` Next change: ${new Date(nextChange).toLocaleDateString()}.` : ""}`}>
              <input type="text" value={username} disabled={saving} autoCapitalize="none" autoComplete="username"
                onChange={(e) => setUsername(e.target.value)} className={fieldInput} aria-label="Username" />
            </Field>
            <Field label="Pronouns">
              <input type="text" value={pronouns} maxLength={40} disabled={saving} placeholder="he/his"
                onChange={(e) => { touch("pronouns"); setPronouns(e.target.value); }}
                className={fieldInput} aria-label="Pronouns" />
            </Field>
            <Field label="Bio" hint={`${bio.length} of ${MAX_BIO_CHARS} characters`}>
              <textarea value={bio} maxLength={MAX_BIO_CHARS} rows={2} disabled={saving}
                onChange={(e) => { touch("bio"); setBio(e.target.value); }}
                placeholder="Tell people a little about yourself"
                className={`${fieldInput} resize-none font-semibold`} aria-label="Bio" />
            </Field>

            <div className="mt-5">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">Links</h3>
                <span className="text-sm tabular-nums text-vk-text-alt dark:text-vk-dark-muted">{linkCount}</span>
              </div>
              {links.map((link, i) => (
                <div key={i} className="mt-2 flex items-center gap-2">
                  <input type="url" value={link} disabled={saving} placeholder="https://example.com"
                    aria-label={`Link ${i + 1}`}
                    onChange={(e) => { touch("links"); setLinks((p) => p.map((l, j) => (j === i ? e.target.value : l))); }}
                    className="dx-input min-w-0 flex-1" />
                  <button type="button" aria-label={`Remove link ${i + 1}`}
                    onClick={() => { touch("links"); setLinks((p) => p.filter((_, j) => j !== i)); }}
                    className="dx-icon-btn shrink-0"><IconX className="h-5 w-5" /></button>
                </div>
              ))}
              {links.length < 5 && (
                <button type="button" disabled={saving}
                  onClick={() => { touch("links"); setLinks((p) => [...p, ""]); }}
                  className="mt-1 min-h-11 text-[15px] font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                  Add link
                </button>
              )}
            </div>

            <div className="mt-4 border-t border-vk-divider pt-2 dark:border-vk-dark-border">
              <button type="button" onClick={() => setBannerPicker(true)}
                className="flex min-h-14 w-full items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-vk-text dark:text-vk-dark-text">Banners</span>
                  <span className="block text-sm text-vk-text-alt dark:text-vk-dark-muted">Add a banner photo to your profile.</span>
                </span>
                {shownCover && (
                  // eslint-disable-next-line @next/next/no-img-element -- banner preview
                  <img src={shownCover} alt="" className="h-10 w-16 shrink-0 rounded-lg object-cover" />
                )}
                <span className="text-sm tabular-nums text-vk-text-alt dark:text-vk-dark-muted">{shownCover ? 1 : 0}</span>
              </button>
              {shownCover && (
                <button type="button"
                  onClick={() => { touch("cover"); setCoverFile(null); setCoverPreviewUrl(null); setRemoveCover(true); }}
                  className="min-h-11 text-[15px] font-semibold text-vk-error hover:underline dark:text-vk-error-light">
                  Remove banner
                </button>
              )}
            </div>

            <Field label="Gender">
              <select value={gender} disabled={saving}
                onChange={(e) => { touch("gender"); setGender(e.target.value); }}
                className={`${fieldInput} appearance-none`} aria-label="Gender">
                {GENDERS.map((g) => <option key={g.value || "empty"} value={g.value}>{g.label}</option>)}
              </select>
            </Field>

            <div className="mt-5 flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">AI-generated profile</h3>
                <p className="mt-0.5 text-sm leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  Add this label if your profile features an AI-generated person.
                </p>
              </div>
              <Switch checked={aiLabel} label="AI-generated profile label"
                onChange={(n) => { touch("aiLabel"); setAiLabel(n); }} />
            </div>
            <div className="mt-4 flex items-start gap-4 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                  {professional ? "Professional account" : "Switch to professional account"}
                </h3>
                <p className="mt-0.5 text-sm leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  Show a professional label on your profile.
                </p>
              </div>
              <Switch checked={professional} label="Professional account"
                onChange={(n) => { touch("professional"); setProfessional(n); }} />
            </div>

            {error && (
              <p role="alert" className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">{error}</p>
            )}
            <button type="button" onClick={() => void save()} disabled={saving || !displayName.trim()}
              className="dx-btn dx-btn-primary mt-6 min-h-12 w-full text-[15px]">
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </div>

      {photoSheet && (
        <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="Profile picture">
          <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => setPhotoSheet(false)}
            className="absolute inset-0 cursor-default bg-black/55" />
          <div className="dx-sheet-up absolute inset-x-0 bottom-0 rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 dark:bg-vk-dark-card sm:inset-x-auto sm:left-1/2 sm:w-full sm:max-w-[520px] sm:-translate-x-1/2">
            <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-vk-border dark:bg-vk-dark-border" />
            <div className="flex justify-center pb-2">
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- local preview
                <img src={previewUrl} alt="" className="h-16 w-16 rounded-full object-cover" />
              ) : (
                <Avatar username={realUser?.username ?? ""} displayName={displayName || realUser?.display_name}
                  avatarUrl={avatarUrl} size="md" ring={false} />
              )}
            </div>
            <button type="button" onClick={() => { setPhotoSheet(false); setAvatarPicker(true); }}
              className="flex min-h-14 w-full items-center gap-4 text-left text-base font-medium text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text">
              <IconGallery className="h-6 w-6 shrink-0" /> Choose from library
            </button>
            <button type="button" onClick={() => { setPhotoSheet(false); cameraRef.current?.click(); }}
              className="flex min-h-14 w-full items-center gap-4 text-left text-base font-medium text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text">
              <IconCamera className="h-6 w-6 shrink-0" /> Take photo
            </button>
            {(avatarUrl || previewUrl) && (confirmRemove ? (
              <div className="flex min-h-14 flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-vk-text dark:text-vk-dark-text">Remove current picture?</span>
                <button type="button" onClick={() => setConfirmRemove(false)}
                  className="min-h-11 px-3 font-semibold text-vk-text-alt hover:underline dark:text-vk-dark-muted">Keep it</button>
                <button type="button" disabled={removing} onClick={() => void removePhoto()}
                  className="min-h-11 px-3 font-semibold text-vk-error hover:underline disabled:opacity-50 dark:text-vk-error-light">
                  {removing ? "Removing…" : "Remove"}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmRemove(true)}
                className="flex min-h-14 w-full items-center gap-4 text-left text-base font-medium text-vk-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-error dark:text-vk-error-light">
                <IconX className="h-6 w-6 shrink-0" /> Remove current picture
              </button>
            ))}
            <p className="pt-2 text-sm leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Your profile picture is visible to everyone on and off Dixlen.
            </p>
          </div>
        </div>
      )}

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden
        aria-label="Take a profile photo"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setCameraFile(f); }} />
      <MediaPickerSheet open={avatarPicker} title="Choose profile photo" accept="image/*" editor
        aspects={[{ label: "1:1", value: 1 }]} initialAspect={1} circular confirmLabel="Next"
        onClose={() => setAvatarPicker(false)}
        onPick={(files) => files[0] && chooseAvatar(files[0])} />
      <MediaPickerSheet open={bannerPicker} title="Choose banner" accept="image/*" editor
        aspects={[{ label: "16:9", value: 16 / 9 }, { label: "3:1", value: 3 }, { label: "4:5", value: 4 / 5 }, { label: "1:1", value: 1 }]}
        initialAspect={16 / 9} confirmLabel="Next"
        onClose={() => setBannerPicker(false)}
        onPick={(files) => files[0] && chooseCover(files[0])} />
      {cameraFile && (
        <ImageEditorSheet file={cameraFile} title="Crop profile photo"
          aspects={[{ label: "1:1", value: 1 }]} initialAspect={1} circular
          onCancel={() => setCameraFile(null)} onDone={chooseAvatar} />
      )}
    </div>
  );
}
