import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';
import { emirDurumu } from './uretim-emirleri.ts';
import { IADE_NEDENLERI } from './stok.ts';

// 5818: müşteriden dönen parçanın yerine yenisi gidecek mi; kararı satış siparişte, her iade için verir.
const KIMLIK = z.number().int().positive();
const miktar = z.number().nonnegative();

export const IADE_KARARI_NEDENLERI = ['musteri_istemiyor', 'tutar_dusulecek', 'fazla_gonderilmisti', 'ayri_siparis', 'diger'] as const;
export type IadeKarariNedeni = (typeof IADE_KARARI_NEDENLERI)[number];

const kararMiktari = z.string().trim().regex(/^\d{1,11}(\.\d{1,3})?$/, 'Adet en çok üç ondalıklı bir sayı olmalı (örnek: 2).');
export const siparisIadeKarariGovdesi = z.object({
  malKabulSatiriId: KIMLIK,
  gonderilecek: kararMiktari,
  gonderilmeyecek: kararMiktari,
  neden: z.enum(IADE_KARARI_NEDENLERI).nullable(),
  aciklama: z.string().trim().max(500, 'En çok 500 karakter.').transform((a) => (a === '' ? null : a)).nullable(),
  // Kişinin gördüğü son karar: arada başkası yazdıysa karar üstüne yazılmaz.
  sonKararId: KIMLIK.nullable(),
  // Karar yüzünden fazla görünecek adet; kişi pencerede görüp onayladıysa gönderilir.
  gorulenFazla: miktar.optional(),
  // Kişinin pencerede gördüğü adetle, dönenin yerine taslak üretim emri de açılır.
  emirAdedi: z.number().int().min(1).max(1_000_000).optional(),
}).strict();
export const iadeFazlasiAyrintisi = z.object({ iadeFazlasi: miktar });

export const siparisIadeKarariKaydi = z.object({
  id: KIMLIK, gonderilecek: miktar, gonderilmeyecek: miktar, neden: z.enum(IADE_KARARI_NEDENLERI).nullable(), aciklama: z.string().nullable(), kisi: z.string().nullable(), an: zamanSemasi,
});
export const siparisIadesiSatiri = z.object({
  malKabulSatiriId: KIMLIK, malKabulId: KIMLIK, malKabulNo: z.string(), an: zamanSemasi, lotNo: z.string().nullable(), teslimSira: z.number().int().nullable(),
  neden: z.enum(IADE_NEDENLERI), aciklama: z.string().nullable(),
  miktar, geriGonderilen: miktar,
  // Geri gönderilen düşülmüş hâl; toplamı dönen adettir.
  donen: miktar, bekleyen: miktar, gonderilecek: miktar, gonderilmeyecek: miktar,
  // Bu özellikten önce alınmış, kararı verilmemiş iade: siparişin kalanını ve durumunu değiştirmez.
  eski: z.boolean(),
  // En yeni önce.
  kararlar: z.array(siparisIadeKarariKaydi),
});
export const siparisIadeleriCevabi = z.object({
  // Kapalı siparişten yenisi gönderilmez.
  gonderilebilir: z.boolean(),
  emirAcabilir: z.boolean(),
  kalemler: z.array(z.object({
    satirId: KIMLIK, birim: z.string().nullable(),
    // Depodan çıkan toplam; sipariş kalanı iadelerle birlikte hesaplanır.
    giden: miktar, kalan: miktar, fazla: miktar,
    donen: miktar, bekleyen: miktar, gonderilecek: miktar, yerineBekleyen: miktar,
    iadeler: z.array(siparisIadesiSatiri),
    // Üretilen kalemde yerine açılmış emirler ve yenisi için emir adedinin hesabı (paylasilan/iade-yerine-emri.ts); öteki kalemde null.
    uretim: z.object({
      gonderilecek: miktar, ek: miktar, bosluk: z.number(), dogrudan: miktar, emirdeki: miktar,
      // Emir buradan açılamıyorsa nedeni; kapalı siparişte ikisi de okunmaz.
      engel: z.string().nullable(), serbest: miktar.nullable(),
      emirler: z.array(z.object({ id: KIMLIK, no: z.string(), durum: emirDurumu, adet: miktar, acik: z.boolean() })),
    }).nullable(),
  })),
  // Bu kararla açılan emir.
  acilanEmir: z.object({ no: z.string(), uyarilar: z.array(z.string()) }).optional(),
});
// Sipariş akışında kalemin iadesi; iadesi olmayan kalemde alan yoktur.
export const kalemIadesiOzeti = z.object({ donen: miktar, bekleyen: miktar, gonderilecek: miktar, yerineBekleyen: miktar, ek: miktar });

export type SiparisIadeKarariGovdesi = z.output<typeof siparisIadeKarariGovdesi>;
export type SiparisIadesiSatiri = z.output<typeof siparisIadesiSatiri>;
export type SiparisIadeleriCevabi = z.output<typeof siparisIadeleriCevabi>;
export type KalemIadesiOzeti = z.output<typeof kalemIadesiOzeti>;
