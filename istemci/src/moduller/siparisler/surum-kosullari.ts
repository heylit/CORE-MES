import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { ISKONTO_ONAY_ESIGI, kdvDegeri, kdvKutuMetni, miktarMetni } from './gorunum.ts';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import type { KosulDegerleri } from './TeklifKosullari.tsx';
import { bugun, teslimGunu } from './teslim-suresi.ts';

type Satir = TeklifAyrintiCevabi['satirlar'][number];

// Sürümün kendi kalemleri: kalemleri sonradan değişmiş teklifte eski sürümün satırları `eskiSatirlar`dadır.
export function surumKalemleri(t: TeklifAyrintiCevabi, surum: { fiyatlar: readonly { satirId: number }[] }): Satir[] {
  const kendi = new Set(surum.fiyatlar.map((f) => f.satirId));
  return [...t.satirlar, ...(t.eskiSatirlar ?? [])].filter((s) => kendi.has(s.id)).sort((a, b) => a.sira - b.sira);
}

// 3637: kabul edilmiş ya da siparişe dönmüş teklif; verilen sürüm kabul edilen sürümü ve siparişi değiştirmez.
export const kabulSonrasiMi = (t: TeklifAyrintiCevabi): boolean => t.durum === 'kabul' || t.durum === 'siparis';
// Sürümü menü de açılan sayfa da bununla sorar; ayrı listeler ayrışınca menüdeki iş kapalı sayfaya götürüyordu.
export const surumVerilir = (t: TeklifAyrintiCevabi): boolean => t.arsiv === null && t.durum !== 'red';
export function iskontoOnayiBekler(t: TeklifAyrintiCevabi): boolean {
  const son = t.surumler.at(-1);
  return (t.durum === 'onay-bekliyor' || kabulSonrasiMi(t)) && son !== undefined && son.iskontoOnaylayan === null
    && son.iskontoOrani !== null && Number(son.iskontoOrani) > ISKONTO_ONAY_ESIGI;
}

// Yeni sürümün dolacağı sürüm: geçerli kalemlerle verilmiş son sürüm. Kalemleri farklı daha yeni bir sürüm varken eskisi kabul
// edildiyse son sürümün fiyatları bu kalemlerin değildir.
export function oncekiSurum(t: TeklifAyrintiCevabi): TeklifAyrintiCevabi['surumler'][number] | undefined {
  const gecerli = new Set(t.satirlar.map((s) => s.id));
  return t.surumler.filter((v) => v.fiyatlar.some((f) => gecerli.has(f.satirId))).at(-1);
}

export const fiyatGirdisi = (f: string | null | undefined): string => (f === undefined || f === null ? '' : miktarMetni(f).replace(/\./g, ''));

// Yeni sürümün koşulları önceki sürümden (`oncekiSurum`) dolar; sürüm yoksa termin talepteki istenen tarihtir (3326), süre ondan hesaplanır.
export function sonSurumKosullari(t: TeklifAyrintiCevabi, odemeListeleri: OdemeListeleri): KosulDegerleri {
  const son = oncekiSurum(t);
  const termin = son?.terminTarihi ?? t.istenenTarih;
  const gun = son?.teslimGun ?? teslimGunu(termin, bugun());
  return {
    iskontoOrani: son?.iskontoOrani ? miktarMetni(son.iskontoOrani) : '0',
    kdvOrani: (t.kdvSecenekleri.oranlar.length > 0 ? kdvDegeri : kdvKutuMetni)(son?.kdvOrani ?? t.kdvSecenekleri.genel),
    teslimGun: gun === null ? '' : String(gun), terminTarihi: termin ?? '',
    odeme: odemeSecimi(son?.odemeKosulu ?? null, odemeListeleri),
    gecerlilik: son?.gecerlilik ?? '',
    musteriNotu: son?.aciklama ?? '',
    gerekce: '',
  };
}
