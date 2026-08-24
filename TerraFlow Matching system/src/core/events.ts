import fs from "node:fs";
import path from "node:path";
import { log, nowIso } from "../util.ts";
import type { EventEnvelope, EventSinkLike } from "../contracts.ts";

/**
 * Append-only JSONL event sink with in-memory dedup + per-actor counters.
 * Domain-neutral: knows nothing about event semantics.
 */
export class EventSink implements EventSinkLike {
  private readonly file: string;
  private ids = new Set<string>();
  private byActor = new Map<string, Map<string, number>>();
  private total = 0;

  constructor(dir: string) {
    this.file = path.join(dir, "events.jsonl");
  }

  init(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (!fs.existsSync(this.file)) return;
    const lines = fs.readFileSync(this.file, "utf8").split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as EventEnvelope;
        if (typeof e.event_id === "string" && e.event_id) this.index(e);
      } catch {
        log("warn", `skipping corrupt event line (${String(line.length)} bytes)`);
      }
    }
    log("info", `event sink loaded: ${this.total} events`);
  }

  private index(e: EventEnvelope): void {
    this.ids.add(e.event_id);
    this.total++;
    if (e.actor_id) {
      let perType = this.byActor.get(e.actor_id);
      if (!perType) { perType = new Map(); this.byActor.set(e.actor_id, perType); }
      perType.set(e.event_type, (perType.get(e.event_type) ?? 0) + 1);
    }
  }

  validate(e: EventEnvelope): string | null {
    if (!e || typeof e !== "object") return "not_an_object";
    if (typeof e.event_id !== "string" || !e.event_id) return "missing event_id";
    if (typeof e.event_type !== "string" || !e.event_type) return "missing event_type";
    if (typeof e.domain !== "string" || !e.domain) return "missing domain";
    if (e.schema_version !== 1) return "unsupported schema_version";
    if (Number.isNaN(Date.parse(e.occurred_at))) return "invalid occurred_at";
    if (e.serving !== undefined && typeof e.serving !== "object") return "serving must be an object";
    return null;
  }

  ingest(e: EventEnvelope): { ok: boolean; reason?: string } {
    const err = this.validate(e);
    if (err) return { ok: false, reason: err };
    if (this.ids.has(e.event_id)) return { ok: false, reason: "duplicate_event_id" };
    const envelope: EventEnvelope = { ...e, ingested_at: e.ingested_at ?? nowIso() };
    fs.appendFileSync(this.file, JSON.stringify(envelope) + "\n", "utf8");
    this.index(envelope);
    return { ok: true };
  }

  countByActor(actorId: string, types: string[]): number {
    const perType = this.byActor.get(actorId);
    if (!perType) return 0;
    let sum = 0;
    for (const t of types) sum += perType.get(t) ?? 0;
    return sum;
  }

  totalCount(): number {
    return this.total;
  }
}
