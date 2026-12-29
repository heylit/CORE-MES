import { useState } from 'react';
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CokSatir, FormBolmesi, FormKarti, Girdi, HizliGirdi, OzetliForm, ParcaliSecim, Pencere, Secim, tabloYapistir, type FormOzetSatiri } from './index.ts';

const SATIRLAR: FormOzetSatiri[] = [
  { ad: 'Fiyat', deger: null, zorunlu: true, git: 'fiyat' }, { ad: 'Vade', deger: 'Peşin', varsayilan: true }, { ad: 'Termin', deger: '15 gün' },
  { ad: 'Fark', deger: null, yon: 'ayni', zorunlu: true }, { ad: 'Not', deger: null },
];
function Sonda({ gonder = () => {}, kapat = () => {}, kapali = false, suruyor = false, degisti = false }: { gonder?: () => void; kapat?: () => void; kapali?: boolean; suruyor?: boolean; degisti?: boolean }) {
  const [vade, vadeYaz] = useState('0');
  const [para, paraYaz] = useState('TRY');
  const [acik, acikYaz] = useState(false);
  const [ic, icYaz] = useState(false);
  return (
    <Pencere acik tur="yan" formlu kapat={kapat} baslik="Teklif gir" altBaslik="ORN Bir" simge="tag" degisti={degisti}>
      <OzetliForm ozet={{ baslik: 'Toplam', sonuc: '10 ₺', satirlar: SATIRLAR }} gonder={gonder} vazgec={kapat} kapali={kapali} suruyor={suruyor}>
        <FormKarti simge="tag" baslik="Fiyatlar">
          <div data-git="fiyat">{['1', '2'].map((x) => <div key={x} data-sutun="fiyat"><Girdi etiket={`Fiyat ${x}`} /><Girdi etiket={`Kilitli ${x}`} readOnly /></div>)}</div>
        </FormKarti>
        <Girdi etiket="Ara" />
        <div data-sutun-sonrasi=""><HizliGirdi etiket="Vade" birim="gün" deger={vade} yaz={vadeYaz} hazir={[{ deger: '0', ad: 'Peşin' }, { deger: '30', ad: '30' }]} /></div>
        <ParcaliSecim etiket="Para birimi" deger={para} yaz={paraYaz} secenekler={[{ deger: 'TRY', baslik: 'TRY' }, { deger: 'EUR', baslik: 'EUR' }]} />
        <Secim etiket="Teslimat" secenekler={[{ deger: 'a', baslik: 'a' }]} />
        <FormBolmesi baslik="Diğer" ozet="avans" dolu={false} acik={acik} acikYaz={acikYaz}><Girdi etiket="Avans" birim="%" /></FormBolmesi>
        <Girdi etiket="Son" />
        <button type="button" onClick={() => { icYaz(true); }}>İç pencere</button>
        <Pencere acik={ic} kapat={() => { icYaz(false); }} baslik="İç"><Girdi etiket="İç alan" /></Pencere>
      </OzetliForm>
    </Pencere>
  );
}
const kutu = (ad: string) => screen.getByRole<HTMLInputElement>('textbox', { name: ad });
const tus = (key: string, ek: object = {}) => fireEvent.keyDown(document.activeElement!, { key, ...ek });

