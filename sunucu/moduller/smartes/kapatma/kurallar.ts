import type { SmartesKapatmaIslemi } from '#paylasilan/sozlesme/smartes-kapatma.ts';
import type { AynaSatiri } from '../kurallar.ts';
import { BULUNAMADI } from '../bekletme/kurallar.ts';
import type { Parametreler } from '../soap.ts';

// 5099: gönderilmiş işin SmartES'te pasife alınması ve silinmesi. Silme yalnız bu klasörden çağrılır; öteki akışlarda YASAK_METOT_KALIBI sürer.
export const SILME_METODU = 'WorkOrdersDelete';
export const silmeParametreleri = (smartesId: number): Parametreler => [['ID', smartesId]];

const GUN = 86_400_000;
// WorkordersList kaydı planlanan başlangıcıyla süzer: geçmişe ve geleceğe planlanmış iş de görülsün.
export const kayitPenceresi = (simdi: Date): { bas: Date; son: Date } => ({ bas: new Date(simdi.getTime() - 730 * GUN), son: new Date(simdi.getTime() + 365 * GUN) });
// Üretim yok demek için kaydın ömrü 24 saatlik pencerelerle baştan sona okunur; daha eski kayıt silinmez.
export const SILME_PENCERE_SINIRI = 60;
// Kaydın SmartES'te var olabileceği ilk andan bugüne pencereler. Bir gün pay: iki sistemin saat farkı. Sığmıyorsa ya da ilk an bilinmiyorsa null.
export function silmePencereleri(ilk: Date | null, simdi: Date): { bas: Date; son: Date }[] | null {
  if (ilk === null) return null;
  const l: { bas: Date; son: Date }[] = [];
  for (let bas = ilk.getTime() - GUN; bas < simdi.getTime(); bas += GUN) l.push({ bas: new Date(bas), son: new Date(Math.min(bas + GUN, simdi.getTime())) });
  // Pencere yoksa ilk an gelecektedir: okunmamış ömür üretimsiz sayılmaz.
  return l.length === 0 || l.length > SILME_PENCERE_SINIRI ? null : l;
}

export const SURUYOR: Readonly<Record<SmartesKapatmaIslemi, string>> = { pasif: 'SmartES\'te pasife alınıyor', sil: 'SmartES\'ten siliniyor' };
export const PASIF_KALDI = 'SmartES\'te pasif kaldı';

export interface KapatmaHali {
  // SmartES'te hedef numarayı taşıyan bütün kayıtlar; null: okunamadı.
  kayitlar: readonly Pick<AynaSatiri, 'smartesId' | 'pasif' | 'bitti' | 'erpId' | 'uretilen'>[] | null;
  smartesId: number | null;
  // Kayıt başka bir adımın SmartES bağında: bağı koparılan adım ona dokunamaz.
  baskasinda: boolean;
}
export const BASKASINDA = 'SmartES\'teki iş başka bir adıma bağlı';
export type KapatilacakKayit = NonNullable<KapatmaHali['kayitlar']>[number];
export function hedefKayit(h: KapatmaHali): KapatilacakKayit | string {
  if (h.baskasinda) return BASKASINDA;
  if (h.kayitlar === null) return 'SmartES okunamadı';
  if (h.kayitlar.length === 0) return BULUNAMADI;
  if (h.kayitlar.length > 1) return 'SmartES\'te aynı numaralı birden çok kayıt var';
  const x = h.kayitlar[0]!;
  return h.smartesId !== null && h.smartesId !== x.smartesId ? 'SmartES\'teki kayıt değişmiş' : x;
}

export function pasifEngeli(h: KapatmaHali): string | null {
  const x = hedefKayit(h);
  return typeof x === 'string' ? x : x.bitti ? 'SmartES\'te bitmiş' : x.pasif ? 'SmartES\'te zaten pasif' : null;
}

// Silme çağrısı daha önce atılmış ve kayıt artık yoksa SmartES geç silmiştir: silme tamamlanabilir.
export const gecSilindiMi = (h: KapatmaHali & { silmeAtilmis: boolean }): boolean => h.silmeAtilmis && !h.baskasinda && h.kayitlar?.length === 0;

// elle: kayıt CORE'un açtığı değil, eşlediği iş. hareket: CORE'un okuduğu çalışma ya da duruş kaydı. pencere: ömrü okunabilecek kadar yeni.
export function silmeEngeli(h: KapatmaHali & { isEmriId: number; elle: boolean; hareket: boolean; pencere: boolean; silmeAtilmis: boolean }): string | null {
  if (gecSilindiMi(h)) return null;
  if (h.elle) return 'İş SmartES\'te açılmış, CORE silmez';
  const x = hedefKayit(h);
  if (typeof x === 'string') return x;
  if (x.erpId?.trim() !== String(h.isEmriId)) return 'SmartES\'teki ERP numarası bu adımın değil';
  if (x.uretilen === null) return 'üretim adedi okunamadı';
  if (x.uretilen > 0) return 'üretim kaydı var';
  if (h.hareket) return 'çalışma ya da duruş kaydı var';
  return h.pencere ? null : `${String(SILME_PENCERE_SINIRI)} günden eski; SmartES'te silin`;
}
