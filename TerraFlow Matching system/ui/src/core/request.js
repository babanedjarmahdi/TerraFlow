/**
 * Pure request-model: form state <-> MatchRequest serialization.
 * No DOM, no fetch — fully unit-testable. Knows nothing about any domain.
 */

export function emptyForm(descriptor) {
  return {
    sourceMode: "id",
    sourceId: "",
    inlineText: "",
    actorId: "",
    k: 20,
    minScore: 0,
    placement: "",
    strategyModel: "active", // active | heuristic | explicit
    explicitModelId: "",
    explicitModelVersion: 1,
    retrieval: "default",
    diversityEnabled: false,
    diversityAttribute: "",
    diversityMinDistinct: 2,
    explain: true,
    logPrediction: true,
    constraints: {}, // name -> { enabled: bool, valueText: string }
  };
}

export function formFromDescriptor(descriptor) {
  const form = emptyForm(descriptor);
  for (const c of descriptor?.constraints ?? []) {
    form.constraints[c.name] = { enabled: false, valueText: "" };
  }
  return form;
}

function parseLoose(text) {
  const t = String(text ?? "").trim();
  if (!t) return undefined;
  try { return JSON.parse(t); } catch { return t; } // bare words become strings
}

export function validate(form) {
  const errors = [];
  let inline = null;

  if (form.sourceMode === "id" && !form.sourceId.trim()) {
    errors.push({ field: "sourceId", message: "source entity id is required" });
  }
  if (form.sourceMode === "inline") {
    try {
      inline = JSON.parse(form.inlineText || "{}");
      if (!inline || typeof inline !== "object" || Array.isArray(inline)) throw new Error("object required");
    } catch {
      errors.push({ field: "inlineText", message: "inline source must be a JSON object" });
    }
  }
  const k = Math.floor(Number(form.k));
  if (!(k >= 1)) errors.push({ field: "k", message: "k must be a positive integer" });

  const minScore = Number(form.minScore);
  if (!(minScore >= 0 && minScore <= 1)) errors.push({ field: "minScore", message: "min score must be within 0..1" });

  if (form.strategyModel === "explicit") {
    if (!form.explicitModelId.trim()) errors.push({ field: "explicitModelId", message: "model id required for explicit selection" });
    const v = Math.floor(Number(form.explicitModelVersion));
    if (!(v >= 1)) errors.push({ field: "explicitModelVersion", message: "model version must be a positive integer" });
  }
  if (form.diversityEnabled && !form.diversityAttribute.trim()) {
    errors.push({ field: "diversityAttribute", message: "diversity attribute name required when enabled" });
  }

  const constraints = {};
  for (const [name, c] of Object.entries(form.constraints)) {
    if (!c.enabled) continue;
    constraints[name] = parseLoose(c.valueText);
  }

  if (errors.length) return { ok: false, errors };

  const request = { domain_will_be_set_by_caller: true };
  // caller injects domain (client layer owns it); build everything else:
  delete request.domain_will_be_set_by_caller;

  const out = {};
  out.k = k;
  out.min_score = minScore;
  if (form.actorId.trim()) out.actor_id = form.actorId.trim();
  if (form.placement.trim()) out.placement = form.placement.trim();

  if (form.sourceMode === "id") out.source = { id: form.sourceId.trim() };
  else out.source = { attributes: inline ?? {} };

  const strategy = {};
  if (form.strategyModel === "heuristic") strategy.model = "heuristic";
  else if (form.strategyModel === "explicit") strategy.model = { id: form.explicitModelId.trim(), version: Math.floor(Number(form.explicitModelVersion)) };
  if (form.retrieval.trim() && form.retrieval !== "default") strategy.retrieval = form.retrieval.trim();
  if (form.diversityEnabled) strategy.diversity = { attribute: form.diversityAttribute.trim(), min_distinct: Math.max(1, Math.floor(Number(form.diversityMinDistinct) || 1)) };
  if (!form.explain) strategy.explain = false;
  if (Object.keys(strategy).length) out.strategy = strategy;

  if (Object.keys(constraints).length) out.constraints = constraints;
  if (!form.logPrediction) out.options = { log_prediction: false };

  return { ok: true, request: out, errors: [] };
}
