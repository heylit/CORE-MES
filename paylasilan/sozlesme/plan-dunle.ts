import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';
import { defterSatiri } from './planlama.ts';

// 4236 K4: Kokpit'te "Dünle karşılaştır". Seçilen andaki onaylı (canlı) plan, bugünkü onaylı plan ve aradaki canlıya almalar ile değişiklik
// defteri tek okumada gelir; karşılaştırma tahtadaki planla ekranda yapılır. Yalnız okur. Anahtarlar taban-ve-canli ucundakiyle aynıdır:
// k motorun işlem kimliği (çalışmada karşılığı yoksa null), anahtar `emirNo|opNo`.

export const dunkuPlanSorgusu = z.object({ an: zamanSemasi });

const planKaynagi = z.object({ tur: z.enum(['makine', 'kisi']), id: z.number().int().positive() });
const planYeri = z.object({ kaynak: planKaynagi, baslangic: zamanSemasi, bitis: zamanSemasi });

// once: seçilen anda onaylı plandaki yeri (yoksa null: o anda planda değildi); canli: şimdi onaylı plandaki yeri (yoksa null).
// Bölünmüş iş zarfıyla gelir (ilk parçanın başı, son parçanın sonu).
const dunkuIs = z.object({
  k: z.string().nullable(), anahtar: z.string(), isEmriId: z.number().int().positive(), uretimEmriId: z.number().int().positive(),
  once: planYeri.nullable(), canli: planYeri.nullable(),
});

// Seçilen andan sonraki her canlıya alma: kim, ne zaman, taslağın adı; yerini değiştirdiği işler ve taslaktaki değişiklik satırları
// (tür ve özet kayıttaki gibidir; ekran neden uydurmaz).
const canliyaAlma = z.object({
  senaryoId: z.number().int().positive(), ad: z.string(), kisi: z.string().nullable(), zaman: zamanSemasi,
  isEmriIdleri: z.array(z.number().int().positive()),
  degisiklikler: z.array(z.object({ tur: z.string(), ozet: z.string(), isEmriIdleri: z.array(z.number().int()) })),
});

// kayitBasi: onaylı plan geçmişinin tutulmaya başladığı an; seçilen an bundan önceyse ya da geçmiş boşsa karşılaştırma yapılamaz (kayitVar false).
export const dunkuPlanCevabi = z.object({
  an: zamanSemasi,
  kayitVar: z.boolean(),
  kayitBasi: zamanSemasi.nullable(),
  isler: z.array(dunkuIs),
  canliyaAlmalar: z.array(canliyaAlma),
  defter: z.array(defterSatiri),
  // Defter en yeni satırlarla sınırlıdır; daha eskisi varsa true (ekran söyler).
  defterKesildi: z.boolean(),
});

export type DunkuPlanSorgusu = z.output<typeof dunkuPlanSorgusu>;
export type DunkuPlanCevabi = z.output<typeof dunkuPlanCevabi>;
