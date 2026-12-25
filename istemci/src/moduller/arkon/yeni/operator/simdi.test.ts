import { describe, expect, it } from 'vitest';
import { gorevSec, siradakiGorev } from './kurallar.ts';
import { acikSinirDisiOlculer, ayrilanParcaninOlculeri, simdiGorevleri, type SimdiEki } from './simdi.ts';
import type { IlkParcaDurumu, Is, KontrolTakvimi, PlanItem } from './tipler.ts';

const is = (ek: Partial<Is> = {}): Is => ({ no: 'IE-1', part: 'Deneme', op: 'Op 10', due: '—', urgent: false, target: 100, cycle: 30, state: 'running', good: 0, scrap: 0, meas: {}, pins: [], ...ek } as Is);
const balon = (id: number): PlanItem => ({ id, nom: `Ø${String(id)}`, tol: '', min: 1, max: 2, tool: '', m: 'man', x: 0, y: 0 } as unknown as PlanItem);
const takvim = (olcen: Record<number, 'op' | 'qc'> = {}): KontrolTakvimi =>
  ({ due: Object.keys(olcen).map((k) => balon(Number(k))), next: null, who: olcen, why: {} } as unknown as KontrolTakvimi);
const turler = (o: Is, D = takvim(), siradaki: Is | null = null, ilk?: IlkParcaDurumu, ek?: SimdiEki) => simdiGorevleri(o, D, siradaki, ilk, 0, ek).map((g) => g.tur);
const takimli = (tur = 'uretim', st: object = {}): Is['pkg'] => ({ rev: 'A', opType: tur, st, samp: [], plan: [], rules: { prod: { tools: [{ id: 't1', name: 'Örnek takım', life: 5 }] } } } as unknown as Is['pkg']);

