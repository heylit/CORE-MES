import { z } from 'zod';
import { cakisma } from '#cekirdek/hata.ts';

// Plan motorunun sunucu sınırı (1462). Motor JS'de kalır (364 a) ve girdisini denetlemez: eksik ya da bozuk alan çökmeden yanlış plan verir.
// Şema yalnız motorun (engine.betik compile ve schedule) okuduğu ve yanlışı sessizce plana geçen alanları zorlar; öteki alanlar olduğu gibi geçer.
const kimlik = z.union([z.string().min(1), z.number().finite()]);
// Motor süreleri `+x || 0` ile okur: boş ve sayı olmayan metin 0 olurdu; sayı ya da sayı metni kabul edilir.
const sure = z.union([z.number().finite().nonnegative(), z.string().regex(/^\d+(\.\d+)?$/)]).nullable().optional();
const saat = z.string().regex(/^\d{2}:\d{2}$/, 'SS:DD biçiminde olmalı');
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/, 'GGGG-AA-GG ya da GGGG-AA-GG SS:DD biçiminde olmalı');
// Termin ve serbest bırakma motorda duvar saati metni ya da planın saat ekseninde sayıdır (engine.betik parseT).
const an = z.union([tarih, z.number().finite()]);
const sayiYaBos = z.number().finite().nullable().optional();

const vardiyalar = z.array(z.object({ id: kimlik, bas: saat, bit: saat, molalar: z.array(z.object({ bas: saat, bit: saat }).passthrough()).optional() }).passthrough());
const calismaGunleri = z.record(z.string(), z.array(kimlik));
const duzenDonemi = z.object({
  ilkGun: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'GGGG-AA-GG biçiminde olmalı'), vardiyalar, calismaGunleri,
  tezgahlar: z.record(z.string(), z.object({ hafta: calismaGunleri.optional(), vardiyalar: z.array(kimlik).optional() })), personel: z.record(z.string(), z.string()),
}).passthrough();

const motorVerisi = z.object({
  meta: z.object({ baslangic: tarih }).passthrough(),
  vardiyalar,
  calismaGunleri,
  donemler: z.array(duzenDonemi).optional(),
  dunkuDuzen: duzenDonemi.optional(),
  tatiller: z.array(tarih).optional(),
  tezgahlar: z.array(z.object({
    id: kimlik, grup: kimlik, verim: z.number().finite().positive().nullable().optional(), ucret: sayiYaBos, opOran: z.number().finite().nonnegative().nullable().optional(),
  }).passthrough()),
  personel: z.array(z.object({ id: kimlik }).passthrough()),
  urunler: z.array(z.object({
    id: kimlik,
    rota: z.array(z.object({
      k: kimlik,
      tezgahlar: z.array(z.object({ id: kimlik, ayar: sure, cevrim: sure }).passthrough()).optional(),
      bag: z.array(z.tuple([kimlik, z.enum(['b', 'o'])]).rest(z.unknown())).optional(),
    }).passthrough()),
  }).passthrough()),
  siparisler: z.array(z.object({
    id: kimlik, urun: kimlik, adet: z.number().finite().nonnegative(), termin: an.nullable().optional(), serbest: an.nullable().optional(),
  }).passthrough()),
}).passthrough();

export const motorGirdisi = z.object({ D: motorVerisi, now: z.number().finite() }).passthrough();

