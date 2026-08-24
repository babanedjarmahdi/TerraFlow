import type { Router } from "../router.ts";
import { health } from "./health.ts";
import { matchRoute } from "./match.ts";
import { ingestEvents } from "./events.ts";
import { stats } from "./stats.ts";
import { activateModel, deactivateModel, listModels, rollbackModel } from "./admin.ts";
import { domainDescriptor, listDomains } from "./domains.ts";
import { getEntity, listEntities } from "./store.ts";

export function registerRoutes(router: Router): void {
  router.add("GET", "/api/health", health);
  router.add("POST", "/api/match", matchRoute);
  router.add("POST", "/api/events", ingestEvents);
  router.add("GET", "/api/stats", stats);
  router.add("GET", "/api/admin/models", listModels);
  router.add("POST", "/api/admin/models/activate", activateModel);
  router.add("POST", "/api/admin/models/deactivate", deactivateModel);
  router.add("POST", "/api/admin/models/rollback", rollbackModel);
  router.add("GET", "/api/domains", listDomains);
  router.add("GET", "/api/domains/:name", domainDescriptor);
  router.add("GET", "/api/store/:collection", listEntities);
  router.add("GET", "/api/store/:collection/:id", getEntity);
}
