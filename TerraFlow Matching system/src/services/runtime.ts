import fs from "node:fs";
import path from "node:path";
import config from "../config.ts";
import { log } from "../util.ts";
import { JsonStore } from "../storage/jsonStore.ts";
import { EventSink } from "../core/events.ts";
import {
  activate,
  deactivate,
  loadState,
  registrySnapshot,
  resolveModel,
  rollback,
} from "../core/modelRegistry.ts";
import type {
  DomainAdapter,
  EngineDeps,
  EventSinkLike,
  MatchRequest,
  ModelRef,
} from "../contracts.ts";
import { realEstateDomain } from "../domains/real-estate/domain.ts";

export interface Runtime extends EngineDeps {
  config: typeof config;
  domains: Map<string, DomainAdapter>;
  sink: EventSink;
  registerDomain(domain: DomainAdapter): void;
  registryState(): ReturnType<typeof loadState>;
  registrySnapshot(): ReturnType<typeof registrySnapshot>;
  activate(domain: DomainAdapter, ref: ModelRef, mode?: "active" | "shadow"): unknown;
  deactivate(domainName: string, mode?: "active" | "shadow"): boolean;
  rollback(domainName: string): ModelRef | null;
}

export async function createRuntime(): Promise<Runtime> {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.modelsDir, { recursive: true });
  fs.mkdirSync(config.eventsDir, { recursive: true });

  const store = new JsonStore(path.join(config.dataDir, "collections"));
  await store.init();

  const sink = new EventSink(config.eventsDir);
  sink.init();

  const domains = new Map<string, DomainAdapter>();
  const runtime: Runtime = {
    config,
    store,
    sink,
    domains,

    registerDomain(domain) {
      domains.set(domain.name, domain);
      log("info", `domain registered: ${domain.name}`, { features: domain.featureSchema.names.length });
    },

    getDomain(name: string): DomainAdapter | undefined {
      return domains.get(name);
    },

    async getModel(
      domainName: string,
      selector?: NonNullable<MatchRequest["strategy"]>["model"],
    ): Promise<{ model: import("../contracts.ts").Model | null; warning?: string }> {
      const domain = domains.get(domainName);
      if (!domain) return { model: null, warning: "unknown_domain" };
      const resolution = resolveModel(config.modelsDir, domain, selector, sink as EventSinkLike);
      if (resolution.model) return { model: resolution.model };
      return { model: null, warning: resolution.warning };
    },

    registryState() {
      return loadState(config.modelsDir);
    },

    registrySnapshot() {
      return registrySnapshot(config.modelsDir);
    },

    activate(domain, ref, mode = "active") {
      return activate(config.modelsDir, domain, ref, mode);
    },

    deactivate(domainName, mode = "active") {
      return deactivate(config.modelsDir, domainName, mode);
    },

    rollback(domainName) {
      return rollback(config.modelsDir, domainName);
    },
  };

  runtime.registerDomain(realEstateDomain);

  return runtime;
}
