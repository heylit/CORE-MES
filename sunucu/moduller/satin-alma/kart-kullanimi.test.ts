import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { randomUUID } from 'node:crypto';
import { malzemeKartiIzleri, malzemeKartiKullanimi } from './disari.ts';
import { uclar } from './uclar.ts';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

// 4359: silinemeyen kartı kalemine uygulanmış satın alma talepleri ve kart kopyasını taşıyan siparişler.
describe('satin-alma: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().vt.tx((db) => ornekMalzemeNo(db, a)))!;
  let kisi = 0;
  let firma = 0;
  // Talep: kalemleri (uygulanan kart) açılır; kopyalar verilirse teklif, karar ve sipariş kurulur, her kopya bir sipariş satırına yazılır.
  const talep = async (sira: number, kalemler: (number | null)[], kopyalar: number[] = [], siparisNo: string | null = null): Promise<string> => {
    const s = vt().sahip;
    const id = randomUUID();
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, $2, 'ORN talep', $3, $3, 'taslak')", [id, 900 + sira, kisi]);
    const kalemIdleri: string[] = [];
    for (const [i, m] of [...kalemler, ...kopyalar.map(() => null)].entries()) {
      const k = randomUUID();
      kalemIdleri.push(k);
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, uygulanan_malzeme_no) VALUES ($1, $2, $3, 'ORN kalem', 1, $4)", [id, k, i + 1, m]);
    }
    if (kopyalar.length === 0) return id;
    const teklif = randomUUID();
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, '2026-11-01', 'TRY')", [id, teklif, firma]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-11-01')", [id, teklif]);
    await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi) VALUES ($1, $2, $3, '2026-11-02')", [id, teklif, siparisNo]);
    for (const [i, m] of kopyalar.entries()) {
      const satir = (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 1, 'adet') RETURNING id",
        [id, teklif, kalemIdleri[kalemler.length + i]]))!.id;
      await s.sorgu("INSERT INTO satin_alma_siparis_kart_kopyasi (siparis_satiri_id, malzeme_no, kart_surumu, ayrinti) VALUES ($1, $2, 1, '{}')", [satir, m]);
    }
    return id;
  };

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_kart_kullanimi');
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('malzemeler'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    kisi = (await ortam.sahip.tek<{ id: number }>('SELECT min(id)::int AS id FROM kisi'))!.id;
    firma = (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Tedarik', 'tedarikci', $1) RETURNING id", [kisi]))!.id;
    await ortam.sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [firma]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('talep ve sipariş: kayıt başına bir kez, en yeni 3, talebi ve sipariş bölümünü açar; numarasız sipariş talep numarasıyla', async () => {
    const [cubuk, levha] = [await no('cubuk'), await no('levha')];
    const t = [await talep(1, [cubuk, cubuk]), await talep(2, [levha]), await talep(3, [cubuk]), await talep(4, [cubuk]), await talep(5, [cubuk])];
    const p1 = await talep(6, [], [cubuk, cubuk], 'SP-2026-951');
    const p2 = await talep(7, [], [cubuk], null);
    const o = await vt().vt.tx((db) => malzemeKartiKullanimi(db, cubuk));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })), [
      { tur: 'satın alma talebi', adet: 4, ornekler: [[t[4]!, 905], [t[3]!, 904], [t[2]!, 903]].map(([id, n]) => ({ etiket: `ST-2026-${String(n)}`, yol: `/satin-alma/talepler?talep=${String(id)}` })) },
      { tur: 'satın alma siparişi', adet: 2, ornekler: [
        { etiket: 'ST-2026-907', yol: `/satin-alma/talepler?talep=${p2}&bolum=order` },
        { etiket: 'SP-2026-951', yol: `/satin-alma/talepler?talep=${p1}&bolum=order` },
      ] },
    ]);
    const izler = await vt().vt.tx((db) => malzemeKartiIzleri(db, [{ no: cubuk, kimlik: 'ornek-cubuk', stokKodu: '' }]));
    const kesin = izler.filter((i) => i.tur === 'kesin' && i.adet > 0).map((i) => i.kayit).sort();
    assert.deepEqual(kesin, ['Sipariş kart kopyası', 'Talep kalemi']);
    assert.deepEqual([...o.kapsananIzler].sort(), kesin);
  });

  test('kullanılmayan kartta boş; okuma işlemleri talep kalem ve sipariş takibi uçlarının yetkisiyle aynı (Risk k2)', async () => {
    assert.deepEqual(await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('kesme-yagi'))), { kullanim: [], kapsananIzler: [] });
    const o = await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('cubuk')));
    assert.equal(o.kullanim.length, 2);
    for (const yol of ['/satin-alma-talepleri/:id/kalem-zarflari', '/satin-alma-talepleri/:id/siparis-takibi']) {
      const u = uclar.find((x) => x.yontem === 'GET' && x.yol === yol);
      assert.ok(u, yol);
      for (const k of o.kullanim) assert.deepEqual(u.yetki, { biri: [...k.okumaIslemleri] }, `${yol} ${k.tur}`);
    }
  });
});
