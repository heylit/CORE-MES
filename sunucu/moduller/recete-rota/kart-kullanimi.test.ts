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

// 4359: silinemeyen kartı reçetesinde (adım çıktısı ya da giren malzeme) kullanan ürünler.
describe('recete-rota: malzeme kartı kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const no = async (a: Parameters<typeof ornekMalzemeNo>[1]): Promise<number> => (await vt().vt.tx((db) => ornekMalzemeNo(db, a)))!;

  before(async () => {
    ortam = await testVeritabaniKur('recete_rota_kart_kullanimi');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('recete-rota'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('adım çıktısı ve giren malzeme: ürün sayısı, stok kodu örneği, ürün sayfası; yalnız o iki iz kapsanır', async () => {
    const [levha, mil, burc] = [await no('levha'), await no('mil'), await no('burc')];
    const kisi = (await vt().sahip.tek<{ id: number }>('SELECT min(id)::int AS id FROM kisi'))!.id;
    await vt().sahip.sorgu('INSERT INTO recete_rota_adim_bagi (malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id) VALUES ($1, 10, $2, $3)', [mil, levha, kisi]);
    await vt().sahip.sorgu('INSERT INTO recete_rota_giren_statusu (malzeme_id, op_no, giren_malzeme_id, giren_op_no, guncelleyen_kisi_id) VALUES ($1, 20, $2, 10, $3), ($4, 20, $2, 10, $3)', [mil, levha, kisi, burc]);
    const ozet = await vt().vt.tx((db) => malzemeOzetleri(db, [mil, burc]));
    const o = await vt().vt.tx((db) => malzemeKartiKullanimi(db, levha));
    const urunler = [mil, burc].sort((a, b) => a - b);
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })),
      [{ tur: 'ürün reçetesi', adet: 2, ornekler: urunler.map((id) => ({ etiket: ozet.get(id)!.kod, yol: `/recete-rota/schema?urun=${String(id)}` })) }]);
    const izler = await vt().vt.tx((db) => malzemeKartiIzleri(db, [{ no: levha, kimlik: 'ornek-levha', stokKodu: '' }]));
    assert.deepEqual(izler.filter((i) => i.tur === 'kesin').map((i) => i.kayit).sort(), ['Adım bağı (çıktı)', 'Giren statüsü (giren)']);
    assert.deepEqual(o.kapsananIzler, ['Adım bağı (çıktı)', 'Giren statüsü (giren)']);
    // Ürünün kendi bağı kapsanmaz: "diğer kayıtlar"da kalır.
    const milinIzleri = await vt().vt.tx((db) => malzemeKartiIzleri(db, [{ no: mil, kimlik: 'ornek-mil', stokKodu: '' }]));
    const milOkuma = await vt().vt.tx((db) => malzemeKartiKullanimi(db, mil));
    assert.ok(milinIzleri.some((i) => i.kayit === 'Adım bağı' && !milOkuma.kapsananIzler.includes(i.kayit)));
  });

  test('kullanılmayan kartta boş; okuma işlemleri Reçete ve Rota okuma uçlarının yetkisiyle aynı (Risk k2)', async () => {
    assert.deepEqual(await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('kesme-yagi'))), { kullanim: [], kapsananIzler: [] });
    const o = await vt().vt.tx(async (db) => malzemeKartiKullanimi(db, await no('levha')));
    const okuma = uclar.filter((u) => u.yontem === 'GET');
    assert.ok(okuma.length > 0);
    for (const u of okuma) assert.deepEqual(u.yetki, { biri: o.kullanim[0]!.okumaIslemleri }, u.yol);
  });
});
