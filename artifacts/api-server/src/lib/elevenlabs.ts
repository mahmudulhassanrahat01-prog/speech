import { logger } from "./logger";

const ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1";

export interface ElevenLabsVoice {
  voice_id: string;
  name: string;
}

/** Thrown specifically when ElevenLabs returns a 402 / paid_plan_required error */
export class ElevenLabsPlanError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "ElevenLabsPlanError";
  }
}

export async function synthesizeChunk(
  text: string,
  voiceId: string,
  apiKey: string,
): Promise<Buffer> {
  const url = `${ELEVENLABS_API_BASE}/text-to-speech/${voiceId}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.85,
      },
    }),
  });

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    let errorCode = "";
    try {
      const json = (await response.json()) as {
        detail?: { status?: string; message?: string } | string;
      };
      if (typeof json.detail === "object" && json.detail !== null) {
        errorCode = json.detail.status ?? "";
        errorDetail = json.detail.message ?? JSON.stringify(json.detail);
      } else {
        errorDetail = String(json.detail ?? JSON.stringify(json));
      }
    } catch {
      // ignore parse failure
    }

    if (response.status === 401) {
      throw new Error(
        "Invalid ElevenLabs API key. Please check your ELEVENLABS_API_KEY secret.",
      );
    }
    if (
      response.status === 402 ||
      errorCode === "paid_plan_required" ||
      errorDetail.toLowerCase().includes("paid_plan_required") ||
      errorDetail.toLowerCase().includes("paid plan")
    ) {
      throw new ElevenLabsPlanError(
        `ElevenLabs requires a paid plan for this voice (${voiceId}). Falling back to Edge TTS.`,
      );
    }
    if (response.status === 422 || response.status === 400) {
      throw new Error(`ElevenLabs rejected the request: ${errorDetail}`);
    }
    if (response.status === 429) {
      throw new Error(
        "ElevenLabs API rate limit or credit exhaustion. Please check your account.",
      );
    }
    if (response.status === 404) {
      throw new ElevenLabsPlanError(
        `Voice ID "${voiceId}" was not found. Falling back to Edge TTS.`,
      );
    }

    throw new Error(`ElevenLabs API error: ${errorDetail}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function listElevenLabsVoices(
  apiKey: string,
): Promise<ElevenLabsVoice[]> {
  const response = await fetch(`${ELEVENLABS_API_BASE}/voices`, {
    headers: { "xi-api-key": apiKey },
  });

  if (!response.ok) {
    logger.warn({ status: response.status }, "Failed to fetch ElevenLabs voices");
    return [];
  }

  const json = (await response.json()) as { voices?: ElevenLabsVoice[] };
  return json.voices ?? [];
}
