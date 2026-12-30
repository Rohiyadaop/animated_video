import type { CameraMotion, CharacterDesign, DubbingSceneScript } from "../services/aiService";
import {
  drawAnimeCharacter,
  drawMoodParticles,
  drawProceduralAnimeScene,
} from "./animeSceneRenderer";

export type SubtitleMode = "both" | "hi" | "en" | "off";
export type DubTrack = "hi" | "en";

export interface PreparedScene {
  scene: DubbingSceneScript;
  image: HTMLImageElement | null;
  audioBuffer: AudioBuffer | null;
  startTime: number;
  endTime: number;
  audioDuration: number;
}

export const VIDEO_WIDTH = 1280;
export const VIDEO_HEIGHT = 720;
export const INTRO_DURATION = 1.6;
export const OUTRO_DURATION = 1.2;
export const SCENE_GAP_SECONDS = 0.35;
const FALLBACK_SCENE_DURATION = 4.5;
const CROSSFADE_DURATION = 0.45;

export function loadImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function computeTimeline(
  scenes: DubbingSceneScript[],
  images: Array<HTMLImageElement | null>,
  audioBuffers: Array<AudioBuffer | null>
): { prepared: PreparedScene[]; totalDuration: number } {
  const prepared: PreparedScene[] = [];
  let cursor = INTRO_DURATION;

  for (let i = 0; i < scenes.length; i++) {
    const buf = audioBuffers[i];
    const audioDuration = buf ? buf.duration : FALLBACK_SCENE_DURATION;
    const startTime = cursor;
    const endTime = cursor + audioDuration + SCENE_GAP_SECONDS;
    prepared.push({
      scene: scenes[i],
      image: images[i] ?? null,
      audioBuffer: buf ?? null,
      startTime,
      endTime,
      audioDuration,
    });
    cursor = endTime;
  }

  return { prepared, totalDuration: cursor + OUTRO_DURATION };
}

export function buildCombinedAudioBuffer(
  ctx: AudioContext,
  prepared: PreparedScene[],
  audioBuffers: Array<AudioBuffer | null>,
  totalDuration: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const totalSamples = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const combined = ctx.createBuffer(1, totalSamples, sampleRate);
  const target = combined.getChannelData(0);

  for (let i = 0; i < prepared.length; i++) {
    const buf = audioBuffers[i];
    if (!buf) continue;
    const offset = Math.floor(prepared[i].startTime * sampleRate);
    const channelCount = buf.numberOfChannels;
    const length = Math.min(buf.length, totalSamples - offset);
    if (length <= 0) continue;

    for (let s = 0; s < length; s++) {
      let sum = 0;
      for (let c = 0; c < channelCount; c++) {
        sum += buf.getChannelData(c)[s];
      }
      target[offset + s] = sum / channelCount;
    }
  }

  return combined;
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const bitDepth = 16;
  const samples = buffer.getChannelData(0);
  const dataLength = samples.length * numChannels * (bitDepth / 8);
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * numChannels * bitDepth) / 8, true);
  view.setUint16(32, (numChannels * bitDepth) / 8, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

function drawCoverImageWithMotion(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  progress: number,
  motion: CameraMotion,
  alpha: number
) {
  const clamped = Math.max(0, Math.min(1, progress));
  const eased = clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;

  let scale = 1.04;
  let panX = 0;
  let panY = 0;

  if (motion === "zoom-in") {
    scale = 1.02 + eased * 0.1;
  } else if (motion === "zoom-out") {
    scale = 1.12 - eased * 0.1;
  } else if (motion === "pan-left") {
    scale = 1.1;
    panX = (0.5 - eased) * 48;
  } else if (motion === "pan-right") {
    scale = 1.1;
    panX = (eased - 0.5) * 48;
  }

  const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasAspect = VIDEO_WIDTH / VIDEO_HEIGHT;

  let drawWidth = VIDEO_WIDTH;
  let drawHeight = VIDEO_HEIGHT;
  if (imgAspect > canvasAspect) {
    drawHeight = VIDEO_HEIGHT * scale;
    drawWidth = drawHeight * imgAspect;
  } else {
    drawWidth = VIDEO_WIDTH * scale;
    drawHeight = drawWidth / imgAspect;
  }

  const x = (VIDEO_WIDTH - drawWidth) / 2 + panX;
  const y = (VIDEO_HEIGHT - drawHeight) / 2 + panY;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, x, y, drawWidth, drawHeight);
  ctx.restore();
}

