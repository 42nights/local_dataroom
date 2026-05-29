import path from "node:path";

// Must be the FIRST import in any standalone script. ESM evaluates this module
// (and runs loadEnvFile) before the modules imported after it — so process.env
// is populated before constants.ts reads LOCAL_MODE / EMBEDDING_DIM at module
// scope. Next.js loads .env.local itself, so app code doesn't need this.
try {
  process.loadEnvFile(path.resolve(process.cwd(), ".env.local"));
} catch {
  // no .env.local — rely on the ambient environment
}
