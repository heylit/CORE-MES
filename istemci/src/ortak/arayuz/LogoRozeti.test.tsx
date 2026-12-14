import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LogoRozeti, LogoRozetHucresi } from './LogoRozeti.tsx';

afterEach(cleanup);

describe('LogoRozeti (3344)', () => {
  it('kayıt yoksa listede "—" ve "gönderilmez" açıklaması, başlıkta hiçbir şey', () => {
    const { container } = render(<><LogoRozeti bilgi={null} /><span data-testid="b"><LogoRozeti bilgi={null} baslik /></span></>);
    expect(screen.getByLabelText('Logo\'ya gönderilmez').textContent).toBe('—');
    expect(screen.getByTestId('b').textContent).toBe('');
    expect(container.querySelectorAll('.tc-logo-rozet')).toHaveLength(0);
  });

  it('başlıkta "Logo: " öneki, Logo\'da durumunda kayıt no ipucu; hata "Okunamadı"', () => {
    render(<>
      <LogoRozeti bilgi={{ id: 1, durum: 'sirada', kayitNo: null, neden: null, elle: false }} baslik />
      <LogoRozeti bilgi={{ id: 2, durum: 'logoda', kayitNo: '77', neden: null, elle: false }} baslik />
      <LogoRozeti bilgi={{ id: 3, durum: 'durdu', kayitNo: null, neden: 'x', elle: false }} hata />
    </>);
    expect(screen.getByText('Logo: Sırada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Logo'da\. .*ayrıntı/ }));
    expect(screen.getByRole('dialog', { name: 'Logo durumu' }).textContent).toContain('Logo kayıt 77');
    expect(screen.getByText('Okunamadı')).toBeTruthy();
  });

  it('Logo\'da olmayan rozetin ipucu nedendir', () => {
    render(<LogoRozeti bilgi={{ id: 4, durum: 'yeniden-denenecek', kayitNo: null, neden: 'Yardımcıya ulaşılamadı', elle: false }} />);
    expect(screen.queryByText('Yardımcıya ulaşılamadı')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Yeniden denenecek\. .*ayrıntı/ }));
    expect(screen.getByRole('dialog', { name: 'Logo durumu' }).textContent).toContain('Yardımcıya ulaşılamadı');
  });

  it('4468: hücrede yalnız rozet; neden rozete basınca açılır, hata varken yazmaz', () => {
    render(<LogoRozetHucresi bilgi={{ id: 1, durum: 'kart-bekliyor', kayitNo: null, neden: 'Malzeme kartı Logo\'da yok', elle: false }} hata={false} />);
    expect(screen.getByText('Kart bekliyor')).toBeTruthy();
    expect(screen.queryByText('Malzeme kartı Logo\'da yok')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Kart bekliyor\. .*ayrıntı/ }));
    expect(screen.getByText('Malzeme kartı Logo\'da yok')).toBeTruthy();
    cleanup();
    render(<LogoRozetHucresi bilgi={{ id: 1, durum: 'durdu', kayitNo: null, neden: 'gizli', elle: false }} hata />);
    expect(screen.queryByText('gizli')).toBeNull();
  });
  it('4153: işaretli teklif "Logo\'ya gönderilmeyecek" der (başlıkta da önek yok), ipucu nedendir', () => {
    render(<>
      <LogoRozeti bilgi={{ id: 5, durum: 'gonderilmeyecek', kayitNo: null, neden: 'ORN neden', elle: false }} />
      <span data-testid="b"><LogoRozeti bilgi={{ id: 6, durum: 'gonderilmeyecek', kayitNo: null, neden: null, elle: false }} baslik /></span>
    </>);
    fireEvent.click(screen.getByRole('button', { name: /^Logo'ya gönderilmeyecek\. .*ayrıntı/ }));
    expect(screen.getByRole('dialog', { name: 'Logo durumu' }).textContent).toContain('ORN neden');
    expect(screen.getByTestId('b').textContent).toBe('Logo\'ya gönderilmeyecek');
  });
});
