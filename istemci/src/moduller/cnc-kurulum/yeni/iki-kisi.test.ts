import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kopruKur } from '../kopru.ts';
import { baskasindanAl, durumKur, save, state } from './depo.ts';
import { DURUM_ANAHTARI } from './durum.ts';
import { ALAN_ILETISI, KayitYazici, TAKIM_ILETISI } from './kayit.ts';

// Köprü, yazma katmanı ve depo birlikte (4957 Risk D1): başkasının stok düşümü ve takım değişimi bu kişinin işlemi sayılmaz.
const EMIR = 'cnc-kurulum-motoru.emir';
const kalem = (qty: number) => ({ qty, min: 1, loc: '', tmiStok: { malzemeId: 4, kod: 'ORN-DB-1', ad: 'ORN Freze' } });
const cep = (used: number, since: number) => ({ 3: { id: 'f-10', used, parts: used, since } });
const ILK = { machine: 'm1', inv: { 'f-10': kalem(5), 'f-12': kalem(8) }, wear: { m1: cep(30, 1) }, mo: { a: { rpm: 1 }, b: { rpm: 1 } } };
const A_SONRASI = [{ alan: ['inv', 'f-10'], deger: kalem(3) }, { alan: ['wear', 'm1'], deger: cep(0, 9) }];

type Yanit = { durum?: number; govde: unknown };
function ac(yaz: Yanit[], guncel?: unknown) {
  const istekler: { yol: string; govde: Record<string, unknown> }[] = [];
  const uyarilar: string[] = [];
  const durumlar: (string | null)[] = [];
  let surum = 1;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api/cnc-kurulum', '');
    istekler.push({ yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as Record<string, unknown> : {} });
    if (yol === '/kayitlar') return new Response(JSON.stringify({ kayitlar: [{ anahtar: DURUM_ANAHTARI, bicim: 'json', deger: guncel, surum: 50, ortakSurum: 50, emirSurum: 1 }] }), { status: 200 });
    if (yol !== '/kayitlar/yaz') return new Response(JSON.stringify({ yazilan: 1, hareketSayisi: 1 }), { status: 200 });
    surum += 1;
    const y = yaz.shift() ?? { govde: {} };
    return new Response(JSON.stringify(y.durum === undefined ? { kayit: { surum, ortakSurum: surum, emirSurum: 1 }, ...(y.govde as object) } : y.govde), { status: y.durum ?? 200 });
  }));
  const metin = JSON.stringify(ILK);
  const y = new KayitYazici({
    isle: kopruKur(false, metin, undefined, true, true), yazabilir: true, maliyetGorur: true, onek: 'cnc-kurulum-motoru', emirAnahtari: EMIR,
    durumAnahtari: DURUM_ANAHTARI, uyar: (i) => { uyarilar.push(i); }, baskasi: baskasindanAl, kayitDurumu: (d) => { durumlar.push(d); },
  }, { [DURUM_ANAHTARI]: { deger: metin, surum: 1, ortakSurum: 1, emirSurum: 1 }, [EMIR]: { deger: JSON.stringify({ id: 7, uretimEmriId: 3 }), surum: 1 } });
  durumKur(metin, (a, m) => { y.degistir(a, m); });
  y.eylem();
  const kaydet = async (degistir: () => void) => { degistir(); save(); await vi.advanceTimersByTimeAsync(1000); };
  const giden = (yol: string) => istekler.filter((i) => i.yol === yol).map((i) => i.govde);
  return { kaydet, uyarilar, durum: () => durumlar.at(-1), dusus: () => giden('/takimlar/stok-dus'), olay: () => giden('/takimlar/olaylar'), giden };
}
const mo = () => state['mo'] as Record<string, unknown>;
const adet = (kimlik: string, qty: number) => { state.inv[kimlik] = { ...state.inv[kimlik]!, qty }; };
const CAKISMA: Yanit = { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'x', ayrinti: { neden: 'ALAN_CAKISMASI' } } };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('başkasının düşümü ve takım değişimi ekrana gelince sonraki ilgisiz kayıtlar stoktan düşmez, olay yazmaz', async () => {
  const e = ac([{ govde: { baskasi: A_SONRASI } }]);
  await e.kaydet(() => { mo()['a'] = { rpm: 2 }; });
  expect(state.inv['f-10']).toMatchObject({ qty: 3 });
  await e.kaydet(() => { mo()['b'] = { rpm: 2 }; });
  expect([e.dusus(), e.olay(), e.uyarilar]).toEqual([[], [], []]);
  // Kişinin sonraki kendi düşümü yalnız kendi miktarıyla gider.
  await e.kaydet(() => { adet('f-10', 2); });
  expect(e.dusus()).toEqual([{ kimlik: 'f-10', miktar: 1, isEmriId: 7 }]);
});

