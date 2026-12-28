import { DELIVERY } from './constants.ts';
import type { PurchaseRequest } from './tipler.ts';

const kac = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Teslim şekli seçimi: açılır liste (datalist değil). Metin kutusundaki datalist, kutu doluyken yalnız eşleşen seçeneği gösterir;
// varsayılan dolu geldiği için liste açılmıyordu. Listede olmayan eski değer kaybolmaz, seçenek olarak eklenir.
export function teslimSekliSecenekleri(deger: string): string {
  const d = deger.trim();
  const liste = d === '' || DELIVERY.includes(d) ? DELIVERY : [d, ...DELIVERY];
  return `<option value="">Belirtilmedi</option>${liste.map((x) => `<option value="${kac(x)}"${x === d ? ' selected' : ''}>${kac(x)}</option>`).join('')}`;
}

// Fason siparişinde alan yalnız dönüşü anlatır: gidişi kimin götüreceği depoda gönderirken seçilir (5416).
export const teslimYontemiEtiketi = (r: Pick<PurchaseRequest, 'items'>): string => (r.items.some((k) => k.fason) ? 'Dönüşte malı kim getirecek?' : 'Teslim yöntemi');

// Teslim yöntemi seçilince yazılan şekil. Teklifteki şekil yönteme uyuyorsa o kalır; uymuyorsa yöntemin kendi metni yazılır.
// Nakliyenin dahil olup olmadığı metne yazılmaz: nakliye siparişte ayrı alandır ve sonradan değişebilir.
const DEPODAN_TESLIM = 'Tedarikçi deposundan teslim (EXW)';
const FABRIKAYA_TESLIM = 'Fabrikamıza teslim';
const aliciAlir = (sekil: string): boolean => /\b(EXW|FCA|FOB)\b/i.test(sekil);
export function yonteminSekli(yontem: NonNullable<PurchaseRequest['teslimYontemi']>, tekliftekiSekil: string): string {
  const teklifteki = tekliftekiSekil.trim();
  if (teklifteki !== '' && aliciAlir(teklifteki) === (yontem === 'biz_alacagiz')) return teklifteki;
  return yontem === 'biz_alacagiz' ? DEPODAN_TESLIM : FABRIKAYA_TESLIM;
}
// Siparişte kullanıcının kendi cümlesi: teklifteki, listedeki ya da yöntemin yazdığı metin değildir; yöntem değişince silinmez.
export function sekilElleYazildi(girilen: string | undefined, tekliftekiSekil: string): boolean {
  const g = (girilen ?? '').trim();
  return g !== '' && g !== tekliftekiSekil.trim() && g !== FABRIKAYA_TESLIM && !DELIVERY.includes(g);
}
// Verilmiş siparişte (4811) kayıtlı şekil siparişin kendisinindir: bilinen bir teslim terimi taşımıyorsa sipariş verilirken elle
// yazılmıştır ve yöntem değişince o da korunur.
const TESLIM_TERIMI = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/i;
export function siparisSekliKorunur(girilen: string, kayitli: string): boolean {
  if (girilen.trim() !== kayitli.trim()) return sekilElleYazildi(girilen, kayitli);
  return sekilElleYazildi(girilen, '') && !TESLIM_TERIMI.test(girilen);
}
