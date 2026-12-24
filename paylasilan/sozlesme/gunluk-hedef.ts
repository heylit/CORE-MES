import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// 4640: Raporlar > Günlük hedef. Her makine ve kişi için o günkü canlı plana ve kaynak takvimine göre planlanan hedef, iş başlayınca hazırlık
// dahil kalan vardiyadan kesin hedef (hesap paylasilan/uretim-hedefi.ts). Okumada hesaplanır; veri yoksa null ve neden, sıfır uydurulmaz.
export const gunlukHedefSorgusu = z.object({ tarih: tarihSemasi.optional() });

export const IS_HEDEFI_DURUMLARI = ['bekliyor', 'calisiyor', 'tamam'] as const;
const adet = z.number().int().nonnegative();
// Yapılan nettir: önceki günün sayımı ertesi gün geri alınırsa o gün eksiye düşebilir.
const netAdet = z.number().int();
export const isHedefiSemasi = z.object({
  isEmriId: z.number().int().positive(),
  emirNo: z.string(),
  parcaNo: z.string().nullable(),
  parcaAd: z.string().nullable(),
  opNo: z.number().int(),
  opAd: z.string(),
  // Bu kaynakta o güne düşen plan yeri; plan dışı çalışan işte ve gün içinde plandan kalkan işte null.
  planBaslangic: zamanSemasi.nullable(),
  planBitis: zamanSemasi.nullable(),
  durum: z.enum(IS_HEDEFI_DURUMLARI),
  baslama: zamanSemasi.nullable(),
  planlanan: adet.nullable(),
  kesin: adet.nullable(),
  yapilan: netAdet,
  // Yalnız bugün ve başlamış işte: yapılan - şimdiye kadar beklenen; satırın farkı işlerininkinin toplamıdır.
  planaGore: z.number().int().nullable(),
  planDisi: z.boolean(),
  // Hedef verilemiyorsa nedeni ("Çevrim süresi yok", "Vardiya dışında hedef verilmez").
  neden: z.string().nullable(),
});

export const kaynakHedefiSemasi = z.object({
  tur: z.enum(['makine', 'kisi']),
  id: z.number().int().positive(),
  kod: z.string(),
  ad: z.string(),
  istasyon: z.string().nullable(),
  isMerkeziId: z.number().int().nullable(),
  // O günün çalışma aralığı ("08:00–17:00"); takvim yoksa null ve neden.
  vardiya: z.string().nullable(),
  vardiyaDk: z.number().nonnegative().nullable(),
  planlanan: adet.nullable(),
  kesin: adet.nullable(),
  yapilan: netAdet,
  // Yalnız bugün ve başlamış işte: yapılan - şimdiye kadar beklenen.
  planaGore: z.number().int().nullable(),
  doluluk: z.number().nonnegative().nullable(),
  // Kişi satırında işleri sayılan, atandığı makineler (kod).
  makineler: z.array(z.string()),
  isler: z.array(isHedefiSemasi),
  neden: z.string().nullable(),
});

// canli: bugün ve ileri, okumada hesaplanır. kayit: geçmiş gün; planlanan gün başı görüntüsünden, kesin işin ilk başlamasındaki hedeften.
export const GUNLUK_HEDEF_HESAPLARI = ['canli', 'kayit'] as const;
export const gunlukHedefCevabi = z.object({ tarih: tarihSemasi, an: zamanSemasi, hesap: z.enum(GUNLUK_HEDEF_HESAPLARI), kaynaklar: z.array(kaynakHedefiSemasi) });

export type GunlukHedefSorgusu = z.output<typeof gunlukHedefSorgusu>;
export type IsHedefi = z.output<typeof isHedefiSemasi>;
export type KaynakHedefi = z.output<typeof kaynakHedefiSemasi>;
export type GunlukHedefCevabi = z.output<typeof gunlukHedefCevabi>;
