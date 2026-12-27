import { act, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { vi } from 'vitest';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';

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
  // Kaydı taşıyan okuma ucu ve başkasının değişikliğinden sonraki cevabı.
  oku: (yol: string) => boolean;
  yeni: unknown;
  // Yazma ucu; istek bu sürümü taşımazsa sunucu gibi 409 döner.
  yaz: RegExp;
  yeniSurum: number;
  cevap?: () => unknown;
  surumu?: (govde: G) => unknown;
}

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

export function cakismaSunucusu<G = { surum: number }>(s: Secenek<G>): CakismaSunucusu {
  const asil = globalThis.fetch;
  let degisti = false;
  const d: CakismaSunucusu = { istekler: [], okunan: 0, baskasiYazar: () => { degisti = true; } };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    if (yontem === 'GET' && degisti && s.oku(yol)) { d.okunan += 1; return json(200, s.yeni); }
    if (yontem === 'GET' || !s.yaz.test(yol)) return asil(adres, ayar);
    const govde = JSON.parse(String(ayar?.body)) as G;
    const surum = s.surumu ? s.surumu(govde) : (govde as { surum: unknown }).surum;
    const durum = surum === s.yeniSurum ? 200 : 409;
    d.istekler.push({ surum, durum, govde });
    return durum === 200 ? json(200, s.cevap?.() ?? s.yeni) : json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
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
