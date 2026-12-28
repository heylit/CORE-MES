import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { DefterFarklariCevabi, KararIzi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ac, json, sunucuKur } from './test-ortak.tsx';

// Eski ilk parça kararlarının izi (5327).
const DENETCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.eksi-onayla'] };
const IZ: KararIzi = {
  tur: 'karisan', emirId: 12, emirNo: 'ORN-B', karar: 'onay', zaman: '2026-12-20T09:15:00+03:00', malzemeId: 921, malzemeKod: 'ORN-921', malzemeAd: 'Deneme flanş', statuId: 5,
  konumId: 41, konumKod: 'IST-7', lotNo: 'LOT-DENEME-77', miktar: '4.000', yerde: '4.000', sahipler: [{ emirId: 11, emirNo: 'ORN-A' }],
};
const liste = (kararIzleri: KararIzi[]): DefterFarklariCevabi => ({ kararIzleri, isler: null, parcaSahibi: null, karsilastirma: null, farklar: [], stokSatiri: 12 });
const goster = (izler: KararIzi[]): void => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, liste(izler)) }); ac('/stok/defter-farklari'); };

describe('İlk parça kararı kontrolü (5327)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('kayıt yoksa bölüm görünmez', async () => {
    goster([]);
    expect(await screen.findByText('Bakiye ve defter · henüz karşılaştırılmadı')).toBeTruthy();
    expect(screen.queryByText(/İlk parça kararı kontrolü/)).toBeNull();
  });

  it('yanlış serbest kalan parçada parçanın işi önde, kararı yazan iş ayrı; ne yapılacağı yazar', async () => {
    goster([IZ]);
    const satir = within(await screen.findByRole('table', { name: 'İlk parça kararı kontrolü' })).getAllByRole('row')[1]!;
    expect(within(satir).getByText('Serbest görünüyor, ayırın')).toBeTruthy();
    expect(within(satir).getByRole('link', { name: 'ORN-A' }).getAttribute('href')).toBe('/uretim-emirleri/11');
    expect(within(satir).getByRole('link', { name: 'ORN-B' }).getAttribute('href')).toBe('/uretim-emirleri/12');
    expect(within(satir).getByRole('link', { name: 'IST-7' })).toBeTruthy();
    expect(within(satir).getByText('LOT-DENEME-77')).toBeTruthy();
  });

  it('yerinden gitmiş, red görünen ve beklemede kalan parça ayrı söylenir', async () => {
    goster([{ ...IZ, yerde: '0.000' }, { ...IZ, konumId: 42, karar: 'ret' }, { ...IZ, konumId: 43, tur: 'bekleyen', sahipler: [] }]);
    for (const metin of ['Serbest sayılıp gitmiş', 'Red görünüyor, sağlam olabilir', 'Kararı verildi, beklemede']) expect(await screen.findByText(metin)).toBeTruthy();
  });
});
