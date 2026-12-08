import { afterEach, describe, expect, test, vi } from 'vitest';
import { odakla } from './kaydet.ts';

// Odak zamanlayıcısı belge kapandıktan sonra tetiklenirse sessizce düşer (rastgele sırada test ortamı kapanınca "document is not defined").
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('odakla', () => {
  test('belge varken öğeye odak verir', () => {
    vi.useFakeTimers();
    const girdi = document.createElement('input');
    girdi.id = 'odak-deneme';
    document.body.append(girdi);
    odakla('odak-deneme');
    vi.runAllTimers();
    expect(document.activeElement).toBe(girdi);
    girdi.remove();
  });

  test('zamanlayıcı tetiklendiğinde belge yoksa hata atmaz', () => {
    vi.useFakeTimers();
    odakla('odak-deneme');
    vi.stubGlobal('document', undefined);
    expect(() => vi.runAllTimers()).not.toThrow();
  });
});
