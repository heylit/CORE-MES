import { describe, expect, it } from 'vitest';
import { durusOnerileri, ilkParcaKalemleri, kontrolTakvimi, siradakiGorev } from './kurallar.ts';
import { numunePlani, numunePlaniYaz } from '../hazirlik/kurallar.ts';
import type { Is, KontrolTakvimi } from './tipler.ts';
import type { Pkg } from '../hazirlik/tipler.ts';

// 4215 b: numune planı seçilmemiş operasyonda terminal ilk parça dahil hiç numune istemez. Değerler uydurmadır (ORN-).

const SIMDI = Date.UTC(2026, 11, 4, 9, 0, 0);
const VARDIYA_BASI = SIMDI - 3600e3;
const BOS: KontrolTakvimi = { due: [], next: null, who: {}, why: {} };
const PLAN = [
  { id: 1, nom: 'ORN-Ø20', min: 19.9, max: 20.1, freq: 'İlk parça', crit: false, kmBalon: 71 },
  { id: 2, nom: 'ORN-12', min: 11.9, max: 12.1, freq: 'İlk parça', crit: false, kmBalon: 72 },
];
const paket = (ek: Record<string, unknown> = {}): Pkg =>
  ({ id: 'ORN-P1', opType: 'cnc', rev: 'A', plan: PLAN.map((b) => ({ ...b })), rules: { q: { firstPiece: true, who: 'quality' } }, ...ek }) as unknown as Pkg;
const kmPaketi = (ek: Record<string, unknown> = {}): Pkg => paket({ malzemeNo: 7, samp: [], ...ek });
const is = (pkg: Pkg, ek: Partial<Is> = {}): Is =>
  ({ no: 'ORN-IE-1', part: 'ORN-PARCA', state: 'running', good: 3, scrap: 0, target: 10, baseGood: 0, startedAt: SIMDI - 600e3, cycle: 60, meas: {}, pendingItems: [], pkg, ...ek }) as unknown as Is;
const takvim = (o: Is) => kontrolTakvimi(o, SIMDI, VARDIYA_BASI);
const oneriler = (o: Is, D: KontrolTakvimi) => durusOnerileri({ o, D, takimlar: [], planliDurus: null, molada: false, sonDurusNedeni: null, siradaki: null });

describe('4215 numune planı seçilmemiş operasyon', () => {
  it('Kalite Merkezi paketinde plan seçilmemişse balonun "İlk parça" sıklığı kurala dönmez; ilk parça onayı açık olsa da', () => {
    const p = kmPaketi();
    expect(numunePlani(p)).toEqual([]);
    expect(ilkParcaKalemleri({ pkg: p })).toEqual([]);
    const o = is(p);
    const D = takvim(o);
    expect(D.due).toEqual([]);
    expect(D.next).toBeNull();
    expect(siradakiGorev(o, D, null, undefined, SIMDI)?.t ?? '').not.toMatch(/Numune/);
    expect(oneriler(o, D).map((x) => x.code)).not.toContain('D-05');
  });

  it('boşaltılmış plan ("Numune planında yok") hiçbir pakette son parça kuralına dönmez', () => {
    for (const temel of [paket(), kmPaketi()]) {
      const p = { ...temel, ...numunePlaniYaz(temel, []) } as Pkg;
      expect(numunePlani(p)).toEqual([]);
      for (const good of [3, 9]) {
        const o = is(p, { good });
        const D = takvim(o);
        expect(D.due).toEqual([]);
        expect(D.next).toBeNull();
        expect(oneriler(o, D).map((x) => x.code)).not.toContain('D-05');
      }
    }
  });

  it('seçilmiş plan aynen işler: Kalite Merkezi paketinde ilk parça kuralı ölçü ister', () => {
    const p = kmPaketi({ samp: [{ id: 'r1', when: 'first', who: ['q'], items: 'all', gate: true }] });
    expect(ilkParcaKalemleri({ pkg: p }).map((b) => b.id)).toEqual([1, 2]);
    const o = is(p);
    const D = takvim(o);
    expect(D.due.map((b) => b.id)).toEqual([1, 2]);
    expect(oneriler(o, D).map((x) => x.code)).toContain('D-05');
    expect(oneriler(o, BOS).map((x) => x.code)).toContain('D-05');
  });

  it('D-05 yalnız ölçülmemiş ilk parça ölçüsünde: ara numune kuralı ve ölçülmüş ilk parça öneri açmaz', () => {
    const araNumune = kmPaketi({ samp: [{ id: 'r1', when: 'every', n: 50, who: ['op'], items: 'all' }] });
    expect(oneriler(is(araNumune), BOS).map((x) => x.code)).not.toContain('D-05');
    const ilk = kmPaketi({ samp: [{ id: 'r1', when: 'first', who: ['q'], items: 'all', gate: true }] });
    const olculmus = is(ilk, { meas: { 1: { v: 20, ok: true }, 2: { v: 12, ok: true } } as never });
    expect(oneriler(olculmus, BOS).map((x) => x.code)).not.toContain('D-05');
    expect(oneriler(is(ilk, { meas: { 1: { v: 20, ok: true } } as never }), BOS).map((x) => x.code)).toContain('D-05');
  });

  it('eski bağsız pakette ölçü sıklığından türetme sürer (Kalite Merkezi bağı yok)', () => {
    const p = paket({ plan: PLAN.map((b, i) => ({ ...b, freq: i ? 'Her 5 parça' : 'İlk parça' })) });
    expect(numunePlani(p).map((r) => r.when)).toEqual(['first', 'every']);
    const D = takvim(is(p, { good: 5 }));
    expect(D.due.map((b) => b.id).sort()).toEqual([1, 2]);
  });
});
