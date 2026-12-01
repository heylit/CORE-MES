import { describe, expect, it } from 'vitest';
import { IKINCI_MENULER, SAYFALAR, menudeGorunur } from '#paylasilan/sayfalar.ts';
import { rotalar } from './rotalar.tsx';

// 4071: ayrı Kuyruk sayfası kalktı. İşlem (sayfa.kuyruk) Plan Kuyruğu'nu salt okunur görmektir; Üretim Hazırlık'ı da açar (4082,
// ekran yeni/ArkonYeni.test.tsx). /kuyruk yer imi Plan Kuyruğu'na gider.
describe('Kuyruk sayfası (4071)', () => {
  it('işlem kayıtlı kalır ama ana menüde satırı ve kendi ikinci menüsü yoktur', () => {
    const sayfa = SAYFALAR.find((s) => s.yol === '/kuyruk');
    expect(sayfa?.islem).toBe('sayfa.kuyruk');
    expect(sayfa !== undefined && menudeGorunur(sayfa)).toBe(false);
    expect(IKINCI_MENULER.some((m) => (m.kok as string) === '/kuyruk')).toBe(false);
    expect(rotalar.find((r) => r.yol === '/kuyruk')?.ekran).toBeDefined();
  });
});
