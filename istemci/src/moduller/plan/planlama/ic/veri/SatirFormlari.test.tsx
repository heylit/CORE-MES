import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ekranAc } from './test-veri.tsx';

import { saatiSabitle } from '../../test-saati.ts';
import { calismaKur as saatCalismasi } from './test-veri.tsx';

saatiSabitle(() => saatCalismasi());

// 4095: Takvim ve liste formları ortak form düzeninde. Hata gönderilen formun ilgili alanının altında (aria-describedby), imleç o alanda;
// düğme alanlardan sonra kendi satırında. Veri uydurmadır.
afterEach(() => { cleanup(); });

const bolum = (ad: string) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Veri ve kısıtlar' })).getByRole('button', { name: new RegExp(`^${ad}`) })); };
const alanHatasi = (alan: HTMLElement) => {
  const id = alan.getAttribute('aria-describedby');
  return alan.getAttribute('aria-invalid') === 'true' && id ? document.getElementById(id)?.textContent ?? null : null;
};
const etiketi = (alan: HTMLElement) => [...((alan as HTMLInputElement).labels ?? [])].map((l) => l.textContent?.replace(/\s*\*$/, '').trim());
const alanlari = (form: HTMLElement) => [...form.querySelectorAll<HTMLElement>('input, select, textarea')];
const dugmeAlanlardanSonra = (form: HTMLElement, dugme: string) => {
  const d = within(form).getByRole('button', { name: dugme });
  return alanlari(form).every((a) => Boolean(a.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING));
};

describe('Takvim ekle formları (4095)', () => {
  it('Arıza ya da bakım: bitiş başlangıçtan önceyse hata bitişin altında, imleç bitişte; başlangıç eksikse başlangıçta', () => {
    const { degisiklikler } = ekranAc();
    bolum('Takvim');
    const f = screen.getByRole('form', { name: 'Arıza ya da bakım ekle' });
    expect(alanlari(f).map(etiketi)).toEqual([['Tezgâh'], ['Başlangıç'], ['Bitiş']]);
    expect(dugmeAlanlardanSonra(f, 'Arıza ya da bakım ekle')).toBe(true);
    const bas = within(f).getByLabelText('Başlangıç');
    const bit = within(f).getByLabelText('Bitiş');
    const once = degisiklikler.length;
    fireEvent.change(bit, { target: { value: (bas as HTMLInputElement).value } });
    fireEvent.submit(f);
    expect(alanHatasi(bit)).toBe('Bitiş başlangıçtan sonra olmalı.');
    expect(alanHatasi(bas)).toBeNull();
    expect(document.activeElement).toBe(bit);
    fireEvent.change(bas, { target: { value: '' } });
    expect(alanHatasi(bit)).toBeNull();
    fireEvent.submit(f);
    expect(alanHatasi(bas)).toBe('Başlangıç ve bitişi girin.');
    expect(document.activeElement).toBe(bas);
    expect(degisiklikler).toHaveLength(once);
  });

  it('Ek mesai: tekrar eden kayıt hatası gün alanının altında; vardiya açıklaması vardiya alanının ipucu', () => {
    ekranAc();
    bolum('Takvim');
    const f = screen.getByRole('form', { name: 'Ek mesai ekle' });
    expect(dugmeAlanlardanSonra(f, 'Ek mesai ekle')).toBe(true);
    const vardiya = within(f).getByRole('combobox', { name: 'Vardiya' });
    expect(document.getElementById(vardiya.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Ek mesai o vardiyada tezgâhı, bir operatörü ve bir ayarcıyı açar.');
    fireEvent.change(within(f).getByRole('combobox', { name: 'Tezgâh' }), { target: { value: 'T2' } });
    fireEvent.submit(f);
    const gun = within(f).getByLabelText('Gün');
    expect(alanHatasi(gun)).toBe('Bu ek mesai zaten var.');
    expect(document.activeElement).toBe(gun);
    fireEvent.change(within(f).getByRole('combobox', { name: 'Tezgâh' }), { target: { value: 'T1' } });
    expect(alanHatasi(gun)).toBeNull();
  });
});

describe('Liste formu (4095)', () => {
  it('Yeni aparat: her hata kendi alanının altında, imleç ilk hatalı alanda; düğmeler Vazgeç solda, Kaydet sağda', () => {
    ekranAc();
    bolum('Fason ve aparat');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni aparat' }));
    const f = screen.getByRole('form', { name: 'Aparat' });
    const kod = within(f).getByRole('textbox', { name: /^Kod/ });
    fireEvent.change(kod, { target: { value: 'AP1' } });
    fireEvent.change(within(f).getByRole('spinbutton', { name: /^Adet/ }), { target: { value: '0' } });
    fireEvent.submit(f);
    expect(alanHatasi(kod)).toBe('AP1 zaten var.');
    expect(alanHatasi(within(f).getByRole('textbox', { name: /^Ad\b/ }))).toBe('Ad boş olamaz.');
    expect(alanHatasi(within(f).getByRole('spinbutton', { name: /^Adet/ }))).toBe('Adet en az 1.');
    expect(document.activeElement).toBe(kod);
    fireEvent.change(kod, { target: { value: 'AP2' } });
    expect(alanHatasi(kod)).toBeNull();
    expect(alanHatasi(within(f).getByRole('textbox', { name: /^Ad\b/ }))).toBe('Ad boş olamaz.');
    const dugmeler = within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent).filter((t) => t === 'Vazgeç' || t === 'Kaydet');
    expect(dugmeler).toEqual(['Vazgeç', 'Kaydet']);
  });
});
