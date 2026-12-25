import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LogodakiHal } from '#paylasilan/sozlesme/logo.ts';
import { LogoRozeti, LogoRozetHucresi, type LogoRozetBilgisi } from './LogoRozeti.tsx';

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
  it('4635: Logo\'daki hal "Logo\'da" yerine yazılır; fark, bekleyen satır ve son okuma ayrıntıda; okunmamışsa bilinmiyor', () => {
    const bilgi = { id: 7, durum: 'logoda', kayitNo: '77', neden: null, elle: false } as const;
    const { rerender } = render(<LogoRozeti bilgi={{ ...bilgi, logodaki: { hal: 'kapandi', oneri: 0, sevkEdilemez: 0, farkli: true, okuma: '2026-12-20T08:00:00Z' } }} baslik />);
    fireEvent.click(screen.getByRole('button', { name: /^Logo'da kapandı\. .*ayrıntı/ }));
    const metin = screen.getByRole('dialog', { name: 'Logo durumu' }).textContent;
    expect(metin).toContain('CORE\'daki durumdan farklı.');
    expect(metin).toContain('Son okuma 20.12 11:00');
    expect(metin).toContain('Logo kayıt 77');
    rerender(<LogoRozeti bilgi={{ ...bilgi, logodaki: { hal: 'kismi', oneri: 0, sevkEdilemez: 2, farkli: false, okuma: null } }} baslik />);
    expect(screen.getByRole('button', { name: /^Logo'da kısmi sevk/ })).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toContain('2 satır sevk edilemez.');
    expect(screen.getByRole('dialog').textContent).not.toContain('farklı');
    rerender(<LogoRozeti bilgi={{ ...bilgi, logodaki: null }} baslik />);
    expect(screen.getByRole('button', { name: /^Logo'da\. / })).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toContain('hali bilinmiyor');
  });
  it('4635: listede hal kısa adıyla, başlıkta tam adıyla; bekleyen halde onay işareti yok, biten halde var', () => {
    const bilgi = { id: 8, durum: 'logoda', kayitNo: '78', neden: null, elle: false } as const;
    const hal = (h: LogodakiHal, farkli = false) => ({ ...bilgi, logodaki: { hal: h, oneri: 0, sevkEdilemez: 0, farkli, okuma: null } });
    const hucre = (b: LogoRozetBilgisi) => {
      cleanup();
      const { container } = render(<LogoRozetHucresi bilgi={b} hata={false} />);
      const rozet = container.querySelector('.tc-rozet')!;
      return [rozet.textContent, rozet.querySelector('svg') !== null];
    };
    expect(hucre(hal('onay-bekliyor'))).toEqual(['Onay bekliyor', false]);
    expect(hucre(hal('sevk-edilemez'))).toEqual(['Sevk edilemez', false]);
    expect(hucre(hal('oneri'))).toEqual(['Öneri', false]);
    expect(hucre(hal('onay-bekliyor', true))).toEqual(['Onay bekliyor', true]);
    expect(hucre(hal('kapandi'))).toEqual(['Kapandı', true]);
    expect(hucre({ ...bilgi, logodaki: null })).toEqual(['Logo\'da', true]);
    cleanup();
    render(<LogoRozeti bilgi={hal('onay-bekliyor')} baslik />);
    expect(screen.getByText('Logo\'da onay bekliyor')).toBeTruthy();
  });
  it('5126: projesi Logo\'da bekleyen belge ayrıntıda yazar, bitmiş görünmez; kodu yazılamayan uyarır; notu olmayan değişmez', () => {
    const bilgi: LogoRozetBilgisi = { id: 9, durum: 'logoda', kayitNo: '79', neden: null, elle: false, logodaki: { hal: 'acik', oneri: 0, sevkEdilemez: 0, farkli: false, okuma: null } };
    const bak = (b: LogoRozetBilgisi) => {
      cleanup();
      const { container } = render(<LogoRozetHucresi bilgi={b} hata={false} />);
      const rozet = container.querySelector('.tc-rozet')!;
      const sonuc = [rozet.className, rozet.querySelector('svg') !== null];
      fireEvent.click(screen.getByRole('button', { name: /ayrıntı$/ }));
      return [...sonuc, screen.getByRole('dialog', { name: 'Logo durumu' }).textContent];
    };
    const [tamam, onayli, duz] = bak(bilgi);
    expect(onayli).toBe(true);
    const [bekleyen, isaret, metin] = bak({ ...bilgi, projeNotu: { metin: 'Projesi (ORN-1) Logo\'da henüz yok.', sorun: false } });
    expect(tamam).toContain('tamam');
    expect(bekleyen).toContain('bilgi');
    expect(isaret).toBe(false);
    expect(metin).toContain('Projesi (ORN-1) Logo\'da henüz yok.Logo kayıt 79');
    expect(duz).not.toContain('Projesi');
    const [uyari, unlem] = bak({ ...bilgi, projeNotu: { metin: 'ORN yazılamadı', sorun: true } });
    expect(uyari).toContain('uyari');
    expect(unlem).toBe(true);
    // Bekleyen not yalnız yeşili maviye çevirir: Logo'daki halin uyarısı ve grisi kaybolmaz.
    const bekler = { metin: 'ORN bekliyor', sorun: false };
    for (const [h, renk] of [['sevk-edilemez', 'uyari'], ['onaylanmadi', 'pasif'], ['onaylandi', 'bilgi']] as const) {
      expect(bak({ ...bilgi, logodaki: { ...bilgi.logodaki!, hal: h }, projeNotu: bekler })[0]).toContain(renk);
    }
  });
});
