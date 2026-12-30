import type { HucreTabloSutunu } from '../../../../ortak/arayuz/index.ts';
import type { TabloSatiri } from './rotaTablosu.ts';

// Rota tablosunun sütunları ve takımları. Başlık satırıyla yapıştırılan Excel listesinde görülebilecek adlar `esAdlar`dadır.
type Sutun = Omit<HucreTabloSutunu<TabloSatiri>, 'ciz'>;
export const TABLO_SUTUNLARI: readonly Sutun[] = [
  { anahtar: 'no', baslik: 'OP', en: 68, kilitli: true, sabit: true, ipucu: 'Sıra numarası; kendiliğinden verilir', esAdlar: ['OP no', 'Sıra', 'No'] },
  { anahtar: 'op', baslik: 'Operasyon', en: 200, sabit: true, ipucu: 'Kod ya da ad. Yeni satırda süreleri de yazılabilir: FRZ 30 5', esAdlar: ['Op. kodu', 'Operasyon kodu', 'Operasyon adı', 'İşlem adı', 'İş'] },
  { anahtar: 'yer', baslik: 'İstasyon / fason firma', en: 190, ipucu: 'İstasyon, fason firma, "Fason" ya da "Firmada muayene"', esAdlar: ['İstasyon', 'İstasyon / firma', 'Yer', 'Firma', 'Fason firma', 'Tezgah'] },
  { anahtar: 'haz', baslik: 'Hazırlık dk', en: 92, sag: true, sayi: true, esAdlar: ['Hazırlık', 'Hazırlık (dk)', 'Ayar', 'Ayar dk'] },
  { anahtar: 'isl', baslik: 'İşlem dk', en: 80, sag: true, sayi: true, ipucu: 'Bir parçanın işlem süresi', esAdlar: ['İşlem', 'İşlem (dk)', 'Birim süre', 'Birim süre (dk)', 'Süre', 'Süre dk'] },
  { anahtar: 'deg', baslik: 'Değişim dk', en: 90, sag: true, sayi: true, ipucu: 'Parça bağlama ve değiştirme süresi', esAdlar: ['Değişim', 'Değişim (dk)'] },
  { anahtar: 'sure', baslik: 'Toplam', en: 78, sag: true, kilitli: true, ipucu: 'Hazırlık ile yazılan adedin işlem süresi' },
  { anahtar: 'gun', baslik: 'Gün', en: 60, sag: true, sayi: true, ipucu: 'Fason termini ya da firmadaki muayenenin süresi', esAdlar: ['Termin', 'Termin gün', 'Termin (gün)'] },
  { anahtar: 'giren', baslik: 'Girenler', en: 170, ipucu: 'Enter ile girenler satır olarak açılır; tek hücreye "HM-1 x2; YM-3" de yazılır', esAdlar: ['Giren', 'Malzeme', 'Malzeme kodu', 'Kod', 'Stok kodu'] },
  { anahtar: 'adet', baslik: 'Miktar', en: 84, sag: true, sayi: true, ipucu: 'Giren satırında: bir ürün için miktar', esAdlar: ['Adet', 'Birim miktar'] },
  { anahtar: 'fire', baslik: 'Fire %', en: 66, sag: true, sayi: true, esAdlar: ['Fire', 'Fire yüzdesi'] },
  { anahtar: 'cikti', baslik: 'Çıkan', en: 150, ipucu: 'Ara adımın çıkardığı yarı mamul kartı', esAdlar: ['Çıktı'] },
  { anahtar: 'yan', baslik: 'Yan ürün', en: 130, ipucu: 'Birden çoksa noktalı virgülle: HD-1 x0,2; HD-2', esAdlar: ['Yan ürünler'] },
  { anahtar: 'dal', baslik: 'Dal', en: 54, ipucu: 'Boş: ana hat. A, B, C: yan dal' },
  { anahtar: 'birlesen', baslik: 'Birleşen', en: 78, ipucu: 'Bu adımda ana hatta katılan dallar', esAdlar: ['Birleşir', 'Birleşen dal'] },
  { anahtar: 'eksik', baslik: 'Eksik', en: 124, kilitli: true },
];

