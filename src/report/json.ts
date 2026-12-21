import type { Report } from "../types.js";

/** Stable, pretty-printed JSON for machine consumption and snapshot tests. */
export function renderJson(report: Report): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
