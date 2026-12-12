// Voice-message recording for chat: MediaRecorder with the best
// container the browser offers (webm/opus on Chrome/Android,
// mp4/AAC on Safari), a hard duration cap, and honest errors for
// missing mic permission or unsupported browsers. Upload + send
// stay in the thread (existing /media path, kind:"voice").

export const MAX_VOICE_SECONDS = 300;

export function formatVoiceDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface VoiceRecording {
  file: File;
  durationSeconds: number;
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private mimeType = "";
  /** Resolves on stop; set by start(). */
  private done: Promise<VoiceRecording | null> | null = null;
  private settle: ((value: VoiceRecording | null) => void) | null = null;
  private cancelled = false;

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  elapsedSeconds(): number {
    return this.startedAt ? (Date.now() - this.startedAt) / 1000 : 0;
  }

  /**
   * Ask for the mic and start. Throws with a user-readable message
   * when permission is denied or recording is unsupported — the
   * caller shows it verbatim, nothing is faked.
   */
  async start(): Promise<void> {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      throw new Error("Voice recording is not supported in this browser.");
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      throw new Error(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone permission was denied. Allow microphone access in your browser settings to send voice messages."
          : name === "NotFoundError"
            ? "No microphone was found on this device."
            : "The microphone could not be started. Try again.",
      );
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    this.mimeType =
      candidates.find((c) => MediaRecorder.isTypeSupported(c)) ?? "";
    this.chunks = [];
    this.cancelled = false;
    this.recorder = new MediaRecorder(
      this.stream,
      this.mimeType ? { mimeType: this.mimeType } : undefined,
    );
    this.mimeType = this.recorder.mimeType || this.mimeType || "audio/webm";
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.done = new Promise((resolve) => {
      this.settle = resolve;
    });
    this.recorder.onstop = () => {
      const duration = this.elapsedSeconds();
      this.releaseStream();
      if (this.cancelled || this.chunks.length === 0) {
        this.settle?.(null);
        return;
      }
      const type = this.mimeType.split(";")[0] || "audio/webm";
      const ext = type.includes("mp4")
        ? "m4a"
        : type.includes("ogg")
          ? "ogg"
          : "webm";
      const blob = new Blob(this.chunks, { type });
      const file = new File([blob], `voice-${Date.now()}.${ext}`, { type });
      this.settle?.({
        file,
        durationSeconds: Math.max(1, Math.round(duration)),
      });
    };
    this.startedAt = Date.now();
    this.recorder.start(250);
  }

  /** Stop and return the recording (null when cancelled/empty). */
  async stop(cancel = false): Promise<VoiceRecording | null> {
    if (!this.recorder || this.recorder.state === "inactive") {
      this.releaseStream();
      return null;
    }
    this.cancelled = cancel;
    const done = this.done;
    this.recorder.stop();
    return done;
  }

  private releaseStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