it('aynı kayıtta kişinin kendi düşümü varsa yalnız o gider', async () => {
  const e = ac([{ govde: { baskasi: A_SONRASI } }]);
  await e.kaydet(() => { adet('f-12', 7); });
  await e.kaydet(() => { mo()['a'] = { rpm: 2 }; });
  expect([e.dusus(), e.olay()]).toEqual([[{ kimlik: 'f-12', miktar: 1, isEmriId: 7 }], []]);
});

it('aynı takımı ikisi de düşerse ötekinin kaydı ekrana gelir ve söylenir; işlem yeniden yapılınca bir kez düşer', async () => {
  const e = ac([CAKISMA], { ...ILK, inv: { ...ILK.inv, 'f-10': kalem(3) }, wear: { m1: cep(0, 9) } });
  await e.kaydet(() => { adet('f-10', 4); });
  expect(state.inv['f-10']).toMatchObject({ qty: 3 });
  expect(e.uyarilar).toEqual([TAKIM_ILETISI]);
  await e.kaydet(() => { mo()['a'] = { rpm: 2 }; });
  expect([e.dusus(), e.olay()]).toEqual([[], []]);
  await e.kaydet(() => { adet('f-10', 2); });
  expect(e.dusus()).toEqual([{ kimlik: 'f-10', miktar: 1, isEmriId: 7 }]);
});

it('çakışan kayıttaki ötekinden bağımsız düşüm kaybolmaz: sonraki kayıtta bir kez gider; çakışan ayar gönderilmez', async () => {
  const e = ac([CAKISMA], { ...ILK, mo: { ...ILK.mo, a: { rpm: 8 } }, inv: { ...ILK.inv, 'f-10': kalem(3) } });
  await e.kaydet(() => { adet('f-12', 7); mo()['a'] = { rpm: 2 }; });
  expect(e.uyarilar).toEqual([ALAN_ILETISI]);
  expect(e.dusus()).toEqual([]);
  await e.kaydet(() => { mo()['b'] = { rpm: 2 }; });
  expect(e.dusus()).toEqual([{ kimlik: 'f-12', miktar: 1, isEmriId: 7 }]);
  expect(e.giden('/kayitlar/yaz')[1]).toMatchObject({ deger: { mo: { a: { rpm: 8 }, b: { rpm: 2 } } }, ortak: { surum: 50 } });
  const alanlar = (e.giden('/kayitlar/yaz')[1]?.['ortak'] as { alanlar: unknown[] }).alanlar;
  expect(alanlar).toEqual(expect.arrayContaining([['inv', 'f-12'], ['mo', 'b']]));
  expect(alanlar).not.toContainEqual(['mo', 'a']);
  expect(mo()['a']).toEqual({ rpm: 2 });
  // Ekranda kayıtlı olmayan bir değer durdukça gösterge "Kaydedildi" demez.
  expect(e.durum()).toBe('kaydedilmedi');
  await e.kaydet(() => { mo()['a'] = { rpm: 3 }; });
  expect(e.durum()).toBe('kaydedildi');
});

it('kayıt yoldayken kişi aynı takımı düşerse ötekinin değeri geçer ve söylenir; iki kat düşmez', async () => {
  const e = ac([{ govde: { baskasi: A_SONRASI } }]);
  mo()['a'] = { rpm: 2 };
  save();
  const f = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => { if (a.endsWith('/yaz') && state.inv['f-10']!.qty === 5) adet('f-10', 4); return f(a, s); }));
  await vi.advanceTimersByTimeAsync(1000);
  expect([state.inv['f-10']!.qty, e.uyarilar]).toEqual([3, [TAKIM_ILETISI]]);
  await e.kaydet(() => { mo()['b'] = { rpm: 2 }; });
  expect(e.dusus()).toEqual([]);
});
