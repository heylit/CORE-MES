import assert from 'node:assert/strict';
import { test } from 'node:test';
import { istasyonLotKarari } from './disari.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { BIRLESME, takilanOrtami, TAKMA } from './takilan-malzeme-ortak.test.ts';

// 5714: yeniden işlenen parça ara adımda yine hatalı ayrılıp şartlı kabul edilince şartını taşır; iş ürünü o adet kadar şartlı çıkarır.
// Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
const DUZ: Rota = { ad: 'düz', malzemesiz: [], adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] };
const ONCULLU: Rota = { ad: 'öncüllü', malzemesiz: [], adimlar: [{ op: 100, ham: '5', oncul: [] }, { op: 200, oncul: [100] }, { op: 300, oncul: [200] }] };
// Hatalının ayrıldığı operasyon ve öncesinde sayılanlar; ana: ayrılan parçanın malzemesi. tum: beş karar da denenir.
export const YERLER = [
  { rota: DUZ, op: 100, once: [], ana: 'A' }, { rota: DUZ, op: 200, once: [100], ana: 'A', tum: true }, { rota: ONCULLU, op: 200, once: [100], ana: 'A' }, { rota: TAKMA, op: 200, once: [100], ana: 'A', tum: true },
  { rota: BIRLESME, op: 100, once: [], ana: 'A' }, { rota: BIRLESME, op: 200, once: [100], ana: 'A' }, { rota: BIRLESME, op: 250, once: [100, 200], ana: 'B', tum: true }, { rota: BIRLESME, op: 300, once: [100, 200, 250], ana: 'A', tum: true },
] as const;
export type Yer = (typeof YERLER)[number];
export const adi = (y: Yer): string => `${y.rota.ad}${y.rota === TAKMA ? ' (takmalı)' : ''}, OP ${String(y.op)}`;

export function reworkSartliOrtami(sema: string) {
  const t = takilanOrtami(sema);
  // 9 parçadan hatalılar ayrılır ve yeniden işlemeye gönderilir.
  const reworke = async (y: Yer, hatali = 2): Promise<{ x: Is; h: Ayrilan }> => {
    const x = await t.isAc(y.rota, 'ret');
    for (const op of y.once) await t.say(x.id, op, 9);
    const [h] = await t.hataliylaBitir(x.id, 9 - hatali, hatali);
    await t.kararVer(h!, 'rework');
    return { x, h: h! };
  };
  // Ara adımda yine ayrılır.
  const yine = async (y: Yer, hatali = 2): Promise<{ x: Is; h: Ayrilan; ic: Ayrilan }> => {
    const { x, h } = await reworke(y, hatali);
    return { x, h, ic: await t.hataliylaKolsuz(h.kol, 2) };
  };
  const uruneKadar = async (x: Is, h: Ayrilan, kol = 2, ust = 9): Promise<void> => { await t.kalaniSay(h.kol, kol); await t.kalaniSay(x.id, ust); };
  const sartliAdet = async (x: Is): Promise<Record<string, number>> => Object.fromEntries(Object.entries(await t.hal(x)).filter(([k]) => k.endsWith('sartli')));
  const urunMu = async (x: Is, sartli: number, serbest: number): Promise<void> => {
    assert.deepEqual(await t.hal(x), { ...(serbest > 0 ? { 'ürün serbest': serbest } : {}), ...(sartli > 0 ? { 'ürün sartli': sartli } : {}) });
    await t.defterTutar(x);
  };
  return { ...t, reworke, yine, uruneKadar, sartliAdet, urunMu };
}

