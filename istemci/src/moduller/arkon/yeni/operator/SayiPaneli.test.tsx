import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { bosIs } from './kurallar.ts';
import type { CevrimOlcer } from './Parcalar.tsx';
import { SayiPaneli } from './SayiPaneli.tsx';

// 4052 a: sayaç halka değil sayı paneli; sayılar ve hesap halkadakiyle aynı, çevrim ışığı çubuğun altında ince şerit.

afterEach(() => { cleanup(); });

const olcer = (gecen: number): CevrimOlcer => ({ gecen: () => gecen, son: () => 0, sayac: () => 0 });
const is = (ek: Partial<ReturnType<typeof bosIs>>) => ({ ...bosIs({ l: 'Deneme' }), target: 10, good: 2, cycle: 30, ...ek });

describe('Sayı paneli', () => {
  it('büyük sayı, hedef, yüzde ve kalan; ilerleme çubuğu iyi oranıyla dolar', () => {
    const { container } = render(<SayiPaneli is={is({ empty: false, target: 15, good: 10, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-sayi')?.textContent).toBe('10');
    expect(container.querySelector('.tc-sp-hedef')?.textContent).toBe('/ 15 adet');
    expect(container.querySelector('.tc-sp-yuzde')?.textContent).toBe('%66 · 5 kaldı');
    expect(container.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('66');
    expect(Number(container.querySelector('.tc-sp-iyi')?.getAttribute('width'))).toBeCloseTo(66.67, 1);
    expect(container.querySelector('.tc-ay1-kadran, svg circle')).toBeNull();
  });
  it('kalan hedef eksi sağlamdır; hurda kalanı düşürmez, çubukta kırmızı parça olur', () => {
    const { container } = render(<SayiPaneli is={is({ empty: false, target: 40, good: 38, scrap: 2, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-yuzde')?.textContent).toBe('%95 · 2 kaldı');
    expect(container.querySelector('.tc-sp-yan')?.textContent).toBe('Hurda2');
    expect(container.querySelector('.tc-sp-hurda')).not.toBeNull();
  });
  it('CORE işinde yan sayı Hatalı (1188): iyi ve kalanı değiştirmez; bilinmiyorsa tire', () => {
    const { container } = render(<SayiPaneli is={is({ empty: false, target: 40, good: 38, scrap: 0, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} hatali={4} />);
    expect(container.querySelector('.tc-sp-yan')?.textContent).toBe('Hatalı4');
    expect(container.querySelector('.tc-sp-yuzde')?.textContent).toBe('%95 · 2 kaldı');
    cleanup();
    const bos = render(<SayiPaneli is={is({ empty: false, target: 40, good: 38, scrap: 0, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} hatali={null} />);
    expect(bos.container.querySelector('.tc-sp-yan')?.textContent).toBe('Hatalı—');
  });
  it('CORE işinde çubuğun kırmızı parçası Hatalı adetinden çizilir, işin hurda alanından değil', () => {
    const { container } = render(<SayiPaneli is={is({ empty: false, target: 40, good: 20, scrap: 0, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} hatali={4} />);
    expect(Number(container.querySelector('.tc-sp-hurda')?.getAttribute('x'))).toBeCloseTo(50, 1);
    expect(Number(container.querySelector('.tc-sp-hurda')?.getAttribute('width'))).toBeCloseTo(10, 1);
  });
  it('çok küçük hurda payı da çubukta görünür (en az bir birim)', () => {
    const { container } = render(<SayiPaneli is={is({ empty: false, target: 1000, good: 10, scrap: 1, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(Number(container.querySelector('.tc-sp-hurda')?.getAttribute('width'))).toBe(1);
  });
  it('sağlam sayısı değişince sayı zıplar; ilk çizimde zıplamaz', () => {
    const { container, rerender } = render(<SayiPaneli is={is({ empty: false, good: 2, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-sayi')?.classList.contains('tc-ay1-zipla')).toBe(false);
    rerender(<SayiPaneli is={is({ empty: false, good: 3, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-sayi')?.textContent).toBe('3');
    expect(container.querySelector('.tc-sp-sayi')?.classList.contains('tc-ay1-zipla')).toBe(true);
  });
  it('hedefsiz işte hedef ve kalan uydurulmaz', () => {
    const { container } = render(<SayiPaneli is={{ ...is({ cycle: 0 }), empty: true, target: 0, good: 0 }} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-hedef')?.textContent).toBe('/ — adet');
    expect(container.querySelector('.tc-sp-yuzde')?.textContent).toBe('—');
    expect(container.querySelector('[role="meter"]')).toBeNull();
    expect(container.querySelector('.tc-sp-cubuk')?.getAttribute('aria-hidden')).toBe('true');
  });
  it('düzeltme yetkisinde sayıya dokunmak düzeltmeyi açar; yoksa düğme yok', () => {
    const duzelt = vi.fn();
    const { container, getByRole } = render(<SayiPaneli is={is({ empty: false, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={duzelt} cevrim={olcer(0)} />);
    fireEvent.click(getByRole('button', { name: 'Sağlam 2, sayıyı düzelt' }));
    expect(duzelt).toHaveBeenCalledTimes(1);
    cleanup();
    const yok = render(<SayiPaneli is={is({ empty: false, cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(yok.container.querySelector('button')).toBeNull();
    expect(container).toBeTruthy();
  });
});

describe('Sayı paneli çevrim şeridi', () => {
  it('çalışan işte ilerler, çevrim süresi değişkenle verilir', () => {
    const { container } = render(<SayiPaneli is={is({ state: 'running' })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(5000)} />);
    expect(container.querySelector('.tc-sp')?.hasAttribute('data-calisiyor')).toBe(true);
    const dolgu = container.querySelector<HTMLElement>('.tc-sp-cevrim > i');
    expect(dolgu?.style.getPropertyValue('--tc-ay1-cevrim-sure')).toBe('30s');
    expect(dolgu?.style.getPropertyValue('--tc-ay1-cevrim-baslangic')).toBe('-5s');
    expect(dolgu?.hasAttribute('data-gec')).toBe(false);
  });
  it('süre aşılınca gecikme işareti alır; duraklayınca ilerlemez', () => {
    const gec = render(<SayiPaneli is={is({ state: 'running' })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(40000)} />);
    expect(gec.container.querySelector('.tc-sp-cevrim > i')?.hasAttribute('data-gec')).toBe(true);
    cleanup();
    const dur = render(<SayiPaneli is={is({ state: 'paused' })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(5000)} />);
    expect(dur.container.querySelector('.tc-sp')?.hasAttribute('data-calisiyor')).toBe(false);
    cleanup();
    // Duran işte süre aşılmış olsa da gecikme işareti yanmaz: gecikme yalnız çalışan işte sayılır.
    const durGec = render(<SayiPaneli is={is({ state: 'paused' })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(40000)} />);
    expect(durGec.container.querySelector('.tc-sp-cevrim > i')?.hasAttribute('data-gec')).toBe(false);
  });
  it('çevrim süresi yoksa şerit çizilmez', () => {
    const { container } = render(<SayiPaneli is={is({ state: 'running', cycle: 0 })} etiket="Sağlam" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-sp-cevrim')).toBeNull();
  });
});
