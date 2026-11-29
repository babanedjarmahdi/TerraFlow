import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import fs from 'fs';
import path from 'path';
import { parseAreaFromName } from '@terraflow/shared';

export { parseAreaFromName } from '@terraflow/shared';
export { normalizeText } from '@terraflow/shared';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
});

export function extractKmlFromKmz(kmzPath) {
  const zip = new AdmZip(kmzPath);
  const entries = zip.getEntries();
  const kmlEntry = entries.find((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith('.kml'));
  if (!kmlEntry) {
    throw new Error(`No KML found inside ${kmzPath}`);
  }
  return kmlEntry.getData().toString('utf8');
}

export function parseKml(xmlString) {
  const doc = parser.parse(xmlString);
  const kml = doc.kml || {};
  const document = kml.Document || {};

  const placemarks = [];
  const collect = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(collect);
      return;
    }
    if (node.Placemark) {
      const pms = Array.isArray(node.Placemark) ? node.Placemark : [node.Placemark];
      pms.forEach((p) => {
        if (p && typeof p === 'object') placemarks.push(p);
      });
    }
    if (node.Folder) collect(node.Folder);
    // Google Earth nests imported KMZ files as <Document> inside a <Folder>.
    // Without this recursion those placemarks are silently dropped.
    if (node.Document) collect(node.Document);
  };
  collect(document);

  const parsed = placemarks.map((placemark) => {
    const name = String(placemark.name ?? '');
    const description =
      typeof placemark.description === 'string' ? placemark.description.trim() : '';

    const firstCoordsString = (node) => {
      if (!node) return null;
      if (typeof node === 'string') return node.trim() || null;
      if (Array.isArray(node)) {
        for (const item of node) {
          const s = firstCoordsString(item);
          if (s) return s;
        }
        return null;
      }
      if (typeof node === 'object') {
        const candidates = ['coordinates', 'Point', 'MultiGeometry', 'LineString', 'LinearRing', 'outerBoundaryIs', 'innerBoundaryIs', 'Polygon'];
        for (const key of candidates) {
          if (key in node) {
            const s = firstCoordsString(node[key]);
            if (s) return s;
          }
        }
      }
      return null;
    };

    let lon = null;
    let lat = null;
    let alt = null;
    const coordsRaw = firstCoordsString(placemark);
    if (coordsRaw) {
      const first = coordsRaw.split(/\s+/)[0];
      const [lng, la, a] = first.split(',');
      lon = parseFloat(lng);
      lat = parseFloat(la);
      alt = a !== undefined ? parseFloat(a) : null;
    }

    let lookLon = null;
    let lookLat = null;
    const look = placemark.LookAt;
    if (look) {
      lookLon = look.longitude !== undefined ? parseFloat(look.longitude) : null;
      lookLat = look.latitude !== undefined ? parseFloat(look.latitude) : null;
    }

    return {
      name,
      description,
      lon,
      lat,
      alt,
      lookAt: { lon: lookLon, lat: lookLat },
    };
  });

  return parsed;
}

export function readKmzFiles(sourceDir) {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Source dir not found: ${sourceDir}`);
  }
  const files = fs.readdirSync(sourceDir).filter((f) => f.toLowerCase().endsWith('.kmz'));
  return files.map((f) => ({ path: path.join(sourceDir, f), name: f }));
}
