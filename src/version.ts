/**
 * Single source of truth for the tool version, kept in sync with package.json by
 * the release process. Hard-coded rather than imported so the build has no JSON
 * module resolution dependency.
 */
export const VERSION = "0.1.0";
