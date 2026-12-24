import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { EN_KISA_KOD, etiketinYerelKarti, OKUYUCU_BASI, TUS_ARALIGI_MS, terminalOkutmasi, tusEkle, uretimEtiketiKarti, useElOkuyucu, type OkuyucuDurumu } from './el-okuyucu.ts';

afterEach(cleanup);

const yaz = (metin: string, aralik: number, bas = 1000): string | null => {
  let d: OkuyucuDurumu = OKUYUCU_BASI;
  let t = bas;
  for (const c of [...metin, 'Enter']) {
    const r = tusEkle(d, c, t);
    d = r.durum;
    t += aralik;
    if (r.kod !== null) return r.kod;
  }
  return null;
};

describe('1337 a el okuyucu', () => {
  it('hızlı yazılıp Enter ile biten metin koddur', () => {
    expect(yaz('RP:37', 10)).toBe('RP:37');
  });
  it('insan hızındaki yazı ve kısa metin kod sayılmaz (reddedilen)', () => {
    expect(yaz('RP:37', TUS_ARALIGI_MS + 40)).toBeNull();
    expect(yaz('R'.repeat(EN_KISA_KOD - 1), 10)).toBeNull();
    expect(tusEkle(OKUYUCU_BASI, 'Enter', 5).kod).toBeNull();
  });
  it('yavaş başlangıç sonrası hızlı okutma yalnız okutulanı verir; özel tuş biriktirileni siler', () => {
    let d = tusEkle(OKUYUCU_BASI, 'x', 0).durum;
    for (const [i, c] of [...'RP:5'].entries()) d = tusEkle(d, c, 500 + i * 5).durum;
    expect(tusEkle(d, 'Enter', 520).kod).toBe('RP:5');
    const s = tusEkle(tusEkle(tusEkle(OKUYUCU_BASI, 'R', 0).durum, 'P', 5).durum, 'Tab', 8).durum;
    expect(s).toEqual(OKUYUCU_BASI);
  });
  it('okuyucunun her büyük harf ve ":" için bastığı Shift okutmayı bölmez', () => {
    let d = OKUYUCU_BASI;
    let t = 0;
    for (const c of ['Shift', 'R', 'Shift', 'P', 'Shift', ':', '3', '7']) { d = tusEkle(d, c, t).durum; t += 4; }
    expect(tusEkle(d, 'Enter', t).kod).toBe('RP:37');
  });
  it('terminal yalnız refakat kartını tanır', () => {
    expect(terminalOkutmasi('rp:42')).toEqual({ tur: 'kart', kartId: 42 });
    // 1908 a: lot ve malzeme etiketi işin girdisiyle karşılaştırılır; başka kod terminalin değildir.
    expect(terminalOkutmasi('LOT:LT-9')).toEqual({ tur: 'etiket', kod: 'LOT:LT-9' });
    expect(terminalOkutmasi('LT-000123')).toEqual({ tur: 'etiket', kod: 'LT-000123' });
    expect(terminalOkutmasi('MLZ:901')).toEqual({ tur: 'etiket', kod: 'MLZ:901' });
    expect(terminalOkutmasi('LOC:A-01')).toEqual({ tur: 'baska', kod: 'LOC:A-01' });
    // paylasilan/kod-sozlugu.test.ts ile aynı girdiler: boşluk ve küçük harf kart sayılır, bozuk gövde sayılmaz.
    expect(terminalOkutmasi(' rp : 7 ')).toEqual({ tur: 'kart', kartId: 7 });
    // Basılı refakat kartı özet kod taşır (3542 dilim 2): kart yine kart sayılır, UE özet kodu sayılmaz.
    expect(terminalOkutmasi('CM1/RP:12/PRC:ORN-P1/REV:A/LOT:ORN-LT-1/ADT:50/BT:261122')).toEqual({ tur: 'kart', kartId: 12 });
    expect(terminalOkutmasi('CM1/RP:12/+3').tur).toBe('kart');
    expect(terminalOkutmasi('CM1/UE:142/REV:B').tur).toBe('baska');
    // 3758 b: elle yazılan gruplu ve tireli kod da kart sayılır.
    for (const ham of ['RP-12', 'rp 12', 'RP12', 'RP:I2']) expect(terminalOkutmasi(ham)).toEqual({ tur: 'kart', kartId: 12 });
    for (const ham of ['RP:abc', 'RP:', 'RP-1A', 'RP:-3', 'RP:12a', 'UE:4', 'RP:1234567890']) expect(terminalOkutmasi(ham).tur).toBe('baska');
  });
});

function Deneme({ etkin, okundu }: { etkin: boolean; okundu: (k: string) => boolean | void }) {
  useElOkuyucu(etkin, okundu);
  return <><input aria-label="alan" /><button type="button">dugme</button></>;
}
const okut = (hedef: Element, metin: string) => { for (const c of [...metin, 'Enter']) fireEvent.keyDown(hedef, { key: c }); };

