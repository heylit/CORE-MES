import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AramaKutusu } from './AramaKutusu.tsx';

afterEach(cleanup);

function Kutu({ ilk = '' }: { ilk?: string }) {
  const [deger, degistir] = useState(ilk);
  return <AramaKutusu etiket="Dosya ara" deger={deger} degistir={degistir} />;
}

describe('AramaKutusu', () => {
  it('boşken temizle düğmesi yok; yazınca çıkar, basınca kutu boşalır ve düğme kalkar', () => {
    render(<Kutu />);
    const kutu = screen.getByRole('searchbox', { name: 'Dosya ara' });
    expect(screen.queryByRole('button', { name: 'Aramayı temizle' })).toBeNull();
    fireEvent.change(kutu, { target: { value: 'ORN-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aramayı temizle' }));
    expect((kutu as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Aramayı temizle' })).toBeNull();
    expect(document.activeElement).toBe(kutu);
  });

  it('Esc doluyken yalnız kutuyu boşaltır ve üste geçmez; boşken üste geçer (pencere kapanabilsin)', () => {
    let usteGecen = 0;
    render(<div onKeyDown={(o) => { if (o.key === 'Escape') usteGecen += 1; }}><Kutu ilk="ORN-002" /></div>);
    const kutu = screen.getByRole('searchbox', { name: 'Dosya ara' });
    fireEvent.keyDown(kutu, { key: 'Escape' });
    expect((kutu as HTMLInputElement).value).toBe('');
    expect(usteGecen).toBe(0);
    fireEvent.keyDown(kutu, { key: 'Escape' });
    expect(usteGecen).toBe(1);
  });
});
