/**
 * Deterministic, offline token estimator.
 *
 * Agents tokenize with different BPE vocabularies (o200k, cl100k, SentencePiece,
 * ...), so no single count is "correct" for every target. We use a deterministic
 * approximation that tracks GPT-style BPE counts closely enough for budget
 * gating, costs no dependency, and produces byte-identical results across
 * machines (NFR: determinism). The estimate is documented as an approximation;
 * a pluggable exact tokenizer is a future adapter concern.
 *
 * The heuristic splits on a tiktoken-like pattern, then charges fractional
 * tokens for long runs, which is where naive "chars / 4" diverges most.
 */

const TOKEN_PATTERN =
  /'(?:[sdmt]|ll|ve|re)|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]+|\s+/gu;

/** Average characters per BPE token for a long alphanumeric run. */
const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  let tokens = 0;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const piece = match[0];

    if (/^\s+$/u.test(piece)) {
      // Whitespace is usually absorbed into the following token; charge only for
      // runs longer than a single separator (e.g. deep indentation).
      tokens += Math.max(0, Math.ceil((piece.length - 1) / CHARS_PER_TOKEN));
      continue;
    }

    if (piece.length <= CHARS_PER_TOKEN) {
      tokens += 1;
    } else {
      tokens += Math.ceil(piece.length / CHARS_PER_TOKEN);
    }
  }

  return tokens;
}
