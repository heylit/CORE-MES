import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MuayeneAyrintisi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import type { HataliLotSecimi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { emirBaslat, smartesHataliKaydi } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';
import { DALLI, DUZ } from './gec-karar-ortak.test.ts';
import { KARANTINA_LOTU_YOK } from './servis/uretim-lotu.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5604: dallı işte istasyonda iki lot durur: ilerleyen malzemenin (A dalı, parça başına 5) ve B dalının (parça başına 2). Hatalı parça kendi
// malzemesinin lotundan ayrılır; lot verilmese de, öteki dalın kartı verilse de. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
export const TUMU = [...KARARLAR, 'red'] as const;
type Karar = (typeof TUMU)[number];
export type Kart = 'lotsuz' | 'öteki dalın kartı' | 'kendi kartı' | 'SmartES';
interface Cevap { kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean; uyari: string | null; karantinaLotu: { lotNo: string } | null; ayrinti?: HataliLotSecimi }
export function dalliHataliLotuOrtami(sema: string, lotlu = true) {
  const t = bolunenKararOrtami(sema, lotlu);
  const { o, istek } = t;
  // Malzeme ve kalite başına parça adedi.
  const hal = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ k: string; m: number }>(
    `SELECT CASE b.malzeme_id WHEN $1 THEN 'A' WHEN $2 THEN 'B' ELSE 'ürün' END || ' ' || b.kalite_durumu AS k,
            (sum(b.miktar) / CASE b.malzeme_id WHEN $1 THEN 5 WHEN $2 THEN 2 ELSE 1 END)::float8 AS m
       FROM stok_bakiye b WHERE b.malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) GROUP BY b.malzeme_id, b.kalite_durumu HAVING sum(b.miktar) <> 0`,
    [x.ham, x.ikinci, x.id])).map((r) => [r.k, r.m]));
  const lotlar = (x: Is, malzemeId: number): Promise<{ id: number; lotNo: string }[]> => o().sahip.sorgu(
    `SELECT id::int AS id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND hatali_kaydi_id IS NULL ORDER BY id`, [x.id, malzemeId]);
  const istekle = (e: number, adet: number, ek: object = {}) => istek<Cevap>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, ...ek });
  const ayir = async (x: Is, e: number, adet: number, kart: Kart, dal: 'A' | 'B'): Promise<Ayrilan> => {
    if (kart === 'SmartES') {
      const h = await t.tx((db) => smartesHataliKaydi(db, t.yonetici(), e, { hurdaNedeniKodu: 'EP-H', adet, aciklama: null }, 1));
      return { kayit: h.kayitId, kol: h.hedefEmir.id, kolAcildi: h.kolAcildi };
    }
    const malzeme = (kart === 'kendi kartı') === (dal === 'A') ? x.ham : x.ikinci;
    const c = await istekle(e, adet, kart === 'lotsuz' ? {} : { refakatPartisiId: (await lotlar(x, malzeme))[0]!.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const { uyari, karantinaLotu } = c.govde;
    if (kart === 'öteki dalın kartı' && karantinaLotu !== null) assert.ok(uyari?.includes('Okutulan kart bu parçanın malzemesinin değil') === true, JSON.stringify(c.govde));
    return { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
  };
  return { ...t, hal, lotlar, istekle, ayir };
}
// Hatalının ayrıldığı adım ve öncesinde biten adımlar.
export const YERLER = [
  { op: 10, dal: 'A', once: [] }, { op: 20, dal: 'A', once: [10] }, { op: 25, dal: 'B', once: [10, 20] }, { op: 30, dal: 'A', once: [10, 20, 25] },
] as const;
export function adimDenemeleri(sema: string, kartlar: readonly Kart[], kararlar: readonly Karar[] = TUMU, yerler: readonly (typeof YERLER)[number][] = YERLER): void {
  const t = dalliHataliLotuOrtami(sema);
  for (const kart of kartlar) for (const { op, dal, once } of yerler) for (const k of kararlar) test(`OP ${op}, ${kart}: ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    for (const p of once) await t.say(x.id, p, 9);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const oteki = await t.lotlar(x, dal === 'A' ? x.ikinci : x.ham);
    const h = await t.ayir(x, x.id, 2, kart, dal);
    const ayrilinca = await t.hal(x);
    assert.equal(ayrilinca[`${dal} karar_bekliyor`], 2, JSON.stringify(ayrilinca));
    assert.deepEqual(await t.lotlar(x, dal === 'A' ? x.ikinci : x.ham), oteki, 'öteki dalın lotunun numarası değişmez');
    await t.bitir(x.id);
    await t.kararVer(h, k);
    const kararda = await t.hal(x);
    assert.equal(kararda[`${dal} red`], k === 'red' ? 2 : undefined, JSON.stringify(kararda));
    assert.equal(kararda[`${dal} karar_bekliyor`], undefined);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'hurda' || k === 'red' ? 7 : 9;
    await t.kalaniSay(x.id, saglam);
    const son = await t.hal(x);
    assert.deepEqual([son['ürün serbest'] ?? 0, son['ürün sartli'] ?? 0], k === 'sartli_kabul' ? [7, 2] : [saglam, 0], JSON.stringify(son));
    assert.equal(son[`${dal} serbest`], undefined, JSON.stringify(son));
  });
}
export function ozelDenemeler(sema: string): void {
  const t = dalliHataliLotuOrtami(sema);
  test('kaynağında muayenenin reddi: parça karar bekler, rette kırmızı olur', async () => {
    const kym = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM'"))!.id;
    for (const k of ['red', 'rework'] as const) {
      t.kanalSec('ret');
      const x: Is = { ...await t.kur({ adimlar: DALLI.adimlar, stok: '45', opEk: { 20: { operasyonTipiId: kym, muayene: { yer: 'bizde', yapan: 'musteri', haberGun: 3, belgeler: [] } } } }), rota: DALLI, es: false };
      await t.say(x.id, 10, 9);
      const m = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.id]))!.id;
      const a = await t.istek<MuayeneAyrintisi>('yonetici', 'GET', `/kaynakta-muayeneler/${m}`);
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
      const c = await t.istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/karar`, {
        bekleyen: a.govde.satir.bekleyen, kararNo: a.govde.kararNo, kabul: 7, red: 2, muayeneEden: 'ORN kişi', kurulus: 'ORN kuruluş', muayeneTarihi: tesisGunu(Date.now()), hurdaNedeniKodu: 'EP-H', aciklama: null, // saat-serbest: sunucu da aynı gerçek günü okur
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await t.hal(x), { 'A karar_bekliyor': 2, 'A serbest': 7, 'B serbest': 9 });
      const h = (await t.o().sahip.tek<{ id: number; kol: number }>('SELECT id, hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.id]))!;
      await t.kararVer({ kayit: h.id, kol: h.kol, kolAcildi: true }, k);
      if (k === 'red') { assert.equal((await t.hal(x))['A red'], 2); continue; }
      assert.equal((await t.hal(x))['A serbest'], 9);
    }
  });
  test('ilerleyen malzemenin iki lotu varken terminal yalnız o ikisini sorar; lot sorulamayan yolda hatalı lotu ayrılmaz', async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DALLI, '25');
    await t.lotluVer(x.id, x.ham, '20');
    const ikisi = await t.lotlar(x, x.ham), [yan] = await t.lotlar(x, x.ikinci);
    assert.equal(ikisi.length, 2);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 3);
    for (const ek of [{ lotSorulur: true }, { refakatPartisiId: yan!.id }]) {
      const c = await t.istekle(x.id, 1, ek);
      assert.deepEqual([c.durum, c.govde.ayrinti?.neden, c.govde.ayrinti?.lotlar.map((l) => l.id)], [409, 'lot-secilmeli', ikisi.map((l) => l.id)], JSON.stringify(c.govde));
    }
    const h = await t.istekle(x.id, 1, { refakatPartisiId: ikisi[1]!.id });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.doesNotMatch(JSON.stringify(h.govde), /Okutulan kart/);
    assert.equal((await t.hal(x))['A karar_bekliyor'], 1);
    assert.match(JSON.stringify((await t.istekle(x.id, 1)).govde), /Hatalı lotu ayrılmadı/);
  });
  for (const op of [10, 30] as const) for (const k of TUMU) test(`bölünmüş işin partisinde OP ${op}: ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    const [parti, oteki] = (await t.dagit(x.id, [5, 4])) as [number, number];
    if (op === 30) for (const p of [10, 20, 25]) await t.say(parti, p, 5);
    await t.basla(parti);
    await t.sayimYaz(parti, 2);
    const h = await t.ayir(x, parti, 2, 'lotsuz', 'A');
    const ayrilinca = await t.hal(x);
    assert.equal(ayrilinca['A karar_bekliyor'], 2, JSON.stringify(ayrilinca));
    await t.bitir(parti);
    await t.kararVer(h, k);
    assert.equal((await t.hal(x))['A red'], k === 'red' ? 2 : undefined);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'hurda' || k === 'red' ? 3 : 5;
    await t.kalaniSay(parti, saglam);
    await t.kalaniSay(oteki, 4);
    const son = await t.hal(x);
    assert.equal((son['ürün serbest'] ?? 0) + (son['ürün sartli'] ?? 0), saglam + 4, JSON.stringify(son));
    assert.equal(son['ürün sartli'], k === 'sartli_kabul' ? 2 : undefined);
  });
}
// K3: yeniden işlenen partide yine hatalı.
export function partiDenemeleri(sema: string): void {
  const t = dalliHataliLotuOrtami(sema);
  for (const [yer, adet] of [['rework adımında', 2], ['tekrar operasyonunda', 2], ['tekrar operasyonunda', 1]] as const) for (const k of TUMU) test(`yeniden işlenen 2 parçanın ${adet} tanesi ${yer} yine hatalı: ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    const [ilk] = await t.hataliylaBitir(x.id, 7, 2);
    await t.kararVer(ilk!, 'rework');
    const kol = ilk!.kol;
    if (yer === 'tekrar operasyonunda') await t.say(kol, undefined, 2);
    const h = adet === 1 ? (await t.hataliylaBitir(kol, 1, 1))[0]! : await t.hataliylaKolsuz(kol, 2);
    assert.equal((await t.hal(x))['A karar_bekliyor'], adet);
    await t.kararVer(h, k);
    assert.equal((await t.hal(x))['A red'], k === 'red' ? adet : undefined);
    const saglam = k === 'hurda' || k === 'red' ? 9 - adet : 9;
    if (saglam === 9 && h.kol !== kol) await t.kalaniSay(h.kol, adet);
    if (saglam === 9 || adet === 1) await t.kalaniSay(kol, saglam === 9 ? 2 : 1);
    await t.kalaniSay(x.id, saglam);
    const son = await t.hal(x);
    assert.deepEqual([(son['ürün serbest'] ?? 0) + (son['ürün sartli'] ?? 0), son['A serbest']], [saglam, undefined], JSON.stringify(son));
    // Rework adımında verilen şartlı kabul parçayı serbest bırakır, düz rotada da böyledir; burada yalnız tekrar operasyonu ölçülür.
    if (yer === 'tekrar operasyonunda') assert.equal(son['ürün sartli'], k === 'sartli_kabul' ? adet : undefined);
  });
  test('rework adımında öteki dalın kartıyla ayrılan parça kendi lotundan ayrılır', async () => {
    const x = await t.isAc(DALLI, 'ret');
    const [ilk] = await t.hataliylaBitir(x.id, 7, 2);
    await t.kararVer(ilk!, 'rework');
    await t.makineVer(ilk!.kol);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), ilk!.kol));
    const oteki = await t.lotlar(x, x.ikinci), h = await t.ayir(x, ilk!.kol, 2, 'öteki dalın kartı', 'A');
    assert.equal((await t.hal(x))['A karar_bekliyor'], 2);
    assert.deepEqual(await t.lotlar(x, x.ikinci), oteki);
    await t.kararVer(h, 'red');
    assert.equal((await t.hal(x))['A red'], 2);
  });
}
// Ayırmadan sonraki yollar: iptal, kısmi karar, aynı adımda art arda iki ayırma.
export function sonrakiYollar(sema: string): void {
  const t = dalliHataliLotuOrtami(sema);
  for (const { op, dal, once } of YERLER.filter((y) => y.op !== 20)) for (const kart of ['lotsuz', 'öteki dalın kartı'] as const) {
    const kur = async (adet: number): Promise<Is> => {
      const x = await t.isAc(DALLI, 'ret');
      for (const p of once) await t.say(x.id, p, 9);
      await t.basla(x.id);
      await t.sayimYaz(x.id, adet - 1);
      return x;
    };
    const urun = async (x: Is, saglam: number, kirmizi: number): Promise<void> => {
      await t.kalaniSay(x.id, saglam);
      const son = await t.hal(x);
      assert.deepEqual([son['ürün serbest'], son[`${dal} red`] ?? 0, son[`${dal} karar_bekliyor`], son[`${dal} serbest`]], [saglam, kirmizi, undefined, undefined], JSON.stringify(son));
    };
    test(`OP ${op}, ${kart}: hatalı kaydı iptal edilir, 9 ürün`, async () => {
      const x = await kur(7), h = await t.ayir(x, x.id, 2, kart, dal);
      const c = await t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.sayimYaz(x.id, 2);
      await t.bitir(x.id);
      await urun(x, 9, 0);
    });
    test(`OP ${op}, ${kart}: iki parçadan biri ret, biri kabul`, async () => {
      const x = await kur(7), h = await t.ayir(x, x.id, 2, kart, dal);
      await t.bitir(x.id);
      const { kalan } = await t.kararVer(h, 'red', { adet: 1, beklenenAdet: 2 });
      const ara = await t.hal(x);
      assert.deepEqual([ara[`${dal} red`], ara[`${dal} karar_bekliyor`]], [1, 1], JSON.stringify(ara));
      await t.kararVer({ ...h, kayit: kalan!.kayitId }, 'kabul', { adet: 1, beklenenAdet: 1 });
      await urun(x, 8, 1);
    });
    test(`OP ${op}, ${kart}: art arda iki ayırma, biri hurda biri ret`, async () => {
      const x = await kur(6), a = await t.ayir(x, x.id, 1, kart, dal), b = await t.ayir(x, x.id, 2, kart, dal);
      assert.equal((await t.hal(x))[`${dal} karar_bekliyor`], 3);
      await t.bitir(x.id);
      await t.kararVer(b, 'red');
      await t.kararVer(a, 'hurda');
      await urun(x, 6, 2);
    });
  }
}
// Parçanın malzemesinin lotu yok, malzeme alternatifiyle değişmiş ya da iki dal aynı malzemeden.
export function malzemeDenemeleri(sema: string): void {
  const t = dalliHataliLotuOrtami(sema);
  for (const kart of ['lotsuz', 'SmartES', 'öteki dalın kartı'] as const) for (const k of ['red', 'rework'] as const) test(`A'nın malzemesi gelmeden, ${kart}, ${k}: öteki dalın lotuna dokunulmaz, neden söylenir`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DALLI, '0');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const yan = await t.lotlar(x, x.ikinci);
    const h = await t.ayir(x, x.id, 2, kart, 'A');
    assert.deepEqual(await t.lotlar(x, x.ikinci), yan);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT lot_no FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [h.kayit]), []);
    await t.bitir(x.id);
    await t.lotluVer(x.id, x.ham, '45');
    await t.kararVer(h, k);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    await t.kalaniSay(x.id, k === 'rework' ? 9 : 7);
    assert.equal((await t.hal(x))['ürün serbest'], k === 'rework' ? 9 : 7);
    t.uyarilar.splice(0);
  });
  test("A'nın malzemesi gelmeden öteki dalın kartıyla ayırma nedeni cevapta", async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(DALLI, '0');
    t.kanalSec('terminal');
    await t.basla(x.id);
    for (const ek of [{ lotSorulur: true }, { refakatPartisiId: (await t.lotlar(x, x.ikinci))[0]!.id }]) {
      const c = await t.istekle(x.id, 1, ek);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.ok(c.govde.uyari?.includes(KARANTINA_LOTU_YOK) === true, JSON.stringify(c.govde));
    }
    t.uyarilar.splice(0);
  });
  for (const rota of [DUZ, DALLI]) test(`${rota.ad} rota, malzeme alternatifiyle değişmiş: terminal iki lotu sorar, okutulan kart kalır`, async () => {
    t.kanalSec('ret');
    const yeni = (await t.miktarlaAc(DUZ, '0')).ham, x = await t.miktarlaAc(rota, '25');
    await t.o().sahip.sorgu("INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id) SELECT $1, $2, $3, 'ORN', min(id) FROM kisi", [x.id, x.ham, yeni]);
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [x.ham, yeni]);
    await t.lotluVer(x.id, yeni, '20');
    const eski = (await t.lotlar(x, x.ham))[0]!, yeniLot = (await t.lotlar(x, yeni))[0]!;
    await t.basla(x.id);
    const soru = await t.istekle(x.id, 1, { lotSorulur: true });
    assert.deepEqual([soru.durum, soru.govde.ayrinti?.lotlar.map((l) => l.id)], [409, [eski.id, yeniLot.id]], JSON.stringify(soru.govde));
    for (const lot of [eski, yeniLot]) {
      const c = await t.istekle(x.id, 1, { refakatPartisiId: lot.id });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.karantinaLotu?.lotNo, `${lot.lotNo}-H`);
    }
    t.uyarilar.splice(0);
  });
  test('iki dal aynı malzemeden: iki lot da aday, terminal sorar', async () => {
    t.kanalSec('ret');
    const rota: Rota = { ...DALLI, adimlar: DALLI.adimlar.map((a) => (a.op === 25 ? { op: 25, dal: 'B', oncul: [], ham: '2' } : a)) };
    const x = await t.miktarlaAc(rota, '45');
    await t.lotluVer(x.id, x.ham, '18');
    const ikisi = await t.lotlar(x, x.ham);
    await t.basla(x.id);
    const c = await t.istekle(x.id, 1, { lotSorulur: true });
    assert.deepEqual([ikisi.length, c.durum, c.govde.ayrinti?.lotlar.map((l) => l.id)], [2, 409, ikisi.map((l) => l.id)], JSON.stringify(c.govde));
  });
}
