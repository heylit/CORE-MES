import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AramaKutusu, type AramaSecenegi } from './AramaKutusu.tsx';

// 4606: kartlı kalemde tanım düzeltilip Enter'a basılınca listenin ilk kartı seçili kartın yerine geçmez. Enter yalnız okla gelineni
// ya da kodu yazılanla aynı olanı seçer (tek seçenek bir önceki aramanın sonucu olabilir); liste açıkken Enter formu da göndermez.
const IKI: readonly AramaSecenegi[] = [{ anahtar: '1', kod: 'ORN-001', ad: 'ORN mil' }, { anahtar: '2', kod: 'ORN-002', ad: 'ORN flanş' }];

function Kutu({ secenekler, gonderildi }: { secenekler: readonly AramaSecenegi[]; gonderildi?: () => void }) {
  const [metin, metinYaz] = useState('');
  const [secili, seciliYaz] = useState('yok');
  return (
    <form onSubmit={(o) => { o.preventDefault(); gonderildi?.(); }}>
      <AramaKutusu etiket="Kalem 1 tanım" metin={metin} yaz={metinYaz} secenekler={secenekler} sec={(s) => seciliYaz(s.ad)} />
      <output aria-label="Seçili">{secili}</output>
    </form>
  );
}
const kutu = () => screen.getByRole('combobox', { name: /Kalem 1 tanım/ });
const yaz = (m: string) => { fireEvent.focus(kutu()); fireEvent.change(kutu(), { target: { value: m } }); };

afterEach(cleanup);

describe('sipariş arama kutusu Enter (4606)', () => {
  it('birden çok sonuçta okla gelinmeden Enter kart seçmez, formu göndermez, listeyi kapatır', () => {
    let gonderim = 0;
    render(<Kutu secenekler={IKI} gonderildi={() => { gonderim += 1; }} />);
    yaz('ORN');
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true);
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('yok');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(gonderim).toBe(0);
  });

  it('okla gelinen seçenek Enter ile seçilir; ilk ok ilk seçeneği vurgular', () => {
    render(<Kutu secenekler={IKI} />);
    yaz('ORN');
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('ORN flanş');
  });

  it('fare üstündeyken Enter seçmez; tıklama seçer', () => {
    render(<Kutu secenekler={IKI} />);
    yaz('ORN');
    const ikinci = screen.getAllByRole('option')[1];
    if (ikinci === undefined) throw new Error('seçenek yok');
    fireEvent.mouseEnter(ikinci);
    expect(ikinci.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('yok');
    yaz('ORN');
    const yeni = screen.getAllByRole('option')[1];
    if (yeni === undefined) throw new Error('seçenek yok');
    fireEvent.click(yeni);
    expect(screen.getByLabelText('Seçili').textContent).toBe('ORN flanş');
  });

  it('kodu birebir yazılan seçenek Enter ile seçilir; tek seçenek kendiliğinden seçilmez', () => {
    render(<Kutu secenekler={IKI} />);
    yaz('orn-002');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('ORN flanş');
    cleanup();
    render(<Kutu secenekler={IKI.slice(0, 1)} />);
    yaz('ORN');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('yok');
  });

  it('liste yeni sonuçla değişince eski ok vurgusu yeni listede kart seçmez', () => {
    const { rerender } = render(<Kutu secenekler={IKI} />);
    yaz('ORN');
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    rerender(<Kutu secenekler={[{ anahtar: '3', kod: 'ORN-003', ad: 'ORN burç' }, { anahtar: '4', kod: 'ORN-004', ad: 'ORN pim' }]} />);
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByLabelText('Seçili').textContent).toBe('yok');
  });
});
