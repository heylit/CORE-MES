import type { TeklifAyrintiCevabi, TeklifOnaySiniriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { ISKONTO_ONAY_ESIGI, kdvDegeri, kdvKutuMetni, miktarMetni, paraMetni, tarihMetni } from './gorunum.ts';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import type { KosulDegerleri } from './TeklifKosullari.tsx';
import { bugun, teslimGunu } from './teslim-suresi.ts';

type Satir = TeklifAyrintiCevabi['satirlar'][number];
type Surum = TeklifAyrintiCevabi['surumler'][number];

// Sürümün kendi kalemleri: kalemleri sonradan değişmiş teklifte eski sürümün satırları `eskiSatirlar`dadır.
export function surumKalemleri(t: TeklifAyrintiCevabi, surum: { fiyatlar: readonly { satirId: number }[] }): Satir[] {
  const kendi = new Set(surum.fiyatlar.map((f) => f.satirId));
  return [...t.satirlar, ...(t.eskiSatirlar ?? [])].filter((s) => kendi.has(s.id)).sort((a, b) => a.sira - b.sira);
}

// 3637: kabul edilmiş ya da siparişe dönmüş teklif; verilen sürüm kabul edilen sürümü ve siparişi değiştirmez.
export const kabulSonrasiMi = (t: TeklifAyrintiCevabi): boolean => t.durum === 'kabul' || t.durum === 'siparis';
// Sürümü menü de açılan sayfa da bununla sorar; ayrı listeler ayrışınca menüdeki iş kapalı sayfaya götürüyordu.
export const surumVerilir = (t: TeklifAyrintiCevabi): boolean => t.arsiv === null && t.durum !== 'red';
// 4935: onay gerektiğini sunucu söyler; ekran iskonto, fiyat ya da tutardan kendisi çıkarmaz.
const onaysiz = (v: Surum): boolean => v.onay.gerekir && v.iskontoOnayAni === null;
export function surumOnayiBekler(t: TeklifAyrintiCevabi): boolean {
  const son = t.surumler.at(-1);
  return (t.durum === 'onay-bekliyor' || kabulSonrasiMi(t)) && son !== undefined && onaysiz(son);
}
// Sürüm müşteriye verilemez: kendi onayı eksik ya da teklif son sürümünün termin onayını bekliyor.
export const surumVerilmez = (t: TeklifAyrintiCevabi, v: Surum): boolean =>
  onaysiz(v) || (t.durum === 'onay-bekliyor' && v.surumNo === t.sonSurumNo);

// Sürümün onay istemesinin nedenleri, sayısıyla; fiyat görmeyene sunucu neden göndermez (boş liste).
// oncekiler: teklifin bu sürümden önceki sürümleri; onaylısı varsa ölçü ondan başlar ve cümle bunu söyler.
export function onayNedenleri(v: Surum, paraBirimi: string, oncekiler: readonly Surum[]): string[] {
  const { indirim, tutar } = v.onay;
  // Oran son iki sürümün farkı değildir: iskonto düşülmüş yeni fiyat, son onaydan bu yana verilmiş en yüksek fiyatla ölçülür (sunucu fiyatIndirimi).
  const iskontolu = v.iskontoOrani !== null && Number(v.iskontoOrani) > 0;
  const dayanak = oncekiler.some((x) => x.iskontoOnayAni !== null) ? 'son onaylı sürümden bu yana verilen' : 'önce verilen';
  return [
    ...(v.iskontoOrani !== null && Number(v.iskontoOrani) > ISKONTO_ONAY_ESIGI ? [`iskonto %${miktarMetni(v.iskontoOrani)}, sınır %${String(ISKONTO_ONAY_ESIGI)}`] : []),
    ...(indirim === null ? [] : [`${iskontolu ? 'iskonto düşülmüş fiyat' : 'fiyat'}, ${dayanak} en yüksek fiyatın %${miktarMetni(indirim)} altında, sınır %${String(ISKONTO_ONAY_ESIGI)}`]),
    ...(tutar === null ? [] : [tutarNedeni(tutar, paraBirimi)]),
  ];
}
function tutarNedeni(n: NonNullable<Surum['onay']['tutar']>, paraBirimi: string): string {
  const sinir = `sınır ${paraMetni(n.sinir, n.paraBirimi)}`;
  const toplam = `iskontosuz toplam ${paraMetni(n.tutar, paraBirimi)}`;
  if (n.paraBirimi === paraBirimi) return `${toplam}, ${sinir}`;
  const kursuz = [n.kur === null ? paraBirimi : null, n.sinirKuru === null ? n.paraBirimi : null].filter((p) => p !== null);
  if (kursuz.length > 0) return `${kursuz.join(' ve ')} kuru kayıtlı değil; ${toplam}, ${sinir} ile karşılaştırılamadı`;
  const gun = tarihMetni(n.kurGunu);
  return n.kurEski ? `son kur ${gun} tarihli, bir haftadan eski; ${toplam}, ${sinir} ile karşılaştırılamadı` : `${toplam}, ${sinir} (${gun} alış kuruyla)`;
}
// Yeni sürümü verirken onaya ne zaman gideceği; sınır henüz okunmadıysa yalnız bilinen yazılır.
export function onayKuraliMetni(sinir: TeklifOnaySiniriCevabi | undefined): string {
  const oran = `%${String(ISKONTO_ONAY_ESIGI)} üstü iskonto ya da önceki fiyata göre %${String(ISKONTO_ONAY_ESIGI)} üstü indirim`;
  if (sinir === undefined) return `Müdür onayına gider: ${oran}.`;
  return sinir.tutar === null
    ? `Tutar sınırı girilmedi; yalnız ${oran} müdür onayına gider.`
    : `Müdür onayına gider: ${oran}, iskontosuz ve KDV hariç toplamı ${paraMetni(sinir.tutar, sinir.paraBirimi)} üstü teklif.`;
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
