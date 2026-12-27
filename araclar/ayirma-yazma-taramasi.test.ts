import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

// 4877 D3c: ayrılan parça yalnız sayım satırındaki `ayirma_id` ile bilinir. Yeni bir yazma yolu onu unutursa parça ilk parça kararıyla
// kendiliğinden açılır; bu yüzden sayıma yazan her yer burada bilerek kararlaştırılır.
const KOK = join(import.meta.dirname, '..', 'sunucu');
const AYIRMASIZ: Readonly<Record<string, string>> = {
  'moduller/uretim-emirleri/sorgular/gecmis-giris/sorgular.ts': 'geçmiş girişi yalnız sağlam ve hurda yazar, ayrılmaz',
  'moduller/uretim-emirleri/sorgular/lot/sorgular.ts': 'nakledilen yalnız ilk parça bekleyenidir (kararBekleyenSatirlari)',
};

test('uretim_sayimi tablosuna yazan her yer ayirma_id taşır ya da nedeni yazılıdır', () => {
  const eksik: string[] = [];
  let yazan = 0;
  for (const d of readdirSync(KOK, { recursive: true, withFileTypes: true })) {
    if (!d.isFile() || !d.name.endsWith('.ts') || d.name.endsWith('.test.ts')) continue;
    const yol = join(d.parentPath, d.name);
    for (const [, sutunlar] of readFileSync(yol, 'utf8').matchAll(/INSERT INTO uretim_sayimi\s*\(([^)]*)\)/g)) {
      yazan += 1;
      if (!sutunlar!.includes('ayirma_id')) eksik.push(relative(KOK, yol).replaceAll('\\', '/'));
    }
  }
  assert.ok(yazan > Object.keys(AYIRMASIZ).length, 'tarama hiçbir yazma bulamadı');
  assert.deepEqual(eksik.sort(), Object.keys(AYIRMASIZ).sort());
});
