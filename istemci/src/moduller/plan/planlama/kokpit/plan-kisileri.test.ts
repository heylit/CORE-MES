import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { ornekCalisma } from '../motor/ornek.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { usePlanKisileri } from './plan-kisileri.ts';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Örnek çalışma: kişi 4'ün vardiyası 1 (08:00–16:00), 2-4 Kasım izinli; kişi 13'ün vardiyası yok.
describe('plan kişileri (4766)', () => {
  const cevapla = (durum: number, govde: unknown): void => { vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } })); };
  const gun = (c: PlanlamaCalismasi, t: string): number => Math.round((Date.parse(t) - Date.parse(String((c.D as unknown as { meta: { baslangic: string } }).meta.baslangic).slice(0, 10))) / 86_400_000);

  it('vardiya ve izin çalışmadan, baktığı makineler atamadan okunur; henüz başlamayan atama sayılmaz', async () => {
    cevapla(200, { kisiler: [{ kisiId: 4, makineId: 1, baslayacak: false }, { kisiId: 4, makineId: 3, baslayacak: false }, { kisiId: 4, makineId: 2, baslayacak: true }] });
    const c = ornekCalisma();
    const { result } = renderHook(() => usePlanKisileri(c, true));
    await waitFor(() => { expect(result.current.kisiler.find((k) => k.id === '4')?.makineler).toEqual(['1', '3']); });
    const dort = result.current.kisiler.find((k) => k.id === '4')!, onuc = result.current.kisiler.find((k) => k.id === '13')!;
    expect([dort.ad, dort.vardiya, onuc.vardiya]).toEqual(['Örnek Operatör Bir', '08:00–16:00', null]);
    expect(['2026-11-01', '2026-11-02', '2026-11-04', '2026-11-05'].map((t) => dort.izinli(gun(c, t)))).toEqual([false, true, true, false]);
    expect(onuc.izinli(gun(c, '2026-11-02'))).toBe(false);
    expect(result.current.atamaOkunamadi).toBe(false);
  });

  it('atama okunamazsa kişiler yine gelir, makineleri boştur ve okunamadığı bildirilir', async () => {
    cevapla(403, { kod: 'YETKI_YOK', mesaj: 'yetki yok' });
    const c = ornekCalisma();
    const { result } = renderHook(() => usePlanKisileri(c, true));
    await waitFor(() => { expect(result.current.atamaOkunamadi).toBe(true); });
    expect(result.current.kisiler.find((k) => k.id === '4')).toMatchObject({ vardiya: '08:00–16:00', makineler: [] });
  });
});
