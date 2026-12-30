import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { IsEmri } from './is-emri-alt-satirlari.tsx';
import { aralikMetni, kaynakHucresi, planZamani, zamanHucresi } from './plan-hucreleri.tsx';

const kaynak = (id: number, tur: 'makine' | 'kisi' = 'makine') => ({ tur, id, kod: null, ad: `ORN ${tur} ${String(id)}` });
const is = (ek: Partial<IsEmri>): IsEmri => ({
  id: 1, opNo: 10, sira: 1, ad: 'ORN adım', durum: 'bekliyor', kaynak: kaynak(1), adaylar: [], fason: null, baslama: null, bitis: null, istasyon: { id: 1, kod: null, ad: 'ORN istasyon' }, ...ek,
} as unknown as IsEmri);
const yazi = (x: React.ReactNode) => render(<div>{x}</div>).container.textContent;
const PLAN = { planlanan: kaynak(2), planBaslangic: '2026-12-29T06:00:00.000Z', planBitis: '2026-12-29T09:30:00.000Z' };
afterEach(cleanup);

describe('5657: planlanan ile seçilen ve gerçekleşen aynı hücrede', () => {
  it('üç hâl ayrıdır: alan yoksa çizgi, plana yerleşmemişse Planlanmadı, yerleşmişse yeri ve saati', () => {
    expect([yazi(planZamani(is({}))), yazi(zamanHucresi(is({}))), yazi(kaynakHucresi(is({})))]).toEqual(['—', '—Plan: —', 'ORN makine 1Plan: —']);
    const yok = is({ planlanan: null, planBaslangic: null, planBitis: null });
    expect([yazi(planZamani(yok)), yazi(zamanHucresi(yok)), yazi(kaynakHucresi(yok))]).toEqual(['Planlanmadı', '—Plan: Planlanmadı', 'ORN makine 1Plan: Planlanmadı']);
    expect([yazi(planZamani(is(PLAN))), yazi(zamanHucresi(is(PLAN)))]).toEqual(['29.12 09:00 – 12:30', '—Plan: 29.12 09:00 – 12:30']);
  });

  it('seçilen plandan farklıysa işaretlenir, ikisi de yazar; aynıysa işaret yok; kişiye planlanan iş kişinin adıyla', () => {
    expect(yazi(kaynakHucresi(is(PLAN)))).toBe('ORN makine 1plandan farklıPlan: ORN makine 2');
    expect(yazi(kaynakHucresi(is({ ...PLAN, planlanan: kaynak(1) })))).toBe('ORN makine 1Plan: ORN makine 1');
    expect(yazi(kaynakHucresi(is({ ...PLAN, planlanan: kaynak(1, 'kisi') })))).toBe('ORN makine 1plandan farklıPlan: ORN kisi 1');
  });

  it('biten adımda gerçekleşen üstte, planlanan altta kalır; çalışan işin bitişi açıktır', () => {
    const biten = is({ ...PLAN, durum: 'tamam', baslama: '2026-12-29T07:00:00Z', bitis: '2026-12-30T07:00:00Z' });
    expect(yazi(zamanHucresi(biten))).toBe('29.12 10:00 – 30.12 10:00Plan: 29.12 09:00 – 12:30');
    expect(yazi(zamanHucresi(is({ ...PLAN, durum: 'calisiyor', baslama: '2026-12-29T07:00:00Z' })))).toBe('29.12 10:00 –Plan: 29.12 09:00 – 12:30');
  });

  it('gün tesis saatiyle ayrılır: UTC günü aynı olsa da gece yarısını geçen aralık iki günü yazar, tersi bir kez', () => {
    expect(aralikMetni('2026-12-29T20:30:00Z', '2026-12-29T21:30:00Z')).toBe('29.12 23:30 – 30.12 00:30');
    expect(aralikMetni('2026-12-29T23:30:00Z', '2026-12-30T01:00:00Z')).toBe('30.12 02:30 – 04:00');
  });

  it('bölünmüş işte paylar kaynağıyla, zaman zarfıyla yazar; iptal adımda plan satırı yok', () => {
    const paylar = [{ kaynak: kaynak(1), adet: 6 }, { kaynak: kaynak(3, 'kisi'), adet: 4 }];
    expect(yazi(kaynakHucresi(is({ ...PLAN, planPaylari: paylar })))).toBe('ORN makine 1Plan: Planda 2 paya bölündüORN makine 1: 6 adetORN kisi 3: 4 adet');
    expect(yazi(zamanHucresi(is({ durum: 'iptal', planlanan: null, planBaslangic: null, planBitis: null })))).toBe('—');
  });

  it('dış iş: planlanan gidiş ve emrin sonundaysa dönüş; saati yoksa "Planlanmadı" demez, eski cevapta susar', () => {
    const dis = (ek: Partial<IsEmri>) => yazi(zamanHucresi(is({ kaynak: null, fason: { firma: null } as never, planlanan: null, planBaslangic: null, planBitis: null, ...ek })));
    expect(yazi(kaynakHucresi(is({ kaynak: null, fason: { firma: null } as never, planlanan: null })))).toBe('Fason');
    expect(dis({})).toBe('—Planda saati yok');
    expect(dis({ planBaslangic: PLAN.planBaslangic })).toBe('—Plan: gidiş 29.12 09:00');
    expect(dis({ planBaslangic: PLAN.planBaslangic, planBitis: '2027-01-02T07:00:00Z' })).toBe('—Plan: gidiş 29.12 09:00, dönüş 02.01 10:00');
    expect(dis({ fason: null, kontrolDisi: true, planBitis: '2027-01-02T07:00:00Z' })).toBe('—Plan: dönüş 02.01 10:00');
    expect(yazi(zamanHucresi(is({ kaynak: null, fason: { firma: null } as never, planlanan: undefined, planBaslangic: undefined, planBitis: undefined })))).toBe('—');
  });
});
