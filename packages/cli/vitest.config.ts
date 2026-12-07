/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
	define: { __CLI_VERSION__: JSON.stringify('0.0.0-test') },
	test: {
		include: ['test/**/*.test.ts'],
		testTimeout: 20_000,
	},
});
