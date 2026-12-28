import { z } from 'zod';
import type { Islem } from '../islemler.ts';
import { zamanSemasi } from '../zaman.ts';

// 4455: Onaylar ve Vekaletler. Kişinin kendi onay görevleri (bildirim kaydı, sınıf görev, onay türleri). Bekleyen: karar verilmemiş;
// geçmiş: kapanmış. Kişi oturumdan gelir; satır kişinindir.

// Onay işlemleri: bir kaydı ikinci kişi olarak onaylatan işlemler. Görev bildirimi bu işlemlerden birini alana gidiyorsa onaydır.
export const ONAY_ISLEMLERI = [
  'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
  'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla',
  'belge-merkezi.yonetim-yayimla', 'satin-alma.planlama-onayi',
] as const satisfies readonly Islem[];
export type OnayIslemi = (typeof ONAY_ISLEMLERI)[number];

export const ONAY_SONUCLARI = ['onaylandi', 'reddedildi', 'geri-cekildi', 'kapandi'] as const;
export type OnaySonucu = (typeof ONAY_SONUCLARI)[number];

export const ONAY_DONEMLERI = [30, 90, 365] as const;
export const onaylarSorgusu = z.object({
  durum: z.enum(['bekleyen', 'gecmis']).default('bekleyen'),
  // Geçmişte gün sınırı; verilmezse tümü. Bekleyende yok sayılır.
  gun: z.coerce.number().int().min(1).max(3650).optional(),
});
export type OnaylarSorgusu = z.infer<typeof onaylarSorgusu>;

// 4663: kişinin kendi gönderdiği kayıt. Onaylayabilir: dört göz kapalı; başka biri onaylar: dört göz açık ya da modül gönderenin
// kararını hiç kabul etmez. Bu satır bekleyen sayısına girmez.
export const KENDI_GONDERDI = ['onaylayabilir', 'baskasi-onaylar'] as const;
export type KendiGonderdi = (typeof KENDI_GONDERDI)[number];

export const onaySatiri = z.object({
  id: z.number().int().positive(),
  tur: z.string(),
  modul: z.string(),
  baslik: z.string(),
  metin: z.string().nullable(),
  yol: z.string().nullable(),
  geldi: zamanSemasi,
  kapandi: zamanSemasi.nullable(),
  // Kararı bilmeyen kapanışta null; ekranda "Kapandı".
  sonuc: z.enum(ONAY_SONUCLARI).nullable(),
  kararVerenAdi: z.string().nullable(),
  vekaletenAdi: z.string().nullable(),
  // Başkasının gönderdiği kayıtta null.
  kendiGonderdi: z.enum(KENDI_GONDERDI).nullable(),
});
export type OnaySatiri = z.infer<typeof onaySatiri>;

export const onaylarCevabi = z.object({
  kayitlar: z.array(onaySatiri),
  // Bekleyen sayısı her iki durumda da döner (menü ve ekran başlığı).
  sayaclar: z.object({ bekleyen: z.number().int().min(0) }),
});
export type OnaylarCevabi = z.infer<typeof onaylarCevabi>;
