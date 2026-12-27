import { z } from 'zod';
import {
  BAGSIZ, BELGE_GRUPLARI, DIGER_BELGE_TURLERI, MODEL_BAGLARI, REVIZYON_GORUNUMLERI, SECIM_AZAMI, SUZGEC_SUTUNLARI, adliMi, altSecimleri, secimCoz,
  type BelgeAltSecimi, type BelgeGrubu, type SutunSecimi,
} from './belge-listesi-sabitleri.ts';
import { BAG_MODULLERI, BELGE_TURLERI, KULLANIMLAR, belgeListesiSorgusu } from './belge-merkezi.ts';

// Çizim Merkezi'nin tek listesi (5361): türler ayrı sayfa değil süzgeçtir. Liste, sayılar ve sütun süzgecinin değer listesi aynı süzgeci taşır.

const secim = (gecerli: (deger: string) => boolean) => z.string().max(8000).transform((m, ctx): SutunSecimi => {
  const s = secimCoz(m);
  if (s.degerler.length > SECIM_AZAMI || !s.degerler.every(gecerli)) {
    ctx.addIssue({ code: 'custom', message: `Süzgeç değeri geçersiz ya da ${String(SECIM_AZAMI)} değerden çok.` });
    return z.NEVER;
  }
  return s;
});
const birinde = (liste: readonly string[]) => (d: string): boolean => liste.includes(d);
const kimlikMi = (d: string | undefined): boolean => d !== undefined && /^[1-9]\d{0,8}$/.test(d);
// Türev, türünün yanında ayrı değerdir: "teknik-resim" yalnız orijinaller, "teknik-resim:kalite" kalite türevleri.
const turDegeriMi = (d: string): boolean => { const [tur = '', kullanim] = d.split(':', 2); return birinde(BELGE_TURLERI)(tur) && (kullanim === undefined || birinde(KULLANIMLAR)(kullanim)); };
const bagDegeriMi = (d: string): boolean => {
  const [modul = '', kimlik] = d.split(':', 2);
  return d === BAGSIZ || (birinde(BAG_MODULLERI)(modul) && (adliMi(modul) ? kimlikMi(kimlik) : kimlik === undefined));
};

const metin = z.string().trim().max(80).optional();
const suzgecAlanlari = {
  ara: metin,
  alt: z.enum([...DIGER_BELGE_TURLERI, 'malzeme']).optional(),
  turler: secim(turDegeriMi).optional(),
  revizyonDurumu: secim(birinde(REVIZYON_GORUNUMLERI)).optional(),
  baglar: secim(bagDegeriMi).optional(),
  bagMetni: metin,
  // Belgeyi açan, son düzenleyen ya da son revizyonun dosyasını yükleyen kişi.
  kisiler: secim(kimlikMi).optional(),
  kisiMetni: metin,
};
const YALNIZ_GRUPLA = ['alt', 'turler', 'revizyonDurumu', 'baglar', 'bagMetni', 'kisiler', 'kisiMetni'] as const;
const GRUPSUZ = ['tur', 'makine', 'arsiv', 'kullanim'] as const;

const altUyar = (s: { grup?: BelgeGrubu | undefined; alt?: BelgeAltSecimi | undefined }): boolean => s.alt === undefined || (s.grup !== undefined && altSecimleri(s.grup).includes(s.alt));
const ALT_ILETISI = { message: 'Alt seçim bu grupta yok.', path: ['alt'] };

// `grup` verilen istek tek listenin isteğidir; arama o zaman bağlı malzemede de arar. Verilmeyen istek eski listedir (CNC Kurulum aynı
// ucu ad aramasıyla kullanır, sonucu değişmez). İkisinin alanları birlikte gelirse hangisinin geçeceği belirsizdir, reddedilir.
export const belgelerSorgusu = z.object({
  ...belgeListesiSorgusu.shape,
  arsiv: z.enum(['evet', 'hayir']).optional(),
  grup: z.enum(BELGE_GRUPLARI).optional(),
  ...suzgecAlanlari,
}).superRefine((s, ctx) => {
  for (const alan of s.grup === undefined ? YALNIZ_GRUPLA : GRUPSUZ) {
    if (s[alan] !== undefined) ctx.addIssue({ code: 'custom', path: [alan], message: s.grup === undefined ? 'Bu süzgeç yalnız grup ile verilir.' : 'Bu süzgeç grup ile birlikte verilmez.' });
  }
}).refine(altUyar, ALT_ILETISI);

export const grupSayilariSorgusu = z.object({ grup: z.enum(BELGE_GRUPLARI).prefault('tumu'), ...suzgecAlanlari }).refine(altUyar, ALT_ILETISI);
const sayi = z.number().int().min(0);
// Sayılar arama ve sütun süzgeçlerine uyar; grubun sayısı o grup seçilince (alt seçimsiz) gelen satır sayısıdır.
export const grupSayilariCevabi = z.object({
  gruplar: z.record(z.enum(BELGE_GRUPLARI), sayi),
  digerler: z.record(z.enum(DIGER_BELGE_TURLERI), sayi),
  modeller: z.record(z.enum(MODEL_BAGLARI), sayi),
});

export const DEGER_AZAMI = 100;
export const suzgecDegerleriSorgusu = z.object({ sutun: z.enum(SUZGEC_SUTUNLARI), grup: z.enum(BELGE_GRUPLARI).prefault('tumu'), ...suzgecAlanlari }).refine(altUyar, ALT_ILETISI);
export const suzgecDegerleriCevabi = z.object({
  // Değerin adı; tür ve revizyon değerinin adını ekran bilir, null döner. Seçili değerler sınırın dışında kalsa da listededir.
  degerler: z.array(z.object({ deger: z.string(), ad: z.string().nullable(), sayi })),
  // Sınır yüzünden gönderilmeyen değer sayısı; sütunun metni daraltınca azalır.
  fazla: sayi,
  // Sütunun kendi süzgeci olmadan gelen belge sayısı. Değer sayılarının toplamı değildir: belge birden çok değerde sayılabilir.
  toplam: sayi,
});

export type BelgelerSorgusu = z.input<typeof belgelerSorgusu>;
export type BelgelerSuzgeci = z.output<typeof belgelerSorgusu>;
export type GrupSuzgeci = z.output<typeof grupSayilariSorgusu>;
export type GrupSayilariCevabi = z.output<typeof grupSayilariCevabi>;
export type SuzgecDegerleriSuzgeci = z.output<typeof suzgecDegerleriSorgusu>;
export type SuzgecDegerleriCevabi = z.output<typeof suzgecDegerleriCevabi>;
