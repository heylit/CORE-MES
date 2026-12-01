import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// Yalnız testler içindir. Testlerdeki sabit tarihler bu güne göre yazıldı; sipariş tarihi bugünden en çok iki yıl önce olabildiği için
// (tarihAraligiReddi) sabit tarih zamanla reddedilirdi. Tarih bugünle birlikte tam hafta kaydırılır: tarihler arasındaki fark ve haftanın
// günü korunur, bugüne uzaklık en çok altı gün değişir. Yazıldığı haftada tarih aynen döner.
const YAZILDIGI_GUN = '2026-11-29';
const GUN = 86_400_000;
const HAFTA = 7 * GUN;
const kayma = (bugun: string): number =>
  Math.floor((Date.parse(`${bugun}T00:00:00Z`) - Date.parse(`${YAZILDIGI_GUN}T00:00:00Z`)) / HAFTA) * HAFTA;

export function kaydir(tarih: string, bugun: string = tesisGunu(Date.now())): string {
  return new Date(Date.parse(`${tarih}T00:00:00Z`) + kayma(bugun)).toISOString().slice(0, 10);
}
