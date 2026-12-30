// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientContext, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiHatasi } from '../../veri/api.ts';
import { ARALIK_MS, HAREKETSIZ_MS, NABIZ_MS, SEYREK_ARALIK_MS, TERK_MS, WidgetIstemcisi, WidgetYenileyici } from './yenileme.ts';

let ana: QueryClient;
let birak: (() => void) | undefined;
let gizli = false;
const oturum = vi.fn(() => Promise.resolve());

const dakika = async (ms = ARALIK_MS) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
function Widget({ ad, aralik = ARALIK_MS, masaustu, children }: { ad: string; aralik?: number; masaustu?: true; children: ReactNode }) {
  const [istemci] = useState(() => new WidgetIstemcisi(ana, ad, aralik, masaustu));
  return <QueryClientContext.Provider value={istemci}>{children}</QueryClientContext.Provider>;
}
function Sorgu({ uc, getir, enabled, sureli }: { uc: string; getir: () => Promise<unknown>; enabled?: boolean; sureli?: boolean }) {
  const s = useQuery({ queryKey: [uc], queryFn: getir, enabled, refetchInterval: 1_000, ...(sureli === false ? { staleTime: Infinity } : {}) });
  return <p>{uc}: {String(s.data ?? '-')}</p>;
}
const kur = (icerik: ReactNode, masaustu: Window | null = null, terkEdildi?: () => void) => {
  const r = render(<QueryClientProvider client={ana}>{icerik}</QueryClientProvider>);
  birak = new WidgetYenileyici(ana, { oturumuYenile: oturum, masaustu, terkEdildi }).basla();
  return r;
};

