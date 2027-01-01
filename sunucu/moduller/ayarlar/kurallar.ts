import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { AYAR_TANIMLARI, varsayilanDeger } from '#paylasilan/ayarlar.ts';
import type { AyarAnahtari, AyarDegeri } from '#paylasilan/ayarlar.ts';
import {
  YEDEK_ADI, ayarDegerSemasi, guncellemeGecmisKaydi, guncellemeUygulamaIstegi, guncellemeUygulamaSonucu, paketTaramasiSemasi, type DosyaDeposuDurumu,
  type PgSurumu, type YedekAlani, type YedekTuru,
} from '#paylasilan/sozlesme/ayarlar.ts';
import { donemAnahtari, numaraDonemi, type NumaraDonemi } from '#paylasilan/numara.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { zamanSemasi } from '#paylasilan/zaman.ts';

export type DegerSonucu<A extends AyarAnahtari> = { deger: AyarDegeri<A> } | { hata: string };

// Değer tanımın türüne ve sınırlarına uymalıdır; yazılan değerde de saklanan değerde de aynı ölçü kullanılır.
export function degeriDogrula<A extends AyarAnahtari>(anahtar: A, deger: unknown): DegerSonucu<A> {
  const sonuc = ayarDegerSemasi(AYAR_TANIMLARI[anahtar]).safeParse(deger);
  // Şema tanımın türünden kurulur; dönen değer o türün değeridir.
  if (sonuc.success) return { deger: sonuc.data as AyarDegeri<A> };
  return { hata: sonuc.error.issues[0]?.message ?? 'Değer geçersiz.' };
}

// Hiç yazılmamış ayar varsayılanındadır; satır uydurulmaz.
export function gecerliDeger<A extends AyarAnahtari>(anahtar: A, saklanan: { deger: unknown } | null): AyarDegeri<A> {
  if (saklanan === null) return varsayilanDeger(anahtar);
  const sonuc = degeriDogrula(anahtar, saklanan.deger);
  // Tanımın türü değişmiş ama saklanan değer taşınmamıştır: sessizce varsayılana dönmek ayarı kendiliğinden değiştirirdi.
  if ('hata' in sonuc) throw new Error(`Saklanan ayar değeri tanımın türüne uymuyor: ${anahtar}`);
  return sonuc.deger;
}

// Liste türe uymayan saklanan değerde düşmez: o ayar değersiz ve işaretli gelir, ötekiler okunur; değer uydurulmaz.
export function listeDegeri<A extends AyarAnahtari>(
  anahtar: A, saklanan: { deger: unknown } | null,
): { deger: AyarDegeri<A>; gecersiz: false } | { deger: null; gecersiz: true } {
  if (saklanan === null) return { deger: varsayilanDeger(anahtar), gecersiz: false };
  const sonuc = degeriDogrula(anahtar, saklanan.deger);
  return 'hata' in sonuc ? { deger: null, gecersiz: true } : { deger: sonuc.deger, gecersiz: false };
}

// 3747: kayıtlı kalıbın sıfırlanma dönemi ve bu dönemin sayaç satırları. Okunamayan kalıbın (null) dönemi bilinmez: "hep" sayılır ve
// sayacı gösterilmez. Firmasız kalıbın sayacı boş firma koduyla saklanır, ekrana null gider.
export function numaraSayacGorunumu(
  kaliplar: readonly { anahtar: string; modul: string; kalip: string | null }[],
  satirlar: readonly { anahtar: string; donem: string; firmaKodu: string; sonSira: number }[],
  yil: number, ay: number,
): { anahtar: string; modul: string; sifirlanma: NumaraDonemi; donem: string; sayaclar: { firmaKodu: string | null; sonSira: number }[] }[] {
  return kaliplar.map(({ anahtar, modul, kalip }) => {
    const sifirlanma = kalip === null ? 'hep' : numaraDonemi(kalip);
    const donem = donemAnahtari(sifirlanma, yil, ay);
    const sayaclar = kalip === null ? [] : satirlar
      .filter((s) => s.anahtar === anahtar && s.donem === donem)
      .map((s) => ({ firmaKodu: s.firmaKodu === '' ? null : s.firmaKodu, sonSira: s.sonSira }));
    return { anahtar, modul, sifirlanma, donem, sayaclar };
  });
}

// Beklenen değer verilmediyse denetlenmez; verildiyse ekranın gördüğü değerle birebir aynı olmalı (değerler ilkel: boolean, sayı, metin, null).
export function beklenenTutarMi(gorulen: unknown, beklenen: unknown): boolean {
  return beklenen === undefined || gorulen === beklenen;
}

// Değiştirme komutu türe uymayan saklanan değeri de görür: başka modülün okuması onu reddeder, onarmanın yolu üstüne yazmaktır.
export function oncekiDeger(anahtar: AyarAnahtari, saklanan: { deger: unknown } | null): unknown {
  if (saklanan === null) return AYAR_TANIMLARI[anahtar].varsayilan;
  const sonuc = degeriDogrula(anahtar, saklanan.deger);
  return 'hata' in sonuc ? saklanan.deger : sonuc.deger;
}

// Güncelleme paketi (kart #870). Biçim: imleç satırı, başlık satırı (JSON: bildirim metni ve imzası), sonra yük.
// İmza bildirim metninin baytları üzerindedir; yükü bildirimdeki boyut ve SHA-256 bağlar. Anahtar ed25519 ortak anahtarıdır.
export const PAKET_IMLECI = 'TMIV2-GUNCELLEME 1\n';
// Bildirim göç adlarını ve değişiklik listesini taşır; ikisinin üst sınırı bu boya sığar (5000 göç adı ~250 KB + 200 değişiklik ~60 KB,
// guncelleme.test.ts sınır testi). Göç klasörü 1000'i geçti (07.12); sınır büyümeye pay bırakır.
export const AZAMI_PAKET_BASLIGI = 1024 * 1024;
export const AZAMI_GOC = 5000;
export const AZAMI_DEGISIKLIK = 200;
export const AZAMI_DEGISIKLIK_METNI = 300;
export const ACIK_GUNCELLEME_YUKLEMESI = 3;
export const BAYAT_GUNCELLEME_SAAT = 24;

