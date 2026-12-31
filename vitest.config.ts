import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@webrag/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@webrag/runtime-static': path.resolve(__dirname, 'packages/runtime-static/src/index.ts'),
      '@webrag/pipeline': path.resolve(__dirname, 'packages/pipeline/src/index.ts'),
      '@webrag/agent-kit': path.resolve(__dirname, 'packages/agent-kit/src/index.ts'),
      '@webrag/widget': path.resolve(__dirname, 'packages/widget/src/index.ts')
    }
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    testTimeout: 30000
  }
});