function getMouthOpenAtTime(audioBuffer: AudioBuffer | null, localTime: number): number {
  if (!audioBuffer || localTime < 0 || localTime >= audioBuffer.duration) return 0;
  const data = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const windowSamples = Math.max(128, Math.floor(sampleRate * 0.04));
  const start = Math.floor(localTime * sampleRate);
  const end = Math.min(data.length, start + windowSamples);
  if (end <= start) return 0;

  let sumSq = 0;
  for (let i = start; i < end; i++) {
    sumSq += data[i] * data[i];
  }
  const rms = Math.sqrt(sumSq / (end - start));
  return Math.max(0, Math.min(1, rms * 5.2));
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawAnimeFrame(params: {
  ctx: CanvasRenderingContext2D;
  time: number;
  totalDuration: number;
  prepared: PreparedScene[];
  characterDesigns: CharacterDesign[];
  titleHindi: string;
  titleEnglish: string;
  dubTrack: DubTrack;
  subtitleMode: SubtitleMode;
  useFallbackLipSync?: boolean;
}) {
  const {
    ctx,
    time,
    totalDuration,
    prepared,
    characterDesigns,
    titleHindi,
    titleEnglish,
    dubTrack,
    subtitleMode,
    useFallbackLipSync = false,
  } = params;

  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);

  // Opening title card featuring story characters!
  if (time < INTRO_DURATION) {
    const fade = time < 0.35 ? time / 0.35 : time > INTRO_DURATION - 0.35 ? (INTRO_DURATION - time) / 0.35 : 1;
    const grad = ctx.createLinearGradient(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    grad.addColorStop(0, "#0b0b0c");
    grad.addColorStop(0.55, "#1e120d");
    grad.addColorStop(1, "#3b1709");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);

    // Subtle cast portraits framing the opening title card
    if (characterDesigns.length > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(0.42, fade * 0.42));
      const heroLeft = characterDesigns[0];
      drawAnimeCharacter({
        ctx,
        design: heroLeft,
        x: VIDEO_WIDTH * 0.16,
        y: VIDEO_HEIGHT - 120,
        scale: 0.92,
        t: time,
        action: "dramatic-reveal",
        isSpeaking: false,
        mouthOpen: 0,
        facing: 1,
      });
      if (characterDesigns.length >= 2) {
        drawAnimeCharacter({
          ctx,
          design: characterDesigns[1],
          x: VIDEO_WIDTH * 0.84,
          y: VIDEO_HEIGHT - 120,
          scale: 0.92,
          t: time + 0.5,
          action: "dramatic-reveal",
          isSpeaking: false,
          mouthOpen: 0,
          facing: -1,
        });
      }
      ctx.restore();
    }

    drawMoodParticles(ctx, prepared[0]?.scene.setting ?? "sunset-rooftop", prepared[0]?.scene.mood ?? "epic", time);

    // Vermilion accent stripe
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, fade));
    ctx.fillStyle = "#ea580c";
    ctx.fillRect(VIDEO_WIDTH / 2 - 42, VIDEO_HEIGHT * 0.31, 84, 5);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fb923c";
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(
      dubTrack === "hi" ? "ANIME STORY STUDIO • HINDI DUB" : "ANIME STORY STUDIO • ENGLISH DUB",
      VIDEO_WIDTH / 2,
      VIDEO_HEIGHT * 0.25
    );

    ctx.fillStyle = "#ffffff";
    ctx.font = '800 54px "Inter", "Noto Sans Devanagari", sans-serif';
    const primaryTitle = dubTrack === "hi" ? titleHindi : titleEnglish;
    const primaryLines = wrapText(ctx, primaryTitle, VIDEO_WIDTH - 260);
    primaryLines.slice(0, 2).forEach((line, i) => {
      ctx.fillText(line, VIDEO_WIDTH / 2, VIDEO_HEIGHT * 0.44 + i * 66);
    });

    const secondaryTitle = dubTrack === "hi" ? titleEnglish : titleHindi;
    if (secondaryTitle && secondaryTitle !== primaryTitle) {
      ctx.fillStyle = "rgba(255,255,255,0.72)";
      ctx.font = '500 28px "Inter", "Noto Sans Devanagari", sans-serif';
      ctx.fillText(secondaryTitle, VIDEO_WIDTH / 2, VIDEO_HEIGHT * 0.64);
    }
    ctx.restore();
  } else if (prepared.length > 0) {
    const activeIndex = prepared.findIndex((p) => time >= p.startTime && time < p.endTime);
    const currentIndex = activeIndex >= 0 ? activeIndex : prepared.length - 1;
    const current = prepared[currentIndex];
    const sceneDuration = Math.max(0.01, current.endTime - current.startTime);
    const localTime = Math.max(0, time - current.startTime);
    const progress = Math.min(1, localTime / sceneDuration);
    const rawMouth = getMouthOpenAtTime(current.audioBuffer, localTime);
    const mouthOpen =
      !current.audioBuffer && useFallbackLipSync && localTime < current.audioDuration
        ? 0.25 + 0.55 * Math.abs(Math.sin(localTime * 11.5)) * (0.65 + 0.35 * Math.sin(localTime * 4.3))
        : rawMouth;

    const drawSingleScene = (entry: PreparedScene, prog: number, alpha: number, lip: number) => {
      if (entry.image) {
        drawCoverImageWithMotion(ctx, entry.image, prog, entry.scene.cameraMotion, alpha);
        ctx.save();
        ctx.globalAlpha = alpha * 0.6;
        drawMoodParticles(ctx, entry.scene.setting, entry.scene.mood, time);
        ctx.restore();
      } else {
        drawProceduralAnimeScene({
          ctx,
          setting: entry.scene.setting,
          mood: entry.scene.mood,
          timeOfDay: entry.scene.timeOfDay,
          action: entry.scene.action,
          cast: entry.scene.charactersInScene,
          characterDesigns,
          t: time,
          sceneProgress: prog,
          mouthOpen: lip,
          alpha,
        });
      }
    };

    // Draw outgoing scene during crossfade
    if (currentIndex > 0 && localTime < CROSSFADE_DURATION) {
      const prev = prepared[currentIndex - 1];
      drawSingleScene(prev, 1, 1, 0);
      const inAlpha = Math.max(0, Math.min(1, localTime / CROSSFADE_DURATION));
      drawSingleScene(current, progress, inAlpha, mouthOpen);
    } else {
      drawSingleScene(current, progress, 1, mouthOpen);
    }

    // Subtle cinematic vignette & bottom subtitle scrim
    const topVignette = ctx.createLinearGradient(0, 0, 0, 140);
    topVignette.addColorStop(0, "rgba(0,0,0,0.48)");
    topVignette.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = topVignette;
    ctx.fillRect(0, 0, VIDEO_WIDTH, 140);

    const bottomScrim = ctx.createLinearGradient(0, VIDEO_HEIGHT - 270, 0, VIDEO_HEIGHT);
    bottomScrim.addColorStop(0, "rgba(0,0,0,0)");
    bottomScrim.addColorStop(0.55, "rgba(0,0,0,0.68)");
    bottomScrim.addColorStop(1, "rgba(0,0,0,0.9)");
    ctx.fillStyle = bottomScrim;
    ctx.fillRect(0, VIDEO_HEIGHT - 270, VIDEO_WIDTH, 270);

    // Top scene tag
    ctx.save();
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(
      `SCENE 0${current.scene.sceneNumber} / 0${prepared.length}`,
      36,
      36
    );
    ctx.textAlign = "right";
    ctx.fillStyle = "#fb923c";
    ctx.fillText(dubTrack === "hi" ? "हिंदी DUB" : "ENGLISH DUB", VIDEO_WIDTH - 36, 36);
    ctx.restore();

    // Outro fade overlay
    const outroStart = totalDuration - OUTRO_DURATION;
    if (time >= outroStart) {
      const outroAlpha = Math.max(0, Math.min(1, (time - outroStart) / 0.65));
      ctx.save();
      ctx.fillStyle = `rgba(10,10,10,${outroAlpha * 0.88})`;
      ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
      if (outroAlpha > 0.25) {
        ctx.globalAlpha = Math.min(1, (outroAlpha - 0.25) / 0.75);
        ctx.fillStyle = "#ffffff";
        ctx.font = '900 44px "Inter", "Noto Sans Devanagari", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(dubTrack === "hi" ? "समाप्त • THE END" : "THE END", VIDEO_WIDTH / 2, VIDEO_HEIGHT / 2 - 12);
        ctx.fillStyle = "#fb923c";
        ctx.font = '600 18px "JetBrains Mono", monospace';
        ctx.fillText("ANIME STORY STUDIO", VIDEO_WIDTH / 2, VIDEO_HEIGHT / 2 + 34);
      }
      ctx.restore();
    } else if (subtitleMode !== "off") {
      // Speaker badge + synchronized subtitles
      const primaryText =
        subtitleMode === "hi"
          ? current.scene.hindiLine
          : subtitleMode === "en"
          ? current.scene.englishLine
          : dubTrack === "hi"
          ? current.scene.hindiLine
          : current.scene.englishLine;

      const secondaryText =
        subtitleMode === "both"
          ? dubTrack === "hi"
            ? current.scene.englishLine
            : current.scene.hindiLine
          : "";

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";

      const maxTextWidth = VIDEO_WIDTH - 160;
      ctx.font = '700 30px "Inter", "Noto Sans Devanagari", sans-serif';
      const primaryLines = wrapText(ctx, primaryText, maxTextWidth);

      ctx.font = '500 22px "Inter", "Noto Sans Devanagari", sans-serif';
      const secondaryLines = secondaryText ? wrapText(ctx, secondaryText, maxTextWidth) : [];

      const lineH1 = 42;
      const lineH2 = 30;
      const totalTextHeight =
        primaryLines.length * lineH1 + (secondaryLines.length > 0 ? 10 + secondaryLines.length * lineH2 : 0);
      const bottomY = VIDEO_HEIGHT - 44;
      const firstLineY = bottomY - totalTextHeight + 28;

      // Speaker pill
      const speakerLabel = current.scene.speaker.toUpperCase();
      ctx.font = '800 15px "JetBrains Mono", monospace';
      const badgeW = ctx.measureText(speakerLabel).width + 30;
      const badgeH = 28;
      const badgeX = VIDEO_WIDTH / 2 - badgeW / 2;
      const badgeY = firstLineY - 56;
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
      ctx.fillStyle = "#ea580c";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(speakerLabel, VIDEO_WIDTH / 2, badgeY + badgeH / 2 + 1);

      // Draw primary subtitles with crisp dark outline for readability
      ctx.textBaseline = "alphabetic";
      ctx.font = '700 30px "Inter", "Noto Sans Devanagari", sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(0,0,0,0.88)";
      ctx.lineJoin = "round";
      primaryLines.forEach((line, i) => {
        const y = firstLineY + i * lineH1;
        ctx.strokeText(line, VIDEO_WIDTH / 2, y);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(line, VIDEO_WIDTH / 2, y);
      });

      if (secondaryLines.length > 0) {
        const secStartY = firstLineY + primaryLines.length * lineH1 + 4;
        ctx.font = '500 22px "Inter", "Noto Sans Devanagari", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        secondaryLines.forEach((line, i) => {
          const y = secStartY + i * lineH2;
          ctx.strokeText(line, VIDEO_WIDTH / 2, y);
          ctx.fillStyle = "#fed7aa";
          ctx.fillText(line, VIDEO_WIDTH / 2, y);
        });
      }
      ctx.restore();
    }
  }

  // Bottom progress bar
  const pct = Math.max(0, Math.min(1, time / Math.max(0.01, totalDuration)));
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(0, VIDEO_HEIGHT - 5, VIDEO_WIDTH, 5);
  ctx.fillStyle = "#ea580c";
  ctx.fillRect(0, VIDEO_HEIGHT - 5, VIDEO_WIDTH * pct, 5);
}