export type TabloTakimi = 'giris' | 'malzeme' | 'emir' | 'tumu';
// Malzeme takımında girenler satır satır açık başlar: kod, miktar ve fire yan yana yapıştırılır.
export const TABLO_TAKIMLARI: readonly { ad: TabloTakimi; baslik: string; kisa?: string; ipucu?: string; sutunlar: readonly string[]; genis: readonly string[] }[] = [
  { ad: 'giris', baslik: 'Giriş', sutunlar: ['no', 'op', 'yer', 'haz', 'isl', 'gun', 'giren', 'eksik'], genis: ['deg', 'sure', 'dal', 'birlesen', 'cikti'] },
  { ad: 'malzeme', baslik: 'Malzeme', sutunlar: ['no', 'op', 'giren', 'adet', 'fire', 'cikti', 'yan'], genis: [] },
  // Sütunlar yürürlükte rota yokken gösterilen taslak içindir; varken tabloyu sunucunun emir hesabı doldurur.
  { ad: 'emir', baslik: 'Patlamış (emir)', kisa: 'Patlamış', ipucu: 'Çok katmanlı emrin açılış görüntüsü: bütün alt parçaların adımları emir numarasıyla', sutunlar: ['no', 'op', 'yer', 'haz', 'isl', 'sure', 'gun', 'giren'], genis: ['cikti', 'dal', 'birlesen'] },
  { ad: 'tumu', baslik: 'Tümü', sutunlar: TABLO_SUTUNLARI.map((x) => x.anahtar), genis: [] },
];
export const takimSutunlari = (takim: TabloTakimi, genis: boolean): string[] => {
  const t = TABLO_TAKIMLARI.find((x) => x.ad === takim)!;
  return TABLO_SUTUNLARI.map((x) => x.anahtar).filter((a) => t.sutunlar.includes(a) || (genis && t.genis.includes(a)));
};

// Satır numarasının yeri (`--ht-sira`) ve kenarlık.
const SIRA_ENI = 46;
// Dar ekranda (768) Gün sütunu da kaydırmadan yazılır; geniş ekranda artan yer kesilen yazılara dağılır. Kişinin elle verdiği genişliğe dokunulmaz.
const DAR_EN: Readonly<Record<string, number>> = { no: 58, op: 166, yer: 140 };
const PAY: Readonly<Record<string, number>> = { op: 2, yer: 3, giren: 5, cikti: 2, yan: 2, eksik: 3 };
const EN_COK_KAT = 2.5;
export function sutunEnleri(takim: TabloTakimi, gorunen: readonly string[], kapEni: number | null, elle: Readonly<Record<string, number>>): Record<string, number> {
  const l = TABLO_SUTUNLARI.filter((x) => gorunen.includes(x.anahtar));
  const asil = new Map(l.map((x) => [x.anahtar, elle[x.anahtar] ?? x.en]));
  if (kapEni === null) return Object.fromEntries(asil);
  const topla = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((t, n) => t + n, SIRA_ENI);
  if (topla(asil) > kapEni) {
    if (takim === 'giris' && kapEni < 900) for (const [a, en] of Object.entries(DAR_EN)) if (asil.has(a) && elle[a] === undefined) asil.set(a, en);
    return Object.fromEntries(asil);
  }
  const esnek = l.filter((x) => PAY[x.anahtar] !== undefined && elle[x.anahtar] === undefined);
  const pay = esnek.reduce((t, x) => t + PAY[x.anahtar]!, 0);
  const artan = kapEni - topla(asil);
  for (const x of esnek) asil.set(x.anahtar, Math.min(Math.floor(x.en + (artan * PAY[x.anahtar]!) / pay), Math.round(x.en * EN_COK_KAT)));
  return Object.fromEntries(asil);
}
