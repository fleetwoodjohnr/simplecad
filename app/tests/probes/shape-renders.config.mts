// The shape pictures probe on its own: the suite's config only looks in tests/e2e.
import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: '.', testMatch: 'shape-renders.spec.ts', workers: 1, reporter: [['list']] })
