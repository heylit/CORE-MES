import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { ES_CIHAZ_BEKLEME_MS, ES_CIHAZ_TEKRAR_MS, useEsCihaz } from './es-cihaz.ts';

// 4754: bağlantı yokken okuma cihazdaki eski kopyayı verir; ekran ona indirilmez. Sahte depo, uydurma kimlik.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

function kur(online: boolean) {
  const d = { online, bildir: (() => undefined) as (m: unknown) => void, okurkenKop: false, okuma: 0 };
  const depo = {
    status: () => ({ mode: 'server', online: d.online }),
    Log: { bekleyenler: async () => [], on: () => () => undefined },
    Bus: { on: (f: (m: unknown) => void) => { d.bildir = f; return () => undefined; } },
    DB: { get: async () => { d.okuma++; if (d.okurkenKop) d.online = false; return null; } },
  } as unknown as ArkonDeposu;
  const uygula = vi.fn(() => true);
  renderHook(() => { useEsCihaz({ depo, istasyon: 'ORN-IST', kapali: false, etkin: () => 'a', paketler: () => ['a'], kuyruktanAcilanlar: () => [], iz: () => 'iz', uygula }); });
  return { d, uygula, bildir: () => { d.bildir({ type: '$db', store: 'results', id: 'a' }); } };
}

it.each([['okumadan önce', false], ['okuma sürerken', true]])('bağlantı %s koparsa okunan uygulanmaz; bağlantı gelince uygulanır', async (_ad, online) => {
  const { d, uygula, bildir } = kur(online);
  d.okurkenKop = online;
  bildir();
  await vi.advanceTimersByTimeAsync(ES_CIHAZ_BEKLEME_MS + ES_CIHAZ_TEKRAR_MS);
  expect(uygula).not.toHaveBeenCalled();
  expect(d.okuma > 0).toBe(online);
  d.okurkenKop = false;
  d.online = true;
  await vi.advanceTimersByTimeAsync(ES_CIHAZ_TEKRAR_MS);
  expect(uygula).toHaveBeenCalledTimes(1);
});
