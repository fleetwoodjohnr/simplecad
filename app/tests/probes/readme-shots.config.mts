// The README's pictures, on their own: the suite's config only looks in tests/e2e.
import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: '.', testMatch: 'readme-shots.spec.ts', workers: 1, timeout: 120_000, reporter: [['list']] })
