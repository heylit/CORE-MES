import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { Liste } from './Liste.tsx';
import { modelKur } from './kurallar.ts';

afterEach(() => { cleanup(); });

// Örnek çalışma uydurmadır; ORN-2 geç emirdir. 4233 D1: telefonda tezgâh listesindeki iş satırı gecikmeyi Emirler kartıyla aynı kısa
// kuralla yazar ("1 gün geç"; "1 gün 6 sa geç" değil).
describe('Liste tezgâh gözü (4233 D1)', () => {
  it('geç emrin iş satırında gecikme kısa yazılır', () => {
    const c = ornekCalisma(), p = planOku(c), cx = derle(girdiKur(c, plandanBitenler(c, p))), m = modelKur(c, p, cx, (id) => `ORN-${id}`);
    const emirler = m.emirler.map((e) => (e.durum === 'gec' ? { ...e, gecikme: 30 } : e));
    const gec = emirler.find((e) => e.durum === 'gec');
    expect(gec).toBeDefined();
    const { container } = render(<Liste m={m} cx={cx} goz="T" emirler={emirler} secEmir={null} secIs={null} zaman={(t) => `01.01 ${String(Math.round(t))}`} sec={() => {}} />);
    const satirlar = [...container.querySelectorAll('li[data-liste-satir] small')].map((s) => s.textContent ?? '').filter((t) => t.includes('geç'));
    expect(satirlar.length).toBeGreaterThan(0);
    for (const t of satirlar) { expect(t).toContain('1 gün geç'); expect(t).not.toContain('6 sa'); }
  });
});
