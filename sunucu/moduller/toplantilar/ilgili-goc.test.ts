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

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const ILGILI_GOCU = '_toplantilar_ilgili.sql';

describe('toplantı ilgili kayıt göçü dolu tabloda (4142-2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('topilgiligoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-topilgili-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('bugünkü konu bağları ana ilgili kayıt olarak kopyalanır; serbest konu kopyalanmaz; eski sütunlar değişmez', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(ILGILI_GOCU));
    assert.ok(goc, 'ilgili kayıt göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    const [firma, rfq, tFirma, tRfq, tSerbest] = await vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'tig-kisi', kullaniciAdi: 'tig-kisi', parola: 'dogru-parola-1' });
      const f = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [kisi]))!.id;
      const r = (await db.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-G', $1, 'ORN Mil', $2) RETURNING id", [f, kisi]))!.id;
      const ac = async (baslik: string, firmaId: number | null, rfqId: number | null) => (await db.tek<{ id: number }>(
        `INSERT INTO toplantilar_toplanti (baslik, tur, baslangic, bitis, duzenleyen_kisi_id, firma_id, rfq_id)
         VALUES ($1, 'diger', now(), now() + interval '1 hour', $2, $3, $4) RETURNING id`, [baslik, kisi, firmaId, rfqId]))!.id;
      return [f, r, await ac('ORN firma', f, null), await ac('ORN rfq', null, r), await ac('ORN serbest', null, null)] as const;
    });

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    const satirlar = await vt.sorgu<{ toplanti_id: number; sira: number; ana: boolean; firma_id: number | null; rfq_id: number | null }>(
      'SELECT toplanti_id, sira, ana, firma_id, rfq_id FROM toplantilar_ilgili ORDER BY toplanti_id');
    assert.deepEqual(satirlar.map((s) => [s.toplanti_id, s.sira, s.ana, s.firma_id, s.rfq_id]), [[tFirma, 1, true, firma, null], [tRfq, 1, true, null, rfq]]);
    assert.ok(!satirlar.some((s) => s.toplanti_id === tSerbest));
    const eski = await vt.sorgu<{ id: number; firma_id: number | null; rfq_id: number | null }>('SELECT id, firma_id, rfq_id FROM toplantilar_toplanti ORDER BY id');
    assert.deepEqual(eski.map((t) => [t.id, t.firma_id, t.rfq_id]), [[tFirma, firma, null], [tRfq, null, rfq], [tSerbest, null, null]]);

    // Kısıtlar: tek kayıt, tek ana, ana başta, aynı kayıt bir kez.
    const red = (sql: string, ad: string) => assert.rejects(vt.sorgu(sql), (h: { constraint?: string }) => h.constraint === ad, ad);
    await red(`INSERT INTO toplantilar_ilgili (toplanti_id, sira, firma_id, rfq_id) VALUES (${String(tSerbest)}, 1, ${String(firma)}, ${String(rfq)})`, 'toplantilar_ilgili_tek_kayit');
    await red(`INSERT INTO toplantilar_ilgili (toplanti_id, sira, ana, firma_id) VALUES (${String(tSerbest)}, 2, true, ${String(firma)})`, 'toplantilar_ilgili_ana_basta');
    await red(`INSERT INTO toplantilar_ilgili (toplanti_id, sira, firma_id) VALUES (${String(tFirma)}, 2, ${String(firma)})`, 'toplantilar_ilgili_firma_tekil');
    await vt.sorgu(`INSERT INTO toplantilar_ilgili (toplanti_id, sira, rfq_id) VALUES (${String(tFirma)}, 2, ${String(rfq)})`);
  });
});
