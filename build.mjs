import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const isWatch = process.argv.includes('--watch');

function copyStatic() {
  mkdirSync('dist', { recursive: true });
  cpSync('public', 'dist', { recursive: true });
  cpSync('src/popup/popup.html', 'dist/popup.html');
  cpSync('src/popup/popup.css', 'dist/popup.css');
  cpSync('src/options/options.html', 'dist/options.html');
}

if (!isWatch) {
  rmSync('dist', { recursive: true, force: true });
}

copyStatic();

const ctx = await esbuild.context({
  entryPoints: {
    content: 'src/content.ts',
    popup: 'src/popup/popup.ts',
    options: 'src/options/options.ts',
  },
  bundle: true,
  outdir: 'dist',
  format: 'esm',
  platform: 'browser',
  target: ['chrome120'],
  sourcemap: isWatch ? 'inline' : false,
  minify: !isWatch,
});

if (isWatch) {
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
  console.log('Built extension to dist/');
}
