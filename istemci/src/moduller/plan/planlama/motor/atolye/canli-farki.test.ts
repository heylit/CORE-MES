import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { api } from '../../../../../ortak/veri/api.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
import { FARK_BEKLEME_MS, useCanliFarki } from './canli-farki.ts';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const CEVAP = { planSurumu: 3, ayni: false, yayinda: false, guncel: true, tasinan: 1, tezgah: 1, sira: 0, yeni: 0, eksik: 0, isler: [], yazilamaz: [] };
const YOL = '/plan/planlama-calismasi/canli-farki?taslak=1';
const ac = (ilk: Partial<Parameters<typeof useCanliFarki>[0]> = {}) => {
  const taban = { calisma: {} as PlanlamaCalismasi, canliSurum: 3, taslakSurumu: null, bekle: false, ...ilk };
  return { ...renderHook((a: Parameters<typeof useCanliFarki>[0]) => useCanliFarki(a), { initialProps: taban }), taban };
};
const ilerle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('useCanliFarki', () => {
  it('açılışta hemen okur; çalışma değişince kayıt beklemesinden sonra bir kez yeniden okur; okunamazsa son bilinen kalır ama güncel sayılmaz', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockResolvedValue(CEVAP as never);
    const { result, rerender, taban } = ac();
    expect(result.current).toMatchObject({ cevap: undefined, guncel: false, hata: null });
    await ilerle(0);
    expect(result.current).toMatchObject({ cevap: CEVAP, guncel: true });
    expect(get.mock.calls).toEqual([[YOL]]);
    const YENI = { ...CEVAP, tasinan: 2 };
    get.mockResolvedValue(YENI as never);
    rerender({ ...taban, calisma: {} as PlanlamaCalismasi });
    expect(result.current).toMatchObject({ cevap: CEVAP, guncel: false });
    rerender({ ...taban, calisma: {} as PlanlamaCalismasi });
    await ilerle(FARK_BEKLEME_MS - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await ilerle(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ cevap: YENI, guncel: true });
    get.mockRejectedValue(new Error('yok'));
    rerender({ ...taban, calisma: {} as PlanlamaCalismasi });
    await ilerle(FARK_BEKLEME_MS);
    expect(result.current).toMatchObject({ cevap: YENI, guncel: false });
    expect(result.current.hata).not.toBeNull();
    get.mockResolvedValue(CEVAP as never);
    act(() => { result.current.yenile(); });
    await ilerle(0);
    expect(result.current).toMatchObject({ cevap: CEVAP, guncel: true, hata: null });
  });

  it('4837: canlı ya da taslak sürümü değişince beklemeden yeniden okur', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockResolvedValue(CEVAP as never);
    const { result, rerender, taban } = ac();
    await ilerle(0);
    rerender({ ...taban, canliSurum: 4 });
    expect(result.current.guncel).toBe(false);
    await ilerle(0);
    rerender({ ...taban, canliSurum: 4, taslakSurumu: 1 });
    await ilerle(0);
    expect(get).toHaveBeenCalledTimes(3);
    expect(result.current.guncel).toBe(true);
  });

  it('taslak yazılırken ya da dizilirken okumaz ve eldeki cevap güncel sayılmaz; bitince okur', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockResolvedValue(CEVAP as never);
    const { result, rerender, taban } = ac();
    await ilerle(0);
    rerender({ ...taban, bekle: true, taslakSurumu: 1 });
    await ilerle(FARK_BEKLEME_MS);
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current.guncel).toBe(false);
    rerender({ ...taban, bekle: false, taslakSurumu: 2 });
    await ilerle(0);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current.guncel).toBe(true);
  });

  it('4837: canlı sürüm değişince beklemeden yeniden okur', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockResolvedValue(CEVAP as never);
    const { result, rerender, taban } = ac();
    await ilerle(0);
    get.mockResolvedValue({ ...CEVAP, planSurumu: 4, ayni: true, yayinda: true, tasinan: 0, tezgah: 0 } as never);
    rerender({ ...taban, canliSurum: 4 });
    await ilerle(0);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ guncel: true, cevap: { planSurumu: 4, yayinda: true } });
  });
});
