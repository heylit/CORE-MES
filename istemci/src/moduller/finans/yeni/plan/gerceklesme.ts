import type { ButceRaporuCevabi, SapmaNotu, YilButcesiKalemi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { CsvDegeri } from '../../../../ortak/veri/csv.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { sayiMetni, tarih, tl } from '../bicim.ts';
import { AY_ADLARI, kalemAdi, yilSecenekleri } from './yil-butcesi.ts';

export type RaporSatiri = ButceRaporuCevabi['satirlar'][number];
export interface RaporSecimi { yil: number; ay: number }

export const KALEMSIZ_ADI = 'Kalemi eşlenmemiş';
export const TOPLAM_ADI = 'Gider ve yatırım toplamı';
export const satirAdi = (s: RaporSatiri): string => (s.kalem === null ? KALEMSIZ_ADI : kalemAdi(s.kalem));

// Rapor bu ayla açılır: bitmiş yılda aralık, başlamamış yılda ocak.
export function raporAyi(yil: number, bugun: string): number {
  const buYil = Number(bugun.slice(0, 4));
  return yil === buYil ? Number(bugun.slice(5, 7)) : yil < buYil ? 12 : 1;
}
export function raporIlkSecimi(bugun: string): RaporSecimi & { yillar: number[] } {
  const { yillar } = yilSecenekleri(bugun);
  const buYil = Number(bugun.slice(0, 4)), yil = yillar.includes(buYil) ? buYil : yillar[0]!;
  return { yillar, yil, ay: raporAyi(yil, bugun) };
}
export const donemMetni = (s: RaporSecimi): string => (s.ay === 1 ? `Oca ${s.yil}` : `Oca-${AY_ADLARI[s.ay - 1]!} ${s.yil}`);

// Durum tek yerde okunur: sınırı sunucu hesaplar, bütçesi girilmemiş kalem aşmış sayılmaz; bütçeyi sınırın altında geçen "içinde" değildir. Gelirin eksiği ay bitmeden işaretlenmez.
export function satirDurumu(s: RaporSatiri): { ad: string; ton: RozetTonu } | null {
  if (s.birikimli.sinirAsildi) return { ad: s.kalem === 'gelir' ? 'Hedefin altında' : 'Bütçe aşıldı', ton: 'hata' };
  const sapma = Number(s.birikimli.sapma ?? 0), gelir = s.kalem === 'gelir';
  if (gelir && (s.birikimli.oran ?? 0) < -10) return { ad: 'Ay bitmedi', ton: 'pasif' };
  if (gelir ? sapma < 0 : sapma > 0) return { ad: 'Sınır içinde', ton: 'uyari' };
  if (s.birikimli.butce !== null) return { ad: gelir ? 'Hedefte' : 'Bütçe içinde', ton: 'tamam' };
  return Number(s.birikimli.gerceklesen) === 0 && Number(s.baglanan) === 0 ? null : { ad: 'Bütçe yok', ton: 'pasif' };
}
export const oranMetni = (oran: number | null): string => (oran === null ? '' : `${oran < 0 ? '-' : ''}%${sayiMetni(Math.abs(oran), 1)}`);

const CSV_BASLIKLARI = [
  'Kalem', 'Ay bütçesi', 'Ay gerçekleşeni', 'Ay sapması', 'Yılbaşından beri bütçe', 'Yılbaşından beri gerçekleşen', 'Yılbaşından beri sapma', 'Sapma (%)', 'Bağlanan', 'Yıllık bütçe', 'Yıl sonu tahmini', 'Durum', 'Neden', 'Önlem',
] as const;
export function raporCsv(r: ButceRaporuCevabi): { basliklar: readonly string[]; satirlar: CsvDegeri[][] } {
  const sayi = (t: string | null): number | null => (t === null ? null : Number(t));
  const satir = (s: RaporSatiri, ad: string): CsvDegeri[] => [
    ad, sayi(s.ay.butce), sayi(s.ay.gerceklesen), sayi(s.ay.sapma), sayi(s.birikimli.butce), sayi(s.birikimli.gerceklesen), sayi(s.birikimli.sapma), s.birikimli.oran,
    sayi(s.baglanan), sayi(s.yillikButce), sayi(s.tahmin), satirDurumu(s)?.ad ?? '',
    s.sapmaNotu === null ? '' : `${s.sapmaNotu.ay === r.ay ? '' : `${AY_ADLARI[s.sapmaNotu.ay - 1]!}: `}${s.sapmaNotu.neden}`, s.sapmaNotu?.onlem ?? '',
  ];
  return { basliklar: CSV_BASLIKLARI, satirlar: [...r.satirlar.map((s) => satir(s, satirAdi(s))), ...(r.giderToplami ? [satir(r.giderToplami, TOPLAM_ADI)] : [])] };
}

// Açıklaması tabloda yazan kalemin kısa adı.
export const kisaKalemAdi = (k: YilButcesiKalemi): string => kalemAdi(k).split(' (')[0]!;
// Nedeni istenen ya da yazılmış kalemler; önceki ayın notu görünür ama bu ay yine neden bekler.
export const nedenSatirlari = (r: ButceRaporuCevabi): { kalem: YilButcesiKalemi; satir: RaporSatiri; bekliyor: boolean }[] =>
  r.satirlar.flatMap((s) => (s.kalem !== null && (s.birikimli.sinirAsildi || s.sapmaNotu !== null) ? [{ kalem: s.kalem, satir: s, bekliyor: r.nedenBekleyen.some((b) => b.birim === r.birim && b.kalem === s.kalem) }] : []));
export function bekleyenBirimler(r: ButceRaporuCevabi): { birim: number | null; kalemler: YilButcesiKalemi[] }[] {
  const l = new Map<number | null, YilButcesiKalemi[]>();
  for (const b of r.nedenBekleyen) if (b.birim !== r.birim && b.birim !== 'hepsi') l.set(b.birim, [...l.get(b.birim) ?? [], b.kalem]);
  return [...l].map(([birim, kalemler]) => ({ birim, kalemler }));
}
export const notYazani = (n: SapmaNotu, ay: number): string => [
  `${n.kisi.ad ?? 'Bilinmeyen kişi'}, ${tarih(tesisGunu(Date.parse(n.zaman)))}`,
  ...(n.ay === ay ? [] : [`${AY_ADLARI[n.ay - 1]!} ayı için yazıldı`]),
  ...(n.eskiTutar ? [`eski tutara göre: gerçekleşen ${tl(Number(n.gerceklesen))}, bütçe ${tl(Number(n.butce))}`] : []),
].join('; ');

// Sırası not sırasıdır (`raporNotlari`).
export const NOT_KAYDI_ADLARI: Record<ButceRaporuCevabi['notKayitlari'][number]['not'], string> = {
  siparistenDagitilan: 'Satırları tam eşlenmemiş fatura', siparisiBagsiz: 'Siparişe bağlanmamış fatura', faturasiEksik: 'Faturası eksik olabilecek sipariş',
  faturasiBaglanmamis: 'Teslim alınmış, faturası bağlanmamış sipariş', sonrakiYil: 'Teslimi sonraki yıla kalan sipariş', hesaplanamayan: 'Kuru olmayan sipariş',
};
// Rapordaki sayının neyi içerip içermediği: yalnız sıfırdan büyük olan yazılır.
export function raporNotlari(r: ButceRaporuCevabi): string[] {
  const n = r.notlar;
  if (n === null) return [];
  const butcesiz = r.satirlar.filter((s) => s.kalem !== null && s.kalem !== 'gelir' && s.butcesizAy > 0 && s.yillikButce !== null).map(satirAdi);
  return [
    ...(n.siparistenDagitilan > 0 ? [`${n.siparistenDagitilan} faturanın sipariş satırları tam eşlenmemiş; eşlenmeyen tutar siparişin satırlarına değerleriyle dağıtıldı.`] : []),
    ...(n.siparisiBagsiz.adet > 0 ? [`Açık siparişi olan firmaların siparişe bağlanmamış ${n.siparisiBagsiz.adet} faturası var (${tl(Number(n.siparisiBagsiz.tutar))}). Aynı alım bağlananda da görünüyor olabilir; faturayı siparişine bağlayın.`] : []),
    ...(n.faturasiEksik.adet > 0 ? [`${n.faturasiEksik.adet} sipariş satırının bir faturası eksik olabilir (${tl(Number(n.faturasiEksik.tutar))}); bağlananda duruyor.`] : []),
    ...(n.faturasiBaglanmamis.adet > 0 ? [`${n.faturasiBaglanmamis.adet} sipariş satırı 90 günden önce teslim alındı, faturası bağlanmamış (${tl(Number(n.faturasiBaglanmamis.tutar))}); bağlanana girmedi.`] : []),
    ...(n.sonrakiYil.adet > 0 ? [`${n.sonrakiYil.adet} sipariş satırının teslimi ${r.yil} sonrasında (${tl(Number(n.sonrakiYil.tutar))}); bu yılın bağlananına girmedi.`] : []),
    ...(n.yaklasik > 0 ? [`${n.yaklasik} sipariş satırının faturası başka para biriminde; kalanı siparişin kuruyla yaklaşık hesaplandı.`] : []),
    ...(n.hesaplanamayan > 0 ? [`${n.hesaplanamayan} sipariş satırının kuru yok; bağlanana girmedi.`] : []),
    ...(n.eslenmemisBirim > 0 ? [`${n.eslenmemisBirim} satın alma biriminin departmanı eşlenmemiş; alımları Şirket geneli'nde görünür.`] : []),
    ...(r.satirlar.some((s) => s.kalem === null) ? [`"${KALEMSIZ_ADI}" satırı: satın alma ayarlarında talep kategorisine bütçe kalemi seçilmemiş alımlar.`] : []),
    ...(butcesiz.length > 0 ? [`Bütçesi girilmemiş ayı olan kalemler: ${butcesiz.join(', ')}. O aylar yıl sonu tahminine sıfır girdi.`] : []),
  ];
}
