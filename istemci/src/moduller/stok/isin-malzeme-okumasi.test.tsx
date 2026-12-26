import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { isMalzemeleriAnahtari } from './is-malzeme-durumu.ts';
import { useIsinMalzemesi } from './isin-malzeme-ozeti.ts';

// Malzeme listesi istasyon başınadır: ekrana yeni gelen iş için liste ne zaman yeniden okunur. Emir ve istasyon numaraları uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Liste = (string | number)[];
const IST = 4;
const liste = (l: Liste) => ({ isler: l.map((x) => { const [emir, op] = String(x).split('/'); return {
  uretimEmriId: Number(emir), emirNo: `UE-ORN-${String(emir)}`, opNo: Number(op ?? 10), adimAd: 'x', calisiyor: false, siradaki: true, kalanAdet: 20,
  malzemeler: [{ malzemeId: 7, kod: 'ORN-HM', ad: 'ORN çubuk', birim: 'adet', birAdet: '1', gereken: '20.000', istasyonda: '20.000', emreVerilen: '0', yolda: '0', eksik: false, tasinan: false, yerler: [], istek: null }],
}; }) });
// Listenin her okuması elle bırakılır; sonuç null ise sunucu hata verir.
function ac(ilkIs: string) {
  const okumalar: ((l: Liste | null) => Promise<void>)[] = [];
  vi.stubGlobal('fetch', (adres: string) => {
    const yol = new URL(adres, 'http://x').pathname;
    const yanit = (g: unknown, kod = 200) => new Response(JSON.stringify(g), { status: kod, headers: { 'Content-Type': 'application/json' } });
    if (yol.endsWith('/is-malzemeleri')) return new Promise<Response>((r) => { okumalar.push(async (l) => { await act(async () => { r(l === null ? yanit({ kod: 'SUNUCU', mesaj: 'x' }, 500) : yanit(liste(l))); await new Promise((t) => { setTimeout(t, 20); }); }); }); });
    if (yol.endsWith('/istasyon-sepetleri')) return Promise.resolve(yanit({ istasyon: { id: IST, kod: 'IST-1', ad: 'x' }, gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] }));
    return Promise.resolve(yanit({ gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: IST, kod: 'IST-1', ad: 'x' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] }));
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(anahtarlar.oturum, { islemler: ['stok.istek'] });
  const sar = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>;
  const { result, rerender } = renderHook(({ is }: { is: string }) => { const [emir, op] = is.split('/'); return useIsinMalzemesi('IST-1', Number(emir), Number(op ?? 10), null); }, { wrapper: sar, initialProps: { is: ilkIs } });
  const hal = () => (result.current.hal === 'okundu' ? `${result.current.liste} ${String(result.current.ozet.girdi)}` : result.current.hal);
  // Dakikalık yenileme.
  const yenile = () => { act(() => { void istemci.refetchQueries({ queryKey: isMalzemeleriAnahtari(IST), exact: true }, { cancelRefetch: false }); }); };
  return { okumalar, hal, yenile, gec: (is: string) => { rerender({ is }); }, sayisi: (n: number) => waitFor(() => { expect(okumalar.length).toBe(n); }), olsun: (h: string) => waitFor(() => { expect(hal()).toBe(h); }) };
}

describe('ekrana yeni gelen işin malzeme listesi', () => {
  it('listede olmayan iş için liste bir kez yeniden okunur; ancak ondan sonra malzemesi yok denir', async () => {
    const e = ac('61');
    await e.sayisi(1); await e.okumalar[0]!([61]);
    await e.olsun('okundu 1');
    e.gec('62');
    await e.sayisi(2);
    await e.olsun('okunuyor 0');
    await e.okumalar[1]!([61, 62]);
    await e.olsun('okundu 1');
    e.gec('63');
    await e.sayisi(3); await e.okumalar[2]!([61, 62]);
    await e.olsun('okundu 0');
    expect(e.okumalar.length).toBe(3);
  });

  it('iş gelmeden başlamış okuma geç dönse de sayılmaz', async () => {
    const e = ac('61');
    await e.sayisi(1); await e.okumalar[0]!([61]);
    await e.olsun('okundu 1');
    e.yenile();
    await e.sayisi(2);
    e.gec('62');
    await e.sayisi(3);
    await e.okumalar[1]!([61]);
    expect(e.hal()).toBe('okunuyor 0');
    await e.okumalar[2]!([61, 62]);
    await e.olsun('okundu 1');
  });

  it('işler arasında gidip gelince istek artmaz; aynı emrin öteki adımı ayrı iştir; listeden çıkan iş yeniden okunmaz', async () => {
    const e = ac('61');
    await e.sayisi(1); await e.okumalar[0]!([61]);
    e.gec('62'); await e.sayisi(2); await e.okumalar[1]!([61]);
    await e.olsun('okundu 0');
    e.gec('61'); await e.olsun('okundu 1');
    e.gec('62'); await e.olsun('okundu 0');
    expect(e.okumalar.length).toBe(2);
    e.gec('61/20'); await e.sayisi(3); await e.okumalar[2]!([61]);
    await e.olsun('okundu 0');
    e.gec('61'); await e.olsun('okundu 1');
    e.yenile(); await e.sayisi(4); await e.okumalar[3]!([]);
    await e.olsun('okundu 0');
    expect(e.okumalar.length).toBe(4);
  });

  it('okuma düşerse "okunamadı", sonraki yenilemede düzelir; listedeki işte son okunan kalır', async () => {
    const e = ac('61');
    await e.sayisi(1); await e.okumalar[0]!([61]);
    e.yenile(); await e.sayisi(2); await e.okumalar[1]!(null);
    await e.olsun('okundu 1');
    e.gec('62'); await e.sayisi(3); await e.okumalar[2]!(null);
    await e.olsun('okunamadi 0');
    e.yenile(); await e.sayisi(4); await e.okumalar[3]!([61, 62]);
    await e.olsun('okundu 1');
  });
});
