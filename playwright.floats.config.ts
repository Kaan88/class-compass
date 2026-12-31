/** S61 local proof run; writes only to the owner's CC_FLOATS_DIR outside the worktree. */
import { defineConfig } from '@playwright/test';
import review from './playwright.review.config.ts';

export default defineConfig({ ...review, testMatch: /floats\.capture\.ts/, timeout: 12 * 60_000, outputDir: 'test-results/floats' });
