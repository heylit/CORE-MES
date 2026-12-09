import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OperatorHazirligiCevabi, OperatorHazirlikMaddesi } from '#paylasilan/sozlesme/arkon.ts';
import { ApiHatasi, api } from '../../../../ortak/veri/api.ts';
import type { TmiAdim } from '../veri/depo.ts';
import { isHazirligi, useOperatorHazirligi, type IsHazirligi } from './operator-hazirligi.ts';
import { SonrakiHazirlik } from './Pencereler.tsx';
import type { Is } from './tipler.ts';

// 4272-1 (karar 07.12 madde 1, 2): sıradaki işin hazırlık listesi ve işaretleri sunucudan gelir; işaret sunucuya gider. Veriler ORN-.
const madde = (id: number, ad: string, tur: OperatorHazirlikMaddesi['tur'], ek: Partial<OperatorHazirlikMaddesi> = {}): OperatorHazirlikMaddesi =>
  ({ id, ad, aciklama: null, simge: 'check', sira: id * 10, acik: true, tur, surum: 1, ...ek });
const MADDELER = [madde(1, 'ORN malzeme', null), madde(2, 'ORN program', null), madde(3, 'ORN fırça', 'tesviye'), madde(4, 'ORN kapalı', null, { acik: false })];
const cevap = (isaretler: OperatorHazirligiCevabi['isler'][number]['isaretler'] = []): OperatorHazirligiCevabi =>
  ({ maddeler: MADDELER, isler: [{ isEmriId: 70, isaretler }] });
const ISARET_1 = { maddeId: 1, isaretli: true, sonOlay: 11, kisi: 'ORN Operatör', zaman: '2026-12-07T08:05:00Z' };
const pkg = (opType: string, isEmriId: number | null = 70) => ({ id: 'tmi-ie-70', opType, tmi: isEmriId === null ? { emirId: 7 } : { emirId: 7, isEmriId } }) as unknown as Is['pkg'];
const IS = { pkg: pkg('cnc') };

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('hazırlık hâli (4272-1)', () => {
  it('liste türe göre seçilir (türde madde yoksa genel), kapalı madde çıkar; x/y sunucu işaretinden; iş kimliği yoksa null', () => {
    const h = isHazirligi(cevap([ISARET_1]), IS, new Map())!;
    expect(h.maddeler.map((m) => m.madde.ad)).toEqual(['ORN malzeme', 'ORN program']);
    expect([h.x, h.y]).toEqual([1, 2]);
    expect(h.maddeler[0]).toMatchObject({ isaretli: true, gonderiliyor: false, kisi: 'ORN Operatör' });
    expect(isHazirligi(cevap(), { pkg: pkg('tesviye') }, new Map())!.maddeler.map((m) => m.madde.ad)).toEqual(['ORN fırça']);
    expect(isHazirligi(cevap(), { pkg: pkg('cnc', null) }, new Map())).toBeNull();
    expect(isHazirligi(undefined, IS, new Map())).toBeNull();
  });

  it('bekleyen işaret sunucu hâlinin önüne geçer ve "gönderiliyor" der', () => {
    const h = isHazirligi(cevap([ISARET_1]), IS, new Map([['70:1', { isEmriId: 70, maddeId: 1, isaretli: false, beklenen: 11 }]]))!;
    expect(h.maddeler[0]).toMatchObject({ isaretli: false, gonderiliyor: true, kisi: null });
    expect(h.x).toBe(0);
  });
});

