import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { PLANLAMA_ANAHTARI } from './planlama-servis.ts';
import * as sorgular from './sorgular.ts';

// 4998: göçten önce açılan taslakta "canlıda" saatten okunmayı sürdürür, sonra açılanda çalışma sürümünden okunur. Veriler uydurmadır.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC_EKI = '_plan_calisma_surumu.sql';

describe('taslağın çalışma sürümü göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('plcalsurum');
    klasor = await mkdtemp(join(tmpdir(), 'calisma-surumu-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski canlı planda ve eski açık taslakta sonuç göçle değişmez; yeni taslakta sürüm belirler, son canlıya alınan sayılır', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC_EKI));
    assert.ok(goc, 'göç bulunamadı');
    for (const ad of hepsi.filter((x) => x < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'plcalsurum', parola: 'dogru-parola-1' }));

    const canlida = () => vt.tx((db) => sorgular.calismaSonYayindan(db, PLANLAMA_ANAHTARI));
    const taslak = async (ad: string, acilma: string, ek: { surum: number | null } | null = null) => (await sahip.tek<{ id: number }>(
      `INSERT INTO plan_senaryosu (ad, taban_plan_surumu, acan_kisi_id, acilma${ek === null ? '' : ', calisma_surumu'})
       VALUES ($1, 1, $2, $3::timestamptz${ek === null ? '' : ', $4'}) RETURNING id`, [ad, kisi, acilma, ...(ek === null ? [] : [ek.surum])]))!.id;
    const canliyaAl = async (id: number, kapanma: string) => {
      await sahip.sorgu("UPDATE plan_senaryosu SET durum = 'canliya_alindi', kapanma = $2::timestamptz, kapatan_kisi_id = $3 WHERE id = $1", [id, kapanma, kisi]);
    };
    const calisma = (surum: number, zaman: string) => sahip.sorgu(
      `INSERT INTO plan_planlama_kaydi (anahtar, bicim, deger, surum, guncelleyen_kisi_id, guncellendi) VALUES ($1, 'json', '{}'::jsonb, $2, $3, $4::timestamptz)
       ON CONFLICT (anahtar) DO UPDATE SET surum = excluded.surum, guncellendi = excluded.guncellendi`, [PLANLAMA_ANAHTARI, surum, kisi, zaman]);

    await calisma(5, '2026-01-01T08:00Z');
    await canliyaAl(await taslak('Eski canlı', '2026-01-01T09:00Z'), '2026-01-01T09:05Z');
    const acik = await taslak('Eski açık', '2026-01-01T10:00Z');

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    assert.deepEqual(await sahip.sorgu('SELECT calisma_surumu, surum_izli FROM plan_senaryosu ORDER BY id'),
      [{ calisma_surumu: null, surum_izli: false }, { calisma_surumu: null, surum_izli: false }]);
    assert.equal(await canlida(), true, 'K8: canlıya alma çalışmanın yazımından sonra');
    await calisma(6, '2026-01-01T09:30Z');
    assert.equal(await canlida(), false, 'K8: çalışma sonra değişti');

    await canliyaAl(acik, '2026-01-02T08:00Z');
    assert.equal(await canlida(), true, 'K10: eski açık taslak saatten okunur');
    await calisma(7, '2026-01-02T09:00Z');
    assert.equal(await canlida(), false, 'K10');

    // İki yeni taslak ters sırada canlıya alınır: sonra açılan (sürümü eski) önce, önce açılan (sürümü güncel) sonra.
    const once = await taslak('Önce açılan', '2026-01-03T08:00Z', { surum: 7 });
    const sonra = await taslak('Sonra açılan', '2026-01-03T09:00Z', { surum: 6 });
    await canliyaAl(sonra, '2026-01-03T10:00Z');
    assert.equal(await canlida(), false, 'sürümü çalışmanınki değil');
    await canliyaAl(once, '2026-01-03T11:00Z');
    assert.equal(await canlida(), true, 'son canlıya alınan sayılır, son açılan değil');
    await canliyaAl(await taslak('Çalışmadan kurulmamış', '2026-01-04T08:00Z', { surum: null }), '2026-01-04T08:05Z');
    assert.equal(await canlida(), false, 'K4: sürümü boş');
  });

  test('K9: canlı plan ya da çalışma yoksa "canlıda" değildir', async () => {
    const bos = await testSemasiAc('plcalbos');
    try {
      await gocleriUygula(bos.ayar, GOC_KLASORU, { sema: bos.sema });
      assert.equal(await bos.vt.tx((db) => sorgular.calismaSonYayindan(db, PLANLAMA_ANAHTARI)), false);
    } finally { await bos.kaldir(); }
  });
});
