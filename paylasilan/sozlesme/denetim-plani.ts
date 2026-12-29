import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Yıllık denetim planının onayı (4881 D4): onay planın kopyasını taşır, fark hep son onaya göredir.
export const PLAN_ALANLARI = ['bolum', 'liste', 'denetci', 'tarih'] as const;
export const PLAN_FARK_TURLERI = ['eklendi', 'cikti', 'degisti'] as const;

const kisi = z.object({ id: z.number().int(), ad: z.string() });
export const planParametresi = z.object({ yil: z.coerce.number<number>().int().min(2020).max(2199) });
// Ozet: onaylayanın ekranda gördüğü planın parmak izi; plan arada değiştiyse onay yazılmaz.
export const planOnaylaGovdesi = z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/) });

const planSatiri = z.object({ denetimId: z.number().int(), no: z.string(), bolum: z.string(), liste: z.string(), denetci: kisi, planTarihi: tarihSemasi });
export const denetimPlaniSemasi = z.object({
  yil: z.number().int(),
  ozet: z.string(),
  satirlar: z.array(planSatiri),
  // Yeniden eskiye; ilki geçerli onaydır.
  onaylar: z.array(z.object({ sira: z.number().int(), kisi, zaman: zamanSemasi, satirlar: z.array(planSatiri) })),
  fark: z.array(z.object({
    denetimId: z.number().int(), no: z.string(), bolum: z.string(), tur: z.enum(PLAN_FARK_TURLERI),
    alanlar: z.array(z.object({ alan: z.enum(PLAN_ALANLARI), eski: z.string(), yeni: z.string() })),
  })),
  // Onaylanamıyorsa nedeni; null ise onaylanabilir.
  engel: z.string().nullable(),
});
export const denetimPlanlariCevabi = z.object({ bugun: tarihSemasi, planlar: z.array(denetimPlaniSemasi) });
export type DenetimPlani = z.output<typeof denetimPlaniSemasi>;
export type DenetimPlanlariCevabi = z.output<typeof denetimPlanlariCevabi>;
export type PlanFarki = DenetimPlani['fark'][number];
export type PlanOnaylaGovdesi = z.input<typeof planOnaylaGovdesi>;

export const DENETCI_KADEMELERI = ['aday', 'ic_denetci', 'bas_denetci', 'yok'] as const;
export const kademeSemasi = z.enum(DENETCI_KADEMELERI);
export const AZAMI_KADEME_DAYANAGI = 500;
export const kademeYazGovdesi = z.object({
  kisiId: z.number().int().positive(),
  kademe: kademeSemasi,
  dayanak: z.string().trim().min(1, 'Dayanağını yazın.').max(AZAMI_KADEME_DAYANAGI, `En çok ${String(AZAMI_KADEME_DAYANAGI)} karakter olur.`),
  gecerlilik: tarihSemasi,
});
export const denetciKademeleriCevabi = z.object({
  bugun: tarihSemasi,
  // Kademesi yazılabilen etkin kişiler.
  kisiler: z.array(kisi),
  // Kişi başına yeniden eskiye; ilki geçerlidir. Hesabı kapanan kişi de listede durur.
  kademeler: z.array(z.object({
    kisi,
    gecmis: z.array(z.object({ id: z.number().int(), kademe: kademeSemasi, dayanak: z.string(), gecerlilik: tarihSemasi, yazan: kisi, zaman: zamanSemasi })).min(1),
  })),
});
export type DenetciKademesi = z.output<typeof kademeSemasi>;
export type DenetciKademeleriCevabi = z.output<typeof denetciKademeleriCevabi>;
export type KademeYazGovdesi = z.input<typeof kademeYazGovdesi>;
