import { z } from 'zod';
import { tarihSemasi, zamanSemasi as zaman } from '../zaman.ts';
import { reworkOnerisi } from './rework-onerisi.ts';
import { izlemeEmirSemasi } from './uretim-emirleri.ts';

// Planlamanın bekleyen işleri: onay bekleyen rework önerisi, kararı verilmiş ama adımı doldurulmamış rework, hurda ve redle eksik kalan adet.
export const BEKLEYEN_ISLER_YOLU = '/uretim-emirleri?gorunum=bekleyen';
export const BEKLEYEN_IS_TURLERI = ['oneri', 'doldur', 'telafi'] as const;

const KIMLIK = z.number().int().positive();
export const bekleyenIs = z.object({
  tur: z.enum(BEKLEYEN_IS_TURLERI),
  // Telafide hesabın kök emri, ötekilerde hatanın görüldüğü emir.
  emir: z.object({ id: KIMLIK, emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(), adet: z.number().int(), bitti: z.boolean() }),
  adet: KIMLIK,
  // Hatalı kaydın işi; telafide null.
  rework: z.object({
    hataliKaydiId: KIMLIK, opNo: z.number().int(), opAd: z.string(), neden: z.string(), aciklama: z.string().nullable(), oneri: reworkOnerisi.nullable(),
    // Aynı kaydın bir önceki geri verilişi: planlama neyi neden geri verdiğini görür.
    oncekiGeriVerme: z.string().nullable(),
    hedefEmir: z.object({ id: KIMLIK, emirNo: z.string(), surum: z.number().int() }), reworkIsEmriId: KIMLIK,
  }).nullable(),
  telafi: z.object({ hurda: z.number().int(), red: z.number().int(), onceki: z.number().int(), vazgecilen: z.number().int() }).nullable(),
  // İşi bekleten: öneren ya da karar veren kişi; telafide null.
  kisi: z.string().nullable(), bekliyor: zaman, gecikti: z.boolean(),
  musteriTermini: tarihSemasi.nullable(),
});
// emirler: işlerin emir satırları, listedeki biçimiyle; bitmiş emir ve partilere bölünmüş kök emir açık listede olmadığı için buradan çizilir.
// İsteğe bağlı: bu alandan önce yazılmış istemci verisi geçerli kalır.
export const bekleyenIslerCevabi = z.object({ isler: z.array(bekleyenIs), emirler: z.array(izlemeEmirSemasi).optional() });

// adet: ekranda görülen eksik; o arada değiştiyse reddedilir.
export const telafiGerekmiyorGovdesi = z.object({
  adet: KIMLIK, neden: z.string().trim().min(1, 'Nedenini yazın.').max(500, 'En çok 500 karakter olur.'),
}).strict();
export const telafiGerekmiyorCevabi = z.object({ kaldi: z.number().int().min(0) });

export type BekleyenIs = z.output<typeof bekleyenIs>;
export type BekleyenIslerCevabi = z.output<typeof bekleyenIslerCevabi>;
