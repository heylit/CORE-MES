import { describe, expect, it } from 'vitest';
import type { Pkg, Result } from './yeni/hazirlik/tipler.ts';
import { acilisSayisi, bekleyenSayimlar, gitmemisSayimVar, kuyrukSonrasiOkunur, oncekiVardiyadaBitti, paketleriBirlestir, sunucuSaglami } from './yeni/operator/kurallar.ts';

// 3894: terminal sayacı açılışta sunucunun saydığı sağlamdan (`tmi.saglam`) aşağıda kalmaz. Yerel sonuç gecikmeli yazılır; sayfa erken
// kapanınca ya da cihaz değişince eksik kalır. Emir, istasyon ve sayılar uydurmadır (ORN-).
const P = (id: string, saglam: unknown): Pkg => ({
  id, no: 'ORN-UE-1', opType: 'cnc', st: {}, partNo: 'ORN-P-1', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST',
  target: 10, cycle: 1, due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'published', version: 1,
  dirty: false, createdAt: 1, updatedAt: 1, by: 'ORN', publishedAt: 1, tmi: { emirId: 1, isEmriId: 1, opNo: 10, ...(saglam === undefined ? {} : { saglam }) },
} as Pkg);
const R = (id: string, good: number): Result => ({ id, no: 'ORN-UE-1', state: 'running', good, scrap: 0, meas: {}, pins: [], at: 1 });
const iyi = (l: ReturnType<typeof paketleriBirlestir>, id: string) => l.find((x) => x.pkg?.id === id)?.good;

describe('3894 sunucu sayacı', () => {
  it('alan: yalnız negatif olmayan tam sayı; yoksa null', () => {
    expect(sunucuSaglami(P('a', 9))).toBe(9);
    expect(sunucuSaglami(P('a', 0))).toBe(0);
    for (const v of [undefined, -1, 1.5, '9', null]) expect(sunucuSaglami(P('a', v))).toBeNull();
  });

  it('yerel sonuç sunucudan azsa sunucu, çoksa yerel geçer; sonuç yoksa sunucu', () => {
    const paketler = [P('a', 2), P('b', 2), P('c', 9), P('d', undefined)];
    const l = paketleriBirlestir([], paketler, { a: R('a', 1), b: R('b', 3), d: R('d', 4) }, 'ORN-IST', null);
    expect([iyi(l, 'a'), iyi(l, 'b'), iyi(l, 'c'), iyi(l, 'd')]).toEqual([2, 3, 9, 4]);
  });

  it('açık işte yenilemede sayaç sunucuyla değişmez; önizlemede sunucu sayısı yazılmaz', () => {
    const ilk = paketleriBirlestir([], [P('a', 2)], { a: R('a', 2) }, 'ORN-IST', null);
    const sonra = paketleriBirlestir(ilk.map((x) => ({ ...x, good: 5 })), [P('a', 3)], { a: R('a', 2) }, 'ORN-IST', null);
    expect(iyi(sonra, 'a')).toBe(5);
    expect(iyi(paketleriBirlestir([], [P('a', 7)], null, 'ORN-IST', 'a'), 'a')).toBe(0);
  });
});

