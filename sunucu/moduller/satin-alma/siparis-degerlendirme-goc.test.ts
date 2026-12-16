import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const DEGERLENDIRME_GOCU = '_satin_alma_siparis_degerlendirmesi.sql';

interface Ortam { ortam: TestVeritabani; klasor: string; goc: string }

async function hazirla(): Promise<Ortam> {
  const ortam = await testSemasiAc('sasdg');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sasdg-'));
  const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
  const goc = hepsi.find((ad) => ad.endsWith(DEGERLENDIRME_GOCU)) ?? '';
  assert.ok(goc, 'Değerlendirme göçü bulunamadı');
  for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  return { ortam, klasor, goc };
}

// 4509: değerlendirme tablosu boş başlar; var olan sipariş beklemez, göçten sonra açılan bekler; puan, not ve silme kısıtları.
describe('4509 sipariş değerlendirmesi göçü (gerçek PostgreSQL)', () => {
  let o: Ortam | undefined;
  const al = (): Ortam => { if (!o) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return o; };
  beforeEach(async () => { o = await hazirla(); });
  afterEach(async () => {
    if (o) { await rm(o.klasor, { recursive: true, force: true }); await o.ortam.kaldir(); }
    o = undefined;
  });

  test('var olan sipariş beklemez, yeni sipariş bekler; puan 0-100, ölçütler zorunlu, Uygun değilde not zorunlu; değerlendirilmiş sipariş silinmez', async () => {
    const { ortam, klasor, goc } = al();
    const { sahip } = ortam;
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'sasdg-yonetici', parola: 'dogru-parola-1' }));
    const firma = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN tedarik', 'tedarikci', $1) RETURNING id", [kisi]))!.id;
    await sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [firma]);
    const siparis = async (sira: number): Promise<{ id: number; talep: string }> => {
      const talep = randomUUID(); const teklif = randomUUID();
      await sahip.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, $2, 'ORN talep', $3, $3, 'siparis_verildi')`, [talep, sira, kisi]);
      await sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, '2026-01-01', 'TRY')", [talep, teklif, firma]);
      await sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-01-01')", [talep, teklif]);
      const r = await sahip.tek<{ id: number }>("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no) VALUES ($1, $2, $3) RETURNING id", [talep, teklif, `ORN-SP-${sira}`]);
      return { id: r!.id, talep };
    };
    const eski = await siparis(1);
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [goc]);
    const yeni = await siparis(2);
    const beklenir = async (id: number) => (await sahip.tek<{ b: boolean }>('SELECT degerlendirme_beklenir AS b FROM satin_alma_siparis WHERE id = $1', [id]))!.b;
    assert.equal(await beklenir(eski.id), false, 'göç öncesi sipariş beklemez');
    assert.equal(await beklenir(yeni.id), true, 'göçten sonra açılan sipariş bekler');
    assert.equal((await sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis_degerlendirmesi'))!.n, 0);

    const yaz = (id: number, alanlar: Record<string, unknown>) => {
      const s = { fiyat: true, vade: true, termin: true, kalite: true, df_yok: true, puan: 100, notlar: '', ...alanlar };
      return sahip.sorgu(
        `INSERT INTO satin_alma_siparis_degerlendirmesi (siparis_id, fiyat, vade, termin, kalite, df_yok, puan, notlar, degerlendiren_kisi_id, zaman)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())`, [id, s.fiyat, s.vade, s.termin, s.kalite, s.df_yok, s.puan, s.notlar, kisi]);
    };
    await assert.rejects(yaz(yeni.id, { puan: 101 }), /satin_alma_siparis_degerlendirmesi_puan/);
    await assert.rejects(yaz(yeni.id, { puan: -1 }), /satin_alma_siparis_degerlendirmesi_puan/);
    await assert.rejects(yaz(yeni.id, { kalite: null }), /null value/);
    await assert.rejects(yaz(yeni.id, { kalite: false, puan: 65, notlar: '  ' }), /satin_alma_siparis_degerlendirmesi_notlu/);
    await assert.rejects(yaz(yeni.id, { notlar: 'x'.repeat(2001) }), /satin_alma_siparis_degerlendirmesi_notlar/);
    await yaz(yeni.id, { kalite: false, puan: 65, notlar: 'ORN kalite sapması' });
    await yaz(eski.id, {});
    await assert.rejects(sahip.sorgu('DELETE FROM satin_alma_siparis WHERE id = $1', [yeni.id]), /satin_alma_siparis_degerlendirmesi_siparis/);
    await assert.rejects(sahip.sorgu('DELETE FROM satin_alma_karar WHERE talep_id = $1', [yeni.talep]), /satin_alma_siparis_degerlendirmesi_siparis/, 'karar silinince basamaklı silme de durur');
    assert.equal((await sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis'))!.n, 2);
    assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [], 'ikinci koşu göç uygulamaz');
  });
});
