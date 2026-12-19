import { afterEach, describe, expect, test, vi } from 'vitest';
import { sayfaBasinaDon } from './sayfa-basi.ts';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('sayfaBasinaDon', () => {
  test('kabuk varsa içerik alanını en üste kaydırır, pencereyi değil', () => {
    const kap = document.createElement('main');
    kap.className = 'tc-kabuk-icerik';
    document.body.appendChild(kap);
    const kaydir = vi.fn();
    kap.scrollTo = kaydir as unknown as typeof kap.scrollTo;
    const pencere = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    sayfaBasinaDon();
    expect(kaydir).toHaveBeenCalledWith({ top: 0 });
    expect(pencere).not.toHaveBeenCalled();
  });

  test('kabuk yoksa pencereyi kaydırır', () => {
    const pencere = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    sayfaBasinaDon();
    expect(pencere).toHaveBeenCalledWith({ top: 0 });
  });
});
