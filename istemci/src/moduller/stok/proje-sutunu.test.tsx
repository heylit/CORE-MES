import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { Hareket, IsKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4615 (kullanıcı 18.12): Depo işleri (Bekleyen ve Yapılanlar) tablosunda Proje sütunu; hücrede kod, ipucunda ad. Projeli satır
// yoksa sütun çizilmez (boş sütun yok). Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasonEksikGonderimi: 0, fasondaEksik: 0 } satisfies IsKutusuCevabi;
const PROJE = { id: 3, kod: 'ORN.P1', ad: 'ORN proje bir' };
const basliklar = (t: HTMLElement) => within(t).getAllByRole('columnheader').map((h) => h.textContent?.trim());

describe('Depo işleri Proje sütunu (4615)', () => {
  it('Bekleyen: projeli işte kod yazılır, ad ipucunda; projesiz işte hücre boş', async () => {
    const projeli = isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', ozet: 'ORN sac kabul', malzeme: 'ORN sac', proje: PROJE, eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] });
    const projesiz = isSatiri({ anahtar: 'siparis:8', tur: 'mal_kabul', no: 'SA-000008', ozet: 'ORN vida kabul', malzeme: 'ORN vida', proje: null, eylemler: [{ anahtar: 'kabul-et', kayitId: 8 }] });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([projeli, projesiz])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const tablo = screen.getByRole('table', { name: 'Bekleyen depo işleri' });
    expect(basliklar(tablo)).toEqual(['No', 'İş', 'Durum', 'Konu', 'Malzeme', 'Proje', 'Açıklama', 'İşlem']);
    const hucre = (no: string) => within(tablo).getByText(no).closest('tr')!.querySelector<HTMLElement>('td[data-sutun="proje"]')!;
    expect(hucre('SA-000007').textContent).toBe('ORN.P1');
    expect(hucre('SA-000007').querySelector('span[title="ORN proje bir"]')).not.toBeNull();
    expect(hucre('SA-000008').textContent).not.toContain('ORN.P');
  });

  it('Bekleyen: listede projeli iş yoksa Proje sütunu çizilmez', async () => {
    const projesiz = isSatiri({ anahtar: 'siparis:8', tur: 'mal_kabul', no: 'SA-000008', ozet: 'ORN vida kabul', proje: null, eylemler: [{ anahtar: 'kabul-et', kayitId: 8 }] });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([projesiz])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN vida kabul');
    expect(basliklar(screen.getByRole('table', { name: 'Bekleyen depo işleri' }))).not.toContain('Proje');
  });

  it('Yapılanlar: hareketin projesi kendi sütununda; projesiz harekette boş', async () => {
    const h = (id: number, malzemeAd: string, proje: Hareket['proje']): Hareket => ({
      id, zaman: '2026-12-18T09:15:00+03:00', tur: 'giris', malzemeId: id, malzemeAd, partiId: null, partiEtiketi: null, kaynakKonumKod: null, hedefKonumKod: 'KABUL',
      miktar: '2.000', onayliEksi: false, girisKaynagi: 'mal_kabul', cikisNedeni: null, uretimEmriId: null, emirNo: null, geriAlinanId: null, geriAlindi: false,
      fisId: null, fisNo: null, kisiAd: 'ORN Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null, is: 'mal_kabul', birim: 'adet', malKabulId: 5, malKabulNo: 'MK-000005', proje,
    });
    sunucuKur(DEPOCU, {
      'GET /stok/hareketler': () => json(200, { satirlar: [h(1, 'ORN sac', PROJE), h(2, 'ORN vida', null)], toplam: 2, sayfa: 1, sayfaBoyu: 50 }),
      'GET /stok/isler': () => json(200, islerCevabi([])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /uretim-emirleri': () => json(200, { emirler: [] }),
    });
    ac('/stok?bolum=yapilanlar');
    const sac = await screen.findByText('ORN sac');
    const tablo = sac.closest('table')!;
    expect(basliklar(tablo)).toContain('Proje');
    const hucre = (ad: string) => within(tablo).getByText(ad).closest('tr')!.querySelector<HTMLElement>('td[data-sutun="proje"]')!;
    expect(hucre('ORN sac').textContent).toBe('ORN.P1');
    expect(hucre('ORN vida').textContent).not.toContain('ORN.P');
  });
});
