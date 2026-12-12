/** Set at build time (tsup define); "dev" when run from source (tests, tsx). */
declare const __COGNITUNE_VERSION__: string | undefined;
export const VERSION = typeof __COGNITUNE_VERSION__ === "string" ? __COGNITUNE_VERSION__ : "dev";

/** The server's port: COGNITUNE_PORT, else 4711. The cli, its commands and the launcher agree on it. */
export const defaultPort = () => Number(process.env.COGNITUNE_PORT) || 4711;
