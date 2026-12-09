import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HaftaCevabi, HaftaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { gunKaydir } from './bicim.ts';
import { HaftaPanosu, haftaAdi, haftaBasi } from './HaftaPanosu.tsx';
import { kisaTarih } from './tum-isler.ts';

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const oge = (gun: string, o: Partial<HaftaOgesi> = {}): HaftaOgesi => ({
  anahtar: `${gun}:${o.yon ?? 'gidis'}:${o.durum ?? 'planda'}`, kalemId: 1, isId: 1, gun, yon: 'gidis', kaynak: null, durum: 'planda', tasima: 'biz',
  firmaAd: 'ORN Firma', parca: 'ORN-P1', adet: '5', birim: 'adet', belge: null, istenenTarih: null, gecikti: false, ...o,
});
// Sunucu haftayı istenen pazartesiden kurar; bugün haftanın çarşambasıdır (ekran saatinden bağımsız).
function hafta(bas: string, ogeler: (b: string) => HaftaOgesi[]): HaftaCevabi {
  return {
    baslangic: bas, bugun: gunKaydir(bas, 2),
    gunler: Array.from({ length: 7 }, (_, i) => ({ tarih: gunKaydir(bas, i), plan: i === 1 ? 'onayli' : i === 2 ? 'taslak' : 'yok', aracSayisi: i === 1 ? 2 : 0 })),
    ogeler: ogeler(bas),
  };
}
function sunucuKur(ogeler: (b: string) => HaftaOgesi[], durum = 200) {
  const istenen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const u = new URL(adres, 'http://x');
    if (u.pathname !== '/api/sevkiyat/hafta') return json({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404);
    const bas = u.searchParams.get('baslangic')!;
    istenen.push(bas);
    return durum === 200 ? json(hafta(bas, ogeler)) : json({ kod: 'HATA', mesaj: 'Sunucu hatası' }, durum);
  }));
  return istenen;
}
function ac() {
  const gunuAc = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><HaftaPanosu gunuAc={gunuAc} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return gunuAc;
}
const sutunlar = () => within(screen.getByRole('list')).getAllByRole('listitem');
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('haftaBasi ve haftaAdi', () => {
  it('haftanın pazartesisi; ay içi ve ay aşan hafta adı', () => {
    expect(haftaBasi('2026-12-09')).toBe('2026-12-07');
    expect(haftaBasi('2026-12-13')).toBe('2026-12-07');
    expect(haftaBasi('2026-12-07')).toBe('2026-12-07');
    expect(haftaAdi('2026-12-07')).toBe('7–13 Aralık 2026');
    expect(haftaAdi('2026-12-28')).toBe('28 Aralık – 3 Ocak 2027');
  });
});

describe('HaftaPanosu', () => {
  it('yedi gün sütunu; başlıkta Gidecek/Gelecek sayısı, plan durumu ve Bugün', async () => {
    const istenen = sunucuKur((b) => [
      oge(gunKaydir(b, 2)), oge(gunKaydir(b, 2), { yon: 'gelis' }), oge(gunKaydir(b, 2), { yon: 'gelis', durum: 'yolda' }),
      oge(gunKaydir(b, 4), { durum: 'plana-alinacak' }), oge(gunKaydir(b, 0), { gecikti: true }),
    ]);
    ac();
    await waitFor(() => expect(within(sutunlar()[2]!).getByTitle('Gelecek').textContent).toBe('2'));
    const bas = istenen[0]!;
    expect(sutunlar()).toHaveLength(7);
    const car = within(sutunlar()[2]!);
    expect(car.getByTitle('Gidecek').textContent).toBe('1');
    expect(car.getByText('Bugün')).toBeTruthy();
    expect(car.getByText('Taslak')).toBeTruthy();
    expect(within(sutunlar()[1]!).getByText('Onaylı · 2 araç')).toBeTruthy();
    // Şerit ve gecikmiş gün sütununda sayılmaz; üstte toplam olarak görünür.
    expect(within(sutunlar()[4]!).getByText('İş yok')).toBeTruthy();
    expect(within(sutunlar()[0]!).getByText('İş yok')).toBeTruthy();
    expect(screen.getByText(/Plana alınacak/).textContent).toBe('Plana alınacak 1');
    expect(screen.getByText(/Gecikmiş/).textContent).toBe('Gecikmiş 1');
    expect(screen.getByText(haftaAdi(bas))).toBeTruthy();
  });

  it('gün başlığına basınca o günün planı açılır', async () => {
    const istenen = sunucuKur(() => []);
    const gunuAc = ac();
    await waitFor(() => expect(within(sutunlar()[0]!).queryByText('İş yok')).toBeTruthy());
    const bas = istenen[0]!;
    fireEvent.click(screen.getByRole('button', { name: `Per ${kisaTarih(gunKaydir(bas, 3))} günün planını aç` }));
    expect(gunuAc).toHaveBeenCalledWith(gunKaydir(bas, 3));
  });

  it('önceki ve sonraki hafta düğmesi bir hafta kaydırır; Bu hafta geri getirir', async () => {
    const istenen = sunucuKur(() => []);
    ac();
    await waitFor(() => expect(istenen).toHaveLength(1));
    const bas = istenen[0]!;
    expect((screen.getByRole('button', { name: 'Bu hafta' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki hafta' }));
    await screen.findByText(haftaAdi(gunKaydir(bas, 7)));
    expect(istenen).toContain(gunKaydir(bas, 7));
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    await waitFor(() => expect(istenen).toContain(gunKaydir(bas, -7)));
    fireEvent.click(screen.getByRole('button', { name: 'Bu hafta' }));
    await screen.findByText(haftaAdi(bas));
  });

  it('sunucu hatasında hata kutusu, gün sütunu yok', async () => {
    sunucuKur(() => [], 500);
    ac();
    expect(await screen.findByText(/Hafta yüklenemedi|Sunucu hatası/)).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
