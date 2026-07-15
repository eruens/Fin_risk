#!/usr/bin/env node
/**
 * Pilot readiness smoke test — run against a live server (local or deployed).
 *
 * Usage:
 *   npm run dev   # in another terminal
 *   npm run smoke:pilot
 *
 *   BASE_URL=https://your-app.up.railway.app npm run smoke:pilot
 *
 * Exits 0 when health, analysis, and PDF generation succeed with expected markers.
 */

require('dotenv').config();

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 120000);

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function pass(message) {
  console.log(`✓ ${message}`);
}

async function fetchJson(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log(`Pilot smoke test → ${BASE_URL}\n`);

  const health = await fetchJson('/api/health');
  if (!health.ok) fail(`Health check failed (${health.status})`);
  pass('Health endpoint OK');

  const analyze = await fetchJson('/api/analysis/analyze', {
    method: 'POST',
    body: JSON.stringify({ companies: ['AAPL', 'TM'], useCase: 'vendor' })
  });
  if (!analyze.ok) {
    fail(`Analysis failed (${analyze.status}): ${JSON.stringify(analyze.body).slice(0, 400)}`);
  }
  const data = analyze.body;
  if (!data.success || !Array.isArray(data.results) || data.results.length < 2) {
    fail('Analysis response missing expected results array');
  }
  pass(`Analysis OK (${data.successfulAnalyses}/${data.totalCompanies} companies)`);

  const tm = data.results.find((r) => r.company?.ticker === 'TM') || data.results[1];
  const tmLabel =
    tm?.analysis?.distressScore?.formulaLabel ||
    tm?.analysis?.dataLineage?.altmanFormulaVariant ||
    '';
  if (tmLabel.toLowerCase().includes('private manufacturer')) {
    fail(`Toyota scoring label regressed: "${tmLabel}"`);
  }
  if (!tmLabel.includes('book equity') && !tmLabel.includes("Z''")) {
    console.warn(`  ⚠ Toyota label unexpected: "${tmLabel}" (non-blocking)`);
  } else {
    pass(`Toyota label OK: ${tmLabel}`);
  }

  const pdfRes = await fetch(`${BASE_URL}/api/report/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ analysisData: data })
  });
  if (!pdfRes.ok) {
    const errText = await pdfRes.text();
    fail(`PDF generation failed (${pdfRes.status}): ${errText.slice(0, 400)}`);
  }
  const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
  if (pdfBytes.length < 5000 || !pdfBytes.slice(0, 5).toString().startsWith('%PDF')) {
    fail(`PDF output invalid (${pdfBytes.length} bytes)`);
  }
  pass(`PDF OK (${pdfBytes.length} bytes)`);

  const pdfMarkers = ['Supporting evidence', 'Methodology', 'Decision-support'];
  let pdfText = '';
  try {
    const { execFileSync } = require('child_process');
    pdfText = execFileSync('pdftotext', ['-', '-'], { input: pdfBytes, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  } catch {
    pdfText = pdfBytes.toString('latin1');
  }
  for (const needle of pdfMarkers) {
    if (!pdfText.includes(needle)) {
      fail(`PDF missing expected section marker: ${needle}`);
    }
  }
  if (/polyline|<svg/i.test(pdfText) || pdfBytes.includes(Buffer.from('polyline'))) {
    fail('PDF still contains SVG chart markup');
  }
  pass('PDF section markers OK (table-only evidence)');

  console.log('\nAll pilot smoke checks passed.');
}

main().catch((err) => {
  if (err.name === 'AbortError') fail(`Timed out after ${TIMEOUT_MS}ms`);
  fail(err.message || String(err));
});
