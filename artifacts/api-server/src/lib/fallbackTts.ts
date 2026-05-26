import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { randomUUID } from "crypto";
import { logger } from "./logger";

// Unicode range for Bengali script
const BENGALI_REGEX = /[\u0980-\u09FF]/;

// Unicode ranges for other Indic scripts (future-proof)
const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const TAMIL_REGEX = /[\u0B80-\u0BFF]/;

export type DetectedLanguage = "bn" | "hi" | "ta" | "en";

export function detectLanguage(text: string): DetectedLanguage {
  if (BENGALI_REGEX.test(text)) return "bn";
  if (DEVANAGARI_REGEX.test(text)) return "hi";
  if (TAMIL_REGEX.test(text)) return "ta";
  return "en";
}

const VOICE_MAP: Record<DetectedLanguage, { voice: string; label: string }> = {
  bn: {
    voice: "bn-BD-NabanitaNeural",
    label: "Microsoft Edge TTS — Bengali (bn-BD-NabanitaNeural)",
  },
  hi: {
    voice: "hi-IN-SwaraNeural",
    label: "Microsoft Edge TTS — Hindi (hi-IN-SwaraNeural)",
  },
  ta: {
    voice: "ta-IN-PallaviNeural",
    label: "Microsoft Edge TTS — Tamil (ta-IN-PallaviNeural)",
  },
  en: {
    voice: "en-US-AriaNeural",
    label: "Microsoft Edge TTS — English (en-US-AriaNeural)",
  },
};

/** Synthesize a chunk using Edge TTS with a specific named voice */
export async function synthesizeWithEdgeVoice(
  text: string,
  voiceName: string,
): Promise<Buffer> {
  const tmpDir = path.join(os.tmpdir(), `edgetss-${randomUUID()}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioFilePath } = await tts.toFile(tmpDir, text);
    tts.close();

    const stat = await fs.stat(audioFilePath).catch(() => null);
    if (!stat || stat.size === 0) {
      throw new Error(
        `Edge TTS produced an empty audio file for voice "${voiceName}". ` +
          "The voice may not be available or the text may be unsupported.",
      );
    }

    const buffer = await fs.readFile(audioFilePath);
    if (buffer.length === 0) {
      throw new Error(`No audio data received from Edge TTS voice "${voiceName}".`);
    }
    return buffer;
  } catch (err) {
    logger.error({ err, voiceName }, "Edge TTS synthesis failed");
    throw new Error(
      `Edge TTS failed (voice: ${voiceName}): ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Auto-detect the language of `text` and synthesize using the appropriate
 * Edge TTS neural voice. Returns the buffer and a human-readable label
 * describing which engine and voice were used.
 */
export async function synthesizeChunkFallback(
  text: string,
): Promise<{ buffer: Buffer; voiceLabel: string }> {
  const lang = detectLanguage(text);
  const { voice, label } = VOICE_MAP[lang];

  logger.info({ lang, voice }, "Edge TTS fallback: selected voice for language");

  const buffer = await synthesizeWithEdgeVoice(text, voice);
  return { buffer, voiceLabel: label };
}

export function getFallbackLabel(text: string): string {
  const lang = detectLanguage(text);
  return VOICE_MAP[lang].label;
}

export const FALLBACK_ENGINE_LABEL =
  "Microsoft Edge TTS (ElevenLabs free-tier limit reached — audio quality may differ)";
