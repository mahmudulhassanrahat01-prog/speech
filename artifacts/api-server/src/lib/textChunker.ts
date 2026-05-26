const MAX_CHUNK_CHARS = 4000;

export function splitTextIntoChunks(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (trimmed.length <= MAX_CHUNK_CHARS) {
    return [trimmed];
  }

  const chunks: string[] = [];
  let remaining = trimmed;

  while (remaining.length > 0) {
    if (remaining.length <= MAX_CHUNK_CHARS) {
      chunks.push(remaining.trim());
      break;
    }

    let splitAt = MAX_CHUNK_CHARS;

    // Try to split at paragraph boundary first
    const paragraphBreak = remaining.lastIndexOf("\n\n", MAX_CHUNK_CHARS);
    if (paragraphBreak > MAX_CHUNK_CHARS * 0.5) {
      splitAt = paragraphBreak + 2;
    } else {
      // Try to split at sentence boundary (. ! ?)
      const sentenceEnd = Math.max(
        remaining.lastIndexOf(". ", MAX_CHUNK_CHARS),
        remaining.lastIndexOf("! ", MAX_CHUNK_CHARS),
        remaining.lastIndexOf("? ", MAX_CHUNK_CHARS),
        remaining.lastIndexOf(".\n", MAX_CHUNK_CHARS),
        remaining.lastIndexOf("!\n", MAX_CHUNK_CHARS),
        remaining.lastIndexOf("?\n", MAX_CHUNK_CHARS),
      );
      if (sentenceEnd > MAX_CHUNK_CHARS * 0.5) {
        splitAt = sentenceEnd + 1;
      } else {
        // Fall back to word boundary
        const wordBreak = remaining.lastIndexOf(" ", MAX_CHUNK_CHARS);
        if (wordBreak > MAX_CHUNK_CHARS * 0.3) {
          splitAt = wordBreak + 1;
        }
        // Last resort: hard split at MAX_CHUNK_CHARS
      }
    }

    const chunk = remaining.slice(0, splitAt).trim();
    if (chunk.length > 0) {
      chunks.push(chunk);
    }
    remaining = remaining.slice(splitAt).trim();
  }

  return chunks.filter((c) => c.length > 0);
}
