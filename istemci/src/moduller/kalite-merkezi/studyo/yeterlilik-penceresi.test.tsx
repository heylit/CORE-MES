import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, type SunucuSecenegi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: iki balonlu resim; birinci balonda dört ölçüm, ikincide yok.
const balon = (id: number, no: number) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null,
});
const resim: KmResim = {
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', balonlar: [balon(1, 1), { ...balon(2, 2), sinif: 'SC' }], gruplar: [],
};
const parca = (r: KmResim): KmStudyoParcaCevabi => ({ resimler: [r], alinmamis: 0, operasyonlar: [], numunePlanlari: [] });
const secenek = (ppkEnAz: number | null): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [],
  studyo: {
    parcalar: { 7: parca(resim) },
    yeterlilik: {
      balonlar: [
        { no: 1, degerler: [10.0, 10.1, 10.0, 10.1], emirSayisi: 2, ilk: '2026-11-01T08:00:00.000Z', son: '2026-11-02T08:00:00.000Z', kirpildi: true },
        { no: 2, degerler: [], emirSayisi: 0, ilk: null, son: null, kirpildi: false },
      ],
      esikler: { ppkEnAz, enAzOlcum: 3 },
    },
  },
});
const ac = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Cp / Cpk' }));
  return screen.findByRole('dialog', { name: 'Proses yeterliliği' });
};

describe('Proses yeterliliği penceresi (3848-5)', () => {
  it('özel karakteristik önce; endeksler, ölçüm sayısı ve durum; eşik metni', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(1.33));
    const p = await ac();
    expect(await within(p).findByText(/Eşik: Ppk en az 1,33\. En az 3 ölçüm\./)).toBeTruthy();
    const satirlar = within(p).getAllByRole('row').slice(1);
    expect(satirlar[0]!.textContent).toContain('2 · Ø20');
    expect(satirlar[0]!.textContent).toContain('Veri yok');
    expect(satirlar[1]!.textContent).toContain('4 (son) · 2 emir');
    expect(satirlar[1]!.textContent).toContain('0,29');
    expect(satirlar[1]!.textContent).toContain('Yetersiz');
    expect(within(p).queryByRole('button', { name: /Kaydet|Düzenle/ })).toBeNull();
  });

  it('eşik boşsa değerlendirilmez', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(null));
    const p = await ac();
    expect(await within(p).findByText(/Ppk eşiği tanımlı değil: değerlendirilmez\./)).toBeTruthy();
    expect(within(p).getAllByText('Eşik yok').length).toBeGreaterThan(0);
  });
});
