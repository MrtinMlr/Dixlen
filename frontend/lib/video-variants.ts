// Adaptive video variants, transcoded on the device at upload
// time (0034): a reel is re-encoded to 360p (~500 kbps) and 720p
// (~1.2 Mbps) WebM copies with canvas.captureStream +
// MediaRecorder, uploaded alongside the original so players on
// slow connections can pick a smaller file. There is no server
// transcoder (the Worker cannot decode video), so this is the
// only place variants can come from.
//
// Honest limits, all handled by returning fewer/no variants (the
// caller then publishes the original only):
// - Encoding is realtime: both variants record in ONE playback
//   pass (two canvases/recorders off the same <video>), so it
//   costs roughly the clip's duration, not twice it.
// - Browsers without MediaRecorder / canvas.captureStream, or
//   that cannot capture the audio track, get no variants rather
//   than silent ones.
// - MediaRecorder WebM often lacks duration metadata; players
//   that need it use media_duration_ms from the post payload.

export type VideoVariantLabel = "360p" | "720p";

export interface VideoVariantFile {
  label: VideoVariantLabel;
  height: number;
  file: File;
}

export interface VideoVariantsResult {
  /** Client-probed source duration, null when unprobeable. */
  durationMs: number | null;
  width: number | null;
  height: number | null;
  variants: VideoVariantFile[];
}

const TARGETS: Array<{
  label: VideoVariantLabel;
  height: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}> = [
  { label: "360p", height: 360, videoBitsPerSecond: 500_000, audioBitsPerSecond: 96_000 },
  { label: "720p", height: 720, videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 128_000 },
];

// Below this a smaller copy saves too little to be worth a
// realtime re-encode; above this the realtime pass is too long
// to hold a publish on.
const MIN_DURATION_S = 2;
const MAX_DURATION_S = 180;

type CaptureVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
  mozHasAudio?: boolean;
  webkitAudioDecodedByteCount?: number;
  requestVideoFrameCallback?: (cb: () => void) => number;
};

function pickMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const candidate of [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ]) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      /* keep trying */
    }
  }
  return null;
}

/**
 * Probe a video file and, when worthwhile, transcode 360p/720p
 * variants in one realtime pass. Never throws: any failure
 * resolves with whatever duration was probed and no variants.
 * onProgress reports 0..1 of the playback pass.
 */