const paketBildirimi = z.object({
  bicim: z.literal(1),
  surum: z.string().min(1).max(50),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  tarih: zamanSemasi,
  gocler: z.array(z.string().regex(/^[0-9]{14}_[a-z0-9_]+\.sql$/)).max(AZAMI_GOC),
  not: z.string().max(2000).nullable(),
  // Önceki yayından bu yana birleşenler; ilk paketlerde yoktu (kart #886).
  degisiklikler: z.array(z.string().max(AZAMI_DEGISIKLIK_METNI)).max(AZAMI_DEGISIKLIK).prefault([]),
  // Değişikliklerin başladığı yayın (yayin/ öneksiz); 1065'ten önceki paketlerde yoktu.
  oncekiYayin: z.string().min(1).max(50).nullable().prefault(null),
  // Paket hazırlanırken alınan açık taraması; 2163'ten önceki paketlerde yoktu.
  tarama: paketTaramasiSemasi.nullable().prefault(null),
  yukBoyut: z.number().int().nonnegative(),
  yukSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const paketBasligi = z.object({ bildirim: z.string().max(AZAMI_PAKET_BASLIGI), imza: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/) });

export type PaketBildirimi = z.output<typeof paketBildirimi>;
export type PaketReddi = 'imlecYok' | 'baslikBozuk' | 'imzaGecersiz' | 'bildirimBozuk' | 'yukUyusmuyor';

export const PAKET_REDDI_ILETISI: Readonly<Record<PaketReddi, string>> = {
  imlecYok: 'Dosya CORE güncelleme paketi değil.',
  baslikBozuk: 'Paket başlığı okunamıyor.',
  imzaGecersiz: 'Paket imzası doğrulanamadı; paket bu kurum için imzalanmamış ya da değiştirilmiş.',
  bildirimBozuk: 'Paket bildirimi okunamıyor.',
  yukUyusmuyor: 'Paket içeriği bildirimle uyuşmuyor; dosya bozuk ya da eksik.',
};

// Ortak anahtar ortamda ham 32 bayt base64 olarak durur; bozuk ya da yanlış uzunluktaki değer kanalı kapatır, sunucuyu değil.
export function ortakAnahtar(base64: string): KeyObject | null {
  const ham = Buffer.from(base64.trim(), 'base64');
  if (ham.length !== 32 || ham.toString('base64') !== base64.trim()) return null;
  try {
    return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: ham.toString('base64url') }, format: 'jwk' });
  } catch {
    return null;
  }
}

// bas: dosyanın ilk baytları (en çok imleç + başlık + satır sonu). Sonuç yükün dosyadaki başlangıcını verir; yük ayrıca doğrulanır.
export function paketBasliginiCoz(bas: Buffer, anahtar: KeyObject): { bildirim: PaketBildirimi; yukBasi: number } | { red: PaketReddi } {
  const imlec = Buffer.from(PAKET_IMLECI, 'utf8');
  if (bas.length < imlec.length || !bas.subarray(0, imlec.length).equals(imlec)) return { red: 'imlecYok' };
  const son = bas.indexOf(0x0a, imlec.length);
  if (son < 0) return { red: 'baslikBozuk' };
  let baslik: z.output<typeof paketBasligi>;
  try {
    const sonuc = paketBasligi.safeParse(JSON.parse(bas.subarray(imlec.length, son).toString('utf8')));
    if (!sonuc.success) return { red: 'baslikBozuk' };
    baslik = sonuc.data;
  } catch {
    return { red: 'baslikBozuk' };
  }
  // İmza bildirim ayrıştırılmadan önce denetlenir: imzasız metin hiç yorumlanmaz.
  if (!verify(null, Buffer.from(baslik.bildirim, 'utf8'), anahtar, Buffer.from(baslik.imza, 'base64'))) return { red: 'imzaGecersiz' };
  try {
    const sonuc = paketBildirimi.safeParse(JSON.parse(baslik.bildirim));
    if (!sonuc.success) return { red: 'bildirimBozuk' };
    return { bildirim: sonuc.data, yukBasi: son + 1 };
  } catch {
    return { red: 'bildirimBozuk' };
  }
}

export function yukUyuyorMu(bildirim: PaketBildirimi, yuk: { boyut: number; sha256: string }): boolean {
  return bildirim.yukBoyut === yuk.boyut && bildirim.yukSha256 === yuk.sha256;
}

// Parçalar 512 KB'tır, yalnız sonuncusu kısa olabilir; toplam paket boyundan çıkar.
export function parcaSayisi(boyut: number, parca: number): number {
  return Math.ceil(boyut / parca);
}

export function parcaBoyuUyarMi(boyut: number, parca: number, sira: number, uzunluk: number): boolean {
  const toplam = parcaSayisi(boyut, parca);
  if (sira >= toplam) return false;
  return uzunluk === (sira === toplam - 1 ? boyut - parca * (toplam - 1) : parca);
}

// Paketi uygulama (kart #1210). Sunucu kendini değiştiremez: uygulamayı güncelleyici yapar (araclar/guncelleyici.ts), sunucuyu o
// açar ve durdurur. Sunucu istek dosyasını yazar; güncelleyici yedek alır, kurar, göçleri koşar, sonucu yazar. İkisi yalnız
// güncelleme klasöründeki bu dosyalarla konuşur; biçimler burada tek kaynaktır.
export const UYGULAMA_ISTEGI_DOSYASI = 'uygula.json';
export const UYGULAMA_SONUCU_DOSYASI = 'uygulama-sonucu.json';
// Her sonuç satır satır eklenir, silinmez: sonuç dosyası her uygulamada üstüne yazılır, hangi gün hangi sürümün kurulduğu buradan okunur.
export const UYGULAMA_GECMISI_DOSYASI = 'uygulama-gecmisi.jsonl';
export const CALISAN_SURUM_DOSYASI = 'calisan.json';
// Güncelleyicinin süreç numarası; sunucu Uygula'yı yalnız bu süreç yaşarken kabul eder.
export const GUNCELLEYICI_DOSYASI = 'guncelleyici.json';
// Güncelleyici isteği alınca uygulama bitene kadar bunu yazar (isteğin kendisi): sunucu o sürede kurulan sürüme ve pakete dokunmaz.
export const UYGULANIYOR_DOSYASI = 'uygulaniyor.json';
// Kurulan sürümler güncelleme klasöründe bu klasörün altında, her biri commit adıyladır.
export const SURUMLER_KLASORU = 'surumler';

const commitSemasi = z.string().regex(/^[0-9a-f]{40}$/);

