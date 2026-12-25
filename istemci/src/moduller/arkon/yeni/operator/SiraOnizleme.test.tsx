import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { bosIs } from './kurallar.ts';
import { SiraOnizleme, YazilanIs } from './SiraOnizleme.tsx';
import type { Is } from './tipler.ts';

afterEach(() => { cleanup(); });

const ciz = (ek: Partial<Is>) => render(<SiraOnizleme is={{ ...bosIs({ l: 'Deneme' }), empty: false, no: 'UE-1', part: 'Deneme parça', op: 'Op 20', ...ek }} don={vi.fn()} gec={vi.fn()} sayac="2/2" />);

describe('Telefonda önizleme kartı', () => {
  it('CORE iş emrinde hedef 0 bilinen sayıdır, yazılır; hedefi girilmemiş yerel işte adet yazılmaz', () => {
    ciz({ target: 0, pkg: { id: 'tmi-ie-1', tmi: { emirId: 1, isEmriId: 1 } } as Is['pkg'] });
    expect(screen.getByText('0 adet')).toBeTruthy();
    cleanup();
    ciz({ target: 0 });
    expect(screen.queryByText(/ adet$/)).toBeNull();
  });
  it('parça adı yoksa emir no ad yerine geçer', () => {
    ciz({ part: '' });
    expect(screen.getByRole('region', { name: 'Önizleme: UE-1' })).toBeTruthy();
  });
});

describe('Önizlemede düğmelerin yazdığı iş', () => {
  const yaz = (ek: Partial<Is>, yazar = true) => {
    render(<YazilanIs is={{ ...bosIs({ l: 'Deneme' }), empty: false, no: 'UE-1', part: 'Deneme parça', op: 'Op 20', ...ek }} yazar={yazar} />);
    const [ad, ikincil] = [...screen.getByRole('note').children];
    return [ad!.textContent, ...(ikincil ? [[...ikincil.children].map((n) => n.textContent)] : [])];
  };
  it('parça adı, emir no ve operasyon yazar', () => {
    expect(yaz({})).toEqual(['Düğmeler bu işe yazar: Deneme parça', ['UE-1', 'Op 20']]);
  });
  it('kayıt yazan düğme yokken adımların işini söyler', () => {
    expect(yaz({}, false)[0]).toBe('Adımlar bu işin: Deneme parça');
  });
  it('parça adı yoksa emir no ad yerine bir kez yazar; operasyon da yoksa ikinci satır yok', () => {
    expect(yaz({ part: '' })).toEqual(['Düğmeler bu işe yazar: UE-1', ['Op 20']]);
    cleanup();
    expect(yaz({ part: '', op: '' })).toEqual(['Düğmeler bu işe yazar: UE-1']);
  });
});
