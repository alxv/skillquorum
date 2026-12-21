// A 2026-07-28-aligned MCP server used as a readiness-scan fixture.

export function registerHandlers(server: Handler): void {
  // Required: advertise versions, capabilities, and identity.
  server.on("server/discover", () => ({
    protocolVersions: ["2026-07-28"],
    resultType: "complete",
  }));

  server.on("tools/list", () => ({
    resultType: "complete",
    tools: [],
    ttlMs: 60000,
    cacheScope: "public",
  }));

  // Opted-in change notifications over the single long-lived stream.
  server.on("subscriptions/listen", () => startStream());
}

interface Handler {
  on(method: string, fn: (...args: never[]) => unknown): void;
}
declare function startStream(): void;
