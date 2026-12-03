import { useState } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { KatmanPaneli } from './KatmanPaneli.tsx';
import { gorunumBaslat, type KatmanOzeti } from './isaret/katmanlar.ts';

const KATMANLAR: KatmanOzeti[] = [
  { anahtar: 'balon', ad: 'Kalite · Ölçü balonları', alt: '12 balon', renk: 'done', tur: 'isaret', duzenler: false },
  { anahtar: 'ortu', ad: 'Satın alma · Dış üretim örtüsü', alt: '2 öğe', renk: 'hold', tur: 'ortu', duzenler: true },
];

function Sarmal() {
  const [g, gYaz] = useState(gorunumBaslat());
  return <KatmanPaneli kokAdi="Kök · Rev C" katmanlar={KATMANLAR} gorunum={g} degisti={gYaz} />;
}

afterEach(cleanup);

describe('KatmanPaneli (4184)', () => {
  test('göz düğmesi katmanı gizler; Tümü kipi seçimden çıkar', () => {
    render(<Sarmal />);
    const goz = screen.getByRole('button', { name: 'Kalite · Ölçü balonları gizle' });
    expect(goz.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(goz);
    expect(screen.getByRole('button', { name: 'Kalite · Ölçü balonları göster' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Tümü' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Seçtiklerim' }).getAttribute('aria-pressed')).toBe('true');
  });
  test('Yalnız bu öteki katmanları kapatır; Yalnız kök hepsini kapatır', () => {
    render(<Sarmal />);
    fireEvent.click(screen.getByRole('button', { name: 'Yalnız Satın alma · Dış üretim örtüsü' }));
    expect(screen.getByRole('button', { name: 'Kalite · Ölçü balonları göster' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Satın alma · Dış üretim örtüsü gizle' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yalnız kök' }));
    expect(screen.getByRole('button', { name: 'Satın alma · Dış üretim örtüsü göster' })).toBeTruthy();
  });
  test('örtü katmanı türüyle yazılır; kök satırı kilitlidir', () => {
    render(<Sarmal />);
    expect(screen.getByText(/Örtü · 2 öğe/)).toBeTruthy();
    expect(screen.getByTitle('Kök her zaman görünür')).toBeTruthy();
  });
});
