/*
 * -----------------------------------------------------------------
 * Copyright © 2026 UISqueezy Inc.
 * Licensed under the MIT License. See LICENSE in the project root.
 * -----------------------------------------------------------------
 */
declare const __CLI_VERSION__: string;

export const VERSION = typeof __CLI_VERSION__ === 'string' ? __CLI_VERSION__ : '0.0.0-dev';

export const USER_AGENT = `uisqueezy-cli/${VERSION} (node ${process.versions.node}; ${process.platform})`;
