import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { KM_KRITIKLIKLER } from './kalite-merkezi-kategori-onayi.ts';

// 4524 D3 (karar 1 a): tedarikçinin kalite bilgisi firma kimliğiyle tek satırdır (eski Kalite tedarikçi kaydından kopyalandı).
// Satırı olmayan firmada `bilgi` null'dır; alan yoksa null, sıfır ya da boş metin uydurulmaz.
export const KM_YETKILI_SECENEKLERI = ['Uygulanamaz', 'Evet', 'Hayır'] as const;
// Eski kayıttan taşınan alanlar (kalite_merkezi_belge 'sup' gövdesindeki adlarıyla); kopyalanan kayıtta genel yazma bunları değiştiremez.
export const KM_TASINAN_TEDARIKCI_ALANLARI = ['kritik', 'yetkili', 'serts', 'sertBitis', 'sonDenetim', 'iletisim', 'not'] as const;

const metin = (en: number) => z.string().trim().min(1).max(en).nullable();
export const kmKaliteBilgisiAlanlari = z.object({
  kritiklik: z.enum(KM_KRITIKLIKLER).nullable(),
  yetkiliDistributor: z.enum(KM_YETKILI_SECENEKLERI).nullable(),
  sertifikalar: z.array(z.string().trim().min(1).max(80)).max(40),
  sertifikaBitisi: tarihSemasi.nullable(),
  sonDenetim: tarihSemasi.nullable(),
  kaliteIrtibati: metin(500),
  flowDownNotu: metin(10000),
});
export type KmKaliteBilgisiAlanlari = z.output<typeof kmKaliteBilgisiAlanlari>;

export const kmKaliteBilgisi = kmKaliteBilgisiAlanlari.extend({
  kaynak: z.enum(['gecis', 'elle']),
  kisiId: z.number().int().positive().nullable(),
  kisiAdi: z.string().nullable(),
  zaman: zamanSemasi,
  surum: z.number().int().positive(),
});
export type KmKaliteBilgisi = z.output<typeof kmKaliteBilgisi>;

export const kmKaliteBilgisiParametresi = z.object({ firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
export const kmKaliteBilgisiCevabi = z.object({
  bilgi: kmKaliteBilgisi.nullable(),
  // Bu firmaya kopyalanan eski kayıtlar (Kalite Merkezi'nde salt okunur durur); kimlik ve kod/ad.
  eskiKayitlar: z.array(z.object({ kimlik: z.string(), ad: z.string() })),
  yazabilir: z.boolean(),
});
export type KmKaliteBilgisiCevabi = z.output<typeof kmKaliteBilgisiCevabi>;
// Satır yoksa surum null gönderilir (ilk kayıt); varsa okunan sürüm (iki kişi aynı anda yazarsa 409).
export const kmKaliteBilgisiGovdesi = kmKaliteBilgisiAlanlari.extend({ surum: z.number().int().positive().nullable() });
export type KmKaliteBilgisiGovdesi = z.output<typeof kmKaliteBilgisiGovdesi>;