// Güncelleyicinin açtığı sürüm. Güncelleyicisiz açılan sunucuda dosya yoktur; commit ortamdan (TMIV2_COMMIT) gelir, tarih bilinmez.
export const calisanSurumSemasi = z.object({ commit: commitSemasi.nullable(), surum: z.string().nullable(), tarih: zamanSemasi.nullable() });
export const guncelleyiciSemasi = z.object({ pid: z.number().int().positive() });
// İstek ve sonuç dosyası ekranın okuduğu biçimdedir.
export const uygulamaIstegiSemasi = guncellemeUygulamaIstegi;
export const uygulamaSonucuSemasi = guncellemeUygulamaSonucu;
export const gecmisKaydiSemasi = guncellemeGecmisKaydi;
// Sonuç dosyasındaki hata satırı bundan uzun yazılmaz.
export const UYGULAMA_HATASI_EN_UZUN = 1000;

export type UygulamaIstegi = z.output<typeof uygulamaIstegiSemasi>;
export type CalisanSurum = z.output<typeof calisanSurumSemasi>;
export type UygulamaSonucu = z.output<typeof uygulamaSonucuSemasi>;
export type GecmisKaydi = z.output<typeof gecmisKaydiSemasi>;

// Geçmişte sürüm adı yoksa (ilk kurulum, adsız sürüm) kısa commit yazılır; ikisi de yoksa bilinmez.
export function surumEtiketi(s: CalisanSurum): string | null {
  return s.surum ?? (s.commit === null ? null : s.commit.slice(0, 7));
}

// Paketin değişiklik listesi bir önceki yayından başlar (araclar/paket-yap.ts). Çalışan sürüm o yayın değilse aradaki yayınların
// değişiklikleri listede yoktur; uygulama yine güvenlidir (paket tam kopyadır), yalnız liste eksiktir.
export function atlamaUyarisi(paket: { oncekiYayin: string | null; commit: string }, calisan: CalisanSurum): string | null {
  if (paket.oncekiYayin === null || paket.commit === calisan.commit || paket.oncekiYayin === calisan.surum) return null;
  if (calisan.surum === null) {
    return `Değişiklikler ${paket.oncekiYayin} sonrasını gösterir; çalışan sürümün yayın adı bilinmiyor, aradaki yayınlar listede olmayabilir.`;
  }
  return `Değişiklikler ${paket.oncekiYayin} sonrasını gösterir; çalışan ${calisan.surum}. Aradaki yayınların değişiklikleri listede yok.`;
}

// Geçmiş dosyası satır satır okunur; bozuk satır (yarım yazılmış, elle değişmiş) atlanır, gerisi gösterilir. Yeniden eskiye.
export function gecmisiAyikla(metin: string, enCok: number): GecmisKaydi[] {
  const kayitlar: GecmisKaydi[] = [];
  for (const satir of metin.split(/\r?\n/).reverse()) {
    if (kayitlar.length >= enCok) break;
    if (satir.trim() === '') continue;
    try {
      const sonuc = gecmisKaydiSemasi.safeParse(JSON.parse(satir));
      if (sonuc.success) kayitlar.push(sonuc.data);
    } catch { /* bozuk satır */ }
  }
  return kayitlar;
}
export type UygulamaReddi = 'calisanSurum' | 'eksikGoc' | 'eskiSurum';

export const UYGULAMA_REDDI_ILETISI: Readonly<Record<UygulamaReddi, string>> = {
  calisanSurum: 'Bu sürüm zaten çalışıyor.',
  eksikGoc: 'Paket, veritabanına uygulanmış göçlerin hepsini taşımıyor; eski ya da başka koldan bir sürüm uygulanamaz.',
  eskiSurum: 'Paket çalışan sürümden eski; eski sürüme elle dönülmez.',
};

// Paket tam kopyadır: ara sürüm atlanabilir. Geri gitmek yasaktır (AY-G1): çalışanın her göçünü taşımayan ya da çalışandan eski
// derlenmiş paket reddedilir. Göç adları zaman damgalıdır; uygulanmış göç pakette yoksa paket o göçten önceye döner.
export function uygulamaReddi(
  paket: { commit: string; tarih: string; gocler: readonly string[] }, calisan: CalisanSurum & { gocler: readonly string[] },
): UygulamaReddi | null {
  if (calisan.commit !== null && paket.commit === calisan.commit) return 'calisanSurum';
  const pakettekiler = new Set(paket.gocler);
  if (calisan.gocler.some((g) => !pakettekiler.has(g))) return 'eksikGoc';
  if (calisan.tarih !== null && new Date(paket.tarih).getTime() < new Date(calisan.tarih).getTime()) return 'eskiSurum';
  return null;
}

// Eski paket ve kurulu sürüm silinebilir (kart #1210); güncelleyicinin kullandığı ya da kullanacağı silinmez.
export type SilmeReddi = 'calisan' | 'bekleyen' | 'uygulaniyor';

export const SILME_REDDI_ILETISI: Readonly<Record<SilmeReddi, string>> = {
  calisan: 'Çalışan sürüm silinemez.',
  bekleyen: 'Bu sürüm için bekleyen bir uygulama var; silinemez.',
  uygulaniyor: 'Bu sürüm şu an uygulanıyor; silinemez.',
};

// Paketin dosyası yalnız kurulumda okunur: çalışan sürümün paketi silinebilir. Kurulu sürüm klasöründen çalışan sürüm açılır ve
// geri dönüşte yeniden açılır; silinemez. Bekleyen ya da uygulanan sürümün ikisi de silinmez: istek yalnız sunucudan yazıldığı
// için, silme anında istek yoksa güncelleyici o sürüme silme bitmeden başlayamaz.
export function silmeReddi(
  tur: 'paket' | 'surum', commit: string, durum: { calisan: string | null; bekleyen: string | null; uygulaniyor: string | null },
): SilmeReddi | null {
  if (commit === durum.uygulaniyor) return 'uygulaniyor';
  if (commit === durum.bekleyen) return 'bekleyen';
  return tur === 'surum' && commit === durum.calisan ? 'calisan' : null;
}

// Veritabanı yedeği (kart #1205). Gece yedeği tesis saatiyle bu saatten sonra, günde bir kez alınır; sunucu o saatte kapalıysa
// açılınca alınır. Saklama: 14 günden eski yedek silinir, ama en yeni üç yedek yaşına bakılmadan kalır (yedek alınamayan
// günlerde son iyi kopyalar kendiliğinden silinmesin). Sınırlar sabittir; değiştirmek kod ve karar ister.
export const YEDEK_SAATI = 2;
export const YEDEK_SAKLAMA_GUN = 14;
export const YEDEK_EN_AZ_KALAN = 3;

