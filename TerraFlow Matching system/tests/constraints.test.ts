/* A7/A8: real-estate exclude_places constraint — declared on the domain adapter
 * and enforced by evaluate() against property location (places). */
import test from "node:test";
import assert from "node:assert/strict";
import { realEstateDomain } from "../src/domains/real-estate/domain.ts";

const constraint = realEstateDomain.constraints.find((c) => c.name === "exclude_places")!;

test("real-estate declares an exclude_places constraint with a doc", () => {
  assert.ok(constraint, "constraint is declared");
  assert.ok(typeof constraint.evaluate === "function");
  assert.match(constraint.doc ?? "", /exclude/i);
});

test("exclude_places excludes a property whose places intersect the list", () => {
  const property = { id: "p1", attributes: { loc: "حي - المدية", places: ["المدية", "وسط المدينة"] } };
  assert.equal(constraint.evaluate(property as never, ["المدية"], {}), true);
});

test("exclude_places keeps a property that shares no excluded place", () => {
  const property = { id: "p2", attributes: { loc: "الحراش", places: ["الحراش"] } };
  assert.equal(constraint.evaluate(property as never, ["المدية", "باب الزوار"], {}), false);
});

test("exclude_places handles properties without an explicit places array", () => {
  const property = {
    id: "p3",
    attributes: { loc: "شقة للبيع وسط المدينة الجزائر العاصمة" },
  };
  assert.equal(constraint.evaluate(property as never, ["وسط المدينة"], {}), true);
  assert.equal(constraint.evaluate(property as never, ["المدية"], {}), false);
});

test("exclude_places with an empty list excludes nothing", () => {
  const property = { id: "p4", attributes: { places: ["المدية"] } };
  assert.equal(constraint.evaluate(property as never, [], {}), false);
  assert.equal(constraint.evaluate(property as never, undefined, {}), false);
});