describe('Şimdi satırı (4870 T2)', () => {
  it('iş yoksa ya da bitmişse tek görev vardır', () => {
    expect(simdiGorevleri(null, takvim(), null, undefined, 0)).toEqual([]);
    expect(turler(is({ empty: true }), takvim({ 1: 'op' }))).toEqual(['bos']);
    expect(turler(is({ state: 'done' }), takvim({ 1: 'op' }), is(), undefined, { hedefDolu: true, sinirDisi: [{ id: 1, ad: 'Ø1', deger: '3' }] })).toEqual(['bitti']);
  });
  it('ilk görev, ek kaynak yokken bugünkü karttaki görevdir', () => {
    for (const o of [is(), is({ state: 'queued' }), is({ state: 'setup' }), is({ state: 'paused' }), is({ state: 'stopped' }), is({ state: 'done' }), is({ good: 95 })]) {
      expect(simdiGorevleri(o, takvim(), is({ no: 'IE-2' }), undefined, 0)[0]?.t).toBe(siradakiGorev(o, takvim(), is({ no: 'IE-2' }), undefined, 0)?.t);
    }
  });
  it('öncelik: kalite reddi, duruş, sınır dışı, ölçüm, sıradaki iş; hiçbiri düşmez', () => {
    const o = is({ state: 'stopped', good: 95, lastDecision: { status: 'rejected', bad: 'Ø1', at: 1 } as never });
    expect(turler(o, takvim({ 1: 'op', 2: 'qc' }), is({ no: 'IE-2' }), undefined, { sinirDisi: [{ id: 4, ad: 'Ø4', deger: '3' }, { id: 2, ad: 'Ø2', deger: '3' }] }))
      .toEqual(['ret', 'durus', 'sinirDisi', 'sinirDisi', 'numune', 'olc', 'sonraki']);
  });
  it('sınır dışı ölçüler ölçü numarası sırasındadır', () => {
    const l = simdiGorevleri(is(), takvim(), null, undefined, 0, { sinirDisi: [{ id: 4, ad: 'Ø4', deger: '3' }, { id: 2, ad: 'Ø2', deger: '3' }] });
    expect(l.map((g) => g.id)).toEqual([2, 4]);
  });
  it('takım ömrü malzemeden önce, malzeme Başlat\'tan önce söylenir', () => {
    expect(turler(is({ pkg: takimli(), good: 6 }))[0]).toBe('takim');
    const l = simdiGorevleri(is({ state: 'queued' }), takvim(), null, undefined, 0, { malzeme: { metin: 'Çubuk eksik' }, malzemeIsleri: [{ eylem: 'iste', n: 1, metin: 'x' }], talimat: 2, maddeler: [{ id: 'a', ad: 'Takımlar' }] });
    expect(l.map((g) => [g.tur, g.btn])).toEqual([['malzeme', 'İste'], ['talimat', 'Aç'], ['madde', 'Yapıldı'], ['basla', 'Başlat']]);
  });
  it('malzeme okunamadıysa yazılmaz; çalışan işte malzeme, talimat ve madde sorulmaz', () => {
    expect(turler(is({ state: 'queued' }), takvim(), null, undefined, { malzeme: null })).toEqual(['basla']);
    expect(turler(is(), takvim(), null, undefined, { malzeme: { metin: 'x' }, talimat: 1, maddeler: [{ id: 'a', ad: 'b' }] })).toEqual(['surer']);
  });
  describe('malzeme görevi (4870 M6-M8)', () => {
    const AL = { eylem: 'al', n: 1, metin: 'Çubuk, 15 adet' } as const, CEK = { eylem: 'cek', n: 1, metin: 'Mil, 5 adet' } as const, ISTE = { eylem: 'iste', n: 2, metin: 'Çubuk, 15 adet' } as const, GONDER = { eylem: 'gonder', n: 1, metin: 'Mil, 12 adet' } as const;
    const l = (o: Parameters<typeof is>[0], ek: SimdiEki, T = takvim()) => simdiGorevleri(is(o), T, null, undefined, 0, ek).map((g) => (g.tur === 'malzeme' ? `${g.t} [${g.btn ?? ''}]` : g.tur));
    it('başlamamış işte Başlat\'tan önce: gelen, önceki istasyondaki, eksik; istenmişse yalnız gösterir', () => {
      expect(l({ state: 'queued' }, { malzemeIsleri: [AL, CEK, ISTE, GONDER] })).toEqual(['Malzeme geldi [Teslim al]', 'Malzeme hazır [Teslim al]', 'Malzeme eksik [İste (2)]', 'basla']);
      expect(l({ state: 'queued' }, { malzeme: { metin: 'istendi' }, malzemeIsleri: [] })).toEqual(['Malzeme [Gör]', 'basla']);
      const iste = simdiGorevleri(is({ state: 'queued' }), takvim(), null, undefined, 0, { malzeme: { metin: 'Malzeme eksik · 2 girdi' }, malzemeIsleri: [ISTE] })[0]!;
      expect([iste.d, iste.btn, iste.toolId], 'başlatmanın cümlesi istenecek malzemenindir').toEqual(['Malzeme eksik · 2 girdi', 'İste (2)', 'iste']);
    });
    it.each(['setup', 'running', 'paused', 'stopped'] as const)('%s işte ölçüm malzemeden önce gelir', (state) => {
      const sira = l({ state, good: 6 }, { malzemeIsleri: [AL, CEK, ISTE, GONDER] }, takvim({ 1: 'op' }));
      expect(sira.filter((x) => x.startsWith('Malzeme'))).toHaveLength(3);
      expect(sira.some((x) => x.startsWith('Biten'))).toBe(false);
      if (state !== 'setup') expect(sira.indexOf('olc')).toBeGreaterThanOrEqual(0);
      expect(sira.indexOf('olc')).toBeLessThan(sira.indexOf('Malzeme geldi [Teslim al]'));
    });
    it('biten parça hedef dolunca Bitir\'den sonra, iş bitince sıradaki işten önce teslim edilir', () => {
      expect(l({ good: 6 }, { malzemeIsleri: [GONDER] })).toEqual(['surer']);
      expect(l({ good: 20 }, { malzemeIsleri: [ISTE, GONDER], hedefDolu: true })).toEqual(['Malzeme eksik [İste (2)]', 'hedef', 'Biten parçayı teslim et [Teslim et]']);
      expect(l({ state: 'done', good: 20 }, { malzemeIsleri: [AL, GONDER] })).toEqual(['Biten parçayı teslim et [Teslim et]', 'bitti']);
      expect(l({ state: 'done', good: 20 }, { malzemeIsleri: [] })).toEqual(['bitti']);
    });
    it('okunmadıysa söylenmez; yetki yoksa cümle düğmesiz kalır', () => {
      expect(l({}, { malzemeIsleri: null })).toEqual(['surer']);
      const g = simdiGorevleri(is({ state: 'queued' }), takvim(), null, undefined, 0, { malzeme: { metin: 'x' }, malzemeIsleri: null, malzemeYetkisi: false })[0]!;
      expect([g.d, g.act, g.btn]).toEqual(['x', undefined, undefined]);
    });
  });
  it('bekleyiş yapılacak işi örtmez', () => {
    const o = is({ pendingReq: 'r1', pendingItems: [1], pendingAt: 0 } as never);
    expect(turler(o, takvim({ 3: 'op' }))).toEqual(['olc', 'numunede']);
    expect(turler(is({ good: 3 }), takvim({ 3: 'op' }), null, { acik: false, sayilan: 3, kararBekleyen: 3, tmi: true })).toEqual(['olc', 'kararda']);
  });
  it('ilk parça sayılmadan ve hazırlık bitmeden numune istenmez', () => {
    expect(turler(is(), takvim({ 1: 'qc' }), null, { acik: true, sayilan: 0 })).toEqual(['ilkSay']);
    expect(turler(is({ state: 'setup' }), takvim(), null, { acik: true, sayilan: 0 })).toEqual(['hazirlik']);
  });
  it('hedef dolunca bitir; "Üretim sürüyor" yalnız başka görev yokken', () => {
    expect(turler(is({ good: 100 }), takvim(), null, undefined, { hedefDolu: true })).toEqual(['hedef']);
    expect(turler(is())).toEqual(['surer']);
  });
  it('ertelenen görev listeden çıkar, ötekiler kalır', () => {
    expect(turler(is({ good: 95 }), takvim({ 1: 'op' }), is({ no: 'IE-2' }), undefined, { ertelendi: (k) => k === 'opdue' })).toEqual(['sonraki']);
    expect(turler(is({ good: 95 }), takvim(), is({ no: 'IE-2' }), undefined, { ertelendi: () => true })).toEqual(['surer']);
  });
  it('istasyon görevleri (boya, depo) sırada kalır', () => {
    const boya = is({ pkg: { rev: 'A', opType: 'boya', st: { cureMin: 1 }, samp: [], plan: [] } as never, sr: { rack: { stage: 'oven', t0: -120000, n: 4 } } as never });
    expect(gorevSec(boya, takvim(), null, undefined, 0, new Set())?.[0]).toBe('firin');
    expect(turler(boya)).toEqual(['firin']);
  });
});

