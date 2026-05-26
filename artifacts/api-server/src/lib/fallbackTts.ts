import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { randomUUID } from "crypto";
import { logger } from "./logger";

// Good free Edge TTS voices
const FALLBACK_VOICES = [
  "en-US-GuyNeural",
  "en-US-AriaNeural",
  "en-US-JennyNeural",
];

export async function synthesizeChunkFallback(text: string): Promise<Buffer> {
  const tmpDir = path.join(os.tmpdir(), `edgetss-${randomUUID()}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(
      FALLBACK_VOICES[0],
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    );

    const { audioFilePath } = await tts.toFile(tmpDir, text);
    tts.close();

    const buffer = await fs.readFile(audioFilePath);
    return buffer;
  } catch (err) {
    logger.error({ err }, "Edge TTS fallback failed");
    throw new Error(
      `Edge TTS fallback failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export const FALLBACK_ENGINE_LABEL =
  "Microsoft Edge TTS (ElevenLabs free-tier limit reached — audio quality may differ)";
