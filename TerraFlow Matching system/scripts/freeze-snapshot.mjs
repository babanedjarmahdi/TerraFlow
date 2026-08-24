// Freezes public/data.js into tests/fixtures/legacy_snapshot.json for golden-parity testing.
import { readFileSync, writeFileSync } from "node:fs";

const raw = readFileSync("public/data.js", "utf8");
const start = raw.indexOf("=") + 1;
const end = raw.lastIndexOf(";");
const json = raw.slice(start, end).trim();
const parsed = JSON.parse(json);
writeFileSync("tests/fixtures/legacy_snapshot.json", json);
console.log(`frozen: ${parsed.counts.properties} properties, ${parsed.counts.clients} clients`);
