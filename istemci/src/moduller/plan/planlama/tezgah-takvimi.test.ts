import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kapasiteMatrisi } from './ic/veri/kurallar.ts';
import { kapasiteSatirlari } from './kapasite/kurallar.ts';
import { KIMLIK_ADLARI } from './kaynak-kodu.tsx';
import { genelGiderHesabi, normalVardiyadaMi, takvimKur } from './maliyet/kurallar.ts';
import { ornekCalisma } from './maliyet/test-verisi.ts';
import { acikSaat, derle, girdiKur, veriDenetimi } from './motor/kurallar.ts';
import type { PlanlamaCalismasi } from './tipler.ts';
import { tezgahPencereleri, ufukTakvimi, ufukVerisi, zamanKur } from './ufuk/kurallar.ts';

// ORN atölyesi, plan başlangıcı 5 Ocak 2026 pazartesi: torna merkezi hafta içi 08-18 (tek vardiya), freze merkezi 08-18, 18-24 ve 00-08.
const VARDIYALAR = [
  { id: '1', bas: '08:00', bit: '18:00', molalar: [] }, { id: '2', bas: '18:00', bit: '00:00', molalar: [] }, { id: '3', bas: '00:00', bit: '08:00', molalar: [] },
];
const ISGUNU = ['pzt', 'sal', 'car', 'per', 'cum'];
const hafta = (v: string[]) => Object.fromEntries([...ISGUNU.map((g) => [g, v]), ['cmt', []], ['paz', []]]);
const torna = { id: 'T1', ad: 'ORN torna', grup: 'TORNA', ucret: 100, verim: 1, vardiyalar: ['1', '2', '3'], hafta: hafta(['1']) };
const freze = { id: 'T2', ad: 'ORN freze', grup: 'FREZE', ucret: 100, verim: 1, vardiyalar: ['1', '2', '3'], hafta: hafta(['1', '2', '3']) };
function calisma(D: Record<string, unknown> = {}, ek: Record<string, unknown> = {}): PlanlamaCalismasi {
  const c = ornekCalisma({ D: { vardiyalar: VARDIYALAR, calismaGunleri: hafta(['1', '2', '3']), tezgahlar: [torna, freze], ...D } });
  return Object.assign(c, { simdi: 8 }, ek);
}
const kokpit = (c: PlanlamaCalismasi, t: string) => derle(girdiKur(c)).M[t]!.rw;