describe('4595 a: üretim etiketi işi açar', () => {
  it('malzeme kimlikli, UE alanlı özet kod üretim etiketidir; UE alanı olmayan malzeme kodu girdi etiketi kalır', () => {
    expect(terminalOkutmasi('CM1/MLZ:901/UE:8/ADT:40/OP:20/LOT:ORN-LT-1/BT:261217')).toEqual({ tur: 'uretim', emirId: 8, lotNo: 'ORN-LT-1', kod: 'CM1/MLZ:901/UE:8/ADT:40/OP:20/LOT:ORN-LT-1/BT:261217' });
    expect(terminalOkutmasi('CM1/MLZ:901/UE:8/ADT:40')).toMatchObject({ tur: 'uretim', emirId: 8, lotNo: null });
    expect(terminalOkutmasi('CM1/MLZ:901/SK:ORN-1').tur).toBe('etiket');
    expect(terminalOkutmasi('CM1/MLZ:901/UE:abc').tur).toBe('etiket');
  });
  it('etiket emrin lotu eşleşen kaydına çevrilir; belirsizse null', () => {
    const k = (id: number, uretimEmriId: number, lotNo: string | null, istasyondaSatirVar = false) => ({ id, uretimEmriId, lotNo, istasyondaSatirVar });
    const l = [k(1, 8, 'ORN-LT-1'), k(2, 8, 'orn-lt-2'), k(3, 9, 'ORN-LT-1')];
    expect(uretimEtiketiKarti({ emirId: 8, lotNo: 'ORN-LT-2' }, l)?.id).toBe(2);
    expect(uretimEtiketiKarti({ emirId: 8, lotNo: 'ORN-LT-9' }, l)).toBeNull();
    expect(uretimEtiketiKarti({ emirId: 9, lotNo: null }, l)?.id).toBe(3);
    expect(uretimEtiketiKarti({ emirId: 8, lotNo: null }, l)).toBeNull();
    const ul = [{ id: 4, uretimEmriId: 8, etiket: 'UL-2600004', lotNo: 'ORN-LT-1' }, { id: 5, uretimEmriId: 8, etiket: 'UL-2600005', lotNo: 'ORN-LT-1' }];
    expect(etiketinYerelKarti({ emirId: 8, lotNo: 'UL-2600005' }, ul)?.id).toBe(5);
    expect(etiketinYerelKarti({ emirId: 8, lotNo: 'ORN-LT-1' }, ul)).toBeNull();
    expect(etiketinYerelKarti({ emirId: null, lotNo: 'UL-2600005' }, ul)).toBeNull();
    expect(terminalOkutmasi('CM1/TS:70/UE:8/LOT:UL-2600005')).toEqual({ tur: 'teslim', kod: 'CM1/TS:70/UE:8/LOT:UL-2600005', emirId: 8, lotNo: 'UL-2600005' });
    expect(uretimEtiketiKarti({ emirId: 8, lotNo: null }, [k(1, 8, 'A'), k(2, 8, 'B', true)])?.id).toBe(2);
  });
});

describe('useElOkuyucu', () => {
  it('fabrika ayarındaki okuyucunun Türkçe Q klavyede yazdığı "RPŞ37" terminale "RP:37" olarak gelir', () => {
    const okundu = vi.fn();
    render(<Deneme etkin okundu={okundu} />);
    okut(document.body, 'RPŞ37');
    expect(okundu).toHaveBeenCalledWith('RP:37');
    expect(terminalOkutmasi('RP:37')).toEqual({ tur: 'kart', kartId: 37 });
  });
  it('odak düğmedeyken okutmayı alır; Enter düğmeyi tıklamaz', () => {
    const okundu = vi.fn();
    const tikla = vi.fn();
    const { getByRole } = render(<Deneme etkin okundu={okundu} />);
    const d = getByRole('button');
    d.addEventListener('keydown', tikla);
    d.focus();
    okut(d, 'RP:7');
    expect(okundu).toHaveBeenCalledWith('RP:7');
    expect(tikla).toHaveBeenCalledTimes(4);
  });
  it('yazı alanındaki tuşlar alanındır; kapalıyken dinlemez (reddedilen)', () => {
    const okundu = vi.fn();
    const { getByRole, rerender } = render(<Deneme etkin okundu={okundu} />);
    okut(getByRole('textbox'), 'RP:7');
    expect(okundu).not.toHaveBeenCalled();
    rerender(<Deneme etkin={false} okundu={okundu} />);
    okut(document.body, 'RP:7');
    expect(okundu).not.toHaveBeenCalled();
  });
  it('okundu false dönerse okutma terminalin değildir: Enter durdurulmaz, kabuk alır (1898)', () => {
    const kabuk = vi.fn();
    window.addEventListener('keydown', kabuk);
    const okundu = vi.fn(() => false);
    render(<Deneme etkin okundu={okundu} />);
    okut(document.body, '0004123456');
    window.removeEventListener('keydown', kabuk);
    expect(okundu).toHaveBeenCalledWith('0004123456');
    expect(kabuk.mock.calls.at(-1)?.[0]).toMatchObject({ key: 'Enter', defaultPrevented: false });
  });
  it('ölçü kutusunda tanınan kod terminale gider ve kutuya geri al denir; ölçü değeri ve tanınmayan kod kutunundur (4870)', () => {
    const okundu = vi.fn();
    const geri = vi.fn();
    const enter = vi.fn();
    const { container } = render(<div data-olcu-girisi=""><Deneme etkin okundu={okundu} /></div>);
    const kutu = container.querySelector('input')!;
    container.addEventListener('tc-olcu-okutmasi-geri', (o) => geri((o as CustomEvent).detail));
    kutu.addEventListener('keydown', (o) => { if (o.key === 'Enter') enter(o.defaultPrevented); });
    okut(kutu, 'RPŞ7');
    expect(okundu.mock.calls).toEqual([['RP:7']]);
    expect(geri.mock.calls).toEqual([['RPŞ7']]);
    expect(enter).not.toHaveBeenCalled();
    okut(kutu, '20.015');
    okut(kutu, '0004123456');
    expect([okundu.mock.calls.length, geri.mock.calls.length]).toEqual([1, 1]);
    expect(enter.mock.calls).toEqual([[false], [false]]);
  });
});
