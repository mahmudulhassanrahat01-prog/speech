import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { randomUUID } from "crypto";
import { logger } from "./logger";

const execFileAsync = promisify(execFile);

export async function mergeAudioBuffers(buffers: Buffer[]): Promise<Buffer> {
  if (buffers.length === 0) {
    throw new Error("No audio buffers to merge");
  }

  if (buffers.length === 1) {
    return buffers[0];
  }

  const tmpDir = path.join(os.tmpdir(), `voiceover-${randomUUID()}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    // Write each chunk as a temp file
    const chunkPaths: string[] = [];
    for (let i = 0; i < buffers.length; i++) {
      const chunkPath = path.join(tmpDir, `chunk_${i}.mp3`);
      await fs.writeFile(chunkPath, buffers[i]);
      chunkPaths.push(chunkPath);
    }

    // Write a concat list file for ffmpeg
    const listPath = path.join(tmpDir, "list.txt");
    const listContent = chunkPaths.map((p) => `file '${p}'`).join("\n");
    await fs.writeFile(listPath, listContent);

    // Output path
    const outputPath = path.join(tmpDir, "final.mp3");

    // Run ffmpeg concat
    await execFileAsync("ffmpeg", [
      "-f", "concat",
      "-safe", "0",
      "-i", listPath,
      "-c", "copy",
      outputPath,
    ]);

    const merged = await fs.readFile(outputPath);
    return merged;
  } finally {
    // Clean up temp dir
    fs.rm(tmpDir, { recursive: true, force: true }).catch((err) => {
      logger.warn({ err }, "Failed to clean up temp audio dir");
    });
  }
}
