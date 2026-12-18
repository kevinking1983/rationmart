// JUnit reporter for `node --test` that records which file each test came from (the built-in one does not),
// so the release report can tie every result to a high-risk workflow.
// Use: node --test --test-reporter=spec --test-reporter-destination=stdout \
//        --test-reporter=./quality/node-junit-reporter.mjs --test-reporter-destination=reports/x.xml <files>
import path from 'node:path';

// XML 1.0 refuses most control characters (colour codes in test output are the usual ones), so drop them.
const clean = (s) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const esc = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ROOT = process.env.CI_PROJECT_DIR || process.cwd();
const rel = (f) => (f ? path.relative(ROOT, f.startsWith('file://') ? new URL(f).pathname : f).split(path.sep).join('/') : 'unknown');

function describe(err) {
  if (!err) return 'failed';
  const cause = err.cause && typeof err.cause === 'object' ? err.cause : null;
  const msg = cause?.message || err.message || String(err);
  const stack = cause?.stack || '';
  return stack && !stack.startsWith(msg) ? `${msg}\n${stack}` : stack || msg;
}

export default async function* junit(source) {
  const cases = [];
  const stderr = new Map(); // what each test file printed to stderr: the real error when a file fails before its tests start
  for await (const event of source) {
    if (event.type === 'test:stderr') {
      const f = rel(event.data.file);
      stderr.set(f, ((stderr.get(f) || '') + event.data.message).slice(-20000));
      continue;
    }
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const d = event.data;
    if (d.details?.type === 'suite') continue;
    cases.push({
      file: rel(d.file),
      name: d.name,
      time: ((d.details?.duration_ms ?? 0) / 1000).toFixed(3),
      skipped: Boolean(d.skip || d.todo),
      error: event.type === 'test:fail' ? describe(d.details?.error) : null,
    });
  }
  // A whole file that failed (it crashed on import, say) only says 'test failed': use what it printed instead.
  for (const c of cases) {
    if (c.error && /^test failed$/.test(c.error) && stderr.get(c.file)) {
      const lines = clean(stderr.get(c.file)).split('\n').map((l) => l.replace(/^# ?/, '')).filter((l) => l.trim());
      const first = lines.find((l) => /Error|error:|assert/i.test(l)) || lines[0];
      c.error = `${first}\n${lines.slice(-40).join('\n')}`;
    }
  }
  const failures = cases.filter((c) => c.error).length;
  let xml = `<?xml version="1.0" encoding="utf-8"?>\n<testsuites tests="${cases.length}" failures="${failures}">\n`;
  const byFile = new Map();
  for (const c of cases) byFile.set(c.file, [...(byFile.get(c.file) || []), c]);
  for (const [file, list] of byFile) {
    xml += `  <testsuite name="${esc(file)}" tests="${list.length}" failures="${list.filter((c) => c.error).length}">\n`;
    for (const c of list) {
      xml += `    <testcase classname="${esc(file)}" name="${esc(c.name)}" file="${esc(file)}" time="${c.time}"`;
      if (c.error) xml += `>\n      <failure message="${esc(c.error.split('\n')[0].slice(0, 300))}">${esc(c.error)}</failure>\n    </testcase>\n`;
      else if (c.skipped) xml += `>\n      <skipped/>\n    </testcase>\n`;
      else xml += `/>\n`;
    }
    xml += `  </testsuite>\n`;
  }
  yield xml + `</testsuites>\n`;
}