describe('işaret gönderme (4272-1)', () => {
  let istemci: QueryClient;
  const sar = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>;
  beforeEach(() => { istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
  const kur = (bildir = vi.fn<(m: string) => void>()) => {
    const okuma = vi.spyOn(api, 'get').mockResolvedValue(cevap([ISARET_1]));
    const isler = [IS];
    const r = renderHook(() => useOperatorHazirligi(isler, bildir), { wrapper: sar });
    return { r, okuma, bildir };
  };

  it('okuma ekrandaki işlerin kimlikleriyle gider; işaret son olayla (beklenen) gönderilir ve cevap hâli günceller', async () => {
    const { r, okuma } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)?.x).toBe(1));
    expect(okuma).toHaveBeenCalledWith('/arkon/operator-hazirligi?isEmriIdleri=70');
    let bitir: (v: unknown) => void = () => undefined;
    const yazma = vi.spyOn(api, 'post').mockImplementation(() => new Promise((ok) => { bitir = ok; }));
    act(() => r.result.current.degistir(IS, 1));
    expect(yazma).toHaveBeenCalledWith('/arkon/operator-hazirligi/70/isaretle', { maddeId: 1, isaretli: false, beklenen: 11 }, expect.objectContaining({ istekKimligi: expect.any(String) }));
    expect(r.result.current.hali(IS)!.maddeler[0]).toMatchObject({ isaretli: false, gonderiliyor: true });
    act(() => r.result.current.degistir(IS, 1));
    expect(yazma).toHaveBeenCalledTimes(1);
    expect(r.result.current.hali(IS)!.maddeler[0]).toMatchObject({ isaretli: false, gonderiliyor: true });
    await act(async () => { bitir({ isEmriId: 70, isaretler: [{ ...ISARET_1, isaretli: false, sonOlay: 12 }] }); await Promise.resolve(); });
    await waitFor(() => expect(r.result.current.bekleyenSayisi).toBe(0));
    expect(r.result.current.hali(IS)!.maddeler[0]).toMatchObject({ isaretli: false, gonderiliyor: false });
  });

  it('409 kalıcıdır: bekleyen düşer, ileti söylenir, liste yeniden okunur', async () => {
    const { r, okuma, bildir } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)).not.toBeNull());
    vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Başka cihazda değişti · liste yenilendi.' }));
    act(() => r.result.current.degistir(IS, 2));
    await waitFor(() => expect(bildir).toHaveBeenCalledWith('Başka cihazda değişti · liste yenilendi.'));
    expect(r.result.current.bekleyenSayisi).toBe(0);
    await waitFor(() => expect(okuma).toHaveBeenCalledTimes(2));
  });

  it.each([[404, 'BULUNAMADI', 'İş bulunamadı.'], [400, 'DOGRULAMA', 'Madde bu işin listesinde değil.'], [403, 'YETKI_YOK', 'Yetkiniz yok.']] as const)('%i da kalıcıdır: bekleyen düşer, ileti söylenir, liste yeniden okunur (Test B3)', async (durum, kod, mesaj) => {
    const { r, okuma, bildir } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)).not.toBeNull());
    vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(durum, { kod, mesaj }));
    act(() => r.result.current.degistir(IS, 2));
    await waitFor(() => expect(bildir).toHaveBeenCalledWith(mesaj));
    expect(r.result.current.bekleyenSayisi).toBe(0);
    await waitFor(() => expect(okuma).toHaveBeenCalledTimes(2));
  });

  it('bağlantı yokken işaret bekler; bağlantı dönünce aynı hedef hâlle yeniden gider', async () => {
    const { r, bildir } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)).not.toBeNull());
    const yazma = vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiHatasi(500, null)).mockRejectedValueOnce(new ApiHatasi(500, null))
      .mockRejectedValueOnce(new ApiHatasi(500, null)).mockResolvedValue({ isEmriId: 70, isaretler: [ISARET_1, { ...ISARET_1, maddeId: 2, sonOlay: 13 }] });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      act(() => r.result.current.degistir(IS, 2));
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect(yazma).toHaveBeenCalledTimes(3);
      expect(r.result.current.hali(IS)!.maddeler[1]).toMatchObject({ isaretli: true, gonderiliyor: true });
      await act(async () => { window.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(10); });
    } finally { vi.useRealTimers(); }
    await waitFor(() => expect(r.result.current.bekleyenSayisi).toBe(0));
    expect(yazma.mock.calls.every((c) => JSON.stringify(c[1]) === JSON.stringify({ maddeId: 2, isaretli: true, beklenen: null }))).toBe(true);
    expect(bildir).not.toHaveBeenCalled();
    expect(r.result.current.hali(IS)!.x).toBe(2);
  });

  it('ağ ya da sunucu hatasında yeniden deneme aralığı her seferinde iki katına çıkar; bağlantı dönünce hemen denenir (Risk N3)', async () => {
    const { r } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)).not.toBeNull());
    const yazma = vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(500, null));
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      act(() => r.result.current.degistir(IS, 2));
      const ilerle = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
      await ilerle(4_000);
      expect(yazma).toHaveBeenCalledTimes(3);
      // İlk bekleme 15 sn: 15. saniyedeki aralık erken kalır, 30. saniyede gider; ikinci bekleme 30 sn (63. sn), 75. saniyede gider.
      await ilerle(25_000);
      expect(yazma).toHaveBeenCalledTimes(3);
      await ilerle(5_000);
      expect(yazma).toHaveBeenCalledTimes(6);
      await ilerle(40_000);
      expect(yazma, 'ikinci bekleme dolmadan yeniden gitmez').toHaveBeenCalledTimes(6);
      await ilerle(9_000);
      expect(yazma).toHaveBeenCalledTimes(9);
      await act(async () => { window.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(4_000); });
      expect(yazma).toHaveBeenCalledTimes(12);
      expect(r.result.current.bekleyenSayisi).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it('art arda geçici hatada bekleme 5 dakikada kalır (Test tur 2)', async () => {
    const { r } = kur();
    await waitFor(() => expect(r.result.current.hali(IS)).not.toBeNull());
    const yazma = vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(503, null));
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const gidis: number[] = [];
    try {
      act(() => r.result.current.degistir(IS, 2));
      // Her gönderim üç deneme (tekrar korumalı gönderim) yapar; gönderimin başladığı saniye kaydedilir.
      for (let t = 0; t <= 1_500; t += 5) {
        const once = yazma.mock.calls.length;
        await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
        if (yazma.mock.calls.length > once && once % 3 === 0) gidis.push(t);
      }
    } finally { vi.useRealTimers(); }
    const araliklar = gidis.slice(1).map((x, i) => x - gidis[i]!);
    expect(araliklar.slice(-2).every((a) => a >= 300 && a <= 320), araliklar.join(',')).toBe(true);
  });
});

