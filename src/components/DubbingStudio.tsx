import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Download,
  Sparkles,
  Loader2,
  Volume2,
  Subtitles,
  RefreshCw,
  Film,
  Languages,
  AlertCircle,
  X,
  Upload,
} from "lucide-react";
import type { Story } from "../lib/firebase";
import {
  ApiRequestError,
  DUBBING_VOICES,
  SCENE_ACTIONS,
  SCENE_MOODS,
  SCENE_SETTINGS,
  generateDubbingAudio,
  generateDubbingScript,
  generateSceneImage,
  type DubbingSceneScript,
  type DubbingScript,
  type DubbingVoice,
  type SceneAction,
  type SceneMood,
  type SceneSetting,
} from "../services/aiService";
import {
  audioBufferToWavBlob,
  buildCombinedAudioBuffer,
  computeTimeline,
  drawAnimeFrame,
  exportDubbedVideo,
  loadImage,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type DubTrack,
  type SubtitleMode,
} from "../lib/videoRenderer";

interface DubbingStudioProps {
  story: Story;
}

interface SceneMediaState {
  imageUrl: string | null;
  hiBuffer: AudioBuffer | null;
  enBuffer: AudioBuffer | null;
  hiReady: boolean;
  enReady: boolean;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "anime-story"
  );
}

