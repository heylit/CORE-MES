import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TmiAdim } from '../veri/depo.ts';
import { TalimatListesi, type Talimatlar } from './Talimatlar.tsx';

// 4633 a: terminalde madde altında küçük resimler; dokununca tam ekran. Veriler uydurmadır (ORN-).
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const OZET = (h: string) => h.repeat(64);
const L: TmiAdim[] = [
  { id: 11, sira: 1, ad: 'ORN aparatı bağla', aciklama: 'Pimleri yerine oturt.', tamam: false, asama: 'hazirlik' },
  { id: 12, sira: 2, ad: 'Sıfırı probla', aciklama: null, tamam: false, asama: 'hazirlik' },
];
const t: Talimatlar = { liste: L, hata: null, isaretle: () => undefined, geriAl: () => undefined };

function sunucu(cevap: () => Response) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    // Montaj sahnesi ayrı uçtan okunur; bu testte sahne yok.
    if (adres.endsWith('/sahne')) return json(200, { sahne: null });
    istekler.push(adres);
    return cevap();
  }));
  return istekler;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('terminalde talimat resim ve videosu (4633)', () => {
  it('işin medyası maddesinin altında küçük resim olarak görünür; dokununca tam ekran açılır, Sonraki videoya geçer', async () => {
    const istekler = sunucu(() => json(200, { adimlar: [{ adimId: 11, medya: [
      { ozet: OZET('a'), ad: 'ORN-aparat.png', tur: 'resim' }, { ozet: OZET('b'), ad: 'ORN-baglama.mp4', tur: 'video' },
    ] }] }));
    render(<TalimatListesi t={t} durum="setup" kapali={false} adimlar={undefined} isEmriId={77} />);
    const serit = await screen.findByRole('list', { name: 'ORN aparatı bağla · resim ve video' });
    expect(istekler).toEqual(['/api/arkon/is-emirleri/77/talimat-medyasi']);
    expect(screen.queryByRole('list', { name: 'Sıfırı probla · resim ve video' })).toBeNull();
    const kucuk = within(serit).getByRole('button', { name: 'Resim 1: ORN-aparat.png · büyüt' });
    expect(kucuk.querySelector('img')?.getAttribute('src')).toBe(`/api/arkon/is-emirleri/77/talimat-medyasi/${OZET('a')}`);
    expect(within(serit).getByRole('button', { name: 'Video 2: ORN-baglama.mp4 · büyüt' }).querySelector('img')).toBeNull();
    // Küçük resme dokunmak maddeyi işaretlemez.
    fireEvent.click(kucuk);
    const pencere = await screen.findByRole('dialog', { name: 'ORN aparatı bağla · 1 / 2' });
    expect(within(pencere).getByRole('img', { name: 'ORN-aparat.png' })).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Önceki' })).toHaveProperty('disabled', true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonraki' }));
    const video = (await screen.findByRole('dialog', { name: 'ORN aparatı bağla · 2 / 2' })).querySelector('video');
    expect(video?.getAttribute('src')).toBe(`/api/arkon/is-emirleri/77/talimat-medyasi/${OZET('b')}`);
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Kapat' }).find((d) => d.textContent === 'Kapat')!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('medya okunamazsa maddeler yazıyla kalır ve tek satır uyarı çıkar; kapalı listede istek atılmaz', async () => {
    const istekler = sunucu(() => json(500, { kod: 'SUNUCU', mesaj: 'x' }));
    const { rerender } = render(<TalimatListesi t={t} durum="setup" kapali={false} adimlar={undefined} isEmriId={77} />);
    expect(await screen.findByText('Talimat resimleri alınamadı; maddeler yazıyla gösteriliyor.')).toBeTruthy();
    expect(screen.getByText('Pimleri yerine oturt.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: /resim ve video/ })).toBeNull();
    istekler.length = 0;
    rerender(<TalimatListesi t={{ ...t, liste: null }} durum="setup" kapali={false} adimlar={undefined} isEmriId={78} />);
    expect(istekler).toEqual([]);
  });
});