// pg_dump çıktısının boyu önceden bilinmez; son yedeğin iki katı, büyüyen veritabanına ve şifreleme ekine pay bırakır.
export const YEDEK_EN_AZ_BOS_BAYT = 1024 ** 3;
const YEDEK_BOS_KATSAYISI = 2;
const gb = (bayt: number): string => (bayt / 1024 ** 3).toFixed(1).replace('.', ',');

// Boş yer bilinmiyorsa (klasör okunamadı) denetim yapılmaz: yer uydurulmaz, yedek denenir.
export function yedekYeriEksigi(bos: number | null, sonYedekBoyu: number | null): string | null {
  if (bos === null) return null;
  const gereken = Math.max(YEDEK_EN_AZ_BOS_BAYT, YEDEK_BOS_KATSAYISI * (sonYedekBoyu ?? 0));
  if (bos >= gereken) return null;
  return `Yedek klasöründe yer yetmiyor: boş ${gb(bos)} GB, gereken en az ${gb(gereken)} GB (son yedeğin iki katı, en az 1 GB). `
    + 'Yer açın; eski yedekler silinmedi.';
}
const GUN_MS = 24 * 60 * 60 * 1000;

// Gece yedeği günde bir alınır ve 14 günden eskisi silinir; yeni yedek yazılırken eskisi henüz silinmemiştir. Aynı anda en çok
// 14 + 1 gece yedeği durur (elle yedekler bunun üstüne eklenir; sayıları önceden bilinmez).
export const YEDEK_SAKLANAN_ADET = Math.max(YEDEK_SAKLAMA_GUN + 1, YEDEK_EN_AZ_KALAN);

export interface YedekAlaniGirdisi {
  sonBoyut: number | null;
  mevcut: number;
  bosYer: number | null;
}

// Son yedek yoksa ya da boş yer okunamadıysa yer uydurulmaz: gereken ya da karşılaştırma bilinmiyor kalır.
export function yedekAlaniHesapla(g: YedekAlaniGirdisi): YedekAlani {
  const gereken = g.sonBoyut === null ? null : g.sonBoyut * YEDEK_SAKLANAN_ADET;
  const yetmiyor = gereken !== null && g.bosYer !== null && g.bosYer + g.mevcut < gereken;
  return { sonBoyut: g.sonBoyut, adet: YEDEK_SAKLANAN_ADET, gereken, mevcut: g.mevcut, bosYer: g.bosYer, yetmiyor };
}

// Dosya deposu yüzde 80'i geçince uyarılır: depo sınırına (yükleme reddi) yaklaşırken yedek de o kadar büyümüş olur.
export const DOSYA_DEPOSU_UYARI_ORANI = 0.8;

export function dosyaDeposuHesapla(bayt: number, sinir: number): DosyaDeposuDurumu {
  const tam = Math.max(0, Math.round(bayt));
  return { bayt: tam, sinir, uyari: tam >= sinir * DOSYA_DEPOSU_UYARI_ORANI };
}

export interface YedekDosyasi {
  ad: string;
  veritabani: string;
  tur: YedekTuru;
  zaman: Date;
}

// UTC zamanı adda saniyesiyle durur: yaz ve kış saati ya da sunucu saat dilimi adı belirsizleştirmez.
export function yedekAdi(veritabani: string, tur: YedekTuru, an: Date): string {
  const damga = an.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
  return `${veritabani}-${damga}-${tur}.dump`;
}

