import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { DefterFarklariCevabi, SiparissizTeslim } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ac, json, sunucuKur } from './test-ortak.tsx';

const DENETCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.eksi-onayla'] };
const CIFT: SiparissizTeslim = {
  tur: 'cift', satirId: 71, malKabulId: 31, malKabulNo: 'MK-ORN-031', zaman: '2026-12-20T09:15:00+03:00', malzemeId: 921, malzemeKod: 'ORN-921', malzemeAd: 'Deneme rulman', birim: 'adet', miktar: '50.000',
  siparisNo: 'ORN-SP-1', siparistenGelen: '30.000', siparisKabulleri: [{ id: 32, no: 'MK-ORN-032', zaman: '2026-12-21T10:00:00+03:00' }],
};
const goster = (siparissizTeslimler: SiparissizTeslim[]): void => {
  const c: DefterFarklariCevabi = { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: null, farklar: [], stokSatiri: 12, siparissizTeslimler };
  sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, c) }); ac('/stok/defter-farklari');
};

describe('Siparişsiz alınmış teslimler (5588)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('kayıt yoksa bölüm görünmez', async () => {
    goster([]);
    expect(await screen.findByText('Bakiye ve defter · henüz karşılaştırılmadı')).toBeTruthy();
    expect(screen.queryByText(/Siparişsiz alınmış teslimler/)).toBeNull();
  });

  it('iki kez girmiş olabilen teslimde iki belge ve miktarları yan yana, önce saymak istenir', async () => {
    goster([CIFT]);
    const satir = within(await screen.findByRole('table', { name: 'Siparişsiz alınmış teslimler' })).getAllByRole('row')[1]!;
    expect(within(satir).getByText('İki kez girmiş olabilir, sayın')).toBeTruthy();
    expect(within(satir).getByRole('link', { name: 'MK-ORN-031' }).getAttribute('href')).toBe('/stok/mal-kabul/31');
    expect(within(satir).getByRole('link', { name: 'MK-ORN-032' }).getAttribute('href')).toBe('/stok/mal-kabul/32');
    expect(within(satir).getByText('50 adet')).toBeTruthy();
    expect(within(satir).getByText('30 adet')).toBeTruthy();
    expect(screen.getByText(/^Önce sayın\. Elde yalnız siparişten gelen kadar varsa/, { exact: false })).toBeTruthy();
    expect(screen.queryByText(/İptal etmeden sipariş satırından alınırsa/)).toBeNull();
  });

  it('siparişe bağlanmamış teslimde yalnız onun yapılacağı yazar', async () => {
    goster([{ ...CIFT, tur: 'bagsiz', siparistenGelen: '0', siparisKabulleri: [] }]);
    expect(await screen.findByText('Siparişe bağlanmamış')).toBeTruthy();
    expect(screen.getByText(/İptal etmeden sipariş satırından alınırsa stok iki kat olur/)).toBeTruthy();
    expect(screen.queryByText(/Önce sayın/)).toBeNull();
  });
});
