import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EmrinMuayeneleriCevabi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { AdimMuayenesi, EmrinMuayeneleri } from './EmrinMuayeneleri.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const OZET = 'b'.repeat(64);
const muayene: EmrinMuayeneleriCevabi['muayeneler'][number] = {
  satir: {
    isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0009', opNo: 30, parcaNo: 'ORN-P-09', parcaAd: 'Deneme flanş', yer: 'firmada', yerAdi: 'Deneme Fason', yapan: 'musteri', istenen: ['Muayene raporu'],
    toplam: 13, bekleyen: 3, kabul: 9, red: 1, kararSayisi: 1, bitti: false, bekletildi: false, planlanan: null, haberTarihi: null, randevu: null,
  },
  kararlar: [{
    kararNo: 1, kabul: 9, red: 1, muayeneEden: 'Deneme Kişi', kurulus: 'Deneme Kuruluş', muayeneTarihi: '2026-12-01', aciklama: null, yazan: null, zaman: '2026-12-01T08:00:00.000Z', geriAlma: null,
    belgeler: [{ ozet: OZET, ad: 'rapor.pdf', belgeTuru: 'Muayene raporu' } as unknown as EmrinMuayeneleriCevabi['muayeneler'][number]['kararlar'][number]['belgeler'][number]],
  }],
};
function kur(oge: React.ReactNode, islemler: string[], muayeneler: EmrinMuayeneleriCevabi['muayeneler']): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', (adres: string | URL | Request) => {
    const yol = (typeof adres === 'string' ? adres : adres instanceof URL ? adres.pathname : adres.url).replace(/^\/api/, '');
    istekler.push(yol);
    if (yol === '/oturum') return Promise.resolve(json(200, { kullanici: { id: 1, ad: 'Deneme', islemler } }));
    if (yol === '/adimli-emirler/9/kaynakta-muayeneler') return Promise.resolve(json(200, { muayeneler }));
    if (yol === '/adimli-emirler/9/is-emirleri/91/muayene-belgeleri') return Promise.resolve(json(200, { zorunlu: [], eksik: [], belgeler: [] }));
    return Promise.resolve(json(404, { kod: 'BULUNAMADI', mesaj: yol }));
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{oge}</QueryClientProvider>);
  return istekler;
}
const bolum = <EmrinMuayeneleri emirId={9} cerceve={(icerik) => <section aria-label="Kaynağında muayene">{icerik}</section>} />;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5526 emrin muayeneleri', () => {
  it('karar, yapan, bekleyen ve belge bağlantısı görünür', async () => {
    kur(bolum, ['sayfa.adim-durumu'], [muayene]);
    expect(await screen.findByText('9 kabul, 1 ret')).toBeTruthy();
    expect(screen.getByText('01.12.2026, Deneme Kişi, Deneme Kuruluş')).toBeTruthy();
    expect(screen.getByText('3 adet muayene bekliyor.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Muayene raporu: rapor.pdf' }).getAttribute('href')).toBe(`/api/adimli-emirler/9/kaynakta-muayeneler/91/1/${OZET}/dosya`);
  });
  it('yetkisizde uç çağrılmaz, bölüm çizilmez; muayenesi olmayan emirde de çizilmez', async () => {
    const istekler = kur(bolum, ['sevkiyat.oku'], [muayene]);
    await waitFor(() => { expect(istekler).toContain('/oturum'); });
    expect(istekler).not.toContain('/adimli-emirler/9/kaynakta-muayeneler');
    cleanup();
    const ikinci = kur(bolum, ['sayfa.adim-durumu'], []);
    await waitFor(() => { expect(ikinci).toContain('/adimli-emirler/9/kaynakta-muayeneler'); });
    expect(screen.queryByLabelText('Kaynağında muayene')).toBeNull();
  });
  it('adımın açılımı: tanımlı muayenede kararlar, eski düzende yüklenen belgeler', async () => {
    kur(<AdimMuayenesi emirId={9} isEmriId={91} opNo={30} bitti={false} />, ['sayfa.adim-durumu'], [muayene]);
    expect(await screen.findByLabelText('OP 30 muayene kararları')).toBeTruthy();
    cleanup();
    kur(<AdimMuayenesi emirId={9} isEmriId={91} opNo={30} bitti={false} />, ['sayfa.adim-durumu'], []);
    expect(await screen.findByLabelText('OP 30 muayene belgeleri')).toBeTruthy();
  });
});
