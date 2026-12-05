// Static checks for the extension, run by CI on every push (and locally: node .github/scripts/check.mjs).
// 1. every .js / .mjs file parses
// 2. manifest.json is valid and every file it references exists
// 3. every <script src> in the HTML pages and every script injected by name exists
// 4. no merge-conflict markers are left in any text file
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const errors = [];
const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

for (const f of files.filter((f) => /\.(m?js)$/.test(f))) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    errors.push(`${f}: syntax error\n${String(e.stderr).trim()}`);
  }
}

const mustExist = (file, from) => {
  if (!existsSync(file)) errors.push(`${from} references ${file}, which does not exist`);
};

let manifest = null;
try {
  manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
} catch (e) {
  errors.push(`manifest.json: ${e.message}`);
}
if (manifest) {
  if (manifest.manifest_version !== 3) errors.push('manifest.json: manifest_version must be 3');
  if (!/^\d+(\.\d+){0,3}$/.test(manifest.version || '')) errors.push(`manifest.json: invalid version "${manifest.version}"`);
  const refs = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    manifest.action?.default_popup,
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(manifest.web_accessible_resources || []).flatMap((w) => w.resources || []),
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
  ].filter((r) => r && !r.includes('*'));
  refs.forEach((r) => mustExist(r, 'manifest.json'));
}

for (const f of files.filter((f) => f.endsWith('.html'))) {
  for (const m of readFileSync(f, 'utf8').matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (!/^https?:/.test(m[1])) mustExist(m[1], f);
  }
}
// Scripts injected into pages by name, e.g. file: 'linkedin-dom.js' or files: ['human.js']
for (const f of files.filter((f) => f.endsWith('.js') && !f.startsWith('pdf'))) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bfiles?\s*:\s*\[?\s*['"]([\w./-]+\.js)['"]/g)) mustExist(m[1], f);
}

for (const f of files.filter((f) => /\.(m?js|html|json|md|css)$/.test(f))) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (/^(<{7}|>{7})( |$)|^={7}$/.test(line)) errors.push(`${f}:${i + 1}: merge-conflict marker`);
  });
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s) found.`);
  process.exit(1);
}
console.log(`OK: ${files.length} files checked.`);
