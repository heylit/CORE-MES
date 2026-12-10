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

// 4359: silinemeyen kartın stok hareketleri; yalnız sayı, örnek yok.
describe('stok: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().vt.tx((db) => ornekMalzemeNo(db, a)))!;

  before(async () => {
    ortam = await testVeritabaniKur('stok_kart_kullanimi');
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('stok'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('örnek depodaki çubuk: hareket sayısı izdeki sayıyla aynı, örnek yok; bakiye ve parti kapsanmaz, "diğer"de kalır', async () => {
    const cubuk = await no('cubuk');
    const izler = await vt().vt.tx((db) => malzemeKartiIzleri(db, [{ no: cubuk, kimlik: 'ornek-cubuk', stokKodu: '' }]));
    const hareket = izler.find((i) => i.kayit === 'Stok hareketi')?.adet ?? 0;
    assert.ok(hareket >= 2, 'örnek veride çubuğun hareketi var');
    const o = await vt().vt.tx((db) => malzemeKartiKullanimi(db, cubuk));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })), [{ tur: 'stok hareketi', adet: hareket, ornekler: [] }]);
    assert.deepEqual(o.kapsananIzler, ['Stok hareketi']);
    assert.ok(izler.some((i) => i.tur === 'kesin' && i.kayit === 'Bakiye' && !o.kapsananIzler.includes(i.kayit)));
  });

  test('hareketsiz kartta boş; okuma işlemleri malzemenin stok ayrıntısı ucunun yetkisiyle aynı (Risk k2)', async () => {
    const bos = (await vt().sahip.tek<{ no: number }>('SELECT min(k.no)::int AS no FROM malzeme_katalog_karti k WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.malzeme_id = k.no)'))!.no;
    assert.deepEqual(await vt().vt.tx((db) => malzemeKartiKullanimi(db, bos)), { kullanim: [], kapsananIzler: [] });
    const o = await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('cubuk')));
    const u = uclar.find((x) => x.yontem === 'GET' && x.yol === '/stok/malzemeler/:id');
    assert.ok(u);
    assert.deepEqual(u.yetki, { biri: [...o.kullanim[0]!.okumaIslemleri] });
  });
});