// 4754: sayfa sayım gönderilmeden yenilenirse ekran kuyruktaki adedi de gösterir; CORE'a yazılmış adet iki kez görünmez.
describe('4754 açılışta bekleyen sayım', () => {
  it.each([
    ['kayıt kuyrukta, belge ve CORE eski', 13, 13, 1, 14],
    ['bekleyen belgeden önce basılmış (belge onu içerir)', 14, 13, 0, 14],
    ['CORE yazdı, cevap kayboldu', 13, 14, 1, 14],
    ['azaltma kuyrukta', 13, 13, -1, 12],
    ['azaltma CORE\'a yazıldı, cevap kayboldu', 13, 12, -1, 12],
    ['öteki cihaz da saydı: kuyruk gidince tamamlanır', 13, 16, 1, 16],
    ['azaltma yazıldı, cevap kayboldu, öteki cihaz üç saydı: kuyruk gidince 15', 13, 15, -1, 14],
    ['sıfırın altına inmez', 0, 0, -2, 0],
  ])('%s', (_ad, belge, core, bekleyen, ekran) => { expect(acilisSayisi(belge, core, bekleyen)).toBe(ekran); });

  const kayit = (pkgId: string, delta: number, at: number, ek: { kind?: string; durum?: string; tur?: string; onceki?: number } = {}) =>
    ({ ...(ek.onceki === undefined ? {} : { onceki: ek.onceki }), tur: ek.tur ?? 'counts', durum: ek.durum ?? 'bekliyor', satir: { pkgId, delta, at, kind: ek.kind ?? 'good' } });
  const ac = (kuyruk: ReturnType<typeof kayit>[], p: Pkg[], r: Record<string, Result>) => paketleriBirlestir([], p, r, 'ORN-IST', null, null, null, new Set(), bekleyenSayimlar(kuyruk));

  it('yalnız belgeden sonra basılmış, bu işin, gönderilmeyi bekleyen adedi eklenir; hurda ayrı toplanır', () => {
    const r = { a: { ...R('a', 13), scrap: 1, at: 100 }, b: { ...R('b', 5), at: 100 } };
    const l = ac([kayit('a', 1, 101), kayit('a', 2, 102, { durum: 'gonderiliyor' }), kayit('a', 4, 100), kayit('a', 8, 103, { durum: 'karar' }), kayit('a', 16, 104, { tur: 'events' }), kayit('a', 1, 105, { kind: 'scrap' })],
      [P('a', 13), P('b', 5)], r);
    expect([iyi(l, 'a'), l.find((x) => x.pkg?.id === 'a')?.scrap, iyi(l, 'b')]).toEqual([16, 2, 5]);
  });

  it('belge CORE’dan gerideyken bekleyen, basılırken ekrandaki sayının üstüne eklenir; CORE yazdıysa iki kez sayılmaz', () => {
    const r = { a: { ...R('a', 23), at: 100 } };
    const bekleyen = [kayit('a', 1, 101, { onceki: 24 }), kayit('a', 2, 102, { onceki: 25 })];
    expect([24, 25, 27].map((core) => iyi(ac(bekleyen, [P('a', core)], r), 'a'))).toEqual([27, 27, 27]);
    expect(iyi(ac([kayit('a', -1, 101, { onceki: 24 })], [P('a', 24)], r), 'a')).toBe(23);
    // Hurdanın önceki sayısı kendi türündendir; sağlamınki ona, onunki sağlama karışmaz.
    const l = ac([kayit('a', 1, 101, { onceki: 24 }), kayit('a', 2, 102, { onceki: 5, kind: 'scrap' })], [P('a', 24)], { a: { ...R('a', 23), scrap: 3, at: 100 } });
    expect([iyi(l, 'a'), l.find((x) => x.pkg?.id === 'a')?.scrap]).toEqual([25, 7]);
  });

  it('sonuç belgesi hiç yazılmamış işte bekleyenin tamamı görünür; ekranda açık işin sayısına dokunulmaz', () => {
    const ilk = ac([kayit('a', 3, 1)], [P('a', 0)], {});
    expect(iyi(ilk, 'a')).toBe(3);
    expect(iyi(paketleriBirlestir(ilk, [P('a', 0)], {}, 'ORN-IST', null, null, null, new Set(), bekleyenSayimlar([kayit('a', 3, 1)])), 'a')).toBe(3);
  });

  it('kuyruk boşalınca yalnız sayısını CORE’un tuttuğu iş yeniden okunur; hurdası ya da CORE sayısı olmayan iş ekrandaki sayıyı korur', () => {
    const b = bekleyenSayimlar([kayit('a', 1, 1), kayit('b', 1, 1), kayit('b', 1, 1, { kind: 'scrap' }), kayit('c', 1, 1)]);
    expect([P('a', 0), P('b', 0), P('c', undefined), P('d', 0)].map((p) => kuyrukSonrasiOkunur(p, b))).toEqual([true, false, false, false]);
  });

  it('gitmemiş sayım yalnız kendi işinde ve gönderilmeyi bekliyorken vardır', () => {
    expect([gitmemisSayimVar([kayit('a', 1, 1)], 'a'), gitmemisSayimVar([kayit('a', 1, 1)], 'b'), gitmemisSayimVar([kayit('a', 1, 1, { durum: 'karar' })], 'a'), gitmemisSayimVar([], null)]).toEqual([true, false, false, false]);
  });
});

// 4059 a: biten iş vardiya bitene kadar listede görünür, vardiya değişince kalkar (kayıt silinmez).
describe('4059 biten işler vardiya sonunda listeden kalkar', () => {
  const B = (id: string, at: number): Result => ({ ...R(id, 5), state: 'done', at });
  const VARDIYA_BASI = 1_000_000;
  it('bu vardiyada biten görünür; önceki vardiyada biten ve sonucu olmayan biten kalkar; açık iş hep görünür', () => {
    const paketler = [P('a', undefined), P('b', undefined), P('c', undefined)];
    const l = paketleriBirlestir([], paketler, { a: B('a', VARDIYA_BASI + 5), b: B('b', VARDIYA_BASI - 5), c: { ...R('c', 1), at: 1 } }, 'ORN-IST', null, VARDIYA_BASI);
    expect(l.map((x) => [x.pkg?.id, x.state]).sort()).toEqual([['a', 'done'], ['c', 'running']]);
    expect(oncekiVardiyadaBitti({ state: 'done' }, undefined, VARDIYA_BASI)).toBe(true);
    expect(oncekiVardiyadaBitti({ state: 'running' }, undefined, VARDIYA_BASI)).toBe(false);
    // Sınır: tam vardiya başında biten bu vardiyanındır.
    expect(oncekiVardiyadaBitti({ state: 'done' }, { at: VARDIYA_BASI }, VARDIYA_BASI)).toBe(false);
    expect(oncekiVardiyadaBitti({ state: 'done' }, { at: VARDIYA_BASI - 1 }, VARDIYA_BASI)).toBe(true);
  });
  it('vardiya başı verilmezse ve önizlemede biten iş süzülmez', () => {
    const rs = { b: B('b', VARDIYA_BASI - 5) };
    expect(paketleriBirlestir([], [P('b', undefined)], rs, 'ORN-IST', null).map((x) => x.state)).toEqual(['done']);
    expect(paketleriBirlestir([], [P('b', undefined)], rs, 'ORN-IST', 'b', VARDIYA_BASI)).toHaveLength(1);
  });
});
