#!/usr/bin/env node
/**
 * Cross-platform CLI entrypoint for `npx -y brif-mcp`.
 * Starts the brif MCP App stdio server (defaults storage to ~/.brif unless --data_dir is passed).
 */
import '../src/server.mjs';
