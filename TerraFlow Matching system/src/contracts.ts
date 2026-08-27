/* =============================================================
 * CORE CONTRACTS — the only thing every layer is allowed to share.
 * No domain vocabulary (property/client/budget/…) may appear here.
 *
 * Ratified boundaries (docs/CONTRACTS.md):
 *   C1 DomainAdapter  — domains plug in here
 *   C2 ModelArtifact  — Python-authored artifacts consumed via Model
 *   C3 EventEnvelope/DatasetArtifact — neutral facts feeding learning
 * ============================================================= */

/* ---------- Entities ---------- */
export interface Entity {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

/* ---------- Features ---------- */
export type FeatureScope = "source" | "target" | "pair" | "context";

export interface FeatureContext {
  source?: Entity;
  target?: Entity;
  context?: Record<string, unknown>;
  /** domain-prepared lookups (opaque to the engine) */
  helpers?: Record<string, unknown>;
}

export interface FeatureDef {
  name: string;
  scope: FeatureScope;
  doc?: string;
  compute: (ctx: FeatureContext) => number;
}

export interface FeatureSchema {
  version: number;
  hash: string;
  names: string[];
  defs: FeatureDef[];
}

export interface FeatureVector {
  schemaVersion: number;
  schemaHash: string;
  names: string[];
  values: number[];
}

/* ---------- Constraints ---------- */
export interface ConstraintContext {
  source?: Entity;
  context?: Record<string, unknown>;
  options?: Record<string, unknown>;
}
export interface ConstraintDef {
  name: string;
  doc?: string;
  /** true = candidate violates the constraint and must be excluded */
  evaluate: (target: Entity, value: unknown, ctx: ConstraintContext) => boolean;
}

/* ---------- Retrieval ---------- */
export interface RetrieveContext {
  source?: Entity;
  domain: DomainAdapter;
  request: MatchRequest;
  limit: number;
}
export interface Retriever {
  name: string;
  retrieve(ctx: RetrieveContext): Promise<Entity[]>;
}
export type RetrieverFactory = (deps: EngineDeps) => Retriever;

/* ---------- Models (C2) ---------- */
export interface Factor {
  feature: string;
  value: number;
  contribution: number;
}
export interface Prediction {
  score: number;
  factors?: Factor[];
}
export interface ModelRef {
  model_id: string;
  version: number;
}
export interface ModelArtifact {
  artifact_format: "tf.model.v1";
  model_id: string;
  version: number;
  algorithm: string;
  domain: string;
  feature_schema_version: number;
  feature_schema_hash: string;
  feature_names: string[];
  dataset_version?: string | null;
  training_config?: Record<string, unknown>;
  metrics?: Record<string, number>;
  runtime: { kind: "js-linear" | "onnx" | "remote-http" | "python-service" } & Record<string, unknown>;
  params: Record<string, unknown>;
  capabilities?: { explains?: boolean };
  created_at: string;
  compatibility: { min_feature_schema_version: number; max_feature_schema_version: number };
}

/** The engine depends on THIS — never on a specific ML technology. */
export interface Model {
  readonly artifact: ModelArtifact;
  predict(vector: FeatureVector): Prediction;
}

/* ---------- Events / Labels / Datasets (C3) ---------- */
export type EventKind = "exposure" | "engagement" | "outcome" | "rejection";

export interface ServingMeta {
  model_ref?: ModelRef | null;
  position?: number;
  list_id?: string;
  propensity?: number;
  alpha?: number;
  feature_schema_hash?: string;
  feature_values?: number[];
  /** optional real feature names alongside feature_values (C3 self-describing; lets
   *  the learning subsystem label rows without re-deriving the domain schema) */
  feature_names?: string[];
}

export interface EventEnvelope {
  event_id: string;
  occurred_at: string;
  ingested_at?: string;
  schema_version: 1;
  domain: string;
  actor_id?: string;
  source_id?: string;
  target_id?: string;
  event_type: string;
  payload?: Record<string, unknown>;
  context?: Record<string, unknown>;
  serving?: ServingMeta;
}

export interface EventTypeDecl {
  type: string;
  kind: EventKind;
  reasons?: string[];
}

/* Learning-side types — implemented by the Python subsystem, shared here as C3. */
export interface LabelPolicy {
  name: string;
  mapping: Record<string, { label: 0 | 1; weight: number }>;
}
export interface LabeledPair {
  sourceId: string;
  targetId: string;
  y: 0 | 1;
  weight: number;
  ts: string;
}
export interface DatasetArtifact {
  dataset_format: "tf.dataset.v1";
  dataset_id: string;
  domain: string;
  feature_schema_version: number;
  feature_schema_hash: string;
  feature_names: string[];
  label_policy: string;
  created_at: string;
  rows: {
    x: number[];
    y: 0 | 1;
    weight: number;
    source_id: string;
    target_id: string;
    ts: string;
  }[];
  counts: { total: number; positive: number; negative: number };
}

/* ---------- Explanation ---------- */
export interface Explanation {
  score: number;
  factors?: Factor[];
  tags?: string[];
  text?: string[];
}

/* ---------- Match request / response ---------- */
export interface MatchRequest {
  domain: string;
  actor_id?: string;
  placement?: string;
  source: { id: string } | { attributes: Record<string, unknown> };
  targets?: { ids?: string[]; type?: string };
  k?: number;
  min_score?: number;
  context?: Record<string, unknown>;
  constraints?: Record<string, unknown>;
  strategy?: {
    retrieval?: string;
    model?: string | { id?: string; version?: number } | "heuristic";
    diversity?: { attribute: string; min_distinct?: number } | "none";
    explain?: boolean;
  };
  options?: { log_prediction?: boolean };
}

export interface MatchItem {
  target_id: string;
  score: number;
  percent: number;
  breakdown?: Record<string, number>;
  tags?: string[];
  explanation?: Explanation;
}

export interface MatchResult {
  list_id: string;
  domain: string;
  model: ModelRef | null;
  fallback: "model" | "heuristic";
  alpha: number;
  items: MatchItem[];
  considered: number;
  excluded_by_constraints: number;
  timing_ms: number;
}

/* ---------- Domain adapter (C1) ---------- */
export interface HeuristicResult {
  score: number;
  percent: number;
  breakdown: Record<string, number>;
  tags?: string[];
}
export interface ExplanationRendererArgs {
  factors?: Factor[];
  breakdown: Record<string, number>;
  source?: Entity;
  target?: Entity;
}
export interface ExplanationRenderer {
  (args: ExplanationRendererArgs): string[];
}
export interface DomainAdapter {
  name: string;
  sourceType: string;
  targetType: string;
  sourceCollection: string;
  targetCollection: string;
  featureSchema: FeatureSchema;
  constraints: ConstraintDef[];
  /** deterministic fallback + cold-start scorer — mandatory */
  heuristic: (source: Entity, target: Entity, ctx: FeatureContext) => HeuristicResult;
  explain?: ExplanationRenderer;
  dissimilarity?(a: Entity, b: Entity): number;
  eventTaxonomy: EventTypeDecl[];
  retrievers?: Record<string, RetrieverFactory>;
  /** trust-curve override; engine default otherwise */
  alpha?: (informativeEvents: number) => number;
  prepareContext?(source: Entity, deps: EngineDeps): Promise<Record<string, unknown>> | Record<string, unknown>;
  normalizeSource?(raw: Record<string, unknown>): Entity;
  normalizeTarget?(raw: Record<string, unknown>): Entity;
  importers?: Record<string, (payload: { filePath?: string }, store: Store) => Promise<{ imported: number }>>;
}

/* ---------- Storage ---------- */
export interface Collection<T extends { id: string }> {
  list(predicate?: (x: T) => boolean): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  put(doc: T): Promise<void>;
  putMany(docs: T[]): Promise<void>;
  delete(id: string): Promise<boolean>;
  count(predicate?: (x: T) => boolean): Promise<number>;
}
export interface Store {
  init(): Promise<void>;
  collection<T extends { id: string }>(name: string): Collection<T>;
  flush(): Promise<void>;
}

/* ---------- Event sink (structural — implementation in core/events.ts) ---------- */
export interface EventSinkLike {
  ingest(e: EventEnvelope): Promise<{ ok: boolean; reason?: string }> | { ok: boolean; reason?: string };
  countByActor(actorId: string, types: string[]): number;
  totalCount(): number;
}

/* ---------- Engine deps passed to stages ---------- */
export interface EngineDeps {
  store: Store;
  sink?: EventSinkLike;
  getDomain(name: string): DomainAdapter | undefined;
  getModel(domain: string, selector?: MatchRequest["strategy"]["model"]): Promise<{ model: Model | null; warning?: string }>;
}
