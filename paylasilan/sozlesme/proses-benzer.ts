import { z } from 'zod';
import { OPERASYON_GRUP_KODLARI } from './istasyonlar.ts';

// Benzer parçadan ön rota (4405, CAPP K1): kartın 3B modeline en çok benzeyen ve rotası yürürlükte olan kartlar. Benzerlik yalnız
// geometri analizinden (şekil imzası, geometri modülü; 1196 a değişti); süre yalnız gösterilir, ön rotaya yazılmaz (1195 c).

export const AZAMI_BENZER_PARCA = 5;

export const benzerParcalarSorgusu = z.object({ malzemeNo: z.coerce.number<number>().int().positive().max(2147483647) });

// tamam: aday listesi hesaplandı (boş olabilir). Öbürleri kartın kendi modelinin durumudur; aday listesi boştur.
export const BENZER_DURUMLARI = ['tamam', 'model-yok', 'analiz-bekliyor', 'analiz-hatali', 'imza-bekliyor'] as const;

const olcu = z.object({ aMm: z.number(), bMm: z.number(), cMm: z.number(), donel: z.boolean().nullable() });
const kunye = z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() });

// Ön rota operasyon satırına dönüşen rota adımı. Sınıf ve dış türü istemci tipten çıkarır (ön rota formuyla aynı kural); süre gelmez,
// ölçülen ortanca yalnız gösterim içindir.
export const benzerOperasyon = z.object({
  opNo: z.number().int(),
  operasyonTipi: kunye.extend({ grup: z.enum(OPERASYON_GRUP_KODLARI), aktif: z.boolean() }).nullable(),
  tanim: z.string(),
  // Fason ya da dış kontrol adımı: ön rotada dış operasyon.
  disarida: z.boolean(),
  istasyonId: z.number().int().nullable(),
  makineIdleri: z.array(z.number().int()),
  // Kaynak rotada olup katalogda pasif olduğu için alınmayan makine sayısı.
  dusenMakine: z.number().int(),
  olculenBirimDk: z.number().nullable(),
});

export const benzerParca = z.object({
  malzeme: kunye,
  // 0-1; ekranda yüzde.
  benzerlik: z.number().min(0).max(1),
  ayniModel: z.boolean(),
  // Yüz özeti olmayan analiz: yalnız ölçüyle karşılaştırıldı.
  kaba: z.boolean(),
  nedenler: z.array(z.string()).max(4),
  olcu,
  // Rota bilgisi recete-rota.oku ister: yetkisi olmayana rota, operasyonlar ve süre boş gelir (aday ve benzerlik görünür).
  rota: z.object({ harf: z.string().nullable(), adimSayisi: z.number().int() }).nullable(),
  // Adımların ölçülen birim sürelerinin toplamı (her adım son 5 ölçümün ortancası); ölçüm yoksa null.
  olculenBirimDk: z.number().nullable(),
  operasyonlar: z.array(benzerOperasyon),
});

export const benzerParcalarCevabi = z.object({
  durum: z.enum(BENZER_DURUMLARI),
  rotaGorunur: z.boolean(),
  kaynak: z.object({ malzeme: kunye, olcu: olcu.nullable() }),
  adaylar: z.array(benzerParca).max(AZAMI_BENZER_PARCA),
});

export type BenzerParcalarCevabi = z.infer<typeof benzerParcalarCevabi>;
export type BenzerParca = z.infer<typeof benzerParca>;
export type BenzerOperasyon = z.infer<typeof benzerOperasyon>;
