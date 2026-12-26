// 5104 D3b: araç başına onay göçü. Eski günler (onaylı, taslak, sonuçlu) satır satır aynı kalır, hiçbiri yeniden yazılmaz.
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
const GOC = '20261226013000_sevkiyat_arac_onayi.sql';

let ortam: TestVeritabani;
let klasor = '';
before(async () => {
  ortam = await testSemasiAc('sevkonaygoc');
  klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sevkonay-'));
  for (const ad of (await readdir(GOC_KLASORU)).filter((a) => a.endsWith('.sql') && a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
});
after(async () => { await rm(klasor, { recursive: true, force: true }); await ortam.kaldir(); });

const id = async (sql: string, d: unknown[] = []) => (await ortam.vt.tek<{ id: number }>(`${sql} RETURNING id`, d))!.id;
// xmin satırı en son yazan işlemdir: değişmediyse satıra dokunulmamıştır.
const satirlar = (tablo: string, yeni: string[]) => ortam.vt.sorgu(`SELECT xmin::text AS yazan, to_jsonb(t) - $1::text[] AS satir FROM ${tablo} t ORDER BY 1, 2::text`, [yeni]);
const oku = async () => [await satirlar('sevkiyat_plani', []), await satirlar('sevkiyat_plan_araci', ['sefer_no', 'onaylandi', 'onaylayan_kisi_id']), await satirlar('sevkiyat_plan_duragi', ['sefer_no'])];

test('göç: eski günlerin planı, aracı ve durağı değişmez; hepsi 1. sefer olur, onaylı gün kilitli, taslak açık kalır', async () => {
  const nokta = await id("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Deneme Nokta', 'diger', 39.9, 32.8)");
  const arac = await id("INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ('Deneme Araç', 'kamyonet', 1000, 4, '08:00', '18:00')");
  const gun = async (tarih: string, onayli: boolean, sonuc: string | null) => {
    const is = await id("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES ($1, $1, 'teslimat', $2, 10, 1)", [tarih, nokta]);
    const plan = await id("INSERT INTO sevkiyat_plani (tarih, amac) VALUES ($1, 'sure')", [tarih]);
    await ortam.vt.sorgu('INSERT INTO sevkiyat_plan_araci (plan_id, arac_id) VALUES ($1, $2)', [plan, arac]);
    await ortam.vt.sorgu('INSERT INTO sevkiyat_plan_duragi (plan_id, arac_id, sira, tarih, is_id, alis) VALUES ($1, $2, 1, $3, $4, false)', [plan, arac, tarih, is]);
    if (onayli) await ortam.vt.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE id = $1', [plan]);
    if (sonuc !== null) await ortam.vt.sorgu('UPDATE sevkiyat_plan_duragi SET sonuc = $2, sonuc_zamani = now() WHERE plan_id = $1', [plan, sonuc]);
    return plan;
  };
  const onayli = await gun('2026-10-05', true, null), taslak = await gun('2026-10-06', false, null);
  await gun('2026-10-07', true, 'yapilamadi'); await gun('2026-10-08', true, 'tamamlandi');
  const once = await oku();
  await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
  assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [GOC]);
  assert.deepEqual(await oku(), once);
  assert.deepEqual(await ortam.vt.sorgu('SELECT DISTINCT a.sefer_no AS arac, d.sefer_no AS durak, a.onaylandi FROM sevkiyat_plan_araci a JOIN sevkiyat_plan_duragi d USING (plan_id, arac_id)'), [{ arac: 1, durak: 1, onaylandi: null }]);
  const sil = (plan: number) => ortam.vt.sorgu('DELETE FROM sevkiyat_plan_duragi WHERE plan_id = $1', [plan]);
  await assert.rejects(sil(onayli), (h) => (h as { code?: string }).code === '23514');
  await sil(taslak);
});
