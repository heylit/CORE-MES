// 4090 Yerleşim (karar a, seçenek 1): her tezgâh ve kişi için bir kart; üzerindeki takım ve aparat, ne zamandır orada, hangi emir.
import type { AcikTeslim } from '#paylasilan/sozlesme/takimhane.ts';

export interface Alan {
  anahtar: string;
  ad: string;
  tur: AcikTeslim['alanTuru'];
  teslimler: AcikTeslim[];
  // Alandaki emirler (tekil); emri kapanmış takım iade bekler.
  emirler: AcikTeslim['emirler'];
}

export type YerlesimSuzgeci = 'hepsi' | 'istasyon' | 'kisi' | 'kapanan';

// Emri bitmiş ya da iptal edilmiş, hâlâ tezgâhta ya da kişide duran takım: geri alınmalı.
export const iadeBekler = (t: AcikTeslim): boolean => t.emirler.length > 0 && t.emirler.every((e) => e.kapandi);

// Alanlar: önce tezgâhlar, sonra kişiler; her grupta ada göre. Alan içinde en eski teslim önce (en uzun duran göze ilk çarpar).
export function alanlar(teslimler: readonly AcikTeslim[]): Alan[] {
  const harita = new Map<string, Alan>();
  for (const t of teslimler) {
    const anahtar = `${t.alanTuru}:${t.alan}`;
    const a = harita.get(anahtar) ?? { anahtar, ad: t.alan, tur: t.alanTuru, teslimler: [], emirler: [] };
    a.teslimler.push(t);
    for (const e of t.emirler) if (!a.emirler.some((x) => x.id === e.id)) a.emirler.push(e);
    harita.set(anahtar, a);
  }
  const zaman = (t: AcikTeslim) => t.verildi ?? '9999';
  return [...harita.values()]
    .map((a) => ({ ...a, teslimler: a.teslimler.sort((x, y) => zaman(x).localeCompare(zaman(y))), emirler: a.emirler.sort((x, y) => x.id - y.id) }))
    .sort((x, y) => (x.tur === y.tur ? x.ad.localeCompare(y.ad, 'tr') : x.tur === 'istasyon' ? -1 : 1));
}

export function yerlesimSuz(liste: readonly Alan[], suzgec: YerlesimSuzgeci, ara: string): Alan[] {
  const aranan = ara.trim().toLocaleLowerCase('tr');
  return liste.flatMap((a): Alan[] => {
    if (suzgec === 'istasyon' || suzgec === 'kisi') { if (a.tur !== suzgec) return []; }
    const alanTutar = aranan === '' || a.ad.toLocaleLowerCase('tr').includes(aranan) || a.emirler.some((e) => e.no.toLocaleLowerCase('tr').includes(aranan));
    const teslimler = a.teslimler.filter((t) => (suzgec !== 'kapanan' || iadeBekler(t))
      && (alanTutar || `${t.kod} ${t.ad}`.toLocaleLowerCase('tr').includes(aranan)));
    return teslimler.length === 0 ? [] : [{ ...a, teslimler }];
  });
}

// Üstteki sayılar: tezgâhta ve kişide duran takım adedi, emri kapanmış (iade bekleyen) adet.
export function yerlesimSayilari(teslimler: readonly AcikTeslim[]): { tezgah: number; kisi: number; kapanan: number } {
  let tezgah = 0; let kisi = 0; let kapanan = 0;
  for (const t of teslimler) {
    if (t.alanTuru === 'istasyon') tezgah += t.adet; else kisi += t.adet;
    if (iadeBekler(t)) kapanan += t.adet;
  }
  return { tezgah, kisi, kapanan };
}
