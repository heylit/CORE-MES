import { z } from 'zod';
import { KATALOG_KART_DURUMLARI, KATALOG_TURLERI } from './malzemeler.ts';
import { KALITE_DURUMLARI, KONUM_TURLERI } from './stok.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Malzeme 360 (kart 1296, kararlar 1277 a, 1278 a, 1294 a): bir malzemenin elde, gelecek, para ve kalite hâli tek ekranda.
// Modül tablosuzdur ve yazmaz; sahip modüllerin dışa açık okumalarını birleştirir. Miktarlar numeric metindir; veri yoksa null.

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const miktar = z.string();

export const malzemeParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

export const malzemeAramaSorgusu = z.object({
  metin: z.string().trim().max(60).optional(),
  sayfa: z.coerce.number<number>().int().min(1).max(100_000).prefault(1),
});
export const malzemeAramaSatiri = z.object({
  id: KIMLIK, kod: z.string(), ad: z.string().nullable(), tur: z.enum(KATALOG_TURLERI), birim: z.string().nullable(),
  // Bütün konumlardaki toplam; bakiyesi olmayan malzemede null.
  stok: z.string().nullable(),
});
export const malzemeAramaCevabi = z.object({
  satirlar: z.array(malzemeAramaSatiri), toplam: z.number().int().nullable(), sayfa: z.number().int(), sayfaBoyu: z.number().int(),
});

// Malzemenin hâli (1278 a): stok bakiyesinin beş ekseninden (konum türü, statü, kalite durumu, rezerve, lot) türetilen tek etiket.
// Şema değişmez; kural sunucuda saf işlevdir. "Siparişte" bakiyesi olmayan gelecek miktardır.
export const HALLER = ['siparis', 'kabul', 'kalite_bekliyor', 'red', 'sartli', 'fason', 'uretimde', 'rezerve', 'serbest', 'hurda'] as const;
export type Hal = (typeof HALLER)[number];
export const halGirdisi = z.object({
  konumTuru: z.enum(KONUM_TURLERI),
  statuId: z.number().int().nullable(),
  kaliteDurumu: z.enum(KALITE_DURUMLARI),
  rezerveMi: z.boolean(),
});
export type HalGirdisi = z.output<typeof halGirdisi>;

// Stok'un değer gruplarıyla bugünkü dağılım (228 a tanımı; stok sahibidir). Konum x hal ayrıntısı stok okuması gelince eklenecek
// (UYUM-BORCU madde 1).
export const STOK_GRUPLARI = ['kullanilabilir', 'kalite', 'fason', 'yolda', 'hurda', 'diger'] as const;
export type StokGrubu = (typeof STOK_GRUPLARI)[number];
export const stokOzeti = z.object({
  toplam: miktar,
  // Stok ekranındaki serbest sayısı (4889); `kullanilabilir` grubu yalnız raf, kabul ve zemindir.
  serbest: miktar,
  gruplar: z.array(z.object({ grup: z.enum(STOK_GRUPLARI), miktar })),
});

// Tedarikçi adı yalnız mal kabul yapana ve satın almayı okuyana gider (2890 kuralı); öteki kişide alan cevapta hiç yoktur.
export const gelecekSatiri = z.object({
  siparisNo: z.string(), tarih: tarihSemasi.nullable(), miktar, birim: z.string(), tedarikciAdi: z.string().nullable().optional(),
});

export const partiSatiri = z.object({
  partiId: z.number().int(), lotNo: z.string(), tedarikciPartiNo: z.string().nullable(), kayitZamani: zamanSemasi, acikNcr: z.boolean(),
});

