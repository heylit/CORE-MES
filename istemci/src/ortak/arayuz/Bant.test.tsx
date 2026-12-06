import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Bant } from './Bant.tsx';

afterEach(cleanup);

describe('Bant', () => {
  it('ton rolü seçer: hata alert, diğerleri status; sabit açıklama note ile susar', () => {
    render(<><Bant ton="hata">Kaydedilemedi.</Bant><Bant ton="uyari">Ayar kapalı.</Bant><Bant rol="note">Sabit bilgi.</Bant></>);
    expect(screen.getByRole('alert').textContent).toContain('Kaydedilemedi.');
    expect(screen.getByRole('status').textContent).toContain('Ayar kapalı.');
    expect(screen.getByRole('note').textContent).toContain('Sabit bilgi.');
  });

  it('tonu sınıfla, başlığı ve eylemi metinle birlikte gösterir', () => {
    const { container } = render(<Bant ton="uyari" baslik="Dikkat" eylem={<a href="/x">Aç</a>}>Metin</Bant>);
    const bant = container.querySelector('.tc-bant');
    expect(bant?.classList.contains('tc-bant-uyari')).toBe(true);
    expect(screen.getByText('Dikkat').className).toBe('tc-bant-baslik');
    expect(screen.getByRole('link', { name: 'Aç' }).closest('.tc-bant-eylem')).not.toBeNull();
    expect(bant?.querySelector('.tc-simge')).not.toBeNull();
  });
});
