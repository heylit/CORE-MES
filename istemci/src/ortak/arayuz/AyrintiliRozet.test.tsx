import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AyrintiliRozet } from './AyrintiliRozet.tsx';
import { kisaNeden, tekCumleMi } from './kisa-neden.ts';

afterEach(cleanup);

describe('AyrintiliRozet (4468)', () => {
  it('ayrıntı yoksa düz rozet; varsa uzun metin ekranda yok, rozete basınca açılır, Esc ile kapanır', () => {
    render(<><AyrintiliRozet ton="tamam" metin="Logo'da" baslik="Logo durumu" /><AyrintiliRozet ton="hata" metin="Logo: lisansı dolu" baslik="Logo durumu" ayrinti="ORN uzun hata metni" /></>);
    expect(screen.queryByRole('button', { name: /Logo'da/ })).toBeNull();
    expect(screen.queryByText('ORN uzun hata metni')).toBeNull();
    const dugme = screen.getByRole('button', { name: 'Logo: lisansı dolu. Logo durumu: ayrıntı' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(dugme.getAttribute('aria-haspopup')).toBe('dialog');
    dugme.focus();
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    const balon = screen.getByRole('dialog', { name: 'Logo durumu' });
    expect(balon.textContent).toContain('ORN uzun hata metni');
    expect(balon.contains(document.activeElement), 'odak balonda').toBe(true);
    fireEvent.keyDown(balon, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement, 'odak rozete döner').toBe(dugme);
  });
  it('tablo satırında basış satırın tıklamasına geçmez; dışarı basınca kapanır', () => {
    const satir = vi.fn();
    render(<div onClick={satir}><AyrintiliRozet ton="hata" metin="Durdu" baslik="Logo durumu" ayrinti="ORN neden" /></div>);
    fireEvent.click(screen.getByRole('button', { name: /Durdu/ }));
    expect(satir).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('balondaki Kapat balonu kapatır, odak rozete döner; balon içine basış satırın tıklamasına geçmez (balon gövdeye taşınsa da)', () => {
    const satir = vi.fn();
    render(<div onClick={satir}><AyrintiliRozet ton="hata" metin="Durdu" baslik="Logo durumu" ayrinti="ORN neden" /></div>);
    const dugme = screen.getByRole('button', { name: /Durdu/ });
    dugme.focus();
    fireEvent.click(dugme);
    fireEvent.click(screen.getByText('ORN neden'));
    expect(satir).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Logo durumu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(dugme);
    expect(satir).not.toHaveBeenCalled();
  });
  it('kisaNeden sınırı tam 24 harf dahil, 25 harf null; satır sonu da cümleyi böler', () => {
    expect(kisaNeden('a'.repeat(24))).toBe('a'.repeat(24));
    expect(kisaNeden('a'.repeat(25))).toBeNull();
    expect(kisaNeden('Lisans dolu\nAyrıntı ikinci satırda ve uzun bir açıklama')).toBe('Lisans dolu');
  });
  it('kisaNeden: kısa ilk cümle (baştaki "Logo" atılır), uzunsa ya da boşsa null', () => {
    expect(kisaNeden("Logo lisansı dolu. Logo'da boş kullanıcı lisansı yok; okuma sürüyor.")).toBe('lisansı dolu');
    expect(kisaNeden('Cari kodu bulunamadı')).toBe('Cari kodu bulunamadı');
    expect(kisaNeden('Cari kodu Logo kartında bulunamadı')).toBeNull();
    expect(tekCumleMi('Cari kodu bulunamadı.')).toBe(true);
    expect(tekCumleMi('Logo lisansı dolu. Okuma sürüyor.')).toBe(false);
    expect(kisaNeden('Yardımcı cevap vermedi ve bağlantı zaman aşımına uğradı')).toBeNull();
    expect(kisaNeden(null)).toBeNull();
    expect(kisaNeden('  ')).toBeNull();
  });
});