export function DubbingStudio({ story }: DubbingStudioProps) {
  const [sceneCount, setSceneCount] = useState(4);
  const [genTrackMode, setGenTrackMode] = useState<"both" | "hi" | "en">("both");
  const [script, setScript] = useState<DubbingScript | null>(null);
  const [mediaById, setMediaById] = useState<Record<string, SceneMediaState>>({});
  const [loadedImages, setLoadedImages] = useState<Record<string, HTMLImageElement | null>>({});

  // Playback & controls
  const [dubTrack, setDubTrack] = useState<DubTrack>("hi");
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>("both");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [useBrowserVoice, setUseBrowserVoice] = useState(true);

  // Generation & export state
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStep, setGenerationStep] = useState("");
  const [regenKey, setRegenKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  const [exportingTrack, setExportingTrack] = useState<DubTrack | null>(null);
  const [exportProgress, setExportProgress] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodeCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const ttsCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const spokenSceneRef = useRef<string | null>(null);

  const getDecodeContext = useCallback(() => {
    if (!decodeCtxRef.current || decodeCtxRef.current.state === "closed") {
      decodeCtxRef.current = new AudioContext();
    }
    return decodeCtxRef.current;
  }, []);

  const stopPlayback = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
      } catch {
        // already stopped
      }
      activeSourceRef.current.disconnect();
      activeSourceRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech cancel errors
      }
    }
    spokenSceneRef.current = null;
    setIsPlaying(false);
  }, []);

  // Reset local studio state when switching stories
  useEffect(() => {
    stopPlayback();
    exportAbortRef.current?.abort();
    setScript(null);
    setMediaById({});
    setLoadedImages({});
    setCurrentTime(0);
    setErrorMsg(null);
  }, [story.id, stopPlayback]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPlayback();
      exportAbortRef.current?.abort();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
      if (decodeCtxRef.current && decodeCtxRef.current.state !== "closed") {
        decodeCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopPlayback]);

  const timeline = useMemo(() => {
    if (!script) return { prepared: [], totalDuration: 0 };
    const imgs = script.scenes.map((s) => loadedImages[s.id] ?? null);
    const bufs = script.scenes.map((s) =>
      dubTrack === "hi" ? mediaById[s.id]?.hiBuffer ?? null : mediaById[s.id]?.enBuffer ?? null
    );
    return computeTimeline(script.scenes, imgs, bufs);
  }, [script, loadedImages, mediaById, dubTrack]);

  // Keep canvas painted whenever frame dependencies change while paused
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !script || isPlaying) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawAnimeFrame({
      ctx,
      time: Math.min(currentTime, Math.max(0, timeline.totalDuration)),
      totalDuration: Math.max(0.01, timeline.totalDuration),
      prepared: timeline.prepared,
      characterDesigns: script.characterDesigns,
      titleHindi: script.titleHindi,
      titleEnglish: script.titleEnglish,
      dubTrack,
      subtitleMode,
    });
  }, [script, timeline, currentTime, dubTrack, subtitleMode, isPlaying]);

  // Stop & redraw when track changes mid-playback
  useEffect(() => {
    if (isPlaying) {
      stopPlayback();
    }
  }, [dubTrack, stopPlayback]);

  const startPlayback = useCallback(
    async (fromOffset: number) => {
      if (!script || timeline.prepared.length === 0) return;
      stopPlayback();

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioContext();
      }
      const audioCtx = audioCtxRef.current;
      await audioCtx.resume();

      const bufs = script.scenes.map((s) =>
        dubTrack === "hi" ? mediaById[s.id]?.hiBuffer ?? null : mediaById[s.id]?.enBuffer ?? null
      );
      const combined = buildCombinedAudioBuffer(audioCtx, timeline.prepared, bufs, timeline.totalDuration);

      const safeOffset = fromOffset >= timeline.totalDuration - 0.1 ? 0 : Math.max(0, fromOffset);
      const source = audioCtx.createBufferSource();
      source.buffer = combined;
      source.connect(audioCtx.destination);

      playStartWallRef.current = performance.now();
      playStartOffsetRef.current = safeOffset;
      activeSourceRef.current = source;
      setIsPlaying(true);

      source.start(0, safeOffset);

      const speakBrowserLine = (text: string, lang: DubTrack) => {
        if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text.trim());
          utterance.lang = lang === "hi" ? "hi-IN" : "en-US";
          utterance.rate = lang === "hi" ? 0.96 : 1.0;
          const voices = window.speechSynthesis.getVoices();
          const targetPrefix = lang === "hi" ? "hi" : "en";
          const matched = voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
          if (matched) utterance.voice = matched;
          window.speechSynthesis.speak(utterance);
        } catch {
          // ignore if browser blocks speech synthesis
        }
      };

      const tick = () => {
        const elapsed = (performance.now() - playStartWallRef.current) / 1000;
        const t = playStartOffsetRef.current + elapsed;
        if (t >= timeline.totalDuration) {
          setCurrentTime(timeline.totalDuration);
          drawAnimeFrame({
            ctx,
            time: timeline.totalDuration,
            totalDuration: timeline.totalDuration,
            prepared: timeline.prepared,
            characterDesigns: script.characterDesigns,
            titleHindi: script.titleHindi,
            titleEnglish: script.titleEnglish,
            dubTrack,
            subtitleMode,
            useFallbackLipSync: useBrowserVoice,
          });
          stopPlayback();
          return;
        }

        // Trigger optional browser voice preview for scenes missing Gemini TTS audio
        if (useBrowserVoice) {
          const active = timeline.prepared.find((p) => t >= p.startTime && t < p.endTime);
          if (active && !active.audioBuffer && spokenSceneRef.current !== active.scene.id) {
            spokenSceneRef.current = active.scene.id;
            const line = dubTrack === "hi" ? active.scene.hindiLine : active.scene.englishLine;
            speakBrowserLine(line, dubTrack);
          }
        }

        setCurrentTime(t);
        drawAnimeFrame({
          ctx,
          time: t,
          totalDuration: timeline.totalDuration,
          prepared: timeline.prepared,
          characterDesigns: script.characterDesigns,
          titleHindi: script.titleHindi,
          titleEnglish: script.titleEnglish,
          dubTrack,
          subtitleMode,
          useFallbackLipSync: useBrowserVoice,
        });
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [script, timeline, dubTrack, subtitleMode, mediaById, stopPlayback, useBrowserVoice]
  );

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback(currentTime);
    }
  };

  const handleRestart = () => {
    setCurrentTime(0);
    startPlayback(0);
  };

  const handleScrub = (e: ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (isPlaying) {
      stopPlayback();
    }
    setCurrentTime(val);
  };

  const decodeWav = useCallback(
    async (arrayBuffer: ArrayBuffer): Promise<AudioBuffer> => {
      const ctx = getDecodeContext();
      return ctx.decodeAudioData(arrayBuffer.slice(0));
    },
    [getDecodeContext]
  );

  const handleGenerateAll = async () => {
    stopPlayback();
    setErrorMsg(null);
    setIsGenerating(true);

    try {
      setGenerationStep("Writing Hindi & English anime dubbing script...");
      const dubbingScript = await generateDubbingScript(story, sceneCount);
      setScript(dubbingScript);
      setCurrentTime(0);

      const initialMedia: Record<string, SceneMediaState> = {};
      const initialImgs: Record<string, HTMLImageElement | null> = {};

      for (let i = 0; i < dubbingScript.scenes.length; i++) {
        const s = dubbingScript.scenes[i];
        const existingImg = story.scenes[i]?.imageUrl ?? null;
        initialMedia[s.id] = {
          imageUrl: existingImg,
          hiBuffer: null,
          enBuffer: null,
          hiReady: false,
          enReady: false,
        };
        if (existingImg) {
          initialImgs[s.id] = await loadImage(existingImg);
        }
      }
      setMediaById({ ...initialMedia });
      setLoadedImages({ ...initialImgs });

      setImageNotice(null);

      // Generate missing anime frames (stop immediately if Free Tier image quota is exhausted)
      let imageQuotaHit = false;
      for (let i = 0; i < dubbingScript.scenes.length; i++) {
        const s = dubbingScript.scenes[i];
        if (!initialMedia[s.id].imageUrl && !imageQuotaHit) {
          setGenerationStep(`Illustrating scene ${i + 1} of ${dubbingScript.scenes.length}...`);
          try {
            const generatedUrl = await generateSceneImage(s.visualPrompt, story.characters);
            if (generatedUrl) {
              initialMedia[s.id] = { ...initialMedia[s.id], imageUrl: generatedUrl };
              const imgEl = await loadImage(generatedUrl);
              setMediaById((prev) => ({
                ...prev,
                [s.id]: { ...(prev[s.id] ?? initialMedia[s.id]), imageUrl: generatedUrl },
              }));
              setLoadedImages((prev) => ({ ...prev, [s.id]: imgEl }));
            }
          } catch (imgErr) {
            const isQuota =
              imgErr instanceof ApiRequestError &&
              (imgErr.status === 429 || imgErr.code === "QUOTA_EXCEEDED");
            if (isQuota) {
              imageQuotaHit = true;
              setImageNotice(
                "AI image quota is 0 on the current Free Tier API key, so scenes automatically use story-driven 2D anime character animation with real lip-sync and mood effects. You can also upload custom images on any scene or switch to a billing-enabled API key in Settings > Secrets."
              );
            } else {
              setImageNotice(
                imgErr instanceof Error
                  ? `Scene artwork skipped (${imgErr.message}). You can upload custom images below.`
                  : "Scene artwork skipped. You can upload custom images below."
              );
            }
          }
        }
      }

      setTtsNotice(null);

      // Generate requested TTS dubbing track(s) with caching and immediate 429 short-circuit
      const shouldGenHi = genTrackMode === "both" || genTrackMode === "hi";
      const shouldGenEn = genTrackMode === "both" || genTrackMode === "en";
      let ttsQuotaHit = false;

      const generateClipSafe = async (
        scene: DubbingSceneScript,
        lang: "hi-IN" | "en-US",
        text: string,
        label: string
      ): Promise<AudioBuffer | null> => {
        if (!text.trim() || ttsQuotaHit) return null;
        const cacheKey = `${lang}|${scene.voice}|${scene.emotion}|${text.trim()}`;
        const cached = ttsCacheRef.current.get(cacheKey);
        if (cached) return cached;

        setGenerationStep(label);
        try {
          const wav = await generateDubbingAudio({
            text,
            language: lang,
            voice: scene.voice,
            emotion: scene.emotion,
          });
          const buffer = await decodeWav(wav);
          ttsCacheRef.current.set(cacheKey, buffer);
          return buffer;
        } catch (ttsErr) {
          const isQuota =
            ttsErr instanceof ApiRequestError &&
            (ttsErr.status === 429 || ttsErr.code === "QUOTA_EXCEEDED");
          if (isQuota) {
            ttsQuotaHit = true;
            setTtsNotice(
              ttsErr.message ||
                "Gemini TTS daily limit reached (10 requests/day on Free Tier). Select a billing-enabled API key in Settings > Secrets, or play the animated video with Browser Voice preview."
            );
            return null;
          }
          setTtsNotice(
            ttsErr instanceof Error
              ? `Voiceover skipped (${ttsErr.message}). You can still watch and export the animated video or use Browser Voice preview.`
              : "Voiceover skipped. You can still watch and export the animated video."
          );
          return null;
        }
      };

      for (let i = 0; i < dubbingScript.scenes.length && !ttsQuotaHit; i++) {
        const s = dubbingScript.scenes[i];
        if (shouldGenHi && s.hindiLine) {
          const hiBuffer = await generateClipSafe(
            s,
            "hi-IN",
            s.hindiLine,
            `Dubbing Hindi voiceover (scene ${i + 1} of ${dubbingScript.scenes.length})...`
          );
          if (hiBuffer) {
            setMediaById((prev) => ({
              ...prev,
              [s.id]: {
                ...(prev[s.id] ?? { imageUrl: null, hiBuffer: null, enBuffer: null, hiReady: false, enReady: false }),
                hiBuffer,
                hiReady: true,
              },
            }));
          }
        }

        if (!ttsQuotaHit && shouldGenEn && s.englishLine) {
          const enBuffer = await generateClipSafe(
            s,
            "en-US",
            s.englishLine,
            `Dubbing English voiceover (scene ${i + 1} of ${dubbingScript.scenes.length})...`
          );
          if (enBuffer) {
            setMediaById((prev) => ({
              ...prev,
              [s.id]: {
                ...(prev[s.id] ?? { imageUrl: null, hiBuffer: null, enBuffer: null, hiReady: false, enReady: false }),
                enBuffer,
                enReady: true,
              },
            }));
          }
        }
      }

      if (genTrackMode === "hi" || genTrackMode === "en") {
        setDubTrack(genTrackMode);
      }

      setGenerationStep("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to generate dubbing video.");
    } finally {
      setIsGenerating(false);
      setGenerationStep("");
    }
  };

  const handleUpdateSceneField = (
    sceneId: string,
    patch: Partial<
      Pick<
        DubbingSceneScript,
        "hindiLine" | "englishLine" | "voice" | "speaker" | "setting" | "mood" | "action"
      >
    >
  ) => {
    setScript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
      };
    });
  };

  const handleRegenerateAudio = async (scene: DubbingSceneScript, track: DubTrack) => {
    const key = `${scene.id}-${track}`;
    setRegenKey(key);
    setErrorMsg(null);
    stopPlayback();

    try {
      const text = track === "hi" ? scene.hindiLine : scene.englishLine;
      if (!text.trim()) throw new Error(`Please enter a ${track === "hi" ? "Hindi" : "English"} line first.`);

      const lang: "hi-IN" | "en-US" = track === "hi" ? "hi-IN" : "en-US";
      const cacheKey = `${lang}|${scene.voice}|${scene.emotion}|${text.trim()}`;
      let buf = ttsCacheRef.current.get(cacheKey);
      if (!buf) {
        const wav = await generateDubbingAudio({
          text,
          language: lang,
          voice: scene.voice,
          emotion: scene.emotion,
        });
        buf = await decodeWav(wav);
        ttsCacheRef.current.set(cacheKey, buf);
      }

      setMediaById((prev) => {
        const existing = prev[scene.id] ?? {
          imageUrl: null,
          hiBuffer: null,
          enBuffer: null,
          hiReady: false,
          enReady: false,
        };
        return {
          ...prev,
          [scene.id]:
            track === "hi"
              ? { ...existing, hiBuffer: buf!, hiReady: true }
              : { ...existing, enBuffer: buf!, enReady: true },
        };
      });
    } catch (err) {
      const isQuota =
        err instanceof ApiRequestError &&
        (err.status === 429 || err.code === "QUOTA_EXCEEDED");
      if (isQuota) {
        setTtsNotice(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Could not regenerate audio.");
      }
    } finally {
      setRegenKey(null);
    }
  };

  const handleUploadImage = async (sceneId: string, file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
    if (!allowedTypes.has(file.type)) {
      setErrorMsg("Please upload a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Uploaded image must be smaller than 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      const imgEl = await loadImage(dataUrl);
      setMediaById((prev) => {
        const existing = prev[sceneId] ?? {
          imageUrl: null,
          hiBuffer: null,
          enBuffer: null,
          hiReady: false,
          enReady: false,
        };
        return { ...prev, [sceneId]: { ...existing, imageUrl: dataUrl } };
      });
      setLoadedImages((prev) => ({ ...prev, [sceneId]: imgEl }));
    };
    reader.onerror = () => setErrorMsg("Failed to read the selected image file.");
    reader.readAsDataURL(file);
  };

  const handleRegenerateImage = async (scene: DubbingSceneScript) => {
    const key = `${scene.id}-img`;
    setRegenKey(key);
    setErrorMsg(null);

    try {
      const imageUrl = await generateSceneImage(scene.visualPrompt, story.characters);
      if (imageUrl) {
        const imgEl = await loadImage(imageUrl);
        setMediaById((prev) => {
          const existing = prev[scene.id] ?? {
            imageUrl: null,
            hiBuffer: null,
            enBuffer: null,
            hiReady: false,
            enReady: false,
          };
          return { ...prev, [scene.id]: { ...existing, imageUrl } };
        });
        setLoadedImages((prev) => ({ ...prev, [scene.id]: imgEl }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not regenerate scene artwork.");
    } finally {
      setRegenKey(null);
    }
  };

  const handleDownloadAudio = async (track: DubTrack) => {
    if (!script) return;
    setErrorMsg(null);
    try {
      const imgs = script.scenes.map((s) => loadedImages[s.id] ?? null);
      const bufs = script.scenes.map((s) =>
        track === "hi" ? mediaById[s.id]?.hiBuffer ?? null : mediaById[s.id]?.enBuffer ?? null
      );
      if (!bufs.some(Boolean)) {
        throw new Error(`No ${track === "hi" ? "Hindi" : "English"} audio generated yet.`);
      }
      const { prepared, totalDuration } = computeTimeline(script.scenes, imgs, bufs);
      const ctx = getDecodeContext();
      const combined = buildCombinedAudioBuffer(ctx, prepared, bufs, totalDuration);
      const wavBlob = audioBufferToWavBlob(combined);
      triggerDownload(wavBlob, `${safeSlug(story.title)}-${track}-dub.wav`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to export audio.");
    }
  };

  const handleExportVideo = async (track: DubTrack) => {
    if (!script) return;
    stopPlayback();
    setErrorMsg(null);
    setExportingTrack(track);
    setExportProgress(0);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const imgs = script.scenes.map((s) => loadedImages[s.id] ?? null);
      const bufs = script.scenes.map((s) =>
        track === "hi" ? mediaById[s.id]?.hiBuffer ?? null : mediaById[s.id]?.enBuffer ?? null
      );
      const { prepared, totalDuration } = computeTimeline(script.scenes, imgs, bufs);

      const { blob, extension } = await exportDubbedVideo({
        prepared,
        audioBuffers: bufs,
        totalDuration,
        characterDesigns: script.characterDesigns,
        titleHindi: script.titleHindi,
        titleEnglish: script.titleEnglish,
        dubTrack: track,
        subtitleMode,
        onProgress: (p) => setExportProgress(p),
        signal: controller.signal,
      });

      triggerDownload(blob, `${safeSlug(story.title)}-${track}-dubbed.${extension}`);
    } catch (err) {
      if (err instanceof Error && err.message === "Video export cancelled.") {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : "Failed to export dubbed video.");
    } finally {
      setExportingTrack(null);
      setExportProgress(0);
      exportAbortRef.current = null;
    }
  };

  const hiReadyCount = script
    ? script.scenes.filter((s) => mediaById[s.id]?.hiReady).length
    : 0;
  const enReadyCount = script
    ? script.scenes.filter((s) => mediaById[s.id]?.enReady).length
    : 0;

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-8">
      {/* Studio Control Banner */}
      <div className="bg-[#141414] text-[#E4E3E0] rounded-3xl p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <div className="flex items-center gap-2 text-orange-400 text-[10px] font-bold uppercase tracking-[0.2em]">
            <Languages className="w-3.5 h-3.5" />
            Hindi & English Dubbing Studio
          </div>
          <h3 className="text-2xl md:text-3xl font-black uppercase tracking-tight leading-none">
            Dual-Audio Anime Video
          </h3>
          <p className="text-sm text-[#E4E3E0]/70 leading-relaxed">
            Turns this story into an animated 16:9 anime episode with proper Devanagari Hindi and
            English voiceover dubbing, synchronized subtitles, and downloadable video files.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 bg-white/10 px-3 py-2.5 rounded-xl text-xs font-mono">
            <span className="opacity-70 uppercase">Scenes</span>
            <select
              value={sceneCount}
              onChange={(e) => setSceneCount(Number(e.target.value))}
              disabled={isGenerating || exportingTrack !== null}
              className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
            >
              {[3, 4, 5].map((n) => (
                <option key={n} value={n} className="text-black">
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 bg-white/10 px-3 py-2.5 rounded-xl text-xs font-mono">
            <span className="opacity-70 uppercase">Dub</span>
            <select
              value={genTrackMode}
              onChange={(e) => setGenTrackMode(e.target.value as "both" | "hi" | "en")}
              disabled={isGenerating || exportingTrack !== null}
              className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
            >
              <option value="both" className="text-black">
                HI + EN
              </option>
              <option value="hi" className="text-black">
                Hindi Only
              </option>
              <option value="en" className="text-black">
                English Only
              </option>
            </select>
          </label>

          <button
            onClick={handleGenerateAll}
            disabled={isGenerating || exportingTrack !== null}
            className="flex items-center gap-2.5 px-6 py-3 bg-orange-600 hover:bg-orange-500 text-white font-black uppercase text-xs tracking-widest rounded-xl transition-all disabled:opacity-60 cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {script ? "Regenerate Dub" : "Generate Dubbed Video"}
          </button>
        </div>
      </div>

      {/* Progress / Error Notices */}
      {isGenerating && generationStep && (
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-orange-50 border border-orange-200 text-orange-900 text-sm font-medium">
          <Loader2 className="w-4 h-4 animate-spin text-orange-600 shrink-0" />
          <span>{generationStep}</span>
        </div>
      )}

      {ttsNotice && (
        <div className="flex items-start justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{ttsNotice}</span>
          </div>
          <button
            onClick={() => setTtsNotice(null)}
            className="p-1 hover:bg-amber-100 rounded-lg transition-colors shrink-0"
            aria-label="Dismiss voiceover notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {imageNotice && (
        <div className="flex items-start justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{imageNotice}</span>
          </div>
          <button
            onClick={() => setImageNotice(null)}
            className="p-1 hover:bg-amber-100 rounded-lg transition-colors shrink-0"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-sm">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            onClick={() => setErrorMsg(null)}
            className="p-1 hover:bg-red-100 rounded-lg transition-colors"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!script && !isGenerating ? (
        <div className="border-2 border-dashed border-neutral-200 rounded-3xl p-12 md:p-16 text-center space-y-5 bg-neutral-50/60">
          <div className="w-16 h-16 rounded-2xl bg-[#141414] text-orange-400 flex items-center justify-center mx-auto">
            <Film className="w-8 h-8" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h4 className="text-xl font-black uppercase tracking-tight">Ready to Dub</h4>
            <p className="text-sm text-neutral-500">
              Click <strong>Generate Hindi + English Dub</strong> above to write the bilingual
              script, illustrate missing scenes, and record both Hindi (हिंदी) and English anime
              voiceovers.
            </p>
          </div>
        </div>
      ) : null}

      {script && (
        <div className="space-y-8">
          {/* Player Stage */}
          <div className="bg-[#0d0d0d] rounded-3xl overflow-hidden border border-neutral-800 shadow-2xl">
            <div className="relative aspect-video w-full bg-black">
              <canvas
                ref={canvasRef}
                width={VIDEO_WIDTH}
                height={VIDEO_HEIGHT}
                className="w-full h-full object-contain"
              />
              {exportingTrack && (
                <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-4 text-white p-6">
                  <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
                  <div className="text-center space-y-1">
                    <div className="font-black uppercase tracking-widest text-sm">
                      Rendering {exportingTrack === "hi" ? "Hindi" : "English"} Dubbed Video...
                    </div>
                    <div className="text-xs font-mono text-neutral-400">
                      {Math.round(exportProgress * 100)}% complete — recording audio & subtitles in
                      real time
                    </div>
                  </div>
                  <div className="w-64 h-2 bg-white/15 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-orange-500 transition-all duration-150"
                      style={{ width: `${Math.round(exportProgress * 100)}%` }}
                    />
                  </div>
                  <button
                    onClick={() => exportAbortRef.current?.abort()}
                    className="px-4 py-1.5 text-xs font-bold uppercase tracking-widest border border-white/25 rounded-lg hover:bg-white/10"
                  >
                    Cancel Export
                  </button>
                </div>
              )}
            </div>

            {/* Player Controls */}
            <div className="p-4 md:p-5 bg-[#141414] text-white space-y-4">
              {/* Scrubber */}
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono text-neutral-400 w-10 text-right">
                  {formatSeconds(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, timeline.totalDuration)}
                  step={0.05}
                  value={Math.min(currentTime, Math.max(0.1, timeline.totalDuration))}
                  onChange={handleScrub}
                  disabled={exportingTrack !== null}
                  className="flex-1 accent-orange-500 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-neutral-400 w-10">
                  {formatSeconds(timeline.totalDuration)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                {/* Transport */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleTogglePlay}
                    disabled={exportingTrack !== null}
                    className="flex items-center gap-2 px-5 py-2.5 bg-orange-600 hover:bg-orange-500 rounded-xl text-xs font-black uppercase tracking-widest transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {isPlaying ? "Pause" : "Play"}
                  </button>
                  <button
                    onClick={handleRestart}
                    disabled={exportingTrack !== null}
                    className="p-2.5 bg-white/10 hover:bg-white/20 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                    title="Restart"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                {/* Audio Track & Subtitles */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl">
                    <Volume2 className="w-3.5 h-3.5 text-orange-400 ml-2 mr-1" />
                    <button
                      onClick={() => setDubTrack("hi")}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        dubTrack === "hi"
                          ? "bg-orange-600 text-white"
                          : "text-neutral-300 hover:text-white"
                      }`}
                    >
                      हिंदी ({hiReadyCount}/{script.scenes.length})
                    </button>
                    <button
                      onClick={() => setDubTrack("en")}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        dubTrack === "en"
                          ? "bg-orange-600 text-white"
                          : "text-neutral-300 hover:text-white"
                      }`}
                    >
                      English ({enReadyCount}/{script.scenes.length})
                    </button>
                  </div>

                  <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl">
                    <Subtitles className="w-3.5 h-3.5 text-neutral-400 ml-2 mr-1" />
                    {(["both", "hi", "en", "off"] as SubtitleMode[]).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => setSubtitleMode(mode)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                          subtitleMode === mode
                            ? "bg-white text-[#141414]"
                            : "text-neutral-300 hover:text-white"
                        }`}
                      >
                        {mode === "both" ? "HI+EN" : mode === "hi" ? "HI" : mode === "en" ? "EN" : "OFF"}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setUseBrowserVoice((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                      useBrowserVoice
                        ? "border-orange-500/60 bg-orange-500/20 text-orange-300"
                        : "border-white/15 bg-white/5 text-neutral-400 hover:text-white"
                    }`}
                    title="Use device speech voice when Gemini TTS audio is unavailable"
                  >
                    Browser Voice {useBrowserVoice ? "On" : "Off"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Export Downloads */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              onClick={() => handleExportVideo("hi")}
              disabled={isGenerating || exportingTrack !== null}
              className="flex items-center justify-center gap-2 px-4 py-3.5 bg-[#141414] hover:bg-orange-600 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Hindi Video (.webm)
            </button>
            <button
              onClick={() => handleExportVideo("en")}
              disabled={isGenerating || exportingTrack !== null}
              className="flex items-center justify-center gap-2 px-4 py-3.5 bg-[#141414] hover:bg-orange-600 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              English Video (.webm)
            </button>
            <button
              onClick={() => handleDownloadAudio("hi")}
              disabled={isGenerating || hiReadyCount === 0}
              className="flex items-center justify-center gap-2 px-4 py-3.5 border border-[#141414] hover:bg-[#141414] hover:text-white text-[#141414] rounded-2xl text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              Hindi Audio (.wav)
            </button>
            <button
              onClick={() => handleDownloadAudio("en")}
              disabled={isGenerating || enReadyCount === 0}
              className="flex items-center justify-center gap-2 px-4 py-3.5 border border-[#141414] hover:bg-[#141414] hover:text-white text-[#141414] rounded-2xl text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              English Audio (.wav)
            </button>
          </div>

          {/* Bilingual Episode Script Editor */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200 pb-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-orange-600">
                  Dubbing Screenplay & Cast
                </div>
                <h4 className="text-xl font-black tracking-tight mt-0.5">
                  {script.titleHindi} <span className="text-neutral-400 font-medium">/</span>{" "}
                  {script.titleEnglish}
                </h4>
              </div>
              <div className="text-[11px] font-mono text-neutral-400 uppercase">
                Change setting, action, or line live
              </div>
            </div>

            {script.characterDesigns.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {script.characterDesigns.map((char) => (
                  <div
                    key={char.name}
                    className="flex items-center gap-2 px-3 py-1.5 bg-neutral-100 border border-neutral-200 rounded-lg text-xs"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                      style={{ backgroundColor: char.hairColor }}
                      title={`Hair ${char.hairColor}`}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                      style={{ backgroundColor: char.accentColor }}
                      title={`Accent ${char.accentColor}`}
                    />
                    <span className="font-bold uppercase tracking-wider">{char.name}</span>
                    <span className="text-[10px] font-mono text-neutral-500 capitalize">
                      {char.hairStyle}
                      {char.accessory !== "none" ? ` • ${char.accessory}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-4">
              {script.scenes.map((scene) => {
                const media = mediaById[scene.id];
                const isRegenHi = regenKey === `${scene.id}-hi`;
                const isRegenEn = regenKey === `${scene.id}-en`;
                const isRegenImg = regenKey === `${scene.id}-img`;

                return (
                  <div
                    key={scene.id}
                    className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 p-5 bg-neutral-50 border border-neutral-200 rounded-2xl"
                  >
                    {/* Thumbnail */}
                    <div className="space-y-2.5">
                      <div className="aspect-video rounded-xl overflow-hidden bg-[#141414] relative">
                        {media?.imageUrl ? (
                          <img
                            src={media.imageUrl}
                            alt={`Scene ${scene.sceneNumber}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1c1917] via-[#2e1a12] to-[#9a3412] text-white p-3 text-center gap-1">
                            <span className="text-[10px] font-mono uppercase tracking-widest text-orange-300">
                              Animated • {scene.setting}
                            </span>
                            <span className="font-black text-sm uppercase tracking-tight">
                              {scene.charactersInScene.map((c) => c.name).join(" & ") || scene.speaker}
                            </span>
                            <span className="text-[10px] font-mono text-white/70 capitalize">
                              {scene.action} • {scene.mood}
                            </span>
                          </div>
                        )}
                        <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/70 text-white text-[10px] font-mono font-bold rounded">
                          SCENE 0{scene.sceneNumber}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-center gap-1.5 py-2 border border-neutral-300 bg-white hover:border-[#141414] rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors cursor-pointer">
                          <Upload className="w-3 h-3" />
                          Upload
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleUploadImage(scene.id, file);
                            }}
                          />
                        </label>
                        <button
                          onClick={() => handleRegenerateImage(scene)}
                          disabled={isRegenImg || isGenerating}
                          className="flex items-center justify-center gap-1.5 py-2 border border-neutral-300 bg-white hover:border-[#141414] rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isRegenImg ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          AI Frame
                        </button>
                      </div>
                    </div>

                    {/* Bilingual lines & voice */}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          value={scene.speaker}
                          onChange={(e) =>
                            handleUpdateSceneField(scene.id, { speaker: e.target.value })
                          }
                          className="px-3 py-1.5 bg-[#141414] text-white rounded-lg text-xs font-bold uppercase tracking-wider w-40 focus:outline-none focus:ring-2 focus:ring-orange-500"
                          aria-label="Speaker name"
                        />
                        <select
                          value={scene.voice}
                          onChange={(e) =>
                            handleUpdateSceneField(scene.id, {
                              voice: e.target.value as DubbingVoice,
                            })
                          }
                          className="px-3 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-orange-500"
                          aria-label="Voice actor"
                        >
                          {DUBBING_VOICES.map((v) => (
                            <option key={v.value} value={v.value}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                        <span className="text-[11px] font-mono text-neutral-500 truncate max-w-xs">
                          {scene.emotion}
                        </span>
                      </div>

                      {/* Live story choreography controls */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-neutral-200 rounded-lg text-[11px]">
                          <span className="text-[10px] font-bold uppercase text-neutral-400">Scene</span>
                          <select
                            value={scene.setting}
                            onChange={(e) =>
                              handleUpdateSceneField(scene.id, {
                                setting: e.target.value as SceneSetting,
                              })
                            }
                            className="bg-transparent font-semibold text-neutral-800 focus:outline-none cursor-pointer"
                          >
                            {SCENE_SETTINGS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-neutral-200 rounded-lg text-[11px]">
                          <span className="text-[10px] font-bold uppercase text-neutral-400">Action</span>
                          <select
                            value={scene.action}
                            onChange={(e) =>
                              handleUpdateSceneField(scene.id, {
                                action: e.target.value as SceneAction,
                              })
                            }
                            className="bg-transparent font-semibold text-neutral-800 focus:outline-none cursor-pointer"
                          >
                            {SCENE_ACTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-neutral-200 rounded-lg text-[11px]">
                          <span className="text-[10px] font-bold uppercase text-neutral-400">Mood</span>
                          <select
                            value={scene.mood}
                            onChange={(e) =>
                              handleUpdateSceneField(scene.id, {
                                mood: e.target.value as SceneMood,
                              })
                            }
                            className="bg-transparent font-semibold text-neutral-800 focus:outline-none cursor-pointer"
                          >
                            {SCENE_MOODS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-orange-600">
                              हिंदी Dub Line
                            </span>
                            <button
                              onClick={() => handleRegenerateAudio(scene, "hi")}
                              disabled={isRegenHi || isGenerating}
                              className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-neutral-600 hover:text-orange-600 disabled:opacity-40 cursor-pointer"
                            >
                              {isRegenHi ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Re-dub HI
                            </button>
                          </div>
                          <textarea
                            value={scene.hindiLine}
                            onChange={(e) =>
                              handleUpdateSceneField(scene.id, { hindiLine: e.target.value })
                            }
                            rows={2}
                            className="w-full p-3 bg-white border border-neutral-200 rounded-xl text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                              English Dub Line
                            </span>
                            <button
                              onClick={() => handleRegenerateAudio(scene, "en")}
                              disabled={isRegenEn || isGenerating}
                              className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-neutral-600 hover:text-orange-600 disabled:opacity-40 cursor-pointer"
                            >
                              {isRegenEn ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Re-dub EN
                            </button>
                          </div>
                          <textarea
                            value={scene.englishLine}
                            onChange={(e) =>
                              handleUpdateSceneField(scene.id, { englishLine: e.target.value })
                            }
                            rows={2}
                            className="w-full p-3 bg-white border border-neutral-200 rounded-xl text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
