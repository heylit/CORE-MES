import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { zamanSemasi } from '../zaman.ts';
import {
  URETIM_AKISI_ARALIKLARI, URETIM_AKISI_ARAMA_SINIRI, URETIM_AKISI_ASAMALARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIPLERI, URETIM_AKISI_SONUCLARI,
  URETIM_AKISI_YER_DURUMLARI, URETIM_AKISI_YER_ISLEMLERI, URETIM_AKISI_YER_TURLERI, URETIM_AKISI_YER_YONLERI,
} from './uretim-akisi-sabitleri.ts';

// 4218 dilim 1 (karar madde 1 A): Üretim Emirleri'ndeki "Üretim akışı" listesi. Her giriş ve her reddedilen komut bir satırdır;
// liste yalnız okur, düzeltme bugünkü pencerelerle yapılır.

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);

export {
  URETIM_AKISI_ASAMALARI, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_SONUCLARI, SORUNLU_SONUCLAR, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIPLERI, URETIM_AKISI_ARALIKLARI, URETIM_AKISI_ARALIK_SAATI, URETIM_AKISI_ARAMA_SINIRI, URETIM_AKISI_KAYNAK_SINIRI, URETIM_AKISI_SAYFA_BOYU,
  URETIM_AKISI_YER_TURLERI, URETIM_AKISI_YER_ISLEMLERI, URETIM_AKISI_YER_DURUMLARI, URETIM_AKISI_YER_YONLERI,
} from './uretim-akisi-sabitleri.ts';
export type { UretimAkisiAsamasi, UretimAkisiSonucu, UretimAkisiKaynagi, UretimAkisiSahibi, UretimAkisiAraligi, UretimAkisiYerTuru, UretimAkisiYerYonu } from './uretim-akisi-sabitleri.ts';

export const uretimAkisiSorgusu = z.object({
  ...sayfaSorguAlanlari,
  aralik: z.enum(URETIM_AKISI_ARALIKLARI).prefault('24s'),
  asama: z.enum(URETIM_AKISI_ASAMALARI).optional(),
  kaynak: z.enum(URETIM_AKISI_KAYNAKLARI).optional(),
  sorunlu: z.enum(['0', '1']).prefault('0').transform((x) => x === '1'),
  ara: z.string().trim().max(URETIM_AKISI_ARAMA_SINIRI).optional(),
});

const adli = z.object({ id: KIMLIK, ad: z.string() });

// 4248 G5 (4218 ek 1 A2, ek 2 a): Giren/Nereden/Çıkan/Nereye. Yer iç konum (konumId) ya da dış firma (firmaId); "rota" rotadaki hedeftir.
// islem hücreden onaylanan son hareketin kimliği ve halidir: Geri al ona gider.
export const uretimAkisiYeri = z.object({
  tur: z.enum(URETIM_AKISI_YER_TURLERI),
  ad: z.string(),
  konumId: KIMLIK.nullable(),
  istasyonId: KIMLIK.nullable(),
  firmaId: KIMLIK.nullable(),
  rota: z.boolean(),
});
export const uretimAkisiYerSecimi = uretimAkisiYeri.extend({
  // hareketId: teslimin taşıma hareketi (Geri al ona gider); istekte ve hareketi olmayan teslimde null.
  islem: z.object({ tur: z.enum(URETIM_AKISI_YER_ISLEMLERI), id: KIMLIK, durum: z.enum(URETIM_AKISI_YER_DURUMLARI), hareketId: KIMLIK.nullable() }).nullable(),
});
export const uretimAkisiGireni = z.object({ malzemeId: KIMLIK, ad: z.string(), miktar: z.string().nullable(), birim: z.string().nullable() });

