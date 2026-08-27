import config from "../config.ts";
import { clamp, HttpError, log, nowIso, uid } from "../util.ts";
import { alphaFor, blendScore } from "./scoring.ts";
import type {
  Entity,
  EventSinkLike,
  FeatureVector,
  MatchItem,
  MatchRequest,
  MatchResult,
  ModelRef,
  Retriever,
} from "../contracts.ts";

interface ScoredCandidate {
  target: Entity;
  heuristic: ReturnType<NonNullable<
    import("../contracts.ts").DomainAdapter["heuristic"]
  >>;
  vector: FeatureVector;
  predictionScore: number | null;
  factors: import("../contracts.ts").Factor[] | undefined;
  score: number;
}

export async function match(
  deps: import("../contracts.ts").EngineDeps,
  request: MatchRequest,
): Promise<MatchResult> {
  const started = Date.now();

  const domain = deps.getDomain(request.domain);
  if (!domain) throw new HttpError(404, "unknown_domain", `no domain registered named "${request.domain}"`);
  if (!request?.source || typeof request.source !== "object") {
    throw new HttpError(400, "invalid_source", "request.source is required");
  }

  let source: Entity;
  if ("id" in request.source && typeof request.source.id === "string" && request.source.id) {
    const doc = await deps.store.collection<{ id: string }>(domain.sourceCollection).get(request.source.id);
    if (!doc) throw new HttpError(404, "source_not_found", `${domain.sourceCollection}/${request.source.id}`);
    source = doc as Entity;
  } else {
    const attrs = (request.source as { attributes?: Record<string, unknown> }).attributes ?? {};
    source = domain.normalizeSource ? domain.normalizeSource(attrs) : { id: uid(), type: domain.sourceType, attributes: attrs };
  }

  const helpers = domain.prepareContext ? await domain.prepareContext(source, deps) : {};

  const retrievalName = request.strategy?.retrieval ?? "default";
  const factory = domain.retrievers?.[retrievalName];
  const retriever = factory
    ? factory(deps)
    : ({
        name: "default_all",
        async retrieve(ctx) {
          return deps.store.collection<{ id: string }>(ctx.domain.targetCollection).list() as Promise<Entity[]>;
        },
      } satisfies Retriever);

  const candidates = (await retriever.retrieve({ source, domain, request, limit: config.recommend.candidateLimit })).slice(
    0,
    config.recommend.candidateLimit,
  );

  let excludedByConstraints = 0;
  const viable: Entity[] = [];
  for (const target of candidates) {
    let violated = false;
    for (const c of domain.constraints) {
      const value = request.constraints?.[c.name];
      if (value === undefined) continue;
      if (c.evaluate(target, value, { source, context: request.context })) { violated = true; break; }
    }
    if (violated) excludedByConstraints++;
    else viable.push(target);
  }

  const schema = domain.featureSchema;
  const buildVector = (target: Entity): FeatureVector => {
    const values = schema.defs.map((d) => {
      try {
        const v = d.compute({ source, target, context: request.context, helpers });
        return Number.isFinite(v) ? v : 0;
      } catch {
        return 0;
      }
    });
    return { schemaVersion: schema.version, schemaHash: schema.hash, names: schema.names, values };
  };

  const taxonomy = domain.eventTaxonomy;
  const informativeTypes = taxonomy.filter((t) => t.kind === "engagement" || t.kind === "outcome").map((t) => t.type);
  const informativeEvents =
    request.actor_id && deps.sink ? deps.sink.countByActor(request.actor_id, informativeTypes) : 0;
  const alpha = domain.alpha ? domain.alpha(informativeEvents) : alphaFor(config.alpha, informativeEvents);

  const wantModel = request.strategy?.model !== "heuristic";
  const resolution = wantModel
    ? await deps.getModel(request.domain, request.strategy?.model)
    : ({ model: null, warning: "selector=heuristic" } as const);
  const model = resolution.model;
  if (!model && resolution.warning && resolution.warning !== "no_active_model") {
    log("warn", `model unavailable → heuristic fallback`, { domain: request.domain, reason: resolution.warning });
  }

  const scored: ScoredCandidate[] = viable.map((target) => {
    const heuristic = domain.heuristic(source, target, { context: request.context, helpers });
    const vector = buildVector(target);
    let predictionScore: number | null = null;
    let factors: ScoredCandidate["factors"];
    if (model) {
      const p = model.predict(vector);
      predictionScore = Number.isFinite(p.score) ? p.score : null;
      factors = p.factors;
    }
    return { target, heuristic, vector, predictionScore, factors, score: blendScore(alpha, predictionScore, heuristic.score) };
  });

  scored.sort((a, b) => b.score - a.score);

  const k = clamp(Math.floor(request.k ?? config.recommend.defaultK), 1, config.recommend.maxK);
  const minScore = Math.max(0, Math.min(1, request.min_score ?? 0));
  const eligible = scored.filter((s) => s.score >= minScore);

  let selected = eligible.slice(0, k);
  const diversity = request.strategy?.diversity;
  if (diversity && diversity !== "none" && diversity.attribute) {
    const cap = Math.max(1, diversity.min_distinct ?? 1);
    const counts = new Map<unknown, number>();
    const kept: typeof selected = [];
    const rest: typeof selected = [];
    for (const s of selected) {
      const v = s.target.attributes[diversity.attribute];
      const n = counts.get(v) ?? 0;
      if (n < cap) { counts.set(v, n + 1); kept.push(s); } else rest.push(s);
    }
    selected = [...kept, ...rest].slice(0, selected.length);
  }

  const listId = uid();
  const items: MatchItem[] = selected.map((s) => {
    const item: MatchItem = {
      target_id: s.target.id,
      score: Math.round(s.score * 10000) / 10000,
      percent: Math.round(clamp(s.score * 100, 0, 100)),
      breakdown: s.heuristic.breakdown,
      tags: s.heuristic.tags,
    };
    if (request.strategy?.explain !== false) {
      item.explanation = {
        score: s.score,
        factors: s.factors?.slice(0, 6),
        tags: s.heuristic.tags,
        text: domain.explain?.({
          factors: s.factors,
          breakdown: s.heuristic.breakdown,
          source,
          target: s.target,
        }),
      };
    }
    return item;
  });

  const exposureType = taxonomy.find((t) => t.kind === "exposure")?.type;
  const shouldLog =
    request.actor_id && exposureType && deps.sink && request.options?.log_prediction !== false && items.length > 0;
  if (shouldLog) {
    const sink: EventSinkLike = deps.sink!;
    for (let i = 0; i < selected.length; i++) {
      const s = selected[i];
      const modelRef: ModelRef | null = model
        ? { model_id: model.artifact.model_id, version: model.artifact.version }
        : null;
      const res = sink.ingest({
        event_id: uid(),
        occurred_at: nowIso(),
        schema_version: 1,
        domain: domain.name,
        actor_id: request.actor_id,
        source_id: source.id,
        target_id: s.target.id,
        event_type: exposureType!,
        context: { placement: request.placement, list_id: listId },
        serving: {
          model_ref: modelRef,
          position: i,
          list_id: listId,
          propensity: 1,
          alpha,
          feature_schema_hash: schema.hash,
          feature_values: s.vector.values,
          feature_names: schema.names,
        },
      });
      if (!res.ok) log("debug", `exposure not logged: ${res.reason}`);
    }
  }

  return {
    list_id: listId,
    domain: domain.name,
    model: model ? { model_id: model.artifact.model_id, version: model.artifact.version } : null,
    fallback: model && alpha >= 0.5 ? "model" : "heuristic",
    alpha,
    items,
    considered: candidates.length,
    excluded_by_constraints: excludedByConstraints,
    timing_ms: Date.now() - started,
  };
}
