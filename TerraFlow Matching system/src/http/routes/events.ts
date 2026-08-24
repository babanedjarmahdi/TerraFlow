import type { EventEnvelope } from "../../contracts.ts";
import type { RouterCtx } from "../router.ts";
import { asArray, asRecord } from "../validate.ts";

const MAX_BATCH = 1000;

export async function ingestEvents(ctx: RouterCtx) {
  const rt = ctx.runtime as import("../../services/runtime.ts").Runtime;
  const body = asRecord(ctx.body);
  const events = asArray(body.events, "events");
  if (events.length > MAX_BATCH) {
    throw Object.assign(new Error(`batch exceeds ${MAX_BATCH} events`), { status: 413, code: "batch_too_large" });
  }
  let accepted = 0;
  const rejected: { index: number; event_id?: string; reason: string }[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i] as Partial<EventEnvelope>;
    const result = rt.sink.ingest({ ...(e as EventEnvelope), schema_version: 1 });
    if (result.ok) accepted++;
    else rejected.push({ index: i, event_id: e?.event_id, reason: result.reason ?? "unknown" });
  }
  return { accepted, rejected };
}
