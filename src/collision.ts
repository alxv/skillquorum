import type { CollisionPair, Skill } from "./types.js";

/**
 * Lexical trigger-collision scan.
 *
 * This is a deterministic, offline *proxy* for how an agent routes a prompt to a
 * skill. It measures vocabulary overlap between skill descriptions; it does not
 * run a model. Two skills that collide in meaning while sharing no words will
 * read clean here (documented limitation). A hit is strong evidence of a real
 * collision; a clean result is a floor, not a guarantee.
 *
 * We report two numbers per pair:
 *  - `similarity`: symmetric cosine over TF-IDF vectors.
 *  - `worstVictim`: the larger of the two directional overlaps, i.e. the biggest
 *    share of either skill's own distinctive terms claimed by the other. Unlike
 *    a roster-wide hijack rate, this does not shrink as the roster grows, so a
 *    skill that fully shadows one victim is still caught in a large roster.
 */

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "with", "when",
  "use", "this", "skill", "that", "is", "are", "it", "you", "your", "user",
  "wants", "asks", "help", "helps", "using", "used", "about", "if", "as", "by",
]);

// Very small Porter-style suffix stripper: enough to unify plural/participle
// forms ("migrations" / "migrating" -> "migrat") without a dependency.
function stem(token: string): string {
  let t = token;
  for (const suffix of ["ing", "ers", "er", "ed", "es", "s"]) {
    if (t.length > suffix.length + 2 && t.endsWith(suffix)) {
      t = t.slice(0, -suffix.length);
      break;
    }
  }
  return t;
}

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().matchAll(/[a-z0-9]+/gu);
  const tokens: string[] = [];
  for (const match of matches) {
    const word = match[0];
    if (word.length < 3 || STOP_WORDS.has(word)) {
      continue;
    }
    tokens.push(stem(word));
  }
  return tokens;
}

interface SkillVector {
  name: string;
  /** Term -> term frequency within this skill's description. */
  termFrequency: Map<string, number>;
}

function buildVector(skill: Skill): SkillVector {
  const text = skill.frontmatter?.description ?? "";
  const termFrequency = new Map<string, number>();
  for (const token of tokenize(text)) {
    termFrequency.set(token, (termFrequency.get(token) ?? 0) + 1);
  }
  return { name: skill.name, termFrequency };
}

function inverseDocumentFrequency(vectors: SkillVector[]): Map<string, number> {
  const documentCount = vectors.length;
  const docsWithTerm = new Map<string, number>();
  for (const vector of vectors) {
    for (const term of vector.termFrequency.keys()) {
      docsWithTerm.set(term, (docsWithTerm.get(term) ?? 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  for (const [term, count] of docsWithTerm) {
    // Smoothed idf, always positive so shared rare terms dominate.
    idf.set(term, Math.log((documentCount + 1) / (count + 1)) + 1);
  }
  return idf;
}

function weightedVector(
  vector: SkillVector,
  idf: Map<string, number>,
): Map<string, number> {
  const weighted = new Map<string, number>();
  for (const [term, tf] of vector.termFrequency) {
    weighted.set(term, tf * (idf.get(term) ?? 0));
  }
  return weighted;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  for (const [term, weight] of a) {
    const other = b.get(term);
    if (other !== undefined) {
      dot += weight * other;
    }
  }
  const magnitude = (v: Map<string, number>): number =>
    Math.sqrt([...v.values()].reduce((sum, w) => sum + w * w, 0));
  const denom = magnitude(a) * magnitude(b);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Directional overlap: the share of `self`'s own term frequency that `other`
 * also carries. Computed on raw per-skill term frequencies, NOT idf-weighted
 * vectors, so the value depends only on the two skills in the pair and is
 * invariant to the size and contents of the rest of the roster — the property
 * that makes worst-victim trustworthy as the roster grows.
 */
function directionalOverlap(
  self: Map<string, number>,
  other: Map<string, number>,
): number {
  let shared = 0;
  let total = 0;
  for (const [term, frequency] of self) {
    total += frequency;
    if (other.has(term)) {
      shared += frequency;
    }
  }
  return total === 0 ? 0 : shared / total;
}

export function scanCollisions(
  skills: Skill[],
  threshold: number,
): CollisionPair[] {
  const vectors = skills.map(buildVector);
  const idf = inverseDocumentFrequency(vectors);
  const entries = vectors.map((v) => ({
    name: v.name,
    termFrequency: v.termFrequency,
    weights: weightedVector(v, idf),
  }));

  const pairs: CollisionPair[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const left = entries[i];
      const right = entries[j];
      if (left === undefined || right === undefined) {
        continue;
      }

      // Similarity is idf-weighted (roster-relative, used only for the gate).
      const similarity = cosine(left.weights, right.weights);
      if (similarity < threshold) {
        continue;
      }

      // Worst-victim is pairwise and roster-invariant (see directionalOverlap).
      const worstVictim = Math.max(
        directionalOverlap(left.termFrequency, right.termFrequency),
        directionalOverlap(right.termFrequency, left.termFrequency),
      );
      const sharedTerms = [...left.termFrequency.keys()]
        .filter((term) => right.termFrequency.has(term))
        .sort();

      pairs.push({
        a: left.name,
        b: right.name,
        similarity: Number(similarity.toFixed(4)),
        worstVictim: Number(worstVictim.toFixed(4)),
        sharedTerms,
      });
    }
  }

  pairs.sort((x, y) => y.worstVictim - x.worstVictim || y.similarity - x.similarity);
  return pairs;
}
