import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { useHataliEtiketi } from './hatali-etiketi.ts';

const TESLIM_KUTUSU = ['stok', 'teslim-kutusu'];

// 4694: hatalı ayrılınca -H etiketi ve numarası değişen sağlamların malzeme kartı cihazın yazıcısına gider. Veriler uydurmadır.
const CEVAP: HataliCevabi = {
  kayitId: 31, hedefEmir: { id: 8, emirNo: 'ORN-1-K1' }, kolAcildi: true, uyari: null, karantinaLotu: { id: 41, lotNo: 'UL-2600007-H' }, saglamLotu: { id: 42, lotNo: 'UL-2600007-A' },
};
const yazici = (sablonAnahtar: string) => ({ yaziciId: 3, yaziciAd: 'ORN Yazıcı', sablonAnahtar, sablonAd: sablonAnahtar });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });

const GITTI = () => json({ baskiId: 1, sonuc: 'gonderildi', ileti: null });
async function kur(islemler: string[], cevap: (yol: string) => Response = GITTI) {
  const baskilar: { yol: string; kayit: unknown }[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = String(adres).replace(/^\/api/, '');
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Deneme Operatör', islemler } });
    baskilar.push({ yol, kayit: (JSON.parse(String(istek?.body)) as { kayit: unknown }).kayit });
    return cevap(yol);
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const kap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}><BildirimSaglayici>{children}</BildirimSaglayici></QueryClientProvider>;
  const { result } = renderHook(() => useHataliEtiketi(), { wrapper: kap });
  await waitFor(() => { expect(istemci.getQueryCache().getAll().some((q) => q.state.status === 'success')).toBe(true); });
  return { bas: (c: HataliCevabi) => result.current(c).metin, kisa: (c: HataliCevabi) => result.current(c).kisa, baskilar };
}

