import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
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

// 4359: silinemeyen kartı satırında taşıyan satış siparişleri ve teklifler.
describe('siparisler: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().vt.tx((db) => ornekMalzemeNo(db, a)))!;
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await vt().sahip.tek<{ id: number }>(sql, p))!.id;
  let kisi = 0;
  let firma = 0;
  const siparis = async (sira: number, satirlar: number[]): Promise<number> => {
    const id = await tek(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
      VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id`, [`SS-2026-${String(900 + sira)}`, firma, kisi]);
    for (const [i, m] of satirlar.entries()) await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, $2, $3, 1) RETURNING id', [id, i + 1, m]);
    return id;
  };
  const teklif = async (sira: number, satirlar: number[]): Promise<number> => {
    const id = await tek("INSERT INTO siparisler_teklif (no, firma_id, baslik, olusturan_id) VALUES ($1, $2, 'ORN teklif', $3) RETURNING id", [`TK-2026-${String(900 + sira)}`, firma, kisi]);
    for (const [i, m] of satirlar.entries()) await tek("INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar) VALUES ($1, $2, $3, 'ORN kalem', 1) RETURNING id", [id, i + 1, m]);
    return id;
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_kart_kullanimi');
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('malzemeler'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    kisi = (await ortam.sahip.tek<{ id: number }>('SELECT min(id)::int AS id FROM kisi'))!.id;
    firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri', 'musteri', $1) RETURNING id", [kisi]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('sipariş ve teklif: sipariş başına bir kez, en yeni 3, ayrıntı yolu; yalnız iki satır izi kapsanır', async () => {
    const [mil, flans] = [await no('mil'), await no('flans')];
    const s = [await siparis(1, [mil]), await siparis(2, [mil, mil]), await siparis(3, [flans]), await siparis(4, [mil]), await siparis(5, [mil, flans])];
    const t = await teklif(1, [mil, mil]);
    const o = await vt().vt.tx((db) => malzemeKartiKullanimi(db, mil));
    const en = (id: number): string => `SS-2026-${String(900 + s.indexOf(id) + 1)}`;
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })), [
      { tur: 'satış siparişi', adet: 4, ornekler: [s[4]!, s[3]!, s[1]!].map((id) => ({ etiket: en(id), yol: `/siparisler/${String(id)}` })) },
      { tur: 'teklif', adet: 1, ornekler: [{ etiket: 'TK-2026-901', yol: `/siparisler/teklifler/${String(t)}` }] },
    ]);
    const izler = await vt().vt.tx((db) => malzemeKartiIzleri(db, [{ no: mil, kimlik: 'ornek-mil', stokKodu: '' }]));
    const kesin = izler.filter((i) => i.tur === 'kesin' && i.adet > 0).map((i) => i.kayit).sort();
    assert.deepEqual(kesin, ['Sipariş satırı', 'Teklif satırı']);
    assert.deepEqual([...o.kapsananIzler].sort(), kesin);
  });

  test('kullanılmayan kartta boş; okuma işlemleri sipariş ve teklif ayrıntı uçlarının yetkisiyle aynı (Risk k2)', async () => {
    assert.deepEqual(await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('kesme-yagi'))), { kullanim: [], kapsananIzler: [] });
    const o = await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('mil')));
    for (const yol of ['/siparisler/:id', '/siparisler/teklifler/:id']) {
      const u = uclar.find((x) => x.yontem === 'GET' && x.yol === yol);
      assert.ok(u, yol);
      for (const k of o.kullanim) assert.deepEqual([u.yetki].flat(), [...k.okumaIslemleri], `${yol} ${k.tur}`);
    }
  });
});
