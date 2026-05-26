import { Router, type IRouter } from "express";
import {
  GenerateVoiceoverBody,
  GetVoiceoverStatusParams,
  DownloadVoiceoverParams,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";
import { splitTextIntoChunks } from "../lib/textChunker";
import { synthesizeChunk, ElevenLabsPlanError } from "../lib/elevenlabs";
import {
  synthesizeChunkFallback,
  synthesizeWithEdgeVoice,
  detectLanguage,
  FALLBACK_ENGINE_LABEL,
} from "../lib/fallbackTts";
import { mergeAudioBuffers } from "../lib/audioMerge";
import { createTask, getTask, updateTask } from "../lib/taskStore";

const router: IRouter = Router();

// Voice IDs prefixed with "edge://" are routed directly to Microsoft Edge TTS,
// bypassing ElevenLabs entirely (useful for languages ElevenLabs doesn't support
// well on free tier, e.g. Bengali).
const EDGE_PREFIX = "edge://";

const PREDEFINED_VOICES = [
  // ── ElevenLabs voices (English, fall back to Edge TTS automatically) ────────
  {
    id: "21m00Tcm4TlvDq8ikWAM",
    name: "Rachel — Female / English / Narration",
    description: "Calm, clear, and professional. Great for audiobooks.",
  },
  {
    id: "29vD33N1CtxCmqQRPOHJ",
    name: "Drew — Male / English / News",
    description: "Authoritative and trustworthy. Ideal for news content.",
  },
  {
    id: "pNInz6obpgmo5kwVteon",
    name: "Adam — Male / English / Deep Narration",
    description: "Deep, resonant, and emotionally engaging.",
  },
  {
    id: "piTKgcLEGmPEeTeEOQAJ",
    name: "Nicole — Female / English / Whisper",
    description: "Soft and intimate. Works beautifully for ASMR.",
  },
  // ── Microsoft Edge TTS — Bengali (direct, no ElevenLabs) ────────────────────
  {
    id: "edge://bn-BD-NabanitaNeural",
    name: "Nabanita — Female / Bengali (বাংলা)",
    description: "Microsoft Edge Neural TTS — high-quality Bengali female voice.",
  },
  {
    id: "edge://bn-BD-PradeepNeural",
    name: "Pradeep — Male / Bengali (বাংলা)",
    description: "Microsoft Edge Neural TTS — high-quality Bengali male voice.",
  },
  // ── Microsoft Edge TTS — Hindi (direct) ──────────────────────────────────────
  {
    id: "edge://hi-IN-SwaraNeural",
    name: "Swara — Female / Hindi (हिन्दी)",
    description: "Microsoft Edge Neural TTS — high-quality Hindi female voice.",
  },
  {
    id: "edge://hi-IN-MadhurNeural",
    name: "Madhur — Male / Hindi (हिन्दी)",
    description: "Microsoft Edge Neural TTS — high-quality Hindi male voice.",
  },
];

router.get("/voiceover/voices", (_req, res): void => {
  res.json(PREDEFINED_VOICES);
});

router.post("/voiceover/generate", async (req, res): Promise<void> => {
  const parsed = GenerateVoiceoverBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { text, voiceId } = parsed.data;

  if (!text || text.trim().length === 0) {
    res.status(400).json({ error: "Text transcript cannot be empty." });
    return;
  }

  // Edge TTS voices don't need an ElevenLabs key, but we still check it exists
  // for ElevenLabs paths so we can give a clear error early.
  const apiKey = process.env["ELEVENLABS_API_KEY"];
  const isEdgeVoice = voiceId.startsWith(EDGE_PREFIX);

  if (!isEdgeVoice && !apiKey) {
    res.status(500).json({
      error:
        "ElevenLabs API key is not configured. Please add ELEVENLABS_API_KEY to your secrets.",
    });
    return;
  }

  const task = createTask();

  runVoiceoverJob(task.taskId, text.trim(), voiceId, apiKey ?? "").catch(
    (err) => {
      logger.error({ err, taskId: task.taskId }, "Unexpected error in voiceover job");
      updateTask(task.taskId, {
        status: "failed",
        progress: 0,
        message: "An unexpected error occurred.",
        error: err instanceof Error ? err.message : String(err),
      });
    },
  );

  res.status(202).json({
    taskId: task.taskId,
    status: "pending",
    message: "Voiceover generation started.",
  });
});

router.get("/voiceover/status/:taskId", (req, res): void => {
  const params = GetVoiceoverStatusParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const task = getTask(params.data.taskId);
  if (!task) {
    res.status(404).json({ error: "Task not found." });
    return;
  }

  const downloadUrl =
    task.status === "completed"
      ? `/api/voiceover/download/${task.taskId}`
      : null;

  res.json({
    taskId: task.taskId,
    status: task.status,
    progress: task.progress,
    message: task.message,
    totalChunks: task.totalChunks,
    currentChunk: task.currentChunk,
    downloadUrl,
    error: task.error,
    usedFallback: task.usedFallback,
    fallbackWarning: task.fallbackWarning,
  });
});

router.get("/voiceover/download/:taskId", (req, res): void => {
  const params = DownloadVoiceoverParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const task = getTask(params.data.taskId);
  if (!task) {
    res.status(404).json({ error: "Task not found." });
    return;
  }

  if (task.status !== "completed" || !task.audioBuffer) {
    res.status(404).json({ error: "Voiceover is not ready for download yet." });
    return;
  }

  res.set({
    "Content-Type": "audio/mpeg",
    "Content-Disposition": 'attachment; filename="voiceover.mp3"',
    "Content-Length": task.audioBuffer.length.toString(),
  });
  res.send(task.audioBuffer);
});

// ── Synthesis helpers ─────────────────────────────────────────────────────────

/**
 * Synthesize one chunk via ElevenLabs, with automatic fallback to Edge TTS
 * if a plan-restriction error is received.  Also guards against mismatched
 * language: if the chunk contains Bengali/Devanagari/Tamil characters but the
 * selected voice is an English ElevenLabs voice, we skip straight to the
 * language-appropriate Edge TTS voice.
 */
async function synthesizeChunkSmart(
  text: string,
  voiceId: string,
  apiKey: string,
  taskId: string,
  chunkNum: number,
  totalChunks: number,
): Promise<{ buffer: Buffer; usedFallback: boolean; fallbackLabel: string | null }> {
  const lang = detectLanguage(text);

  // If the selected voice is an ElevenLabs ID but the text is in a non-English
  // script, go straight to the language-matched Edge TTS voice to avoid a
  // guaranteed failure.
  if (!voiceId.startsWith(EDGE_PREFIX) && lang !== "en") {
    logger.info(
      { taskId, chunkNum, lang },
      "Non-English script detected with ElevenLabs voice — routing directly to Edge TTS",
    );
    updateTask(taskId, {
      message: `Detected ${lang.toUpperCase()} text — using Edge TTS for chunk ${chunkNum} of ${totalChunks}...`,
      usedFallback: true,
    });
    const { buffer, voiceLabel } = await synthesizeChunkFallback(text);
    return { buffer, usedFallback: true, fallbackLabel: voiceLabel };
  }

  // Direct Edge TTS path (voice ID starts with "edge://")
  if (voiceId.startsWith(EDGE_PREFIX)) {
    const edgeVoiceName = voiceId.slice(EDGE_PREFIX.length);
    const buffer = await synthesizeWithEdgeVoice(text, edgeVoiceName);
    return { buffer, usedFallback: false, fallbackLabel: null };
  }

  // Normal ElevenLabs path with fallback on plan errors
  try {
    const buffer = await synthesizeChunk(text, voiceId, apiKey);
    return { buffer, usedFallback: false, fallbackLabel: null };
  } catch (err) {
    if (err instanceof ElevenLabsPlanError) {
      logger.warn(
        { taskId, chunkNum, totalChunks, voiceId },
        "ElevenLabs plan error — switching to Edge TTS fallback",
      );
      updateTask(taskId, {
        message: `ElevenLabs plan limit reached. Switching to Edge TTS for chunk ${chunkNum} of ${totalChunks}...`,
        usedFallback: true,
        fallbackWarning: FALLBACK_ENGINE_LABEL,
      });
      const { buffer, voiceLabel } = await synthesizeChunkFallback(text);
      return { buffer, usedFallback: true, fallbackLabel: voiceLabel };
    }
    throw err;
  }
}

async function runVoiceoverJob(
  taskId: string,
  text: string,
  voiceId: string,
  apiKey: string,
): Promise<void> {
  const chunks = splitTextIntoChunks(text);
  const totalChunks = chunks.length;
  const isEdgeVoice = voiceId.startsWith(EDGE_PREFIX);

  logger.info({ taskId, totalChunks, voiceId, isEdgeVoice }, "Starting voiceover job");

  updateTask(taskId, {
    status: "processing",
    progress: 0,
    message: `Starting synthesis of ${totalChunks} chunk${totalChunks > 1 ? "s" : ""}...`,
    totalChunks,
    currentChunk: 0,
  });

  const audioBuffers: Buffer[] = [];
  let jobUsedFallback = false;
  let jobFallbackLabel: string | null = null;

  for (let i = 0; i < chunks.length; i++) {
    const chunkNum = i + 1;

    updateTask(taskId, {
      status: "processing",
      progress: Math.round((i / totalChunks) * 90),
      message: `Processing chunk ${chunkNum} of ${totalChunks}...`,
      currentChunk: chunkNum,
    });

    const { buffer, usedFallback, fallbackLabel } = await synthesizeChunkSmart(
      chunks[i],
      voiceId,
      apiKey,
      taskId,
      chunkNum,
      totalChunks,
    );

    if (usedFallback) {
      jobUsedFallback = true;
      if (fallbackLabel) jobFallbackLabel = fallbackLabel;
    }
    audioBuffers.push(buffer);

    updateTask(taskId, {
      progress: Math.round(((i + 1) / totalChunks) * 90),
      message: `Chunk ${chunkNum} of ${totalChunks} complete.`,
      currentChunk: chunkNum,
    });
  }

  const finalBuffer =
    audioBuffers.length > 1
      ? await (async () => {
          updateTask(taskId, {
            status: "merging",
            progress: 92,
            message: "Merging audio tracks...",
          });
          return mergeAudioBuffers(audioBuffers);
        })()
      : audioBuffers[0];

  const finalWarning = jobUsedFallback
    ? (jobFallbackLabel ?? FALLBACK_ENGINE_LABEL)
    : null;

  updateTask(taskId, {
    status: "completed",
    progress: 100,
    message: "Voiceover complete. Ready for playback and download.",
    audioBuffer: finalBuffer,
    usedFallback: jobUsedFallback || null,
    fallbackWarning: finalWarning,
  });

  logger.info({ taskId, usedFallback: jobUsedFallback }, "Voiceover job completed");
}

export default router;
