import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { tanitimKonulari, type TanitimKonusu } from '../../ortak/rota/tanitim.ts';
import { rotalar } from './rotalar.tsx';
import { TANITIM_YOLU, Tanitim } from './Tanitim.tsx';
import { ustEylemler } from './ust-eylem.tsx';

afterEach(() => { cleanup(); });

const KONULAR: readonly TanitimKonusu[] = [
  { anahtar: 'bir', sira: 1, baslik: 'Birinci', alt: 'Deneme', simge: 'play', islem: 'deneme.oku', icerik: () => <p>birinci içerik</p> },
  { anahtar: 'iki', sira: 2, baslik: 'İkinci', alt: 'Deneme', simge: 'gantt', islem: 'deneme.oku', icerik: () => <p>ikinci içerik</p> },
  { anahtar: 'kapali', sira: 0, baslik: 'Açılmayan', alt: 'Deneme', simge: 'gantt', islem: 'deneme.yaz', icerik: () => <p>açılmayan içerik</p> },
];

function Adres() {
  const k = useLocation();
  return <output data-testid="adres">{`${k.pathname}${k.search}`}</output>;
}
const ciz = (adres: string, konular: readonly TanitimKonusu[] = KONULAR) => {
  const istemci = new QueryClient();
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme Kişi', islemler: ['deneme.oku'] });
  return render(
    <QueryClientProvider client={istemci}><MemoryRouter initialEntries={[adres]}><Routes><Route path="/profil/tanitim" element={<><Tanitim konular={konular} /><Adres /></>} /></Routes></MemoryRouter></QueryClientProvider>,
  );
};

describe('Tanıtım sayfası (3536)', () => {
  it('Profilim altındadır: ayrı sayfa yetkisi yoktur; Hesap menüsünde Tanıtım maddesi vardır', () => {
    expect(TANITIM_YOLU.startsWith('/profil/')).toBe(true);
    expect(rotalar.some((r) => r.yol === TANITIM_YOLU && r.ekran === Tanitim)).toBe(true);
    expect(SAYFALAR.some((s) => (s.yol as string) === '/tanitim')).toBe(false);
    expect(ustEylemler.find((e) => e.anahtar === 'tanitim')).toMatchObject({ islem: 'oturum', yer: 'hesap', hesapMaddesi: { baslik: 'Tanıtım' } });
  });

  it('adresteki konu açılır; bilinmeyen konu ilk konuya düşer; seçim adrese yazılır', () => {
    ciz('/profil/tanitim?konu=iki');
    expect(screen.getByRole('heading', { level: 1, name: 'Tanıtım' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'İkinci tanıtımı' }).textContent).toBe('ikinci içerik');
    cleanup();
    ciz('/profil/tanitim?konu=yok');
    const liste = screen.getByRole('navigation', { name: 'Tanıtım konuları' });
    expect(within(liste).getByRole('button', { name: /Birinci/ }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(liste).getByRole('button', { name: /İkinci/ }));
    expect(screen.getByTestId('adres').textContent).toBe('/profil/tanitim?konu=iki');
    expect(screen.getByRole('article', { name: 'İkinci tanıtımı' })).toBeTruthy();
    expect(within(liste).getByRole('button', { name: /Birinci/ }).hasAttribute('aria-current')).toBe(false);
  });

  it('PRF-4: açabildiği hiçbir ekranın konusu yoksa Hesap menüsünde Tanıtım çizilmez', () => {
    const Madde = ustEylemler.find((e) => e.anahtar === 'tanitim')!.dugme;
    const madde = (islemler: string[]) => {
      const istemci = new QueryClient();
      istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme Kişi', islemler });
      render(<QueryClientProvider client={istemci}><MemoryRouter><Madde /></MemoryRouter></QueryClientProvider>);
      return screen.queryByRole('button', { name: 'Tanıtım' });
    };
    expect(madde([])).toBeNull();
    cleanup();
    expect(madde(tanitimKonulari.map((k) => k.islem))).toBeTruthy();
  });

  it('PRF-4: açamadığı ekranın konusu listede yoktur, adresle de açılmaz; hiç konu yoksa boş durum yazar', () => {
    ciz('/profil/tanitim?konu=kapali');
    expect(screen.queryByText('Açılmayan')).toBeNull();
    expect(screen.getByRole('article', { name: 'Birinci tanıtımı' })).toBeTruthy();
    cleanup();
    ciz('/profil/tanitim', []);
    expect(screen.getByText('Size açık ekranların tanıtımı henüz yok.')).toBeTruthy();
  });
});