function pickRecorderMimeType(): { mimeType: string; extension: string } {
  const candidates = [
    { mimeType: "video/webm;codecs=vp9,opus", extension: "webm" },
    { mimeType: "video/webm;codecs=vp8,opus", extension: "webm" },
    { mimeType: "video/webm", extension: "webm" },
    { mimeType: "video/mp4", extension: "mp4" },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: "", extension: "webm" };
}

export async function exportDubbedVideo(params: {
  prepared: PreparedScene[];
  audioBuffers: Array<AudioBuffer | null>;
  totalDuration: number;
  characterDesigns: CharacterDesign[];
  titleHindi: string;
  titleEnglish: string;
  dubTrack: DubTrack;
  subtitleMode: SubtitleMode;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const {
    prepared,
    audioBuffers,
    totalDuration,
    characterDesigns,
    titleHindi,
    titleEnglish,
    dubTrack,
    subtitleMode,
    onProgress,
    signal,
  } = params;

  if (typeof MediaRecorder === "undefined") {
    throw new Error("Video recording is not supported in this browser.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize video canvas.");
  }

  const audioCtx = new AudioContext();
  await audioCtx.resume();
  const combinedBuffer = buildCombinedAudioBuffer(audioCtx, prepared, audioBuffers, totalDuration);
  const destination = audioCtx.createMediaStreamDestination();
  const audioSource = audioCtx.createBufferSource();
  audioSource.buffer = combinedBuffer;
  audioSource.connect(destination);

  const canvasStream = canvas.captureStream(30);
  const mixedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...destination.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = pickRecorderMimeType();
  const recorder = new MediaRecorder(
    mixedStream,
    mimeType ? { mimeType, videoBitsPerSecond: 4_500_000 } : { videoBitsPerSecond: 4_500_000 }
  );

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  // Draw frame 0 before starting recorder so the opening frame is crisp
  drawAnimeFrame({
    ctx,
    time: 0,
    totalDuration,
    prepared,
    characterDesigns,
    titleHindi,
    titleEnglish,
    dubTrack,
    subtitleMode,
  });

  return new Promise((resolve, reject) => {
    let rafId = 0;
    let finished = false;
    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      canvasStream.getTracks().forEach((t) => t.stop());
      destination.stream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    };

    const handleAbort = () => {
      if (finished) return;
      finished = true;
      try {
        audioSource.stop();
      } catch {
        // ignore if already stopped
      }
      if (recorder.state !== "inactive") recorder.stop();
      cleanup();
      reject(new Error("Video export cancelled."));
    };

    if (signal) {
      if (signal.aborted) {
        handleAbort();
        return;
      }
      signal.addEventListener("abort", handleAbort, { once: true });
    }

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error("Video recording failed during export."));
    };

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      if (signal) signal.removeEventListener("abort", handleAbort);
      cleanup();
      const finalType = mimeType || "video/webm";
      resolve({ blob: new Blob(chunks, { type: finalType }), mimeType: finalType, extension });
    };

    const startWall = performance.now();
    recorder.start(200);
    audioSource.start(0);

    const renderLoop = () => {
      if (finished) return;
      const elapsed = (performance.now() - startWall) / 1000;
      const clampedTime = Math.min(elapsed, totalDuration);

      drawAnimeFrame({
        ctx,
        time: clampedTime,
        totalDuration,
        prepared,
        characterDesigns,
        titleHindi,
        titleEnglish,
        dubTrack,
        subtitleMode,
      });

      onProgress?.(Math.min(1, clampedTime / Math.max(0.01, totalDuration)));

      if (elapsed >= totalDuration) {
        try {
          audioSource.stop();
        } catch {
          // ignore
        }
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
        return;
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);
  });
}
