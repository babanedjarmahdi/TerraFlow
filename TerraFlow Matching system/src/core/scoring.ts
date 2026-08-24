import { clamp } from "../util.ts";

export interface AlphaCurve {
  minEvents: number;
  fullEvents: number;
}

/**
 * Trust curve: below minEvents the deterministic heuristic dominates,
 * above fullEvents the learned model fully owns ranking.
 */
export function alphaFor(curve: AlphaCurve, informativeEvents: number): number {
  if (informativeEvents <= 0) return 0;
  const span = curve.fullEvents - curve.minEvents;
  if (span <= 0) return informativeEvents >= curve.minEvents ? 1 : 0;
  return clamp((informativeEvents - curve.minEvents) / span, 0, 1);
}

export function blendScore(alpha: number, modelScore: number | null, heuristicScore: number): number {
  if (modelScore == null || Number.isNaN(modelScore)) return heuristicScore;
  return alpha * modelScore + (1 - alpha) * heuristicScore;
}