describe('"Sıradaki işe hazırlan" penceresi (4272-1)', () => {
  const IS_TAM = { no: 'ORN-IE-2', op: 'Op 20', part: 'ORN parça', pkg: { rev: 'B' }, due: '2026-12-31' } as unknown as Is;
  const hali = (ek: Partial<IsHazirligi['maddeler'][number]>[] = [{}, {}]): IsHazirligi => {
    const maddeler = ek.map((e, i) => ({ madde: MADDELER[i]!, isaretli: false, gonderiliyor: false, kisi: null, zaman: null, ...e }));
    return { maddeler, x: maddeler.filter((m) => m.isaretli).length, y: maddeler.length };
  };
  const ac = (ek: Partial<Parameters<typeof SonrakiHazirlik>[0]> = {}) => {
    const degistir = vi.fn<(id: number) => void>();
    render(<SonrakiHazirlik is={IS_TAM} hazirlik={hali()} bagli ileti={null} talimatlar={null} kapat={() => undefined} degistir={degistir} {...ek} />);
    return degistir;
  };

  it('başlık iş no ile; sayaç x/y; işaretli madde kim ve saatle; dokunuş maddeyi değiştirir', () => {
    const degistir = ac({ hazirlik: hali([{ isaretli: true, kisi: 'ORN Operatör', zaman: '2026-12-07T08:05:00Z' }, {}]) });
    expect(screen.getByRole('dialog', { name: /ORN-IE-2 · Sıradaki işe hazırlan/ })).toBeTruthy();
    expect(screen.getByText(/Termin 31\.12\.2026/)).toBeTruthy();
    expect(screen.getByText('Hazırlık 1/2')).toBeTruthy();
    const kutular = screen.getAllByRole('checkbox');
    expect(kutular.map((k) => k.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(kutular[0]!.textContent).toContain('ORN Operatör · ');
    fireEvent.click(kutular[1]!);
    expect(degistir).toHaveBeenCalledWith(2);
  });

  it('bağlantı yokken bekleyen işaret "Gönderiliyor" ve şeritle görünür; ileti şeritte söylenir', () => {
    ac({ hazirlik: hali([{ isaretli: true, gonderiliyor: true }, {}]), bagli: false, ileti: 'Başka cihazda değişti · liste yenilendi.' });
    expect(screen.getAllByRole('checkbox')[0]!.textContent).toContain('Gönderiliyor');
    expect(screen.getByText(/Bağlantı yok · işaretler bağlantı gelince gönderilir/)).toBeTruthy();
    expect(screen.getByText('Başka cihazda değişti · liste yenilendi.')).toBeTruthy();
  });

  it('boş liste yöneticiye yolu söyler; okunamayan liste ayrı söylenir', () => {
    ac({ hazirlik: hali([]) });
    expect(screen.getByText(/hazırlık maddesi tanımlı değil/)).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    cleanup();
    ac({ hazirlik: null });
    expect(screen.getByText('Hazırlık listesi okunamadı.')).toBeTruthy();
  });

  it('Proses ön hazırlık talimatları ayrı bölümde, sayaca girmez; dokununca açıklama açılır', () => {
    const t = (id: number, ad: string, asama: TmiAdim['asama'], aciklama: string | null = null): TmiAdim => ({ id, sira: id, ad, aciklama, tamam: false, asama });
    ac({ talimatlar: [t(5, 'ORN aparatı hazırla', 'on_hazirlik', 'ORN aparat rafı 3'), t(6, 'ORN sıfırı probla', 'hazirlik')] });
    expect(screen.getByText('Ön hazırlık talimatları (Proses) · sayaca girmez')).toBeTruthy();
    expect(screen.queryByText('ORN sıfırı probla')).toBeNull();
    expect(screen.getByText('Hazırlık 0/2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /ORN aparatı hazırla/ }));
    expect(screen.getByText('ORN aparat rafı 3')).toBeTruthy();
  });
});