describe('özetli formun tuşları', () => {
  it('Enter kaydetmez: sütunda iner, sütun bitince işaretli alana, sonra sıradakine; kapalı bölmeyi atlar, sonda Kaydet düğmesine gelir', () => {
    const gonder = vi.fn();
    render(<Sonda gonder={gonder} />);
    kutu('Fiyat 1').focus();
    tus('Enter');
    expect(document.activeElement).toBe(kutu('Fiyat 2'));
    tus('Enter');
    expect(document.activeElement).toBe(kutu('Vade (gün)'));
    tus('Enter');
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Teslimat' }));
    tus('Enter');
    expect(document.activeElement).toBe(kutu('Son'));
    tus('Enter');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(gonder).not.toHaveBeenCalled();
  });

  it('Shift+Enter geri gider, Alt+Enter hiçbir şey yapmaz; ikisi de tarayıcıya kalmaz', () => {
    render(<Sonda />);
    kutu('Fiyat 2').focus();
    expect(tus('Enter', { shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(kutu('Fiyat 1'));
    expect([tus('Enter', { shiftKey: true }), tus('Enter', { altKey: true })]).toEqual([false, false]);
    expect(document.activeElement).toBe(kutu('Fiyat 1'));
    kutu('Vade (gün)').focus();
    tus('Enter', { shiftKey: true });
    expect(document.activeElement).toBe(kutu('Ara'));
  });

  it('durak olmayan seçim düğmesinden Enter belge sırasındaki alana gider, başa dönmez', () => {
    render(<Sonda />);
    screen.getByRole('radio', { name: 'EUR' }).focus();
    tus('Enter');
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Teslimat' }));
  });

  it('ok tuşu sütunda gezer, sütunun ucunda ve sütun dışında tarayıcıya kalır', () => {
    render(<Sonda />);
    kutu('Fiyat 1').focus();
    expect(tus('ArrowUp')).toBe(true);
    expect(tus('ArrowDown')).toBe(false);
    expect(document.activeElement).toBe(kutu('Fiyat 2'));
    kutu('Ara').focus();
    expect(tus('ArrowDown')).toBe(true);
  });

  it('kutunun ya da tablonun kendi kullandığı tuşa karışmaz; tarih kutusunda ok tuşu tarihindir', () => {
    render(
      <OzetliForm sayfada ozet={{ baslik: 'Toplam', sonuc: '1', satirlar: [] }} gonder={() => {}} vazgec={() => {}}>
        <div onKeyDown={(o) => { if (o.key === 'Enter') o.preventDefault(); }}><Girdi etiket="Arama" /></div>
        {['1', '2'].map((x) => <div key={x} data-sutun="termin"><Girdi etiket={`Termin ${x}`} type="date" /></div>)}
      </OzetliForm>,
    );
    kutu('Arama').focus();
    tus('Enter');
    expect(document.activeElement).toBe(kutu('Arama'));
    screen.getByLabelText('Termin 1').focus();
    expect(tus('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Termin 1'));
    tus('Enter');
    expect(document.activeElement).toBe(screen.getByLabelText('Termin 2'));
  });

  it('Ctrl+Enter her alandan kaydeder; kaydedilemezken ve kayıt sürerken göndermez', () => {
    const gonder = vi.fn(), { rerender } = render(<Sonda gonder={gonder} />);
    kutu('Fiyat 1').focus();
    tus('Enter', { ctrlKey: true });
    expect(gonder).toHaveBeenCalledTimes(1);
    rerender(<Sonda gonder={gonder} kapali />);
    tus('Enter', { ctrlKey: true });
    rerender(<Sonda gonder={gonder} suruyor />);
    tus('Enter', { ctrlKey: true });
    expect(gonder).toHaveBeenCalledTimes(1);
  });

  it('formdan açılan pencerenin tuşları o pencerenindir', () => {
    const gonder = vi.fn();
    render(<Sonda gonder={gonder} />);
    fireEvent.click(screen.getByRole('button', { name: 'İç pencere' }));
    kutu('İç alan').focus();
    tus('Enter', { ctrlKey: true });
    expect(tus('Enter')).toBe(true);
    expect([gonder.mock.calls.length, document.activeElement]).toEqual([0, kutu('İç alan')]);
  });
});

describe('özetli formun görünümü', () => {
  it('eksik yalnız zorunlu ve boş alandır, düğmede sayısı yazar; formun getirdiği değer tik almaz; satır alana götürür', () => {
    const { rerender } = render(<Sonda />);
    const satirlar = () => within(screen.getByRole('complementary', { name: 'Özet' })).getAllByRole('listitem').map((x) => [x.getAttribute('data-durum'), x.querySelector('svg') !== null, x.textContent]);
    expect(satirlar()).toEqual([['eksik', false, 'Fiyateksik'], ['varsayilan', false, 'VadevarsayılanPeşin'], ['tamam', true, 'Termin15 gün'], ['bilgi', false, 'Fark–'], ['bos', false, 'Not–']]);
    expect(screen.getByRole('button', { name: 'Kaydet (1 eksik)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fiyat eksik' }));
    expect(document.activeElement).toBe(kutu('Fiyat 1'));
    rerender(<Sonda kapali />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true);
  });

  it('sık değer kutuyu doldurur, seçili olan basılı görünür ve sekme durağı değildir; parçalı seçim tek duraktır', () => {
    render(<Sonda />);
    const hazir = within(screen.getByRole('group', { name: 'Vade: sık kullanılanlar' })), otuz = hazir.getByRole('button', { name: '30' });
    expect([hazir.getByRole('button', { name: 'Peşin' }).getAttribute('aria-pressed'), otuz.tabIndex]).toEqual(['true', -1]);
    fireEvent.click(otuz);
    expect([kutu('Vade (gün)').value, otuz.getAttribute('aria-pressed')]).toEqual(['30', 'true']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Para birimi' })).getByRole('radio', { name: 'EUR' }));
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'EUR' }).checked).toBe(true);
  });

  it('birim kutunun adına eklenir; pencere adında kaydın kime ait olduğu okunur', () => {
    render(<Sonda />);
    expect(kutu('Vade (gün)')).toBeTruthy();
    fireEvent.click(screen.getByText('Diğer'));
    expect(screen.getByLabelText('Avans %')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Teklif gir ORN Bir' })).toBeTruthy();
  });
});

describe('kayıt sürerken', () => {
  it('alanlar kapanır, odak cevap gelince yazılan yere döner', () => {
    const { rerender } = render(<Sonda />), alan = screen.getByLabelText('Ara'), ana = () => document.querySelector('.tc-ozf-ana')!.hasAttribute('inert');
    alan.focus();
    fireEvent.keyDown(alan, { key: 'Enter', ctrlKey: true });
    rerender(<Sonda suruyor />);
    expect(ana()).toBe(true);
    // jsdom `inert` kabın odağını bırakmaz; tarayıcı bırakır.
    alan.blur();
    rerender(<Sonda />);
    expect(ana()).toBe(false);
    expect(document.activeElement).toBe(alan);
  });
});

describe('yapıştırma kutusu', () => {
  it('Enter sıradaki alana gider, Shift+Enter satır açar; işaretsiz çok satırlı kutuda Enter satır açar', () => {
    render(<OzetliForm ozet={{ baslik: 'Adres', sonuc: '–', satirlar: [] }} gonder={() => {}} vazgec={() => {}}><CokSatir etiket="Metin" data-enter-ilerler="" /><Girdi etiket="Ad" /><CokSatir etiket="Not" /></OzetliForm>);
    const metin = screen.getByLabelText('Metin'), not = screen.getByLabelText('Not');
    metin.focus();
    expect(fireEvent.keyDown(metin, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(document.activeElement).toBe(metin);
    expect(fireEvent.keyDown(metin, { key: 'Enter' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByLabelText('Ad'));
    not.focus();
    expect(fireEvent.keyDown(not, { key: 'Enter' })).toBe(true);
    expect(document.activeElement).toBe(not);
  });
});

describe('düğmeyle dolan form', () => {
  it('bildirilen değişiklik varken çıkış sorar, yokken sormaz', () => {
    const kapat = vi.fn(), { rerender } = render(<Sonda kapat={kapat} degisti />);
    const esc = () => { fireEvent.keyDown(screen.getByRole('dialog', { name: /^Teklif gir/ }), { key: 'Escape' }); };
    esc();
    expect(screen.getByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' })).toBeTruthy();
    expect(kapat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yazmaya dön' }));
    rerender(<Sonda kapat={kapat} />);
    esc();
    expect(kapat).toHaveBeenCalledTimes(1);
  });
});

describe('tabloYapistir', () => {
  const yapistir = (metin: string) => {
    let sonuc: string[][] | null = null;
    render(<input aria-label="k" onPaste={(o) => { sonuc = tabloYapistir(o); }} />);
    const o = createEvent.paste(screen.getByLabelText('k'), { clipboardData: { getData: () => metin } });
    fireEvent(screen.getByLabelText('k'), o);
    return [sonuc, o.defaultPrevented];
  };
  it('tek hücreyi tarayıcıya bırakır', () => { expect(yapistir('12,5\r\n')).toEqual([null, false]); });
  it('çok hücreyi satır ve sütuna ayırır, boş hücreyi korur', () => { expect(yapistir('1\t 2 \r\n\t4\r\n')).toEqual([[['1', '2'], ['', '4']], true]); });
});
