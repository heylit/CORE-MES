import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { RrSaglayici } from '../ReceteRotaYeni.tsx';
import { json, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { useRrVerisi } from '../veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import { parcayaYaz } from './rotaTablosu.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu, tabloKatalogOrnegi } from './test-veri.ts';
import { useRotaDuzeni, type RotaDuzeni } from './useRotaDuzeni.ts';

// Tabloya yazılanın kayıt ve sürüm çakışması boyunca izi. Ekran olmadan kancanın kendisi sınanır; sahte sunucu sürümü kendisi tutar.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const BEKLE = { timeout: 4000 };
const k = tabloKatalogOrnegi();
interface Govde { surum: number; adimlar: { ayarSuresiDk: number | null; islemSuresiDk: number | null }[] }

async function ac() {
  const s = { rev: revizyonOrnegi('72', 'B', 'taslak', 4, [adimOrnegi()]), kayit: 0, tut: false, birak: () => undefined as unknown };
  sunucuKur(YONETICI, {
    durum: () => json(200, structuredClone(rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), s.rev]))),
    yazmalar: {
      'POST /rota/revizyonlar/72/kaydet': (g) => {
        const v = g as Govde;
        if (v.surum !== s.rev.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });
        s.rev.data.steps[0]!.proc = v.adimlar[0]!.islemSuresiDk;
        s.rev.data.steps[0]!.setup = v.adimlar[0]!.ayarSuresiDk;
        s.rev.surum++; s.kayit++;
        const c = json(200, { id: 72, durum: 'taslak', surum: s.rev.surum });
        return s.tut ? new Promise<Response>((r) => { s.birak = () => { r(c); }; }) as unknown as Response : c;
      },
    },
  });
  const d: { son: RotaDuzeni | null } = { son: null };
  const Kanca = ({ veri }: { veri: NonNullable<ReturnType<typeof useRrVerisi>['data']> }) => { d.son = useRotaDuzeni(veri, useRrYetkisi(), () => undefined, () => undefined); return null; };
  const Bekle = () => { const veri = useRrVerisi().data; return veri ? <Kanca veri={veri} /> : null; };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><RrSaglayici>{() => <Bekle />}</RrSaglayici></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  await waitFor(() => { expect(d.son).not.toBeNull(); }, BEKLE);
  const duzen = () => d.son!;
  const yaz = (hucreler: Record<string, string>) => {
    act(() => {
      const adimlar = duzen().tabloAdimlari('11');
      const x = parcayaYaz(k, '11', { adimlar, bekleyen: duzen().bekleyen('11') }, [{ hedef: { tur: 'adim', adimId: adimlar[0]!.id }, hucreler }], { elle: true });
      duzen().topluYaz([{ id: '11', ...x }], 'Tablo');
    });
  };
  const baskasiYazar = (dk: number) => { s.rev.data.steps[0]!.proc = dk; s.rev.surum++; };
  const dusen = () => duzen().dusenYazilar('11').map((x) => x.hucreler);
  return { s, duzen, yaz, baskasiYazar, dusen };
}

describe('5358 tablo yazısı ve kayıt', () => {
  it('kayıt sürerken yeni yazı gelir, sonra çakışır: kaydolmuş yazı düşen sayılmaz', async () => {
    const { s, yaz, baskasiYazar, dusen } = await ac();
    s.tut = true;
    yaz({ isl: '7' });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    yaz({ haz: '45' });
    s.tut = false;
    // Yanıt gelir, sıradaki kayıt gitmeden başka kişi işlem süresini değiştirir.
    await act(async () => { s.birak(); await Promise.resolve(); });
    baskasiYazar(12);
    await waitFor(() => { expect(dusen()).toEqual([{ haz: '45' }]); }, BEKLE);
  }, 20000);

  it('kayıttan sonra kırmızı kalan hücre sonraki çakışmada kaybolmaz, düşenlere geçer', async () => {
    const { s, duzen, yaz, baskasiYazar, dusen } = await ac();
    yaz({ haz: 'abc' });
    yaz({ isl: '7' });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    await waitFor(() => { expect(duzen().topluKayit().kalan).toBe(0); }, BEKLE);
    expect(Object.keys(duzen().bekleyen('11').hucreler)).toEqual(['o10|haz']);
    baskasiYazar(12);
    yaz({ isl: '9' });
    await waitFor(() => { expect(dusen()).toEqual([{ isl: '9' }, { haz: 'abc' }]); }, BEKLE);
    expect(duzen().bekleyenSayisi('11')).toBe(0);
  }, 20000);

  it('kayıttan önce çakışan kırmızı hücre listede bir kez durur', async () => {
    const { yaz, baskasiYazar, dusen } = await ac();
    yaz({ haz: 'abc' });
    yaz({ isl: '9' });
    baskasiYazar(12);
    await waitFor(() => { expect(dusen()).toEqual([{ haz: 'abc' }, { isl: '9' }]); }, BEKLE);
  }, 20000);

  // Cevap işlenirken basılan tuş, sonuç ekrana çizilmeden gelir: tarayıcı tuşu çizimden önce sıraya alır.
  const cizilmeden = async (is: () => void) => { for (let i = 0; i < 50; i++) await Promise.resolve(); is(); };

  it('kayıt cevabı çizilmeden gelen yazı, az önce kaydedilen hücreyi eskiye çevirmez', async () => {
    const { s, duzen, yaz } = await ac();
    const asil = QueryClient.prototype.setQueryData;
    let ilk = true;
    vi.spyOn(QueryClient.prototype, 'setQueryData').mockImplementation(function (this: QueryClient, ...a: Parameters<typeof asil>) {
      if (ilk) { ilk = false; void cizilmeden(() => { yaz({ haz: '45' }); }); }
      return asil.apply(this, a);
    });
    yaz({ isl: '7' });
    await waitFor(() => { expect(s.kayit).toBe(2); }, BEKLE);
    await waitFor(() => { expect(duzen().topluKayit().kalan).toBe(0); }, BEKLE);
    expect([s.rev.data.steps[0]!.setup, s.rev.data.steps[0]!.proc]).toEqual([45, 7]);
  }, 20000);

  it('çakışmadan sonra güncel rota çizilmeden gelen yazı başkasının yazdığını eskiye çevirmez', async () => {
    const { s, yaz, baskasiYazar, dusen } = await ac();
    const asil = QueryClient.prototype.invalidateQueries;
    let ilk = true;
    vi.spyOn(QueryClient.prototype, 'invalidateQueries').mockImplementation(async function (this: QueryClient, ...a: Parameters<typeof asil>) {
      await asil.apply(this, a);
      if (ilk && a[0]?.queryKey?.includes('veri')) { ilk = false; void cizilmeden(() => { yaz({ haz: '45' }); }); }
    });
    baskasiYazar(12);
    yaz({ isl: '9' });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    expect([s.rev.data.steps[0]!.setup, s.rev.data.steps[0]!.proc]).toEqual([45, 12]);
    expect(dusen()).toEqual([{ isl: '9' }]);
  }, 20000);
});
