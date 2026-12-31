import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm'],
    dts: true,
    clean: true,
    sourcemap: true,
    noExternal: ['@webrag/core', '@webrag/runtime-static'],
    tsconfig: '../../tsconfig.base.json'
  },
  {
    entry: { widget: 'src/index.ts' },
    format: ['iife'],
    globalName: 'WebRagWidget',
    noExternal: ['@webrag/core', '@webrag/runtime-static'],
    minify: true,
    sourcemap: true,
    tsconfig: '../../tsconfig.base.json'
  }
]);
