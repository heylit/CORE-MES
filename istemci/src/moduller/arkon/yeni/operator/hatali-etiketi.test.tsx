import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { useHataliEtiketi } from './hatali-etiketi.ts';

// 4694: hatalı ayrılınca -H etiketi ve numarası değişen sağlamların malzeme kartı cihazın yazıcısına gider. Veriler uydurmadır.
const CEVAP: HataliCevabi = {
  kayitId: 31, hedefEmir: { id: 8, emirNo: 'ORN-1-K1' }, kolAcildi: true, uyari: null, karantinaLotu: { id: 41, lotNo: 'UL-2600007-H' }, saglamLotu: { id: 42, lotNo: 'UL-2600007-A' },
};
const yazici = (sablonAnahtar: string) => ({ yaziciId: 3, yaziciAd: 'ORN Yazıcı', sablonAnahtar, sablonAd: sablonAnahtar });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });

async function kur(islemler: string[]) {
  const baskilar: { yol: string; kayit: unknown }[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = String(adres).replace(/^\/api/, '');
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Deneme Operatör', islemler } });
    baskilar.push({ yol, kayit: (JSON.parse(String(istek?.body)) as { kayit: unknown }).kayit });
    return json({ baskiId: 1, sonuc: 'gonderildi', ileti: null });
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const kap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}><BildirimSaglayici>{children}</BildirimSaglayici></QueryClientProvider>;
  const { result } = renderHook(() => useHataliEtiketi(), { wrapper: kap });
  await waitFor(() => { expect(istemci.getQueryCache().getAll().some((q) => q.state.status === 'success')).toBe(true); });
  return { bas: (c: HataliCevabi) => result.current(c), baskilar };
}

describe('hatalı ayrılınca etiketler (4694)', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('iki yazıcı seçiliyse hatalı etiketi ve sağlamların kartı kendiliğinden basılır', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    cihazYazicisiKaydet('teslim', yazici('teslim-100x100'));
    const { bas, baskilar } = await kur(['etiket-merkezi.bas']);
    expect(bas(CEVAP)).toBe('Etiket yazıcıda: UL-2600007-H hatalı, UL-2600007-A sağlam');
    await waitFor(() => { expect(baskilar).toHaveLength(2); });
    expect(baskilar).toEqual([
      { yol: '/etiket-merkezi/sablonlar/hatali-parca-100x50/bas', kayit: { tur: 'hatali-parca', idler: [31] } },
      { yol: '/etiket-merkezi/sablonlar/teslim-100x100/bas', kayit: { tur: 'malzeme-karti', idler: [42] } },
    ]);
  });

  it('kart yazıcısı seçili değilse yalnız hatalı etiketi basılır, kart Basılacaklar\'da bekler', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    const { bas, baskilar } = await kur(['etiket-merkezi.bas']);
    expect(bas(CEVAP)).toBe("Etiket yazıcıda: UL-2600007-H hatalı · Etiket Basılacaklar'da (yazıcı seçili değil): UL-2600007-A sağlam");
    await waitFor(() => { expect(baskilar).toHaveLength(1); });
  });

  it('numara değişmediyse kart basılmaz; lotsuz işte hatalı etiketi yine çıkar; izin yoksa hiçbiri basılmaz', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    cihazYazicisiKaydet('teslim', yazici('teslim-100x100'));
    const izinli = await kur(['etiket-merkezi.bas']);
    expect(izinli.bas({ ...CEVAP, karantinaLotu: null, saglamLotu: null })).toBe('Etiket yazıcıda: hatalı parça');
    await waitFor(() => { expect(izinli.baskilar).toHaveLength(1); });
    cleanup();
    const izinsiz = await kur([]);
    expect(izinsiz.bas(CEVAP)).toBe("Etiket Basılacaklar'da (basma izni yok): UL-2600007-H hatalı, UL-2600007-A sağlam");
    expect(izinsiz.baskilar).toEqual([]);
  });
});