// Para bölümü yalnız finans.oku taşıyana dolar (stok panosuyla aynı kural). TL karşılığı hesaplanamayan fiyat null.
export const fiyatBilgisi = z.object({
  ortalamaAlis: z.object({ tryBirimFiyat: z.string().nullable(), teslimSayisi: z.number().int() }).nullable(),
  sonAlis: z.object({ birimFiyat: z.string(), paraBirimi: z.string(), tryBirimFiyat: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  kg: z.object({ kgFiyati: z.string(), paraBirimi: z.string(), tryKgFiyati: z.string().nullable(), tryBirimFiyati: z.string().nullable(), gecerlilik: z.string() }).nullable(),
});

export const malzeme360Cevabi = z.object({
  kart: z.object({
    // kimlik: malzeme kartının katalogdaki adresi (/malzemeler/kart/:kimlik).
    id: KIMLIK, kimlik: z.string(), kod: z.string(), ad: z.string().nullable(), tur: z.enum(KATALOG_TURLERI), birim: z.string().nullable(), onayDurumu: z.enum(KATALOG_KART_DURUMLARI),
  }),
  // Bakiyesi olmayan kartta null.
  stok: stokOzeti.nullable(),
  gelecek: z.array(gelecekSatiri),
  tedarikciGorunur: z.boolean(),
  partiler: z.array(partiSatiri),
  paraGorunur: z.boolean(),
  para: fiyatBilgisi.nullable(),
});

// "Gidecek" (ayrı uç: hesap bütün açık işleri açar, sayfa beklemez). İhtiyaç ve eksik Planlama'nın MRP hesabıdır (/plan/mrp-ihtiyaci
// ile aynı sayı) ve yalnız plan.planlama-oku taşıyana gider; ayrılan sayfayı açan herkese. Bilinmeyen null'dur.
export const IHTIYAC_DURUMLARI = ['okundu', 'yetki-yok', 'okunamadi'] as const;
export const gidecekSatiri = z.object({
  emirId: KIMLIK, emirNo: z.string().nullable(),
  // Tüketimin tesis günü; işin adımı planda değilse null.
  gun: tarihSemasi.nullable(),
  // Verilmiş miktar düşülmüştür; yalnız ayrılanı olan işte ve ihtiyacı göremeyende null.
  verilecek: miktar.nullable(),
  // İşe ayrılmış, henüz işlenmemiş miktar; ayrılanı yoksa null.
  ayrilan: miktar.nullable(),
  // İhtiyacı doğuran alt ürünlerin kodu; doğrudan ihtiyaçta boş.
  urunler: z.array(z.string()),
});
export const ihtiyacOzeti = z.object({
  verilecek: miktar,
  serbest: miktar.nullable(), siparis: miktar.nullable(), fasonda: miktar.nullable(),
  // Kritik seviye payı eksiğin içindedir. Stok kaydı yoksa ya da stok ya da satın alma okunamıyorsa null.
  eksik: miktar.nullable(), kritikPayi: miktar.nullable(), eksikTarihi: tarihSemasi.nullable(),
});
export const gidecekCevabi = z.object({
  ihtiyacDurumu: z.enum(IHTIYAC_DURUMLARI),
  // Okundu ve null: açık işlerin bu malzemeye ihtiyacı yok.
  ihtiyac: ihtiyacOzeti.nullable(),
  // Malzemesi tanımsız olduğu için hesaba girmeyen açık iş sayısı; ihtiyaç okunmadıysa null.
  hesapsizIs: z.number().int().nonnegative().nullable(),
  satirlar: z.array(gidecekSatiri),
});

export type GidecekCevabi = z.output<typeof gidecekCevabi>;
export type GidecekSatiri = z.output<typeof gidecekSatiri>;
export type IhtiyacOzeti = z.output<typeof ihtiyacOzeti>;
export type MalzemeAramaCevabi = z.output<typeof malzemeAramaCevabi>;
export type MalzemeAramaSatiri = z.output<typeof malzemeAramaSatiri>;
export type Malzeme360Cevabi = z.output<typeof malzeme360Cevabi>;
export type GelecekSatiri = z.output<typeof gelecekSatiri>;
export type PartiSatiri = z.output<typeof partiSatiri>;
export type FiyatBilgisi = z.output<typeof fiyatBilgisi>;
