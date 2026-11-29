import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseKml } from '../src/kmz.js';

const mk = (inner) => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark>
<name>test</name>${inner}
</Placemark></Document></kml>`;

describe('parseKml coordinate extraction', () => {
  test('plain Point coordinates', () => {
    const xml = mk('<Point><coordinates>3.704931937263005,32.65262422777542,0</coordinates></Point>');
    const [p] = parseKml(xml);
    assert.equal(p.lat.toFixed(4), '32.6526');
    assert.equal(p.lon.toFixed(4), '3.7049');
    assert.equal(p.alt, 0);
  });

  test('Point nested inside MultiGeometry', () => {
    const xml = mk('<MultiGeometry><Point><coordinates>3.704931937263005,32.65262422777542,0</coordinates></Point><LineString><coordinates>3.7,32.6,0 3.8,32.7,0</coordinates></LineString></MultiGeometry>');
    const [p] = parseKml(xml);
    assert.equal(p.lat.toFixed(4), '32.6526');
    assert.equal(p.lon.toFixed(4), '3.7049');
  });

  test('Polygon outerBoundaryIs coordinates', () => {
    const xml = mk('<Polygon><outerBoundaryIs><LinearRing><coordinates>1.1,2.2,0 1.2,2.3,0 1.1,2.2,0</coordinates></LinearRing></outerBoundaryIs></Polygon>');
    const [p] = parseKml(xml);
    assert.equal(p.lat, 2.2);
    assert.equal(p.lon, 1.1);
  });

  test('no geometry → null coords', () => {
    const xml = mk('<name>only name</name>');
    const [p] = parseKml(xml);
    assert.equal(p.lat, null);
    assert.equal(p.lon, null);
  });
});