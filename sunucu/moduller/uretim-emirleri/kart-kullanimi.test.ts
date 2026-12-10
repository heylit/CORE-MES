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

// 4359: silinemeyen kartı kullanan üretim emirleri. Örnek veride Mil, Flanş ve Burç emirleri var; çubuk Mil ve Burç emrinin bileşeni.
describe('uretim-emirleri: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().tx((db) => ornekMalzemeNo(db, a)))!;
  const emirler = (sart: string, kart: number) => vt().tx((db) => db.sorgu<{ id: number; emirNo: string }>(
    `SELECT DISTINCT u.id, u.emir_no AS "emirNo" FROM uretim_emri u LEFT JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id
       LEFT JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id WHERE ${sart} ORDER BY u.id DESC`, [kart]));

  before(async () => {
    ortam = await testVeritabaniKur('uretim_emirleri_kart_kullanimi');
    assert.equal((await ornekVeriYukle(vt(), await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('emrin ürünü: emir sayısı, emir no örneği ve emir sayfası; emir izleri kapsanır', async () => {
    const mil = await no('mil');
    const beklenen = await emirler('u.malzeme_no = $1', mil);
    assert.ok(beklenen.length > 0);
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, mil));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })),
      [{ tur: 'üretim emri', adet: beklenen.length, ornekler: beklenen.slice(0, 3).map((e) => ({ etiket: e.emirNo, yol: `/uretim-emirleri/${String(e.id)}` })) }]);
    const izler = await vt().tx((db) => malzemeKartiIzleri(db, [{ no: mil, kimlik: 'ornek-mil', stokKodu: '' }]));
    assert.deepEqual(izler.filter((i) => i.tur === 'kesin' && !o.kapsananIzler.includes(i.kayit)), []);
  });

  test('iş emri bileşeni de emri sayar; aynı emir bir kez sayılır', async () => {
    const cubuk = await no('cubuk');
    const beklenen = await emirler('b.malzeme_no = $1 OR i.dugum_malzeme_id = $1 OR u.malzeme_no = $1', cubuk);
    assert.ok(beklenen.length >= 2, 'çubuk en az iki emirde bileşen');
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, cubuk));
    assert.equal(o.kullanim[0]?.adet, beklenen.length);
    assert.deepEqual(o.kullanim[0]?.ornekler.map((x) => x.etiket), beklenen.slice(0, 3).map((e) => e.emirNo));
  });

  test('kullanılmayan kartta boş; okuma işlemleri emir ayrıntısı ucunun yetkisiyle aynı (Risk k2)', async () => {
    assert.deepEqual(await vt().tx(async (db) => malzemeKartiKullanimi(db, await no('kesme-yagi'))), { kullanim: [], kapsananIzler: [] });
    const o = await vt().tx(async (db) => malzemeKartiKullanimi(db, await no('mil')));
    const uc = uclar.find((u) => u.yontem === 'GET' && u.yol === '/uretim-emirleri/:id');
    assert.deepEqual(uc?.yetki, { biri: o.kullanim[0]!.okumaIslemleri });
  });
});
