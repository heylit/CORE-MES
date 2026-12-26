import { describe, expect, it } from 'vitest';
import { planDisiKisaYazisi, planDisiOzeti, planDisiTerminYazisi } from './plan-disi.ts';
import { calismaKur } from './test-veri.ts';

// Plan başlangıcı 2026-10-19 pazartesi; şimdi 7. saat. S1 geç biter, S2 zamanında; ötekiler plana alınmamış uydurma siparişlerdir.
const DISI = [
  { id: 'S3', urun: 'U1', adet: 400, termin: '2026-10-21 17:00', havuz: true },
  { id: 'S4', urun: 'U1', adet: 5, termin: '2026-11-20 17:00', havuz: true },
  { id: 'S5', urun: 'U1', adet: 5, termin: null, havuz: true },
  { id: 'S6', urun: 'U1', adet: 5, termin: '2026-10-16 17:00', havuz: true },
  { id: 'S7', urun: 'U1', adet: 5, termin: '2026-10-20 17:00', havuz: true, iptal: true },
];
const kur = (disi: readonly Record<string, unknown>[], degis: (c: Parameters<Parameters<typeof calismaKur>[0] & object>[0]) => void = () => undefined) =>
  calismaKur((c) => { (c.D.siparisler as Record<string, unknown>[]).push(...disi); degis(c); });

describe('plana alınmamış siparişler (4948)', () => {
  it('yalnız taslak emirler listelenir; termini geçen ve yakın olan önde, termini olmayan sonda, iptal edilen yoktur', () => {
    const o = planDisiOzeti(kur(DISI).D, 7);
    expect(o.siparisler.map((x) => [x.s.id, x.durum])).toEqual([['S6', 'gecti'], ['S3', 'yakin'], ['S4', null], ['S5', null]]);
    expect([o.gecti, o.yakin]).toEqual([1, 1]);
  });
  it('yakın termin 7 gün sonrasına kadardır, sınır dahil', () => {
    const D = kur([{ ...DISI[0], termin: '2026-10-26 07:00' }]).D;
    expect([planDisiOzeti(D, 7).yakin, planDisiOzeti(D, 6.9).yakin]).toEqual([1, 0]);
  });
  it('sayının eki okunuşa uyar; yakın termin yoksa yazı boştur', () => {
    expect([[1, 0], [0, 2], [3, 6], [10, 0], [0, 0]].map(([gecti, yakin]) => planDisiTerminYazisi({ gecti: gecti!, yakin: yakin! }))).toEqual([
      "1'inin termini geçti", "2'sinin termini 7 gün içinde", "3'ünün termini geçti, 6'sının termini 7 gün içinde", "10'unun termini geçti", '',
    ]);
  });

  it('şeritteki kısa yazı geçmiş termini öne alır', () => {
    expect([[1, 2], [0, 2], [0, 0]].map(([gecti, yakin]) => planDisiKisaYazisi({ gecti: gecti!, yakin: yakin! }))).toEqual(['1 geçmiş termin', '2 yakın termin', '']);
  });
});
