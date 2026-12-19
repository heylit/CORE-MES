import { afterEach, describe, expect, test, vi } from 'vitest';
import { icerikBasinaKaydir } from './icerik-basi.ts';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

function kabuk(): { kap: HTMLElement; kaydir: ReturnType<typeof vi.fn> } {
  const kap = document.createElement('main');
  kap.className = 'tc-kabuk-icerik';
  document.body.appendChild(kap);
  const kaydir = vi.fn();
  kap.scrollTo = kaydir as unknown as typeof kap.scrollTo;
  return { kap, kaydir };
}

function boyla(e: HTMLElement, icerik: number, gorunen: number): void {
  Object.defineProperty(e, 'scrollHeight', { configurable: true, value: icerik });
  Object.defineProperty(e, 'clientHeight', { configurable: true, value: gorunen });
}

describe('icerikBasinaKaydir', () => {
  test('kabuk varsa içerik alanını en üste kaydırır, pencereyi değil', () => {
    const { kap, kaydir } = kabuk();
    const oge = document.createElement('div');
    kap.appendChild(oge);
    const pencere = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    icerikBasinaKaydir(oge, 'smooth');
    expect(kaydir).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(pencere).not.toHaveBeenCalled();
  });

  test('öge verilmezse sayfanın içerik alanı kaydırılır', () => {
    const { kaydir } = kabuk();
    icerikBasinaKaydir();
    expect(kaydir).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  test('ekranın kendi taşan kaydırma kabı varsa o kaydırılır; taşmayan kap atlanır', () => {
    const { kap, kaydir } = kabuk();
    const ekran = document.createElement('div');
    ekran.style.overflowY = 'auto';
    const serit = document.createElement('div');
    serit.style.overflowY = 'auto';
    boyla(ekran, 900, 400);
    boyla(serit, 40, 40);
    ekran.appendChild(serit);
    kap.appendChild(ekran);
    const ekranKaydir = vi.fn();
    ekran.scrollTo = ekranKaydir as unknown as typeof ekran.scrollTo;
    icerikBasinaKaydir(serit);
    expect(ekranKaydir).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
    expect(kaydir).not.toHaveBeenCalled();
  });

  test('kabuk dışında pencere kaydırılır', () => {
    const pencere = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    icerikBasinaKaydir(document.body);
    expect(pencere).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });
});
