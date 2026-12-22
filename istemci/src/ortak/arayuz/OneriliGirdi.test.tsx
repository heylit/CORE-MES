import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OneriliGirdi } from './OneriliGirdi.tsx';

afterEach(() => { cleanup(); });

const ONERILER = ['ORN Malzeme', 'ORN Dış üretim', 'ORN IDARI'];
function Deneme({ ilk, yaz, oneriler, bosMetin, gonder }: { ilk: string; yaz: (m: string) => void; oneriler: readonly string[]; bosMetin?: string; gonder: () => void }) {
  const [deger, degerYaz] = useState(ilk);
  return (
    <form className="tc-tablo" onSubmit={(o) => { o.preventDefault(); gonder(); }}>
      <OneriliGirdi etiket="Deneme" ipucu="ORN ipucu" deger={deger} yaz={(m) => { yaz(m); degerYaz(m); }} oneriler={oneriler} {...(bosMetin === undefined ? {} : { bosMetin })} />
    </form>
  );
}
const kur = (ilk = '', ek: { oneriler?: readonly string[]; bosMetin?: string } = {}) => {
  const yaz = vi.fn();
  render(<Deneme ilk={ilk} yaz={yaz} oneriler={ek.oneriler ?? ONERILER} gonder={vi.fn()} {...(ek.bosMetin === undefined ? {} : { bosMetin: ek.bosMetin })} />);
  return { yaz, alan: screen.getByRole<HTMLInputElement>('combobox', { name: 'Deneme' }) };
};
const satirlar = () => screen.queryAllByRole('option').map((o) => o.textContent);

