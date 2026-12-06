import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AcilirBolum } from './AcilirBolum.tsx';

afterEach(cleanup);

describe('AcilirBolum', () => {
  it('kapalı başlar; başlığa basınca açılır, yeniden basınca kapanır', () => {
    const { container } = render(<AcilirBolum baslik="Teknik ayrıntılar"><p>ORN-icerik</p></AcilirBolum>);
    const bolum = container.querySelector('details')!;
    expect(bolum.open).toBe(false);
    fireEvent.click(screen.getByText('Teknik ayrıntılar'));
    expect(bolum.open).toBe(true);
    fireEvent.click(screen.getByText('Teknik ayrıntılar'));
    expect(bolum.open).toBe(false);
  });

  it('ilkAcik ile açık başlar; sayı başlıkta görünür', () => {
    const { container } = render(<AcilirBolum baslik="Kayıtlar" sayi={3} ilkAcik><p>ORN-icerik</p></AcilirBolum>);
    expect(container.querySelector('details')!.open).toBe(true);
    expect(container.querySelector('summary')?.textContent).toBe('Kayıtlar3');
  });
});
