// The probes on their own: the suite's config only looks in tests/e2e.
import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: '.', testMatch: '*.spec.ts', workers: 1, timeout: 600_000, reporter: [['list']] })
