// Regenerates data.js (static read-only fallback) from the source Excel.
// The live CRM uses server.js + crm-data.json; this is only for offline viewing.
const fs = require('fs');
const path = require('path');
const { extractFromExcel } = require('./lib/extract');

const OUT = path.join(__dirname, 'data.js');

const data = extractFromExcel();
const payload = {
  generatedAt: new Date().toISOString(),
  sourceFile: path.basename(data.sourceFile),
  counts: {
    properties: data.properties.length,
    clients: data.clients.length,
    calls: data.calls.length,
    followups: data.followups.length
  },
  properties: data.properties,
  clients: data.clients,
  calls: data.calls,
  followups: data.followups
};

fs.writeFileSync(OUT, '// Auto-generated from Excel - do not edit\nwindow.DASHBOARD_DATA = ' + JSON.stringify(payload, null, 1) + ';\n');
console.log('data.js written:', payload.counts);
