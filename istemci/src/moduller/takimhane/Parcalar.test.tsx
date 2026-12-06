import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { KritikListe } from './Parcalar.tsx';

afterEach(cleanup);

const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 1, kod: 'ORN-TKM-1', ad: 'ORN Freze 12', kategori: 'Freze', sinif: 'freze', capMm: '12', kesiciSayisi: 4, isoKodu: null, malzemeGruplari: ['P'],
  yenidenBilenir: true, izleme: 'adet', rafKodu: 'ORN-R1', konumlar: { raf: 0, tezgah: null, kisi: null, bileme: null, ara: null }, toplam: 0, kritikSeviye: 2,
  kutuphaneKimligi: 'orn-pf-12', kartDurumu: 'aktif', gozler: [], omurYuzde: null, ...t,
});

// 4230-2 dilim 1: eşik altı kalem yokken modülün düz yazısı değil, ortak boş durum kutusu (role=status) görünür.
describe('KritikListe', () => {
  it('eşik altı kalem yoksa ortak boş durum kutusu', () => {
    const { container } = render(<KritikListe takimlar={[]} ac={() => {}} />);
    const kutu = screen.getByRole('status');
    expect(kutu.classList.contains('tc-durum-bos')).toBe(true);
    expect(kutu.textContent).toBe('Eşiğin altında kalem yok.');
    expect(container.querySelector('.tc-tkm-bos')).toBeNull();
  });

  it('eşik altı kalem varsa liste, boş durum kutusu yok', () => {
    const { container } = render(<KritikListe takimlar={[takim()]} ac={() => {}} />);
    expect(container.querySelector('.tc-durum-bos')).toBeNull();
    expect(screen.getByText('ORN Freze 12')).toBeTruthy();
  });
});