beforeEach(() => {
  vi.useFakeTimers();
  ana = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  gizli = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => gizli);
  oturum.mockClear();
});
afterEach(() => { birak?.(); cleanup(); ana.clear(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

describe('widget yenilemesi', () => {
  it('sorgunun kendi zamanlayıcısı değil tek zamanlayıcı getirir; aynı ucu okuyan iki widget tek istek açar', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<><Widget ad="a"><Sorgu uc="x" getir={getir} /></Widget><Widget ad="b"><Sorgu uc="x" getir={getir} /></Widget></>);
    await dakika(0);
    expect(getir).toHaveBeenCalledTimes(1);
    await dakika(30_000);
    expect(getir).toHaveBeenCalledTimes(1);
    await dakika(30_000 + NABIZ_MS);
    expect(getir).toHaveBeenCalledTimes(2);
  });

  it('istekler birer birer gider', async () => {
    let suren = 0; let enCok = 0;
    const getir = () => new Promise((coz) => { suren += 1; enCok = Math.max(enCok, suren); setTimeout(() => { suren -= 1; coz(1); }, 200); });
    kur(<>{['x', 'y', 'z'].map((u) => <Widget key={u} ad={u}><Sorgu uc={u} getir={getir} /></Widget>)}</>);
    await dakika(1_000);
    expect(ana.getQueryCache().getAll().every((q) => q.state.data === 1)).toBe(true);
    expect(enCok).toBe(1);
  });

  it('ağır kaynak beş dakikada bir yenilenir', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="plan" aralik={SEYREK_ARALIK_MS}><Sorgu uc="plan" getir={getir} /></Widget>);
    await dakika(SEYREK_ARALIK_MS - NABIZ_MS);
    expect(getir).toHaveBeenCalledTimes(1);
    await dakika(2 * NABIZ_MS);
    expect(getir).toHaveBeenCalledTimes(2);
  });

  it('kapalı sorgu ve süresiz taze veri hiç istenmez', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="a"><Sorgu uc="kapali" getir={getir} enabled={false} /><Sorgu uc="oturum" getir={getir} sureli={false} /></Widget>);
    await dakika(3 * ARALIK_MS);
    expect(getir).not.toHaveBeenCalled();
  });

  it('sekme gizliyken istek yoktur, dönünce hemen yenilenir', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="a"><Sorgu uc="x" getir={getir} /></Widget>);
    await dakika(0);
    gizli = true;
    await dakika(10 * ARALIK_MS);
    expect(getir).toHaveBeenCalledTimes(1);
    gizli = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await dakika(0);
    expect(getir).toHaveBeenCalledTimes(2);
  });

  it('bir saat dokunulmayan ekranda durur, dokununca sürer', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="a"><Sorgu uc="x" getir={getir} /></Widget>);
    await dakika(HAREKETSIZ_MS);
    const n = getir.mock.calls.length;
    await dakika(10 * ARALIK_MS);
    expect(getir).toHaveBeenCalledTimes(n);
    window.dispatchEvent(new Event('pointerdown'));
    await dakika(NABIZ_MS);
    expect(getir).toHaveBeenCalledTimes(n + 1);
  });

  it('kişi başka pencerede çalışıyorsa bir saatte durmaz (5645 T16)', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="a"><Sorgu uc="x" getir={getir} /></Widget>);
    await dakika(HAREKETSIZ_MS - ARALIK_MS);
    localStorage.setItem('tmi.son-dokunma', String(Date.now()));
    await dakika(5 * ARALIK_MS);
    const n = getir.mock.calls.length;
    await dakika(ARALIK_MS);
    expect(getir).toHaveBeenCalledTimes(n + 1);
    await dakika(HAREKETSIZ_MS);
    const duran = getir.mock.calls.length;
    await dakika(5 * ARALIK_MS);
    expect(getir).toHaveBeenCalledTimes(duran);
  });

  it('ilk yetki reddinde hepsi durur, oturum yeniden okunur, reddedilen kaynak bir daha sorulmaz', async () => {
    const red = vi.fn(() => Promise.reject(new ApiHatasi(403, null)));
    const iyi = vi.fn(() => Promise.resolve(1));
    kur(<><Widget ad="red"><Sorgu uc="a" getir={red} /></Widget><Widget ad="iyi"><Sorgu uc="b" getir={iyi} /></Widget></>);
    await dakika(0);
    expect(oturum).toHaveBeenCalledTimes(1);
    expect(iyi).not.toHaveBeenCalled();
    await dakika(5 * ARALIK_MS);
    expect(red).toHaveBeenCalledTimes(1);
    expect(iyi.mock.calls.length).toBeGreaterThan(1);
    expect(oturum).toHaveBeenCalledTimes(1);
  });

  it('sunucuya ulaşılamayınca sıradakiler denenmez, bir aralık sonra yeniden denenir', async () => {
    const dusen = vi.fn(() => Promise.reject(new Error('ağ')));
    const oteki = vi.fn(() => Promise.resolve(1));
    kur(<><Widget ad="a"><Sorgu uc="a" getir={dusen} /></Widget><Widget ad="b"><Sorgu uc="b" getir={oteki} /></Widget></>);
    await dakika(ARALIK_MS - NABIZ_MS);
    expect(dusen).toHaveBeenCalledTimes(1);
    expect(oteki).not.toHaveBeenCalled();
    await dakika(2 * NABIZ_MS);
    expect(oteki).toHaveBeenCalledTimes(1);
  });

  it('kişinin kendi kaydı veriyi eskitince aralık beklenmez', async () => {
    const getir = vi.fn(() => Promise.resolve(1));
    kur(<Widget ad="a"><Sorgu uc="x" getir={getir} /></Widget>);
    await dakika(0);
    await act(async () => { await ana.invalidateQueries({ queryKey: ['x'] }); });
    await dakika(NABIZ_MS);
    expect(getir).toHaveBeenCalledTimes(2);
  });

  it('masaüstü penceresi açıkken sekme gizlenirse yalnız oradaki widget yenilenir', async () => {
    const pencere = document.body.appendChild(document.createElement('iframe')).contentWindow!;
    vi.spyOn(pencere, 'setInterval').mockImplementation(((is: () => void, ms: number) => window.setInterval(is, ms)) as typeof pencere.setInterval);
    const masa = vi.fn(() => Promise.resolve(1));
    const sayfa = vi.fn(() => Promise.resolve(1));
    const terk = vi.fn();
    kur(<><Widget ad="m" masaustu><Sorgu uc="m" getir={masa} /></Widget><Widget ad="s"><Sorgu uc="s" getir={sayfa} /></Widget></>, pencere, terk);
    await dakika(0);
    gizli = true;
    await dakika(3 * ARALIK_MS);
    expect(masa.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(sayfa).toHaveBeenCalledTimes(1);
    // Bir saat dokunulmayan pencere durur; penceredeki basış da ekranın başında birinin olduğunu gösterir.
    await dakika(HAREKETSIZ_MS);
    const n = masa.mock.calls.length;
    await dakika(5 * ARALIK_MS);
    expect(masa).toHaveBeenCalledTimes(n);
    pencere.dispatchEvent(new Event('pointerdown'));
    await dakika(NABIZ_MS);
    expect(masa).toHaveBeenCalledTimes(n + 1);
    expect(terk).not.toHaveBeenCalled();
    await dakika(TERK_MS);
    expect(terk).toHaveBeenCalled();
  });
});
