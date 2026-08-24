# ADR-0001 — Three-contract boundary between TS runtime and Python ML

**Status:** Ratified · **Date:** 2026-08

## Context
A matching engine that must (a) serve deterministically from day one, (b) learn later, and
(c) keep a Python ML stack cleanly separable from a TypeScript serving runtime.

## Decision
Exactly three versioned contracts cross the language boundary:

- **C1 DomainAdapter** — domains plug into the generic TS engine; the core stays vocabulary-free.
- **C2 tf.model.v1 artifact** — Python publishes immutable directories; Node consumes via a
  registry with activation pointers it alone owns.
- **C3 EventEnvelope** — Node logs serving truth (including exact feature vectors); Python trains
  on that stream.

Anything else — storage drivers, HTTP shapes, heuristics, feature definitions — lives entirely on
the TS side or entirely inside `ml/`.

## Consequences
+ Either side can be rewritten without touching the other (conformance tests pin behavior).
+ Registry split means publishing can never break serving; only explicit activation can.
− Feature evolution requires schema-hash eras instead of backfills (accepted).
− Two validation stacks (pydantic / TS types) must be kept aligned by golden tests.

# ADR-0002 — Heuristic-first with an α trust curve

**Status:** Ratified · **Date:** 2026-08

## Context
Cold start has zero interaction data. Naively enabling an ML model early would rank on noise;
disabling models until "enough data" wastes months of impressions.

## Decision
Every domain ships a mandatory deterministic heuristic. Serving always computes both heuristic
and model scores; the final score is `α·model + (1−α)·heuristic` where α ramps 0→1 over an
actor's informative event count (8 → start ramp, 16 → full trust). Exposures always carry the
model's vector even at α=0, so cold-start traffic still generates training data.

## Consequences
+ New actors are never guinea pigs; veterans get learned ranking.
+ Training data accumulates from day one without risk.
− Both scorers run per request (V1 populations are ≤500 candidates; negligible).

# ADR-0003 — Features are computed once at serve time and logged immutably

**Status:** Ratified · **Date:** 2026-08

## Context
Recomputing historical features after code changes silently rewrites the past and invalidates
labels; hashing schemas lets compatibility be enforced mechanically.

## Decision
Feature vectors are computed in TS at serving time and written into every exposure event,
keyed by `feature_schema_hash`. Training reads logged vectors verbatim. Any feature change bumps
`featureSchema.version`, changing the hash and starting a new training era.

## Consequences
+ No train/serve skew by construction.
+ Activation-time hash check makes incompatible artifacts unloadable, not merely risky.
− Historical improvements to features don't retroactively apply (accepted).

# ADR-0004 — js-linear is the first and default runtime

**Status:** Ratified · **Date:** 2026-08

## Context
The contract allows `onnx|remote-http|python-service` runtimes, but none may enter the request
path until justified.

## Decision
V1 inference is logistic regression evaluated in-process in TypeScript (`js-linear`). Python's
role is training and export only. ONNX etc. require a new ADR.

## Consequences
+ Zero operational surface (no model server, no IPC) for M4/M5.
+ Golden-vector conformance across languages is trivial (pure arithmetic).
− Model families limited to linear/calibrated forms until a new runtime lands.
