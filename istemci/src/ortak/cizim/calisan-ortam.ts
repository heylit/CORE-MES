// Eski çekirdek dosyaları (cekirdek/tol.ts, stepdraw.ts) kendini `window`a yazar; çalışan kapsamında `window` yoktur.
const g = globalThis as unknown as { window?: unknown };
if (g.window === undefined) g.window = globalThis;
export {};