const KARARLAR = ['sartli_kabul', 'kabul', 'red', 'hurda', 'rework'] as const, KULLAN = 'Olduğu gibi kullan (müşteri onaylı)';
export function kararDenemeleri(sema: string, yerler: readonly Yer[]): void {
  const t = reworkSartliOrtami(sema);
  for (const y of yerler) for (const k of 'tum' in y ? KARARLAR : ['sartli_kabul'] as const) test(`${adi(y)}: ${k}`, async () => {
    const { x, h, ic } = await t.yine(y);
    await t.kararVer(ic, k);
    assert.deepEqual(await t.sartliAdet(x), k === 'sartli_kabul' ? { [`${y.ana} sartli`]: 2 } : {}, 'yalnız parçanın kendisi şartlıdır');
    await t.defterTutar(x);
    const kirmizi = k === 'red', dusen = kirmizi || k === 'hurda';
    await t.uruneKadar(x, h, 2, dusen ? 7 : 9);
    const son = await t.hal(x);
    assert.deepEqual([son['ürün serbest'], son['ürün sartli'], son[`${y.ana} red`]], [k === 'sartli_kabul' || dusen ? 7 : 9, k === 'sartli_kabul' ? 2 : undefined, kirmizi ? 2 : undefined]);
    await t.defterTutar(x);
  });
}
// Şartlı kabulden sonraki sayım ve kararlar.
export function sayimDenemeleri(sema: string, y: Yer): void {
  const t = reworkSartliOrtami(sema);
  const birlesme = y.rota === BIRLESME;
  test(`${adi(y)}: üst iş karardan önce sayılır, 7'nin sayımı şartlıyı almaz`, async () => {
    const { x, h, ic } = await t.yine(y);
    await t.kalaniSay(x.id, 7);
    await t.kararVer(ic, 'sartli_kabul');
    assert.deepEqual(await t.sartliAdet(x), { 'A sartli': 2 });
    await t.kalaniSay(h.kol, 2);
    await t.urunMu(x, 2, 7);
  });
  for (const k of ['kabul', 'red', 'hurda'] as const) test(`${adi(y)}: şartlı parça tekrar operasyonunda yine ayrılır, ${k}`, async () => {
    const { x, h, ic } = await t.yine(y);
    await t.kararVer(ic, 'sartli_kabul');
    const son = await t.hataliylaKolsuz(h.kol, 2);
    assert.deepEqual(await t.sartliAdet(x), {}, 'ayrılan parça bekler');
    await t.kararVer(son, k);
    if (k === 'kabul') { await t.uruneKadar(x, h); await t.urunMu(x, 2, 7); return; }
    await t.uruneKadar(x, h, 2, 7);
    assert.deepEqual(await t.hal(x), { 'ürün serbest': 7, ...(k === 'red' ? { 'A red': 2, ...(birlesme ? { 'B red': 2 } : {}) } : {}) });
    await t.defterTutar(x);
  });
  test(`${adi(y)}: tekrar operasyonunun sayısı azaltılıp yeniden yazılır`, async () => {
    const { x, h, ic } = await t.yine(y);
    await t.kararVer(ic, 'sartli_kabul');
    await t.basla(h.kol);
    await t.sayimYaz(h.kol, 1);
    await t.sayimYaz(h.kol, -1);
    assert.deepEqual(await t.sartliAdet(x), birlesme ? { 'A sartli': 1, 'ürün sartli': 1 } : { 'A sartli': 2 });
    await t.sayimYaz(h.kol, 1);
    await t.bitir(h.kol);
    await t.kalaniSay(x.id, 9);
    await t.urunMu(x, 2, 7);
  });
  for (const sira of [[0, 1], [1, 0]] as const) test(`${adi(y)}: iki ayrı parçadan biri şartlı biri kabul (${sira[0] === 0 ? 'önce şartlı' : 'önce kabul'})`, async () => {
    const x = await t.isAc(y.rota, 'ret');
    for (const op of y.once) await t.say(x.id, op, 9);
    const kollar = await t.hataliylaBitir(x.id, 7, 1, 1), ic = [];
    for (const h of kollar) await t.kararVer(h, 'rework');
    for (const h of kollar) ic.push(await t.hataliylaKolsuz(h.kol, 1));
    for (const n of sira) await t.kararVer(ic[n]!, n === 0 ? 'sartli_kabul' : 'kabul');
    assert.deepEqual(await t.sartliAdet(x), { 'A sartli': 1 });
    for (const h of kollar) await t.kalaniSay(h.kol, 1);
    await t.kalaniSay(x.id, 9);
    await t.urunMu(x, 1, 8);
  });
}
// Uygunsuzluk, bölünmüş iş, kaliteye götürme.
export function yanDenemeleri(sema: string, y: Yer): void {
  const t = reworkSartliOrtami(sema);
  test(`${adi(y)}: işin istasyonu lotu reddetmişken`, async () => {
    const { x, h } = await t.reworke(y);
    const a = (await t.o().sahip.tek<{ id: number; ist: number }>("SELECT id, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira LIMIT 1", [h.kol]))!;
    await t.tx((db) => istasyonLotKarari(db, { uretimEmriId: h.kol, isEmriId: a.id, istasyonId: a.ist, kisiId: t.yonetici(), lotNo: 'ORN-L', karar: 'ret', adet: '2' }));
    await t.kararVer(await t.hataliylaKolsuz(h.kol, 2), 'sartli_kabul');
    assert.deepEqual(await t.sartliAdet(x), { 'A sartli': 2 });
    await t.uruneKadar(x, h);
    await t.urunMu(x, 2, 7);
  });
  // miktar: kaydın tuttuğu kadar; boş kayıt lotun hepsini tutar.
  for (const [ad, miktar, katilan] of [['hepsi', '', 2], ['yarısı', '5', 1]] as const) test(`${adi(y)}: parçanın ${ad} lotun uygunsuzluğuna katılır; "Olduğu gibi kullan" ile yine şartlıdır`, async () => {
    const { x, h, ic } = await t.yine(y), kimlik = `orn-rs-${String(x.id)}`;
    const lot = (await t.o().sahip.tek<{ no: string }>("SELECT lot_no AS no FROM stok_refakat_partisi WHERE lot_no LIKE '%-W%' AND uretim_emri_id = ANY($1::int[]) ORDER BY id DESC LIMIT 1", [[h.kol, x.id]]))!.no;
    const c = await t.istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde: { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: '', ...(miktar === '' ? {} : { miktar }) }, surum: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.kararVer(ic, 'sartli_kabul');
    const { 'A red': red, 'A sartli': sartli } = await t.hal(x);
    assert.deepEqual([red, sartli ?? 0], [katilan, 2 - katilan], 'katılan parça ayrıca şartlıya çevrilmez');
    await t.defterTutar(x);
    const b = (await t.o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    const yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, g = { govde: { ...b.govde, durum: 'Kapalı', mrb: KULLAN, mrbGerekce: 'ORN' }, surum: b.surum };
    const soru = await t.istek<{ ayrinti: { karantinaPartileri: { partiId: number; redMiktar: string }[] } }>('yonetici', 'POST', yol, g);
    const son = await t.istek('yonetici', 'POST', yol, { ...g, serbestMiktarlar: soru.govde.ayrinti.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })) });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.deepEqual(await t.sartliAdet(x), { 'A sartli': 2 });
    await t.uruneKadar(x, h);
    await t.urunMu(x, 2, 7);
  });
  test(`${adi(y)}: bölünmüş işin partisinde`, async () => {
    const x = await t.isAc(y.rota, 'ret'), [parti, oteki] = (await t.dagit(x.id, [5, 4])) as [number, number];
    for (const op of y.once) await t.say(parti, op, 5);
    const [h] = await t.hataliylaBitir(parti, 3, 2);
    await t.kararVer(h!, 'rework');
    await t.kararVer(await t.hataliylaKolsuz(h!.kol, 2), 'sartli_kabul');
    assert.deepEqual(await t.sartliAdet(x), { 'A sartli': 2 });
    await t.kalaniSay(h!.kol, 2);
    await t.kalaniSay(parti, 5);
    await t.kalaniSay(oteki, 4);
    await t.urunMu(x, 2, 7);
  });
  for (const alindi of [true, false]) test(`${adi(y)}: parça kaliteye ${alindi ? 'alınmışken' : 'yoldayken'}`, async () => {
    await t.o().sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'EPI-KLT', 'Deneme kalite', min(id), 'kalite' FROM is_merkezi HAVING NOT EXISTS (SELECT 1 FROM istasyon WHERE kod = 'EPI-KLT')");
    await t.o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'EP-KRN', 'karantina' FROM stok_depo HAVING NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'EP-KRN')");
    const { x, h, ic } = await t.yine(y);
    type Teslim = { id: number; surum: number; miktar: string };
    const al = async (a: Teslim): Promise<void> => { const c = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(a.id)}/teslim-al`, { surum: a.surum, alinan: a.miktar }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    const c = await t.istek<{ teslimler: Teslim[] }>('operator', 'POST', `/stok/hatali-parcalar/${String(ic.kayit)}/kaliteye-teslim`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    if (alindi) await al(c.govde.teslimler[0]!);
    const { uyari } = await t.kararVer(ic, 'sartli_kabul') as { uyari?: string | null };
    assert.doesNotMatch(uyari ?? '', /ayırt edilemedi/);
    const yolda = await t.o().sahip.sorgu<Teslim & { k: string }>("SELECT id::int AS id, surum, miktar::float8::text AS miktar, kalite_durumu AS k FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1", [x.ham]);
    assert.deepEqual(yolda.map((a) => [a.miktar, a.k]), alindi ? [['10', 'sartli']] : [], 'sonraki istasyona şartlı gider');
    const oteki = await t.o().sahip.sorgu<Teslim>("SELECT id::int AS id, surum, miktar::float8::text AS miktar FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1", [x.ikinci]);
    for (const a of [...yolda, ...oteki]) await al(a);
    await t.uruneKadar(x, h);
    await t.urunMu(x, 2, 7);
  });
}