export async function createVideoVariants(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<VideoVariantsResult> {
  const empty: VideoVariantsResult = {
    durationMs: null, width: null, height: null, variants: [],
  };
  if (typeof document === "undefined" || !file.type.startsWith("video/")) {
    return empty;
  }
  const mimeType = pickMimeType();
  let probed: VideoVariantsResult = empty;
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video") as CaptureVideo;
  let audioContext: AudioContext | null = null;
  const extraTracks: MediaStreamTrack[] = [];
  try {
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("variant probe timeout")), 15_000);
      video.onloadedmetadata = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("variant probe failed"));
      };
    });
    const duration = video.duration;
    const width = video.videoWidth || null;
    const height = video.videoHeight || null;
    const durationMs = Number.isFinite(duration) && duration > 0
      ? Math.round(duration * 1000) : null;
    probed = { durationMs, width, height, variants: [] };
    if (!mimeType || !width || !height || !durationMs ||
        typeof HTMLCanvasElement === "undefined" ||
        !("captureStream" in HTMLCanvasElement.prototype)) {
      return probed;
    }
    if (duration < MIN_DURATION_S || duration > MAX_DURATION_S) return probed;
    // Skip targets the source does not meaningfully exceed, in
    // height or in bitrate (an already-small file gains nothing).
    const sourceBitsPerSecond = (file.size * 8) / duration;
    const targets = TARGETS.filter((t) =>
      height > t.height &&
      sourceBitsPerSecond >
        (t.videoBitsPerSecond + t.audioBitsPerSecond) * 1.25);
    if (targets.length === 0) return probed;

    // Audio: prefer the element's own captured audio track;
    // fall back to WebAudio routing into a stream destination
    // (not the speakers, so the pass stays silent). If neither
    // works and the clip may have sound, bail out entirely:
    // a silent variant is worse than no variant.
    let audioTracks: MediaStreamTrack[] = [];
    try {
      const captured = video.captureStream?.() ?? video.mozCaptureStream?.();
      audioTracks = captured?.getAudioTracks() ?? [];
    } catch {
      audioTracks = [];
    }
    if (audioTracks.length === 0) {
      try {
        const Ctor = window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (Ctor) {
          audioContext = new Ctor();
          const source = audioContext.createMediaElementSource(video);
          const destination = audioContext.createMediaStreamDestination();
          source.connect(destination);
          audioTracks = destination.stream.getAudioTracks();
          await audioContext.resume().catch(() => {});
        }
      } catch {
        audioTracks = [];
      }
    }
    const knownSilent = video.mozHasAudio === false ||
      video.webkitAudioDecodedByteCount === 0;
    if (audioTracks.length === 0 && !knownSilent) return probed;
    extraTracks.push(...audioTracks);
    // With element capture the element itself can stay muted;
    // with WebAudio routing it must not be (muting silences the
    // source node in some browsers) and nothing reaches speakers.
    video.muted = !audioContext;

    interface RecorderJob {
      label: VideoVariantLabel;
      height: number;
      canvas: HTMLCanvasElement;
      ctx: CanvasRenderingContext2D;
      recorder: MediaRecorder;
      chunks: Blob[];
      failed: boolean;
    }
    const jobs: RecorderJob[] = [];
    for (const target of targets) {
      const canvas = document.createElement("canvas");
      canvas.height = target.height;
      canvas.width = Math.max(
        2, Math.round((width * target.height) / height / 2) * 2);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      const stream = canvas.captureStream(30);
      for (const track of audioTracks) {
        try { stream.addTrack(track.clone()); } catch { /* video-only */ }
      }
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: target.videoBitsPerSecond,
          audioBitsPerSecond: target.audioBitsPerSecond,
        });
      } catch {
        continue;
      }
      const job: RecorderJob = {
        label: target.label, height: target.height,
        canvas, ctx, recorder, chunks: [], failed: false,
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) job.chunks.push(event.data);
      };
      recorder.onerror = () => { job.failed = true; };
      jobs.push(job);
    }
    if (jobs.length === 0) return probed;

    const draw = () => {
      for (const job of jobs) {
        job.ctx.drawImage(video, 0, 0, job.canvas.width, job.canvas.height);
      }
    };
    draw();
    for (const job of jobs) {
      try { job.recorder.start(1000); } catch { job.failed = true; }
    }

    let raf = 0;
    let stopped = false;
    const loop = () => {
      if (stopped) return;
      draw();
      if (duration > 0) {
        onProgress?.(Math.min(1, video.currentTime / duration));
      }
      if (video.requestVideoFrameCallback) {
        video.requestVideoFrameCallback(loop);
      } else {
        raf = window.requestAnimationFrame(loop);
      }
    };
    loop();

    const finished = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(
        () => resolve(false),
        Math.min(240_000, duration * 1000 + 20_000));
      video.onended = () => { window.clearTimeout(timer); resolve(true); };
      video.onerror = () => { window.clearTimeout(timer); resolve(false); };
      video.play().catch(() => {
        window.clearTimeout(timer);
        resolve(false);
      });
    });
    stopped = true;
    window.cancelAnimationFrame(raf);
    video.pause();
    // A pass that did not reach (nearly) the end is incomplete:
    // discard it rather than upload a truncated variant.
    const complete = finished || video.currentTime >= duration * 0.95;
    onProgress?.(1);

    const variants: VideoVariantFile[] = [];
    for (const job of jobs) {
      const blob = await new Promise<Blob | null>((resolve) => {
        if (job.recorder.state === "inactive") {
          resolve(job.chunks.length
            ? new Blob(job.chunks, { type: "video/webm" }) : null);
          return;
        }
        job.recorder.onstop = () => resolve(
          job.chunks.length
            ? new Blob(job.chunks, { type: "video/webm" }) : null);
        try { job.recorder.stop(); } catch { resolve(null); }
      });
      if (!complete || job.failed || !blob || blob.size === 0 ||
          blob.size >= file.size) {
        continue;
      }
      variants.push({
        label: job.label,
        height: job.height,
        file: new File([blob], `reel-${job.label}.webm`, {
          type: "video/webm",
        }),
      });
    }
    return { ...probed, variants };
  } catch {
    return probed;
  } finally {
    try { video.pause(); } catch { /* already gone */ }
    video.removeAttribute("src");
    for (const track of extraTracks) {
      try { track.stop(); } catch { /* already stopped */ }
    }
    if (audioContext) void audioContext.close().catch(() => {});
    URL.revokeObjectURL(objectUrl);
  }
}
