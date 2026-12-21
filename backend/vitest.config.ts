import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Test files share one Mongo test database — run them sequentially so
    // afterEach cleanups can't wipe each other's fixtures mid-test.
    fileParallelism: false,
  },
});
