import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { HazirlikListesi } from './HazirlikListesi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
const adim = (isEmriId: number, opNo: number, ad: string, durum: Adim['durum'] = 'bekliyor', maddeler: Adim['maddeler'] = []): Adim =>
  ({ isEmriId, opNo, ad, durum, hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu: 'baslayabilir', elle: null, sablondanFark: 0, maddeler });
const emir = (emirId: number, emirNo: string, adimlar: Adim[], durum: Emir['durum'] = 'planli', teslim: string | null = '2026-12-18'): Emir =>
  ({ emirId, emirNo, urun: { kod: `ORN-U${String(emirId)}`, ad: `Deneme ürün ${String(emirId)}` }, durum, teslim, adimlar });
const VERI: AdimMatrisiCevabi = {
  yazabilir: true,
  emirler: [
    emir(1, 'UE-1', [adim(11, 10, 'Kesim', 'tamam'), adim(12, 20, 'Tornalama', 'calisiyor'), adim(13, 30, 'Frezeleme')], 'basladi'),
    emir(2, 'UE-2', [adim(21, 10, 'Kesim', 'tamam')], 'basladi'),
    emir(3, 'UE-3', [adim(31, 10, 'Kesim')], 'bitti'),
    emir(4, 'UE-4', [adim(41, 10, 'Taşlama')], 'planli', null),
  ],
};
const OKU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] };
const ekran = [{ yol: '/uretim-emirleri/hazirlik-listesi', ekran: HazirlikListesi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function kur(cevap: () => Response) {
  const istekler = sunucuKur(OKU, { 'GET /adimli-emirler/adim-matrisi': cevap });
  ac(ekran, '/uretim-emirleri/hazirlik-listesi');
  return istekler;
}
const tablo = () => screen.findByRole('table', { name: 'Hazırlık listesi' });

describe('4292 D1: Hazırlık listesi iskeleti', () => {
  it('açık emirlerin bitmemiş adımları emir başlığıyla gruplu; bitmiş adım, adımı kalmayan ve kapalı emir yok', async () => {
    kur(() => json(200, VERI));
    const t = await tablo();
    const gruplar = within(t).getAllByRole('rowgroup').filter((g) => g.tagName === 'TBODY');
    expect(gruplar.map((g) => within(g).getByRole('link').textContent)).toEqual(['UE-1', 'UE-4']);
    expect(within(t).getAllByRole('rowheader').filter((h) => h.getAttribute('scope') === 'row').map((h) => h.textContent)).toEqual(['OP 20 Tornalama', 'OP 30 Frezeleme', 'OP 10 Taşlama']);
    expect(screen.getByRole('status').textContent).toBe('3 adım');
  });

  it('emir başlığı: emir no emre bağlanır, ürün ve teslim yazılır; teslim yoksa yazılmaz', async () => {
    kur(() => json(200, VERI));
    const t = await tablo();
    const [ue1, ue4] = within(t).getAllByRole('rowgroup').filter((g) => g.tagName === 'TBODY');
    expect(within(ue1!).getByRole('link', { name: 'UE-1' }).getAttribute('href')).toBe('/uretim-emirleri/1');
    expect(within(ue1!).getByText('ORN-U1 Deneme ürün 1')).toBeTruthy();
    expect(within(ue1!).getByText(/^Teslim /)).toBeTruthy();
    expect(within(ue4!).queryByText(/^Teslim /)).toBeNull();
  });

  it('açık adım yoksa "Açık adım yok."', async () => {
    kur(() => json(200, { yazabilir: true, emirler: [emir(3, 'UE-3', [adim(31, 10, 'Kesim')], 'bitti')] }));
    expect(await screen.findByText('Açık adım yok.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('okunamazsa hata kutusu; Yeniden dene ucu yeniden okur', async () => {
    let n = 0;
    const istekler = kur(() => { n += 1; return n === 1 ? json(500, { hata: { kod: 'IC_HATA', mesaj: 'Sunucu hatası' } }) : json(200, VERI); });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    await tablo();
    await waitFor(() => { expect(istekler.filter((i) => i.yol.startsWith('/adimli-emirler/adim-matrisi')).length).toBe(2); });
  });
});
