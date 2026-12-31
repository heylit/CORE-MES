import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { istasyonLotKarari } from './disari.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5758: ham maddesinin bir kısmı elle verilmiş işte ayrılan parça reddedilince kalan sağlam sayılır. Reddedilen kendi hâlinde kırmızı durur;
// elle verilen, işin son parçalarını karşılar. Lot akışı kapalıdır: açıkken pay hatalı parçanın lotuna ayrılır (5735). İş 9 parça, parçaya 5 kg. Veriler uydurmadır (ORN-).
describe('5758 elle verilmiş işte ayrılan parçanın reddi (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = bolunenKararOrtami('stok_elle_ayrilan_reddi', false);
  const ekle = async (sql: string, p: unknown[]): Promise<number> => (await t.o().sahip.tek<{ id: number }>(sql, p))!.id;
  const kalite = async <T>(yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<T> => {
    const c = await t.istek('yonetici', yontem, `/kalite-merkezi/${yol}`, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde as T;
  };
  const sonKayit = async (id: number): Promise<Ayrilan> => (await t.o().sahip.tek<Ayrilan>(
    'SELECT id::int AS kayit, hedef_emir_id::int AS kol, true AS "kolAcildi" FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [id]))!;
  // Ölçüm sınır dışı çıkar, son uygun ölçümden beri sayılan üç parça ayrılır ve hatalı bulunur; sonraki ölçüm uygundur.
  const olcupAyir = async (id: number, op: number): Promise<Ayrilan> => {
    const malzeme = await ekle('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [id]), kisi = t.kim('yonetici').id;
    const is = (await t.o().sahip.tek<{ id: number; makine: number }>('SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]))!;
    const ozet = createHash('sha256').update(randomUUID()).digest('hex');
    await t.o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, kisi]);
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id::int AS id", [kisi]);
    const resim = await ekle("INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id::int AS id", [malzeme, belge, ozet, kisi]);
    const balon = await ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2) RETURNING id::int AS id", [resim, kisi]);
    const olc = (uygun: boolean) => ekle(`INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, makine_id, zaman)
      VALUES ($1, $2, $3, $4, 'operator', $5, $6, $7, clock_timestamp()) RETURNING id::int AS id`, [balon, id, uygun ? '10' : '100', uygun, t.kim('operator').id, is.id, is.makine]);
    const olcum = await olc(false), g = await kalite<{ ayrilacak: number; kalan: number }>('GET', `olcum-cevaplari/${String(olcum)}/ayirma`);
    await kalite('POST', `olcum-cevaplari/${String(olcum)}`, { cevap: 'dogru', gorulen: { ayrilacak: g.ayrilacak, kalan: g.kalan } });
    const ayirma = await ekle('SELECT id::int AS id FROM kalite_merkezi_ayirma WHERE olcum_id = $1', [olcum]);
    await kalite('POST', `ayirmalar/${String(ayirma)}/karar`, { karar: 'hatali', adet: Number(g.ayrilacak), hurdaNedeniKodu: 'EP-H' });
    await olc(true);
    return sonKayit(id);
  };
  // op'a kadar 9 parça gelir, op'ta üçü sayılır; üçü ölçümle ayrılır ve reddedilir.
  const reddedilmis = async (r: Rota, op: 20 | 30, elle: number): Promise<Is> => {
    const x = await t.isAc(r, 'ret');
    if (elle > 0) await t.verildi(x, String(elle));
    for (const o of [10, 20]) if (o < op) await t.say(x.id, o, 9);
    await t.basla(x.id, op);
    await t.sayimYaz(x.id, 2);
    await t.kararVer(await olcupAyir(x.id, op), 'red');
    return x;
  };
  const dur = (l: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(l).filter(([, m]) => m !== 0));

  for (const r of [DUZ, ONCULLU]) for (const op of [20, 30] as const) for (const elle of [0, 5, 20]) test(`${r.ad} rota, OP ${String(op)}, elle ${String(elle)} kg: kalan altı sayılır, geri alınıp yeniden sayılır, üç parça kırmızı kalır`, async () => {
    const x = await reddedilmis(r, op, elle), once = `OP${String(op - 10)}`, bu = `OP${String(op)}`, stoktan = 6 - elle / 5;
    assert.deepEqual(await t.parcalar(x), { [`${once} red`]: 3, [`${once} serbest`]: stoktan });
    await t.sayimYaz(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { [`${once} red`]: 3, [`${bu} serbest`]: stoktan });
    // Geri alınanda önce elle verilen döner, kalanı parçadır.
    await t.sayimYaz(x.id, -2);
    const donen = Math.max(0, 2 - elle / 5);
    assert.deepEqual(await t.parcalar(x), dur({ [`${once} red`]: 3, [`${once} serbest`]: donen, [`${bu} serbest`]: stoktan - donen }));
    await t.sayimYaz(x.id, 2);
    await t.bitir(x.id);
    await t.kalaniSay(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { [`${once} red`]: 3, 'ürün serbest': 6 });
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
  // Parça ölçümle değil "Hatalı" düğmesiyle ayrılır; payı işin satırında serbest durur, ret onu kırmızıya alır (5717).
  for (const r of [DUZ, ONCULLU]) for (const op of [10, 20, 30] as const) for (const elle of [0, 5, 20]) test(`${r.ad} rota, OP ${String(op)}, elle ${String(elle)} kg: düğmeyle ayrılan reddedilir, kalan altı sayılır`, async () => {
    const x = await t.isAc(r, 'ret'), once = op === 10 ? 'ham' : `OP${String(op - 10)}`;
    if (elle > 0) await t.verildi(x, String(elle));
    for (const o of [10, 20]) if (o < op) await t.say(x.id, o, 9);
    await t.basla(x.id, op);
    const isEmriId = await ekle('SELECT id::int AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 3, isEmriId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.kararVer(await sonKayit(x.id), 'red');
    await t.sayimYaz(x.id, 5);
    // Elle verilen ham madde stokta durmaz: reddedilenin ondan karşılanan kadarı kırmızı yazılmaz.
    const kirmizi = op === 10 && elle === 20 ? 1 : 3;
    assert.deepEqual(await t.parcalar(x), { [`${once} red`]: kirmizi, [`OP${String(op)} serbest`]: op === 10 && elle === 20 ? 4 : 6 - elle / 5 });
    await t.bitir(x.id);
    await t.kalaniSay(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { [`${once} red`]: kirmizi, 'ürün serbest': 6 });
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
  test('bölünmüş işte kırmızı fire yazılıp çıkarılır: pay iki kez düşülmez, önceki operasyonda parça artmaz', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.verildi(x, '5');
    await t.say(x.id, 10, 9);
    const kol = await t.kolAyir(x.id, 2, 5, 40);
    await t.basla(kol, 20);
    await t.sayimYaz(kol, 2);
    await t.kararVer(await olcupAyir(kol, 20), 'red');
    const s = (await t.o().sahip.tek<{ konum: number; parti: number | null; statu: number }>(
      "SELECT konum_id::int AS konum, parti_id::int AS parti, statu_id::int AS statu FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', {
      malzemeId: x.ham, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaliteDurumu: 'red', miktar: '15', cikisNedeni: 'fire', uretimEmriId: kol, aciklama: 'ORN fire',
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sayimYaz(kol, 2);
    await t.bitir(kol);
    await t.kalaniSay(kol, 2);
    for (const op of [20, 30]) await t.say(x.id, op, 4);
    await t.kalaniSay(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 6 });
  });
  test('gerçek eksik gizlenmez: altı sağlam varken yedinci sayılırsa eksik bir parçadır', async () => {
    const x = await reddedilmis(DUZ, 20, 5);
    await assert.rejects(t.sayimYaz(x.id, 7), /yetmiyor; 5 eksik/u);
    await t.sayimYaz(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 3, 'OP20 serbest': 5 });
  });
  // Lotun reddiyle kırmızı duran başka parça fire yazılırsa ayrılıp reddedilenler yerinde kalır, sayım onları almaz.
  for (const [ad, lottan, fire, kalan, red] of [['lotla reddedilen bir parça', 1, 1, 5, 3], ['ayrılan üç parçanın hepsi', 0, 3, 6, 0]] as const) test(`${ad} fire yazılır: kalan ${String(kalan)} sağlam ürün olur`, async () => {
    const x = await reddedilmis(DUZ, 20, 10);
    const { id: isEmriId, ist } = (await t.o().sahip.tek<{ id: number; ist: number }>('SELECT id::int AS id, istasyon_id::int AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.id]))!;
    if (lottan > 0) await t.o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.id, isEmriId, istasyonId: ist, kisiId: t.kim('yonetici').id, adet: String(lottan), karar: 'ret', lotNo: `ORN-R-${String(x.id)}` }));
    const s = (await t.o().sahip.tek<{ konum: number; parti: number | null; statu: number }>(
      "SELECT konum_id::int AS konum, parti_id::int AS parti, statu_id::int AS statu FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', {
      malzemeId: x.ham, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaliteDurumu: 'red', miktar: String(fire * 5), cikisNedeni: 'fire', uretimEmriId: x.id, aciklama: 'ORN fire',
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sayimYaz(x.id, kalan);
    await t.bitir(x.id);
    await t.kalaniSay(x.id, kalan);
    assert.deepEqual(await t.parcalar(x), dur({ 'OP10 red': red, 'ürün serbest': kalan }));
  });
});
