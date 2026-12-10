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
  const emirler = (kart: number) => vt().tx((db) => db.sorgu<{ id: number; emirNo: string }>(
    'SELECT u.id, u.emir_no AS "emirNo" FROM uretim_emri u WHERE u.malzeme_no = $1 ORDER BY u.id DESC', [kart]));

  before(async () => {
    ortam = await testVeritabaniKur('uretim_emirleri_kart_kullanimi');
    assert.equal((await ornekVeriYukle(vt(), await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('emrin ürünü: emir sayısı, emir no örneği ve emir sayfası; emir izleri kapsanır', async () => {
    const mil = await no('mil');
    const beklenen = await emirler(mil);
    assert.ok(beklenen.length > 0);
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, mil));
    assert.deepEqual(o.kullanim.map(({ tur, adet, ornekler }) => ({ tur, adet, ornekler })),
      [{ tur: 'üretim emri', adet: beklenen.length, ornekler: beklenen.slice(0, 3).map((e) => ({ etiket: e.emirNo, yol: `/uretim-emirleri/${String(e.id)}` })) }]);
    const izler = await vt().tx((db) => malzemeKartiIzleri(db, [{ no: mil, kimlik: 'ornek-mil', stokKodu: '' }]));
    assert.deepEqual(izler.filter((i) => i.tur === 'kesin' && !o.kapsananIzler.includes(i.kayit)), []);
  });

  test('iş emri bileşeni de emri sayar; ürünü ve bileşeni aynı olan emir bir kez sayılır; bileşen izi kapsanır', async () => {
    const cubuk = await no('cubuk');
    const once = await vt().tx((db) => malzemeKartiKullanimi(db, cubuk));
    assert.ok((once.kullanim[0]?.adet ?? 0) >= 2, 'çubuk en az iki emirde bileşen');
    // Ürünü çubuk olan yeni emrin iş emrinde çubuk hem düğüm hem bileşen: üç yoldan gelen aynı emir tek sayılır.
    await vt().tx(async (db) => {
      const e = (await db.tek<{ id: number }>(`INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no)
        SELECT 'ORN-UE-CIFT', 'ORN-P', 'ORN parça', 1, acan_id, $1 FROM uretim_emri ORDER BY id LIMIT 1 RETURNING id`, [cubuk]))!.id;
      const i = (await db.tek<{ id: number }>(`INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani)
        SELECT $1, 1, 10, operasyon_tipi_id, 'ORN adım', '0.1', $2, 10, 1 FROM uretim_emirleri_is_emri ORDER BY id LIMIT 1 RETURNING id`, [e, cubuk]))!.id;
      await db.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 1)', [i, cubuk]);
    });
    const o = await vt().tx((db) => malzemeKartiKullanimi(db, cubuk));
    assert.equal(o.kullanim[0]?.adet, (once.kullanim[0]?.adet ?? 0) + 1);
    assert.equal(o.kullanim[0]?.ornekler[0]?.etiket, 'ORN-UE-CIFT');
    const izler = await vt().tx((db) => malzemeKartiIzleri(db, [{ no: cubuk, kimlik: 'ornek-cubuk', stokKodu: '' }]));
    const kesin = izler.filter((i) => i.tur === 'kesin').map((i) => i.kayit);
    assert.ok(kesin.includes('İş emri bileşeni') && kesin.includes('İş emri (düğüm)'));
    assert.deepEqual(kesin.filter((k) => !o.kapsananIzler.includes(k)), []);
  });

  test('kullanılmayan kartta boş; okuma işlemleri emir ayrıntısı ucunun yetkisiyle aynı (Risk k2)', async () => {
    assert.deepEqual(await vt().tx(async (db) => malzemeKartiKullanimi(db, await no('kesme-yagi'))), { kullanim: [], kapsananIzler: [] });
    const o = await vt().tx(async (db) => malzemeKartiKullanimi(db, await no('mil')));
    const uc = uclar.find((u) => u.yontem === 'GET' && u.yol === '/uretim-emirleri/:id');
    assert.deepEqual(uc?.yetki, { biri: o.kullanim[0]!.okumaIslemleri });
  });
});
