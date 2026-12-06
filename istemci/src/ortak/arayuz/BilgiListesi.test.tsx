import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { BilgiListesi } from './BilgiListesi.tsx';

afterEach(cleanup);

describe('BilgiListesi', () => {
  it('her satırı etiket-değer çifti olarak dl içinde verir', () => {
    const { container } = render(<BilgiListesi satirlar={[['Görev', 'ORN Operatör'], ['Bölüm', 'ORN Talaşlı']]} />);
    expect(container.querySelector('dl.tc-bilgi')).not.toBeNull();
    expect([...container.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Görev', 'Bölüm']);
    expect([...container.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['ORN Operatör', 'ORN Talaşlı']);
  });

  it('değeri olmayan satırda etiketi tutar ve tire gösterir; 0 değerini olduğu gibi gösterir', () => {
    const { container } = render(<BilgiListesi satirlar={[['Yönetici', null], ['Kalan', 0], ['Adres', undefined]]} />);
    expect([...container.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['—', '0', '—']);
    expect(screen.getByText('Yönetici')).toBeTruthy();
  });
});