describe('OneriliGirdi', () => {
  it('basınca body altında bütün öneriler açılır; tarayıcının listesi ve form geçmişi kullanılmaz', () => {
    const { alan } = kur();
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(alan);
    expect(satirlar()).toEqual(ONERILER);
    expect(screen.getByRole('listbox', { name: 'Deneme' }).closest('.tc-tablo')).toBeNull();
    expect(alan.getAttribute('autocomplete')).toBe('off');
    expect(alan.hasAttribute('list')).toBe(false);
  });

  it('dolu alanda da hepsi görünür ve seçili olan işaretlidir; yazınca harf büyüklüğü ve ı/i gözetmeden süzülür', () => {
    const { alan } = kur('ORN Dış üretim');
    fireEvent.click(alan);
    expect(satirlar()).toEqual(ONERILER);
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('ORN Dış üretim');
    fireEvent.change(alan, { target: { value: 'idari' } });
    expect(satirlar()).toEqual(['ORN IDARI']);
    fireEvent.change(alan, { target: { value: '' } });
    expect(satirlar()).toEqual(ONERILER);
  });

  it('satıra basınca o değer yazılır ve liste kapanır; seçili satıra basmak yazmaz', () => {
    const { alan, yaz } = kur();
    fireEvent.click(alan);
    fireEvent.click(screen.getByRole('option', { name: 'ORN Malzeme' }));
    expect(alan.value).toBe('ORN Malzeme');
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(alan);
    fireEvent.click(screen.getByRole('option', { name: 'ORN Malzeme' }));
    expect(yaz).toHaveBeenCalledTimes(1);
  });

  it('listede olmayan ad yazılı kalır ve bu söylenir; Enter yalnız listeyi kapatır', () => {
    const { alan, yaz } = kur();
    fireEvent.change(alan, { target: { value: 'ORN yeni' } });
    expect(screen.getByRole('status').textContent).toBe('Listede yok; yazdığınız ad kullanılır.');
    expect(fireEvent.keyDown(alan, { key: 'Enter' })).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    expect(alan.value).toBe('ORN yeni');
    expect(yaz).toHaveBeenCalledTimes(1);
    // Liste kapalıyken Enter formundur.
    expect(fireEvent.keyDown(alan, { key: 'Enter' })).toBe(true);
  });

  it('yazarken uyan öneri kendiliğinden seçilmez; ok ile gelinen satır Enter ile seçilir', () => {
    const { alan } = kur();
    fireEvent.change(alan, { target: { value: 'orn' } });
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(alan.value).toBe('orn');
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    expect(satirlar()).toEqual(ONERILER);
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    expect(alan.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'ORN Dış üretim' }).id);
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(alan.value).toBe('ORN Dış üretim');
  });

  it('ok ile satıra gelip yazmaya devam edince seçim bırakılır: Enter yazılanı korur', () => {
    const { alan } = kur();
    fireEvent.click(alan);
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    fireEvent.change(alan, { target: { value: 'orn' } });
    expect(alan.hasAttribute('aria-activedescendant')).toBe(false);
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(alan.value).toBe('orn');
  });

  it('dolu alanda gezinti seçili satırdan başlar; yukarı ok bir üste gider', () => {
    const { alan } = kur('ORN Dış üretim');
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    expect(alan.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'ORN Dış üretim' }).id);
    fireEvent.keyDown(alan, { key: 'ArrowUp' });
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(alan.value).toBe('ORN Malzeme');
  });

  it('yazarken kutuya basmak listeyi kapatmaz', () => {
    const { alan } = kur();
    fireEvent.change(alan, { target: { value: 'orn' } });
    fireEvent.click(alan);
    expect(satirlar()).toEqual(ONERILER);
  });

  it('uzunluk sınırı, kapalı hâl ve hata iletisi alana geçer', () => {
    render(<OneriliGirdi etiket="Deneme" deger="" yaz={vi.fn()} oneriler={ONERILER} maxLength={60} disabled hata="ORN hata" />);
    const alan = screen.getByRole<HTMLInputElement>('combobox', { name: 'Deneme' });
    expect(alan.maxLength).toBe(60);
    expect(alan.disabled).toBe(true);
    expect(alan.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('ORN hata');
  });

  it('Escape, ikinci basış ve alandan çıkmak değeri değiştirmeden kapatır; listeye basmak odağı almaz', () => {
    const { alan, yaz } = kur('ORN Malzeme');
    const acikMi = () => screen.queryByRole('listbox') !== null;
    fireEvent.click(alan);
    fireEvent.keyDown(alan, { key: 'Escape' });
    expect(acikMi()).toBe(false);
    fireEvent.click(alan);
    fireEvent.click(alan);
    expect(acikMi()).toBe(false);
    fireEvent.click(alan);
    expect(fireEvent.mouseDown(screen.getByRole('option', { name: 'ORN IDARI' }))).toBe(false);
    fireEvent.blur(alan);
    expect(acikMi()).toBe(false);
    expect(yaz).not.toHaveBeenCalled();
  });

  it('yalnız telefonda açılırken alan yukarı alınır; ekran klavyesi listeyi kapatmaz', () => {
    const kaydir = vi.fn();
    const ozgunKaydir = Element.prototype.scrollIntoView;
    const ozgunSorgu = window.matchMedia;
    Element.prototype.scrollIntoView = kaydir;
    try {
      const sorgu = (dar: boolean) => { window.matchMedia = ((m: string) => ({ matches: dar && m === '(max-width: 767px)' })) as typeof window.matchMedia; };
      const { alan } = kur();
      sorgu(false);
      fireEvent.click(alan);
      expect(kaydir).not.toHaveBeenCalled();
      fireEvent.keyDown(alan, { key: 'Escape' });
      sorgu(true);
      fireEvent.click(alan);
      expect(kaydir).toHaveBeenCalledWith({ block: 'start' });
      expect(kaydir.mock.contexts[0]).toBe(alan.closest('.tc-alan'));
    } finally {
      Element.prototype.scrollIntoView = ozgunKaydir;
      window.matchMedia = ozgunSorgu;
    }
  });

  it('öneri hiç yoksa verilen metin yazar', () => {
    const { alan } = kur('', { oneriler: [], bosMetin: 'ORN okunamadı' });
    fireEvent.click(alan);
    expect(screen.getByRole('status').textContent).toBe('ORN okunamadı');
  });
});
