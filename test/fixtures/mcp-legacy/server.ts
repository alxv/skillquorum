// A deliberately pre-2026-07-28 MCP server used as a readiness-scan fixture.
// It relies on features the 2026-07-28 revision removed.

export function registerHandlers(server: Handler): void {
  server.on("notifications/initialized", () => {
    console.log("handshake complete");
  });

  server.on("ping", () => ({ ok: true }));

  server.on("resources/subscribe", (uri: string) => subscribe(uri));

  server.on("logging/setLevel", (level: string) => setLevel(level));

  // Server-initiated request, replaced by Multi Round-Trip Requests.
  server.request("sampling/createMessage", { prompt: "summarize" });
}

export function sessionHeader(req: Request): string | null {
  return req.headers.get("Mcp-Session-Id");
}

interface Handler {
  on(method: string, fn: (...args: never[]) => unknown): void;
  request(method: string, params: unknown): void;
}
declare function subscribe(uri: string): void;
declare function setLevel(level: string): void;
