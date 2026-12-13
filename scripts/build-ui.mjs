import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CSS_PATH = path.join(ROOT, 'ui', 'src', 'styles.css');
const JS_PATH = path.join(ROOT, 'ui', 'src', 'app.js');
const OUT_PATH = path.join(ROOT, 'ui', 'dist', 'app.html');

const bundled = await esbuild.build({
  entryPoints: [JS_PATH],
  define: { __BRIF_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version) },
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  write: false,
});

const jsCode = bundled.outputFiles[0].text;
const cssCode = fs.readFileSync(CSS_PATH, 'utf8');
const iconBadgePath = path.join(ROOT, 'assets', 'brif-icon-badge.svg');
const faviconTag = fs.existsSync(iconBadgePath)
  ? `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(fs.readFileSync(iconBadgePath, 'utf8'))}">`
  : '';

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>brif</title>
${faviconTag}
<style>${cssCode}</style>
</head>
<body>
<div id="app"></div>
<script>${jsCode}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, html, 'utf8');
console.log(`Built MCP App bundle: ${OUT_PATH} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
