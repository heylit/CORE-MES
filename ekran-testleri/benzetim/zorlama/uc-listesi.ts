import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

export type Sema = { type?: string | string[]; properties?: Record<string, Sema>; required?: string[]; items?: Sema; anyOf?: Sema[]; oneOf?: Sema[]; allOf?: Sema[]; enum?: unknown[]; const?: unknown; format?: string; pattern?: string;
  minimum?: number; maximum?: number; exclusiveMinimum?: number; exclusiveMaximum?: number; minLength?: number; maxLength?: number; minItems?: number; maxItems?: number; default?: unknown; $ref?: string; $defs?: Record<string, Sema> };
export interface YazmaUcu { yontem: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; yol: string; govde: Sema | null; parametre: Sema | null }

interface Kesif { modulUclariniKesfet(): Promise<{ yontem: string; yol: string; govde?: unknown; parametre?: unknown }[]> }
interface Zod { z: { toJSONSchema(s: unknown, a: { unrepresentable: 'any'; io: 'input' }): Sema } }

// Yazma uçlarının listesi ve gövde şemaları sınanan sürümün kendi tanımından gelir; yeni uç eklenince liste kendiliğinden büyür.
async function kendiUclari(kok: string): Promise<YazmaUcu[]> {
  const { modulUclariniKesfet } = await import(pathToFileURL(join(kok, 'sunucu/cekirdek/uygulama.ts')).href) as Kesif;
  const { z } = await import(pathToFileURL(join(kok, 'node_modules/zod/index.js')).href) as Zod;
  const sema = (s: unknown): Sema | null => { if (s === undefined || s === null) return null; try { return z.toJSONSchema(s, { unrepresentable: 'any', io: 'input' }); } catch { return {}; } };
  return (await modulUclariniKesfet()).filter((u) => u.yontem !== 'GET').map((u) => ({ yontem: u.yontem as YazmaUcu['yontem'], yol: u.yol, govde: sema(u.govde), parametre: sema(u.parametre) }))
    .sort((a, b) => `${a.yol} ${a.yontem}`.localeCompare(`${b.yol} ${b.yontem}`));
}

// İki sürümün kodu aynı süreçte karışmasın diye liste ayrı süreçte çıkarılır.
export async function yazmaUclari(kok: string): Promise<YazmaUcu[]> {
  const klasor = mkdtempSync(join(tmpdir(), 'tmiv2-uclar-'));
  try {
    const dosya = join(klasor, 'uclar.json');
    await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), kok, dosya], { cwd: kok });
    return JSON.parse(readFileSync(dosya, 'utf8')) as YazmaUcu[];
  } finally { rmSync(klasor, { recursive: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.argv[3] ?? '', JSON.stringify(await kendiUclari(process.argv[2] ?? '')));
  process.exit(0);
}
