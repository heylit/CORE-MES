import { z } from 'zod';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// 4705: operatörün iş panosu (Üretim > Kuyruk). Açık işler, girdileri ve rotaları tek okumada. Veri yoksa null; sıfır uydurulmaz.
// istasyon: cihazın istasyonu (kod); kişinin atamasında olmasa da kapsamındaysa kendi istasyonu sayılır.
export const isTakibiSorgusu = z.object({ istasyon: z.string().min(1).max(64).optional() });
export type IsTakibiSorgusu = z.input<typeof isTakibiSorgusu>;

// Panonun sütunları: çalışan; malzemesi elde ve sırası gelmiş; öyle ama terminale gönderilmemiş; sırası gelmiş ama malzemesi yok; önceki adımı süren.
export const TAKIP_SUTUNLARI = ['simdi', 'baslayabilir', 'gonderilmedi', 'malzeme', 'onceki'] as const;
export type TakipSutunu = (typeof TAKIP_SUTUNLARI)[number];
// Sırayla gelir; ilki kartın ana düğmesidir.
export const TAKIP_EYLEMLERI = ['gec', 'ac', 'teslim-al', 'iste', 'teslim-et'] as const;
export type TakipEylemi = (typeof TAKIP_EYLEMLERI)[number];
export const TAKIP_ADIM_DURUMLARI = ['bekliyor', 'calisiyor', 'durakli', 'durdu', 'tamam'] as const;
export type TakipAdimDurumu = (typeof TAKIP_ADIM_DURUMLARI)[number];

const kimlik = z.number().int().positive();
const adet = z.number().int().nonnegative();
const istek = z.object({ id: kimlik, no: z.string(), durum: z.string() });

export const takipMalzemeSatiri = z.object({
  malzemeId: kimlik, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), birAdet: ondalikMetinSemasi,
  // Kartın kendi birimiyle: istasyonda (emre verilmiş payla) ve gelmekte olan (yoldaki, önceki istasyonda bekleyen).
  elde: ondalikMetinSemasi, gelecek: ondalikMetinSemasi,
  // Önceki adımın parçası: depodan istenmez.
  tasinan: z.boolean(),
  istek: istek.nullable(),
  yerler: z.array(z.object({ konum: z.string(), miktar: ondalikMetinSemasi, buEmrin: z.boolean() })),
});
// Sayılar adetliktir: malzemenin kaç parçaya yettiği (en kısıtlı girdi). Girdisi olmayan ya da okunamayan işte null.
export const takipMalzemesi = z.object({
  durum: z.enum(['okundu', 'girdi-yok', 'okunamadi']),
  elde: adet.nullable(), gelecek: adet.nullable(), eksik: adet.nullable(),
  // Teslim alınmayı bekleyen: yoldaki teslim ve önceki istasyondan çekilebilecek satır sayısı.
  gelenSayisi: adet,
  // Depodan istenecek en kısıtlı girdi ve kalan işe eksik adedi; istenecek girdi yoksa null.
  istenecek: z.object({ malzemeId: kimlik, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), birAdet: ondalikMetinSemasi, adet }).nullable(),
  // Kalan işe yetmeyen girdinin açık isteği.
  acikIstek: istek.nullable(),
  satirlar: z.array(takipMalzemeSatiri),
});
export type TakipMalzemesi = z.output<typeof takipMalzemesi>;

export const takipIsi = z.object({
  isEmriId: kimlik, emirId: kimlik, emirNo: z.string(), opNo: z.number().int(), opAd: z.string(), parcaNo: z.string().nullable(), parcaAd: z.string().nullable(),
  istasyonId: kimlik, istasyon: z.string(), istasyonAd: z.string(), makine: z.string().nullable(), makineId: kimlik.nullable(),
  // İşin kendisine verildiği kişiler (saha ataması, plan ya da rota); makinenin operatörü değildir.
  kisiler: z.array(z.object({ id: kimlik, ad: z.string() })),
  benim: z.boolean(), istasyonum: z.boolean(),
  sutun: z.enum(TAKIP_SUTUNLARI), durum: z.enum(TAKIP_ADIM_DURUMLARI), bekleme: z.string().nullable(),
  acil: z.boolean(), termin: tarihSemasi.nullable(),
  // Canlı plandaki yer; planda yoksa null. gecikecek: plan bitişi termin gününden sonra mı; biri yoksa null.
  baslar: zamanSemasi.nullable(), biter: zamanSemasi.nullable(), gecikecek: z.boolean().nullable(),
  hedef: adet, biten: adet, hatali: adet, kalan: adet, verilecek: adet.nullable(),
  // null: kişinin malzeme yetkisi yok ya da iş başka istasyonun (ayrıntıda okunur).
  malzeme: takipMalzemesi.nullable(),
  // Gerekli hazırlık maddeleri; tamam null: durumu bilinmiyor. Başka istasyonun işinde null.
  hazirlik: z.array(z.object({ madde: z.string(), tamam: z.boolean().nullable() })).nullable(),
  eylemler: z.array(z.enum(TAKIP_EYLEMLERI)),
});
export type TakipIsi = z.output<typeof takipIsi>;

export const takipAdimi = z.object({
  isEmriId: kimlik, opNo: z.number().int(), ad: z.string(), istasyon: z.string().nullable(), makine: z.string().nullable(), fason: z.boolean(),
  durum: z.enum(TAKIP_ADIM_DURUMLARI), hedef: adet.nullable(), giren: adet.nullable(), biten: adet, hatali: adet, cikan: adet.nullable(),
});
export type TakipAdimi = z.output<typeof takipAdimi>;

export const isTakibiCevabi = z.object({
  an: zamanSemasi,
  // Kişi malzeme okuyup isteyebilir mi; false ise malzeme alanları bu yüzden null'dır.
  malzemeOkunur: z.boolean(),
  isler: z.array(takipIsi),
  // İşlerin emirleri; aynı emrin rotası bir kez gelir.
  emirler: z.array(z.object({ emirId: kimlik, adimlar: z.array(takipAdimi) })),
});
export type IsTakibiCevabi = z.output<typeof isTakibiCevabi>;
