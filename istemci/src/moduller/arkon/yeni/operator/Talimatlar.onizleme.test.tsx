import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type * as Baglam from '../veri/baglam.ts';
import type { TmiAdim } from '../veri/depo.ts';
import type { Pkg } from '../hazirlik/tipler.ts';
import { useTalimatOkuma } from '../hazirlik/TalimatSekmesi.tsx';
import { useTalimatlar } from './Talimatlar.tsx';

// 3614: önizleme talimat listesini okur ama işaret yazmaz. 5428: liste açık operasyonundur. Veriler uydurmadır (ORN-).
const tmiAdimlari = vi.fn<(emirId: number, isEmriId: number | null) => Promise<TmiAdim[]>>();
const tmiAdimIsaretle = vi.fn<(emirId: number, isEmriId: number | null, adimId: number, tamam: boolean) => Promise<TmiAdim[]>>();
const BAGLAM = { depo: { Server: { tmiAdimlari, tmiAdimIsaretle } } };
const DURUM = { mode: 'server' };
vi.mock('../veri/baglam.ts', async (asil) => ({
  ...(await asil<typeof Baglam>()),
  useArkon: () => BAGLAM,
  useArkonDurumu: () => DURUM,
}));
const madde = (id: number, ad: string): TmiAdim => ({ id, sira: 1, ad, aciklama: null, tamam: false, asama: 'hazirlik', zorunlu: true });
const LISTE: TmiAdim[] = [madde(1, 'ORN aparatı bağla')];
const OTEKI: TmiAdim[] = [madde(2, 'ORN kutula')];
function bekleyen<T>() {
  let coz!: (v: T) => void;
  let reddet!: (e: Error) => void;
  const soz = new Promise<T>((c, r) => { coz = c; reddet = r; });
  return { soz, coz, reddet };
}

afterEach(() => { cleanup(); tmiAdimlari.mockReset(); tmiAdimIsaretle.mockReset(); });

describe('useTalimatlar önizleme (3614)', () => {
  it('önizlemede liste okunur, işaretleme istek göndermez', async () => {
    tmiAdimlari.mockResolvedValue(LISTE);
    const { result } = renderHook(() => useTalimatlar(7, 70, true));
    await waitFor(() => { expect(result.current.liste).toEqual(LISTE); });
    act(() => { result.current.isaretle(1, true); });
    expect(tmiAdimlari).toHaveBeenCalledWith(7, 70);
    expect(tmiAdimIsaretle).not.toHaveBeenCalled();
    expect(result.current.liste).toEqual(LISTE);
  });

  it('önizleme dışında işaretleme açık operasyonla sunucuya gider', async () => {
    tmiAdimlari.mockResolvedValue(LISTE);
    tmiAdimIsaretle.mockResolvedValue([{ ...LISTE[0]!, tamam: true }]);
    const { result } = renderHook(() => useTalimatlar(7, 70, false));
    await waitFor(() => { expect(result.current.liste).toEqual(LISTE); });
    act(() => { result.current.isaretle(1, true); });
    expect(tmiAdimIsaretle.mock.calls).toEqual([[7, 70, 1, true, undefined]]);
  });
});

describe('aynı emirde operasyon değişince (5428)', () => {
  const kur = () => renderHook(({ ie }: { ie: number }) => useTalimatlar(7, ie, false), { initialProps: { ie: 70 } });

  it('eski liste bir çizimde bile kalmaz; eski operasyonun geç gelen listesi yenisini ezmez', async () => {
    const eski = bekleyen<TmiAdim[]>();
    tmiAdimlari.mockImplementation((_e, ie) => (ie === 70 ? eski.soz : Promise.resolve(OTEKI)));
    const { result, rerender } = kur();
    rerender({ ie: 80 });
    await waitFor(() => { expect(result.current.liste).toEqual(OTEKI); });
    await act(async () => { eski.coz(LISTE); await eski.soz; });
    expect(result.current.liste).toEqual(OTEKI);

    const goren: (TmiAdim[] | null)[] = [];
    tmiAdimlari.mockImplementation((_e, ie) => Promise.resolve(ie === 70 ? LISTE : OTEKI));
    const h = renderHook(({ ie }: { ie: number }) => { const t = useTalimatlar(7, ie, false); if (ie === 80) goren.push(t.liste); return t; }, { initialProps: { ie: 70 } });
    await waitFor(() => { expect(h.result.current.liste).toEqual(LISTE); });
    h.rerender({ ie: 80 });
    await waitFor(() => { expect(h.result.current.liste).toEqual(OTEKI); });
    expect(goren[0]).toBeNull();
    expect(goren.some((l) => l?.some((x) => x.id === 1))).toBe(false);
  });

  it('eski operasyonun reddi yeni ekranda yazmaz; "Geri al" işaretin operasyonuna gider', async () => {
    tmiAdimlari.mockImplementation((_e, ie) => Promise.resolve(ie === 70 ? LISTE : OTEKI));
    const isaret = bekleyen<TmiAdim[]>();
    tmiAdimIsaretle.mockReturnValueOnce(isaret.soz).mockResolvedValue(LISTE);
    const { result, rerender } = kur();
    await waitFor(() => { expect(result.current.liste).toEqual(LISTE); });
    const ilk = result.current;
    act(() => { ilk.isaretle(1, true); });
    rerender({ ie: 80 });
    await waitFor(() => { expect(result.current.liste).toEqual(OTEKI); });
    await act(async () => { isaret.reddet(new Error('ORN ret')); await isaret.soz.catch(() => undefined); });
    expect([result.current.hata, result.current.liste]).toEqual([null, OTEKI]);
    await act(async () => { ilk.geriAl(1); await Promise.resolve(); });
    expect(tmiAdimIsaretle.mock.lastCall).toEqual([7, 70, 1, false, undefined]);
  });

  it('Hazırlık\'taki Talimat sekmesi paketin operasyonunu okur, paket değişince eskisi kalmaz', async () => {
    tmiAdimlari.mockImplementation((_e, ie) => Promise.resolve(ie === 70 ? LISTE : OTEKI));
    const paket = (isEmriId: number) => ({ id: `tmi-ie-${String(isEmriId)}`, tmi: { emirId: 7, isEmriId } }) as unknown as Pkg;
    const { result, rerender } = renderHook(({ p }: { p: Pkg }) => useTalimatOkuma(p), { initialProps: { p: paket(70) } });
    await waitFor(() => { expect(result.current).toEqual({ tur: 'liste', liste: LISTE }); });
    rerender({ p: paket(80) });
    await waitFor(() => { expect(result.current).toEqual({ tur: 'liste', liste: OTEKI }); });
    expect(tmiAdimlari.mock.calls).toEqual([[7, 70], [7, 80]]);
  });
});
