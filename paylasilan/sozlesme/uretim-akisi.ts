import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import {
  URETIM_AKISI_ARALIKLARI, URETIM_AKISI_ARAMA_SINIRI, URETIM_AKISI_ASAMALARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIPLERI, URETIM_AKISI_SONUCLARI,
  URETIM_AKISI_SIRALANAN_SUTUNLAR, URETIM_AKISI_SURE_TURLERI, URETIM_AKISI_SUZULEN_SUTUNLAR,
  URETIM_AKISI_YER_DURUMLARI, URETIM_AKISI_YER_ISLEMLERI, URETIM_AKISI_YER_TURLERI, URETIM_AKISI_YER_YONLERI,
  URETIM_AKISI_STOK_DUZELTME_TURLERI, URETIM_AKISI_STOK_EYLEMLERI,
} from './uretim-akisi-sabitleri.ts';

// 4218 dilim 1 (karar madde 1 A): Üretim Emirleri'ndeki "Üretim akışı" listesi. Her giriş ve her reddedilen komut bir satırdır;
// liste yalnız okur, düzeltme bugünkü pencerelerle yapılır.

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);

export {
  URETIM_AKISI_ASAMALARI, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_SONUCLARI, SORUNLU_SONUCLAR, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIPLERI, URETIM_AKISI_ARALIKLARI, URETIM_AKISI_ARALIK_SAATI, URETIM_AKISI_ARAMA_SINIRI, URETIM_AKISI_SAYFA_BOYU,
  URETIM_AKISI_PARTI, URETIM_AKISI_SAYIM_SINIRI, URETIM_AKISI_KAYNAK_BUTCESI, URETIM_AKISI_SURE_BUTCESI_MS, URETIM_AKISI_CSV_SINIRI,
  URETIM_AKISI_SONUC_ADLARI, URETIM_AKISI_KAYNAK_ADLARI, URETIM_AKISI_SAHIP_ADLARI, URETIM_AKISI_SUZULEN_SUTUNLAR,
  URETIM_AKISI_YER_TURLERI, URETIM_AKISI_YER_ISLEMLERI, URETIM_AKISI_YER_DURUMLARI, URETIM_AKISI_YER_YONLERI, URETIM_AKISI_EMIRSIZ,
} from './uretim-akisi-sabitleri.ts';
export type { UretimAkisiAsamasi, UretimAkisiSonucu, UretimAkisiKaynagi, UretimAkisiSahibi, UretimAkisiAraligi, UretimAkisiSaatliAraligi, UretimAkisiSureTuru, UretimAkisiSuzulenSutun, UretimAkisiSiralananSutun, UretimAkisiYerTuru, UretimAkisiYerYonu } from './uretim-akisi-sabitleri.ts';

const SUTUN_SUZGECLERI = Object.fromEntries(URETIM_AKISI_SUZULEN_SUTUNLAR.map((s) => [`s_${s}`, z.string().trim().max(URETIM_AKISI_ARAMA_SINIRI).optional()])) as
  Record<`s_${(typeof URETIM_AKISI_SUZULEN_SUTUNLAR)[number]}`, z.ZodOptional<z.ZodString>>;

// 4276: "ozel" aralık tesis günüyle bas..bit (iki uç dahil) ister; öteki aralıklar tarih almaz.
export const uretimAkisiSorgusu = z.object({
  ...listeSorguAlanlari(URETIM_AKISI_SIRALANAN_SUTUNLAR),
  // 5425: yalnız bu emrin kayıtları (emrin partisinin depodaki hareketleri dahil).
  emirId: z.coerce.number<number>().pipe(KIMLIK).optional(),
  aralik: z.enum(URETIM_AKISI_ARALIKLARI).prefault('24s'),
  bas: tarihSemasi.optional(),
  bit: tarihSemasi.optional(),
  asama: z.enum(URETIM_AKISI_ASAMALARI).optional(),
  kaynak: z.enum(URETIM_AKISI_KAYNAKLARI).optional(),
  sorunlu: z.enum(['0', '1']).prefault('0').transform((x) => x === '1'),
  ara: z.string().trim().max(URETIM_AKISI_ARAMA_SINIRI).optional(),
  // 4276-3: sütun süzgeçleri (s_<sütun>=metin): gösterilen metinde geçer, büyük/küçük harf ve Türkçe harf farkı gözetilmez.
  ...SUTUN_SUZGECLERI,
}).superRefine((s, c) => {
  if (s.aralik === 'ozel') {
    if (s.bas === undefined || s.bit === undefined) c.addIssue({ code: 'custom', path: ['bas'], message: 'Özel aralık başlangıç ve bitiş tarihi ister' });
    else if (s.bit < s.bas) c.addIssue({ code: 'custom', path: ['bit'], message: 'Bitiş başlangıçtan önce olamaz' });
  } else if (s.bas !== undefined || s.bit !== undefined) {
    c.addIssue({ code: 'custom', path: ['bas'], message: 'Tarih yalnız özel aralıkta verilir' });
  }
});

