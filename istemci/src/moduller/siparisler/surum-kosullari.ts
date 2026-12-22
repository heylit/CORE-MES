import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { kdvDegeri, kdvKutuMetni, miktarMetni } from './gorunum.ts';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import type { KosulDegerleri } from './TeklifKosullari.tsx';
import { bugun, teslimGunu } from './teslim-suresi.ts';

type Satir = TeklifAyrintiCevabi['satirlar'][number];

// Sürümün kendi kalemleri: kalemleri sonradan değişmiş teklifte eski sürümün satırları `eskiSatirlar`dadır.
export function surumKalemleri(t: TeklifAyrintiCevabi, surum: { fiyatlar: readonly { satirId: number }[] }): Satir[] {
  const kendi = new Set(surum.fiyatlar.map((f) => f.satirId));
  return [...t.satirlar, ...(t.eskiSatirlar ?? [])].filter((s) => kendi.has(s.id)).sort((a, b) => a.sira - b.sira);
}

export const fiyatGirdisi = (f: string | null | undefined): string => (f === undefined || f === null ? '' : miktarMetni(f).replace(/\./g, ''));

// Yeni sürümün koşulları önceki sürümden dolar; sürüm yoksa termin talepteki istenen tarihtir (3326), süre ondan hesaplanır.
export function sonSurumKosullari(t: TeklifAyrintiCevabi, odemeListeleri: OdemeListeleri): KosulDegerleri {
  const son = t.surumler.at(-1);
  const termin = son?.terminTarihi ?? t.istenenTarih;
  const gun = son?.teslimGun ?? teslimGunu(termin, bugun());
  return {
    iskontoOrani: son?.iskontoOrani ? miktarMetni(son.iskontoOrani) : '0',
    kdvOrani: (t.kdvSecenekleri.oranlar.length > 0 ? kdvDegeri : kdvKutuMetni)(son?.kdvOrani ?? t.kdvSecenekleri.genel),
    teslimGun: gun === null ? '' : String(gun), terminTarihi: termin ?? '',
    odeme: odemeSecimi(son?.odemeKosulu ?? null, odemeListeleri),
    gecerlilik: son?.gecerlilik ?? '',
    musteriNotu: son?.aciklama ?? '',
  };
}
