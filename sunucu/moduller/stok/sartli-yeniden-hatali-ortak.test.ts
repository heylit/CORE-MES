import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { DUZ as DORT, gecKararOrtami, ONCULLU as DORT_ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5549: şartlı kabul edilmiş partiden parça yeniden hatalı ayrılır. Kararı ne olursa olsun kendi şartlı parçasından düşer; ana işin ve öteki partinin
// serbest parçası eksilmez. Beklenenler iki lot ayarında aynıdır. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
const uc = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.slice(0, 3) });
export const DUZ = uc(DORT), ONCULLU = uc(DORT_ONCULLU);
export type Ortam = ReturnType<typeof gecKararOrtami>;
type Satir = { kart: string; hal: string | null; kalite: string; m: number };
type Hatali = Awaited<ReturnType<Ortam['hataliylaBitir']>>[number];
type Miktar = { serbest?: number; sartli?: number };
// Operasyon çıktısının kalite başına miktarı.
export const halde = async (t: Ortam, x: Is, op: string): Promise<Record<string, number>> => {
  assert.deepEqual(await t.o().sahip.sorgu('SELECT parti_id, statu_id, kalite_durumu, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), []);
  return Object.fromEntries((await t.durum(x) as Satir[]).filter((s) => s.kart === 'ham' && s.hal === op).map((s) => [s.kalite, s.m]));
};
// OP 10'da n parça hatalı ayrılıp şartlı kabul edilir; ana iş OP 20'yi bitirir. Partinin OP 20'sinde parçalar yeniden ayrılır.
export const sartliParti = async (t: Ortam, x: Is, n: number, saglam: number, ...yeniden: number[]): Promise<{ parti: Hatali; ayrilan: Hatali[] }> => {
  const [parti] = await t.hataliylaBitir(x.id, 9 - n, n);
  await t.say(x.id, 20, 9 - n);
  await t.karar(parti!, 'sartli_kabul');
  return { parti: parti!, ayrilan: await t.hataliylaBitir(parti!.kol, saglam, ...yeniden) };
};
const isBitti = async (t: Ortam, x: Is, adet: number, urun: Miktar): Promise<void> => { await t.kalaniSay(x.id, adet); assert.deepEqual(await halde(t, x, '10'), {}); await t.bitti(x, urun); };

export function sartliKararDenemeleri(sema: string, lotlu: boolean, r: Rota): void {
  const t = gecKararOrtami(sema, lotlu);
  const bitti = (x: Is, adet: number, urun: Miktar) => isBitti(t, x, adet, urun);
  for (const kanal of ['terminal', 'ret'] as const) for (const ilk of kanal === 'terminal' ? ['sartli_kabul', 'kabul'] as const : ['sartli_kabul'] as const) {
    const S = ilk === 'sartli_kabul';
    // Karar şartlıysa ilk karardan gelen parça şartlı, değilse serbesttir.
    const pay = (serbest: number, sartli: number): Miktar => (S ? { serbest, sartli } : { serbest: serbest + sartli });
    const ad = `${r.ad}, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, ilk karar ${ilk}`;
    const kur = async (x: Is): Promise<Hatali> => {
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.say(x.id, 20, 7);
      await t.karar(a!, ilk);
      return (await t.hataliylaBitir(a!.kol, 1, 1))[0]!;
    };
    test(`${ad}: hurda`, async () => {
      const x = await t.isAc(r, kanal);
      await t.karar(await kur(x), 'hurda');
      assert.deepEqual(await halde(t, x, '10'), {});
      await bitti(x, 8, pay(7, 1));
    });
    for (const k of ['kabul', 'sartli_kabul'] as const) test(`${ad}: ${k}`, async () => {
      const x = await t.isAc(r, kanal);
      await t.karar(await kur(x), k);
      await bitti(x, 9, S ? { serbest: 7, sartli: 2 } : k === 'kabul' ? { serbest: 9 } : { serbest: 8, sartli: 1 });
    });
    test(`${ad}: yeniden işlenir`, async () => {
      const x = await t.isAc(r, kanal);
      const b = await kur(x);
      await t.karar(b, 'rework');
      await t.kalaniSay(b.kol, 1);
      await bitti(x, 9, pay(7, 2));
    });
    test(`${ad}: yeniden işlenirken yine hatalı, hurda`, async () => {
      const x = await t.isAc(r, kanal);
      const b = await kur(x);
      await t.karar(b, 'rework');
      await t.karar(await t.hataliylaKolsuz(b.kol, 1), 'hurda');
      assert.deepEqual(await halde(t, x, '10'), {});
      await bitti(x, 8, pay(7, 1));
    });
    test(`${ad}: ürün tamamlandıktan sonra hurda kararı`, async () => {
      const x = await t.isAc(r, kanal);
      const b = await kur(x);
      await t.kalaniSay(x.id, 8);
      await t.urun(x, pay(7, 1));
      await t.karar(b, 'hurda');
      assert.deepEqual(await halde(t, x, '10'), {});
      await t.bitti(x, pay(7, 1));
    });
    test(`${ad}: ana iş ikinci operasyonu eksik bitirdiyse hurda onun parçasını almaz`, async () => {
      const x = await t.isAc(r, kanal);
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.say(x.id, 20, 5);
      await t.karar(a!, ilk);
      const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
      await t.karar(b!, 'hurda');
      assert.deepEqual(await halde(t, x, '10'), { serbest: 10 });
      await t.kalaniSay(x.id, 6);
      await t.urun(x, pay(5, 1));
    });
    test(`${ad}: dört parçadan biri sağlam, ikisi hurda, biri kabul`, async () => {
      const x = await t.isAc(r, kanal);
      const [a] = await t.hataliylaBitir(x.id, 5, 4);
      await t.say(x.id, 20, 5);
      await t.karar(a!, ilk);
      const [b, c] = await t.hataliylaBitir(a!.kol, 1, 2, 1);
      await t.karar(b!, 'hurda');
      await t.karar(c!, 'kabul');
      await bitti(x, 7, pay(5, 2));
    });
    // Kararı verilmiş kayıt geri alınmaz; iki kalitede de aynı ret, stok değişmez.
    test(`${ad}: verilmiş hurda kararı iptal edilemez`, async () => {
      const x = await t.isAc(r, kanal);
      const b = await kur(x);
      await t.karar(b, 'hurda');
      const once = await t.durum(x);
      const ayrildigi = (await t.o().sahip.tek<{ e: number }>('SELECT uretim_emri_id::int AS e FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [b.kayit]))!.e;
      const c = await t.istek('operator', 'POST', `/uretim-emirleri/${String(ayrildigi)}/hatali-kayitlari/${String(b.kayit)}/iptal`, {});
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      assert.deepEqual(await t.durum(x), once);
    });
  }
}

export function sartliPartiDenemeleri(sema: string, lotlu: boolean, r: Rota): void {
  const t = gecKararOrtami(sema, lotlu);
  const bitti = (x: Is, adet: number, urun: Miktar) => isBitti(t, x, adet, urun);
  const T = (ad: string, f: (x: Is) => Promise<void>): void => { test(`${r.ad}: ${ad}`, async () => { await f(await t.isAc(r, 'terminal')); }); };
  T('iki şartlı parti; birinden ayrılan hurda olur, ötekinin parçası eksilmez', async (x) => {
    const [a, c] = await t.hataliylaBitir(x.id, 5, 2, 2);
    await t.say(x.id, 20, 5);
    await t.karar(a!, 'sartli_kabul'); await t.karar(c!, 'sartli_kabul');
    const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
    await t.karar(b!, 'hurda');
    assert.deepEqual(await halde(t, x, '10'), { sartli: 10 });
    await t.kalaniSay(c!.kol, 2);
    await bitti(x, 8, { serbest: 5, sartli: 3 });
  });
  for (const k of ['kabul', 'sartli_kabul', 'hurda', 'rework'] as const) for (const kabulOnce of [true, false]) {
    T(`biri kabul biri şartlı iki parti; kabulünki hurda, şartlınınki ${k}, ${kabulOnce ? 'kabulünki' : 'şartlınınki'} önce`, async (x) => {
      const [a, c] = await t.hataliylaBitir(x.id, 5, 2, 2);
      await t.say(x.id, 20, 5);
      await t.karar(a!, 'kabul'); await t.karar(c!, 'sartli_kabul');
      const [b] = await t.hataliylaBitir(a!.kol, 1, 1), [d] = await t.hataliylaBitir(c!.kol, 1, 1);
      const kabulunki = async (): Promise<void> => { const once = await halde(t, x, '10'); await t.karar(b!, 'hurda'); assert.equal((await halde(t, x, '10')).sartli, once.sartli); };
      const sartlininki = async (): Promise<void> => { await t.karar(d!, k); if (k === 'rework') await t.kalaniSay(d!.kol, 1); };
      if (kabulOnce) { await kabulunki(); await sartlininki(); } else { await sartlininki(); await kabulunki(); }
      await bitti(x, k === 'hurda' ? 7 : 8, { serbest: 6, sartli: k === 'hurda' ? 1 : 2 });
    });
  }
  const ayar = (d: 'gec' | 'durdur') => t.o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', $1::text::jsonb, (SELECT min(id) FROM kisi))
    ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger`, [JSON.stringify(d)]);
  for (const k of ['hurda', 'rework'] as const) T(`malzeme yoksa "Durdur" ayarında ${k} yazılır`, async (x) => {
    const { ayrilan: [b] } = await sartliParti(t, x, 2, 1, 1);
    await ayar('durdur');
    try { await t.karar(b!, k); if (k === 'rework') await t.kalaniSay(b!.kol, 1); } finally { await ayar('gec'); }
    await bitti(x, k === 'rework' ? 9 : 8, { serbest: 7, sartli: k === 'rework' ? 2 : 1 });
  });
  T('aynı ürünün aynı istasyondaki iki işi: birinin hurdası ötekinin şartlı parçasını almaz', async (x) => {
    const sahip = t.o().sahip;
    const e = (await sahip.tek<{ m: number; r: number; p: number }>('SELECT malzeme_no AS m, kaynak_rota_revizyonu_id AS r, proje_id AS p FROM uretim_emri WHERE id = $1', [x.id]))!;
    const makineler: number[] = [];
    for (const a of r.adimlar) makineler.push((await sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`EP-IK${String(x.id)}-${String(a.op)}`, t.istasyon()]))!.id);
    const id = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), { malzemeNo: e.m, adet: 9, teslim: null, kaynakRotaRevizyonId: e.r, projeId: e.p,
      isEmirleri: r.adimlar.map((a, i) => ({ ...t.adim(i + 1, makineler[i]!), opNo: a.op, ...(a.oncul === undefined ? {} : { dal: null, adetCarpani: null, onculler: a.oncul.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) }) })) }))).uretimEmriId;
    await sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT y.id, b.malzeme_no, b.miktar FROM uretim_emirleri_is_emri y
      JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = $2 AND a.op_no = y.op_no JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = a.id WHERE y.uretim_emri_id = $1`, [id, x.id]);
    if (lotlu) await t.lotluVer(id, x.ham, '45'); else await sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 45 WHERE malzeme_id = $1 AND statu_id IS NULL', [x.ham]);
    const [a] = await t.hataliylaBitir(x.id, 7, 2); await t.say(x.id, 20, 7);
    const [oteki] = await t.hataliylaBitir(id, 7, 2); await t.say(id, 20, 7);
    await t.karar(oteki!, 'sartli_kabul'); await t.karar(a!, 'sartli_kabul');
    const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
    await t.karar(b!, 'hurda');
    assert.deepEqual(await halde(t, x, '10'), { sartli: 10 });
    await t.kalaniSay(oteki!.kol, 2); await t.kalaniSay(x.id, 8); await t.kalaniSay(id, 9);
    assert.deepEqual(await halde(t, x, '10'), {});
    await t.urun(x, { serbest: 14, sartli: 3 });
  });
}