export const uretimAkisiSatiri = z.object({
  id: z.string(),
  zaman: zamanSemasi,
  asama: z.enum(URETIM_AKISI_ASAMALARI),
  islem: z.string(),
  emir: z.object({ id: KIMLIK, no: z.string() }).nullable(),
  parca: z.object({ no: z.string(), ad: z.string() }).nullable(),
  adim: z.object({ id: KIMLIK, opNo: z.number().int(), ad: z.string() }).nullable(),
  makine: adli.nullable(),
  istasyon: adli.nullable(),
  ureten: adli.nullable(),
  baslangic: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
  sureDk: z.number().int().nonnegative().nullable(),
  saglam: z.number().int().nullable(),
  hurda: z.number().int().nullable(),
  kaynak: z.enum(URETIM_AKISI_KAYNAKLARI).nullable(),
  sonuc: z.enum(URETIM_AKISI_SONUCLARI),
  sahip: z.enum(URETIM_AKISI_SAHIPLERI).nullable(),
  neden: z.string().nullable(),
  // Adım düzeyindedir (sayım satırına bağ yok); adımsız ya da üretim dışı satırda boş.
  giren: uretimAkisiGireni.nullable(),
  nereden: uretimAkisiYerSecimi.nullable(),
  cikan: z.number().int().nonnegative().nullable(),
  nereye: uretimAkisiYerSecimi.nullable(),
  // 4276: saat girilmeden yazılmış elle sayım; ekran zamanı yalnız tarih olarak gösterir. Öteki satırlarda yok.
  saatsiz: z.literal(true).optional(),
});

const asamaSayisi = z.object({ toplam: z.number().int().nonnegative(), sorunlu: z.number().int().nonnegative() });

export const uretimAkisiCevabi = listeCevapSemasi(uretimAkisiSatiri).extend({
  // Aşama çipleri: pencere, kaynak, arama ve "yalnız sorunlu" süzgeci uygulanmış, aşama süzgeci uygulanmamış sayılar.
  asamalar: z.record(z.enum(URETIM_AKISI_ASAMALARI), asamaSayisi),
  kesildi: z.boolean(),
});

// Hücreye basınca açılan yer listesi (adım ve yön için). serbest: nereden'de konumdaki serbest miktar; pasif: seçilemeyen satırın nedeni.
export const uretimAkisiYerleriSorgusu = z.object({ isEmriId: z.coerce.number().int().positive().max(TAM_SAYI_UST), yon: z.enum(URETIM_AKISI_YER_YONLERI) });
export const uretimAkisiYerleriCevabi = z.object({
  yerler: z.array(uretimAkisiYeri.extend({ serbest: z.string().nullable(), pasif: z.string().nullable() })),
  // 4248 D6: Onayla'nın gövdesi. nereden: adımın girdisi ve isteyen istasyon; nereye: adımın çıktısı, istasyondaki serbest miktarı ve
  // sonraki adım fasonsa o adım. Sunucu komutta aynı kuralları yeniden denetler. Girdi ya da çıktı yoksa null.
  onay: z.object({
    malzemeId: KIMLIK, statuId: KIMLIK.nullable(), istasyonId: KIMLIK.nullable(), kaynakKonumId: KIMLIK.nullable(),
    serbest: z.string().nullable(), fasonIsEmriId: KIMLIK.nullable(),
  }).nullable(),
});

export type UretimAkisiSorgusu = z.output<typeof uretimAkisiSorgusu>;
export type UretimAkisiSatiri = z.output<typeof uretimAkisiSatiri>;
export type UretimAkisiCevabi = z.output<typeof uretimAkisiCevabi>;
export type UretimAkisiYeri = z.output<typeof uretimAkisiYeri>;
export type UretimAkisiYerSecimi = z.output<typeof uretimAkisiYerSecimi>;
export type UretimAkisiGireni = z.output<typeof uretimAkisiGireni>;
export type UretimAkisiYerleriSorgusu = z.output<typeof uretimAkisiYerleriSorgusu>;
export type UretimAkisiYerleriCevabi = z.output<typeof uretimAkisiYerleriCevabi>;
