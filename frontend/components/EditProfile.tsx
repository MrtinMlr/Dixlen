"use client";

// Real Edit profile: avatar upload with preview, display name and
// bio, saved through POST /me/avatar and PATCH /me. The stored real
// user is updated too (posts-api), so a reload keeps the new
// profile. Username is shown but not editable: the backend has no
// rename endpoint, and the sheet says so instead of faking one.

import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import {
  MAX_BIO_CHARS,
  deleteAvatar,
  getStoredRealProfile,
  humanDeleteError,
  patchMe,
  uploadAvatar,
  type RealProfile,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import { IconCamera, IconX } from "./icons";

export function EditProfile({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (profile: RealProfile) => void;
}) {
  const { realUser } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmingRemovePhoto, setConfirmingRemovePhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [photoNotice, setPhotoNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const stored = getStoredRealProfile();
    setDisplayName(stored?.display_name ?? realUser?.display_name ?? "");
    setUsername(realUser?.username ?? "");
    setBio(stored?.bio ?? "");
    setAvatarUrl(stored?.avatar_url ?? null);
    setAvatarFile(null);
    setPreviewUrl(null);
    setError("");
    setConfirmingRemovePhoto(false);
    setPhotoNotice("");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
    // Seed once per open; realUser identity changes must not wipe edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const panelRef = useOverlayFocus(open, onClose);
  const drag = useDraggableSheet(onClose);

  if (!open) return null;

  const chooseAvatar = (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Your profile photo must be an image.");
      return;
    }
    // No size rejection here: the upload path downscales and
    // compresses the photo first (lib/image-compress.ts), so a
    // large phone photo still succeeds.
    setAvatarFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const removePhoto = async () => {
    if (removingPhoto) return;
    // A not-yet-saved preview is simply discarded.
    if (previewUrl && !avatarUrl) {
      setAvatarFile(null);
      setPreviewUrl(null);
      setConfirmingRemovePhoto(false);
      return;
    }
    setRemovingPhoto(true);
    setError("");
    try {
      const profile = await deleteAvatar();
      setAvatarUrl(null);
      setAvatarFile(null);
      setPreviewUrl(null);
      setConfirmingRemovePhoto(false);
      setPhotoNotice("Profile photo removed.");
      if (profile) onSaved?.(profile);
      else {
        const stored = getStoredRealProfile();
        if (stored) onSaved?.(stored);
      }
    } catch (err) {
      setError(humanDeleteError(err, "profile photo"));
    } finally {
      setRemovingPhoto(false);
    }
  };

  const save = async () => {
    if (!realUser || saving) return;
    const name = displayName.trim();
    if (!name || name.length > 50) {
      setError("Display name must be 1 to 50 characters.");
      return;
    }
    if (bio.length > MAX_BIO_CHARS) {
      setError(`Bio must be at most ${MAX_BIO_CHARS} characters.`);
      return;
    }
    setError("");
    setSaving(true);
    try {
      let profile: RealProfile | null = null;
      if (avatarFile) {
        const uploaded = await uploadAvatar(avatarFile);
        profile = uploaded.user;
        setAvatarUrl(uploaded.avatar_url);
        setAvatarFile(null);
        setPreviewUrl(null);
      }
      const stored = getStoredRealProfile();
      const nextUsername = username.trim().toLowerCase().replace(/^@/, "");
      if (nextUsername.length < 5 && nextUsername !== realUser.username) {
        setError("Usernames under 5 characters are premium and will be available to buy later.");
        setSaving(false);
        return;
      }
      if (
        !profile ||
        stored?.display_name !== name ||
        (stored?.bio ?? "") !== bio.trim() ||
        nextUsername !== realUser.username
      ) {
        profile = await patchMe({ display_name: name, bio: bio.trim(), username: nextUsername });
      }
      onSaved?.(profile);
      onClose();
    } catch (err) {
      setError(
        err instanceof RealApiError
          ? err.message
          : "Could not save your profile. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label="Edit profile">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/60"
      />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[92dvh] outline-none overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-5 sm:pt-3">
        <SheetHandle {...drag.handleProps} className="-mt-1 sm:hidden" />
        <div
          aria-hidden="true"
          className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-vk-border dark:bg-vk-dark-border sm:hidden"
        />
        <div className="flex items-center gap-1 pb-2">
          <span className="w-9 shrink-0" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 text-center text-base font-bold text-vk-text dark:text-vk-dark-text">
            Edit profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="dx-icon-btn -mr-2 shrink-0"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>

        {!realUser ? (
          <p className="mx-1 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm leading-6 text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
            Profile editing needs an account. Log in to edit your
            profile.
          </p>
        ) : (
          <div className="px-1 pb-1">
            <div className="flex flex-col items-center pt-1">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Change profile photo"
                className="relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="New profile photo preview"
                    className="h-[100px] w-[100px] rounded-full object-cover"
                  />
                ) : (
                  <Avatar
                    username={realUser.username}
                    displayName={displayName || realUser.display_name}
                    avatarUrl={avatarUrl}
                    size="lg"
                    ring={false}
                  />
                )}
                <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-vk-violet text-white ring-2 ring-white dark:ring-vk-dark-card">
                  <IconCamera className="h-4 w-4" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-2 min-h-11 px-3 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
              >
                {avatarUrl || previewUrl ? "Change profile photo" : "Add profile photo"}
              </button>
              {(avatarUrl || previewUrl) &&
                (confirmingRemovePhoto ? (
                  <span className="flex flex-wrap items-center justify-center gap-1">
                    <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      Remove profile photo?
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmingRemovePhoto(false)}
                      className="min-h-11 px-3 text-sm font-semibold text-vk-text-alt hover:underline dark:text-vk-dark-muted"
                    >
                      Keep it
                    </button>
                    <button
                      type="button"
                      disabled={removingPhoto}
                      onClick={() => void removePhoto()}
                      className="min-h-11 px-3 text-sm font-semibold text-vk-error dark:text-vk-error-light hover:underline disabled:opacity-50"
                    >
                      {removingPhoto ? "Removing…" : "Remove photo"}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingRemovePhoto(true)}
                    className="min-h-11 px-3 text-sm font-semibold text-vk-error dark:text-vk-error-light hover:underline"
                  >
                    Remove profile photo
                  </button>
                ))}
              {photoNotice && (
                <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  {photoNotice}
                </p>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Choose a profile photo"
                onChange={(e) => chooseAvatar(e.target.files?.[0])}
              />
            </div>

            <label htmlFor="edit-display-name" className="dx-label mt-2">
              Display name
            </label>
            <input
              id="edit-display-name"
              type="text"
              value={displayName}
              maxLength={50}
              autoComplete="name"
              disabled={saving}
              onChange={(e) => setDisplayName(e.target.value)}
              className="dx-input"
            />

            <label htmlFor="edit-username" className="dx-label mt-4">
              Username
            </label>
            <input
              id="edit-username"
              type="text"
              value={username}
              disabled={saving}
              autoCapitalize="none"
              autoComplete="username"
              onChange={(e) => setUsername(e.target.value)}
              aria-describedby="edit-username-hint"
              className="dx-input"
            />
            <p
              id="edit-username-hint"
              className="mt-1.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted"
            >
              You can change your username once every 15 days. Usernames under 5 characters are premium and will be available to buy later.
              {(realUser as any).next_username_change_at && (realUser as any).next_username_change_at > Date.now()
                ? ` Next change: ${new Date((realUser as any).next_username_change_at).toLocaleDateString()}.`
                : ""}
            </p>

            <label htmlFor="edit-bio" className="dx-label mt-4">
              Bio
            </label>
            <textarea
              id="edit-bio"
              value={bio}
              maxLength={MAX_BIO_CHARS}
              rows={3}
              disabled={saving}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell people a little about yourself"
              className="dx-input resize-none"
            />
            <p className="mt-1.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
              {bio.length} of {MAX_BIO_CHARS} characters
            </p>

            {error && (
              <p
                role="alert"
                className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40"
              >
                {error}
              </p>
            )}

            <div className="sticky bottom-0 -mx-1 mt-4 bg-white px-1 pb-1 pt-2 dark:bg-vk-dark-card">
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || !displayName.trim()}
                className="dx-btn dx-btn-primary min-h-12 w-full text-[15px]"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
