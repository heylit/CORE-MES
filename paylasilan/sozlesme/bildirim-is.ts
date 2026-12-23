import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { kayitYoluMu } from '../sayfa-tanimi.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { BILDIRIM_ONEMLERI, BILDIRIM_SINIFLARI, bildirimSemasi } from './bildirim.ts';
import { GECIKME_NEDENLERI } from './gecikme-nedenleri.ts';
import { KADEME_KAYNAK_ANAHTARLARI } from './kademe-sabitleri.ts';

// Bildirim Merkezi'nin iki okuması (4875 a): bekleyen iş (aynı işin bütün açık bildirimleri tek satır) ve bilgi. Kişi oturumdan gelir.

// gecikti: son günü geçen ya da çok bekleyen; yaklasiyor: son günü yaklaşan; onay: "Okudum, anladım" bekleyen haber; diger: kalan işler.
export const IS_BOLUMLERI = ['gecikti', 'yaklasiyor', 'onay', 'diger'] as const;
export type IsBolumu = (typeof IS_BOLUMLERI)[number];

export const bekleyenIsSemasi = z.object({
  // Listede tekildir; kişiden kişiye değişebilir, saklanmaz.
  anahtar: z.string(),
  bolum: z.enum(IS_BOLUMLERI),
  baslik: z.string(),
  metin: z.string().nullable(),
  yol: z.string().refine(kayitYoluMu).nullable(),
  kaynakModul: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  sinif: z.enum(BILDIRIM_SINIFLARI),
  kademe: z.number().int().min(2).max(5).nullable(),
  // İş günü; kayıt takipte değilse ya da gecikmediyse null.
  gecikmeGun: z.number().int().nonnegative().nullable(),
  sonGun: tarihSemasi.nullable(),
  // Kişinin nedenini yazabildiği gecikme kaydı.
  gecikme: z.object({ kaynak: z.enum(KADEME_KAYNAK_ANAHTARLARI), kayit: z.string() }).nullable(),
  kokNeden: z.enum(GECIKME_NEDENLERI).nullable(),
  aksiyon: z.string().nullable(),
  okunmamis: z.boolean(),
  // "Okudum, anladım" bekleyen bildirimlerin kimlikleri.
  onayBekleyen: z.array(z.number().int()),
  // Son bildirimin anı; bildirimi olmayan gecikmede null.
  son: zamanSemasi.nullable(),
  // İşin açık bildirimleri, yeniden eskiye.
  olaylar: z.array(bildirimSemasi),
});
export type BekleyenIs = z.output<typeof bekleyenIsSemasi>;

export const BEKLEYEN_IS_EN_COK = 500;
// `toplam` bütün işlerdir; liste sınırda kesilmişse `isler` daha kısadır.
export const bekleyenIslerCevabi = z.object({ isler: z.array(bekleyenIsSemasi), toplam: z.number().int().nonnegative() });
export type BekleyenIslerCevabi = z.output<typeof bekleyenIslerCevabi>;

// Zil: `acil`, geciken ya da acil iş ile okunmamış acil haber varken true.
export const bekleyenSayacCevabi = z.object({
  bekleyenIs: z.number().int().nonnegative(), okunmamisBilgi: z.number().int().nonnegative(), acil: z.boolean(),
});
export type BekleyenSayacCevabi = z.output<typeof bekleyenSayacCevabi>;

export const BILGI_SUZGECLERI = ['okunmamis', 'onemli', 'duyuru', 'bilgi'] as const;
export type BilgiSuzgeci = (typeof BILGI_SUZGECLERI)[number];
export const bilgiListeSorgusu = z.object({ ...sayfaSorguAlanlari, goster: z.enum(BILGI_SUZGECLERI).optional() });
export const bilgiListeCevabi = listeCevapSemasi(bildirimSemasi);
export type BilgiListeCevabi = z.output<typeof bilgiListeCevabi>;
