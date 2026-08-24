/**
 * Pure request-model: user-facing choices ⇄ MatchRequest serialization.
 * The UI speaks in plain options ("smart ranking", "results count"); this module
 * translates them into the engine's request vocabulary. No DOM, no fetch.
 */

export function emptyForm() {
  return {
    sourceMode: "pick",        // pick | custom
    sourceId: "",
    inlineText: "",
    k: 10,
    minScorePct: 0,            // user-facing percent floor
    rankMode: "smart",         // smart (engine default blend) | rules (deterministic only)
  };
}

export function validate(form) {
  const errors = [];

  let inline = null;
  if (form.sourceMode === "pick") {
    if (!String(form.sourceId ?? "").trim()) errors.push({ field: "sourceId", message: "choose what to match" });
  } else {
    try {
      inline = JSON.parse(form.inlineText || "{}");
      if (!inline || typeof inline !== "object" || Array.isArray(inline)) throw new Error("object required");
    } catch {
      errors.push({ field: "inlineText", message: "custom description must be a JSON object" });
    }
  }

  const k = Math.floor(Number(form.k));
  if (!(k >= 1 && k <= 100)) errors.push({ field: "k", message: "results count must be between 1 and 100" });

  const pct = Number(form.minScorePct);
  if (!(pct >= 0 && pct <= 100)) errors.push({ field: "minScorePct", message: "minimum match must be between 0 and 100%" });

  if (errors.length) return { ok: false, errors };

  const request = {};
  request.k = k;
  if (pct > 0) request.min_score = pct / 100;
  if (form.sourceMode === "pick") request.source = { id: String(form.sourceId).trim() };
  else request.source = { attributes: inline ?? {} };

  if (form.rankMode === "rules") request.strategy = { model: "heuristic" };

  return { ok: true, request, errors: [] };
}
