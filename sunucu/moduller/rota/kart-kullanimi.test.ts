import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { malzemeOzetleri, ornekMalzemeNo } from '../malzemeler/disari.ts';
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

// 4359: silinemeyen kartın rotadaki kullanımı. Örnek veride Mil, Flanş ve Burç'un birer rotası var; çubuk Mil ve Burç rotasında bileşen.
describe('rota: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().tx((db) => ornekMalzemeNo(db, a)))!;

  before(async () => {
    ortam = await testVeritabaniKur('rota_kart_kullanimi');
    assert.equal((await ornekVeriYukle(vt(), await zincir('rota'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('kendi rotası: tür "rota", ad örneği, ürün sayfası yolu; rotanın izleri kapsanır, kapsanmayan iz kalmaz', async () => {
    const mil = await no('mil');
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, mil));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })), [{ tur: 'rota', adet: 1, ornekler: [{ etiket: 'Seri', yol: `/recete-rota/schema?urun=${String(mil)}` }] }]);
    const izler = await vt().tx((db) => malzemeKartiIzleri(db, [{ no: mil, kimlik: 'ornek-mil', stokKodu: '' }]));
    const kesin = izler.filter((i) => i.tur === 'kesin').map((i) => i.kayit);
    assert.ok(kesin.length > 0);
    assert.deepEqual(kesin.filter((k) => !o.kapsananIzler.includes(k)), [], 'Mil\'in rotası dışında rota izi yok');
  });

  test('bileşen: kullanan ürün sayısı, stok koduyla örnek ve o ürünün sayfası', async () => {
    const [cubuk, mil, burc] = [await no('cubuk'), await no('mil'), await no('burc')];
    const ozet = await vt().tx((db) => malzemeOzetleri(db, [mil, burc]));
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, cubuk));
    const beklenen = [mil, burc].sort((a, b) => a - b).map((id) => ({ etiket: ozet.get(id)!.kod, yol: `/recete-rota/schema?urun=${String(id)}` }));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })), [{ tur: 'ürün rotasında bileşen', adet: 2, ornekler: beklenen }]);
    assert.deepEqual(o.kapsananIzler, ['Rota bileşeni']);
  });

  test('kullanılmayan kartta boş döner; okuma işlemleri ürün sayfasının veri ucunun yetkisiyle aynı (Risk k2)', async () => {
    const yag = await no('kesme-yagi');
    assert.deepEqual(await vt().tx((db) => malzemeKartiKullanimi(db, yag)), { kullanim: [], kapsananIzler: [] });
    const uc = uclar.find((u) => u.yontem === 'GET' && u.yol === '/rota/urunler/:urunId');
    const o = await vt().tx(async (db) => malzemeKartiKullanimi(db, await no('mil')));
    assert.deepEqual(uc?.yetki, { biri: o.kullanim[0]!.okumaIslemleri });
  });
});
