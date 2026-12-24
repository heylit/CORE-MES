// 4935: ağırlığı ve paleti boş bırakılabilen iş göçü. Dolu veritabanında satır değişmez; geri dönüş SQL'i yedeğe dönmeden eski şemayı verir.
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261225090506_sevkiyat_bilinmeyen_yuk.sql';
const GERI_DONUS = `
ALTER TABLE sevkiyat_isi DROP CONSTRAINT sevkiyat_isi_palet_grubu;
UPDATE sevkiyat_isi SET agirlik_kilogram = coalesce(agirlik_kilogram, 0),
  palet_sayisi = CASE WHEN palet_sayisi IS NOT NULL AND (palet_sayisi > 0 OR coalesce(agirlik_kilogram, 0) > 0) THEN palet_sayisi
                      WHEN palet_sayisi IS NULL AND coalesce(agirlik_kilogram, 0) > 0 AND palet_grubu IS NULL THEN 0 ELSE 1 END;
ALTER TABLE sevkiyat_isi DROP COLUMN palet_grubu, DROP COLUMN palet_grubu_toplam, DROP COLUMN palet_grubu_kalem,
  ALTER COLUMN agirlik_kilogram SET NOT NULL, ALTER COLUMN palet_sayisi SET NOT NULL,
  ADD CONSTRAINT sevkiyat_isi_yuk CHECK (agirlik_kilogram > 0 OR palet_sayisi > 0);`;

let ortam: TestVeritabani;
let klasor = '', nokta = 0;
before(async () => {
  ortam = await testSemasiAc('sevkyukgoc');
  klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sevkyuk-'));
  for (const ad of (await readdir(GOC_KLASORU)).filter((a) => a.endsWith('.sql') && a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  nokta = (await ortam.vt.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Deneme Nokta', 'diger', 39.9, 32.8) RETURNING id"))!.id;
});
after(async () => { await rm(klasor, { recursive: true, force: true }); await ortam.kaldir(); });

const ekle = (kg: number | null, palet: number | null, grup: [string, number, number] | null = null) => ortam.vt.sorgu(
  `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi${grup ? ', palet_grubu, palet_grubu_toplam, palet_grubu_kalem' : ''})
   VALUES ('2026-10-08', '2026-10-08', 'teslimat', $1, $2, $3${grup ? ', $4, $5, $6' : ''})`, [nokta, kg, palet, ...(grup ?? [])]);
const yukler = async () => (await ortam.vt.sorgu<{ kg: number | null; palet: number | null }>('SELECT agirlik_kilogram::float8 AS kg, palet_sayisi AS palet FROM sevkiyat_isi ORDER BY id')).map((x) => [x.kg, x.palet]);
const kisit = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
const G = '00000000-0000-4000-8000-000000000001';

test('4935 göçü: eski satırlar aynen kalır, boş yük ve durak paleti yazılır, yarım grup yazılamaz; geri dönüş eski şemayı ve kısıtı verir', async () => {
  await ekle(0, 1); await ekle(50, 0); await ekle(120.5, 2);
  await assert.rejects(ekle(0, 0), kisit('sevkiyat_isi_yuk'));
  await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
  assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [GOC]);
  const eski = [[0, 1], [50, 0], [120.5, 2]];
  assert.deepEqual(await yukler(), eski);

  await ekle(null, null); await ekle(null, 0); await ekle(80, null); await ekle(null, null, [G, 3, 2]); await ekle(40, null, [G, 3, 2]);
  await assert.rejects(ekle(null, 1, [G, 3, 2]), kisit('sevkiyat_isi_palet_grubu'));
  await assert.rejects(ekle(null, null, [G, 101, 2]), kisit('sevkiyat_isi_palet_grubu'));
  await assert.rejects(ekle(null, null, [G, 3, 1]), kisit('sevkiyat_isi_palet_grubu'));
  await assert.rejects(ortam.vt.sorgu('UPDATE sevkiyat_isi SET palet_grubu_toplam = NULL WHERE palet_grubu IS NOT NULL'), kisit('sevkiyat_isi_palet_grubu'));

  await ortam.sahip.tx(async (db) => { await db.sorgu(GERI_DONUS); await db.sorgu('DELETE FROM goc_kaydi WHERE ad = $1', [GOC]); });
  assert.deepEqual(await yukler(), [...eski, [0, 1], [0, 1], [80, 0], [0, 1], [40, 1]]);
  await assert.rejects(ekle(0, 0), kisit('sevkiyat_isi_yuk'));
  await assert.rejects(ekle(null, 1));
  assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [GOC], 'geri dönülen veritabanında göç yeniden uygulanır');
});
