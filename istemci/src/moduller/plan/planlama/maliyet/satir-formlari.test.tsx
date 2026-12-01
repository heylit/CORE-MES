import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { GiderSayfasi } from './asil/GiderSayfasi.tsx';
import { MaliyetSayfasi } from './asil/MaliyetSayfasi.tsx';
import { genelGiderHesabi, maliyetBaglami, takvimKur } from './kurallar.ts';
import { ornekCalisma } from './test-verisi.ts';

afterEach(cleanup);

// 4095: maliyet sayfalarının ekle formları ortak form düzeninde. Etiket görünür ve alana bağlı (yalnız yer tutucu ya da aria-label değil),
// hata ilgili alanın altında, imleç ilk hatalı alanda, düğme alanlardan sonra. Veri uydurmadır.
const kap = (n: ReactNode) => render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><MemoryRouter>{n}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);

// Görünür etiket: alanın adı <label> öğesinden gelir; hata alanın aria-describedby'ındadır.
const etiketi = (alan: HTMLElement) => [...((alan as HTMLInputElement).labels ?? [])].map((l) => l.textContent?.replace(/\s*\*$/, '').trim());
const alanHatasi = (alan: HTMLElement) => {
  const id = alan.getAttribute('aria-describedby');
  return alan.getAttribute('aria-invalid') === 'true' && id ? document.getElementById(id)?.textContent ?? null : null;
};
const alanlari = (form: HTMLElement) => [...form.querySelectorAll<HTMLElement>('input, select, textarea')];
const dugmeAlanlardanSonra = (form: HTMLElement, dugme: string) => {
  const d = within(form).getByRole('button', { name: dugme });
  const alanlar = alanlari(form);
  return alanlar.every((a) => Boolean(a.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING));
};

describe('Giderler ekle formları (4095)', () => {
  const ac = (yaz = vi.fn(() => true)) => {
    const c = ornekCalisma();
    kap(<GiderSayfasi c={c} G={genelGiderHesabi(c, takvimKur(c))} para yaz={yaz} git={() => undefined} />);
    return yaz;
  };

  it('Gider kalemi: dört alanın görünür etiketi var; boş gönderimde hata alanların altında, imleç kalem adında, yazma gitmez', () => {
    const yaz = ac();
    const f = screen.getByRole('form', { name: 'Gider kalemi ekle' });
    expect(alanlari(f).map(etiketi)).toEqual([['Kalem adı'], ['Tür'], ['Aylık TL'], ['Dağıtım']]);
    expect(dugmeAlanlardanSonra(f, 'Ekle')).toBe(true);
    fireEvent.submit(f);
    const ad = within(f).getByRole('textbox', { name: /^Kalem adı/ });
    expect(alanHatasi(ad)).toBe('Kalem adı girin.');
    expect(alanHatasi(within(f).getByRole('textbox', { name: /^Aylık TL/ }))).toBe('Aylık tutarı sayı olarak girin.');
    expect(document.activeElement).toBe(ad);
    expect(yaz).not.toHaveBeenCalled();
    fireEvent.change(ad, { target: { value: 'ORN-kira' } });
    expect(alanHatasi(ad)).toBeNull();
  });

  it('Dolaylı personel: görev etiketi görünür; boşsa hata görev alanının altında', () => {
    ac();
    const f = screen.getByRole('form', { name: 'Dolaylı personel ekle' });
    const gorev = within(f).getByRole('textbox', { name: /^Görev/ });
    expect(etiketi(gorev)).toEqual(['Görev']);
    fireEvent.submit(f);
    expect(alanHatasi(gorev)).toBe('Görev girin.');
  });
});

describe('Maliyetler fire payı formu (4095)', () => {
  it('etiketler görünür; tekrar eden kalite ve form hatası kalite alanının altında, fire hatası fire alanının altında', () => {
    const c = ornekCalisma({ D: { kgFiyat: [{ id: 'F1', cins: 'Alüminyum', kalite: 'ORN-K1', form: 'Çubuk', fire: 5, kim: 'deneme' }] } });
    const yaz = vi.fn(() => true);
    kap(<MaliyetSayfasi c={c} b={maliyetBaglami(c)} para yaz={yaz} kim="deneme" git={() => undefined} />);
    const f = screen.getByRole('form', { name: 'Fire payı ekle' });
    expect(alanlari(f).map(etiketi)).toEqual([['Cins'], ['Kalite'], ['Form'], ['Fire %']]);
    expect(dugmeAlanlardanSonra(f, 'Ekle')).toBe(true);
    fireEvent.change(within(f).getByRole('textbox', { name: /^Kalite/ }), { target: { value: 'ORN-K1' } });
    fireEvent.change(within(f).getByRole('combobox', { name: 'Form' }), { target: { value: 'Çubuk' } });
    fireEvent.change(within(f).getByRole('textbox', { name: /^Fire/ }), { target: { value: '300' } });
    fireEvent.submit(f);
    expect(alanHatasi(within(f).getByRole('textbox', { name: /^Kalite/ }))).toBe('Bu kalite ve form için fire payı zaten var.');
    expect(alanHatasi(within(f).getByRole('textbox', { name: /^Fire/ }))).toBe('Fire payı girin (0-200).');
    expect(yaz).not.toHaveBeenCalled();
  });
});
