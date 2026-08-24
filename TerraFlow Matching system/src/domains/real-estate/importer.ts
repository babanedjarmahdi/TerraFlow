/* Excel CRM importer — mirrors legacy/match-engine.mjs main() column mapping exactly.
 * Produces canonical entities whose derived attributes come from the same shape
 * builders the heuristic uses (single normalization path). */
import path from "node:path";
import { uid } from "../../util.ts";
import type { Store } from "../../contracts.ts";
import { norm, parseClientArea, parsePriceM, parsePropPriceM, inferType, parseNum, WANTS_CENTRAL_RE } from "./text.ts";
import { findExcluded, findPlaces } from "./gazetteer.ts";

export const PROPERTIES_COLLECTION = "re_properties";
export const CLIENTS_COLLECTION = "re_clients";

export async function importFromFile(
  payload: { filePath?: string },
  store: Store,
): Promise<{ imported: number; properties: number; clients: number; sourceFile: string }> {
  const filePath = payload.filePath;
  if (!filePath) throw new Error("excel importer requires filePath");
  const mod = await import("exceljs");
  const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof import("exceljs");

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);

  const wsP = wb.getWorksheet("العقارات");
  const wsC = wb.getWorksheet("العملاء");
  if (!wsP || !wsC) throw new Error(`worksheets العقارات/العملاء not found in ${path.basename(filePath)}`);

  const properties: Record<string, unknown>[] = [];
  for (let r = 4; r <= wsP.rowCount; r++) {
    const row = wsP.getRow(r);
    const id = row.getCell(1).value;
    if (id == null || String(id).trim() === "") continue;
    const rawId = String(id).trim();
    const p: Record<string, unknown> = {
      id: rawId,
      type: row.getCell(2).value ? String(row.getCell(2).value).trim() : null,
      status: row.getCell(3).value ? String(row.getCell(3).value).trim() : "",
      loc: row.getCell(4).value ? String(row.getCell(4).value).trim() : "",
      area: parseNum(row.getCell(5).value),
      priceRaw: row.getCell(6).value ? String(row.getCell(6).value).trim() : "",
      owner: row.getCell(7).value ? String(row.getCell(7).value).trim() : "",
      seller: row.getCell(8).value ? String(row.getCell(8).value).trim() : "",
      phone: row.getCell(9).value ? String(row.getCell(9).value).trim() : "",
      notes: row.getCell(10).value ? String(row.getCell(10).value).trim() : "",
      dateAdded: row.getCell(11).value ? String(row.getCell(11).value).slice(0, 15) : "",
      coords: row.getCell(15).value ? String(row.getCell(15).value).trim() : "",
      row: r,
    };
    if (!p.notes && !p.loc && !p.owner && p.id === "?0") continue;

    const typeResolved = inferType({ id: rawId, type: p.type as string | null, notes: String(p.notes), loc: String(p.loc) });
    const isCentral = /^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(String(p.loc));
    const places = findPlaces([p.loc, p.notes, typeResolved].filter(Boolean).join(" "));
    const price = parsePropPriceM(String(p.priceRaw));
    Object.assign(p, {
      typeResolved,
      isCentral,
      places: [...places],
      primaryPlace: [...places][0] ?? null,
      price,
      searchBlob: norm([rawId, p.type, p.loc, p.owner, p.notes, p.priceRaw].join(" ")),
    });

    await store.collection<{ id: string }>(PROPERTIES_COLLECTION).put({
      id: `${rawId}#${r}`,
      type: "property",
      attributes: p,
      meta: { sourceFile: path.basename(filePath), importedAt: new Date().toISOString() },
    });
    properties.push(p);
  }

  const clients: Record<string, unknown>[] = [];
  for (let r = 4; r <= wsC.rowCount; r++) {
    const row = wsC.getRow(r);
    const name = row.getCell(1).value;
    if (name == null || String(name).trim() === "") continue;
    const locPref = row.getCell(4).value ? String(row.getCell(4).value).trim() : "";
    const details = row.getCell(5).value ? String(row.getCell(5).value).trim() : "";
    const excluded = findExcluded(locPref + " " + details);
    const wantedAll = findPlaces(locPref + " " + details);
    const places = new Set([...wantedAll].filter((pl) => !excluded.has(pl)));
    const area = parseClientArea(details, locPref);
    const price = parsePriceM(details);
    const c: Record<string, unknown> = {
      name: String(name).trim(),
      phone: row.getCell(2).value ? String(row.getCell(2).value).trim() : "",
      type: row.getCell(3).value ? String(row.getCell(3).value).trim() : null,
      locPref,
      details,
      status: row.getCell(6).value ? String(row.getCell(6).value).trim() : "مهتم",
      dateReg: row.getCell(7).value ? String(row.getCell(7).value).slice(0, 15) : "",
      extraNotes: row.getCell(8).value ? String(row.getCell(8).value).trim() : "",
      row: r,
      places: [...places],
      excluded: [...excluded],
      wantsCentral: WANTS_CENTRAL_RE.test(norm(locPref + " " + details)),
      area,
      price,
      searchBlob: norm(String(name) + " " + locPref + " " + details),
    };
    c.areaReqLabel = area
      ? `${area.min != null ? Math.round(area.min) : "؟"} – ${area.max != null ? Math.round(area.max) : "+"} م²`
      : null;

    await store.collection<{ id: string }>(CLIENTS_COLLECTION).put({
      id: `${String(name).trim()}#${r}`,
      type: "client",
      attributes: c,
      meta: { sourceFile: path.basename(filePath), importedAt: new Date().toISOString() },
    });
    clients.push(c);
  }

  return { imported: properties.length + clients.length, properties: properties.length, clients: clients.length, sourceFile: path.basename(filePath) };
}

export const importerId = uid;
