// 5692: kalanı kapatılan siparişin tek kuralı ve tek metni. Kapatma teslim değildir: sunucu ve bütün ekranlar buradan okur.
export const SIPARIS_KAPANISLARI = ['gelmeden', 'kalani'] as const;
export type SiparisKapanisi = (typeof SIPARIS_KAPANISLARI)[number];
export const KAPANIS_ADLARI: Readonly<Record<SiparisKapanisi, string>> = { gelmeden: 'Gelmeden kapatıldı', kalani: 'Kalanı kapatıldı' };
// Talebin beklenecek malı kalmadığında statüsü; talep birden çok siparişten oluşabilir.
export const TALEP_KAPANIS_ADLARI: Readonly<Record<SiparisKapanisi, string>> = { gelmeden: 'Gelmeden kapatıldı', kalani: 'Kısmi geldi, kalanı kapatıldı' };
export const statuKapanisi = (statu: string | null | undefined): SiparisKapanisi | null => (statu === 'gelmeden_kapatildi' ? 'gelmeden' : statu === 'kalani_kapatildi' ? 'kalani' : null);

// Tam gelmiş siparişin kapatılacak kalanı yoktur. Gelen malın hepsi iade edilmişse net sıfırdır ama mal gelmiştir: "gelmeden" değildir.
export function siparisKapanisi(s: { kapatildi: boolean; tamGeldi: boolean; teslimVar: boolean }): SiparisKapanisi | null {
  if (!s.kapatildi || s.tamGeldi) return null;
  return s.teslimVar ? 'kalani' : 'gelmeden';
}

export interface KapananSatir { miktar: string | number; gelen: string | number | null; birim: string }
const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
const gelenSayi = (r: KapananSatir): number => Math.max(0, Number(r.gelen ?? 0));
// Bir kalemin fazlası ötekinin eksiğini örtmesin diye her satır kendi miktarıyla sınırlanır; birimler farklıysa miktar toplanmaz.
export function kapanisGelenMetni(kapanis: SiparisKapanisi, satirlar: readonly KapananSatir[]): string | null {
  if (kapanis === 'gelmeden' || satirlar.length === 0) return null;
  if (satirlar.every((r) => gelenSayi(r) === 0)) return 'gelen iade edildi';
  if (new Set(satirlar.map((r) => r.birim)).size > 1) {
    return `${satirlar.filter((r) => gelenSayi(r) >= Number(r.miktar)).length} / ${satirlar.length} kalem tam geldi`;
  }
  const topla = (l: readonly number[]): number => Number(l.reduce((n, x) => n + x, 0).toFixed(4));
  return `${sayi(topla(satirlar.map((r) => Math.min(gelenSayi(r), Number(r.miktar)))))} / ${sayi(topla(satirlar.map((r) => Number(r.miktar))))} geldi`;
}
// Tek satırlık yer (takvim, CSV) için rozet ve gelen birlikte.
export const kapanisYazisi = (kapanis: SiparisKapanisi, gelen: string | null): string => (gelen === null ? KAPANIS_ADLARI[kapanis] : `${KAPANIS_ADLARI[kapanis]}, ${gelen}`);
export const kapanisMetni = (kapanis: SiparisKapanisi, satirlar: readonly KapananSatir[]): string => kapanisYazisi(kapanis, kapanisGelenMetni(kapanis, satirlar));