describe('sınır dışı ölçünün kapanması (4870 T2)', () => {
  const plan = [{ id: 1, nom: 'Ø20', min: 19.95, max: 20.05 }, { id: 2, nom: 'Ø8', min: 7.9, max: 8.1 }];
  const olcum = (v: number, ek: object = {}) => ({ v, ok: false, who: 'op', cnt: 3, at: 100, ...ek });
  const acik = (ek: object) => acikSinirDisiOlculer({ pkg: { plan }, meas: { 1: olcum(20.3) }, ...ek } as never).map((x) => x.id);
  it('açıkta durur; kalitenin ölçtüğü ve sapma izinli ölçü sayılmaz', () => {
    expect(acik({})).toEqual([1]);
    expect(acik({ meas: { 1: olcum(20.3, { who: 'qc' }), 2: olcum(8.4, { dev: true }) } })).toEqual([]);
  });
  it('parçası ayrılınca kapanır; sonraki sınır dışı ölçüm yeniden açar', () => {
    const olcuIzleri = { a: { olcu: 1, neden: 'ayrildi', at: 150 } };
    expect(acik({ olcuIzleri })).toEqual([]);
    expect(acik({ olcuIzleri, meas: { 1: olcum(20.4, { at: 200 }) } })).toEqual([1]);
    expect(acik({ olcuIzleri: { a: { olcu: 1, neden: 'yanlis-yazim', at: 150 } } })).toEqual([1]);
  });
  it('uygun yeniden ölçümde kapanır', () => { expect(acik({ meas: { 1: olcum(20.01, { ok: true }) } })).toEqual([]); });
  it('sonradan gelen kalite kararında kapanır; ölçümden önceki karar kapatmaz', () => {
    expect(acik({ lastDecision: { at: 150 } })).toEqual([]);
    expect(acik({ lastDecision: { at: 50 } })).toEqual([1]);
  });
  it('ayrılan parçanın bütün ölçüleri birlikte kapanır, başka parçanınki açık kalır', () => {
    const l = acikSinirDisiOlculer({ pkg: { plan: [...plan, { id: 3, nom: 'Ø5' }] }, meas: { 1: olcum(20.3), 2: olcum(8.4), 3: olcum(5.4, { cnt: 2, at: 50 }) } } as never);
    expect(ayrilanParcaninOlculeri(l, 2).map((x) => x.id)).toEqual([1, 2]);
    expect(ayrilanParcaninOlculeri(l, 3).map((x) => x.id)).toEqual([3]);
    expect(ayrilanParcaninOlculeri(l, null)).toEqual([]);
  });
});
