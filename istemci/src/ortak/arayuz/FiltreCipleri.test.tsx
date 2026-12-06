import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FiltreCipleri } from './FiltreCipleri.tsx';

afterEach(cleanup);

describe('FiltreCipleri', () => {
  it('adlı grup içinde tek seçili çip verir; basılan çipin değeriyle sec çağrılır', () => {
    const secilen: string[] = [];
    render(<FiltreCipleri etiket="Görünüm" secili="acik" sec={(d) => { secilen.push(d); }}
      secenekler={[{ deger: 'acik', baslik: 'Açık' }, { deger: 'kapali', baslik: 'Kapalı' }]} />);
    const grup = screen.getByRole('group', { name: 'Görünüm' });
    expect(within(grup).getByRole('button', { name: 'Açık' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(grup).getByRole('button', { name: 'Kapalı' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(grup).getByRole('button', { name: 'Kapalı' }));
    expect(secilen).toEqual(['kapali']);
  });
});
