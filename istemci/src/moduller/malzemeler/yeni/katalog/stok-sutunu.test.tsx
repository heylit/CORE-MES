import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

const STOKCU: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
const MIKTAR_YOLU = '/stok/malzeme-miktarlari';
const satir = (no: number, durum = 'aktif', ek: Record<string, unknown> = {}) => ({
  kimlik: `m${String(no)}`, no, surum: 1,
  kayit: { ...ornekKayit(`m${String(no)}`, `HM-ORN-${String(no).padStart(4, '0')}`, `Örnek kart ${String(no).padStart(3, '0')}`), onay: { durum }, ...ek },
});
const kartlar = (satirlar: ReturnType<typeof satir>[]): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }),
});
const nolar = (yol: string) => (new URLSearchParams(yol.split('?')[1]).get('idler') ?? '').split(',').map(Number);
// 1: 12,5 kg; 2: takip dışı; ötekiler sıfır.
const miktarlar: Yanit = (_g, yol) => json(200, {
  satirlar: nolar(yol).map((malzemeId) => ({ malzemeId, kullanilabilir: malzemeId === 1 ? '12.5' : malzemeId === 2 ? null : '0', birim: 'kg', statuler: [] })),
});
const tablo = () => screen.findByRole('table', { name: 'Malzeme kataloğu' });
const satirOf = (t: HTMLElement, ad: string) => within(t).getByText(ad).closest('tr')!;
const telefonda = (telefon: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: telefon && q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 Katalog: stok sütunu', () => {
  test('stok okumayan kişide istek atılmaz, sütun ve sütun seçeneği yoktur', async () => {
    const istekler = sunucuKur(OKUYAN, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    expect(within(t).queryByRole('columnheader', { name: 'Depoda' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    await screen.findByRole('checkbox', { name: 'Onay' });
    expect(screen.queryByRole('checkbox', { name: 'Depoda' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith(MIKTAR_YOLU))).toBe(false);
  });

  test('miktar birimiyle, takip dışı kart "stok takibinde değil", sıfır "stok yok" yazar', async () => {
    sunucuKur(STOKCU, { ...kartlar([satir(1), satir(2), satir(3)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    expect(await within(satirOf(t, 'Örnek kart 001')).findByText('12,5 kg')).toBeTruthy();
    expect(within(satirOf(t, 'Örnek kart 002')).getByText('stok takibinde değil')).toBeTruthy();
    expect(within(satirOf(t, 'Örnek kart 003')).getByText('stok yok')).toBeTruthy();
  });

  test('okunamayınca sayı uydurulmaz: hücrede "–", altta tek ileti ve Yenile; Yenile yeniden okur', async () => {
    let bozuk = true;
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: (g, yol) => (bozuk ? json(500, { kod: 'IC_HATA', mesaj: 'Hata' }) : miktarlar(g, yol)) });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    expect(await screen.findByText('Stok okunamadı.')).toBeTruthy();
    const s = satirOf(t, 'Örnek kart 001');
    expect(s.querySelector('td[data-sutun="stok"]')?.textContent).toBe('–');
    bozuk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await within(s).findByText('12,5 kg')).toBeTruthy();
  });

  test('yalnız görünen sayfanın kartları okunur; sayfa değişince o sayfa için ikinci istek gider', async () => {
    const istekler = sunucuKur(STOKCU, { ...kartlar(Array.from({ length: 60 }, (_, i) => satir(i + 1))), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    await tablo();
    const okunan = () => istekler.filter((i) => i.yol.startsWith(MIKTAR_YOLU)).map((i) => nolar(i.yol).length);
    await waitFor(() => { expect(okunan()).toEqual([50]); });
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(okunan()).toEqual([50, 10]); });
  });
});

describe('4715 Katalog: onay rozeti ve telefonda kart listesi', () => {
  const ONAYLI = [satir(1), satir(2, 'onayda'), satir(3, 'aktif', { talep: { durum: 'beklemede', by: 9, yeni: {}, farklar: [] } })];
  const olc = (t: HTMLElement) => ['Örnek kart 001', 'Örnek kart 002', 'Örnek kart 003'].map((ad) => [...satirOf(t, ad).querySelectorAll('td[data-sutun="onay"] .tc-rozet')].map((r) => r.textContent));

  test('rozet yalnız dikkat isteyen kartta çizilir; aktif kartın durumu ekran okuyucuya yazılır; tablo ve kartta aynıdır', async () => {
    sunucuKur(OKUYAN, kartlar(ONAYLI));
    yeniEkranAc('/malzemeler');
    const genis = await tablo();
    const beklenen = olc(genis);
    expect(beklenen).toEqual([[], [expect.stringMatching(/onay/i)], ['Değişiklik talebi']]);
    expect(satirOf(genis, 'Örnek kart 001').querySelector('td[data-sutun="onay"]')?.textContent).toMatch(/aktif/i);
    cleanup();
    telefonda(true);
    sunucuKur(OKUYAN, kartlar(ONAYLI));
    yeniEkranAc('/malzemeler');
    expect(olc(await tablo())).toEqual(beklenen);
  });

  test('telefonda liste karttır ve sütun seçimi yoktur; geniş ekranda tablo ve sütun seçimi durur', async () => {
    telefonda(true);
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const kap = (await tablo()).closest('.tc-tablo-kap')!;
    expect(kap.hasAttribute('data-kompakt')).toBe(true);
    expect(kap.hasAttribute('data-kaydir')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    expect(screen.queryByRole('group', { name: 'Görünen sütunlar' })).toBeNull();
    cleanup();
    telefonda(false);
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const genis = (await tablo()).closest('.tc-tablo-kap')!;
    expect(genis.hasAttribute('data-kaydir')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    expect(screen.getByRole('group', { name: 'Görünen sütunlar' })).toBeTruthy();
  });
});
