import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { islenenMalzemeBlogu } from '../merkez/kalem-bagi.ts';
import { ParcaHali } from './ParcaHali.tsx';

const HAL: FasonParcaHali = { adim: { opNo: 20, ad: 'Kaplama' }, gectigi: [{ opNo: 10, ad: 'Torna' }], cikti: true, durum: 'firmada', adet: 9 };

describe('5455 hizmete giden parçanın statüsü ve durumu', () => {
  afterEach(cleanup);
  it('statü rozeti ve durum yazar; bağsız kalemde hiçbir şey yazmaz', () => {
    const { container, rerender } = render(<ParcaHali h={HAL} />);
    expect(container.textContent).toBe('OP 10 ✓ Torna bittiFirmada 9 adet');
    rerender(<ParcaHali h={HAL} durumsuz />);
    expect(container.textContent).toBe('OP 10 ✓ Torna bitti');
    rerender(<ParcaHali h={{ ...HAL, gectigi: [] }} />);
    expect(container.textContent).toBe('Operasyon görmediFirmada 9 adet');
    rerender(<ParcaHali h={undefined} />);
    expect(container.textContent).toBe('');
  });
});
