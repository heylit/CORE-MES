import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { OkutSecici, type OkutSecenegi } from './OkutSecici.tsx';

afterEach(cleanup);

const YERLER: OkutSecenegi[] = [
  { deger: 'i:1', grup: 'İstasyon', baslik: 'Torna 1', alt: 'T1' },
  { deger: 'i:2', grup: 'İstasyon', baslik: 'Freze 2', alt: 'F2' },
  { deger: 'k:5', grup: 'Depo', baslik: 'Mal kabul', alt: 'KABUL' },
];

function Kap({ secenekler, ilk = '', sec = () => {} }: { secenekler: OkutSecenegi[]; ilk?: string; sec?: (d: string) => void }) {
  const [deger, setDeger] = useState(ilk);
  return <OkutSecici etiket="Nereye" bos="Hedef seçin" secenekler={secenekler} deger={deger} sec={(d) => { setDeger(d); sec(d); }} ipucu="Rotada sonraki: Torna 1" />;
}

describe('OkutSecici (4593)', () => {
  it('kapalıyken seçili yeri büyük düğmede gösterir; dokununca gruplu iki satırlı liste açılır, seçim listeyi kapatır', () => {
    const sec = vi.fn();
    render(<Kap secenekler={YERLER} sec={sec} />);
    const dugme = screen.getByRole('button', { name: 'Nereye: Hedef seçin' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Rotada sonraki: Torna 1')).toBeTruthy();
    fireEvent.click(dugme);
    const liste = screen.getByRole('group', { name: 'Nereye' });
    expect(within(liste).getAllByRole('heading').map((h) => h.textContent)).toEqual(['İstasyon', 'Depo']);
    // Az seçenekte arama kutusu çıkmaz: satırlar doğrudan dokunulur.
    expect(within(liste).queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('Rotada sonraki: Torna 1')).toBeNull();
    fireEvent.click(within(liste).getByRole('button', { name: /Mal kabul/ }));
    expect(sec).toHaveBeenCalledWith('k:5');
    expect(screen.queryByRole('group', { name: 'Nereye' })).toBeNull();
    const secili = screen.getByRole('button', { name: 'Nereye: Mal kabul' });
    expect(secili.textContent).toMatch(/Depo · KABUL/);
    fireEvent.click(secili);
    expect(within(screen.getByRole('group', { name: 'Nereye' })).getByRole('button', { name: /Mal kabul/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('altıdan çok seçenekte arama çıkar; ad, kod ve grup aranır, ı ile i eş sayılır; eşleşme yoksa söylenir', () => {
    const cok: OkutSecenegi[] = Array.from({ length: 8 }, (_, n) => ({ deger: `i:${n}`, grup: 'İstasyon', baslik: `Tezgah ${n}`, alt: `TZ${n}` }));
    cok.push({ deger: 'a:1', grup: 'Ara alan', baslik: 'Yıkama', alt: 'YIK' });
    render(<Kap secenekler={cok} />);
    fireEvent.click(screen.getByRole('button', { name: /^Nereye:/ }));
    const ara = screen.getByRole('searchbox', { name: 'Ara' });
    fireEvent.change(ara, { target: { value: 'tz3' } });
    expect(within(screen.getByRole('group', { name: 'Nereye' })).getAllByRole('button').map((b) => b.querySelector('strong')?.textContent)).toEqual(['Tezgah 3']);
    fireEvent.change(ara, { target: { value: 'yikama' } });
    expect(within(screen.getByRole('group', { name: 'Nereye' })).getByRole('button', { name: /Yıkama/ })).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'ara alan' } });
    expect(within(screen.getByRole('group', { name: 'Nereye' })).getAllByRole('button')).toHaveLength(1);
    fireEvent.change(ara, { target: { value: 'yok-boyle' } });
    expect(screen.getByText('Eşleşen yok.')).toBeTruthy();
  });

  it('listede olmayan değer seçili sayılmaz; boş yazı görünür', () => {
    render(<Kap secenekler={YERLER} ilk="i:99" />);
    expect(screen.getByRole('button', { name: 'Nereye: Hedef seçin' })).toBeTruthy();
  });
});