const yerlesim = z.object({
  m: z.string().min(1), S: z.number().finite(), C: z.number().finite(),
  Su: z.number().finite().optional(), pin: z.number().optional(), act: z.number().optional(), done: z.number().optional(), fas: z.number().optional(),
}).passthrough();
// Taban planda sabit kip yalnız tezgâh ve başlangıç sırasını okur (engine.betik schedule): planlamacının öne aldığı işin bitişi eski kalabilir.
const tabanPlani = z.object({ ops: z.record(z.string(), yerlesim), fail: z.array(z.unknown()).optional() });
export const motorYerlesimi = yerlesim.refine((r) => r.C >= r.S - 1e-9, { message: 'bitiş başlangıçtan önce' });
// B-2482-32: motorun yerleştiremediği işin nedeni (engine.js failNeden: aday, oncul, zaman); sunucu çözücüsü iletisini bundan yazar.
// Motora yeni kod eklenirse plan reddedilmez: tanınmayan neden düşer, ileti motorun genel metnine kalır.
const motorNedeni = z.object({ kod: z.enum(['aday', 'oncul', 'zaman']), oncul: z.string().optional() }).optional().catch(undefined);
// takvimGun: çözümün kurduğu takvim (gün; 3501 a: sığmayan iş kalınca büyür). Yerleşmeme nedeni aynı takvimle ölçülür.
// buyumeKesildi: sığmayan iş kaldı ama süre sınırı yüzünden takvim büyütülmedi; neden iletisi ufku değil hesap süresini söyler.
// vardiyasizSuren (4869): vardiyası tanımsız tezgâhta süren, bitişi bilinmeyen işler; ardıllarının nedeni bunu söyler.
// olcu (3724): yerleşmeyen iş varken iş parçacığının aldığı ölçü; gelmeyen malzemesi ufukta karşılanmayan siparişler (525 4 a), olculer
// isteğin fail sırasıyla motorun zamanOlcusu'dur (adayı derlenemeyen iş null). Saatler sonsuz olabilir (malzeme hiç gelmez). Bozuk ölçü
// planı reddettirmez: düşer, neden "ölçülemedi" kalır.
const saatDegeri = z.custom<number>((x) => typeof x === 'number' && !Number.isNaN(x));
const saatSiniri = z.object({ gerekSaat: saatDegeri, enUzunSaat: saatDegeri }).nullable();
const zamanOlcusu = z.object({
  ufukGun: saatDegeri, malzemeHazirSaat: saatDegeri.nullable(),
  adaylar: z.array(z.object({ m: z.string(), ad: z.string().nullable(), acikSaat: saatDegeri, sureSaat: saatDegeri, personelYok: z.boolean(), kisi: saatSiniri, blok: saatSiniri, ayarci: saatSiniri })),
});
const yerlesmemeOlcusu = z.object({ gelmeyen: z.array(z.string()), sinirda: z.boolean(), olculer: z.array(zamanOlcusu.nullable()) }).optional().catch(undefined);
export const motorPlani = z.object({
  ops: z.record(z.string(), motorYerlesimi), fail: z.array(z.unknown()).optional(), failNeden: z.record(z.string(), motorNedeni).optional(),
  takvimGun: z.number().int().positive().optional(), buyumeKesildi: z.boolean().optional(), olcu: yerlesmemeOlcusu, vardiyasizSuren: z.array(z.string()).optional(),
});

export type MotorYerlesimi = z.output<typeof motorYerlesimi>;
export type MotorPlani = z.output<typeof motorPlani>;

const EN_COK_SORUN = 5;
function sorunlar(e: z.ZodError): string {
  const l = e.issues.slice(0, EN_COK_SORUN).map((i) => `${i.path.join('.') || '(kök)'}: ${i.message}`);
  return e.issues.length > EN_COK_SORUN ? `${l.join('; ')}; ve ${String(e.issues.length - EN_COK_SORUN)} sorun daha` : l.join('; ');
}

// Reddedilen girdi motora gitmez: plan yazılmaz, ileti hangi alanın bozuk olduğunu söyler.
export function motorGirdisiDenetle(durum: unknown): void {
  const r = motorGirdisi.safeParse(durum);
  if (!r.success) throw cakisma(`Plan motorunun girdisi geçersiz, plan kurulmadı: ${sorunlar(r.error)}`, { neden: 'motor-girdisi' });
}

// Motorun kendi hatası (sonsuz ya da ters saat) yerleşim olarak yazılmaz. Taban planda yalnız biçim denetlenir.
export function motorPlaniDenetle(plan: unknown, tur: 'cikti' | 'taban' = 'cikti'): MotorPlani {
  const r = (tur === 'taban' ? tabanPlani : motorPlani).safeParse(plan);
  if (!r.success) {
    throw tur === 'taban'
      ? cakisma(`Plan motorunun taban planı geçersiz, plan kurulmadı: ${sorunlar(r.error)}`, { neden: 'motor-tabani' })
      : cakisma(`Plan motoru geçersiz sonuç verdi, plan yazılmadı: ${sorunlar(r.error)}`, { neden: 'motor-ciktisi' });
  }
  return r.data;
}