describe('hatalı ayrılınca etiketler (4694)', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('iki yazıcı seçiliyse hatalı etiketi ve sağlamların kartı kendiliğinden basılır', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    cihazYazicisiKaydet('teslim', yazici('teslim-100x100'));
    const { bas, baskilar } = await kur(['etiket-merkezi.bas']);
    expect(bas(CEVAP)).toBe('Etiket gönderiliyor: UL-2600007-H hatalı, UL-2600007-A sağlam');
    expect(await screen.findByText('Etiket basıldı: UL-2600007-H hatalı, UL-2600007-A sağlam')).toBeTruthy();
    await waitFor(() => { expect(baskilar).toHaveLength(2); });
    expect(baskilar).toEqual([
      { yol: '/etiket-merkezi/sablonlar/hatali-parca-100x50/bas', kayit: { tur: 'hatali-parca', idler: [31] } },
      { yol: '/etiket-merkezi/sablonlar/teslim-100x100/bas', kayit: { tur: 'malzeme-karti', idler: [42] } },
    ]);
  });

  it('4871: yazıcı ölçü başınadır; hatalı etiketi için seçilen yazıcı aynı rulodan kartı da basar', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    const { bas, baskilar } = await kur(['etiket-merkezi.bas']);
    expect(bas(CEVAP)).toBe('Etiket gönderiliyor: UL-2600007-H hatalı, UL-2600007-A sağlam');
    await waitFor(() => { expect(baskilar.map((b) => b.yol)).toEqual(['/etiket-merkezi/sablonlar/hatali-parca-100x50/bas', '/etiket-merkezi/sablonlar/teslim-100x50/bas']); });
  });

  it('5346: yazıcı seçili değilse hatalının etiketi için terminaldeki yer söylenir, sağlam kart Basılacaklar\'da kalır', async () => {
    const { bas, kisa, baskilar } = await kur(['etiket-merkezi.bas']);
    expect(bas(CEVAP)).toBe("Hatalı etiketi basılmadı, Malzeme > Etiketler'den yazdır: UL-2600007-H hatalı · Etiket Basılacaklar'da (yazıcı seçili değil): UL-2600007-A sağlam");
    expect(kisa(CEVAP)).toBe("etiketini Malzeme > Etiketler'den yazdır");
    expect(baskilar).toEqual([]);
    cleanup();
    expect((await kur([])).kisa(CEVAP)).toBeNull();
  });

  it('5346: basılınca terminalin etiket sayıları yeniden okunur', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    const { bas } = await kur(['etiket-merkezi.bas']);
    const yenile = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    bas(CEVAP);
    await waitFor(() => { expect(yenile.mock.calls.some(([s]) => JSON.stringify(s?.queryKey) === JSON.stringify(TESLIM_KUTUSU))).toBe(true); });
    yenile.mockRestore();
  });

  it('numara değişmediyse kart basılmaz; lotsuz işte hatalı etiketi yine çıkar; izin yoksa hiçbiri basılmaz', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    cihazYazicisiKaydet('teslim', yazici('teslim-100x100'));
    const izinli = await kur(['etiket-merkezi.bas']);
    expect(izinli.bas({ ...CEVAP, karantinaLotu: null, saglamLotu: null })).toBe('Etiket gönderiliyor: hatalı parça');
    await waitFor(() => { expect(izinli.baskilar).toHaveLength(1); });
    cleanup();
    const izinsiz = await kur([]);
    expect(izinsiz.bas(CEVAP)).toBe("Etiket Basılacaklar'da (basma izni yok): UL-2600007-H hatalı, UL-2600007-A sağlam");
    expect(izinsiz.baskilar).toEqual([]);
  });

  // 4891: ekran "yazıcıda" diyor, sunucu ise basmayı reddediyordu. Ret ve yazıcı hatası "basılmadı" der, öteki etiketin sonucu ayrı yazılır.
  it('sunucu hatalı etiketini reddederse "basılmadı" ve nedeni yazar, "basıldı" yalnız giden kart içindir', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    cihazYazicisiKaydet('teslim', yazici('teslim-100x100'));
    const { bas } = await kur(['etiket-merkezi.bas'], (yol) => (yol.includes('hatali-parca')
      ? new Response(JSON.stringify({ kod: 'YETKI_YOK', mesaj: 'Yalnız malzeme etiketini basabilirsiniz.' }), { status: 403 }) : GITTI()));
    expect(bas(CEVAP)).not.toMatch(/basıldı|yazıcıda/);
    expect(await screen.findByText("Etiket (UL-2600007-H hatalı) basılmadı: Yalnız malzeme etiketini basabilirsiniz. Basılacaklar'da bekliyor.")).toBeTruthy();
    expect(screen.getByText('Etiket basıldı: UL-2600007-A sağlam')).toBeTruthy();
  });

  it('yazıcı hata verirse basılmadı; bağlantı koparsa sonuç bilinmiyor der', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    const tek = { ...CEVAP, saglamLotu: null };
    const hatali = await kur(['etiket-merkezi.bas'], () => json({ baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıya ulaşılamadı.' }));
    hatali.bas(tek);
    expect(await screen.findByText("Etiket (UL-2600007-H hatalı) basılmadı: Yazıcıya ulaşılamadı. Basılacaklar'da bekliyor.")).toBeTruthy();
    cleanup();
    const kopuk = await kur(['etiket-merkezi.bas'], () => { throw new TypeError('kopuk'); });
    kopuk.bas(tek);
    expect(await screen.findByText('Etiket (UL-2600007-H hatalı) çıktı mı bilinmiyor, yazıcıya bakın.')).toBeTruthy();
    expect(screen.queryByText(/basılmadı|basıldı/)).toBeNull();
  });

  it('yazıcıdan süresinde cevap gelmezse "basılmadı" demez, sonuç bilinmiyor der', async () => {
    cihazYazicisiKaydet('hatali-parca', yazici('hatali-parca-100x50'));
    const { bas } = await kur(['etiket-merkezi.bas']);
    vi.stubGlobal('fetch', (_: string, istek?: RequestInit) => new Promise<Response>((_coz, reddet) => {
      istek?.signal?.addEventListener('abort', () => { reddet(new DOMException('kesildi', 'AbortError')); });
    }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      bas({ ...CEVAP, saglamLotu: null });
      await vi.advanceTimersByTimeAsync(15000);
      expect(await screen.findByText('Etiket (UL-2600007-H hatalı) çıktı mı bilinmiyor, yazıcıya bakın.')).toBeTruthy();
      expect(screen.queryByText(/basılmadı|basıldı/)).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
