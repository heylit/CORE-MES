import type { UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { HUCRE_TURLERI, type HucreTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { Islem } from '#paylasilan/islemler.ts';

// 4770 D3: hücrenin adı ve kilidi. Yetkisi yetmeyen bunu yazdıktan sonra öğrenmesin; asıl denetim sunucudadır.
const ADLAR: Readonly<Record<HucreTuru, string>> = { giden: 'giden', saglam: 'sağlam', hurda: 'hurda' };
const FASON_ADLARI: Readonly<Record<HucreTuru, string>> = { giden: 'giden', saglam: 'dönen', hurda: 'hasarlı dönen' };
export const hucreAdi = (fason: boolean, tur: HucreTuru): string => (fason ? FASON_ADLARI : ADLAR)[tur];

const GIDIS_YETKISI = 'Gideni yazmak için fason işlemleri yetkisi gerekir.';
const DONUS_YETKISI = 'Döneni yazmak için stok girişi ya da fason dönüşü yetkisi gerekir.';
const DONEN_AZALMAZ = 'Dönen azaltılamaz.';
const GIDEN_AZALMAZ = 'Gideni azaltmak için stok hareketini geri alma yetkisi gerekir.';

type YetkiVar = (islem: Islem) => boolean;
export function hucreKilidi(op: UretimGirisiOperasyonu, tur: HucreTuru, var_: YetkiVar): string | null {
  if (op.kilit !== null || !op.fason) return op.kilit;
  if (tur === 'giden') return var_('uretim-emirleri.fason') ? null : GIDIS_YETKISI;
  return (tur === 'saglam' ? op.donenKilidi : op.hasarliKilidi) ?? (var_('stok.giris') || var_('stok.fason-donus') ? null : DONUS_YETKISI);
}
// Hücre ekranda yazandan aşağı inemiyorsa nedeni.
export function azalmaKilidi(op: UretimGirisiOperasyonu, tur: HucreTuru, var_: YetkiVar): string | null {
  if (!op.fason) return null;
  return tur !== 'giden' ? DONEN_AZALMAZ : var_('stok.geri-al') ? null : GIDEN_AZALMAZ;
}
// Operasyonu bitirme, terminaldeki Bitir'in ve fasonu kapatmanın yetkisidir.
export const bitirebilir = (fason: boolean, var_: YetkiVar): boolean => var_(fason ? 'uretim-emirleri.fason' : 'terminal.uret');
// Dokunmatikte ipucu okunmadığından satırın penceresinde yazılan nedenler; hepsi aynıysa bir kez.
export function kilitNedenleri(op: UretimGirisiOperasyonu, var_: YetkiVar): string[] {
  const l = HUCRE_TURLERI.filter((t) => t !== 'giden' || op.fason).map((t) => ({ ad: hucreAdi(op.fason, t), neden: hucreKilidi(op, t, var_) }));
  if (l.every((x) => x.neden === l[0]!.neden)) return l[0]!.neden === null ? [] : [`Toplam tablodan yazılmaz: ${l[0]!.neden}`];
  const nedenler = [...new Set(l.flatMap((x) => (x.neden === null ? [] : [x.neden])))];
  return nedenler.map((n) => { const adlar = l.filter((x) => x.neden === n).map((x) => x.ad).join(' ve '); return `${adlar.charAt(0).toLocaleUpperCase('tr')}${adlar.slice(1)} tablodan yazılmaz: ${n}`; });
}
