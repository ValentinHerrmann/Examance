// Post-build: preview and demo builds get their own installed-app name ("Examance Preview", "Examance Demo") so they can sit beside the production PWA. Same preview rule as vite.config.ts; edits only build/, never static/.
import fs from 'node:fs';

const branch = process.env.CF_PAGES_BRANCH;
const demo = process.env.PUBLIC_DEMO === '1';
if (!demo && (!branch || branch === 'release')) process.exit(0);

const NAME = demo ? 'Examance Demo' : 'Examance Preview';
const manifestPath = 'build/manifest.json';
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.name = NAME;
manifest.short_name = NAME;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

for (const file of fs.readdirSync('build').filter((f) => f.endsWith('.html'))) {
  const path = `build/${file}`;
  const html = fs
    .readFileSync(path, 'utf8')
    .replace('<title>Examance', `<title>${NAME}`)
    .replace('name="apple-mobile-web-app-title" content="Examance"', `name="apple-mobile-web-app-title" content="${NAME}"`);
  fs.writeFileSync(path, html);
}
console.log(`✓ Branding applied (${NAME})`);
