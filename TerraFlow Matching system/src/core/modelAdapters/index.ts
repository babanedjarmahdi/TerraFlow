import { HttpError } from "../../util.ts";
import type { Model, ModelArtifact } from "../../contracts.ts";
import * as jsLinear from "./jsLinear.ts";

export interface AdapterSpec {
  canLoad(manifest: ModelArtifact): boolean;
  load(manifest: ModelArtifact): Model;
}

const ADAPTERS: AdapterSpec[] = [jsLinear];

export function loadModel(manifest: ModelArtifact): Model {
  const adapter = ADAPTERS.find((a) => a.canLoad(manifest));
  if (!adapter) {
    throw new HttpError(422, "unsupported_runtime", `no adapter registered for runtime.kind=${String(manifest?.runtime?.kind)}`);
  }
  return adapter.load(manifest);
}
