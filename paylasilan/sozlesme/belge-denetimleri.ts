import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi } from '../zaman.ts';
import { DENETIM_BELGELERI } from './denetim-hazirlik.ts';

// Belge denetimleri (4881 D2c): belge kuruluşunun denetim tarihleri ve ona teslim edilecek işlerin son günleri. Son gün bir denetime bağlı
// olabilir; denetim kayınca birlikte kayar.

export const BELGE_DENETIMI_DURUMLARI = ['planli', 'yapildi', 'iptal'] as const;
export const AZAMI_BELGE_DENETIMI_TURU = 200;
export const AZAMI_KURULUS = 200;
export const AZAMI_BELGE_DENETIMI_ACIKLAMASI = 2000;
export const AZAMI_BELGE_DENETIMI_SONUCU = 4000;
export const AZAMI_IPTAL_NEDENI = 500;
export const AZAMI_SON_GUN = 5;

export const belgeDenetimiParametresi = z.object({ id: z.coerce.number<number>().int().positive() });

const bosMetin = (azami: number) => z.string().trim().max(azami, `En çok ${String(azami)} karakter olur.`).nullable().transform((m) => (m === '' ? null : m));
const tur = z.string().trim().min(1, 'Denetimin ya da teslimin adını yazın.').max(AZAMI_BELGE_DENETIMI_TURU);
const tarihler = { baslangic: tarihSemasi, bitis: tarihSemasi };
const metinler = { kurulus: bosMetin(AZAMI_KURULUS), aciklama: bosMetin(AZAMI_BELGE_DENETIMI_ACIKLAMASI) };
const sirali = (g: { baslangic: string; bitis: string }): boolean => g.bitis >= g.baslangic;
const SIRA_HATASI = { message: 'Bitiş tarihi başlangıçtan önce olamaz.', path: ['bitis'] };

export const belgeDenetimiEkleGovdesi = z.object({
  belge: z.enum(DENETIM_BELGELERI),
  tur,
  sonGun: z.boolean(),
  // Yalnız son gün bir denetime bağlanır.
  ustId: z.number().int().positive().nullable(),
  ...tarihler,
  ...metinler,
  // Denetimle birlikte açılan, ona bağlı son günler.
  sonGunler: z.array(z.object({ tur, tarih: tarihSemasi })).max(AZAMI_SON_GUN),
}).refine(sirali, SIRA_HATASI)
  .refine((g) => !g.sonGun || g.bitis === g.baslangic, { message: 'Son gün tek gündür.', path: ['bitis'] })
  .refine((g) => g.sonGun || g.ustId === null, { message: 'Yalnız son gün bir denetime bağlanır.', path: ['ustId'] })
  .refine((g) => !g.sonGun || g.sonGunler.length === 0, { message: 'Son güne başka son gün bağlanmaz.', path: ['sonGunler'] });
export const belgeDenetimiDuzenleGovdesi = z.object({ tur, ...tarihler, ...metinler, ...beklenenSurum }).refine(sirali, SIRA_HATASI);
export const belgeDenetimiDurumGovdesi = z.discriminatedUnion('durum', [
  z.object({ durum: z.literal('yapildi'), sonuc: bosMetin(AZAMI_BELGE_DENETIMI_SONUCU), ...beklenenSurum }),
  z.object({ durum: z.literal('planli'), ...beklenenSurum }),
  z.object({ durum: z.literal('iptal'), neden: z.string().trim().min(1, 'İptal nedenini yazın.').max(AZAMI_IPTAL_NEDENI), ...beklenenSurum }),
]);

export const belgeDenetimiSatiri = z.object({
  id: z.number().int(),
  belge: z.enum(DENETIM_BELGELERI),
  tur: z.string(),
  sonGun: z.boolean(),
  ustId: z.number().int().nullable(),
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  durum: z.enum(BELGE_DENETIMI_DURUMLARI),
  kurulus: z.string().nullable(),
  aciklama: z.string().nullable(),
  sonuc: z.string().nullable(),
  iptalNedeni: z.string().nullable(),
  surum: surumSemasi,
});
export const belgeDenetimleriCevabi = z.object({
  bugun: tarihSemasi,
  denetimler: z.array(belgeDenetimiSatiri),
  // Eski denetim kaydında olup buraya kopyalanmamış tarihler (adlarıyla). `sorunlar` kopyalanamayanlardır, elle eklenir. Eski kayıt okunamadıysa null.
  eski: z.object({ bekleyen: z.array(z.string()), sorunlar: z.array(z.object({ ad: z.string(), neden: z.string() })) }).nullable(),
});
export const belgeDenetimiAktarCevabi = z.object({ aktarilan: z.number().int(), liste: belgeDenetimleriCevabi });

export type BelgeDenetimiDurumu = (typeof BELGE_DENETIMI_DURUMLARI)[number];
export type BelgeDenetimiSatiri = z.output<typeof belgeDenetimiSatiri>;
export type BelgeDenetimleriCevabi = z.output<typeof belgeDenetimleriCevabi>;
export type BelgeDenetimiAktarCevabi = z.output<typeof belgeDenetimiAktarCevabi>;
export type BelgeDenetimiEkleGovdesi = z.input<typeof belgeDenetimiEkleGovdesi>;
export type BelgeDenetimiEkleKaydi = z.output<typeof belgeDenetimiEkleGovdesi>;
export type BelgeDenetimiDuzenleGovdesi = z.input<typeof belgeDenetimiDuzenleGovdesi>;
export type BelgeDenetimiDuzenleKaydi = z.output<typeof belgeDenetimiDuzenleGovdesi>;
export type BelgeDenetimiDurumGovdesi = z.input<typeof belgeDenetimiDurumGovdesi>;
export type BelgeDenetimiDurumKaydi = z.output<typeof belgeDenetimiDurumGovdesi>;
