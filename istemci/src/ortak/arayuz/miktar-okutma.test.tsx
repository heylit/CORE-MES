import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { Girdi } from './Alan.tsx';
import { KodOkuyucu } from './KodOkuyucu.tsx';
import { miktarUyarisi, useMiktarKorumasi, type MiktarUyarisi } from './miktar-okutma.ts';

let saat = 0;
beforeEach(() => { vi.useFakeTimers(); saat = 1000; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

// Gerçek klavye gibi: tuş yutulmadıysa karakter alana yazılır, Enter formu gönderir.
function bas(alan: HTMLInputElement, tus: string, aralik: number) {
  act(() => { vi.advanceTimersByTime(aralik); });
  saat += aralik;
  const o = createEvent.keyDown(alan, { key: tus });
  Object.defineProperty(o, 'timeStamp', { value: saat });
  if (!fireEvent(alan, o)) return;
  if (tus === 'Enter') { if (alan.form) fireEvent.submit(alan.form); } else if (tus.length === 1) fireEvent.change(alan, { target: { value: alan.value + tus } });
}
const yaz = (alan: HTMLInputElement, tuslar: readonly string[], aralik: number) => { tuslar.forEach((t, i) => { bas(alan, t, i === 0 ? 500 : aralik); }); };
const okut = (alan: HTMLInputElement, kod: string) => { yaz(alan, [...kod, 'Enter'], 5); };
const dur = () => { act(() => { vi.advanceTimersByTime(500); }); };

function Ekran({ okundu, uyar, gonder, pencere = false, okuyucu = true, tur }: {
  okundu?: (k: string) => void; uyar?: (k: string, u: MiktarUyarisi) => void; gonder?: () => void; pencere?: boolean; okuyucu?: boolean; tur?: 'number';
}) {
  const [miktar, setMiktar] = useState('15');
  const [not, setNot] = useState('');
  useMiktarKorumasi(uyar ?? (() => undefined));
  return (
    <>
      {okuyucu && <KodOkuyucu alansiz okundu={okundu ?? (() => undefined)} />}
      {pencere && <div role="dialog" />}
      <form onSubmit={(o) => { o.preventDefault(); gonder?.(); }}>
        <Girdi etiket="Miktar" inputMode="decimal" {...(tur ? { type: tur } : {})} value={miktar} onChange={(o) => { setMiktar(o.target.value); }} />
        <Girdi etiket="Not" value={not} onChange={(o) => { setNot(o.target.value); }} />
      </form>
    </>
  );
}
const kutu = (ad = 'Miktar') => {
  const alan = screen.getByLabelText<HTMLInputElement>(ad);
  alan.focus();
  return alan;
};

describe('4873: sayı kutusu seçiliyken okutma', () => {
  it.each([undefined, 'number'] as const)('etiket sayıya yazılmaz, form gitmez, kod okuyucuya gider (tür: %s)', (tur) => {
    const okundu = vi.fn(); const gonder = vi.fn(); const uyar = vi.fn();
    render(<Ekran okundu={okundu} gonder={gonder} uyar={uyar} {...(tur ? { tur } : {})} />);
    okut(kutu(), 'TS:7002');
    dur();
    expect(kutu().value).toBe('15');
    expect(okundu.mock.calls).toEqual([['TS:7002']]);
    expect(gonder).not.toHaveBeenCalled();
    expect(uyar).not.toHaveBeenCalled();
  });

  it('elle yazılan sayı ne kadar hızlı yazılırsa yazılsın etiket sanılmaz; Enter formu gönderir', () => {
    const okundu = vi.fn(); const gonder = vi.fn(); const uyar = vi.fn();
    render(<Ekran okundu={okundu} gonder={gonder} uyar={uyar} />);
    fireEvent.change(kutu(), { target: { value: '' } });
    okut(kutu(), '1250,5');
    dur();
    expect(kutu().value).toBe('1250,5');
    expect(gonder).toHaveBeenCalledTimes(1);
    expect(okundu).not.toHaveBeenCalled();
    expect(uyar).not.toHaveBeenCalled();
  });

  it('elle yazılan harf gecikmeyle alana yazılır; ardından yazılan sayı kaybolmaz', () => {
    const okundu = vi.fn();
    render(<Ekran okundu={okundu} />);
    yaz(kutu(), ['k', 'g', '4'], 150);
    dur();
    expect(kutu().value).toBe('15kg4');
    yaz(kutu(), ['x', 'Enter'], 150);
    expect(kutu().value).toBe('15kg4x');
    expect(okundu).not.toHaveBeenCalled();
  });

  it('rakamla başlayan etikette rakamlar da geri alınır; elle yazılıp ardından okutulunca yazılan sayı kalır', () => {
    const okundu = vi.fn(); const uyar = vi.fn();
    render(<Ekran okundu={okundu} uyar={uyar} />);
    okut(kutu(), '12AB7');
    expect(kutu().value).toBe('15');
    expect(uyar.mock.calls).toEqual([['12AB7', { islendi: true, geriAlinan: '12' }]]);
    yaz(kutu(), ['0'], 150);
    okut(kutu(), 'LOT:5');
    expect(kutu().value).toBe('150');
    expect(okundu.mock.calls).toEqual([['12AB7'], ['LOT:5']]);
  });

  it('Shift okutmayı bölmez; Türkçe Q klavyede bozulan ayraç düzelir', () => {
    const okundu = vi.fn();
    render(<Ekran okundu={okundu} />);
    yaz(kutu(), ['Shift', 'T', 'Shift', 'S', 'Shift', 'Ş', '7', '0', '0', '2', 'Enter'], 5);
    expect(okundu.mock.calls).toEqual([['TS:7002']]);
    expect(kutu().value).toBe('15');
  });

  it('okuyucu yoksa ya da önünde pencere varsa sayı yine korunur ve işlenmediği söylenir', () => {
    const okundu = vi.fn(); const uyar = vi.fn(); const gonder = vi.fn();
    const { rerender } = render(<Ekran okundu={okundu} uyar={uyar} gonder={gonder} pencere />);
    okut(kutu(), 'TS:7002');
    rerender(<Ekran okundu={okundu} uyar={uyar} gonder={gonder} okuyucu={false} />);
    okut(kutu(), 'TS:7003');
    expect(uyar.mock.calls).toEqual([['TS:7002', { islendi: false, geriAlinan: null }], ['TS:7003', { islendi: false, geriAlinan: null }]]);
    expect(okundu).not.toHaveBeenCalled();
    expect(gonder).not.toHaveBeenCalled();
    expect(kutu().value).toBe('15');
  });

  it('düz yazı alanına okutulan kod eskisi gibi oraya yazılır', () => {
    const okundu = vi.fn(); const gonder = vi.fn();
    render(<Ekran okundu={okundu} gonder={gonder} />);
    okut(kutu('Not'), 'LOT:5');
    expect(kutu('Not').value).toBe('LOT:5');
    expect(gonder).toHaveBeenCalledTimes(1);
    expect(okundu).not.toHaveBeenCalled();
  });

  it('ilk rakam seçili sayının yerine geçse de eski sayı geri gelir', () => {
    render(<Ekran />);
    const alan = kutu();
    yaz(alan, ['7', 'A'], 5);
    fireEvent.change(alan, { target: { value: '7' } });
    for (const t of ['1', '2', 'Enter']) bas(alan, t, 5);
    expect(alan.value).toBe('15');
  });

  it('ekran takılıp harf alana düşse de dizi okutmadır; alan eski değerine döner', () => {
    const okundu = vi.fn(); const gonder = vi.fn();
    render(<Ekran okundu={okundu} gonder={gonder} />);
    bas(kutu(), 'T', 500);
    act(() => { vi.advanceTimersByTime(200); });
    expect(kutu().value).toBe('15T');
    for (const t of ['S', ':', '7', 'Enter']) bas(kutu(), t, 5);
    expect(kutu().value).toBe('15');
    expect(okundu.mock.calls).toEqual([['TS:7']]);
    expect(gonder).not.toHaveBeenCalled();
  });

  it('iki karakterli dizi ve basılı tutulan tuş okutma değildir; Enter formundur', () => {
    const okundu = vi.fn(); const gonder = vi.fn();
    render(<Ekran okundu={okundu} gonder={gonder} />);
    okut(kutu(), '2a');
    expect(kutu().value).toBe('152a');
    const alan = kutu();
    for (let i = 0; i < 5; i++) {
      saat += i === 0 ? 500 : 5;
      const o = createEvent.keyDown(alan, { key: 'k', repeat: i > 0 });
      Object.defineProperty(o, 'timeStamp', { value: saat });
      fireEvent(alan, o);
    }
    bas(alan, 'Enter', 5);
    expect(gonder).toHaveBeenCalledTimes(2);
    expect(okundu).not.toHaveBeenCalled();
  });

  it('harf bekletilirken odak değişirse harf başka alana düşmez', () => {
    render(<Ekran />);
    bas(kutu(), 'k', 500);
    const not = kutu('Not');
    dur();
    expect(not.value).toBe('');
    expect(kutu().value).toBe('15k');
  });

  it('iki okuyucu açıksa kod yalnız son açılana gider; fareli cihazda odağı alan okuyucu da duyar', () => {
    const ilk = vi.fn(); const son = vi.fn();
    render(<><KodOkuyucu okundu={ilk} /><KodOkuyucu okundu={son} /><input aria-label="Adet" type="number" defaultValue="4" /></>);
    okut(kutu('Adet'), 'LOT:5');
    expect(son.mock.calls).toEqual([['LOT:5']]);
    expect(ilk).not.toHaveBeenCalled();
    expect(kutu('Adet').value).toBe('4');
  });

  it('harfli kişi kartı sayıyı bozmaz, Enter kişi değiştiren dinleyiciye geçmez; uyarı ne olduğunu söyler', () => {
    const uyar = vi.fn(); const belge = vi.fn();
    render(<Ekran uyar={uyar} okuyucu={false} />);
    document.addEventListener('keydown', belge);
    okut(kutu(), 'A1B2C3');
    document.removeEventListener('keydown', belge);
    expect(belge).not.toHaveBeenCalled();
    expect(kutu().value).toBe('15');
    const [kod, u] = uyar.mock.calls[0] as [string, MiktarUyarisi];
    expect(miktarUyarisi(kod, u)).toBe('A1B2C3 okutuldu ama işlenmedi: sayı kutusu seçiliydi. Sayı değişmedi.');
    expect(miktarUyarisi('12AB7', { islendi: true, geriAlinan: '12' })).toBe('12AB7 okutuldu. Hemen önce yazılan 12 silindi, kutudaki sayıyı kontrol et.');
  });
});
