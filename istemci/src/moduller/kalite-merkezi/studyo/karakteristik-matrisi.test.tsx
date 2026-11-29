import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: üç balon (1 CC ve Op 10'da oluşur, 2 kritik ve hiçbir grupta değil, 3 sıradan), iki operasyon.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, ...o,
});
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 1,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3,
  balonlar: [balon(1, 1, { sinif: 'CC', olusturanOperasyonId: 101 }), balon(2, 2, { kritik: true }), balon(3, 3)],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1, 3], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const parca = (r: KmResim): KmStudyoParcaCevabi => ({
  resimler: [r], numunePlanlari: [], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }, { operasyonId: 102, opNo: 20, ad: 'Delme' }],
});
const secenek = (r: KmResim): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: parca(r) } },
});
const ac = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Karakteristik matrisi' }));
  return screen.findByRole('dialog', { name: 'Karakteristik matrisi' });
};

describe('Karakteristik matrisi (3848-1)', () => {
  it('kontrolsüz özel karakteristik önce gösterilir; Özel ve Hepsi süzgeci satırları açar', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(within(p).getByText('Kontrol yok')).toBeTruthy();
    expect(within(p).getAllByText(/^2 · Ø20/).length).toBeGreaterThan(0);
    expect(within(p).queryAllByText(/^1 · Ø10/)).toHaveLength(0);
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsi (3)' }));
    await waitFor(() => { expect(within(p).getAllByText(/^3 · Ø30/).length).toBeGreaterThan(0); });
    expect(within(p).getAllByText('Oluşturur + kontrol').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Sınıf ve oluşturanı düzenle' })).toBeNull();
  });

  it('kalite onaylı kullanıcı sınıf ve oluşturan operasyonu düzenler; resmin bütün tanımı sürümüyle yazılır', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Balon 2 sınıfı'), { target: { value: 'SC' } });
    fireEvent.change(within(p).getByLabelText('Balon 3 oluşturan operasyon'), { target: { value: '102' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/karakteristikler')?.govde).toEqual({
        surum: 3, planSurum: 1,
        karakteristikler: [
          { no: 1, sinif: 'CC', olusturanOperasyonId: 101 }, { no: 2, sinif: 'SC', olusturanOperasyonId: null }, { no: 3, sinif: null, olusturanOperasyonId: 102 },
        ],
      });
    });
  });

  it('grup ataması yoksa kontrol bilinmez notu çıkar; eski revizyonda düzenleme yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true, gruplar: [] })));
    const p = await ac();
    expect(within(p).getByText(/operasyonlara grup bağlanmamış/)).toBeTruthy();
    expect(within(p).getByText('Eski revizyon salt okunur; güncel revizyonda düzenlenir.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Sınıf ve oluşturanı düzenle' })).toBeNull();
  });
});