// 4276: kaynakların okuma penceresi (yalnız tip; her kaynak kendi SQL'inde uygular). bas dahil, bit hariç (timestamptz; Tümü'de ikisi de
// null). imlec önceki partinin son satırıdır: an UTC mikro saniyeli sabit genişlikli metin (sözlük sırası = zaman sırası), id satır kimliği
// metni; sıra (an, id COLLATE "C") azalan, devam (an, id) < imlec.
export interface UretimAkisiEmirKapsami { id: number; isEmriIdleri: readonly number[] }
export interface UretimAkisiPenceresi {
  bas: string | null;
  bit: string | null;
  imlec: { an: string; id: string } | null;
  sinir: number;
  // 5425: tek emrin kayıtları; her kaynak kendi SQL'inde süzer. Emir kimliği taşımayan kaynak emrin adımlarıyla süzer: adımı olmayan
  // emirde liste boştur ve satır gelmez (boş liste "süzgeç yok" değildir).
  emir?: UretimAkisiEmirKapsami | null;
}
// Her kaynak satırı imleç anahtarını taşır.
export interface UretimAkisiImleci { imlecAni: string; imlecId: string }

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

// 4500: Malzeme ve Stok satırının akıştan düzeltilmesi. tur/id: düzeltilen kayıt (stok hareketi ya da yoldaki teslim); eylemler
// satırda açılabilenler; engel: düzeltilemiyorsa nedeni (düğme pasif, neden yazılı); kapanisKilitli: emrin kapanışı onaylı.
export const uretimAkisiStokDuzeltmesi = z.object({
  tur: z.enum(URETIM_AKISI_STOK_DUZELTME_TURLERI),
  id: KIMLIK,
  eylemler: z.array(z.enum(URETIM_AKISI_STOK_EYLEMLERI)),
  engel: z.string().nullable(),
  kapanisKilitli: z.boolean(),
});
export type UretimAkisiStokDuzeltmesi = z.infer<typeof uretimAkisiStokDuzeltmesi>;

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
  // 5425: sürenin ne ölçtüğü (süre yoksa yok) ve satırın refakat kartı (bilinmiyorsa yok).
  sureTuru: z.enum(URETIM_AKISI_SURE_TURLERI).optional(),
  kart: z.object({ id: KIMLIK, no: z.string() }).optional(),
  // 5425: bölünme ve katılma satırında öteki emir (bağlantı).
  bagliEmir: z.object({ id: KIMLIK, no: z.string() }).optional(),
  // 5425: karar bekleyen sayımda kararı hâlâ verilmemiş adet; sayı sütunlarına ve toplama girmez.
  bekleyenAdet: z.number().int().positive().optional(),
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
  // 4500: Malzeme/Stok satırında düzeltme bilgisi; emre bağlı olmayan üretim yeri hareketinde emirsiz işareti.
  stokDuzelt: uretimAkisiStokDuzeltmesi.optional(),
  emirsiz: z.literal(true).optional(),
});

const asamaSayisi = z.object({ toplam: z.number().int().nonnegative(), sorunlu: z.number().int().nonnegative() });

export const uretimAkisiCevabi = listeCevapSemasi(uretimAkisiSatiri).extend({
  // Aşama çipleri: pencere, kaynak, arama ve "yalnız sorunlu" süzgeci uygulanmış, aşama süzgeci uygulanmamış sayılar. `toplamSinirli`
  // ise okunan kısmın sayılarıdır (gerçek sayı daha büyük olabilir).
  asamalar: z.record(z.enum(URETIM_AKISI_ASAMALARI), asamaSayisi),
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
// 4276-3: CSV bütün eşleşen satırları alır (sayfa yok); en çok URETIM_AKISI_CSV_SINIRI, fazlası 413.
export const uretimAkisiCsvCevabi = z.object({ satirlar: z.array(uretimAkisiSatiri) });
export type UretimAkisiCsvCevabi = z.output<typeof uretimAkisiCsvCevabi>;
export type UretimAkisiSatiri = z.output<typeof uretimAkisiSatiri>;
export type UretimAkisiCevabi = z.output<typeof uretimAkisiCevabi>;
export type UretimAkisiYeri = z.output<typeof uretimAkisiYeri>;
export type UretimAkisiYerSecimi = z.output<typeof uretimAkisiYerSecimi>;
export type UretimAkisiGireni = z.output<typeof uretimAkisiGireni>;
export type UretimAkisiYerleriSorgusu = z.output<typeof uretimAkisiYerleriSorgusu>;
export type UretimAkisiYerleriCevabi = z.output<typeof uretimAkisiYerleriCevabi>;
