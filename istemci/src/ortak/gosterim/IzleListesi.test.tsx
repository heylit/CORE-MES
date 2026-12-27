import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IzleListesi } from './IzleListesi.tsx';
import type { GosterimTanimi } from './tanim.ts';

const tanim = (ad: string): GosterimTanimi => ({
  ad, yol: '/stok', islemler: [], baslik: `ORN ${ad}`, bitis: '', hazir: [],
  bolumler: ['Birinci', 'İkinci'].map((b) => ({ baslik: `${b} ${ad}`, adimlar: [{ metin: 'ORN adım', hedef: { secici: 'main' } }] })),
} as unknown as GosterimTanimi);

describe('izleyerek öğren listesi (5372)', () => {
  it('bölümler kapalı başlar; biri açılınca öteki kapalı kalır, bölüme basınca oradan başlar', () => {
    const sec = vi.fn();
    const [a, b] = [tanim('bir'), tanim('iki')];
    render(<IzleListesi gosterimler={[a, b]} sec={sec} />);
    const bolge = within(screen.getByRole('region', { name: 'İzleyerek öğren' }));
    expect(bolge.getAllByRole('button', { name: /Baştan sona/ })).toHaveLength(2);
    expect(bolge.queryAllByRole('listitem')).toHaveLength(0);

    const ac = bolge.getByRole('button', { name: 'Bölümler: ORN iki' });
    fireEvent.click(ac);
    expect(ac.getAttribute('aria-expanded')).toBe('true');
    expect(bolge.getAllByRole('listitem').map((x) => within(x).getByRole('button').textContent)).toEqual([expect.stringContaining('Birinci iki'), expect.stringContaining('İkinci iki')]);
    fireEvent.click(bolge.getByRole('button', { name: /İkinci iki/ }));
    expect(sec).toHaveBeenLastCalledWith(b, 1);
    fireEvent.click(bolge.getByRole('button', { name: /ORN bir.*Baştan sona/ }));
    expect(sec).toHaveBeenLastCalledWith(a, 0);
    fireEvent.click(ac);
    expect(bolge.queryAllByRole('listitem')).toHaveLength(0);
  });
});
