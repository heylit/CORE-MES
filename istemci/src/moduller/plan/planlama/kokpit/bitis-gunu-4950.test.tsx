import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AdimPanosu } from './AdimPanosu.tsx';
import { EmirAdimlari } from './Yerlestirme.tsx';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';
import { siraKartlari } from './yerlestirme.ts';

afterEach(() => { cleanup(); });

// 4950 PL-5: iki günlük işin bitişi günüyle yazılır; yalnız saat yazılırsa iş birkaç saatlik okunur. Veriler uydurmadır.
const zaman = (t: number): string => `0${String(1 + Math.floor(t / 24))}.01 Pzt ${String(t % 24).padStart(2, '0')}:00`;
const is: KokpitIsi = { id: '1.10', job: '1', ad: 'Torna', m: 'T1', S: 10, C: 59, basladi: false, fason: false, kilitli: false, sira: 0 };
const e: KokpitEmri = { id: '1', no: 'ORN-UE-1', urun: 'ORN-Flanş', adet: 8, termin: 90, bitis: 59, durum: 'iyi', gecikme: null, adimlar: [{ id: '1.10', ad: 'Torna', adaylar: ['T1'] }] };
const model = (x: KokpitIsi): KokpitModeli => ({ simdi: 0, tezgahlar: [{ id: 'T1', kod: 'ORN-T1', ad: '', fason: false }], isler: { [x.id]: x }, emirler: [e], bas: 0, son: 336, acik: {}, durus: {} });

describe('bitiş günü (4950 PL-5)', () => {
  it('adım kartının zaman satırı', () => {
    const satir = (C: number): string => {
      const x = { ...is, C };
      const { unmount } = render(<AdimPanosu kip="kart" m={model(x)} e={e} x={x} zaman={zaman} />);
      const yazi = document.querySelector('[data-pano="zaman"]')?.textContent ?? '';
      unmount();
      return yazi;
    };
    expect(satir(13)).toContain('10:00 – 13:00');
    expect(satir(59)).toContain('– 03.01 Pzt 11:00');
  });

  it('emrin adım listesi', () => {
    const m = model(is);
    render(<EmirAdimlari m={m} kart={siraKartlari(m)[0]!} zaman={zaman} uygula={vi.fn()} surum={4} adimAc={vi.fn()} ilkGorunum="akis" />);
    expect(document.querySelector('button[data-adim="1.10"][data-yer]')?.textContent).toContain('10:00 → 03.01 Pzt 11:00');
  });
});
