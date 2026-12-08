import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { rotalar } from './rotalar.tsx';

// 4287 a: Reçete ve Rota'nın kökü bölüm değildir. Ürün ve rotalar açılır, sorgu olduğu gibi gider; eski emir bağlantısı (`?kayit=`) ve
// eski açma bağlantısı (`?yeni=1`) Üretim Emirleri'ne gider. Yönlendirme veri okumaz: olmayan emir numarası emrin sayfasına gider.
afterEach(cleanup);

function Adres() {
  const yer = useLocation();
  return <p>Gidilen adres: {yer.pathname}{yer.search}</p>;
}

const kok = rotalar.find((r) => r.yol === '/recete-rota');

function ac(adres: string) {
  if (!kok) throw new Error('kök yönlendirmesi yok');
  const Kok = kok.ekran;
  render(
    <MemoryRouter initialEntries={[adres]}>
      <Routes>
        <Route path="/recete-rota" element={<Kok />} />
        <Route path="/recete-rota/schema" element={<Adres />} />
        <Route path="/uretim-emirleri/*" element={<Adres />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('4287 Reçete ve Rota kök adresi', () => {
  it.each([
    ['/recete-rota', '/recete-rota/schema'],
    ['/recete-rota?urun=13', '/recete-rota/schema?urun=13'],
    ['/recete-rota?kayit=61', '/uretim-emirleri/61'],
    ['/recete-rota?kayit=999', '/uretim-emirleri/999'],
    ['/recete-rota?kayit=abc', '/uretim-emirleri'],
    ['/recete-rota?kayit=0', '/uretim-emirleri'],
    ['/recete-rota?kayit=5&urun=13', '/uretim-emirleri/5'],
    ['/recete-rota?yeni=1', '/uretim-emirleri?yeni=1'],
  ])('%s -> %s', async (adres, hedef) => {
    ac(adres);
    expect(await screen.findByText(`Gidilen adres: ${hedef}`)).toBeTruthy();
  });
});
