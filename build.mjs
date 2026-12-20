import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Eye, EyeOff, Pencil, RefreshCw } from 'lucide-react';

const icons = Object.fromEntries(Object.entries({ Eye, EyeOff, Pencil, RefreshCw })
  .map(([name, Icon]) => [name, renderToStaticMarkup(createElement(Icon, { 'aria-hidden': true }))]));

await build({
  entryPoints: ['page/main.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  outfile: 'page/app.js',
  define: { __ICONS__: JSON.stringify(icons) },
});