describe('tezgâhın açık saatleri (4938)', () => {
  // Kapasite geçmiş saati saymaz; saat plan başlangıcının sabahına sabitlenir.
  beforeEach(() => { vi.useFakeTimers({ now: Date.parse('2026-01-05T08:00:00+03:00'), toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('günü 10 saat açık tornada 9,8 saat iş %98dir: Kokpit, Kapasite ve yük haritası aynı saati sayar', () => {
    const is = { id: 'S1.10', job: 'S1', m: 'T1', S: 8, C: 17.8, su: 0, run: 9.8 };
    const c = calisma({ maliyetSis: { verim: 100 } }, { plan: { dataVer: 1, ops: { 'S1.10': is }, J: { S1: { C: 17.8, T: 0 } } } });
    expect(acikSaat(kokpit(c, 'T1'), is.S, is.C) / acikSaat(kokpit(c, 'T1'), 0, 24)).toBeCloseTo(0.98);
    const h = kapasiteSatirlari({ c, T: takvimKur(c), simdi: 8, kaynak: 'tezgah', boy: 'gun', adlar: KIMLIK_ADLARI }).find((r) => r.id === 'T1')!.h[0]!;
    expect([h.acik, h.dolu, Math.round(h.yuzde!)].map((x) => Math.round(x * 10) / 10)).toEqual([10, 9.8, 98]);
    const satir = ufukVerisi(c, zamanKur(c.D)!, false)!.sat;
    expect(satir.find((x) => x.g === 'TORNA')!.w[0]!.kap).toBe(50);
    expect(satir.find((x) => x.g === 'FREZE')!.w[0]!.kap).toBe(5 * 24);
  });

  // Elle hesap: tornanın gece vardiyası 22-06 (mola 02:00-02:30), 7 Ocak çarşamba tatil.
  const gece = { ...torna, vardiyalar: ['4'], hafta: hafta(['4']) };
  const geceli = (t: Record<string, unknown> = {}) => ({
    vardiyalar: [...VARDIYALAR, { id: '4', bas: '22:00', bit: '06:00', molalar: [{ bas: '02:00', bit: '02:30' }] }], tatiller: ['2026-01-07'], tezgahlar: [{ ...gece, ...t }, freze],
  });
  it('gece vardiyası ertesi güne taşar, molası ve tatil düşer; başlangıçtan önceki pazar gecesi kapalıdır', () => {
    const P: [number, number][] = [[22, 26], [26.5, 30], [46, 50], [50.5, 54], [94, 98], [98.5, 102]];
    expect(kokpit(calisma(geceli()), 'T1').filter(([a]) => a < 110)).toEqual(P);
    const pazarli = { ...geceli({ hafta: { ...hafta(['4']), paz: ['4'] } }) };
    expect(kokpit(calisma(pazarli), 'T1').slice(0, 3)).toEqual([[0, 2], [2.5, 6], [22, 26]]);
  });
  // Elle hesap: 13 Şubat cuma gününe biten 4 iş günlük iş. Tornanın gece vardiyası 22-06 (32 saat / 8), gündüz vardiyası 08-18 (40 saat / 10).
  it.each<[string, Record<string, unknown>, number, number[]]>([
    ['gece vardiyası cumartesi sabahına taşınca', { id: '4', bas: '22:00', bit: '06:00', molalar: [] }, 8, []],
    ['cumartesi ek mesaisi olunca', { id: '4', bas: '08:00', bit: '18:00', molalar: [] }, 10, [5, 12, 19, 26, 33]],
  ])('geriye zamanlamada günlük saat %s değişmez', (_ad, v, adet, cumartesiler) => {
    const c = calisma({
      vardiyalar: [v], calismaGunleri: hafta(['4']), tatiller: [], tezgahlar: [{ ...torna, vardiyalar: ['4'], hafta: hafta(['4']) }],
      urunler: [{ id: 'U1', rota: [{ k: '10', tezgahlar: [{ id: 'T1', cevrim: 240, ayar: 0 }] }] }], siparisler: [{ id: 'S9', urun: 'U1', adet, termin: '2026-02-13 23:59' }],
    }, { plan: { dataVer: 1, ops: {}, J: {} }, ekMesai: cumartesiler.map((gun) => ({ m: 'T1', gun, vardiya: '4' })) });
    const x = ufukVerisi(c, zamanKur(c.D)!, false)!.kaba.find((k) => k.s.id === 'S9')!.r.adim[0]!;
    expect(x.h).toBeCloseTo(4 * adet);
    expect((x.b - x.a) / 24).toBeCloseTo(4);
  });
  it('ışıksız tezgâh yalnız kendi iş merkezinin açık olduğu günlerde bütün gün çalışır', () => {
    const c = calisma({ tezgahlar: [{ ...torna, isiksiz: true, hafta: { pzt: ['1'] } }, freze] });
    expect(kokpit(c, 'T1').slice(0, 2)).toEqual([[0, 24], [168, 192]]);
    const baskaVardiyali = calisma({ tezgahlar: [{ ...torna, isiksiz: true, vardiyalar: ['2'], hafta: { pzt: ['1'] } }, freze] });
    expect(kokpit(baskaVardiyali, 'T1').slice(0, 2)).toEqual([[0, 24], [168, 192]]);
  });

  const DURUMLAR: [string, () => PlanlamaCalismasi][] = [
    ['gece vardiyası ve tatil', () => calisma(geceli({ hafta: { ...hafta(['4', '1']), paz: ['4'] } }))],
    ['tatil kısıtı kapalı', () => calisma(geceli(), { kapali: ['tatil'] })],
    ['tezgâhın kendi listesi', () => calisma({ tezgahlar: [{ ...freze, id: 'T1', vardiyalar: ['2'] }, freze] })],
    ['tezgâh vardiyası kısıtı kapalı', () => calisma({ tezgahlar: [{ ...freze, id: 'T1', vardiyalar: ['2'] }, freze] }, { kapali: ['tvardiya'] })],
    ['çalışma günü kısıtı kapalı, haftası olmayan tezgâh', () => calisma({ tezgahlar: [{ ...torna, hafta: undefined }, freze] }, { kapali: ['calismaGunu'] })],
    ['duruş, ek adım, arıza ve ek mesai olayları', () => calisma({}, {
      down: [{ m: 'T1', from: 9, to: 11 }], ekAdimlar: [{ m: 'T1', from: 33, to: 35 }], ekMesai: [{ m: 'T1', gun: 0, vardiya: '2' }],
      olaylar: [{ tip: 'ariza', m: 'T1', bas: '2026-01-07 08:00', saat: 3 }, { tip: 'mesai', m: 'T1', gun: 5, vardiya: '1' }],
    })],
    ['arıza kısıtı kapalı: ek adım yine düşer', () => calisma({}, { kapali: ['ariza'], down: [{ m: 'T1', from: 9, to: 11 }], ekAdimlar: [{ m: 'T1', from: 33, to: 35 }] })],
    ['ışıksız', () => calisma({ tezgahlar: [{ ...torna, isiksiz: true }, freze] })],
  ];
  it.each(DURUMLAR)('üç ekranın penceresi aynıdır: %s', (_, kur) => {
    const c = kur();
    expect(kokpit(c, 'T1').length).toBeGreaterThan(0);
    expect(takvimKur(c).M.T1!.rw).toEqual(kokpit(c, 'T1'));
    expect(tezgahPencereleri(c).T1).toEqual(kokpit(c, 'T1'));
  });
  it('duruş, ek adım, arıza ve ek mesai elle hesaplanan saati verir', () => {
    const olayli = DURUMLAR[5]![1]();
    // Pzt 08-24 eksi 2, sal 10 eksi 2, çar 10 eksi 3, per ve cum 10, cmt 10 (ek mesai).
    expect([0, 1, 2, 3, 4, 5, 6].map((g) => acikSaat(kokpit(olayli, 'T1'), g * 24, g * 24 + 24))).toEqual([14, 8, 7, 10, 10, 10, 0]);
    expect([0, 1].map((g) => acikSaat(kokpit(DURUMLAR[6]![1](), 'T1'), g * 24, g * 24 + 24))).toEqual([10, 8]);
  });

  it('başlangıcı ve süresi yazılmamış arıza şimdiden 8 saattir; duruş kişinin çalıştığı saatten de düşer', () => {
    const c = calisma({}, { olaylar: [{ tip: 'ariza', m: 'T1' }] }), T1 = derle(girdiKur(c)).M.T1!;
    expect(T1.rw[0]).toEqual([16, 18]);
    expect(T1.sw).toEqual(T1.rw);
    expect([takvimKur(c).M.T1!.rw[0], tezgahPencereleri(c).T1![0]]).toEqual([[16, 18], [16, 18]]);
  });
  it('yük haritası son haftaya kadar kendi takvimini sayar; tatil haftası düşer', () => {
    const is = { id: 'S1.10', job: 'S1', m: 'T1', S: 8, C: 10, su: 0, run: 2 };
    const c = calisma({ tatiller: ['2026-01-14'], maliyetSis: { verim: 100 } }, { plan: { dataVer: 1, ops: { 'S1.10': is }, J: { S1: { C: 10, T: 0 } } } });
    const w = ufukVerisi(c, zamanKur(c.D)!, false)!.sat.find((x) => x.g === 'TORNA')!.w.map((x) => x.kap);
    expect(w.slice(0, 3)).toEqual([50, 40, 50]);
    expect(w.at(-1)).toBe(50);
  });
  it('geriye zamanlamanın iş günü çalışma günü kısıtını izler', () => {
    expect([ufukTakvimi(calisma({ tatiller: ['2026-01-06'] })).isGunu(1), ufukTakvimi(calisma({ tatiller: ['2026-01-06'] }, { kapali: ['tatil'] })).isGunu(1), ufukTakvimi(calisma()).isGunu(5)]).toEqual([false, true, false]);
  });

  it('çalışma günü kısıtı kapalıyken haftası olmayan tezgâh hafta sonu da açıktır; haftası olan kendi gününde kalır', () => {
    const c = calisma({ calismaGunleri: hafta(['1']), tezgahlar: [{ ...torna, hafta: undefined }, { ...freze, hafta: hafta(['1']) }] }, { kapali: ['calismaGunu'] });
    expect(['T1', 'T2'].map((t) => acikSaat(kokpit(c, t), 5 * 24, 7 * 24))).toEqual([20, 0]);
  });
  it('kişinin el tezgâhı iş merkezinin haftasında kendi vardiyasında; listesi boşsa hiç açılmaz', () => {
    const kisi = (v: string[]) => calisma({ tezgahlar: [torna, { ...freze, id: 'kisi-7', vardiyalar: v }] });
    expect(acikSaat(kokpit(kisi(['2']), 'kisi-7'), 0, 168)).toBe(5 * 6);
    expect(kokpit(kisi([]), 'kisi-7')).toEqual([]);
    expect([normalVardiyadaMi(kisi(['2']), 'kisi-7', 0, '2'), normalVardiyadaMi(kisi(['2']), 'kisi-7', 0, '1'), normalVardiyadaMi(kisi(['2']), 'T1', 0, '2')]).toEqual([true, false, false]);
  });

  it('genel gider kapasitesi tezgâhın kendi haftasındandır: 30 günde 22 iş günü, günde 10 saat', () => {
    const c = calisma({ maliyetSis: { verim: 100 } });
    expect(genelGiderHesabi(c, takvimKur(c)).tez.map((z) => z.kap)).toEqual([220, 21 * 24 + 16 + 8]);
  });

  it('yetkinlik tablosu ve veri denetimi tezgâhın çalışmadığı vardiyada operatör istemez', () => {
    const c = calisma({ personel: [{ id: 'P1', ad: 'ORN Kisi', vardiya: '1', gruplar: ['TORNA'], ayar: true }] });
    const m = kapasiteMatrisi(c.D);
    expect([m.hucre('TORNA', '1'), m.hucre('TORNA', '2')]).toEqual([{ acik: true, kisi: 1, ihtiyac: 1, ton: null }, { acik: false, kisi: 0, ihtiyac: 0, ton: null }]);
    expect(m.hucre('FREZE', '2')).toMatchObject({ acik: true, ihtiyac: 1, ton: 'hata' });
    const b = veriDenetimi(c, derle(girdiKur(c))).map((x) => x.t);
    expect(b.some((t) => t.startsWith('T1 '))).toBe(false);
    expect(b.some((t) => t.startsWith('T2 2 vardiyasında ayarcı yok'))).toBe(true);
  });
});
