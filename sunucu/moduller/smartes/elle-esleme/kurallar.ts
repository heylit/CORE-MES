import type { SmartesAdayi } from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import { type AynaSatiri, bilgiKodu } from '../kurallar.ts';

// 5099: iş emrinin SmartES'te var olan bir kayda elle eşlenmesi ve bağın koparılması.
export const bagOzeti = (adet: number): string => JSON.stringify([['Quantity', adet]]);
export function ozetAdedi(ozet: string | null): number | null {
  const n = /^\[\["Quantity",(\d+)\]\]$/.exec(ozet ?? '')?.[1];
  return n === undefined ? null : Number(n);
}
// Eşlemeden önce üretilmiş olabilecek adet kendiliğinden yazılmaz. `bas`: adedin üretilmiş olabileceği aralığın başı; bilinmiyorsa önce sayılır.
export const bagOncesiMi = (bagZamani: Date | null, bas: Date | null): boolean => bagZamani !== null && (bas === null || bas.getTime() < bagZamani.getTime());

export const numaraBaskasindaIletisi = (no: string): string => `${no} numarası SmartES'te başka bir adıma eşlenmiş; gönderilirse o kayıt değişirdi`;
export const KOPAN_ACIK = 'Bağı koparılan aynı numaralı kayıt SmartES\'te açık; gönderilirse o kayda yazılırdı. Yeniden eşleyin ya da SmartES\'te pasife alın';
export const IKINCI_KAYIT = 'SmartES\'te bu numara ve operasyonla ikinci kayıt var; sayım yazılmıyor. Fazla kaydı SmartES\'te silin ya da bağı koparıp doğru kaydı eşleyin';

export const ayniIs = (a: Pick<AynaSatiri, 'no' | 'operasyon'>, b: Pick<AynaSatiri, 'no' | 'operasyon'>): boolean => a.no === b.no && bilgiKodu(a.operasyon) === bilgiKodu(b.operasyon);

export interface AdayHali { satir: AynaSatiri; ayni: number; bagliAdim: string | null; emirOldu: boolean }
export function adayEngeli(a: AdayHali): string | null {
  if (a.bagliAdim !== null) return `${a.bagliAdim} adımına bağlı`;
  if (a.emirOldu) return 'CORE\'a emir olarak alınmış';
  if (a.satir.bitti) return 'SmartES\'te bitmiş';
  if (a.satir.pasif) return 'SmartES\'te pasif';
  if (bilgiKodu(a.satir.operasyon) === '') return 'Operasyonu okunamadı';
  return a.ayni > 1 ? 'Aynı numara ve operasyonla birden çok kayıt var; hangisinin sayıldığı bilinemez' : null;
}

export interface EslenecekAdim { stokNo: string; operasyonKodu: string | null; adet: number }
export function adayUyarilari(adim: EslenecekAdim, x: Pick<AynaSatiri, 'stok' | 'operasyon' | 'adet'>): string[] {
  const l: string[] = [];
  if (x.stok !== null && x.stok.trim().toLowerCase() !== adim.stokNo.trim().toLowerCase()) l.push(`Stok farklı: SmartES ${x.stok}, CORE ${adim.stokNo}`);
  if (adim.operasyonKodu !== null && bilgiKodu(x.operasyon).toLowerCase() !== adim.operasyonKodu.toLowerCase()) l.push(`Operasyon farklı: SmartES ${bilgiKodu(x.operasyon)}, CORE ${adim.operasyonKodu}`);
  if (x.adet !== null && x.adet !== adim.adet) l.push(`Adet farklı: SmartES ${String(x.adet)}, CORE ${String(adim.adet)}`);
  return l;
}

// SmartES süzgecinin kapsamı bilinmez (VARSAYIM: içerir); listelenen satır aranan metni gerçekten taşır.
export const arananiTasir = (x: AynaSatiri, ara: string): boolean => {
  const m = ara.toLocaleLowerCase('tr');
  return [x.no, x.stok, x.operasyon, x.takipNo].some((y) => y !== null && y.toLocaleLowerCase('tr').includes(m));
};
// Seçilebilenler önce, sonra uyarısı az olan, en yeni.
export const adaySirasi = (a: SmartesAdayi, b: SmartesAdayi): number =>
  Number(a.engel !== null) - Number(b.engel !== null) || a.uyarilar.length - b.uyarilar.length || (b.tarih ?? '').localeCompare(a.tarih ?? '') || b.smartesId - a.smartesId;
