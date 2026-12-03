import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { LogoKartAnlikCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import type { LogoKartBolumuCevabi } from '#paylasilan/sozlesme/logo.ts';
import { json, sunucuKur, yeniIstemci, OKUYAN } from '../test-ortak.tsx';
import { LogoBolumu } from './LogoBolumu.tsx';

// 4172-7: "Logo'dan şimdi oku" birimleri ve ambar stoğunu anlık okur. Kodlar uydurmadır (ORN-).
const KOD = 'ORN-HM-0042';
const YOL = `/logo/malzeme-karti/${KOD}`;
const DURUM = '/logo/malzeme-anlik/durum';
const AYNA: LogoKartBolumuCevabi = {
  parcalar: { stok: true, hareket: false, fiyat: false }, logoKodu: KOD,
  stok: {
    sonOkuma: '2026-11-13T10:00:00.000Z',
    ambarlar: [{ ambarNo: 0, ambarAdi: 'ORN merkez', logo: '412.5', depo: { kod: 'ANA', ad: 'ORN ana depo' }, core: '405', fark: '7.5' }],
    eslenen: { logo: '412.5', core: '405', fark: '7.5' }, eslenmemis: null,
  },
};
const ANLIK: LogoKartAnlikCevabi = {
  durum: 'tamam', ileti: null,
  birimler: [{ kod: 'ADET', ad: 'ORN adet', ana: true, carpan1: '1', carpan2: '1' }, { kod: 'KOLI', ad: null, ana: false, carpan1: '1', carpan2: '12' }],
  stok: {
    sonOkuma: '2026-12-03T09:00:00.000Z',
    ambarlar: [{ ambarNo: 0, ambarAdi: 'ORN merkez', logo: '420', depo: { kod: 'ANA', ad: 'ORN ana depo' }, core: '405', fark: '15' }],
    eslenen: { logo: '420', core: '405', fark: '15' }, eslenmemis: null,
  },
};

function ac(yollar: Parameters<typeof sunucuKur>[1]) {
  const istekler = sunucuKur(OKUYAN, yollar);
  render(<QueryClientProvider client={yeniIstemci()}><LogoBolumu kod={KOD} birim="adet" /></QueryClientProvider>);
  return istekler;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Malzeme kartında Logo\'dan anlık birim ve stok (4172-7)', () => {
  it('anahtar kapalıyken düğme yok; kartı açmak Logo\'ya anlık istek atmaz', async () => {
    const istekler = ac({ [`GET ${YOL}`]: () => json(200, AYNA), [`GET ${DURUM}`]: () => json(200, { acik: false }) });
    expect(await screen.findByText('Eşlenen ambarlar')).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol === DURUM)).toBe(true));
    expect(screen.queryByRole('button', { name: /Logo'dan şimdi oku/ })).toBeNull();
    expect(istekler.some((i) => i.yol.endsWith('/anlik'))).toBe(false);
  });

  it('açıkken ayna gösterilir; "Logo\'dan şimdi oku" anlık stoğu ve birimleri getirir', async () => {
    const istekler = ac({ [`GET ${YOL}`]: () => json(200, AYNA), [`GET ${DURUM}`]: () => json(200, { acik: true }), [`GET ${YOL}/anlik`]: () => json(200, ANLIK) });
    const dugme = await screen.findByRole('button', { name: /Logo'dan şimdi oku/ });
    expect(screen.getAllByText('+7,5').length).toBeGreaterThan(0);
    expect(istekler.some((i) => i.yol.endsWith('/anlik'))).toBe(false);
    fireEvent.click(dugme);
    expect(await screen.findByText(/Logo'dan şimdi okundu/)).toBeTruthy();
    expect(screen.getAllByText('+15').length).toBeGreaterThan(0);
    expect(screen.getByText('ana birim')).toBeTruthy();
    expect(screen.getByText(/1 KOLI = 12 ADET/)).toBeTruthy();
  });

  it('Logo\'da kart yoksa ileti; köprü hatasında yeniden dene', async () => {
    let n = 0;
    ac({
      [`GET ${YOL}`]: () => json(200, AYNA), [`GET ${DURUM}`]: () => json(200, { acik: true }),
      [`GET ${YOL}/anlik`]: () => json(200, (n += 1) === 1 ? { durum: 'kart-yok', ileti: 'Bu kart Logo\'da bulunamadı.', birimler: [], stok: null } : ANLIK),
    });
    fireEvent.click(await screen.findByRole('button', { name: /Logo'dan şimdi oku/ }));
    expect(await screen.findByText('Bu kart Logo\'da bulunamadı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yeniden dene/ }));
    expect(await screen.findByText('ana birim')).toBeTruthy();
  });
});
