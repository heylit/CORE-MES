import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: iki balon; 1 CC, Op 10 kontrol eder, tepki planı HTML biçimli kullanıcı metni; 2 atanmamış ve ölçümsüz.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const TEPKI = '<b>ORN- durdur</b>';
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3, kontrolAsamasi: 'prototip', kontrolTablosuSurum: 5,
  balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI }), balon(2, 2)],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const parca = (r: KmResim): KmStudyoParcaCevabi => ({
  resimler: [r], alinmamis: 0, operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }],
  numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }],
});
const secenek = (r: KmResim): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: parca(r) } },
});
const ac = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Kontrol planı' }));
  return screen.findByRole('dialog', { name: 'Kontrol planı' });
};

describe('Kontrol planı penceresi (3848-3)', () => {
  it('tablo var olan veriyi gösterir; tepki metni yalnız metindir; onayı olmayan düzenleyemez', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(within(p).getByText(/Aşama: Prototip/)).toBeTruthy();
    expect(within(p).getAllByText(TEPKI).length).toBeGreaterThan(0);
    expect(p.querySelector('b')).toBeNull();
    expect(within(p).getAllByText('Op 10: İlk parça · Kalite').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Atanmamış').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Ölçüm tanımlı değil').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Aşama ve tepki planını düzenle' })).toBeNull();
  });

  it('kalite onaylı kullanıcı aşama ve tepki planını yazar; resmin bütün tablosu sürümleriyle gider', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Aşama ve tepki planını düzenle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Aşama'), { target: { value: 'seri' } });
    fireEvent.change(within(p).getByLabelText('Balon 2 tepki planı'), { target: { value: ' ORN- ayır ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'seri', tepkiler: [{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }],
      });
    });
  });

  it('eski revizyonda düzenleme yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true })));
    const p = await ac();
    expect(within(p).getByText('Eski revizyon salt okunur; güncel revizyonda düzenlenir.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Aşama ve tepki planını düzenle' })).toBeNull();
  });
});
