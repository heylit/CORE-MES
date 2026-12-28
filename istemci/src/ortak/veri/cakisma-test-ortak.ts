import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { YAZILAN_DURUR_ILETISI, YENILE_ILETISI } from '../arayuz/KayitHatasi.tsx';

// Kayıt düzenleyen formların ortak denetimi: form açıkken kaydı başkası değiştirir. Ekran kaydı arkada yenilese de, uyarıdan sonra
// yeniden kaydedilse de başkasının yazdığı silinmemelidir. Ekranın kendi sahte sunucusu kurulduktan sonra çağrılır.
export const CAKISMA_YOLLARI = ['arkada yenilendi', 'uyarıdan sonra yeniden Kaydet'] as const;
export type CakismaYolu = (typeof CAKISMA_YOLLARI)[number];

export interface CakismaSunucusu {
  // Yazma isteklerinin gönderdiği sürüm ve sunucunun cevabı, sırayla.
  istekler: { surum: unknown; durum: number; govde: unknown }[];
  // Başkasının değişikliğinden sonra kaydın kaç kez okunduğu.
  okunan: number;
  baskasiYazar: () => void;
}

interface Secenek<G> {
  // Kaydı taşıyan okuma ucu ve başkasının değişikliğinden sonraki cevabı; ekran birden çok uçtan okuyorsa işlev.
  oku: (yol: string) => boolean;
  yeni: unknown;
  // Yazma ucu; istek bu sürümü taşımazsa sunucu gibi 409 döner.
  yaz: RegExp;
  yeniSurum: number;
  cevap?: () => unknown;
  surumu?: (govde: G) => unknown;
}

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const cevabi = (yeni: unknown, yol: string): unknown => (typeof yeni === 'function' ? (yeni as (y: string) => unknown)(yol) : yeni);

export function cakismaSunucusu<G = { surum: number }>(s: Secenek<G>): CakismaSunucusu {
  const asil = globalThis.fetch;
  let degisti = false;
  const d: CakismaSunucusu = { istekler: [], okunan: 0, baskasiYazar: () => { degisti = true; } };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    if (yontem === 'GET' && degisti && s.oku(yol)) { d.okunan += 1; return json(200, cevabi(s.yeni, yol)); }
    if (yontem === 'GET' || !s.yaz.test(yol)) return asil(adres, ayar);
    const govde = JSON.parse(String(ayar?.body)) as G;
    const surum = s.surumu ? s.surumu(govde) : (govde as { surum: unknown }).surum;
    const durum = surum === s.yeniSurum ? 200 : 409;
    d.istekler.push({ surum, durum, govde });
    return durum === 200 ? json(200, s.cevap?.() ?? cevabi(s.yeni, yol)) : json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
  }));
  return d;
}

const cizilsin = () => act(async () => { await new Promise((r) => { setTimeout(r, 60); }); });

// Başkası yazar, sonra kişi kaydeder. Dönen durumlar sunucunun yazma cevaplarıdır: hepsi 409 olmalıdır.
export async function baskasiYazarkenKaydet(yol: CakismaYolu, d: CakismaSunucusu, kaydet: () => void): Promise<number[]> {
  d.baskasiYazar();
  if (yol === 'arkada yenilendi') {
    // Bağlantı dönünce ekrandaki sorgular yeniden okunur (React Query varsayılanı).
    act(() => { onlineManager.setOnline(false); });
    act(() => { onlineManager.setOnline(true); });
    await waitFor(() => { if (d.okunan === 0) throw new Error('kayıt yeniden okunmadı'); }, { timeout: 3000 });
    await cizilsin();
  }
  const adet = yol === 'arkada yenilendi' ? 1 : 2;
  for (let i = 1; i <= adet; i += 1) {
    kaydet();
    await waitFor(() => { if (d.istekler.length < i) throw new Error('kayıt isteği gitmedi'); }, { timeout: 3000 });
    await cizilsin();
  }
  return d.istekler.map((x) => x.durum);
}

export interface AcikForm {
  // Ekranı kurar, formu açar; sahte sunucuyu döner.
  ac: () => Promise<CakismaSunucusu>;
  // Kişinin kendi değişikliği; "Kaydı yenile"den sonra yeniden yapılır.
  yaz: () => void;
  kaydet: () => void;
  // Yenilenen formda başkasının yazdığı görünür.
  gorur: () => void;
}

// Bir formun bütün çakışma denetimi: iki yolda da ezmez; "Kaydı yenile" başkasının yazdığını getirir ve ondan sonra kaydedilir.
export function acikFormSinavi(ad: string, f: AcikForm): void {
  describe(`${ad} açıkken kaydı başkası değiştirir`, () => {
    it.each(CAKISMA_YOLLARI)('%s: onun yazdığı silinmez', async (yol) => {
      const d = await f.ac();
      f.yaz();
      expect(new Set(await baskasiYazarkenKaydet(yol, d, f.kaydet))).toEqual(new Set([409]));
    });

    it('"Kaydı yenile" onun yazdığını forma getirir; sonra kaydedilir', async () => {
      const d = await f.ac();
      f.yaz();
      await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, f.kaydet);
      const yenile = await screen.findByRole('button', { name: 'Kaydı yenile' });
      expect(screen.getAllByText(YENILE_ILETISI)).toHaveLength(1);
      fireEvent.click(yenile);
      await waitFor(f.gorur);
      f.yaz();
      f.kaydet();
      await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
    });
  });
}

// Kaydın yalnız bir parçasını yazan ekran: başkası başka yeri değiştirdiyse kişinin yazdığı kaybolmaz ve kaydedilir.
export function baskaYerSinavi(ad: string, f: Pick<AcikForm, 'ac' | 'yaz' | 'kaydet'>): void {
  describe(`${ad} açıkken kaydın başka yerini başkası değiştirir`, () => {
    it('arkada yenilenince kayıt yeni sürümle ilk basışta yazılır', async () => {
      const d = await f.ac();
      f.yaz();
      expect(await baskasiYazarkenKaydet('arkada yenilendi', d, f.kaydet)).toEqual([200]);
    });

    it('önce uyarır, yazılan durur; yeniden Kaydet yazar', async () => {
      const d = await f.ac();
      f.yaz();
      d.baskasiYazar();
      f.kaydet();
      expect(await screen.findByText(YAZILAN_DURUR_ILETISI)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Kaydı yenile' })).toBeNull();
      await waitFor(() => { if (d.okunan === 0) throw new Error('kayıt yeniden okunmadı'); });
      await cizilsin();
      f.kaydet();
      await waitFor(() => { expect(d.istekler.map((x) => x.durum)).toEqual([409, 200]); });
    });
  });
}
