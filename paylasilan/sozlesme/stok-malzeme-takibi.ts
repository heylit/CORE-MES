import { z } from 'zod';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { KATALOG_TURLERI } from './malzemeler.ts';

// 5768: bir malzemenin isteğinden teslimine kadar izi. Okut'un listeleri ve depo penceresi aynı satırı bundan çizer; bilinmeyen alan null gelir.
export const takipKisisi = z.object({ ad: z.string(), ben: z.boolean() });
export type TakipKisisi = z.output<typeof takipKisisi>;
// geri: gönderen çekti. sure: alınmadan süresi doldu. geri_alindi: alındıktan sonra stok hareketi geri alındı. duzeltildi: akıştan düzeltildi.
export const PARCA_HALLERI = ['sepette', 'yolda', 'alindi', 'red', 'geri', 'sure', 'geri_alindi', 'duzeltildi'] as const;
export type ParcaHali = (typeof PARCA_HALLERI)[number];
export const takipParcasi = z.object({
  // Sepette sepet satırının, ötekilerde teslimin kimliğidir; teslim kaydı açılmadan karşılanan istekte null.
  id: z.number().int().nullable(), no: z.string().nullable(), hal: z.enum(PARCA_HALLERI), miktar: ondalikMetinSemasi, nereden: z.string(),
  // gonderilen: alınan miktar gidenden farklıysa giden. op: parça bir adıma bağlıysa o adım; isteğinkinden ayrı olabilir.
  gonderilen: ondalikMetinSemasi.optional(), op: z.string().nullable(),
  lot: z.string().nullable(), partiId: z.number().int().nullable(), goturen: takipKisisi.nullable(), sepet: zamanSemasi.nullable(), gonderim: zamanSemasi.nullable(),
  // alan: teslim alan ya da reddeden. kapatan: geri çeken, geri alan.
  alan: takipKisisi.nullable(), kapatan: takipKisisi.nullable(), kapanis: zamanSemasi.nullable(), neden: z.string().nullable(), surum: surumSemasi.nullable(),
  // okutarak: götüren yok, alan kaynağın onayı olmadan aldı. birakti: alan onaylamadı, götüren bıraktı.
  onaysiz: z.enum(['okutarak', 'birakti']).nullable(),
  itiraz: z.object({ iadeNo: z.string().nullable() }).nullable(),
});
export type TakipParcasi = z.output<typeof takipParcasi>;
export const takipteBaskaIstek = z.object({
  id: z.number().int(), no: z.string(), kisi: takipKisisi, nereye: z.string().nullable(), ayniYer: z.boolean(), emirNo: z.string().nullable(), miktar: ondalikMetinSemasi, acilis: zamanSemasi,
});
export const TAKIPTE_BASKA_SINIRI = 20;
export type TakipteBaskaIstek = z.output<typeof takipteBaskaIstek>;
// Yeni istek yazılırken aynı malzemenin açık istekleri; istek henüz yoktur, yeri kıyaslanmaz.
export const malzemeninIstekleri = z.object({ baskalari: z.array(takipteBaskaIstek.omit({ ayniYer: true })), baskaSayisi: z.number().int() });
export type MalzemeninIstekleri = z.output<typeof malzemeninIstekleri>;
export const malzemeTakibi = z.object({
  anahtar: z.string(), no: z.string().nullable(), malzemeAd: z.string(), tur: z.enum(KATALOG_TURLERI).nullable(), birim: z.string().nullable(),
  // istenen: ilk istenen miktar; kalanı yeni istekle süren istek tek izdir. bekleyen: henüz kimsenin almadığı kısım.
  istenen: ondalikMetinSemasi.nullable(), bekleyen: ondalikMetinSemasi, stokYok: z.boolean(),
  hazirlik: z.enum(['hazirlaniyor', 'hazirlandi']).nullable(), isteyen: takipKisisi.nullable(), acilis: zamanSemasi.nullable(),
  nereden: z.string(), nereye: z.string(), depodan: z.boolean(), depoya: z.boolean(), emirNo: z.string().nullable(), op: z.string().nullable(), urun: z.string().nullable(),
  parcalar: z.array(takipParcasi), baskalari: z.array(takipteBaskaIstek),
  // baskalari ilk satırlardır; sayı hepsinin.
  baskaSayisi: z.number().int(), iptal: z.boolean(), iptalNedeni: z.string().nullable(),
  // Bir kısmı alındıktan sonra iptal edilen kalan; isteğin tamamı iptalse yazılmaz.
  iptalKalan: ondalikMetinSemasi.optional(),
});
export type MalzemeTakibi = z.output<typeof malzemeTakibi>;
// Listedeki satırın izi; parcaId, iz birden çok parçaysa satırın hangisi olduğudur.
export const takipEki = z.object({ t: malzemeTakibi, parcaId: z.number().int().optional() });
export type TakipEki = z.output<typeof takipEki>;
export const malzemeTakibiCevabi = z.object({
  satirlar: z.array(malzemeTakibi.extend({ istasyonuma: z.boolean() })),
  // Okuma sınırına takıldıysa ekran söyler.
  sinirda: z.boolean(),
});
export type MalzemeTakibiCevabi = z.output<typeof malzemeTakibiCevabi>;
