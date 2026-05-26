import { Router, type IRouter } from "express";
import {
  GenerateVoiceoverBody,
  GetVoiceoverStatusParams,
  DownloadVoiceoverParams,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";
import { splitTextIntoChunks } from "../lib/textChunker";
import { synthesizeChunk } from "../lib/elevenlabs";
import { mergeAudioBuffers } from "../lib/audioMerge";
import { createTask, getTask, updateTask } from "../lib/taskStore";

const router: IRouter = Router();

const PREDEFINED_VOICES = [
  {
    id: "21m00Tcm4TlvDq8ikWAM",
    name: "Rachel — Female / US / Narration",
    description: "Calm, clear, and professional. Great for audiobooks and narration.",
  },
  {
    id: "29vD33N1CtxCmqQRPOHJ",
    name: "Drew — Male / US / News",
    description: "Authoritative and trustworthy. Ideal for news and documentary content.",
  },
  {
    id: "2EiwX9f2maCO1pH7aRGW",
    name: "Clyde — Male / US / Video Games",
    description: "Warm and expressive with character depth.",
  },
  {
    id: "pNInz6obpgmo5kwVteon",
    name: "Adam — Male / US / Narration (Deep)",
    description: "Deep, resonant, and emotionally engaging. Perfect for dramatic storytelling.",
  },
  {
    id: "piTKgcLEGmPEeTeEOQAJ",
    name: "Nicole — Female / US / Whisper",
    description: "Soft and intimate. Works beautifully for ASMR and close narration.",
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

  const apiKey = process.env["ELEVENLABS_API_KEY"];
  if (!apiKey) {
    res.status(500).json({
      error:
        "ElevenLabs API key is not configured. Please add ELEVENLABS_API_KEY to your secrets.",
    });
    return;
  }

  const task = createTask();

  // Start background processing
  runVoiceoverJob(task.taskId, text.trim(), voiceId, apiKey).catch((err) => {
    logger.error({ err, taskId: task.taskId }, "Unexpected error in voiceover job");
    updateTask(task.taskId, {
      status: "failed",
      progress: 0,
      message: "An unexpected error occurred.",
      error: err instanceof Error ? err.message : String(err),
    });
  });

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

async function runVoiceoverJob(
  taskId: string,
  text: string,
  voiceId: string,
  apiKey: string,
): Promise<void> {
  const chunks = splitTextIntoChunks(text);
  const totalChunks = chunks.length;

  logger.info({ taskId, totalChunks }, "Starting voiceover job");

  updateTask(taskId, {
    status: "processing",
    progress: 0,
    message: `Starting synthesis of ${totalChunks} chunk${totalChunks > 1 ? "s" : ""}...`,
    totalChunks,
    currentChunk: 0,
  });

  const audioBuffers: Buffer[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunkNum = i + 1;
    const progressAtStart = Math.round((i / totalChunks) * 90);

    updateTask(taskId, {
      status: "processing",
      progress: progressAtStart,
      message: `Processing chunk ${chunkNum} of ${totalChunks}...`,
      currentChunk: chunkNum,
    });

    logger.info({ taskId, chunkNum, totalChunks }, "Synthesizing chunk");

    const buffer = await synthesizeChunk(chunks[i], voiceId, apiKey);
    audioBuffers.push(buffer);

    const progressAfter = Math.round(((i + 1) / totalChunks) * 90);
    updateTask(taskId, {
      progress: progressAfter,
      message: `Chunk ${chunkNum} of ${totalChunks} complete.`,
      currentChunk: chunkNum,
    });
  }

  // Merge
  if (audioBuffers.length > 1) {
    updateTask(taskId, {
      status: "merging",
      progress: 92,
      message: "Merging audio tracks...",
    });

    logger.info({ taskId, totalChunks }, "Merging audio buffers");
    const merged = await mergeAudioBuffers(audioBuffers);

    updateTask(taskId, {
      status: "completed",
      progress: 100,
      message: "Voiceover complete. Ready for playback and download.",
      audioBuffer: merged,
    });
  } else {
    updateTask(taskId, {
      status: "completed",
      progress: 100,
      message: "Voiceover complete. Ready for playback and download.",
      audioBuffer: audioBuffers[0],
    });
  }

  logger.info({ taskId }, "Voiceover job completed");
}

export default router;
