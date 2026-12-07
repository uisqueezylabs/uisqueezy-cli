/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
import { run } from './cli.js';

const [major] = process.versions.node.split('.').map(Number);
if ((major ?? 0) < 20) {
	process.stderr.write(
		`error: uisqueezy needs Node.js 20 or newer (this is ${process.version}).\n`,
	);
	process.exit(2);
}

run(process.argv.slice(2), {
	cwd: process.cwd(),
	env: process.env,
	stdout: process.stdout,
	stderr: process.stderr,
	stdin: process.stdin,
	interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
}).then((code) => {
	process.exitCode = code;
});
