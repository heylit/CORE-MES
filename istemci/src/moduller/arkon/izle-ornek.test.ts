import { afterEach, expect, it, vi } from 'vitest';
import { ornekler } from './izle-ornek.ts';

afterEach(() => { vi.useRealTimers(); });

it.each(['2026-12-26T09:00:00Z', '2027-09-30T20:30:00Z'])('örnek işlerin termini gösterimin açıldığı günden sonradır (%s)', (an) => {
  vi.useFakeTimers({ now: new Date(an) });
  const cevap = ornekler['uretim-terminali']!(0).cevapla({ yontem: 'GET', yol: '/arkon/belgeler/pkgs', arama: new URLSearchParams(), govde: undefined }) as { belgeler: { govde: { due: string } }[] };
  const terminler = cevap.belgeler.map((b) => b.govde.due);
  expect(terminler).toHaveLength(3);
  for (const t of terminler) {
    expect(t).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t > an.slice(0, 10), t).toBe(true);
  }
});

it('iş bitirilirken eksik adet sorulmaz: örnekte sonraki operasyona yalnız sayılmış parça gider', () => {
  expect(ornekler['uretim-terminali']!(3).cevapla({ yontem: 'GET', yol: '/arkon/bitis-eksigi', arama: new URLSearchParams({ paket: 'orn-is-1' }), govde: undefined })).toEqual({ eksik: null });
});
