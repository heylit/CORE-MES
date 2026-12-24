import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GERCEK_KLASOR = fileURLToPath(new URL('../../gocler/', import.meta.url));

const KILIT = /SmartES/;

// 4850 T40: göç dolu veritabanında satır yazmaz ve kapıların cevabını değiştirmez. Veriler uydurmadır (ORN-).
describe('SmartES yönetimi göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  const acik = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  before(async () => {
    ortam = await testSemasiAc('gocsmy');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-gocsmy-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test("SmartES, CORE ve arşivdeki emirde yeni alanlar boş, öteki alanlar ve sürüm aynı; SmartES emri kilitli, CORE emri açık kalır", async () => {
    const hepsi = (await readdir(GERCEK_KLASOR)).filter((ad) => ad.endsWith('.sql')).sort();
    const sira = hepsi.findIndex((ad) => ad.endsWith('_uretim_emirleri_smartes_yonetim.sql'));
    assert.equal(sira > 0, true, 'yönetim göçü bulunamadı');
    for (const ad of hepsi.slice(0, sira)) await copyFile(join(GERCEK_KLASOR, ad), join(klasor, ad));
    const { ayar, sema, sahip } = acik();
    await gocleriUygula(ayar, klasor, { sema });
    const kisi = (await sahip.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('ORN kişi') RETURNING id"))!.id;
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNG', 'ORN') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNG1', 'ORN', $1) RETURNING id", [merkez]))!.id;
    const ekle = (kaynak: string | null, no: string | null, arsiv: boolean) => sahip.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
      return (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, arsiv)
         VALUES ('ORN-P', 'ORN', 5, $1, $2, $3, $4, $5) RETURNING id`, [ist, kisi, kaynak, no, arsiv]))!.id;
    });
    const smartes = await ekle('smartes', 'ORN-1', false);
    const core = await ekle(null, null, false);
    const arsivde = await ekle('smartes', 'ORN-2', true);
    const adet = (id: number) => sahip.sorgu('UPDATE uretim_emri SET adet = 6 WHERE id = $1', [id]);
    const kapilar = async (ne: string) => {
      for (const id of [smartes, arsivde]) await assert.rejects(adet(id), KILIT, `${ne} ${String(id)}`);
      await adet(core);
    };
    await kapilar('göçten önce');
    const satirlar = () => sahip.sorgu<{ e: Record<string, unknown> }>('SELECT to_jsonb(e) AS e FROM uretim_emri e ORDER BY id');
    const once = await satirlar();

    await copyFile(join(GERCEK_KLASOR, hepsi[sira]!), join(klasor, hepsi[sira]!));
    await gocleriUygula(ayar, klasor, { sema });
    const yeni = { smartes_yonetim: null, smartes_sayimi: null, smartes_sayim_siniri: null, smartes_esitleme_ani: null };
    assert.deepEqual(await satirlar(), once.map((x) => ({ e: { ...x.e, ...yeni } })));
    await kapilar('göçten sonra');
  });
});
