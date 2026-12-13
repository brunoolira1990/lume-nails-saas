import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();

test('manifest PWA válido e instalável', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.short_name, 'Lume Nails');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.lang, 'pt-BR');
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  assert.ok(sizes.includes('192x192'), 'ícone 192 presente');
  assert.ok(sizes.includes('512x512'), 'ícone 512 presente');
  assert.ok(
    manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable'),
    'ícone maskable presente'
  );
  for (const icon of manifest.icons) {
    assert.ok(existsSync(join(root, 'public', icon.src)), `arquivo do ícone existe: ${icon.src}`);
  }
});

test('service worker não cacheia API nem Supabase', () => {
  const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
  assert.match(sw, /startsWith\('\/api\/'\)/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === 'navigate'/);
});

test('index.html liga manifest, tema e ícone Apple', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /name="theme-color"/);
  assert.match(html, /rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
});

test('main.tsx registra o service worker e o convite de instalação', () => {
  const main = readFileSync(join(root, 'src/main.tsx'), 'utf8');
  assert.match(main, /serviceWorker\.register\('\/sw\.js'\)/);
  assert.match(main, /InstallAppPrompt/);
});