export function yedekAdiniCoz(ad: string): YedekDosyasi | null {
  const eslesme = YEDEK_ADI.exec(ad);
  if (!eslesme) return null;
  const [, veritabani, damga, tur] = eslesme as unknown as [string, string, string, YedekTuru];
  const zaman = new Date(damga.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
  // 20261399T... gibi takvimde olmayan damga Date'te kayar; geri yazılan ad aynı değilse dosya bizim değildir.
  if (Number.isNaN(zaman.getTime()) || yedekAdi(veritabani, tur, zaman) !== ad) return null;
  return { ad, veritabani, tur, zaman };
}

// Bugünün (tesis günü) gece yedeği yoksa ve saat geldiyse alınır. Elle alınan yedek gece yedeğinin yerini tutmaz.
export function geceYedegiGerekliMi(yedekler: readonly YedekDosyasi[], simdi: Date): boolean {
  if (Number(tesisSaati(simdi).slice(11, 13)) < YEDEK_SAATI) return false;
  const bugun = tesisGunu(simdi);
  return !yedekler.some((y) => y.tur === 'gece' && tesisGunu(y.zaman) === bugun);
}

export function silinecekYedekler(yedekler: readonly YedekDosyasi[], simdi: Date): YedekDosyasi[] {
  const sinir = simdi.getTime() - YEDEK_SAKLAMA_GUN * GUN_MS;
  return [...yedekler]
    .sort((a, b) => b.zaman.getTime() - a.zaman.getTime())
    .slice(YEDEK_EN_AZ_KALAN)
    .filter((y) => y.zaman.getTime() < sinir);
}

// Yedek AES-256-GCM ile şifrelenir (kullanıcı kararı 145 a): içinde çizimler, sertifikalar ve parola özetleri vardır. Anahtar
// bilgi işlemde durur ve sunucuya yalnız ortamdan gelir; yedek klasörüne ya da veritabanına yazılmaz.
export type YedekAnahtari = { durum: 'tamam'; anahtar: Buffer } | { durum: 'yok' | 'gecersiz'; ileti: string };

const ANAHTAR_BICIMI = /^[A-Za-z0-9+/]{43}=$/;

export function yedekAnahtariCoz(metin: string | undefined): YedekAnahtari {
  const temiz = metin?.trim() ?? '';
  if (temiz === '') {
    return { durum: 'yok', ileti: 'Yedek kapalı: yedek anahtarı yok (TMIV2_YEDEK_ANAHTARI). Anahtarı bilgi işlem verir; kurulum/yedek.md.' };
  }
  if (!ANAHTAR_BICIMI.test(temiz)) {
    return { durum: 'gecersiz', ileti: 'Yedek kapalı: TMIV2_YEDEK_ANAHTARI 32 baytlık base64 değil (npm run yedek-anahtari ile üretilir).' };
  }
  return { durum: 'tamam', anahtar: Buffer.from(temiz, 'base64') };
}


// Talimat medyası aynası (1004 a, 1005 a). Medya dosyasının adı içeriğinin sha256 özetidir ve `<ab>/<cd>/<özet>` altında durur;
// dosya bir kez yazılır, değişmez. Ayna bu yüzden yalnız aynada olmayan adları kopyalar, içerik karşılaştırmaz. Kaynaktan silinen
// dosya aynada 30 gün daha durur: 14 günlük veritabanı yedeklerinin en eskisi geri yüklenince künyesinin dosyası bulunsun.
export const MEDYA_SILINEN_SAKLAMA_GUN = 30;
const MEDYA_OZETI = /^[0-9a-f]{64}$/;
const MEDYA_KLASORU = /^[0-9a-f]{2}$/;

export function medyaOzetiMi(ad: string): boolean {
  return MEDYA_OZETI.test(ad);
}

export function medyaKlasoruMu(ad: string): boolean {
  return MEDYA_KLASORU.test(ad);
}

// Özet `ab/cd/özet` klasörlerinin yerini kendisi belirler; ilk dört hanesi klasörlerle tutmayan dosya başka bir şeydir.
export function medyaYeriTutarMi(ab: string, cd: string, ozet: string): boolean {
  return medyaOzetiMi(ozet) && ozet.slice(0, 2) === ab && ozet.slice(2, 4) === cd;
}

export function medyaAltYolu(ozet: string): [string, string, string] {
  return [ozet.slice(0, 2), ozet.slice(2, 4), ozet];
}

export function silinenMedyaSilinsinMi(silinmeZamani: Date, simdi: Date): boolean {
  return simdi.getTime() - silinmeZamani.getTime() > MEDYA_SILINEN_SAKLAMA_GUN * GUN_MS;
}

// Ayna gece yedeğinin ardından koşar (önce veritabanı): dump'taki her künyenin dosyası o anda medya klasöründe vardır, ayna onu
// alır. Son gece yedeği aynadan yeniyse ayna gerekir; gece yedeği hiç yoksa ayna da beklenir.
export function medyaAynasiGerekliMi(sonGeceYedegi: Date | null, sonAyna: Date | null): boolean {
  if (sonGeceYedegi === null) return false;
  return sonAyna === null || sonAyna.getTime() < sonGeceYedegi.getTime();
}

// Ayna, kopyalayacağı dosyaların toplamına ek olarak veritabanı yedeğinin en az boş yerini bırakır: medya diski doldurup gece
// yedeğini düşürmesin.
export function medyaYeriEksigi(bos: number | null, gereken: number): string | null {
  if (bos === null) return null;
  const toplam = gereken + YEDEK_EN_AZ_BOS_BAYT;
  if (bos >= toplam) return null;
  return `Yedek klasöründe medya için yer yetmiyor: boş ${gb(bos)} GB, gereken en az ${gb(toplam)} GB (yeni medya artı 1 GB). `
    + 'Yer açın; medya aynası bu tur kopyalamadı.';
}

// Haftalık taban yedek (2284-1 c, kart 2284a). WAL arşivi ancak bir taban yedekle işe yarar: geri dönüş = taban + sonrasındaki
// bütün WAL. Taban haftada bir alınır; 8 gün (haftalık + bir gün pay) geçerse uyarılır. Yalnız pg_verifybackup'tan geçmiş tabanlar
// sayılır; budama doğrulanmış son ikiye göre yapılır: son taban bozuk çıkarsa bir öncekiyle dönülebilsin.
export const TABAN_ARALIK_GUN = 7;
export const TABAN_EN_ESKI_GUN = 8;
export const TABAN_SAKLANAN = 2;
export const ARSIV_DISKI_UYARI_ORANI = 0.8;
// Klasör adı uygulamanın kendi yazdığı tabanları ayırır: elle alınmış (başka adlı) klasörlere dokunulmaz.
export const TABAN_ADI = /^taban-(\d{8}T\d{6}Z)$/;
// İş tabanı önce `.yarim` ekiyle yazar, doğrulanınca işaret dosyasını koyup adına taşır.
export const TABAN_DOGRULANDI_DOSYASI = '.dogrulandi';
export const TABAN_YARIM_EKI = '.yarim';

// Dış kopya (araclar/yedek.ts) yarım ya da doğrulanmamış iş tabanını almaz; elle alınmış başka adlı taban doğrulama işareti taşımaz.
export function tabanKopyalanabilirMi(ad: string, dogrulandi: boolean): boolean {
  if (ad.endsWith(TABAN_YARIM_EKI)) return false;
  return !TABAN_ADI.test(ad) || dogrulandi;
}
const WAL_DOSYASI = /^[0-9A-F]{24}(\.[0-9A-F]{8}\.backup)?$/;

export interface TabanKaydi { ad: string; zaman: Date; dogrulandi: boolean; baslangic: string | null }

export function tabanAdi(simdi: Date): string {
  return `taban-${simdi.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
}

export function tabanZamani(ad: string): Date | null {
  const m = TABAN_ADI.exec(ad)?.[1];
  if (m === undefined) return null;
  const zaman = new Date(`${m.slice(0, 4)}-${m.slice(4, 6)}-${m.slice(6, 8)}T${m.slice(9, 11)}:${m.slice(11, 13)}:${m.slice(13, 15)}Z`);
  return Number.isNaN(zaman.getTime()) ? null : zaman;
}

// pg_basebackup'ın backup_label satırı: "START WAL LOCATION: 0/2000028 (file 000000010000000000000002)".
export function tabanBaslangicDosyasi(backupLabel: string): string | null {
  return /^START WAL LOCATION: \S+ \(file ([0-9A-F]{24})\)\s*$/m.exec(backupLabel)?.[1] ?? null;
}

const dogrulanmislar = (tabanlar: readonly TabanKaydi[]): TabanKaydi[] =>
  tabanlar.filter((t) => t.dogrulandi && t.baslangic !== null).sort((a, b) => b.zaman.getTime() - a.zaman.getTime());

export function tabanGerekliMi(tabanlar: readonly TabanKaydi[], simdi: Date): boolean {
  const son = dogrulanmislar(tabanlar)[0];
  return son === undefined || simdi.getTime() - son.zaman.getTime() >= TABAN_ARALIK_GUN * GUN_MS;
}

export interface BudamaPlani { silinecekTabanlar: string[]; walSiniri: string | null }

// Doğrulanmamış taban (doğrulama düştü) hemen silinir: geri dönüşte kullanılamaz, yer kaplar. Doğrulanmış tabanlardan en yeni iki
// kalır; WAL sınırı kalanların eskisinin başlangıç dosyasıdır. İkiden az doğrulanmış taban varken WAL budanmaz.
export function budamaPlani(tabanlar: readonly TabanKaydi[]): BudamaPlani {
  const dogru = dogrulanmislar(tabanlar);
  const kalan = dogru.slice(0, TABAN_SAKLANAN);
  const kalanAdlar = new Set(kalan.map((t) => t.ad));
  const silinecekTabanlar = tabanlar.filter((t) => !kalanAdlar.has(t.ad) && (!t.dogrulandi || t.baslangic === null || kalan.length === TABAN_SAKLANAN))
    .map((t) => t.ad).sort();
  const enEski = kalan.length === TABAN_SAKLANAN ? kalan[kalan.length - 1] : undefined;
  return { silinecekTabanlar, walSiniri: enEski?.baslangic ?? null };
}

// Sınırdan önceki WAL ve .backup dosyaları; zaman çizgisi (.history) ve tanınmayan dosyalar kalır.
export function silinecekWallar(adlar: readonly string[], sinir: string): string[] {
  return adlar.filter((ad) => WAL_DOSYASI.test(ad) && ad.slice(0, 24) < sinir).sort();
}

export function tabanUyarisi(tabanlar: readonly TabanKaydi[], simdi: Date): string | null {
  const son = dogrulanmislar(tabanlar)[0];
  if (son === undefined) return 'Doğrulanmış taban yedek yok: WAL arşiviyle geri dönülemez.';
  const gun = Math.floor((simdi.getTime() - son.zaman.getTime()) / GUN_MS);
  return simdi.getTime() - son.zaman.getTime() > TABAN_EN_ESKI_GUN * GUN_MS ? `Son doğrulanmış taban yedek ${String(gun)} gün önce alındı.` : null;
}

export function arsivDiskiUyarisi(bos: number, toplam: number): string | null {
  if (toplam <= 0) return null;
  const dolu = 1 - bos / toplam;
  return dolu >= ARSIV_DISKI_UYARI_ORANI ? `WAL arşivi diski yüzde ${String(Math.round(dolu * 100))} dolu.` : null;
}

// PostgreSQL sürüm denetimi (2305-1 b, kart 2306). Başka ana sürümün aracı ya sunucuya bağlanmaz ya da sunucudan farklı biçimde
// döker; fark ancak geri yüklemede görülür. Bu yüzden ana sürümler eşit değilse ya da biri okunamadıysa yedek alınmaz.
// Araç "pg_dump (PostgreSQL) 18.1" ya da dağıtım ekiyle "pg_dump (PostgreSQL) 16.4 (Ubuntu 16.4-1.pgdg24.04+1)" yazar;
// PostgreSQL 10'dan beri ana sürüm ilk sayıdır.
export function aracAnaSurumu(cikti: string): number | null {
  const sayi = /\(PostgreSQL\)\s+(\d+)/.exec(cikti)?.[1];
  if (sayi === undefined) return null;
  const ana = Number(sayi);
  return Number.isSafeInteger(ana) && ana >= 10 ? ana : null;
}

// server_version_num: 180001 -> 18. 10'dan eski (90624 gibi) desteklenmez, okunamamış sayılır.
export function sunucuAnaSurumu(surumNo: number | null): number | null {
  if (surumNo === null || !Number.isSafeInteger(surumNo) || surumNo < 100000) return null;
  return Math.floor(surumNo / 10000);
}

export interface PgSurumGirdisi {
  sunucu: number | null;
  sunucuMetni: string | null;
  // Sunucuya bağlanılamadıysa ya da sorgu düştüyse nedeni.
  sunucuHatasi: string | null;
  arac: 'pg_dump' | 'pg_basebackup';
  aracSurumu: number | null;
  aracYolu: string | null;
  // Araç bulunamadı ya da çalışmadı; verilirse karşılaştırma yapılmaz.
  aracHatasi: string | null;
}

const KURULUM_IPUCU = 'Sunucuyla aynı ana sürümün aracını TMIV2_PG_DUMP ile tam yoluyla verin (kurulum/yedek.md).';

export function pgSurumuDenetle(g: PgSurumGirdisi): PgSurumu {
  const ortak = { sunucu: g.sunucu, sunucuMetni: g.sunucuMetni, pgDump: g.aracSurumu, pgDumpYolu: g.aracYolu };
  const ileti = g.aracHatasi !== null
    ? g.aracHatasi
    : g.sunucu === null
      ? `Veritabanı sunucusunun sürümü okunamadı${g.sunucuHatasi === null ? '' : ` (${g.sunucuHatasi})`}; sürüm denetlenemediği için yedek alınmadı.`
      : g.aracSurumu === null
        ? `${g.arac} sürümü okunamadı (${g.aracYolu ?? g.arac}); sürüm denetlenemediği için yedek alınmadı. ${KURULUM_IPUCU}`
        : g.aracSurumu !== g.sunucu
          ? `${g.arac} ana sürümü ${String(g.aracSurumu)}, veritabanı sunucusu ${String(g.sunucu)}: uyuşmuyor, yedek alınmadı. ${KURULUM_IPUCU}`
          : null;
  return { ...ortak, uyumlu: ileti === null, ileti };
}

// Temizlik denetim eki (3395 K8): silinen kök numaraları türe göre, satır başına 450 bayta sığacak paketlerle; satır sınırı
// (100) aşılırsa son satır kalan sayıyı söyler. Numara metni kırpılmaz: sığmayan numara bir sonraki satıra geçer.
export const TEMIZLIK_EKI_SATIR_BAYTI = 450;
export const TEMIZLIK_EKI_SATIR_SAYISI = 100;

export function temizlikEkiSatirlari(kokler: readonly { tur: string; no: string | null }[]): { tur: string; nolar: string }[] {
  const satirlar: { tur: string; nolar: string }[] = [];
  const turler = [...new Set(kokler.map((k) => k.tur))].sort();
  let kalan = 0;
  for (const tur of turler) {
    let paket: string[] = [];
    const bitir = (): void => {
      if (paket.length === 0) return;
      if (satirlar.length < TEMIZLIK_EKI_SATIR_SAYISI - 1) satirlar.push({ tur, nolar: paket.join(',') });
      else kalan += paket.length;
      paket = [];
    };
    for (const { no } of kokler.filter((k) => k.tur === tur)) {
      const metin = no ?? '?';
      if (Buffer.byteLength([...paket, metin].join(','), 'utf8') > TEMIZLIK_EKI_SATIR_BAYTI) bitir();
      paket.push(metin);
    }
    bitir();
  }
  if (kalan > 0) satirlar.push({ tur: 'kalan', nolar: `${kalan} numara daha` });
  return satirlar;
}

// Temizlik yalnız bu veritabanının, son TEMIZLIK_YEDEK_EN_ESKI_DK dakikada tamamlanmış yedeğiyle başlar.
// Boş dosya yarım kalmış yedektir (3395 Risk K6); geri yüklenebilirlik denenmez, kart madde 5'in "doğrulanmış"ı var, tam ve yakın demektir.
export function temizlikYedegiUygunMu(yedek: { zaman: string; boyut: number } | undefined, simdi: Date, enEskiDk: number): boolean {
  if (yedek === undefined || !(yedek.boyut > 0)) return false;
  const yas = simdi.getTime() - Date.parse(yedek.zaman);
  return yas >= -60_000 && yas <= enEskiDk * 60_000;
}

// "Sıfırdan başla" (3426 a). Listede olmayan her tablo boşalır; yeni tablo ekleyen göç bir şey yazmazsa tablosu silinenlere girer.
// Sistem: ilk kurulumda satırı olan tablolar (sistemin kendi tanımları; test göç sonrası dolu tabloları buna karşı denetler) ve
// sistem ayarları. Numara sayaçları da kalır: yeni belge numarası Logo'daki eski belgelerle çakışmaz.
export const SIFIRLAMA_SISTEM = [
  'ayar', 'ayar_firma_kodu', 'ayar_numara_sayaci', 'ayarlar_kurulum', 'ayarlar_sifirlama_istegi',
  'bildirim_cagri_alicisi', 'bildirim_cagri_ekibi', 'bildirim_eposta_ozel_sablon', 'bildirim_eposta_sablonu', 'bildirim_eposta_tetikleyici', 'bildirim_eposta_yukselt_rolu',
  'bildirim_kademe_ayari', 'bildirim_kademe_baslangic', 'bildirim_olay_acik', 'bildirim_onceki_hal', 'bildirim_kurali', 'bildirim_push_turu', 'bildirim_tur_ayari', 'bildirim_tur_gosterimi', 'bildirim_tur_rolu',
  'cekirdek_aylik_bolum', 'durus_nedeni', 'durus_nedeni_goc_yedek', 'etiket_merkezi_etiket_turu', 'finans_ayar', 'finans_kdv_orani', 'formlar_ayar', 'finans_onay_ayari', 'hurda_nedeni', 'hurda_nedeni_goc_yedek',
  'istasyonlar_operasyon_tipi', 'logo_malzeme_fisi_imleci', 'malzeme_birimi', 'malzeme_durum_muadili', 'malzeme_kalite_muadili', 'malzeme_kategorisi',
  'musteri_tedarikci_karne_agirlik', 'musteri_tedarikci_sektor',
  'olcu_aleti_turu', 'ortak_dosyalar_belge_turu', 'ortak_dosyalar_belge_turu_alani', 'ortak_dosyalar_bilgi_alani', 'ortak_dosyalar_sablon',
  'oturum_cihaz_ayari', 'oturum_cihaz_profili', 'plan_ayari', 'plan_durumu',
  'profil_geri_bildirim_kategori', 'projeler_ayar', 'projeler_hazirlik_kademe_ayari', 'rol', 'rol_islemi',
  'rota_islem_kategorisi', 'rota_islem_sartnamesi', 'rota_islem_sartnamesi_atfi', 'rota_islem_sartnamesi_parametresi',
  'rota_islem_sartnamesi_surumu', 'rota_sablon_adimi', 'rota_sablonu', 'rota_standart_adim', 'rota_standart_atfi',
  'rota_talimat_sablon_adim_hareketi', 'rota_talimat_sablon_adimi', 'rota_talimat_sablonu', 'satin_alma_ayar', 'satin_alma_kategori_kurali', 'satin_alma_kategori_rolu', 'satin_alma_kur', 'satin_alma_talep_kategorisi', 'satin_alma_teklif_istek_formu', 'siparisler_teklif_formu_kurum',
  'siparisler_iade_esigi', 'siparisler_odeme_secenegi', 'siparisler_rfq_form_sablonu', 'siparisler_teklif_formu_sablonu', 'smartes_sayim_aktarimi', 'stok_depo', 'stok_depo_yerlesimi', 'stok_konum',
  'uretim_emirleri_hazirlik_maddesi', 'arkon_operator_hazirlik_maddesi',
] as const;
// Kişiye bağlı yetki satırları: "kullanıcılar kalsın" seçilmezse yalnız işlemi yapan yöneticinin satırları kalır.
export const SIFIRLAMA_KISI = ['kisi_rolu', 'kisi_islemi', 'kisi_islem_kisiti'] as const;
// Oturumlar her durumda yalnız yöneticininki kalır: öteki kullanıcılar oturumdan çıkar.
export const SIFIRLAMA_HER_ZAMAN_KISMI = ['oturum'] as const;
export const SIFIRLAMA_TANIM = [
  'ekip', 'ekip_uye', 'is_merkezi', 'istasyon', 'istasyon_kisi', 'istasyonlar_aparat_kapasitesi', 'istasyonlar_aparat_kesintisi',
  'istasyonlar_ayar_yetkinligi', 'istasyonlar_ayar_yetkinligi_gecmisi', 'istasyonlar_kisi_tezgah_siniri', 'istasyonlar_kod_gecmisi',
  'istasyonlar_makine_durumu', 'istasyonlar_makine_yetkinlik', 'istasyonlar_makine_yetkinlik_gecmisi', 'istasyonlar_plan_ayari',
  'istasyonlar_yetkinlik', 'istasyonlar_yetkinlik_gecmisi', 'kisi_is_merkezi', 'makine', 'makine_kisi',
  'vardiya', 'vardiya_departman', 'vardiya_duzeltme_iptali', 'vardiya_duzeltme_islemi', 'vardiya_duzeltme_satiri', 'vardiya_duzen_gecmisi', 'vardiya_ileri_degisiklik', 'vardiya_fazla_mesai', 'vardiya_fazla_mesai_kisi', 'vardiya_gunu', 'vardiya_kisi', 'vardiya_matrisi',
  'vardiya_molasi', 'vardiya_planli_durus', 'vardiya_takvim_gunu', 'vardiya_varsayilani',
] as const;
export const SIFIRLAMA_DENETIM = ['denetim_kaydi', 'denetim_degisiklik', 'okuma_kaydi'] as const;

// Denetim izi seçenek değildir, her zaman kalır (3426 denetim a; ADR 0002, ADR 0005); göç işlevi de ona dokunmaz.
export interface SifirlamaSecimi { kullanicilar: boolean; tanimlar: boolean }

export function sifirlamaKapsami(s: SifirlamaSecimi): { kalan: string[]; kismi: string[] } {
  const kalan: string[] = [...SIFIRLAMA_SISTEM, ...SIFIRLAMA_DENETIM];
  if (s.tanimlar) kalan.push(...SIFIRLAMA_TANIM);
  if (s.kullanicilar) kalan.push(...SIFIRLAMA_KISI);
  return { kalan, kismi: [...SIFIRLAMA_HER_ZAMAN_KISMI, ...(s.kullanicilar ? [] : SIFIRLAMA_KISI)] };
}

// Ekranın özet satırları: ana kayıtlar adıyla, gerisi tek satırda.
export const SIFIRLAMA_ANA_TABLOLAR = {
  uretim_emri: 'Üretim emri', siparisler_siparis: 'Sipariş', malzeme_katalog_karti: 'Malzeme kartı', stok_hareketi: 'Stok hareketi', kisi: 'Kişi (silinir ya da girişsiz kalır)',
} as const;

export function sifirlamaOzetSatirlari(sayilar: Record<string, number>): { ad: string; sayi: number }[] {
  const ana = Object.entries(SIFIRLAMA_ANA_TABLOLAR).flatMap(([t, ad]) => (sayilar[t] ?? 0) > 0 ? [{ ad, sayi: sayilar[t]! }] : []);
  const digerleri = Object.entries(sayilar).filter(([t]) => !(t in SIFIRLAMA_ANA_TABLOLAR));
  const diger = digerleri.reduce((top, [, n]) => top + n, 0);
  return diger > 0 ? [...ana, { ad: `Diğer (${String(digerleri.length)} tablo)`, sayi: diger }] : ana;
}

// Sıfırlama tek ifadededir ve süresi silinen satırla doğrusal büyür (deneme ölçümü ~0,1 ms/satır): uçların ortak 10 sn sınırı
// ~100 bin satırda kesiyordu. Bu sınır yalnız sıfırlama transaction'ında geçerlidir; ~6 milyon satıra yeter.
export const SIFIRLAMA_SURE_MS = 10 * 60_000;

// Sıfırlamayı süre ya da kilit sınırı kestiğinde transaction bütünüyle geri dönmüştür; "meşgul, birkaç saniye sonra deneyin"
// demek yanıltır: süre aşımında yeniden denemek aynı sonucu verir, kilitte ise bekleyen kullanıcı oturumu vardır.
export function sifirlamaSureIletisi(kod: string, sureMs: number = SIFIRLAMA_SURE_MS): string | null {
  if (kod === '57014') {
    return `Sıfırlama ${String(Math.round(sureMs / 60_000))} dakika içinde bitmedi ve geri alındı; hiçbir veri silinmedi. `
      + 'Yeniden denemek aynı sonucu verir; bilgi işleme haber verin.';
  }
  if (kod === '55P03') {
    return 'Sıfırlama başlayamadı: bir tablo başka bir işlemde kullanılıyor; hiçbir veri silinmedi. Bütün kullanıcılar çıktıktan sonra yeniden deneyin.';
  }
  return null;
}

// Ekrandan yeniden başlatma: sunucunun üst süreç zinciri (ilk eleman sunucunun kendisi). Başlangıç aynı birimdedir (Windows'ta
// milisaniye, Linux'ta açılıştan beri tık); bilinmiyorsa null.
export interface SurecHalkasi {
  pid: number;
  ppid: number;
  komut: string | null;
  baslangic: number | null;
}

// Bekçi `node araclar/bekci.ts` olarak koşar (npm run bekci, başlangıç betiği, Görev Zamanlayıcı).
const BEKCI_KOMUTU = /(^|[\s"'\\/])bekci\.ts(?=["'\s]|$)/;

// Zincir üst sürece göre yürünür. Üst süreç ölmüşse numarası başka sürece verilmiş olabilir: ondan sonra açılmış süreç ata sayılmaz.
// Komut satırı okunamayan halka varsa ve bekçi bulunmadıysa "bilinmiyor": kapanıp açılmayan sunucu riski alınmaz.
export function bekciDurumu(zincir: readonly SurecHalkasi[] | null): 'var' | 'yok' | 'bilinmiyor' {
  if (zincir === null || zincir.length === 0) return 'bilinmiyor';
  let okunamadi = false;
  for (let i = 1; i < zincir.length; i++) {
    const cocuk = zincir[i - 1]!;
    const ata = zincir[i]!;
    if (ata.pid !== cocuk.ppid) break;
    if (ata.baslangic !== null && cocuk.baslangic !== null && ata.baslangic > cocuk.baslangic) break;
    if (ata.komut === null) { okunamadi = true; continue; }
    if (BEKCI_KOMUTU.test(ata.komut)) return 'var';
  }
  return okunamadi ? 'bilinmiyor' : 'yok';
}

// İş akışı tanımı (3874 a): anahtar ve ad akışlar arasında, yol akış içinde tekildir; adım yolu bilinen bir sayfa ya da
// ikinci menü maddesidir (koddan kalkmış yol yazılmaz). Hata ilk bulunandır.
export function isAkisiHatasi(
  akislar: readonly { anahtar: string; ad: string; adimlar: readonly { yol: string; ad: string }[] }[],
  bilinenYollar: ReadonlySet<string>,
): { hata: string; alan: string } | null {
  const anahtarlar = new Set<string>();
  const adlar = new Set<string>();
  for (const [i, akis] of akislar.entries()) {
    if (anahtarlar.has(akis.anahtar)) return { hata: 'Aynı akış iki kez var.', alan: `akislar.${String(i)}.anahtar` };
    anahtarlar.add(akis.anahtar);
    const ad = akis.ad.trim().toLocaleLowerCase('tr');
    if (adlar.has(ad)) return { hata: `"${akis.ad}" adında başka akış var.`, alan: `akislar.${String(i)}.ad` };
    adlar.add(ad);
    // Aynı sayfa bir akışta birden çok adım olabilir (4312): ekran uyarır, sunucu reddetmez; ama akış en az iki farklı sayfadır.
    if (new Set(akis.adimlar.map((d) => d.yol)).size < 2) return { hata: `"${akis.ad}" akışında en az iki farklı sayfa olmalı.`, alan: `akislar.${String(i)}.adimlar` };
    for (const [j, adim] of akis.adimlar.entries()) {
      const alan = `akislar.${String(i)}.adimlar.${String(j)}.yol`;
      if (!bilinenYollar.has(adim.yol)) return { hata: `Bu sayfa bulunamadı: ${adim.yol}`, alan };
    }
  }
  return null;
}
