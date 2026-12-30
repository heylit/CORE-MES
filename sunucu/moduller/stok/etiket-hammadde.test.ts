import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { etiketHammaddeleri, hammaddeHali, type EtiketParcasi } from './disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

// 5702: etikette yazan ham madde lotu ve GKK numarası. K ve T numaraları planın kabul maddeleridir. Veriler uydurmadır.
for (const lotlu of [false, true]) describe(`5702 etiketin ham madde lotu, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'}`, () => {
  const t = hataliElleOrtami(`stok_etiket_ham_${lotlu ? 'l' : 'k'}`, { lotlu });
  const s = () => t.o().sahip;
  const tamam = async <T>(c: ReturnType<typeof t.istek<T>>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const kabul = async (malzemeId: number, miktar: string, konumId?: number): Promise<number> => {
    await tamam(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: konumId ?? await t.depoGozu() }] }));
    return (await s().tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  };
  const tasi = async (gonderen: string, alan: string, g: { malzemeId: number; miktar: string; partiId: number; kaynak: object; hedef: object; uretimEmriId: number | null }): Promise<void> => {
    const gonder = (ek: object) => t.istek<{ teslim: { id: number; surum: number }; ayrinti?: { baskaIs?: { uretimEmriId: number; miktar: string }[] } }>(
      gonderen, 'POST', '/stok/teslimler/gonder', { statuId: null, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g, ...ek });
    const ilk = await gonder({});
    const baskaIs = ilk.govde.ayrinti?.baskaIs;
    const { teslim } = baskaIs === undefined ? await tamam(Promise.resolve(ilk)) : await tamam(gonder({ baskaIsOnayi: baskaIs.map((x) => ({ uretimEmriId: x.uretimEmriId, malzemeId: g.malzemeId, miktar: x.miktar })) }));
    await tamam(t.istek(alan, 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: g.miktar }));
  };
  const istasyon = async (k: Dizi): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [k.konum]))!.id;
  const teslim = async (k: Dizi, partiId: number, miktar: string, malzemeId = k.ham): Promise<void> =>
    tasi('yonetici', 'operator', { malzemeId, miktar, partiId, kaynak: { konumId: await t.depoGozu() }, hedef: { istasyonId: await istasyon(k) }, uretimEmriId: k.id });
  const don = async (k: Dizi, miktar: string, uretimEmriId: number | null): Promise<void> => {
    await tasi('operator', 'yonetici', { malzemeId: k.ham, miktar, partiId: await istasyondaki(k), kaynak: { istasyonId: await istasyon(k) }, hedef: { konumId: await t.depoGozu() }, uretimEmriId });
  };
  const elle = async (emir: number, malzemeId: number, partiId: number, miktar: string, konumId?: number): Promise<unknown> =>
    tamam(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId, konumId: konumId ?? await t.depoGozu(), partiId, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: emir }));
  const urunNo = async (emir: number): Promise<number> => (await s().tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [emir]))!.m;
  const oku = (p: EtiketParcasi[]) => t.tx((db) => etiketHammaddeleri(db, p));
  // Emrin elindeki parça: ürünse ürün partisi, değilse istasyondaki işlenmiş ham madde.
  const parcasi = async (k: Dizi, emir = k.id): Promise<EtiketParcasi> => {
    const urun = await urunNo(emir);
    const u = await s().tek<{ p: number }>('SELECT max(parti_id)::int AS p FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2', [urun, emir]);
    if (u?.p != null) return { malzemeId: urun, statuId: null, partiId: u.p, uretimEmriId: emir };
    const b = await s().tek<{ p: number | null; st: number }>('SELECT parti_id::int AS p, statu_id::int AS st FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0 ORDER BY id LIMIT 1', [k.ham]);
    return { malzemeId: k.ham, statuId: b?.st ?? k.statuler[0]!, partiId: b?.p ?? null, uretimEmriId: emir };
  };
  const bekle = async (k: Dizi, lotlar: number[], hal: ReturnType<typeof hammaddeHali>, ek: { lotsuz?: boolean; emir?: number } = {}): Promise<void> => {
    const [h] = await oku([await parcasi(k, ek.emir)]);
    assert.deepEqual({ lotlar: h!.lotlar.map((l) => l.partiId), hal: hammaddeHali(h!), lotsuz: h!.lotsuz }, { lotlar, hal, lotsuz: ek.lotsuz ?? false });
  };
  const isi = async (g: Parameters<typeof t.kur>[0] = {}): Promise<Dizi> => { t.kanalSec('ret'); const k = await t.kur({ stok: '0', ...g }); t.kanalSec('terminal'); return k; };
  const kapat = () => { t.uyarilar.splice(0); };
  // Ham maddesi başka işinkiyle aynı ikinci iş.
  const ayniMalzemeli = async (k: Dizi): Promise<Dizi> => {
    const m = await isi();
    await s().sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [m.ham, k.ham]);
    return { ...m, ham: k.ham };
  };
  const istasyondaki = async (k: Dizi): Promise<number> =>
    (await s().tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar > 0', [k.ham, k.konum]))!.p;
  const geriAl = async (hareketId: number): Promise<unknown> => tamam(t.istek('yonetici', 'POST', `/stok/hareketler/${hareketId}/geri-al`, { aciklama: 'ORN', eksiOnayi: false }));

  test('K1, K6: tek lot her adımda ve üründe tek numaradır; numara alış lotunundur', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [a], 'tek'); }
    const [h] = await oku([await parcasi(k)]);
    assert.equal(h!.lotlar[0]!.lotNo, (await s().tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [a]))!.l);
    assert.equal(h!.lotlar[0]!.malKabulSatirId, (await s().tek<{ id: number }>('SELECT id::int AS id FROM stok_mal_kabul_satiri WHERE parti_id = $1', [a]))!.id);
    assert.equal(h!.lotlar[0]!.gkkyeGirdi, false);
  });
  test('K2, T3: ilk lottan sayılıp ikinci lot verilince iki lot da yazılır', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await teslim(k, a, '25');
    await t.say(k.id, 5);
    await bekle(k, [a], 'tek');
    await teslim(k, b, '20');
    await bekle(k, [a, b], 'cok');
    kapat();
  });
  if (!lotlu) test('K2: iki lot birlikte verilmişken ilk parçalarda da biri seçilmez, iş bitince de', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await teslim(k, a, '25'); await teslim(k, b, '20');
    await t.basla(k.id);
    await bekle(k, [a, b], 'cok');
    await t.sayimYaz(k.id, 8); await t.bitir(k.id);
    for (let i = 0; i < 2; i++) { await t.say(k.id, 9); await bekle(k, [a, b], 'cok'); }
  });
  test('K3: bir kısmı teslimle, bir kısmı elle verilen işte iki kaynak da sayılır', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await teslim(k, a, '25'); await elle(k.id, k.ham, b, '20');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [a, b], 'cok'); }
  });
  test('K4: bir kısmı lotsuzsa tek numara kesin değildir', async () => {
    const k = await isi(), a = await kabul(k.ham, '25');
    await teslim(k, a, '25');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [a], 'cok', { lotsuz: true }); }
    kapat();
  });
  test('T2, T4: elle verilen dört lot ve lotsuz kısım birlikte yazılır, lotlar tamdır', async () => {
    const k = await isi(), lotlar: number[] = [];
    for (let i = 0; i < 4; i++) { const l = await kabul(k.ham, '10'); lotlar.push(l); await elle(k.id, k.ham, l, '10'); }
    await t.say(k.id, 9);
    await bekle(k, lotlar, 'cok', { lotsuz: true });
    kapat();
  });
  test('K5: ikinci malzemenin lotu ham madde numarası olmaz', async () => {
    const k = await isi({ adimlar: [{ op: 10, ham: '5', ikinci: '2' }, { op: 20 }, { op: 30 }] });
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [], 'yok', { lotsuz: true }); }
    kapat();
  });
  test('K5: ikinci malzemesi lotlu işte ham maddenin tek lotu kesin kalır', async () => {
    const k = await isi({ adimlar: [{ op: 10, ham: '5', ikinci: '2' }, { op: 20 }, { op: 30 }] }), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [a], 'tek'); }
  });
  test('başka işin artan parçasından yapılan üründe o parçanın lotu yazar', async () => {
    const eski = await isi(), a = await kabul(eski.ham, '45'), k = await isi();
    await teslim(eski, a, '45');
    await t.say(eski.id, 9);
    await s().sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [k.ham, eski.ham]);
    const duran = await parcasi(eski);
    const satir = { malzemeId: eski.ham, partiId: duran.partiId };
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({
        ...satir, tur: 'cikis', cikisNedeni: 'uretime_sarf', miktar: '45', partiSecimi: 'kisi', kisiId: t.kim('yonetici').id,
        kaynakKonumId: eski.konum, kaynakStatuId: duran.statuId, kaynakKaliteDurumu: 'serbest', uretimEmriId: k.id,
      }));
      await bakiyeDegistir(db, { ...satir, konumId: eski.konum, statuId: duran.statuId, kaliteDurumu: 'serbest', fark: -45000n });
    });
    const [h] = await oku([{ malzemeId: await urunNo(k.id), statuId: null, partiId: null, uretimEmriId: k.id }]);
    assert.deepEqual([hammaddeHali(h!), h!.lotlar.map((l) => l.partiId)], ['tek', [a]]);
  });
  test('K8: malzemesi sayımdan sonra gelen parçada önce numara yoktur, gelince yazar', async () => {
    const k = await isi();
    await t.say(k.id, 9);
    await bekle(k, [], 'yok', { lotsuz: true });
    const a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    await bekle(k, [a], 'tek');
    kapat();
  });
  test('T5: sonradan elle verilen lot yazar, sayılmış parçanın lotu bilinmez kalır', async () => {
    const k = await isi();
    await t.say(k.id, 9);
    const a = await kabul(k.ham, '45');
    await elle(k.id, k.ham, a, '45');
    await bekle(k, [a], 'cok', { lotsuz: true });
    kapat();
  });
  for (const emirli of [true, false]) test(`T3: tümü depoya dönen lot yazılmaz, dönüş ${emirli ? 'emirli' : 'emirsiz'}`, async () => {
    const k = await isi(), a = await kabul(k.ham, '45'), b = await kabul(k.ham, '45');
    await teslim(k, a, '45'); await don(k, '45', emirli ? k.id : null); await teslim(k, b, '45');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await bekle(k, [b], 'tek'); }
  });
  if (!lotlu) test('T3: bir kısmı kullanılıp kalanı dönen lot, sonra verilenle birlikte yazılır', async () => {
    const k = await isi(), a = await kabul(k.ham, '45'), b = await kabul(k.ham, '20');
    await teslim(k, a, '45'); await t.say(k.id, 5); await don(k, '20', k.id); await teslim(k, b, '20');
    await bekle(k, [a, b], 'cok');
    kapat();
  });
  test('K9: partilere dağıtılan işte her partide üst işe verilen lotlar da sayılır', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await teslim(k, a, '25'); await teslim(k, b, '20');
    const kollar = await t.dagit(k.id, [5, 4]);
    for (const [i, e] of kollar.entries()) {
      for (let j = 0; j < 3; j++) await t.say(e, i === 0 ? 5 : 4);
      // Üretim lotu akışında dağıtılan işin lotsuz kısmı (5500) burada sınanmaz.
      assert.deepEqual((await oku([await parcasi(k, e)]))[0]!.lotlar.map((l) => l.partiId), [a, b]);
    }
    kapat();
  });
  test('K9: kola elle verilen lot, kol işe katılınca üründe de yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await elle(k.id, k.ham, a, '25');
    const kol = await t.kolAyir(k.id, 1, 4);
    await elle(kol, k.ham, b, '20');
    await t.say(k.id, 5); await t.say(k.id, 5); await t.say(kol, 4); await t.say(kol, 4);
    assert.equal((await s().tek<{ e: number | null }>('SELECT birlestigi_emir_id AS e FROM uretim_emri WHERE id = $1', [kol]))!.e, k.id);
    await t.say(k.id, 9);
    await bekle(k, [a, b], 'cok');
    kapat();
  });
  test('K9: hatalı ayrılıp yeniden işlenen parçada işin lotu yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    const [h] = await t.hataliylaBitir(k.id, 6, 3);
    await bekle(k, [a], 'tek', { emir: h!.kol });
    await t.karar(h!, 'rework');
    await t.kalaniSay(h!.kol, 3);
    await bekle(k, [a], 'tek');
    kapat();
  });
  test('K9: kendi ürettiğimiz parçadan yapılan üründe numara alt parçanın etiketindedir', async () => {
    const alt = await isi(), a = await kabul(alt.ham, '45');
    await teslim(alt, a, '45');
    for (let i = 0; i < 3; i++) await t.say(alt.id, 9);
    const p = await parcasi(alt), ust = await isi();
    await s().sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2, miktar = 1 WHERE malzeme_no = $1', [ust.ham, p.malzemeId]);
    await elle(ust.id, p.malzemeId, p.partiId!, '9', alt.konum);
    const [h] = await oku([{ malzemeId: await urunNo(ust.id), statuId: null, partiId: null, uretimEmriId: ust.id }]);
    assert.deepEqual([hammaddeHali(h!), h!.lotlar.map((l) => l.partiId)], ['alt_parca', [p.partiId]]);
  });
  test('işin malzemesi alternatifiyle değişince eski malzemenin lotu da yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ikinci, '20');
    await elle(k.id, k.ham, a, '25');
    await s().sorgu("INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id) SELECT $1, $2, $3, 'deneme', min(id) FROM kisi", [k.id, k.ham, k.ikinci]);
    await s().sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [k.ham, k.ikinci]);
    await elle(k.id, k.ikinci, b, '20');
    const [h] = await oku([{ malzemeId: await urunNo(k.id), statuId: null, partiId: null, uretimEmriId: k.id }]);
    assert.deepEqual([hammaddeHali(h!), h!.lotlar.map((l) => l.partiId)], ['cok', [a, b]]);
  });
  test('işlenmemiş malzeme yalnız kendi lotudur; GKK\'ya giren lot işaretlidir; lotsuzu bilinmez', async () => {
    const k = await isi(), a = await kabul(k.ham, '25');
    await s().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [k.ham]);
    const b = await kabul(k.ham, '20', (await s().tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-KRN', 'ORN karantina', 'karantina' FROM stok_depo RETURNING id"))!.id);
    await teslim(k, a, '25');
    const l = await oku([
      { malzemeId: k.ham, statuId: null, partiId: b, uretimEmriId: k.id }, { malzemeId: k.ham, statuId: null, partiId: a, uretimEmriId: null }, { malzemeId: k.ham, statuId: null, partiId: null, uretimEmriId: k.id },
    ]);
    assert.deepEqual(l.map((h) => [hammaddeHali(h), h.lotlar.map((x) => [x.partiId, x.gkkyeGirdi]), h.lotsuz]), [['tek', [[b, true]], false], ['tek', [[a, false]], false], ['yok', [], true]]);
  });
  if (!lotlu) test('K2: başka işin istasyonundan bu işin adıyla alınan lot da yazar', async () => {
    const veren = await isi(), alan = await ayniMalzemeli(veren), b = await kabul(veren.ham, '25'), a = await kabul(veren.ham, '45');
    await teslim(alan, b, '25'); await teslim(veren, a, '45');
    await tasi('operator', 'operator', { malzemeId: veren.ham, miktar: '20', partiId: a, kaynak: { istasyonId: await istasyon(veren) }, hedef: { istasyonId: await istasyon(alan) }, uretimEmriId: alan.id });
    await t.say(alan.id, 5);
    await bekle(alan, [b, a], 'cok');
    kapat();
  });
  test('K4: işi bilinmeyen işlenmiş parçada durduğu lot kesin numara değildir', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45'); await t.say(k.id, 9);
    const p = await parcasi(k);
    const [isli, issiz] = await oku([p, { ...p, partiId: a, uretimEmriId: null }]);
    assert.deepEqual([hammaddeHali(isli!), isli!.isiBilinmiyor], ['tek', false]);
    assert.deepEqual([hammaddeHali(issiz!), issiz!.isiBilinmiyor, issiz!.lotlar.map((l) => l.partiId)], ['cok', true, [a]]);
  });
  test('E1: aynı malzemeli iki iş birlikte okununca birinin lotu ötekine yazılmaz', async () => {
    const k = await isi(), m = await ayniMalzemeli(k), a = await kabul(k.ham, '45'), b = await kabul(k.ham, '45');
    await teslim(k, a, '45'); await elle(m.id, k.ham, b, '45');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await t.say(m.id, 9); }
    const l = await oku([await parcasi(k), await parcasi(m), await parcasi(k)]);
    assert.deepEqual(l.map((h) => [hammaddeHali(h), h.lotlar.map((x) => x.partiId)]), [['tek', [a]], ['tek', [b]], ['tek', [a]]]);
    kapat();
  });
  for (const yol of ['teslim', 'elle'] as const) test(`E2: geri alınan ${yol === 'elle' ? 'elle veriş' : 'teslim'} sayılmaz`, async () => {
    const k = await isi(), a = await kabul(k.ham, '45'), b = await kabul(k.ham, '45');
    if (yol === 'elle') await elle(k.id, k.ham, a, '45'); else await teslim(k, a, '45');
    const hareketler = await s().sorgu<{ id: number }>('SELECT id::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = $2 ORDER BY id DESC', [k.ham, yol === 'elle' ? 'cikis' : 'transfer']);
    assert.ok(hareketler.length > 0);
    for (const h of hareketler) await geriAl(h.id);
    await teslim(k, b, '45'); await t.say(k.id, 9);
    await bekle(k, [b], 'tek');
    kapat();
  });
  test('E3: lot fasondayken ikinci lot verilince ikisi de yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
    await teslim(k, a, '25');
    const fason = (await s().tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-F' || (SELECT count(*) FROM stok_konum), 'ORN fason', 'fason' FROM stok_depo RETURNING id"))!.id;
    const satir = { malzemeId: k.ham, partiId: a };
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({
        ...satir, partiSecimi: 'kisi', tur: 'transfer', miktar: '25', kisiId: t.kim('yonetici').id, kaynakKonumId: k.konum, hedefKonumId: fason, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest', uretimEmriId: k.id,
      }));
      for (const [konumId, fark] of [[k.konum, -25000n], [fason, 25000n]] as const) await bakiyeDegistir(db, { ...satir, statuId: null, kaliteDurumu: 'serbest', konumId, fark });
    });
    await elle(k.id, k.ham, b, '20');
    await bekle(k, [a, b], 'cok');
    kapat();
  });
  if (lotlu) test('E4: kartı birleşen ya da bölünen parçada iki kartın lotu da yazar', async () => {
    const k = await isi(), m = await ayniMalzemeli(k), a = await kabul(k.ham, '45'), b = await kabul(k.ham, '45');
    await teslim(k, a, '45'); await teslim(m, b, '45');
    for (let i = 0; i < 3; i++) { await t.say(k.id, 9); await t.say(m.id, 9); }
    const x = await parcasi(k), y = await parcasi(m);
    const kart = async (p: number) => (await s().tek<{ r: number }>('SELECT refakat_partisi_id::int AS r FROM stok_parti WHERE id = $1', [p]))!.r;
    const kx = await kart(x.partiId!), ky = await kart(y.partiId!);
    const lotlari = async () => (await oku([x]))[0]!.lotlar.map((l) => l.partiId);
    assert.deepEqual(await lotlari(), [a]);
    await s().sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await s().sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $2, birlesme_zamani = now() WHERE id = $1', [ky, kx]);
    assert.deepEqual(await lotlari(), [a, b], 'ona katılan kart');
    await s().sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = NULL, birlesme_zamani = NULL WHERE id = $1', [ky]);
    await s().sorgu('UPDATE stok_refakat_partisi SET ust_refakat_partisi_id = $2 WHERE id = $1', [kx, ky]);
    assert.deepEqual(await lotlari(), [a, b], 'bölündüğü üst kart');
    await s().sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    kapat();
  });
  test('K20: sorgu sayısı etiket ve iş sayısıyla büyümez', async () => {
    const parcalar: EtiketParcasi[] = [], lotlari: number[] = [];
    for (let i = 0; i < 4; i++) { const k = await isi(), a = await kabul(k.ham, '45'); await teslim(k, a, '45'); await t.say(k.id, 9); parcalar.push(await parcasi(k)); lotlari.push(a); }
    const say = async (p: EtiketParcasi[]): Promise<number> => t.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }) as Db;
      const l = await etiketHammaddeleri(sayan, p);
      assert.ok(l.every((h) => hammaddeHali(h) === 'tek'));
      assert.deepEqual(l.map((h) => h.lotlar[0]!.partiId), p.map((x) => lotlari[parcalar.indexOf(x)]), 'her parça kendi lotuyla');
      return n;
    });
    const bir = await say(parcalar.slice(0, 1));
    assert.equal(await say(Array.from({ length: 50 }, (_, i) => parcalar[i % 4]!)), bir);
    assert.ok(bir > 0 && bir <= 8, String(bir));
    assert.deepEqual(await oku([]), []);
  });
});
