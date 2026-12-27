// Stok iş kuralları: saf fonksiyon ve sabitler; veritabanı ve saat yok. Kural numaraları ON-PAKET-stok (DEP-).
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import { ACIK_EMIR_DURUMLARI, type KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { cm1Coz, kimlikKodu, tarihMetni } from '#paylasilan/etiket-kodu.ts';
import { adetBirimiMi, fazlaMiktari } from '#paylasilan/fazla-miktari.ts';
import { kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import { FASON_SIPARISI_YOK } from '#paylasilan/sozlesme/emir-durumu.ts';
import { ELLE_KONUM_TURLERI, EMIR_FIS_KARTLARI, type DevreyeFisiTuru, HAREKET_YAZANLARI, type EmirFisKarti, type EmirFisKartiCevabi, type HareketYazani, type FisGonderimSekli, type LogoFisDurumu, type MalzemeFisiTuru, type KaliteDurumu, type KoduDegisenKonum, type KonumTuru, type MalzemeIstegiDurumu, type TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { FABRIKA_GENELI_ALAN_TURLERI, HARITA_ALAN_TURLERI, type HaritaAlanTuru } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { IS_TURLERI, type YapilanGorunumu, type YapilanIs, type AcikSiparisSatiri, type DefterFarki, type DepoSevkSatiri, type IsEylemiAnahtari, type IslerCevabi, type IsKutusuCevabi, type IsSatiri, type IsTuru, type LotSirasi, type MalzemeIstegi, type SayimFarki as SayimFarkiSatiri, type Teslim, type ToplamaOzeti } from '#paylasilan/sozlesme/stok.ts';
import type { DisFirmaIsi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { sadeMiktar } from './kabul-asimi-kurallar.ts';

// ---- Miktar: numeric(14,3) metni binde tam sayıya çevrilir; ondalık hata payı olmaz ------------------------------
const MIKTAR = /^(-)?(\d+)(?:\.(\d{1,3}))?$/;
export function binde(metin: string): bigint {
  const p = MIKTAR.exec(metin.trim());
  if (!p) throw new Error(`Miktar biçimi geçersiz: ${metin}`);
  const deger = BigInt(p[2] ?? '0') * 1000n + BigInt((p[3] ?? '').padEnd(3, '0'));
  return p[1] ? -deger : deger;
}
export function bindenMetin(b: bigint): string {
  const eksi = b < 0n;
  const m = eksi ? -b : b;
  const tam = m / 1000n;
  const kalan = (m % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${eksi ? '-' : ''}${tam}${kalan ? `.${kalan}` : ''}`;
}

// ---- Raf adresi (DEP-14) ------------------------------------------------------------------------------------------
export type Numaralama = 'sirali' | 'tek' | 'cift';
// k: 0'dan başlayan bölme sırası. Tek ve çift numaralama aynı koridorun iki yüzüdür.
export function bolmeNo(numaralama: Numaralama, ilkBolme: number, k: number): number {
  if (numaralama === 'tek') return 2 * k + 1;
  if (numaralama === 'cift') return 2 * k + 2;
  return ilkBolme + k;
}
const iki = (n: number): string => String(n).padStart(2, '0');
export const gozKodu = (rafKod: string, bolme: number, kat: number): string => `${rafKod}-${iki(bolme)}-${iki(kat)}`;
export interface RafOlcusu { kod: string; numaralama: Numaralama; ilkBolme: number; bolmeSayisi: number; katSayisi: number }
export function rafGozleri(r: RafOlcusu): { bolmeNo: number; katNo: number; kod: string }[] {
  const gozler: { bolmeNo: number; katNo: number; kod: string }[] = [];
  for (let k = 0; k < r.bolmeSayisi; k++) {
    const b = bolmeNo(r.numaralama, r.ilkBolme, k);
    for (let kat = 1; kat <= r.katSayisi; kat++) gozler.push({ bolmeNo: b, katNo: kat, kod: gozKodu(r.kod, b, kat) });
  }
  return gozler;
}

// ---- Yeterlilik ve onaylı eksi (DEP-02, DEP-03, DEP-04) ------------------------------------------------------------
export type DusumKarari = { tur: 'yaz'; onayliEksi: false } | { tur: 'yaz'; onayliEksi: true } | { tur: 'onay-gerekli'; mevcut: string };
export function dusumKarari(mevcut: string, istenen: string, eksiOnay: boolean): DusumKarari {
  if (binde(mevcut) >= binde(istenen)) return { tur: 'yaz', onayliEksi: false };
  return eksiOnay ? { tur: 'yaz', onayliEksi: true } : { tur: 'onay-gerekli', mevcut };
}
// 16.1: eksi onayı kalite kararını aşmaz. Gözde istenen parça red ya da karar bekliyorsa eksik serbest bakiyede değil kalitededir;
// "Yine de yaz" onu serbest olarak taşır ya da düşer ve karantinayı deler.
export function eksiKaliteEngeli(kalite: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[]): string | null {
  const toplam = (q: KaliteDurumu): bigint => kalite.filter((x) => x.kaliteDurumu === q).reduce((t, x) => t + binde(x.miktar), 0n);
  const red = toplam('red'), bekleyen = toplam('karar_bekliyor');
  if (red <= 0n && bekleyen <= 0n) return null;
  const neden = [red > 0n ? `${bindenMetin(red)} red (karantinada)` : null, bekleyen > 0n ? `${bindenMetin(bekleyen)} kalite kararı bekliyor` : null].filter(Boolean).join(', ');
  return `Bu gözdeki parça serbest değil: ${neden}. Eksi onayı kalite kararını aşmaz; serbest bırakma Kalite Merkezi kararıyla olur.`;
}
// 21.4: üretim girişi emrin sağlam adedini (bitmemiş emirde adedini) aşmaz. Girilen, emrin bütün üretim girişleridir: terminal sayımı,
// tamamlama ve elle giriş; geri alınanlar düşülmüştür. girmeyen: devreye alırken "girme" denen parça (4760); o da kalandan düşer.
export function uretimGirisiEngeli(hedefAdet: number, girilen: string, miktar: string, girmeyen = 0): string | null {
  const kalan = BigInt(hedefAdet - girmeyen) * 1000n - binde(girilen);
  if (binde(miktar) <= kalan) return null;
  const neden = girmeyen === 0 ? '' : `; devreye alırken ${String(girmeyen)} parça için “girme” denmiş`;
  return `Üretim girişi emrin girilmemiş adedini (${bindenMetin(kalan > 0n ? kalan : 0n)}) aşamaz${neden}.`;
}

// K14 a: başlamamış emirde üretim yoktur; giriş yalnız kayıtlı sağlam adet kadar olur. Başlamış emirde sağlam adet yazılana kadar
// sınır emrin adedidir (21.4).
export function uretimGirisiHedefi(durum: string, saglamAdet: number | null, adet: number): number {
  return durum === 'planli' ? saglamAdet ?? 0 : saglamAdet ?? adet;
}
// Emre yalnız onun ürünü ya da çok katmanlı emrin düğüm kartları girer; emrin ağacında olmayan mamul başka emrin işidir. Yarı mamulün
// emirdeki miktarı adetten çıkmaz, sınırsız kalır (21.4).
export function uretimGirisiKartEngeli(tur: string, malzemeId: number, emrinKartlari: ReadonlySet<number>): string | null {
  if (tur !== 'mamul' || emrinKartlari.has(malzemeId)) return null;
  return 'Bu mamul bu emrin ürünü değil; üretim girişi kendi emrine yazılır.';
}
// Adetle sayılan parça bölünmez: adet birimli kart ya da emrin kendi ürünü (emir adedi tam sayıdır) tam sayıyla girer.
export function uretimGirisiKesirEngeli(miktar: string, tamSayili: boolean): string | null {
  if (!tamSayili || binde(miktar) % 1000n === 0n) return null;
  return 'Bu kart adetle sayılır; miktar tam sayı olmalı.';
}
export const adetleSayilirMi = (birim: string | null | undefined): boolean => (birim ?? 'adet').toLocaleLowerCase('tr') === 'adet';
// STK-8: üretim çıkışı, hurda, yolda ve sevkiyat konumları kendi akışlarıyla dolar; mal kabul onlara yazılmaz. İstasyona doğrudan kabul
// (hazırlık) ve fason firmasına doğrudan teslim açık kalır; karantina giriş kontrolünündür.
// STK-9 a: sayim vadesi stoklu her konumu kapsar (zemin, karantina, kabul...). Fason firmadaki ve yoldaki mal atolyede fiziksel
// olarak sayilamaz; vadeye girmez.
export const SAYIM_DISI_KONUMLAR = ['fason', 'yolda'] as const satisfies readonly KonumTuru[];
// Parçanın firmada ya da firmaya giderken durduğu konum.
export const firmaKonumuMu = (tur: KonumTuru): boolean => tur === 'fason' || tur === 'yolda';
// 4604 D4 (kart S3 a): mal kabul yalnız Fabrika Haritası'ndaki mal kabul alanına yazılır; alan yoksa durur (lot kimliksiz yerde kalmasın).
export const MAL_KABUL_ALANI_YOK = 'Mal kabul alanı tanımlanmamış; Fabrika Haritası\'nda mal kabul alanı çizin.';
export const HARITADA_KABUL_YOK_UYARISI = 'Fabrika Haritası\'nda mal kabul alanı yok; mal kabul duracak.';
export const MAL_KABUL_DISI_KONUMLAR = ['uretim_cikisi', 'hurda', 'yolda', 'sevkiyat', 'bileme_bekler', 'bilemede'] as const satisfies readonly KonumTuru[];
export function malKabulKonumuEngeli(tur: KonumTuru): string | null {
  return (MAL_KABUL_DISI_KONUMLAR as readonly string[]).includes(tur) ? 'Mal kabul bu konuma yazılmaz; üretim çıkışı, hurda, yolda ve sevkiyat konumları kendi akışlarıyla dolar.' : null;
}

// 1080 a, 1886: onaylı kapanışı tamamlanmış emre sarf yazılmaz; emrin kayıtları değişmez, müdür geri açınca yeniden yazılır.
export const sarfKapanisEngeli = (kapanisTamam: boolean): string | null =>
  kapanisTamam ? 'Emrin kapanışı onaylanmış; bu emre sarf yazılmaz.' : null;

// Elle üretim girişi yalnız açık ya da üretimi bitmiş emre yazılır: iptal, taslak ve onaylı kapanışı tamamlanmış emrin (1080 a:
// kayıtları değişmez) stoğu üretimden gelmez. Bitmiş emir tamamlama ve kapanış öncesi düzeltme için açık kalır.
export const URETIM_GIRISI_EMIR_DURUMLARI = ['planli', 'basladi', 'bitti'] as const;
export function uretimGirisiDurumEngeli(durum: string, kapanisTamam: boolean): string | null {
  if (kapanisTamam) return 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.';
  if (durum === 'iptal') return 'İptal edilmiş emre üretim girişi yazılmaz.';
  if (!(URETIM_GIRISI_EMIR_DURUMLARI as readonly string[]).includes(durum)) return 'Emir henüz planlanmadı; üretim girişi yazılmaz.';
  return null;
}

// ---- Son kullanma tarihi (2099-2 c, 2099-3 b, 2099-4 a, 2099-5 a) -----------------------------------------------------
// Tarihler YYYY-AA-GG metnidir; metin sırası tarih sırasıdır.
export const sktGecmisMi = (sonKullanma: string | null, bugun: string): boolean => sonKullanma !== null && sonKullanma < bugun;
const sktSirasi = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);
export const SKT_GECMIS_ONAY_GEREKLI = 'Bu lotun son kullanma tarihi geçmiş; çıkış için müdür onayı gerekir.';
// Mal kabul satırı: takipli kartta tarih zorunludur (tarihi olan var olan lota eklenen satır hariç); var olan lota eklenen satırın tarihi lotunkiyle aynı olmalıdır (lot başına tek tarih).
export function sktGirisEngeli(g: { takipli: boolean; sonKullanma: string | null; lotunki: string | null }): string | null {
  if (g.takipli && g.sonKullanma === null && g.lotunki === null) return 'Bu kart son kullanma takipli; lotun son kullanma tarihini girin.';
  if (g.sonKullanma !== null && g.lotunki !== null && g.sonKullanma !== g.lotunki) {
    return `Bu lotun son kullanma tarihi ${g.lotunki}; farklı tarihli mal yeni lotla girer, yanlış tarihi müdür düzeltir.`;
  }
  return null;
}

// ---- Çıkış önerisi: en eski giriş önce (DEP-05, DEP-06, DEP-07, DEP-08) --------------------------------------------
// sonKullanma: lotun SKT'si (2099-2 c, YYYY-AA-GG); takipsiz lotta yok ya da null.
export interface OneriSatiri {
  bakiyeId: number; konumId: number; konumKod: string; konumTur: string; partiId: number | null; partiEtiketi: string | null; miktar: string; ilkGiris: string;
  sonKullanma?: string | null;
}
// 4852: emrin parçası üretim akışından gönderilmeden buraya gelmişse işlenmemiş malzeme iadesi ya da ayrılmış parçadır.
export const MALZEME_YERI_TURLERI: readonly KonumTuru[] = ['raf_gozu', 'kabul', 'depo_zemini', 'palet', 'oda', 'cam_oda', 'bolge', 'hurda', 'karantina'];
// Ayrılmış yer: hurda, karantina ve sevkiyat kutusundaki stok kimseye ayrılmaz, üretime ve çıkışa önerilmez (karar 108 a).
// Bileme bekleyen ve bilemedeki takım (4968): yalnız Takımhane yazar, hiçbir üretim ya da sevk hesabı kullanılabilir saymaz.
export const TAKIM_YERI_TURLERI = ['bileme_bekler', 'bilemede'] as const satisfies readonly KonumTuru[];
export const takimYeriMi = (tur: string): boolean => (TAKIM_YERI_TURLERI as readonly string[]).includes(tur);
export const AYRILMIS_KONUM_TURLERI = ['hurda', 'karantina', 'sevkiyat', ...TAKIM_YERI_TURLERI] as const satisfies readonly KonumTuru[];
// Kullanılabilir stok (rezerve, öneri, kritik seviye) yalnız serbest ve şartlı kalitedir; karar bekleyen ve red parça üretimde uyarıyla
// ilerler ama rezerveye girmez (134 a, 135).
export const KULLANILABILIR_KALITE = ['serbest', 'sartli'] as const satisfies readonly KaliteDurumu[];
// 4889: serbest stok yalnız depo ve istasyondadır; ayrılmış, dışarıdaki ve bilemedeki sayılmaz. Her tür yazılır: yeni tür burada yerini almadan derlenmez.
export const SERBEST_YERLER: Readonly<Record<KonumTuru, boolean>> = {
  raf_gozu: true, kabul: true, depo_zemini: true, palet: true, oda: true, cam_oda: true, bolge: true, istasyon: true, ara_alan: true, uretim_cikisi: true, kisi: true,
  hurda: false, karantina: false, sevkiyat: false, yolda: false, fason: false, bileme_bekler: false, bilemede: false,
};
// Bakiye satırı serbest sayısına giriyor mu; SERBEST_BAKIYE_SQL ile aynı üç koşul.
export const serbestteMi = (b: { statuId: number | null; kaliteDurumu: KaliteDurumu; konumTur: string }): boolean =>
  b.statuId === null && (KULLANILABILIR_KALITE as readonly KaliteDurumu[]).includes(b.kaliteDurumu) && SERBEST_YERLER[b.konumTur as KonumTuru];
// 4890: satın alınan malın geldiği mal kabul türleri; iade gelişi satın alınan mal değildir.
export const SATIN_ALINAN_KABULLER: readonly string[] = ['satin_alma', 'diger'];
// 4889: işlerin dışarıdaki malzemesi. Bir yer ve lottaki işlerin neti; kabuldeBekleyen: bakiyenin satın alınıp girişte kalite kararı bekleyen kısmı.
export interface DisaridakiSatiri { malzemeId: number; konumId: number; partiId: number | null; revizyon: string | null; uretimEmriId: number | null; net: string; bakiye: string; kabuldeBekleyen: string }
export interface DisaridakiMiktar { revizyon: string | null; miktar: bigint }
// isi: satırdaki emrin bugünkü açık işi (katılmış kolda katıldığı iş) ve o işin ürünü; işi kapalı ya da bilinmeyen null. Bir lottaki işlerin
// toplamı orada gerçekten duranı aşmaz: iş adı yazılmadan alınan malzeme işin netinden düşmez, yalnız bakiyeden bilinir. İşin kendi ürünü
// kalan çıktısında sayıldığından girmez.
export function disaridakiMalzeme(
  satirlar: readonly DisaridakiSatiri[], isi: (uretimEmriId: number) => { id: number; urun: number | null } | null, kabuldeBekleyenHaric: boolean,
): Map<number, DisaridakiMiktar[]> {
  const yerler = new Map<string, { malzemeId: number; revizyon: string | null; tavan: bigint; isler: Map<number, bigint> }>();
  for (const x of satirlar) {
    const k = `${String(x.malzemeId)}:${String(x.konumId)}:${String(x.partiId)}`;
    const y = yerler.get(k) ?? { malzemeId: x.malzemeId, revizyon: x.revizyon, tavan: binde(x.bakiye) - (kabuldeBekleyenHaric ? binde(x.kabuldeBekleyen) : 0n), isler: new Map<number, bigint>() };
    yerler.set(k, y);
    const is = x.uretimEmriId === null ? null : isi(x.uretimEmriId);
    if (is !== null && is.urun !== x.malzemeId) y.isler.set(is.id, (y.isler.get(is.id) ?? 0n) + binde(x.net));
  }
  const sonuc = new Map<number, DisaridakiMiktar[]>();
  for (const y of yerler.values()) {
    const isin = [...y.isler.values()].reduce((t, n) => (n > 0n ? t + n : t), 0n);
    const miktar = isin < y.tavan ? isin : y.tavan;
    if (miktar <= 0n) continue;
    const l = sonuc.get(y.malzemeId) ?? [];
    sonuc.set(y.malzemeId, l);
    const ayni = l.find((r) => r.revizyon === y.revizyon);
    if (ayni === undefined) l.push({ revizyon: y.revizyon, miktar }); else ayni.miktar += miktar;
  }
  return sonuc;
}

// 2547 a (B-2482-12): statüde durup açık hiçbir emre ayrılmamış stok, malzeme, statü ve kalite başına (miktarlar binde). Red sayılmaz.
// Açık emirlere ayrılan önce kullanılabilir kalemden (serbest, sonra şartlı) düşülür, artarsa karar bekleyenden: rezerve kullanılabilir
// stoka yapılır (134 a). Durumu bilinmeyen emrin rezervesi ayrılmış sayılmaz (emir yok). Plan yalnız kullanılabilir kaliteyi sayar.
export type StatuluStok = { malzemeId: number; statuId: number; kaliteDurumu: KaliteDurumu; miktar: bigint; konumlar: string[] };
export type StatuluRezerve = { malzemeId: number; statuId: number; miktar: bigint; emirDurumu: string | null };
export type SahipsizStatuluStok = StatuluStok & { ayrilan: bigint; sahipsiz: bigint };
const AYIRMA_SIRASI: readonly KaliteDurumu[] = ['serbest', 'sartli', 'karar_bekliyor'];
export function sahipsizStatuluHesapla(stoklar: readonly StatuluStok[], rezerveler: readonly StatuluRezerve[]): SahipsizStatuluStok[] {
  const anahtar = (x: { malzemeId: number; statuId: number }): string => `${String(x.malzemeId)}:${String(x.statuId)}`;
  const ayrilan = new Map<string, bigint>();
  for (const r of rezerveler) {
    if (r.emirDurumu === null || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(r.emirDurumu)) continue;
    ayrilan.set(anahtar(r), (ayrilan.get(anahtar(r)) ?? 0n) + r.miktar);
  }
  const sirali = stoklar.filter((s) => AYIRMA_SIRASI.includes(s.kaliteDurumu) && s.miktar > 0n)
    .toSorted((a, b) => a.malzemeId - b.malzemeId || a.statuId - b.statuId || AYIRMA_SIRASI.indexOf(a.kaliteDurumu) - AYIRMA_SIRASI.indexOf(b.kaliteDurumu));
  const sonuc: SahipsizStatuluStok[] = [];
  for (const s of sirali) {
    const kalan = ayrilan.get(anahtar(s)) ?? 0n;
    const dusen = kalan > 0n ? (kalan < s.miktar ? kalan : s.miktar) : 0n;
    ayrilan.set(anahtar(s), kalan - dusen);
    if (s.miktar - dusen > 0n) sonuc.push({ ...s, ayrilan: dusen, sahipsiz: s.miktar - dusen });
  }
  return sonuc;
}
export const planaSayilirMi = (k: KaliteDurumu): boolean => (KULLANILABILIR_KALITE as readonly KaliteDurumu[]).includes(k);
// Güncel stok değeri yalnız kullanılabilir stoktan çıkar (228 a; Satın alma'nın kg stok değeriyle aynı tanım): raf, kabul ve zemin
// konumunda, statüsüz, kalitesi kullanılabilir bakiye. Geri kalanı kendi satırında değerlenir, toplam ayrıca görünür.
export const KULLANILABILIR_KONUM_TURLERI = ['raf_gozu', 'kabul', 'depo_zemini'] as const satisfies readonly KonumTuru[];
export const DEGER_GRUPLARI = ['kullanilabilir', 'kalite', 'hurda', 'fason', 'yolda', 'diger'] as const;
export type DegerGrubu = (typeof DEGER_GRUPLARI)[number];
// Fason kutusu, üretim çıkışı, istasyon ve ayrılmış yerler öneriye kaynak olmaz; eksi bakiye öneri değildir.
// Kişi konumu (zimmet) başkasının elindeki takımdır: çıkış önerisi, toplama ve CNC takım düşümü oradan almaz (3613 K1).
const ONERI_DISI = new Set<string>(['fason', 'uretim_cikisi', 'istasyon', 'kisi', ...AYRILMIS_KONUM_TURLERI] satisfies KonumTuru[]);
// 2099-4 a: SKT'li lot önce bozulan önce çıkar (FEFO), SKT'siz lotlar ardından ilk giren önce; SKT'siz kartta sıra değişmez.
// 2099-5 a: SKT'si geçmiş lot öneriye girmez (bugün tesis günüdür, sunucudan); son gün henüz geçmiş sayılmaz.
// 3191 a: teslim penceresinde sıra seçilir. `fefo` bugünkü kuraldır (2099-4 a); `fifo` son kullanma tarihine bakmadan ilk giren,
// `lifo` son giren öncedir. Tarihi geçen lot hiçbir sırada verilmez (2099-5 a değişmez).
const girisSirasi = (a: OneriSatiri, b: OneriSatiri): number => Date.parse(a.ilkGiris) - Date.parse(b.ilkGiris) || a.bakiyeId - b.bakiyeId;
const LOT_SIRALAMASI: Readonly<Record<LotSirasi, (a: OneriSatiri, b: OneriSatiri) => number>> = {
  fefo: (a, b) => sktSirasi(a.sonKullanma ?? null, b.sonKullanma ?? null) || girisSirasi(a, b),
  fifo: girisSirasi,
  lifo: (a, b) => girisSirasi(b, a),
};
const oneriSirasi = (satirlar: readonly OneriSatiri[], bugun: string | null, sira: LotSirasi): OneriSatiri[] => satirlar
  .filter((s) => !ONERI_DISI.has(s.konumTur) && binde(s.miktar) > 0n && !(bugun !== null && sktGecmisMi(s.sonKullanma ?? null, bugun)))
  .sort(LOT_SIRALAMASI[sira]);
export function cikisOnerisi(satirlar: readonly OneriSatiri[], istenen: string, bugun: string | null = null, sira: LotSirasi = 'fefo') {
  const uygun = oneriSirasi(satirlar, bugun, sira);
  const mevcut = uygun.reduce((t, s) => t + binde(s.miktar), 0n);
  if (uygun.length === 0) return { veriYetersiz: true, yeterli: false, mevcut: '0', oneriler: [] };
  let kalan = binde(istenen);
  const oneriler: { bakiyeId: number; konumId: number; konumKod: string; partiId: number | null; partiEtiketi: string | null; miktar: string }[] = [];
  for (const s of uygun) {
    if (kalan <= 0n) break;
    const al = binde(s.miktar) < kalan ? binde(s.miktar) : kalan;
    oneriler.push({ bakiyeId: s.bakiyeId, konumId: s.konumId, konumKod: s.konumKod, partiId: s.partiId, partiEtiketi: s.partiEtiketi, miktar: bindenMetin(al) });
    kalan -= al;
  }
  return { veriYetersiz: false, yeterli: kalan <= 0n, mevcut: bindenMetin(mevcut), oneriler };
}

// 3187 a: teslim penceresi verilebilecek bütün lotları öneri sırasıyla gösterir; `onerilen` çıkış önerisinin o lottan düşen payıdır
// (öneride olmayan lotta null). Eleme ve sıra çıkış önerisiyle aynı yerden gelir: pencere ile öneri ayrışmaz.
export function teslimLotlari(satirlar: readonly OneriSatiri[], istenen: string, bugun: string | null = null, sira: LotSirasi = 'fefo') {
  const oneri = cikisOnerisi(satirlar, istenen, bugun, sira);
  const pay = new Map(oneri.oneriler.map((o) => [o.bakiyeId, o.miktar]));
  return {
    veriYetersiz: oneri.veriYetersiz, yeterli: oneri.yeterli, mevcut: oneri.mevcut,
    lotlar: oneriSirasi(satirlar, bugun, sira).map((s) => ({
      bakiyeId: s.bakiyeId, konumId: s.konumId, konumKod: s.konumKod, partiId: s.partiId, partiEtiketi: s.partiEtiketi, miktar: bindenMetin(binde(s.miktar)),
      ilkGiris: s.ilkGiris, sonKullanma: s.sonKullanma ?? null, onerilen: pay.get(s.bakiyeId) ?? null,
    })),
  };
}

// ---- Emir tamamlama (EK "Stok ve tamamlama"; ilk sistemde "Tamamla ve stokta") ----------------------------------
// Brüt ihtiyaç dört ondalıkla gelir; malzeme başına toplanır ve stoğun üç ondalığına yukarı yuvarlanır (eksik düşülmez).
const DORT_ONDALIK = /^(\d+)(?:\.(\d{1,4}))?$/;
export function ihtiyacToplami(satirlar: readonly { malzemeId: number; brut: string }[]): Map<number, bigint> {
  const onBinde = new Map<number, bigint>();
  for (const s of satirlar) {
    const p = DORT_ONDALIK.exec(s.brut.trim());
    if (!p) throw new Error(`Brüt ihtiyaç biçimi geçersiz: ${s.brut}`);
    const d = BigInt(p[1] ?? '0') * 10000n + BigInt((p[2] ?? '').padEnd(4, '0'));
    onBinde.set(s.malzemeId, (onBinde.get(s.malzemeId) ?? 0n) + d);
  }
  return new Map([...onBinde].map(([id, d]) => [id, (d + 9n) / 10n]));
}
// Mal kabulün malzeme başına ayırma seçimi. Satırın emri talepte "Emre rezerve et" işaretliyse sıranın önüne geçer (önde); işaret
// kaldırılmışsa bu kabulün sırasından çıkar (hariç; 4680), açılışta rezerve istemiş olsa da. Aynı malzeme ve emirde işaretli satır da
// varsa işaret geçerlidir.
export interface RezerveSecimi { onde: Map<number, Set<number>>; haric: Map<number, Set<number>> }
export function rezerveSecimi(satirlar: readonly { malzemeId: number; uretimEmriId: number; emreRezerve: boolean }[]): RezerveSecimi {
  const onde = new Map<number, Set<number>>();
  const haric = new Map<number, Set<number>>();
  const ekle = (m: Map<number, Set<number>>, x: { malzemeId: number; uretimEmriId: number }) => m.set(x.malzemeId, (m.get(x.malzemeId) ?? new Set()).add(x.uretimEmriId));
  for (const x of satirlar) if (x.emreRezerve) ekle(onde, x);
  for (const x of satirlar) if (!x.emreRezerve && onde.get(x.malzemeId)?.has(x.uretimEmriId) !== true) ekle(haric, x);
  return { onde, haric };
}
// Emre verilmiş net sarf brütten düşülür; fazla verilmişse kalan sıfırdır (artanın iadesi ayrı iştir).
export const kalanSarf = (brut: bigint, verilen: bigint): bigint => (brut > verilen ? brut - verilen : 0n);
// Engel sırası: emir bitmeden stok tamamlanmaz; eksik varsa ilk sistemdeki gibi reddedilir; yapılacak bir şey yoksa ikinci kez yazılmaz.
export function tamamlamaEngeli(d: { durum: string; eksikVar: boolean; yapilacakVar: boolean }): string | null {
  if (d.durum !== 'bitti') return 'Emir bitmedi; stokta tamamlama bitmiş emirde yapılır.';
  if (d.eksikVar) return 'Eksik malzeme var; önce eksikleri teslim alın.';
  if (!d.yapilacakVar) return 'Bu emir stokta zaten tamamlandı.';
  return null;
}

// Malzeme isteği yalnız ileri gider: açık (ya da stok yok) hazırlanır; açık, stok yok ya da hazırlanan teslim edilir ya da iptal
// edilir. Kapanan değişmez.
export type IstekGecisi = 'hazirla' | 'teslim' | 'iptal';
export const ISTEK_GECIS_KAYNAKLARI: Record<IstekGecisi, readonly MalzemeIstegiDurumu[]> = {
  hazirla: ['acik', 'stok_yok'],
  teslim: ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'],
  iptal: ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'],
};
export function istekGecisEngeli(durum: MalzemeIstegiDurumu, gecis: IstekGecisi): string | null {
  if (ISTEK_GECIS_KAYNAKLARI[gecis].includes(durum)) return null;
  if (durum === 'teslim') return 'İstek teslim edildi; değiştirilemez.';
  if (durum === 'iptal') return 'İstek iptal edildi; değiştirilemez.';
  return 'İstek zaten hazırlanıyor.';
}

// ---- Parti seçimi (DEP-23, DEP-24) ---------------------------------------------------------------------------------
// istenen: undefined = sistem seçsin; null = partisiz satır; sayı = kişinin seçtiği parti.
export type PartiSecimi = { tur: 'tamam'; partiId: number | null; secim: 'kisi' | 'tek_parti' | null } | { tur: 'secim-gerekli'; partiler: (number | null)[] };
export function partiSec(gozdekiPartiler: readonly (number | null)[], istenen: number | null | undefined): PartiSecimi {
  if (istenen !== undefined) return { tur: 'tamam', partiId: istenen, secim: istenen === null ? null : 'kisi' };
  const farkli = [...new Set(gozdekiPartiler)];
  if (farkli.length === 0) return { tur: 'tamam', partiId: null, secim: null };
  if (farkli.length === 1) { const p = farkli[0] ?? null; return { tur: 'tamam', partiId: p, secim: p === null ? null : 'tek_parti' }; }
  return { tur: 'secim-gerekli', partiler: farkli };
}

// 1229 a: parti seçilmeden gönderilen miktar partilere en eski girişten bölünür; serbest miktarı olmayan parti atlanır. Toplam yetmezse
// null (bölme yapılmaz; çağıran mevcudu söyler). Miktarlar binde.
export function teslimBolmesi(adaylar: readonly { partiId: number | null; serbest: bigint }[], istenen: bigint): { partiId: number | null; miktar: bigint }[] | null {
  const sonuc: { partiId: number | null; miktar: bigint }[] = [];
  let kalan = istenen;
  for (const a of adaylar) {
    if (kalan <= 0n) break;
    if (a.serbest <= 0n) continue;
    const m = a.serbest < kalan ? a.serbest : kalan;
    sonuc.push({ partiId: a.partiId, miktar: m });
    kalan -= m;
  }
  return kalan > 0n ? null : sonuc;
}

// ---- Parti zorunluluğu karttaki türe göre (DEP-20, DEP-48, DEP-49) --------------------------------------------------
export type MalzemeTuru = KatalogTuru;
// Hizmet stoklanmaz (kullanıcı kararı MH1 a): depoya giriş, bakiye ve parti yazılmaz.
export const stoklanirMi = (tur: string): boolean => tur !== 'hizmet';
export type GirisKaynagi = 'mal_kabul' | 'uretim';
// 'lot': tedarikçi parti/döküm no isteğe bağlıdır; girilmezse yeni lot açılır (kullanıcı kararı 13.10.2026, #1018).
// Sarf da lot alır; gözde birden çok lot varsa çıkışta lot seçilir (kullanıcı kararı 13.10.2026, #1018).
export type PartiGereksinimi = 'lot' | 'yok' | 'emir';
export function partiGereksinimi(tur: MalzemeTuru, kaynak: GirisKaynagi): PartiGereksinimi {
  if (tur === 'demirbas') return 'yok';
  if (kaynak === 'uretim') return 'emir';
  return 'lot';
}
export interface PartiBilgisi { tedarikciPartiNo?: string | null | undefined; dokumNo?: string | null | undefined; sertifikaNo?: string | null | undefined }
export const partiDolu = (p: PartiBilgisi | null | undefined): boolean => Boolean(p && (p.tedarikciPartiNo || p.dokumNo));
// Hata iletisi ya da null (geçer).
export function partiDenetimi(tur: MalzemeTuru, kaynak: GirisKaynagi, verilen: { parti?: PartiBilgisi | null | undefined; partiId?: number | undefined }): string | null {
  const g = partiGereksinimi(tur, kaynak);
  const var_ = partiDolu(verilen.parti) || verilen.partiId !== undefined;
  const sadeceSertifika = !partiDolu(verilen.parti) && Boolean(verilen.parti?.sertifikaNo) && verilen.partiId === undefined;
  if (sadeceSertifika && g !== 'lot') return 'Sertifika no tek başına parti açmaz; tedarikçi parti no ya da döküm no girin.';
  if (g === 'yok' && (var_ || sadeceSertifika)) return 'Demirbaş parti almaz.';
  return null;
}

// ---- Taşıma: ilk giriş ikisinin eskisi (DEP-09) ------------------------------------------------------------------------
export const ilkGirisBirlesik = (a: string, b: string): string => (Date.parse(a) <= Date.parse(b) ? a : b);

// ---- Ambalaj adedi miktarla orantılı azalır, kesir yukarı yuvarlanır (DEP-27) ----------------------------------------
export function kalanAmbalajAdedi(adet: number | null, eskiMiktar: string, yeniMiktar: string): number | null {
  if (adet === null) return null;
  const eski = binde(eskiMiktar);
  const yeni = binde(yeniMiktar);
  if (eski <= 0n || yeni <= 0n) return null;
  if (yeni >= eski) return adet;
  const pay = BigInt(adet) * yeni;
  return Number((pay + eski - 1n) / eski);
}

// ---- Kritik durum (DEP-28): tanımsızsa sayı uydurulmaz ---------------------------------------------------------------
export type StokDurumu = 'yeterli' | 'kritik' | 'eksi' | 'tanimsiz';
export function stokDurumu(toplam: string, kritikSeviye: string | null): StokDurumu {
  if (binde(toplam) < 0n) return 'eksi';
  if (kritikSeviye === null) return 'tanimsiz';
  return binde(toplam) <= binde(kritikSeviye) ? 'kritik' : 'yeterli';
}

// ---- Sayım bekleyen göz (DEP-15): süre tanımlı değilse kural çalışmaz -------------------------------------------------
const GUN_MS = 86_400_000;
export function sayimBekliyorMu(sonSayim: string | null, simdi: string, sureGun: number | null): boolean | null {
  if (sureGun === null) return null;
  if (sonSayim === null) return true;
  return Date.parse(simdi) - Date.parse(sonSayim) > sureGun * GUN_MS;
}

// ---- Sayım farkı (DEP-16) ----------------------------------------------------------------------------------------------
export type SayimFarki = { tur: 'yok' } | { tur: 'sayim_fazla' | 'sayim_eksik'; miktar: string };
// STK-3 a: kısmi sayım serbesttir, ama göz yalnız içindeki her dolu bakiye satırı (malzeme, parti, statü, kalite) sayılınca "sayıldı" olur;
// sayılmayan satır kalırsa göz sayım vadesinde kalır.
type SayilanSatir = { malzemeId: number; partiId: number | null; statuId?: number | null; kaliteDurumu?: KaliteDurumu };
export function gozTamSayildiMi(bakiyeler: readonly (SayilanSatir & { miktar: string })[], sayilanlar: readonly SayilanSatir[]): boolean {
  const anahtar = (x: SayilanSatir) => `${x.malzemeId}:${x.partiId ?? ''}:${x.statuId ?? ''}:${x.kaliteDurumu ?? 'serbest'}`;
  const sayilan = new Set(sayilanlar.map(anahtar));
  return bakiyeler.every((b) => binde(b.miktar) === 0n || sayilan.has(anahtar(b)));
}
export function sayimFarki(sistem: string, sayilan: string): SayimFarki {
  const fark = binde(sayilan) - binde(sistem);
  if (fark === 0n) return { tur: 'yok' };
  return fark > 0n ? { tur: 'sayim_fazla', miktar: bindenMetin(fark) } : { tur: 'sayim_eksik', miktar: bindenMetin(-fark) };
}
// 5003: statüyü ve kaliteyi bilmeyen eski sayımın fazlası, gözdeki başka durumdaki parça olabilir.
export const SAYIM_FAZLASI_ONAY_ENGELI = 'Sayılan fazla, gözdeki işlem görmüş ya da kalite kararı bekleyen parça olabilir; onaylanırsa aynı parça stoğa ikinci kez yazılır. Farkı reddedip gözü yeniden saydırın.';
// 1279 a: farkın sistem miktarına oranı deponun eşiğini (yüzde, iki ondalık) aşarsa fark onaya gider. Sistemde artı stok yoksa oran
// tanımsızdır: her fark onaya gider. Eşik 0 her farkı onaya gönderir; eşiğe eşit fark onaysız yazılır. `herFark` (4815) eşiğe baktırmaz.
export function sayimOnayaGiderMi(sistem: string, sayilan: string, esikYuzde: string, herFark = false): boolean {
  const s = binde(sistem);
  const fark = binde(sayilan) - s;
  if (fark === 0n) return false;
  if (herFark || s <= 0n) return true;
  const esikOnBinde = binde(esikYuzde) / 10n;
  return (fark < 0n ? -fark : fark) * 10000n > esikOnBinde * s;
}
// 4815 (karar a): eşiği değiştirebilen kişi kendi sayımını eşikten geçiremez. Dört göz açıkken sayım onay yetkisi olanın kendi farkı,
// büyüklüğüne bakılmadan ikinci yetkiliyi bekler.
export const kendiSayimiOnayaGiderMi = (dortGoz: boolean, onayYetkisi: boolean): boolean => dortGoz && onayYetkisi;
// İkinci yetkili kuralı `stok.sayim-dort-goz` ayarına bağlıdır (4745): açıkken bekleyen farkı yalnız sayandan başka kişi onaylar ya da
// reddeder, kapalıyken sayan da karar verir (yetki ucun işlemindedir).
export function sayimKarariEngeli(f: { durum: string; sayanKisiId: number }, kisiId: number, dortGoz: boolean): string | null {
  if (f.durum !== 'bekliyor') return 'Bu sayım farkı karara bağlanmış.';
  if (dortGoz && f.sayanKisiId === kisiId) return 'Sayımı yapan kişi kendi farkını onaylayamaz; ikinci yetkili onaylar.';
  return null;
}

// ---- Geri alma (DEP-17, DEP-18, DEP-19, DEP-53) -------------------------------------------------------------------------
// elleAkis: Stok Merkezi'nden elle geri almada hareketi yazan akış (1388 a); akışın kendi geri alması ve elle hareket null verir.
export interface GeriAlinacak { tur: string; geriAlindi: boolean; malKabulSatiriMi: boolean; disCagriMi: boolean; elleAkis?: string | null }
const AKIS_ADI: Readonly<Record<string, string>> = {
  terminal: 'üretim terminali', fason: 'fason', sevk: 'sevkiyat', kalite: 'Kalite Merkezi', cnc: 'CNC kurulum', emir: 'üretim emri',
};
// 4748: emrin eksisini kapatan hareketin notu. Fason dönüşünü lotuna kavuşturan hareket dönüşün önekini taşır ama yeni bir dönüş değildir.
export const EKSI_KAPANDI = 'eksiyi kapattı';
const HAREKET_NOTU_SINIRI = 200;
const eksiKapanisiIsareti = (teslimNo: string | null): string => `${teslimNo === null ? 'İlerleyen parça' : `Teslim ${teslimNo}`} ${EKSI_KAPANDI}`;
export const eksiKapanisiNotu = (teslimNo: string | null, aciklama: string | null): string =>
  [eksiKapanisiIsareti(teslimNo), aciklama].filter((x) => x !== null).join(' · ').slice(0, HAREKET_NOTU_SINIRI);
// Çıkışın kendi açıklaması başta kalır: hurda düzeltmesi geri alacağı çıkışı onun başından tanır. Sığmazsa açıklama kısalır, işaret kesilmez:
// hareket eksi kapanışı olduğu işaretinden tanınır (5007).
export function eksiKapanisiCikisNotu(teslimNo: string | null, aciklama: string | null): string {
  const isaret = eksiKapanisiIsareti(teslimNo);
  return aciklama === null ? isaret : `${aciklama.slice(0, HAREKET_NOTU_SINIRI - isaret.length - 3)} · ${isaret}`;
}
// İşaret notun başında ya da sonundadır; kişinin kendi açıklamasında geçen söz sayılmaz.
const KAPANIS_NOTU = new RegExp(`^(İlerleyen parça|Teslim \\S+) ${EKSI_KAPANDI}( · |$)|(^| · )(İlerleyen parça|Teslim \\S+) ${EKSI_KAPANDI}$`, 'u');
export const eksiKapanisiMi = (aciklama: string | null): boolean => aciklama !== null && KAPANIS_NOTU.test(aciklama);
// Kapanışı yazan teslimin numarası; ilerleyen parçanın kapanışında teslim yoktur.
export function kapatanTeslimNo(aciklama: string | null): string | null {
  const m = aciklama === null ? null : KAPANIS_NOTU.exec(aciklama);
  return /^Teslim (\S+)$/u.exec(m?.[1] ?? m?.[4] ?? '')?.[1] ?? null;
}

// 5007: sayılmış parçanın teslimi, sayım düşmeden geri alınmaz. eksik: teslim miktarından, o yerde aynı lot ve hâlde duran ve işin olan kısım düşülür.
// oteki: lotsuz satırda öteki işlerin eksisi, duran parçayı gizler. emirsiz: hiçbir işe bağlı olmayan duran parça; iş onu harcadıysa kendi
// parçası yerindedir, eksiği o örter. Öteki işin parçası örtmez. net null: teslim işsizdir, yalnız duran parçaya bakılır.
export function teslimdenEksilen(a: { miktar: bigint; bakiye: bigint; oteki: bigint; net: bigint | null; emirsiz: bigint }): bigint {
  const duran = a.bakiye + a.oteki;
  const payi = a.net === null ? duran : a.net + (a.emirsiz > 0n ? a.emirsiz : 0n);
  const isin = duran < payi ? duran : payi;
  const eksik = a.miktar - (isin > 0n ? isin : 0n);
  return eksik > 0n ? eksik : 0n;
}
// Sayımın düşürüleceği yol (uretim-emirleri `sayimDusmeYolu`) ve onu yapabilen roller.
export interface SayimDusmesi { emirNo: string; opNo: number; dusurulecekOplar: readonly number[]; yer: 'terminal' | 'akis' | 'kalite' | 'smartes' | 'gecmis'; kapanisKilitli: boolean; roller: readonly string[] }
const ustenAsagi = (oplar: readonly number[]): string => (oplar.length === 1 ? `OP ${String(oplar[0])}` : `önce ${oplar.map((n) => `OP ${String(n)}`).join(', sonra ')}`);
function dusurmeYolu(y: SayimDusmesi): string {
  const kimler = y.roller.length === 0 ? '' : ` (yapabilenler: ${y.roller.join(', ')})`;
  const kapanis = y.kapanisKilitli ? 'Önce işin kapanışı açılmalı. ' : '';
  if (y.yer === 'kalite') return `${kapanis}Sayım hatalı parça kararıyla yazıldı; önce Kalite Merkezi'nde düzeltilir`;
  if (y.yer === 'smartes') return `${kapanis}Önce ${ustenAsagi(y.dusurulecekOplar).replace(/^önce /, '')} sayımı SmartES'te düşürülür`;
  if (y.yer === 'gecmis') return `${kapanis}Sayım geçmiş girişle yazıldı; önce o giriş geri alınır`;
  if (y.yer === 'terminal') return `${kapanis}Önce sayımı düşürün: terminalden ya da Üretim akışında "Düzelt" ile${kimler}`;
  return `${kapanis}Üretim akışında "Düzelt" ile ${ustenAsagi(y.dusurulecekOplar)} sayımını düşürün${kimler}`;
}
// 5280: alınmadan sayılan parça, teslim alınırken sayıldığı yere lotuyla döner; gittiği yerde hiç durmadığı için teslim, sayım düşse de bütün
// miktarıyla geri alınmaz.
export interface SayildigiYereDonen { yer: string; miktar: string }
const birimli = (miktar: string, parca: boolean, birim: string | null): string => (parca ? `${miktar} parçası` : [miktar, birim].filter((x) => x !== null).join(' '));
const donenMetni = (g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null }): string =>
  `${g.donenler.map((d) => `${birimli(d.miktar, g.parca, g.birim)} (${d.yer})`).join(', ')} alınmadan sayıldığı için sayıldığı yere döndü`;
export const donenTeslimEngeli = (g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null; kalanVar: boolean }): string =>
  `Bu teslim${g.parca ? 'in' : 'den'} ${donenMetni(g)}. ${g.kalanVar ? 'Teslim geri alınmaz; kalanı yeni teslimle gönderin.' : 'Geri alınacak bir şey kalmadı.'}`;
export function sayilmisTeslimEngeli(g: { miktar: string; parca: boolean; birim: string | null; yol: SayimDusmesi | null; donenler?: readonly SayildigiYereDonen[] }): string {
  const ne = `Bu teslim${g.parca ? 'in' : 'den'} ${birimli(g.miktar, g.parca, g.birim)}`;
  if (g.yol === null) return `${ne} bu yerde aynı lotla durmuyor; önce sonraki hareketi geri alın.`;
  const bas = `${ne} ${g.yol.emirNo} OP ${String(g.yol.opNo)} sayımında. ${dusurmeYolu(g.yol)}`;
  return g.donenler === undefined || g.donenler.length === 0 ? `${bas}, sonra teslimi geri alın.` : `${bas}. ${donenMetni({ ...g, donenler: g.donenler })}: sayım düşünce kalanı yeni teslimle gönderin.`;
}
export const ELLE_CIKIS_DURUYOR = 'Bu taşıma, elle yazılan çıkışın lotunu yerine getirdi; önce o çıkışı geri alın.';
const KAPANIS_GERI_ALINMAZ = 'Bu hareketi eksi kapatma yazdı, geri alınmaz ve düzeltilmez.';
export const donenKapanisEngeli = (teslimNo: string, g: { donenler: readonly SayildigiYereDonen[]; parca: boolean; birim: string | null }): string =>
  `${KAPANIS_GERI_ALINMAZ} Teslim ${teslimNo}: ${donenMetni(g)}. Sayım yanlışsa sayımı düzeltin; teslim yanlışsa kalanı yeni teslimle gönderin.`;
// teslimli: kapanış teslim alınınca yazılmıştır; ilerleyen parçanın kapanışında geri alınacak teslim yoktur.
export function eksiKapanisiEngeli(aciklama: string | null, yol: SayimDusmesi | null): string {
  if (yol === null) return `${KAPANIS_GERI_ALINMAZ} Sayım yanlışsa sayımı düzeltin.`;
  const teslimli = aciklama !== null && !aciklama.includes(eksiKapanisiIsareti(null));
  return `${KAPANIS_GERI_ALINMAZ} ${yol.emirNo} OP ${String(yol.opNo)} sayımı yanlışsa: ${dusurmeYolu(yol)}${teslimli ? ', sonra teslimi geri alın' : ''}.`;
}
export function geriAlmaEngeli(h: GeriAlinacak): string | null {
  if (h.tur === 'geri_alma') return 'Geri alma hareketi geri alınmaz.';
  if (h.geriAlindi) return 'Bu hareket zaten geri alındı.';
  if (h.malKabulSatiriMi) return 'Mal kabul hareketi tek başına geri alınmaz; belgeyi düzeltin.';
  if (h.disCagriMi) return 'Otomatik hareket yalnız onu yazan çağrıyla geri alınır.';
  if (h.elleAkis != null) return `Bu hareketi ${AKIS_ADI[h.elleAkis] ?? h.elleAkis} akışı yazdı; Stok Merkezi'nden geri alınmaz, yalnız o akış geri alır.`;
  return null;
}
// Kalite durumunu yalnız Kalite Merkezi yazar (229 a): kaliteyi değiştiren hareket onun kararıdır, stok geri almasıyla çevrilmez (denetim #16).
export function kaliteKarariHareketiMi(h: { kaynakKaliteDurumu: KaliteDurumu | null; hedefKaliteDurumu: KaliteDurumu | null }): boolean {
  return h.kaynakKaliteDurumu !== null && h.hedefKaliteDurumu !== null && h.kaynakKaliteDurumu !== h.hedefKaliteDurumu;
}
// Ürün sevkinin hareket açıklaması (235 a); iş kimliği açıklamadan okunur.
export const URUN_SEVKI = 'Ürün sevki · iş ';
export const sevkAciklamasi = (isId: number, emirNo: string, adim: 'yola' | 'teslim'): string =>
  `${URUN_SEVKI}${String(isId)} · emir ${emirNo} · ${adim === 'yola' ? 'yola çıktı' : 'teslim edildi'}`;
const SEVK_TESLIMI = /^Ürün sevki · iş (\d+) · emir .+ · teslim edildi(?: · red parça)?$/;
// Hareket bir ürün sevkinin teslim çıkışıysa işin kimliği; değilse null.
export function sevkTeslimIsi(h: { tur: string; cikisNedeni: string | null; aciklama: string | null }): number | null {
  if (h.tur !== 'cikis' || h.cikisNedeni !== 'sevk' || h.aciklama === null) return null;
  const m = SEVK_TESLIMI.exec(h.aciklama);
  return m ? Number(m[1]) : null;
}
// Soru 186 a: faturalı sevkin stok çıkışı geri alınmaz; önce fatura iptal edilir ya da tamamı iade edilir (numaralar finanstan gelir).
export const faturaliSevkEngeli = (faturaNolari: readonly string[]): string | null =>
  (faturaNolari.length === 0 ? null : `Sevk faturalandı (${faturaNolari.join(', ')}); stok çıkışı geri alınmaz. Önce faturayı iptal edin ya da iade kesin.`);
// Geri almanın yönü: kaynak ve hedef yer değiştirir.
export function tersYon(kaynak: number | null, hedef: number | null): { kaynak: number | null; hedef: number | null } {
  return { kaynak: hedef, hedef: kaynak };
}

// ---- Logo irsaliye eşleşmesi (DEP-39) ------------------------------------------------------------------------------------
export type LogoEslesme = 'irsaliye_bekleniyor' | 'eslesti' | 'fark_var';
export function logoEslesmeDurumu(sayilan: string, irsaliyeMiktari: string | null): LogoEslesme {
  if (irsaliyeMiktari === null) return 'irsaliye_bekleniyor';
  return binde(sayilan) === binde(irsaliyeMiktari) ? 'eslesti' : 'fark_var';
}

// ---- Logo'ya giden hareket ve ambar (DEP-50, DEP-51) ----------------------------------------------------------------------
export const logoyaGiderMi = (h: { tur: string; cikisNedeni: string | null; girisKaynagi: string | null }): boolean =>
  (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf') || (h.tur === 'giris' && h.girisKaynagi === 'uretim');
export type AmbarCozumu = { tur: 'tamam'; ambarNo: number } | { tur: 'karsilik-yok' };
export const logoAmbari = (depoAmbarNo: number | null): AmbarCozumu => (depoAmbarNo === null ? { tur: 'karsilik-yok' } : { tur: 'tamam', ambarNo: depoAmbarNo });

// ---- Mal kabul göz önerisi (DEP-34) -----------------------------------------------------------------------------------------
export interface GozAdayi { konumId: number; kod: string; katNo: number | null; bos: boolean; buMalzemeVar: boolean }
// Önce malzemenin bulunduğu göz, sonra boş göz (kolay erişilen kat: 2, 1, 3, 4...); ikisi de yoksa null ("veri yetersiz").
export function malKabulGozOnerisi(adaylar: readonly GozAdayi[]): GozAdayi | null {
  const var_ = adaylar.find((a) => a.buMalzemeVar);
  if (var_) return var_;
  const katPuani = (k: number | null): number => (k === 2 ? 0 : k === 1 ? 1 : k ?? 99);
  const bos = adaylar.filter((a) => a.bos).sort((a, b) => katPuani(a.katNo) - katPuani(b.katNo) || a.kod.localeCompare(b.kod));
  return bos[0] ?? null;
}

// ---- Mal kabul düzeltmesi (DEP-53) ----------------------------------------------------------------------------------------
// Belge değişmez: düzeltme yeni belgedir ve eski belgenin bütün satırlarını aynı işlemde ters çevirir. Bir belge bir kez
// düzeltilir; düzeltme belgesi de ayrıca düzeltilebilir (zincir). Eski satırların Logo durumu değişmez.
export function duzeltmeEngeli(b: { duzeltildi: boolean }): string | null {
  return b.duzeltildi ? 'Bu belge zaten düzeltildi; son düzeltme belgesini düzeltin.' : null;
}

// Belgenin düzeltilemediği durumlar, düzeltmenin denetlediği sırayla. Başlangıç stoğu (3129) satır satır düzeltilmez, bütün geri alınır. Fason
// işinden dönen satırın stoğu emir adımıyla yazılmıştır (statü çevirme, sarf, çıktı); tek hareketle geri alınamaz.
export function duzeltmeEngelleri(b: { duzeltildi: boolean; tur: string; emirAdimi: boolean; gkk: readonly { miktar: string; bekleyen: string }[] }): string | null {
  const engel = duzeltmeEngeli(b);
  if (engel) return engel;
  if (b.tur === 'baslangic') return 'Başlangıç stoğu belgesi düzeltilmez; belge ayrıntısından bütün olarak geri alın.';
  if (b.emirAdimi) return 'Bu belgede fason işinden dönen parça var; düzeltme onu geri alamaz. Farkı Stok Merkezi\'nde hareketle düzeltin.';
  return girisKontroluDuzeltmeEngeli(b.gkk);
}

// 4477 (kullanıcı 14.12 a): kartın GKK ayarı satın almada ve siparişsiz "diğer" girişte geçerlidir; açılış ve fason dönüşü kendi yolundadır.
// 4892 (kullanıcı 23.12 a): müşteriden dönen parçanın durumu bilinmez; iade kartın ayarına bakmadan giriş kontrolünden geçer.
export const GKK_ISTEYEN_GIRIS_TURLERI: readonly string[] = ['satin_alma', 'diger'];
export const girisKontrolundenGecer = (tur: string, kartGkk: boolean): boolean => tur === 'iade' || (kartGkk && GKK_ISTEYEN_GIRIS_TURLERI.includes(tur));
// İade her zaman yeni lot açar: var olan lota eklenseydi kalite kararı o lotun depodaki parçasına da uygulanırdı. Demirbaş lot almaz.
export function iadeSatiriEngeli(tur: string, s: { malzemeTuru: string; partiSecili: boolean }): { ileti: string; alan: 'malzemeId' | 'partiId' } | null {
  if (tur !== 'iade') return null;
  if (partiGereksinimi(s.malzemeTuru as MalzemeTuru, 'mal_kabul') === 'yok') return { ileti: 'Demirbaş müşteri iadesiyle alınmaz; "Diğer" türünü seçin.', alan: 'malzemeId' };
  if (s.partiSecili) return { ileti: 'Müşteri iadesi kendi lotuyla girer; var olan lot seçilmez.', alan: 'partiId' };
  return null;
}

// Sipariş bağı (SH1 a): yalnız satın alma kabulünün satırı siparişe bağlanır; teslim bilgisini satın alma bu bağla tutar.
// Kalanı aşan miktar reddedilmez: önce onay sorulur (4820, kabul-asimi-kurallar), sonra depo saydığını yazar, fazlası siparişte "fazla teslim" görünür.
// Soru 104 a: satın alma kabulü her satırda sipariş satırıyla yazılır, yoksa mal stoğa girer ama siparişte teslim görünmez.
// 4560 D3 (tur 2 a): fason işinden dönüş sipariş satırı olmadan da yazılır; satır "Sipariş bağı bekliyor" kalır, bağ Mal kabul'de sonradan kurulur.
// emirsizDonus (4731): firmada bekleyen emirsiz gönderimin dönüşü; siparişe bağlanmamış gönderimin dönüşü de siparişsiz yazılır.
export function siparisBagiEngeli(tur: string, siparisSatirId: number | null, fasonIsi = false, emirsizDonus = false): string | null {
  if (siparisSatirId !== null && tur !== 'satin_alma') return 'Sipariş satırı yalnız satın alma kabulünde seçilir.';
  if (fasonIsi && tur !== 'satin_alma') return 'Fason işinden dönüş yalnız satın alma kabulünde yazılır.';
  if (siparisSatirId === null && tur === 'satin_alma' && !fasonIsi && !emirsizDonus) return 'Satın alma kabulü sipariş satırıyla yapılır; siparişi olmayan malı "diğer" türüyle ve açıklamayla alın.';
  return null;
}
// Mal kabul satırının türü (K-080 c, DEP-58): sipariş satırı hizmet kartınınsa satır fasondan dönüştür (kartı dönen malzeme,
// giden fason konumundan düşer) ya da satırın kartı da hizmetse saf hizmettir (stok yazmaz, yalnız teslim). Fason bilgisi
// yalnız hizmet siparişinde anlamlıdır; saf hizmette konum ve parti yoktur.
export type MalKabulSatirTuru = 'stok' | 'fason' | 'hizmet';
export interface MalKabulSatirBilgisi {
  malzemeTuru: string; siparisMalzemeTuru: string | null; siparisVar: boolean; fasonVar: boolean; konumVar: boolean; partiVar: boolean;
  // Satır bir fason işinden dönüş (fasonIsi); siparişsiz olabilir (4560 D3).
  fasonIsiVar?: boolean;
  // Satır emirsiz fason gönderiminin dönüşü; o da siparişsiz olabilir (4731).
  emirsizDonusVar?: boolean;
}
export function malKabulSatirTuru(b: MalKabulSatirBilgisi): { tur: MalKabulSatirTuru } | { hata: string; alan: 'malzemeId' | 'siparisSatirId' | 'fason' } {
  if (!stoklanirMi(b.malzemeTuru)) {
    if (!b.siparisVar) return { hata: 'Hizmet stoklanmaz; hizmet satırı yalnız hizmet sipariş satırıyla teslim alınır.', alan: 'siparisSatirId' };
    if (b.fasonVar) return { hata: 'Fason dönüşünde satırın kartı dönen malzemedir, hizmet kartı değil.', alan: 'malzemeId' };
    if (b.konumVar || b.partiVar) return { hata: 'Malzemesiz hizmet stoğa girmez; konum ve parti girilmez.', alan: 'malzemeId' };
    return { tur: 'hizmet' };
  }
  if (b.siparisMalzemeTuru !== null && !stoklanirMi(b.siparisMalzemeTuru)) {
    return b.fasonVar ? { tur: 'fason' } : { hata: 'Hizmet siparişinde malzeme döndüyse giden malzemeyi ve fason konumunu seçin; dönmediyse satırın kartı hizmet kartıdır.', alan: 'fason' };
  }
  if ((b.fasonIsiVar === true || b.emirsizDonusVar === true) && !b.siparisVar) return { tur: 'fason' };
  if (b.fasonVar) return { hata: 'Fason dönüşü yalnız hizmet sipariş satırıyla yazılır.', alan: 'fason' };
  return { tur: 'stok' };
}

// 3712: fasondan dönen kart siparişin işlediği parçadan farklıysa depocunun onayı gerekir. Parça bağı yoksa ya da kart eşleşiyorsa
// denetim yoktur. Düzeltmede eski belgenin aynı sipariş satırında zaten kabul edilmiş kart yeniden onay istemez: onay (ya da
// 3712 öncesi kabul) bir kez verildi ve ekran düzeltmede onayı geri getirmez.
export function farkliKartOnayiGerekir(b: { siparisinParcasi: number | null; donenKart: number; onay: boolean; oncedenKabulEdildi: boolean }): boolean {
  return b.siparisinParcasi !== null && b.siparisinParcasi !== b.donenKart && !b.onay && !b.oncedenKabulEdildi;
}

// Teslim, satın almada sipariş satırının kartına düşer: başka kartın satırına bağlanan kabul, stokta bir kartı artırıp
// satın almada başka kartın siparişini kapatırdı. Kartsız (katalogsuz) kalemin karşılaştıracak kartı yoktur.
export function siparisMalzemeEngeli(malzemeId: number, siparisMalzemeNo: number | null): string | null {
  return siparisMalzemeNo !== null && siparisMalzemeNo !== malzemeId ? 'Sipariş satırı başka bir malzeme kartına ait; bu kartın sipariş satırını seçin.' : null;
}

// ---- Toplama rotası (DEP-42): önce rafsız konumlar (kabul, zemin), sonra raf kodu sırası; koridorda yılan düzeni
// (sıradaki her ikinci rafta bölmeler geriye), göz içinde kat yukarı.
export interface RotaDurak { konumKod: string; rafKod: string | null; bolmeNo: number | null; katNo: number | null }
export function rotaSirala<T extends RotaDurak>(duraklar: readonly T[]): T[] {
  const raflar = [...new Set(duraklar.flatMap((d) => (d.rafKod === null ? [] : [d.rafKod])))].sort((a, b) => a.localeCompare(b, 'tr'));
  const yon = (raf: string): number => (raflar.indexOf(raf) % 2 === 0 ? 1 : -1);
  return [...duraklar].sort((a, b) => {
    if ((a.rafKod === null) !== (b.rafKod === null)) return a.rafKod === null ? -1 : 1;
    if (a.rafKod === null || b.rafKod === null) return a.konumKod.localeCompare(b.konumKod, 'tr');
    if (a.rafKod !== b.rafKod) return raflar.indexOf(a.rafKod) - raflar.indexOf(b.rafKod);
    const db = ((a.bolmeNo ?? 0) - (b.bolmeNo ?? 0)) * yon(a.rafKod);
    return db !== 0 ? db : (a.katNo ?? 0) - (b.katNo ?? 0);
  });
}

// ---- Parti etiketi (ekranda) --------------------------------------------------------------------------------------------
// Lot numarası önce gelir (#1018); tedarikçi parti, döküm no ya da emir yanında okunur.
// Emir numarası bilinmiyorsa kimlik gösterilir (numara uydurulmaz).
// 4600: Yapılanlar hazır görünümlerinin kapsadığı işler. Başlangıç stoğu mal kabul belgesidir; iade sevk alanından çıkar; terminal, sarf,
// üretimden giriş ve fason istasyonla depo arasındaki malzeme akışıdır.
export const YAPILAN_GORUNUM_ISLERI: Readonly<Record<YapilanGorunumu, readonly YapilanIs[]>> = {
  mal_kabul: ['mal_kabul', 'baslangic'], sevk: ['sevk', 'iade'], transfer: ['transfer'], akis: ['akis', 'sarf', 'uretim', 'fason'], sayim: ['sayim'],
};
export function partiEtiketi(p: { lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; uretimEmriId: number | null } | null, emirNo: string | null = null): string | null {
  if (!p) return null;
  const kaynak = p.uretimEmriId !== null ? [emirNo !== null ? `Emir ${emirNo}` : `Emir #${p.uretimEmriId}`] : [p.tedarikciPartiNo, p.dokumNo ? `döküm ${p.dokumNo}` : null];
  return [p.lotNo, ...kaynak].filter(Boolean).join(' · ') || null;
}

// ---- Statülü stok (#1108, STK-S1, STK-S4) -----------------------------------------------------------------------------------
// Statü yalnız hareketle değişir: değişim aynı statüye olmaz, statüdeki mevcuttan fazlası taşınmaz (statülü stok eksiye düşmez).
export function statuDegisimiEngeli(kaynakStatuId: number | null, hedefStatuId: number | null, mevcut: string, miktar: string): string | null {
  if (kaynakStatuId === hedefStatuId) return 'Kaynak ve hedef statü aynı.';
  if (binde(mevcut) < binde(miktar)) return `Statüde yeterli stok yok. Mevcut: ${bindenMetin(binde(mevcut))}.`;
  return null;
}
// Toplam stoğun statü kırılımı: önce serbest, sonra statü kimliği sırası. Bekleme süresi statüye girişten sayılır: satırın
// ilk girişi o statüdeki en eski giriştir (statü değişiminde yeni satır değişim anıyla açılır).
export function statuKirilimi(b: readonly { statuId: number | null; miktar: string; ilkGiris: string }[]): { statuId: number | null; miktar: string; ilkGiris: string }[] {
  const t = new Map<number | null, { miktar: bigint; ilkGiris: string }>();
  for (const x of b) {
    const o = t.get(x.statuId);
    t.set(x.statuId, { miktar: (o?.miktar ?? 0n) + binde(x.miktar), ilkGiris: o && Date.parse(o.ilkGiris) <= Date.parse(x.ilkGiris) ? o.ilkGiris : x.ilkGiris });
  }
  return [...t].filter(([, v]) => v.miktar !== 0n).sort(([a], [c]) => (a ?? 0) - (c ?? 0)).map(([statuId, v]) => ({ statuId, miktar: bindenMetin(v.miktar), ilkGiris: v.ilkGiris }));
}
// Statü Reçete ve Rota'nın rota tanımından gelir (recete_rota_statu); stok yalnız kimliğini tutar. Statü kartına malzeme numarası
// metniyle bağlıdır (yabancı anahtar yok): kart kodu büyük harfe çevrilip karşılaştırılır, malzemeler de kodu böyle arar.
export interface StatuOzeti { id: number; malzemeNo: string; ad: string; urunKodu: string | null }
const statuKodu = (kod: string): string => kod.trim().toLocaleUpperCase('tr-TR');
// Statü tek bir kartın OP durumudur; başka kartın statüsüne geçilmez (statuKodu kuralıyla). Listede olmayan statüyü yabancı anahtar reddeder.
export function statuKartEngeli(statuKarti: string | undefined, kartKodu: string | null): string | null {
  if (statuKarti === undefined || (kartKodu !== null && statuKodu(statuKarti) === statuKodu(kartKodu))) return null;
  return `Bu statü ${statuKarti} kartına ait; bu karta verilemez.`;
}
// Metnin statü adında, statünün malzeme kodunda ya da mamül kodunda geçtiği statüler ("OP 10" gibi).
export function statuAramasi(statuler: readonly StatuOzeti[], metin: string): number[] {
  const m = metin.trim().toLocaleLowerCase('tr-TR');
  if (m === '') return [];
  return statuler.filter((s) => [s.ad, s.malzemeNo, s.urunKodu ?? ''].some((x) => x.toLocaleLowerCase('tr-TR').includes(m))).map((s) => s.id);
}
// Statülerin bağlı olduğu kart kodları, tekrarsız.
export const statuKodlari = (statuler: readonly StatuOzeti[]): string[] => [...new Set(statuler.map((s) => statuKodu(s.malzemeNo)).filter((k) => k !== ''))];
// Kartın tanımlı ama stoğu olmayan statüleri, kimlik sırasıyla (ayrıntıda salt okunur "tanımlı, stok yok" satırı).
export function stoksuzStatuler(statuler: readonly StatuOzeti[], kartKodu: string, kirilim: readonly { statuId: number | null }[]): { statuId: number }[] {
  const kod = statuKodu(kartKodu);
  const stoklu = new Set(kirilim.flatMap((k) => (k.statuId === null ? [] : [k.statuId])));
  return statuler.filter((s) => statuKodu(s.malzemeNo) === kod && !stoklu.has(s.id)).map((s) => s.id).sort((a, b) => a - b).map((statuId) => ({ statuId }));
}

// ---- Stok değeri (kullanıcı kararı 12.10.2026, #544: ağırlıklı ortalama alış fiyatı) ------------------------------------------
// Değer = her kartın pozitif toplamı x birim fiyat (TRY; servis ağırlıklı ortalama alış fiyatını verir). Fiyatı (ya da TRY karşılığı) olmayan stoklu kart değere katılmaz,
// sayılır; hiç fiyatlı kart yoksa değer null (sıfır uydurulmaz). Hesap tam sayıyla: miktar binde, fiyat on binde, sonuç kuruşa yarım yukarı.
const FIYAT = /^(\d+)(?:\.(\d+))?$/;
export function onBinde(fiyat: string): bigint {
  const p = FIYAT.exec(fiyat.trim());
  if (!p) throw new Error(`Fiyat biçimi geçersiz: ${fiyat}`);
  const ondalik = (p[2] ?? '').padEnd(5, '0');
  const kesik = BigInt(p[1]!) * 10000n + BigInt(ondalik.slice(0, 4));
  return Number(ondalik[4]) >= 5 ? kesik + 1n : kesik;
}
export function stokDegeri(toplamlar: readonly { malzemeId: number; toplam: string }[], tryFiyat: ReadonlyMap<number, string | null>): { deger: string | null; fiyatsizKart: number } {
  let toplam = 0n, fiyatli = 0, fiyatsizKart = 0;
  for (const t of toplamlar) {
    const m = binde(t.toplam);
    if (m <= 0n) continue;
    const f = tryFiyat.get(t.malzemeId) ?? null;
    if (f === null) { fiyatsizKart += 1; continue; }
    fiyatli += 1;
    toplam += m * onBinde(f);
  }
  if (fiyatli === 0) return { deger: null, fiyatsizKart };
  const kurus = (toplam + 50000n) / 100000n;
  return { deger: `${kurus / 100n}.${(kurus % 100n).toString().padStart(2, '0')}`, fiyatsizKart };
}


// ---- Emirsiz stok çıkışı (2623 a, 2594 b) --------------------------------------------------------------------------------------
// Emre bağlı olmayan, genel kullanıma giden çıkışlar ve sayım eksiği (2709 c) genel giderin "diğer" bileşenine girer. Sevk (satış)
// ve tedarikçiye iade tüketim değildir; üretime sarf hep emirlidir. Sayım eksiği aynı ayın sayım fazlasıyla netleşmez.
export const EMIRSIZ_CIKIS_NEDENLERI = ['diger', 'numune', 'fire'] as const;
// Tutar = her çıkışın miktarı x çıkış anındaki son alış fiyatı (TRY), kuruşa yarım yukarı. 2710 b: fiyatı bilinmeyen çıkış toplama
// girmez, sayısı ayrı döner; sıfır fiyat uydurulmaz. Çıkış yoksa tutar sıfırdır.
export function emirsizCikisTutari(cikislar: readonly { miktar: string; fiyat: string | null }[]): { tutar: string; fiyatsizCikis: number } {
  let toplam = 0n, fiyatsizCikis = 0;
  for (const c of cikislar) {
    if (c.fiyat === null) { fiyatsizCikis += 1; continue; }
    toplam += binde(c.miktar) * onBinde(c.fiyat);
  }
  const kurus = (toplam + 50000n) / 100000n;
  return { tutar: `${kurus / 100n}.${(kurus % 100n).toString().padStart(2, '0')}`, fiyatsizCikis };
}

// ---- Alış fiyatı ile değerleme (1382 d) ----------------------------------------------------------------------------------------
// Mal kabuller zaman sırasıyla işlenir; her kesimde (o andan önceki olaylar; null bütün geçmiş) kart başına iki fiyat çıkar:
// - Hareketli ortalama: mal kabulde (eldeki x ortalama + miktar x fiyat) / (eldeki + miktar). Eldeki, hareketten önceki stoktur;
//   eksiyse sıfır sayılır. Çıkış ortalamayı değiştirmez. Ortalama yokken (ilk fiyatlı kabul) eldeki her şey o fiyatla sayılır.
//   Geri alınan mal kabul kendi fiyatıyla çıkar: (eldeki x ortalama - miktar x fiyat) / (eldeki - miktar); kalan sıfırsa ya da
//   sonuç eksiye düşerse ortalama değişmez.
// - Son alış: geri alınmamış en son fiyatlı mal kabulün fiyatı.
// Fiyatı olmayan mal kabul (TRY karşılığı yok) fiyatı değiştirmez. Fiyat TRY, on binde yuvarlanır (yarım yukarı).
export interface AlisOlayi { malzemeId: number; zaman: string; miktar: string; once: string; malKabulSatirId: number; geri: boolean; fiyat: string | null }
export interface AlisFiyatlari { ortalama: string | null; sonAlis: string | null }
function onBindenMetin(d: bigint): string {
  const kalan = (d % 10000n).toString().padStart(4, '0').replace(/0+$/, '');
  return kalan === '' ? `${d / 10000n}` : `${d / 10000n}.${kalan}`;
}
const yuvarlaBol = (pay: bigint, payda: bigint): bigint => (2n * pay + payda) / (2n * payda);
export function alisFiyatlari(olaylar: readonly AlisOlayi[], kesimler: readonly (string | null)[]): Map<number, AlisFiyatlari>[] {
  const sinirlar = kesimler.map((k) => (k === null ? Infinity : Date.parse(k)));
  const sonuc = kesimler.map(() => new Map<number, AlisFiyatlari>());
  const kartlar = new Map<number, AlisOlayi[]>();
  for (const o of olaylar) kartlar.set(o.malzemeId, [...(kartlar.get(o.malzemeId) ?? []), o]);
  for (const [malzemeId, liste] of kartlar) {
    const sirali = [...liste].sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman));
    let ortalama: bigint | null = null;
    const acik: { malKabulSatirId: number; fiyat: bigint }[] = [];
    const yaz = (i: number) => {
      const son = acik.at(-1);
      sonuc[i]!.set(malzemeId, { ortalama: ortalama === null ? null : onBindenMetin(ortalama), sonAlis: son === undefined ? null : onBindenMetin(son.fiyat) });
    };
    const bekleyen = sinirlar.map((_, i) => i).sort((a, b) => sinirlar[a]! - sinirlar[b]!);
    let k = 0;
    for (const o of sirali) {
      const an = Date.parse(o.zaman);
      while (k < bekleyen.length && sinirlar[bekleyen[k]!]! <= an) yaz(bekleyen[k++]!);
      if (o.fiyat === null) continue;
      const f = onBinde(o.fiyat), q = binde(o.miktar), eldeki = binde(o.once) > 0n ? binde(o.once) : 0n;
      if (!o.geri) {
        acik.push({ malKabulSatirId: o.malKabulSatirId, fiyat: f });
        ortalama = ortalama === null || eldeki === 0n ? f : yuvarlaBol(eldeki * ortalama + q * f, eldeki + q);
        continue;
      }
      const i = acik.findIndex((x) => x.malKabulSatirId === o.malKabulSatirId);
      if (i >= 0) acik.splice(i, 1);
      const pay = ortalama === null ? -1n : eldeki * ortalama - q * f;
      if (ortalama !== null && eldeki > q && pay >= 0n) ortalama = yuvarlaBol(pay, eldeki - q);
    }
    while (k < bekleyen.length) yaz(bekleyen[k++]!);
  }
  return sonuc;
}

// ---- Fabrika Haritası eşlemesi (kart #686, #711) -----------------------------------------------------------------------------
// Harita raf, göz ve alanın tek kaynağıdır; stok konumu yerin stok tarafıdır. Yalnız depo seçilmiş bölümün (aktif stok deposu
// bağlı) gözü ve stok alanı konum olur; üretim bölümünün rafı stok sayılmaz. Haritadan açılan göz konumunun kodu göz adresidir ve
// adres değişince izler; stok rafından gelen konum basılı etiketi korumak için kodunu tutar. Stoğu olan konum kapatılmaz.
// Fason, ara alan (bekleme) ve hurda fabrikanın her yerinde olur (kart #1304): depo olmayan bölümde de konum açılır ve ANA depoya
// bağlanır. Alanın türü değişince konumun türü izler; stoklu konumun türü ve deposu değişmez (kullanılabilir stok kendiliğinden
// değişmesin), bildirilir.
// Haritadaki bütün kutular stok barındırır (QR teslim, karar 97): oda, cam oda, bölge, karantina, sevkiyat ve palet de konum olur;
// karantina ve sevkiyat ayrılmış yerdir (AYRILMIS_KONUM_TURLERI). Yürüyüş yolu yer değil geçittir, konum olmaz.
// Tür listeleri istemcideki notla tek kaynak olsun diye sözleşmededir (2884).
export { HARITA_ALAN_TURLERI, type HaritaAlanTuru };
const FABRIKA_GENELI = new Set<string>(FABRIKA_GENELI_ALAN_TURLERI);
export interface HaritaGozu { id: number; adres: string; salonId: number; salonKodu: string; bolme: number; kat: number; rafAktif: boolean }
export interface HaritaAlani { id: number; salonId: number; tur: string; ad: string }
export interface HaritaDeposu { id: number; kod: string; salonId: number | null; aktif: boolean }
export interface HaritaKonumu { id: number; kod: string; tur: string; depoId: number; aktif: boolean; rafId: number | null; gozId: number | null; alanId: number | null; satirSayisi: number }
export interface YeniHaritaKonumu { depoId: number; salonId: number; kod: string; tur: 'raf_gozu' | HaritaAlanTuru; bolme: number | null; kat: number | null; ad: string | null; gozId: number | null; alanId: number | null; aktif: boolean }
export interface HaritaPlani {
  ekle: YeniHaritaKonumu[];
  guncelle: { id: number; kod: string; aktif: boolean }[];
  turDegisimi: { id: number; tur: HaritaAlanTuru; depoId: number }[];
  kapat: number[];
  // 3230 a: silinip aynı adresle yeniden çizilen gözün eski konumu (bağsız, pasif, bakiyesiz) yeni göze bağlanır; hareket geçmişi
  // aynı kodda kalır, kod çakışmaz.
  yenidenBagla: { id: number; gozId: number; depoId: number; bolme: number; kat: number; aktif: boolean }[];
  atlanan: string[];
  // atlanan'ın iki alt kümesi (geçiş uyarısı nedeniyle ayrı söyler): yeni kodu başka konumda olduğu için eski kodunda kalan göz
  // adresleri ve pasif rafta stoğu olduğu için açık kalan konumların kodu.
  koduGecemeyen: string[];
  pasifStoklu: string[];
  // 4604 D4: sabit KABUL konumu bağsız kabul alanına bağlanır (depoId null: stoklu, deposu değişmez); bağlı olduğu alan artık kabul
  // alanı değilse bağı önce çözülür (o alan kendi konumunu alır, alan başına tek konum), gerekirse sonra yeni alana bağlanır.
  kabulBagla: { id: number; alanId: number; depoId: number | null } | null;
  kabulCoz: number | null;
}
export const haritaAlaniMi = (tur: string): tur is HaritaAlanTuru => (HARITA_ALAN_TURLERI as readonly string[]).includes(tur);

// Depo kodu bölüm kodundan (en çok 10 büyük harf ya da rakam); doluysa sonuna sıra eklenir.
export function depoKoduOner(salonKodu: string, kullanilan: ReadonlySet<string>): string {
  const taban = salonKodu.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'DEPO';
  if (!kullanilan.has(taban)) return taban;
  for (let n = 2; ; n++) {
    const kod = taban.slice(0, 10 - String(n).length) + String(n);
    if (!kullanilan.has(kod)) return kod;
  }
}

export function haritaPlani(g: { gozler: readonly HaritaGozu[]; alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[]; konumlar: readonly HaritaKonumu[]; kodlar: ReadonlySet<string> }): HaritaPlani {
  const plan: HaritaPlani = { ekle: [], guncelle: [], turDegisimi: [], kapat: [], yenidenBagla: [], atlanan: [], koduGecemeyen: [], pasifStoklu: [], kabulBagla: null, kabulCoz: null };
  const kodlar = new Set(g.kodlar);
  const bolumDeposu = new Map(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [[d.salonId, d.id] as const] : [])));
  const depolu = new Set(bolumDeposu.keys());
  const anaDepo = g.depolar.find((d) => d.kod === 'ANA' && d.aktif)?.id ?? null;
  const gozKonumu = new Map(g.konumlar.flatMap((k) => (k.gozId === null ? [] : [[k.gozId, k] as const])));
  const alanKonumu = new Map(g.konumlar.flatMap((k) => (k.alanId === null ? [] : [[k.alanId, k] as const])));
  const kapanacak = new Set<HaritaKonumu>();

  const yeniGozler: HaritaGozu[] = [];
  const bagli: { k: HaritaKonumu; z: HaritaGozu }[] = [];
  for (const z of g.gozler) {
    const k = gozKonumu.get(z.id);
    if (!depolu.has(z.salonId)) { if (k) kapanacak.add(k); continue; }
    if (k) bagli.push({ k, z }); else yeniGozler.push(z);
  }
  // 3171 R1: kodu değişen konumlar zincir olabilir (yeniden numaralamada A5 -> A4 iken A4 -> A5; raf kodu değişimi). Hedef kodu
  // aynı eşlemede kodunu bırakacak bir konumdaysa engel sayılmaz; engellenen taşınmaz ve onun kodu da boşalmaz (tekrarlanır).
  // Kod tekliği eşlemede ertelenir (stok_konum_kod_tek ertelenebilir), ara durumdaki çakışma işlem sonunda denetlenir.
  let tasinan = bagli.filter(({ k, z }) => k.rafId === null && k.kod !== z.adres);
  for (;;) {
    const bosalan = new Set(tasinan.map(({ k }) => k.kod));
    const kalan = tasinan.filter(({ z }) => !kodlar.has(z.adres) || bosalan.has(z.adres));
    if (kalan.length === tasinan.length) break;
    tasinan = kalan;
  }
  const yeniKod = new Map(tasinan.map(({ k, z }) => [k.id, z.adres]));
  for (const { k } of tasinan) kodlar.delete(k.kod);
  for (const { z } of tasinan) kodlar.add(z.adres);
  for (const { k, z } of bagli) {
    const kod = yeniKod.get(k.id) ?? k.kod;
    if (k.rafId === null && kod !== z.adres) { plan.atlanan.push(z.adres); plan.koduGecemeyen.push(z.adres); }
    // Pasif rafın stoklu gözü açık kalır (bakiye pasif konumda duramaz) ve bildirilir; stok taşınınca sonraki eşleme kapatır.
    let aktif = z.rafAktif;
    if (!aktif && k.aktif && k.satirSayisi > 0) { aktif = true; plan.atlanan.push(kod); plan.pasifStoklu.push(kod); }
    if (kod !== k.kod || k.aktif !== aktif) plan.guncelle.push({ id: k.id, kod, aktif });
  }
  // Yeniden bağlanabilir konum: haritadan açılmış raf gözü, bağı boşalmış, kapalı ve bakiyesiz. Bakiyeli, açık ya da başka göze,
  // alana, stok rafına bağlı konuma dokunulmaz.
  const bosta = new Map(g.konumlar.flatMap((k) => (
    k.tur === 'raf_gozu' && k.rafId === null && k.gozId === null && k.alanId === null && !k.aktif && k.satirSayisi === 0 && !yeniKod.has(k.id) ? [[k.kod, k] as const] : [])));
  for (const z of yeniGozler) {
    const eski = bosta.get(z.adres);
    if (eski) {
      bosta.delete(z.adres);
      plan.yenidenBagla.push({ id: eski.id, gozId: z.id, depoId: bolumDeposu.get(z.salonId)!, bolme: z.bolme, kat: z.kat, aktif: z.rafAktif });
      continue;
    }
    if (kodlar.has(z.adres)) { plan.atlanan.push(z.adres); plan.koduGecemeyen.push(z.adres); continue; }
    kodlar.add(z.adres);
    plan.ekle.push({ depoId: bolumDeposu.get(z.salonId)!, salonId: z.salonId, kod: z.adres, tur: 'raf_gozu', bolme: z.bolme, kat: z.kat, ad: null, gozId: z.id, alanId: null, aktif: z.rafAktif });
  }

  // 4604 D4 (kart S3 a): mal kabul alanı haritadaki kabul alanıdır. Sabit KABUL konumu (aynı kimlik, aynı etiket, içindeki lotlar)
  // konumu olmayan en eski kabul alanına bağlanır; o alana ALAN-n açılmaz. Stoklu KABUL'ün deposu bağlanırken değişmez (etkin Logo
  // ambarı aynı kalsın), boşalınca alan kuralıyla bölüm deposuna geçer. Kabul alanlarının hepsinin konumu varsa KABUL bağsız kalır,
  // boşsa kapanır; hiç kabul alanı yoksa açık kalır (mal kabul durur, yedek akışlar onu kullanır).
  const kabul = g.konumlar.find((k) => k.kod === 'KABUL' && k.tur === 'kabul') ?? null;
  let kabulAlani: number | null = null;
  if (kabul) {
    const kabulAlanlari = g.alanlar.filter((a) => a.tur === 'kabul' && bolumDeposu.has(a.salonId)).sort((x, y) => x.id - y.id);
    const bagliAlan = kabul.alanId === null ? undefined : g.alanlar.find((a) => a.id === kabul.alanId);
    const bagGecerli = bagliAlan !== undefined && kabulAlanlari.includes(bagliAlan);
    if (bagliAlan !== undefined && !bagGecerli) plan.kabulCoz = kabul.id;
    if (kabul.alanId === null || plan.kabulCoz !== null) {
      const bos = kabulAlanlari.find((a) => !alanKonumu.has(a.id));
      if (bos && (kabul.aktif || kabul.satirSayisi === 0)) {
        kabulAlani = bos.id;
        plan.kabulBagla = { id: kabul.id, alanId: bos.id, depoId: kabul.satirSayisi > 0 ? null : bolumDeposu.get(bos.salonId)! };
      } else if (kabul.aktif && kabul.satirSayisi === 0 && kabulAlanlari.some((a) => { const k = alanKonumu.get(a.id); return k !== undefined && k !== kabul && (k.tur === 'kabul' || k.satirSayisi === 0); })) {
        plan.kapat.push(kabul.id);
      }
    }
  }

  for (const a of g.alanlar) {
    if (a.id === kabulAlani) continue;
    const bulunan = alanKonumu.get(a.id);
    const k = bulunan === kabul && plan.kabulCoz !== null ? undefined : bulunan;
    const depoId = !haritaAlaniMi(a.tur) ? null : bolumDeposu.get(a.salonId) ?? (FABRIKA_GENELI.has(a.tur) ? anaDepo : null);
    if (depoId === null || !haritaAlaniMi(a.tur)) { if (k) kapanacak.add(k); continue; }
    if (k) {
      if (!k.aktif) plan.guncelle.push({ id: k.id, kod: k.kod, aktif: true });
      if (k.tur === a.tur && k.depoId === depoId) continue;
      // 4604: bölüm deposu kendiliğinden açılınca ANA'daki stoklu alan konumu yalnız deposu değişeceği için uyarı vermez; alanda çalışmayı
      // sürdürür, boşalınca sonraki eşlemede bölüm deposuna geçer (etkin Logo ambarı bölümün ambarı atanana kadar aynıdır).
      if (k.satirSayisi > 0 && k.tur === a.tur) continue;
      if (k.satirSayisi > 0) plan.atlanan.push(k.kod);
      else plan.turDegisimi.push({ id: k.id, tur: a.tur, depoId });
      continue;
    }
    const kod = `ALAN-${a.id}`;
    if (kodlar.has(kod)) { plan.atlanan.push(kod); continue; }
    kodlar.add(kod);
    plan.ekle.push({ depoId, salonId: a.salonId, kod, tur: a.tur, bolme: null, kat: null, ad: a.ad.slice(0, 60), gozId: null, alanId: a.id, aktif: true });
  }

  // Haritadan açılmış, gözü silinmiş konum ya da depo olmayan bölümdeki konum: stoğu yoksa kapanır, varsa kalır ve bildirilir.
  for (const k of g.konumlar) if (k !== kabul && k.rafId === null && k.gozId === null && k.alanId === null) kapanacak.add(k);
  for (const k of kapanacak) {
    if (!k.aktif) continue;
    if (k.satirSayisi > 0) plan.atlanan.push(k.kod);
    else plan.kapat.push(k.id);
  }
  return plan;
}

// 2902, 4604: stok deposu olmayan (hiç depo kaydı olmayan ya da pasif) bölümler ve orada stok konumu olamayan yer sayısı; eşleme bu
// bölümlerin deposunu kendiliğinden açar. Bölüm listesi eşleme özetindekidir: gözü ya da stok alanı olan bölüm. Fabrika geneli alan
// deposuz bölümde de ANA'ya bağlandığı için yer sayılmaz; kabul, üretim çıkışı ve depo zemini ile raf gözleri sayılır.
export interface DeposuzBolum { salonId: number; kod: string; depoId: number | null; yer: number }
export function deposuzBolumler(g: { gozler: readonly HaritaGozu[]; alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[] }): DeposuzBolum[] {
  const aktif = new Set(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [d.salonId] : [])));
  const pasif = new Map(g.depolar.flatMap((d) => (d.salonId !== null && !d.aktif ? [[d.salonId, d.id] as const] : [])));
  const bolumler = new Map<number, DeposuzBolum>();
  const bolum = (salonId: number, kod: string): DeposuzBolum => {
    const b = bolumler.get(salonId) ?? { salonId, kod, depoId: pasif.get(salonId) ?? null, yer: 0 };
    bolumler.set(salonId, b);
    return b;
  };
  for (const z of g.gozler) if (!aktif.has(z.salonId)) bolum(z.salonId, z.salonKodu).yer += 1;
  for (const a of g.alanlar) {
    if (aktif.has(a.salonId) || !haritaAlaniMi(a.tur)) continue;
    const b = bolum(a.salonId, `BOLUM${a.salonId}`);
    if (!FABRIKA_GENELI.has(a.tur)) b.yer += 1;
  }
  return [...bolumler.values()].sort((x, y) => x.salonId - y.salonId);
}

// ---- 4604 D3 (kart S2 a): kare konumu ------------------------------------------------------------------------------------------
// Rafa ya da stok alanına ait olmayan zemin karesi ilk kullanımda (etiketi basılınca) konum olur. Kimlik bölüm, sütun ve satırdır;
// kod `<bölüm deposu>-<kare>` yalnız görünen metindir. Kare merkezi metre olarak saklanır: hücre boyu ya da bölüm ölçüsü değişince
// kimliğin gösterdiği kare yerinden oynar; stoklu kare için bu kayıp yer demektir, harita kaydı durur.
export interface KareKapsayan { tur: 'raf' | 'istasyon' | 'makine' | 'alan'; altTur: string; ad: string; kapsam: { sutun0: number; sutun1: number; satir0: number; satir1: number } }
export interface KareBolumu { salonId: number; sutunSayisi: number; satirSayisi: number; hucreBoyu: number; nesneler: readonly KareKapsayan[] }
export interface KareKonumu { id: number; kod: string; salonId: number | null; sutun: number; satir: number; x: number; z: number; aktif: boolean; satirSayisi: number }
export interface KarePlani { durdur: string[]; kapat: number[]; merkez: { id: number; x: number; z: number }[] }

const yuzde = (d: number) => Math.round(d * 100) / 100;
export const kareMerkezi = (sutun: number, satir: number, hucreBoyu: number) => ({ x: yuzde((sutun + 0.5) * hucreBoyu), z: yuzde((satir + 0.5) * hucreBoyu) });
// Karenin üstündeki raf ya da stok alanı (raf gözü ya da alan konumu olan yer); makine ve istasyon kareyi kapatmaz.
export function kareyiKaplayan(b: Pick<KareBolumu, 'nesneler'>, sutun: number, satir: number): KareKapsayan | null {
  return b.nesneler.find((n) => (n.tur === 'raf' || (n.tur === 'alan' && haritaAlaniMi(n.altTur)))
    && sutun >= n.kapsam.sutun0 && sutun <= n.kapsam.sutun1 && satir >= n.kapsam.satir0 && satir <= n.kapsam.satir1) ?? null;
}
export function kareKoduOner(depoKod: string, kare: string, kullanilan: ReadonlySet<string>): string {
  const taban = `${depoKod}-${kare}`;
  if (!kullanilan.has(taban)) return taban;
  for (let n = 2; ; n++) {
    const kod = `${taban.slice(0, 20 - String(n).length - 1)}-${n}`;
    if (!kullanilan.has(kod)) return kod;
  }
}
// Harita kaydından sonra: stoklu kare kayarsa ya da üstüne raf veya stok alanı çizilirse durur (tek "Durdur", KURGU 5); boş kare konumu
// kapanır (üstü kapandı ya da bölüm daraldı) ya da kimliğindeki kareye geçer (yeni merkez yazılır). Bölümü silinmiş konuma dokunulmaz.
export function karePlani(konumlar: readonly KareKonumu[], bolumler: ReadonlyMap<number, KareBolumu>): KarePlani {
  const plan: KarePlani = { durdur: [], kapat: [], merkez: [] };
  for (const k of konumlar) {
    const b = k.aktif && k.salonId !== null ? bolumler.get(k.salonId) : undefined;
    if (!b) continue;
    const disarida = k.sutun >= b.sutunSayisi || k.satir >= b.satirSayisi;
    const kaydi = disarida || Math.floor(k.x / b.hucreBoyu + 1e-9) !== k.sutun || Math.floor(k.z / b.hucreBoyu + 1e-9) !== k.satir;
    const kaplayan = disarida ? null : kareyiKaplayan(b, k.sutun, k.satir);
    if (k.satirSayisi > 0) {
      if (kaydi) plan.durdur.push(`${k.kod} (hücre boyu ya da bölüm ölçüsü değişti, kare yerinden oynuyor)`);
      else if (kaplayan) plan.durdur.push(`${k.kod} (üstüne ${kaplayan.tur === 'raf' ? 'raf' : 'stok alanı'} çizildi: ${kaplayan.ad})`);
      continue;
    }
    if (disarida || kaplayan) plan.kapat.push(k.id);
    else if (kaydi) plan.merkez.push({ id: k.id, ...kareMerkezi(k.sutun, k.satir, b.hucreBoyu) });
  }
  return plan;
}

// DEP-62 (kart #1304): türü yalnız elle açılan konumda değişir. Haritaya bağlı konumun türü alanın türünden gelir; stoklu konumun
// türü değişmez (kullanılabilir stok yalnız taşımayla değişsin); sabit konum (KABUL, URETIM) kendi türünde kalır.
export function konumTurDegisimEngeli(k: { kod: string; tur: KonumTuru; haritaGozId: number | null; haritaAlanId: number | null; satirSayisi: number }, yeni: KonumTuru): string | null {
  if (k.tur === yeni) return null;
  if (k.haritaGozId !== null || k.haritaAlanId !== null) return 'Bu konum Fabrika Haritası\'na bağlı; türü haritada alanın türünden gelir.';
  if (!(ELLE_KONUM_TURLERI as readonly string[]).includes(k.tur) || ['KABUL', 'URETIM'].includes(k.kod)) return 'Bu konumun türü değiştirilemez.';
  if (k.satirSayisi > 0) return 'Konumda stok var; türü değiştirmeden önce stoğu taşıyın.';
  return null;
}

// 4684: ekrandan pasife alma. Haritaya bağlı olmayan harita alanı türleri kapanır (haritadan silinen alanın konumu bağsız ve açık
// kalır); sabit konum, raf gözü, istasyon, yolda ve kişi konumu buradan kapanmaz.
export function konumKapatmaRetNedeni(k: { kod: string; tur: KonumTuru; haritaGozId: number | null; haritaAlanId: number | null; aktif: boolean }): string | null {
  if (['KABUL', 'URETIM'].includes(k.kod)) return 'Sabit konum pasife alınamaz.';
  if (k.tur === 'raf_gozu') return 'Raf gözü raftan kapatılır; rafı düzenleyin.';
  if (k.haritaGozId !== null || k.haritaAlanId !== null) return 'Bu konum Fabrika Haritası\'na bağlı; buradan pasife alınmaz.';
  if (!haritaAlaniMi(k.tur)) return 'Bu tür konum pasife alınmaz.';
  return k.aktif ? null : 'Konum zaten pasif.';
}
// Pasif konum ekrandan açılamadığı için oraya giden teslim alınamaz, sayım farkı onaylanamaz, toplama listesi bitirilemez kalırdı.
export interface KonumAcikIsi { yoldaTeslim: boolean; sayimFarki: boolean; toplamaHedefi: boolean }
export function konumPasifEngeli(k: { satirSayisi: number } & KonumAcikIsi): string | null {
  if (k.satirSayisi > 0) return 'Konumda stok var; önce taşıyın.';
  if (k.yoldaTeslim) return 'Bu konuma yolda teslim var; önce teslim alın ya da iptal edin.';
  if (k.sayimFarki) return 'Bu konumda onay bekleyen sayım farkı var; önce karara bağlayın.';
  return k.toplamaHedefi ? 'Süren bir hazırlık listesi bu konuma toplanıyor; önce listeyi bitirin ya da iptal edin.' : null;
}
export const SON_KARANTINA_UYARISI = 'Başka açık karantina konumu yok. Kapatırsanız giriş kalite kontrolü isteyen mal kabul ve karantinaya giren fason dönüşü, Fabrika Haritası\'nda karantina alanı çizilene kadar yapılamaz.';

// ---- Malzeme · Teslim (kart #1208) ------------------------------------------------------------------------------------------
// STK-T1: istek açılışta depo konumlarındaki stok (serbest ve statülü) istenenden azsa "stok yok" durumunda açılır; depo ve satın
// alma görür, istek yine karşılanabilir.
// 3094 a: depo bütün istasyonlara taşır; Stok transferi izni olan kişi istek ve toplama listelerinde iş merkezi kapsamıyla süzülmez.
// Yalnız toplama izniyle gören süzülür. Öteki ekranlar kapsamı aynen uygular.
export const istekKapsamindanMuafMi = (islemler: readonly string[]): boolean => islemler.includes('stok.transfer');
export const istekAcilisDurumu = (depodaki: string, istenen: string): 'acik' | 'stok_yok' => (binde(depodaki) >= binde(istenen) ? 'acik' : 'stok_yok');
// STK-T2: teslim yalnız yoldayken kapanır (teslim alınır, reddedilir ya da iptal edilir); kapanan değişmez.
export function teslimKapanisEngeli(durum: TeslimDurumu): string | null {
  if (durum === 'yolda') return null;
  if (durum === 'teslim') return 'Teslim alındı; değiştirilemez.';
  if (durum === 'red') return 'Teslim reddedildi; değiştirilemez.';
  return 'Teslim iptal edildi; değiştirilemez.';
}
// STK-T3: teslimi yalnız gönderen iptal eder. STK-T4: istasyona geleni o istasyonun kapsamındaki kişi, istasyon olmayan konuma
// (depo) geleni depo işlemi olan alır ya da reddeder; gönderen kendi gönderdiğini teslim almaz.
export type TeslimAlani = { tur: 'istasyon'; kapsamda: boolean } | { tur: 'depo'; depoIslemi: boolean } | { tur: 'kisi'; benimMi: boolean };
// STK-T8 (299 b): kişiye yazılan teslimi yalnız o kişi alır ya da reddeder.
// Soru 133: kişiye teslim istasyona teslimdir; istasyonun kapsamındaki herkes alır (299 b'deki "yalnız o kişi" kalktı).
// Kişisiz hedef (depo) kişiye bağlanmaz; baskasinaGeliyor yalnız istasyon dışı hedefte reddeder.
// 4748 D2 (kart a): istasyona giden teslimi gönderen de alır; iki tezgâha tek operatör bakar. Depoda ve kişide alan ayrı kişidir.
export function teslimAlmaEngeli(gonderenBenMi: boolean, alan: TeslimAlani, baskasinaGeliyor = false): string | null {
  if (gonderenBenMi && alan.tur !== 'istasyon') return 'Kendi gönderdiğiniz teslimi alamazsınız; karşı taraf alır.';
  if (alan.tur === 'kisi') return alan.benimMi ? null : 'Bu teslim başka bir kişiye geliyor.';
  if (baskasinaGeliyor && alan.tur !== 'istasyon') return 'Bu teslim başka bir kişiye geliyor.';
  if (alan.tur === 'istasyon' ? !alan.kapsamda : !alan.depoIslemi) return 'Bu teslim size gelmiyor.';
  return null;
}
// 5350: istasyona giden teslim yalnız alacak kişinin "Teslim al" işidir: hedef istasyon onunsa (atama ya da açık iş) ya da teslim adına
// yazılmışsa. Alabilecek atanmış kimse yoksa kapsamdaki herkesindir, sahipsiz kalmaz. Yetki değildir: teslimAlmaEngeli'ni daraltmaz.
export function baskasininTeslimi(
  t: { hedefIstasyonId: number | null; adima: boolean }, kendiIstasyonlari: ReadonlySet<number>, alicisiOlanlar: ReadonlySet<number>,
): boolean {
  return t.hedefIstasyonId !== null && !t.adima && !kendiIstasyonlari.has(t.hedefIstasyonId) && alicisiOlanlar.has(t.hedefIstasyonId);
}

// STK-T5: isteğe bağlı teslimi depo gönderir; istek kapanmamış, malzemesi aynı ve hedefi isteğin istasyonudur.
// İstasyonsuz istek kişiye teslim edilir; stok konumu olmadığı için teslimle değil istekteki "teslim edildi" ile kapanır.
// STK-H3: isteğin tamamı yoldaki ve alınan teslimlerle karşılanıyorsa yeni teslim açılmaz, eksik gönderildiyse kalanı gönderilir (4746);
// açık bir hazırlık listesindeyse liste karşılar.
export function istekliTeslimEngeli(
  istek: { durum: MalzemeIstegiDurumu; malzemeId: number; istasyonId: number | null; toplamaNo?: string | null; toplamaDurumu?: string | null },
  teslim: { malzemeId: number; hedefIstasyonId: number | null; depoIslemi: boolean; kalan?: bigint },
): string | null {
  if (!teslim.depoIslemi) return 'İsteği yalnız depo karşılar.';
  if (!ISTEK_GECIS_KAYNAKLARI.teslim.includes(istek.durum)) return 'İstek kapandı; teslim bağlanamaz.';
  // 4620 D2: hazırlanan isteği yalnız kendi üretim lotu karşılar (lotsuz ikinci teslim çift sayar).
  if (istek.durum === 'hazirlandi') return 'İsteğin üretim lotu hazırlandı; teslim lotla yapılır.';
  if (teslim.kalan !== undefined && teslim.kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const liste = istekListeEngeli(istek);
  if (liste) return liste;
  if (istek.malzemeId !== teslim.malzemeId) return 'Teslim edilen malzeme istenenle aynı değil.';
  if (istek.istasyonId === null) return 'İstasyonsuz istek kişiye teslim edilir; istekte "Teslim et" ile kapatın.';
  if (istek.istasyonId !== teslim.hedefIstasyonId) return 'Teslim isteğin istasyonuna gider.';
  return null;
}
// STK-T7: "nereden" kendiliğinden dolar: kişinin açık işinin istasyonu kapsamındaysa o; açık işi yoksa kapsamında tek istasyon
// varsa o; ikisi de değilse kişi seçer.
// 4653: açık işten sonra kişinin bugün geçerli ataması (istasyon ya da makinesinin istasyonu) tek istasyonu gösteriyorsa o gelir; kapsam
// dışındaki atama sayılmaz (yetki değişmez). Atamalar istasyonlar modülünden okunur; ekip üyeliği sayılmaz.
export function buradakiIstasyon(acikIstasyonId: number | null, kapsamdakiler: readonly number[], atananlar: readonly number[] = []): number | null {
  if (acikIstasyonId !== null && kapsamdakiler.includes(acikIstasyonId)) return acikIstasyonId;
  const kendi = kapsamdakiAtananlar(kapsamdakiler, atananlar);
  if (kendi.length === 1) return kendi[0]!;
  return kapsamdakiler.length === 1 ? kapsamdakiler[0]! : null;
}
// Kişinin kapsamındaki atandığı istasyonlar, tekrarsız ve atama sırasıyla; seçim listesinde bunlar önce gelir.
export const kapsamdakiAtananlar = (kapsamdakiler: readonly number[], atananlar: readonly number[]): number[] =>
  [...new Set(atananlar)].filter((id) => kapsamdakiler.includes(id));
// İstenenden fazla teslim edilebilir (kullanıcı kararı "Uyarıyla izin", kart #1413); kayda yazılacak not, fazla değilse null.
export function istenenFazlaNotu(istenen: string, verilen: string): string | null {
  return binde(verilen) > binde(istenen) ? `istenenden fazla (istenen ${bindenMetin(binde(istenen))})` : null;
}
// STK-T6: teslim alan gönderilenden fazlasını alamaz; kaynakta alınan kadar yoksa teslim alınamaz. Eksiye düşmeyi alan
// onaylayamaz: kaynağın sahibi gönderen olduğundan teslimi o iptal edip düzeltir.
// 4404 k1 (Sayıyı düzelt): alan saydığından fazlasını yalnız Teslim al'da ve onaylayarak alır. Fazla pay gönderenin yerindeki aynı malzeme,
// parti, statü ve kalitenin serbest bakiyesinden (bakiye eksi yoldaki teslimler, bu teslim dahil) karşılanır; başka lot ya da yolda ayrılan
// karşılamaz. Yetmezse alınmaz: kaynakta olmayan parça iki yerde sayılırdı (Durdur).
export function teslimAlimMiktariEngeli(gonderilen: string, alinan: string, kaynakta: string, fazla?: { yolda: string; onay: boolean }): string | null {
  const a = binde(alinan), g = binde(gonderilen);
  if (a > g) {
    if (!fazla) return `Gönderilenden (${bindenMetin(g)}) fazla alınamaz.`;
    if (!fazla.onay) return `Gönderilenden ${bindenMetin(a - g)} fazla; fazlayla almak için onaylayın.`;
    const serbest = binde(kaynakta) - binde(fazla.yolda);
    if (a - g > serbest) return `Gönderilenden ${bindenMetin(a - g)} fazla alınamaz: gönderenin yerinde bu partiden serbest ${bindenMetin(serbest > 0n ? serbest : 0n)} var; fazlayı gönderen ayrı teslimle göndermeli.`;
    return null;
  }
  if (a > binde(kaynakta)) return `Kaynakta yeterli stok yok (mevcut ${bindenMetin(binde(kaynakta))}); gönderen teslimi iptal edip düzeltmeli.`;
  return null;
}
// Fazla alınan teslimin izi (hareket açıklaması ve gönderene bildirim); fazla yoksa null.
export function teslimFazlasi(gonderilen: string, alinan: string): string | null {
  const f = binde(alinan) - binde(gonderilen);
  return f > 0n ? bindenMetin(f) : null;
}
// Kısmi karşılanan isteğin kalanı (kart #1410, kullanıcı kararı "Kalanla açık"): istek karşılananla kapanır, kalan yeni istekle açık kalır.
export function istekKalani(istenen: string, karsilanan: string): string | null {
  const k = binde(istenen) - binde(karsilanan);
  return k > 0n ? bindenMetin(k) : null;
}
// 4746: isteğe daha gönderilebilecek miktar; yoldaki de alınan da isteği karşılar.
export const istegeKalan = (istenen: string, t: { yolda: string; alinan: string }): bigint => binde(istenen) - binde(t.yolda) - binde(t.alinan);
// Bir kısmı yolda olan isteğin kalanı; tamamı yoldaysa null (depo için iş bitmiştir).
export function yoldaKismi(istenen: string, t: { yolda: string; alinan: string }): { yolda: string; kalan: string } | null {
  const kalan = istegeKalan(istenen, t);
  return kalan > 0n ? { yolda: bindenMetin(binde(t.yolda)), kalan: bindenMetin(kalan) } : null;
}
// 4868 depocunun arabası: istek satırı kilitliyken denetlenir. Başkasının arabasındaki pay ikinci kez alınmaz; başkası almadıysa istenenden
// fazlası bugünkü gibi geçer ve teslimin notunda görünür (boydan verilen çubuk).
export const ISTEK_TAMAMI_GITTI = 'İsteğin tamamı yolda ya da alındı; istasyon eksik alır ya da reddederse kalanı gönderilir.';
export function arabayaAlmaEngeli(kalan: bigint, digerleri: readonly { kisiAd: string | null; miktar: string }[], kendiToplami: bigint): string | null {
  if (kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const digeri = digerleri.reduce((t, x) => t + binde(x.miktar), 0n);
  if (digeri === 0n || kendiToplami + digeri <= kalan) return null;
  const kisiler = new Map<string, bigint>();
  for (const x of digerleri) kisiler.set(x.kisiAd ?? 'Başka depocu', (kisiler.get(x.kisiAd ?? 'Başka depocu') ?? 0n) + binde(x.miktar));
  const alinabilir = kalan - digeri;
  return `Arabada: ${[...kisiler].map(([ad, m]) => `${ad} ${bindenMetin(m)}`).join(', ')}. ${alinabilir > 0n ? `En çok ${bindenMetin(alinabilir)} alabilirsiniz.` : 'Götürülecek kalmadı.'}`;
}
// Bırakma: istek arabadayken başkası aynı isteğe gönderdiyse kalandan fazlası gitmez, aynı bırakmada önce giden satırlar da sayılır; kendi
// fazlası yukarıdaki kuralla geçer.
export function arabadanBirakmaEngeli(kalan: bigint, miktar: bigint, baskasiSonradan: bigint, birlikteGiden: bigint): string | null {
  if (kalan <= 0n) return ISTEK_TAMAMI_GITTI;
  const birakilabilir = kalan - birlikteGiden;
  if (baskasiSonradan <= 0n || miktar <= birakilabilir) return null;
  return birakilabilir <= 0n ? ISTEK_TAMAMI_GITTI : `Başkası bu isteğe ${bindenMetin(baskasiSonradan)} gönderdi; en çok ${bindenMetin(birakilabilir)} bırakılır.`;
}
// Devralma: isteğe bir şey gittiyse satır, gidenden ve öteki arabalardan kalana iner; hiç gitmediyse alanın bilerek aldığı fazla korunur.
export function devralinacakMiktar(istenen: bigint, kalan: bigint, satir: bigint, digerArabalar: bigint): bigint {
  if (kalan >= istenen) return satir;
  const pay = kalan - digerArabalar;
  return pay <= 0n ? 0n : satir < pay ? satir : pay;
}
export const ISTEK_KAPANDI_ARABADA = 'İstek kapandı; malzemeyi depoya bırakıp satırı arabadan çıkarın.';
export const SATIR_BASKASINDA = 'Satır başkasına geçti; liste yenilendi.';
const kismiMetni = (k: { yolda: string; kalan: string }): string => `${k.yolda} yolda, ${k.kalan} kaldı`;
// Yoldaki teslim kaynağında ayrılmıştır (kart #1410): gönderilen ya da kullanılan miktar bakiyeden yoldakiler düşülünce kalanı aşamaz;
// yoksa aynı parça iki kez gönderilir ve hata ancak alan teslim alırken çıkar.
export const YOLDAKI_NE_YAPMALI = '; önce teslim alınsın ya da teslimi iptal edin';
export function serbestMiktarEngeli(bakiye: string, yolda: string, miktar: string, eylem: string): string | null {
  const serbest = binde(bakiye) - binde(yolda);
  if (binde(miktar) <= serbest) return null;
  const s = bindenMetin(serbest > 0n ? serbest : 0n);
  return binde(yolda) > 0n ? `Burada ${s} serbest var (${bindenMetin(binde(yolda))} yolda); fazlası ${eylem}.` : `Burada ${s} var; fazlası ${eylem}.`;
}

// ---- Malzeme iste: istasyondan istek ve okutarak alma (kart #95, soru 96) ---------------------------------------------------------
// Soru 98 a: mamul ve yarı mamul elle sevkte stoktan düşülmez; okutulan ürünün sevkiyat işi ilerler ve stok iş durumuyla bir kez düşer.
// Elle sevk çıkışı yalnız emirsiz malzemede (hammadde, ticari mal vb.) kalır; öteki çıkış nedenleri değişmez.
export function sevkCikisEngeli(tur: KatalogTuru | string, cikisNedeni: string): string | null {
  if (cikisNedeni !== 'sevk' || (tur !== 'mamul' && tur !== 'yarimamul')) return null;
  return 'Mamul ve yarı mamul elle sevk çıkışıyla düşülmez; ürünü okutup Teslim et > Sevk ile sevkiyat işini ilerletin.';
}
// İstasyondan istek: teslim yeri istasyon olmalı ve kaynaktan farklı olmalı (o istasyonun yetkilisi teslimi oraya gönderir).
export function istasyondanIstekEngeli(kaynakIstasyonId: number, hedefIstasyonId: number | null): string | null {
  if (hedefIstasyonId === null) return 'İstasyondan istenen malzeme bir istasyona teslim edilir; teslim yerini seçin.';
  if (hedefIstasyonId === kaynakIstasyonId) return 'Malzeme zaten bu istasyonda; başka bir istasyon seçin.';
  return null;
}
// Telafi 1: okutarak yalnız kalitesi serbest stok alınır (karar bekleyen ve red alınmaz; yoldaki ayrılmış serbestMiktarEngeli ile düşülür).
// K2: başka emrin partisi alınmaz; emirli parti yalnız aynı emir için alınır, emirsiz parti serbesttir.
export function okutarakAlmaEngeli(s: { kalite: KaliteDurumu; partiEmriId: number | null; uretimEmriId: number | null; kaynakIstasyonId: number; hedefIstasyonId: number }): string | null {
  if (s.kaynakIstasyonId === s.hedefIstasyonId) return 'Malzeme zaten bu istasyonda.';
  if (s.kalite !== 'serbest') return 'Kalite kararı bekleyen ya da red parça okutarak alınmaz.';
  if (s.partiEmriId !== null && s.partiEmriId !== s.uretimEmriId) return 'Bu parti başka bir emrin; yalnız o emir için alınır.';
  return null;
}
// Telafi 3: itiraz süresi alındığı günün vardiya bitişine kadardır; vardiya bitişi yoksa ya da geçtiyse tesis gününün sonuna kadar.
export function itirazSonu(an: number, vardiyaBitisi: string | null, gunSonu: number): string {
  const v = vardiyaBitisi === null ? Number.NaN : Date.parse(vardiyaBitisi);
  return new Date(Number.isFinite(v) && v > an ? v : gunSonu).toISOString();
}

// ---- Üretim sayımının stoğa yansıması (kart #1289) ------------------------------------------------------------------------------
export interface IstasyonEmirBakiyesi { partiId: number; statuId: number | null; kaliteDurumu?: KaliteDurumu; miktar: string; ayrilan: string }
export interface SayimYansimaPlani {
  // Aynı konumda statü dönüşümü (kaynak → hedef); kalite durumu da dönüşebilir (miras, 138 a).
  donusumler: { partiId: number; kaynakStatuId: number | null; hedefStatuId: number | null; kaynakKalite: KaliteDurumu; hedefKalite: KaliteDurumu; miktar: bigint }[];
  // Emrin partisine yeni üretim girişi (yalnız artışta).
  giris: bigint;
  // Azalışta dönüşümle karşılanmayan, üretim girişi geri alınarak düşülecek miktar (parti ve kalite durumu başına).
  geriAlinacaklar: { partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }[];
}
const serbest = (b: IstasyonEmirBakiyesi): bigint => { const k = binde(b.miktar) - binde(b.ayrilan); return k > 0n ? k : 0n; };
// 138 a: girdiden ürüne en kötü kalite durumu geçer (red > karar_bekliyor > sartli > serbest).
const KALITE_SIRASI: readonly KaliteDurumu[] = ['serbest', 'sartli', 'karar_bekliyor', 'red'];
export function enKotuKalite(...durumlar: readonly KaliteDurumu[]): KaliteDurumu {
  return durumlar.reduce<KaliteDurumu>((a, b) => (KALITE_SIRASI.indexOf(b) > KALITE_SIRASI.indexOf(a) ? b : a), 'serbest');
}
export const kaliteSirasi = (a: KaliteDurumu, b: KaliteDurumu): number => KALITE_SIRASI.indexOf(a) - KALITE_SIRASI.indexOf(b);
// Fason gidişinin lot ve kalite başına henüz geri dönmemiş taşıması. Kalitesi firmadayken değişen parça gidişteki satırından değil bugünkü
// kalitesinden döner; o miktar aynı lotun gidiş satırlarından düşülür, yoksa sonraki düzeltme parçayı ikinci kez arar.
export interface GidisLotMiktari { malzemeId: number; partiId: number | null; statuId: number | null; giden: string; donen: string }
export function gidisLotKalanlari<T extends GidisLotMiktari>(lotlar: readonly T[]): (T & { kalan: bigint })[] {
  const lot = (l: GidisLotMiktari): string => [l.malzemeId, l.partiId, l.statuId].join(':');
  const fark = (l: GidisLotMiktari): bigint => binde(l.giden) - binde(l.donen);
  const fazla = new Map<string, bigint>();
  for (const l of lotlar) if (fark(l) < 0n) fazla.set(lot(l), (fazla.get(lot(l)) ?? 0n) - fark(l));
  return lotlar.flatMap((l) => {
    const f = fark(l), dusulecek = fazla.get(lot(l)) ?? 0n;
    if (f <= 0n) return [];
    const dusen = dusulecek < f ? dusulecek : f;
    fazla.set(lot(l), dusulecek - dusen);
    return f > dusen ? [{ ...l, kalan: f - dusen }] : [];
  });
}
// Fason gidişi düzeltilince firmadan geri taşınacak miktar. Gidiş kaydı istasyonda parça yetmeyince taşınandan fazla olabilir; düzeltme önce o
// taşınmamış adedi düşürür, yalnız kalan kaydın üstündeki parça geri gelir. Tam taşınmış gidişte düzeltilen adedin kendi miktarı döner:
// iki yuvarlanmış toplamın farkı alınmaz.
export function gidisGeriMiktari(g: { tasinan: bigint; oncekiKayit: bigint; yeniKayit: bigint; duzeltilen: bigint; pay?: bigint }): bigint {
  if (g.tasinan + (g.pay ?? 0n) >= g.oncekiKayit) return g.tasinan < g.duzeltilen ? g.tasinan : g.duzeltilen;
  const fazla = g.tasinan - g.yeniKayit;
  return fazla <= 0n ? 0n : fazla < g.duzeltilen ? fazla : g.duzeltilen;
}
// STK-U1: sağlam artışı önce istasyondaki emrin başka statüdeki (önceki adımdan gelen) parçasını adımın statüsüne çevirir; yoldaki
// teslime ayrılan çevrilmez. Kalan yeni üretim girişidir (ilk adımda girdi parça yoktur). Çevrilen parça sayımın ve kendi kalite
// durumunun kötüsünü alır (karar bekleyen sayım, 131 b; miras, 138 a).
export function sayimArtisPlani(artis: bigint, hedefStatuId: number | null, bakiyeler: readonly IstasyonEmirBakiyesi[], kalite: KaliteDurumu = 'serbest'): SayimYansimaPlani {
  let kalan = artis;
  const donusumler: SayimYansimaPlani['donusumler'] = [];
  for (const b of bakiyeler) {
    if (kalan <= 0n) break;
    if (b.statuId === hedefStatuId) continue;
    const al = serbest(b) < kalan ? serbest(b) : kalan;
    if (al <= 0n) continue;
    const kaynakKalite = b.kaliteDurumu ?? 'serbest';
    donusumler.push({ partiId: b.partiId, kaynakStatuId: b.statuId, hedefStatuId, kaynakKalite, hedefKalite: enKotuKalite(kalite, kaynakKalite), miktar: al });
    kalan -= al;
  }
  return { donusumler, giris: kalan, geriAlinacaklar: [] };
}
// Toplamı azaltırken: azalacak sayımın lotunda yeterli parça bu istasyonda yok; başka lottan düşülmez.
export const LOT_PARCASI_YERINDE_DEGIL = 'Bu lotun parçası istasyonda değil (sevk edilmiş, taşınmış ya da kullanılmış).';
// STK-U2: sağlam azalışı yalnız adımın statüsünde istasyonda kalan ve yoldaki teslime ayrılmamış miktardan düşülür; teslim edilen
// (yoldaki ya da alınan) sayı kilitlidir, fazlası reddedilir (null). Düşüş önce o partideki dönüşümü geri çevirir, kalanı üretim
// girişinden geri alınır. Önce sayımın kalite durumundaki parça düşülür (karar bekleyen düzeltme karar bekleyenden); kalite geri çevrilmez.
export function sayimAzalisPlani(
  azalis: bigint, hedefStatuId: number | null, bakiyeler: readonly IstasyonEmirBakiyesi[],
  donusumler: readonly { partiId: number; oncekiStatuId: number | null; miktar: string }[], kalite: KaliteDurumu = 'serbest', tavanlar: readonly KaliteTavani[] = [],
): SayimYansimaPlani | null {
  const adimdaki = bakiyeler.filter((b) => b.statuId === hedefStatuId);
  adimdaki.sort((a, b) => Number((b.kaliteDurumu ?? 'serbest') === kalite) - Number((a.kaliteDurumu ?? 'serbest') === kalite));
  const tavan = kaliteTavanlariyla(tavanlar);
  const geri = new Map(donusumler.map((d) => [`${d.partiId}:${String(d.oncekiStatuId)}`, binde(d.miktar)]));
  const plan: SayimYansimaPlani = { donusumler: [], giris: 0n, geriAlinacaklar: [] };
  let kalan = azalis;
  for (const b of adimdaki) {
    if (kalan <= 0n) break;
    const k = b.kaliteDurumu ?? 'serbest';
    let al = tavan(k, serbest(b) < kalan ? serbest(b) : kalan);
    kalan -= al;
    for (const d of donusumler) {
      if (al <= 0n) break;
      if (d.partiId !== b.partiId) continue;
      const anahtar = `${d.partiId}:${String(d.oncekiStatuId)}`;
      const acik = geri.get(anahtar) ?? 0n;
      const cevir = acik < al ? acik : al;
      if (cevir <= 0n) continue;
      plan.donusumler.push({ partiId: b.partiId, kaynakStatuId: hedefStatuId, hedefStatuId: d.oncekiStatuId, kaynakKalite: k, hedefKalite: k, miktar: cevir });
      geri.set(anahtar, acik - cevir);
      al -= cevir;
    }
    if (al > 0n) plan.geriAlinacaklar.push({ partiId: b.partiId, statuId: hedefStatuId, kaliteDurumu: k, miktar: al });
  }
  return kalan > 0n ? null : plan;
}
// 5345: geri almada bir kalite sınıfından en çok alınacak miktar (azalisPayi). Dönen işlev istenenin izin verilen kısmını verir ve tavandan düşer.
export interface KaliteTavani { kapsar: (kalite: KaliteDurumu) => boolean; enCok: bigint }
export function kaliteTavanlariyla(tavanlar: readonly KaliteTavani[]): (kalite: KaliteDurumu, istenen: bigint) => bigint {
  const kalanlar = tavanlar.map((t) => ({ ...t }));
  return (kalite, istenen) => {
    const uyan = kalanlar.filter((t) => t.kapsar(kalite));
    const m = uyan.reduce((x, t) => (t.enCok < x ? t.enCok : x), istenen);
    if (m <= 0n) return 0n;
    for (const t of uyan) t.enCok -= m;
    return m;
  };
}

// 5231: bölünme ailesinde bir işin son adımda sayabileceği, henüz sayılmamış mevcut parça. Kol önce kendi elindekini, yetmezse üst işinkini
// harcar; kardeşlerin üst işten aldığı ve saydığı üst işin payından düşer. Üste katılmış kolun parçası katıldığı işindir (4335).
export interface DonenPayi { id: number; ustleri: readonly number[]; katildigi: number | null; eldeki: bigint; usttenAlinan: bigint; sayilan: bigint }
export function sayilmamisDonen(emirId: number, paylar: readonly DonenPayi[]): bigint {
  const kalan = new Map(paylar.map((p) => [p.id, p.eldeki - p.sayilan]));
  const ekle = (id: number | undefined, m: bigint): void => { if (id !== undefined) kalan.set(id, (kalan.get(id) ?? 0n) + m); };
  for (const p of [...paylar].sort((a, b) => b.ustleri.length - a.ustleri.length)) {
    const k = kalan.get(p.id)!;
    ekle(p.ustleri[0], -p.usttenAlinan);
    if (p.katildigi !== null && p.katildigi !== p.id) { ekle(p.katildigi, k); kalan.set(p.id, 0n); }
    else if (k < 0n && p.ustleri.length > 0) { ekle(p.ustleri[0], k); kalan.set(p.id, 0n); }
  }
  return [emirId, ...paylar.find((p) => p.id === emirId)?.ustleri ?? []].reduce((t, id) => { const k = kalan.get(id) ?? 0n; return k > 0n ? t + k : t; }, 0n);
}

// ---- Hazırlık (toplama ve istek birleşik) ----------------------------------------------------------------------------------
// STK-H1: açık hazırlık listesindeki istek tek başına teslim edilmez ve başka listeye girmez.
// 4927: kapanan emrin isteği düşer. Üstüne ya da başka partiye katılan emrin parçası orada sürer, isteği açık kalır (4673); elle üst
// emrine dönen partininki düşer. Elle dönen parti yarım adımla kapanır, kendiliğinden katılan kolun adımları bitmiştir.
export function kapananEmrinIstegiDuserMi(e: { durum: string; ustEmirId: number | null; siradakiIsEmriId: number | null }, katildigiEmirId: number | null): boolean {
  if (e.durum !== 'bitti' && e.durum !== 'iptal') return false;
  return katildigiEmirId === null || (katildigiEmirId === e.ustEmirId && e.siradakiIsEmriId !== null);
}
export function istekListeEngeli(istek: { toplamaNo?: string | null; toplamaDurumu?: string | null }): string | null {
  return istek.toplamaDurumu === 'topluyor' ? `İstek ${istek.toplamaNo ?? 'bir'} hazırlık listesinde; liste karşılar.` : null;
}
// STK-H2: adımda planlanandan az toplanabilir (kısmi), fazlası toplanmaz; sıfır toplanmaz.
export function adimMiktarEngeli(planlanan: string, toplanan: string): string | null {
  const t = binde(toplanan);
  if (t <= 0n) return 'Toplanan miktar sıfırdan büyük olmalı.';
  if (t > binde(planlanan)) return `Bu gözden en çok ${bindenMetin(binde(planlanan))} toplanır; fazlası için yeni liste açın.`;
  return null;
}
// STK-H4: liste bitince toplanan miktar, aynı malzemenin istekleri arasında açılış sırasıyla dağıtılır; bir isteğe istediğinden
// fazlası yazılmaz. Hiç karşılanamayan istek açık kalır (listeden çıkar, yeniden listelenebilir).
export function istekKarsilamalari(istekler: readonly { id: number; malzemeId: number; miktar: string }[], toplanan: ReadonlyMap<number, string>): Map<number, string> {
  const kalan = new Map([...toplanan].map(([m, t]) => [m, binde(t)]));
  const sonuc = new Map<number, string>();
  for (const i of istekler) {
    const eldeki = kalan.get(i.malzemeId) ?? 0n;
    const verilen = eldeki < binde(i.miktar) ? eldeki : binde(i.miktar);
    if (verilen <= 0n) continue;
    sonuc.set(i.id, bindenMetin(verilen));
    kalan.set(i.malzemeId, eldeki - verilen);
  }
  return sonuc;
}

// ---- İstasyon sepeti: sonraki istasyon (kart #1353) ---------------------------------------------------------------------------
// Parçanın bulunduğu adım, rotada bu istasyondaki adımlardan statüsü parçanınkiyle eşleşendir; statüsüz parça son işlenmiş hâldir
// (istasyondaki son adım). Aynı istasyondaki ardışık adım teslim istemez: rotada hemen sonraki adım bu istasyondaysa parça sepette kalır
// ve sonuç o adımı adıyla söyler (4565); fason sonucu da adımı taşır ki ileti gerçek sonraki adımı yazsın.
// 4755: ugramaz adım (hatalı parçanın kalite ve rework adımı, yerine tekrar adımı geçen adım) sonraki yer değildir ve parçanın çıktığı adım
// sayılmaz; parça yalnız böyle bir adımın istasyonundaysa (elle taşınmış) bütün rotaya bakılır.
export interface SepetAdimi { sira: number; opNo: number; istasyonId: number | null; statuId: number | null; ad?: string | null; ugramaz?: boolean; onculler?: readonly number[] | null }
export interface SonrakiAdim { opNo: number; ad: string | null }
export type SonrakiIstasyon = { istasyonId: number; opNo: number } | { yok: 'son-adim' | 'rota-disi' } | { yok: 'fason' | 'ayni-istasyon'; adim: SonrakiAdim; cikisOpNo: number };
export function sonrakiIstasyon(adimlar: readonly SepetAdimi[], buradakiIstasyonId: number, parcaStatuId: number | null): SonrakiIstasyon {
  const yol = adimlar.filter((a) => a.ugramaz !== true);
  const sonuc = yoldaSonraki(yol, buradakiIstasyonId, parcaStatuId);
  return 'yok' in sonuc && sonuc.yok === 'rota-disi' && yol.length < adimlar.length ? yoldaSonraki(adimlar, buradakiIstasyonId, parcaStatuId) : sonuc;
}
function yoldaSonraki(adimlar: readonly SepetAdimi[], buradakiIstasyonId: number, parcaStatuId: number | null): SonrakiIstasyon {
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  const burada = sirali.flatMap((a, i) => (a.istasyonId === buradakiIstasyonId ? [i] : []));
  if (burada.length === 0) return { yok: 'rota-disi' };
  const eslesen = parcaStatuId === null ? burada.at(-1)! : burada.find((i) => sirali[i]!.statuId === parcaStatuId);
  if (eslesen === undefined) return { yok: 'rota-disi' };
  const sonraki = sirali[eslesen + 1];
  if (sonraki === undefined) return { yok: 'son-adim' };
  const adim = { opNo: sonraki.opNo, ad: sonraki.ad ?? null };
  const cikisOpNo = sirali[eslesen]!.opNo;
  if (sonraki.istasyonId === buradakiIstasyonId) return { yok: 'ayni-istasyon', adim, cikisOpNo };
  return sonraki.istasyonId === null ? { yok: 'fason', adim, cikisOpNo } : { istasyonId: sonraki.istasyonId, opNo: sonraki.opNo };
}

// 4909: planlı birleşmeli kolun son adımından çıkan parça üst emirdeki birleşme adımına gider; kol bitmeden de yeri odur. Oraya varan parça kol
// katılana kadar kolun emrinde görünür, kolun rotasında o istasyon yoktur: burada işlenecektir. Birleşme adımı fason ya da istasyonsuzsa yer
// kol katılınca belli olur, son adım sayılır.
export function kolunSonrakiYeri(s: SonrakiIstasyon, adimlar: readonly SepetAdimi[], birlesme: SepetAdimi | null, buradakiIstasyonId: number): SonrakiIstasyon {
  if (birlesme === null || birlesme.istasyonId === null || !('yok' in s) || (s.yok !== 'son-adim' && s.yok !== 'rota-disi')) return s;
  if (s.yok === 'rota-disi' && adimlar.some((a) => a.istasyonId === buradakiIstasyonId)) return s;
  if (birlesme.istasyonId === buradakiIstasyonId) {
    return { yok: 'ayni-istasyon', adim: { opNo: birlesme.opNo, ad: birlesme.ad ?? null }, cikisOpNo: [...adimlar].sort((a, b) => a.sira - b.sira).at(-1)?.opNo ?? birlesme.opNo };
  }
  return s.yok === 'son-adim' ? { istasyonId: birlesme.istasyonId, opNo: birlesme.opNo } : s;
}

// 4842: işlenmemiş hammadde son işlenmiş hâl değildir. Buradaki adımı onu girdi alan ilk adımdır (girdiOpNolari; rotada hiçbiri almıyorsa buradaki
// ilk adım); sonraki yer o adımla başlayan aynı istasyondaki kesintisiz sıranın ardıdır. İstasyona rotada ikinci kez dönülüyorsa ilk
// işlemden sonraki fason adım böyle görünür. Buradaki yer istasyon değilse (depo) sonraki yer o adımın kendisidir.
export function hammaddeninSonrakiYeri(adimlar: readonly SepetAdimi[], buradakiIstasyonId: number | null, girdiOpNolari: ReadonlySet<number>): SonrakiIstasyon {
  const yol = adimlar.filter((a) => a.ugramaz !== true).sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  const aday = buradakiIstasyonId === null ? yol : yol.filter((a) => a.istasyonId === buradakiIstasyonId);
  if (aday.length === 0) return { yok: 'rota-disi' };
  const alir = (a: SepetAdimi): boolean => girdiOpNolari.has(a.opNo);
  // Buradaki adımlar almıyor ama rotada alan varsa (burada çıkan yarı mamul, başka adımın malzemesi) gideceği yer o adımdır.
  const baskaAlan = aday.some(alir) ? undefined : yol.find(alir);
  const ilk = baskaAlan ?? aday.find(alir) ?? aday[0]!;
  const dogrudan = buradakiIstasyonId === null || baskaAlan !== undefined;
  let i = yol.indexOf(ilk);
  if (!dogrudan) while (yol[i + 1]?.istasyonId === buradakiIstasyonId) i += 1;
  const sonraki = dogrudan ? ilk : yol[i + 1];
  if (sonraki === undefined) return { yok: 'son-adim' };
  return sonraki.istasyonId === null ? { yok: 'fason', adim: { opNo: sonraki.opNo, ad: sonraki.ad ?? null }, cikisOpNo: yol[baskaAlan === undefined ? i : Math.max(0, i - 1)]!.opNo } : { istasyonId: sonraki.istasyonId, opNo: sonraki.opNo };
}

// Dallı rotada adımın ardı, onu öncül gösteren adımdır; öncül listesi olmayan adım (null) rotada kendinden hemen önceki adımı izler.
// Uğramadığı adımın yerine onun ardı gelir. Birden çok ardıl varsa sırası önde olan yazılır.
function ardil(adimlar: readonly SepetAdimi[], a: SepetAdimi): SepetAdimi | undefined {
  const sirali = [...adimlar].sort((x, y) => x.sira - y.sira || x.opNo - y.opNo);
  const bekleyenler = [a];
  for (const x of bekleyenler) {
    const sonra = sirali.filter((y, n) => (y.onculler == null ? sirali[n - 1] === x : y.onculler.includes(x.opNo) && sirali.indexOf(x) < n));
    const sonraki = sonra.find((y) => y.ugramaz !== true);
    if (sonraki !== undefined) return sonraki;
    bekleyenler.push(...sonra);
  }
  return undefined;
}
// 5349: bilinen adımdan çıkan parçanın rotadaki sonraki adımı; rotanın sonundaysa null.
export function adimdanSonraki(adimlar: readonly SepetAdimi[], opNo: number): SepetAdimi | null {
  const adim = adimlar.find((a) => a.opNo === opNo);
  return adim === undefined ? null : ardil(adimlar, adim) ?? null;
}
// 5349: hatalı parça için eklenen kalite, rework ve tekrar adımları yalnız o parçanın yoludur; kabul edilen parça onlara uğramaz. Çıkarılan
// adımı bekleyen, onun yerine hatalı adımı bekler. kokler: eklenen adım -> parçanın ayrıldığı adım.
export const eklenenAdiminKoku = (isEmriId: number, kokler: ReadonlyMap<number, number>): number => {
  let id = isEmriId;
  for (let n = 0; n < 20; n += 1) {
    const kok = kokler.get(id);
    if (kok === undefined || kok === id) return id;
    id = kok;
  }
  return id;
};
export function eklenenAdimlarsiz<T extends SepetAdimi & { id: number }>(adimlar: readonly T[], kokler: ReadonlyMap<number, number>): T[] {
  const kokOpu = new Map(adimlar.filter((a) => kokler.has(a.id)).map((a) => [a.opNo, adimlar.find((x) => x.id === eklenenAdiminKoku(a.id, kokler))?.opNo ?? null]));
  return adimlar.filter((a) => !kokler.has(a.id)).map((a) => (a.onculler == null ? a
    : { ...a, onculler: [...new Set(a.onculler.flatMap((op) => { const kok = kokOpu.get(op); return kok === undefined ? [op] : kok === null || kok === a.opNo ? [] : [kok]; }))] }));
}
// 5115: kendi kartına çıkan ara parça statü taşımaz; hangi adımdan çıktığı kartından bilinir (ciktiOpNolari: bu kartı çıkaran adımlar). Buradan
// çıktıysa sonraki yer o adımın ardıdır. Başka yerde çıkıp buraya geldiyse ondan sonraki buradaki adımda işlenecektir, sonraki yer onun
// ardıdır. Kartı hiçbir adım çıkarmıyorsa ya da buradan sonrasında adım yoksa null: sonrakiIstasyon geçerlidir.
export function ciktininSonrakiYeri(adimlar: readonly SepetAdimi[], buradakiIstasyonId: number, ciktiOpNolari: ReadonlySet<number>): SonrakiIstasyon | null {
  const cikaran = adimlar.filter((a) => a.ugramaz !== true && ciktiOpNolari.has(a.opNo)).sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  const burada = (a: SepetAdimi | undefined): boolean => a?.istasyonId === buradakiIstasyonId;
  let adim = cikaran.findLast(burada);
  if (adim === undefined) {
    adim = cikaran.at(-1);
    while (adim !== undefined && !burada(adim)) adim = ardil(adimlar, adim);
    if (adim === undefined) return null;
    for (let s = ardil(adimlar, adim); s !== undefined && burada(s); s = ardil(adimlar, s)) adim = s;
  }
  const sonraki = ardil(adimlar, adim);
  if (sonraki === undefined) return { yok: 'son-adim' };
  const yazilan = { opNo: sonraki.opNo, ad: sonraki.ad ?? null };
  if (burada(sonraki)) return { yok: 'ayni-istasyon', adim: yazilan, cikisOpNo: adim.opNo };
  return sonraki.istasyonId === null ? { yok: 'fason', adim: yazilan, cikisOpNo: adim.opNo } : { istasyonId: sonraki.istasyonId, opNo: sonraki.opNo };
}

// 4750: üretim lotunun hammaddesi emrin partisindedir, bu yüzden rotada görünür; istasyonda henüz işlenmemişse sonraki istasyona gitmez.
// İstasyondaki son adım parçaya statü veriyorsa statüsüz satır işlenmemiştir; vermiyorsa işlenmiş parça da statüsüz kalır, ayırt edilemez.
// Emrin ürünü statüsüz de bitmiş parçadır. Parçanın uğramadığı kalite ve rework adımı son adım sayılmaz (sonrakiIstasyon ile aynı).
export function islenmemisGirdi(x: { koken: 'uretim' | 'teslim' | null; malzemeId: number; statuId: number | null }, urunId: number, adimlar: readonly SepetAdimi[], buradakiIstasyonId: number): boolean {
  if (x.koken !== 'teslim' || x.statuId !== null || x.malzemeId === urunId) return false;
  const son = (l: readonly SepetAdimi[]) => l.filter((a) => a.istasyonId === buradakiIstasyonId).sort((a, b) => a.sira - b.sira || a.opNo - b.opNo).at(-1);
  return ((son(adimlar.filter((a) => a.ugramaz !== true)) ?? son(adimlar))?.statuId ?? null) !== null;
}

// 4570: teslimsiz üretim etiketinin adedi satırın etiketsiz kalanıdır (sepetteki eksi açık etiketli pay). Açık pay sepeti aşarsa (sayım
// düzeltmesi) kalan sıfırdır, fazlası satırda "etiketi fazla" diye görünür; otomatik silinmez. İstenen kalanı aşarsa ileti döner.
export const URETIM_ETIKETI_KALANI = (kalan: string): string => `Bu satırın etiketsiz kalanı ${kalan}.`;
export function etiketsizKalan(sepetteki: string, acikEtiketli: string): bigint {
  const k = binde(sepetteki) - binde(acikEtiketli);
  return k > 0n ? k : 0n;
}
export function uretimEtiketiAdedi(sepetteki: string, acikEtiketli: string, istenen: string | undefined): { miktar: bigint } | { hata: string } {
  const kalan = etiketsizKalan(sepetteki, acikEtiketli);
  const m = istenen === undefined ? kalan : binde(istenen);
  if (kalan <= 0n || m <= 0n || m > kalan) return { hata: URETIM_ETIKETI_KALANI(bindenMetin(kalan)) };
  return { miktar: m };
}
// 5348: etiketli parça satırdan teslimsiz de çıkar (aynı istasyonda sonraki adımda işlenir, hurda olur, taşınır); çıkan parça etiketin açık
// payından düşer, yoksa sonradan sayılan etiketsiz parça onun yerine sayılıp kâğıtsız kalırdı. Çıkan, o anda basılmış etiketlerin en
// eskisinden düşer; sığmayan sonrakine geçer. Yanılırsa bir etiket fazla basılır. Emirsiz çıkış (sayım eksiği) her işin etiketinden düşer.
// Sayım geri alınınca parça gittiği satırdan ters yönde döner: dönüş, aynı yere en son çıkanı siler. Yeni sayılan parçanın çıkışı olmadığından
// payı açmaz.
export interface EtiketCikisi { emirId: number | null; an: number; miktar: bigint; karsi: string | null; donus: boolean }
function donusleriDus(hareketler: readonly EtiketCikisi[]): EtiketCikisi[] {
  const cikislar: EtiketCikisi[] = [];
  for (const h of [...hareketler].sort((a, b) => a.an - b.an)) {
    if (!h.donus) { cikislar.push({ ...h }); continue; }
    let kalan = h.miktar;
    for (const c of cikislar.filter((x) => x.karsi !== null && x.karsi === h.karsi && x.emirId === h.emirId).reverse()) {
      const m = c.miktar < kalan ? c.miktar : kalan;
      c.miktar -= m;
      kalan -= m;
    }
  }
  return cikislar;
}
export function yerindeCikanlariDus<T extends { emirId: number; an: number; acik: bigint }>(etiketler: readonly T[], hareketler: readonly EtiketCikisi[]): T[] {
  const sonuc = etiketler.map((e) => ({ ...e }));
  for (const c of donusleriDus(hareketler)) {
    let kalan = c.miktar;
    for (const e of sonuc) {
      if (e.acik <= 0n || e.an >= c.an || (c.emirId !== null && c.emirId !== e.emirId)) continue;
      const m = e.acik < kalan ? e.acik : kalan;
      e.acik -= m;
      kalan -= m;
    }
  }
  return sonuc;
}
// 4570 D3: teslim satırın açık etiketli payından önce düşer; pay en eski etiketten dağıtılır. Döner: etiket -> bağlanan (binde) ve etiketsiz kalan.
export function etiketPayiDagit(teslim: bigint, acik: readonly { etiketId: number; acik: bigint }[]): { baglar: { etiketId: number; miktar: bigint }[]; etiketsiz: bigint } {
  const baglar: { etiketId: number; miktar: bigint }[] = [];
  let kalan = teslim;
  for (const e of [...acik].sort((a, b) => a.etiketId - b.etiketId)) {
    if (kalan <= 0n) break;
    if (e.acik <= 0n) continue;
    const m = e.acik < kalan ? e.acik : kalan;
    baglar.push({ etiketId: e.etiketId, miktar: m });
    kalan -= m;
  }
  return { baglar, etiketsiz: kalan };
}

// 4481 D2: partisinin emri olmayan statülü stok (satın alma partisi aynı partide statü değiştirerek ilerler) emre yalnız rezervle bağlıdır.
// Rezerv konumsuzdur (malzeme, statü, emir): her emrin kalan rezervi malzeme ve statünün emirsiz satırlarına bütün konumlarda bir kez dağıtılır.
// 4700: her emir önce kendi ürettiği parçanın durduğu satırdan alır (`kendi`: satır ve emir başına net). Yetmezse rezervin kalanı öteki
// satırlardan karşılanır; kapanmış emrin artığı bir emrin kendi parçasının yerine geçmez. İki geçişte de satırlar verilen sırayla (en eski
// giriş önce), emirler küçük kimliktendir. Bir satıra düşen paylar satırın miktarını, bir emrin payları rezervini aşmaz; aynı rezerv iki
// konumda iki kez görünmez (Risk U1). Döner: satır kimliği -> emir payları (binde).
// 4822: teslim alınmadan sayılan parça (`eksi`: emrin duran açık eksisi) ayrılandan düşmüştür ama ürettiği satırda durur. Pay o kadar büyür;
// emrin satırlardaki kendi netini aşan kısmı büyütmez (üretilmeden sayılan) ve yalnız kendi satırlarından alınır, öteki satırlara geçmez.
export interface EmirPayi { uretimEmriId: number; miktar: bigint }
// 4980: ayrılan kolun parçası geldiği emrin adıyla durur; kol onu kendi adıyla harcadığında satırdaki neti eksiye düşer. O kadarı, en yakınından
// başlayarak geldiği emirlerin netinden gider. Onların netini aşan kısım kolun kendi eksisi olarak kalır.
export function kolEksisiUstten(netler: ReadonlyMap<number, bigint>, ustleri: (emir: number) => readonly number[]): Map<number, bigint> {
  const m = new Map(netler);
  for (const kol of netler.keys()) {
    for (const ust of ustleri(kol)) {
      const eksi = -m.get(kol)!;
      const duran = m.get(ust) ?? 0n;
      const al = eksi < duran ? eksi : duran;
      if (al <= 0n) continue;
      m.set(kol, al - eksi);
      m.set(ust, duran - al);
    }
  }
  return m;
}
// 5283: birlikte bölünmüş emirlerin satırdaki neti, aileye düşen düzeltme (payindanGidenler) emirlere yazılmış. Kolun harcadığı üstünden düşer;
// bağışlanan önce eksisi olana, kalanı ilk emre yazılır; eksilen son emirden başlar.
export function aileNetleri(netler: ReadonlyMap<number, bigint>, duzeltme: bigint, ustleri: (emir: number) => readonly number[]): Map<number, bigint> {
  const m = new Map([...kolEksisiUstten(netler, ustleri)].sort(([a], [b]) => a - b));
  let kalan = duzeltme;
  const yaz = (emir: number, x: bigint): void => { m.set(emir, m.get(emir)! + x); kalan -= x; };
  const emirler = [...m.keys()];
  for (const e of emirler) if (kalan > 0n && m.get(e)! < 0n) yaz(e, -m.get(e)! < kalan ? -m.get(e)! : kalan);
  if (kalan > 0n && emirler.length > 0) yaz(emirler[0]!, kalan);
  for (const e of emirler.reverse()) if (kalan < 0n && m.get(e)! > 0n) yaz(e, -m.get(e)! > kalan ? -m.get(e)! : kalan);
  return m;
}
// 5109: emri olmayan red ya da karar bekleyen satırdan emrin alabileceği. netler: satırdaki emirler, bu kaliteye ilk giren önce; red bu kalitedeki,
// acik serbest ve şartlıdaki neti. acik (satır): serbest ve şartlı bakiye, eksiyse eksi.
// Netler satırı aşıyorsa fazlası başkasının harcadığı eski parçadır, ilk girenden düşer. Emirsiz hareketle (uygunsuzluk) red olan parçanın sahibi
// yazmaz: işlerin serbestteki neti orada duranı aşıyorsa aşan kısım onlarındır ve parçası olan işlerin hepsi ona uzanabilir; kalan sahipsizdir.
export interface RedSatiri { red: bigint; acik: bigint; netler: readonly { uretimEmriId: number; red: bigint; acik: bigint }[] }
// aile: aynı bölünmüş işin öteki emirleri ve daha sayacakları (ayrılan). Onların adıyla duran redden, orada duran sağlamı da sayılınca beklemedikleri alınır:
// kol kendi payını aileden aldıysa adına yazılı red kalan üyenindir.
export function reddenAlinabilir(s: RedSatiri, emirler: readonly number[], aile: ReadonlyMap<number, bigint> = new Map()): bigint {
  const arti = (x: bigint): bigint => (x > 0n ? x : 0n);
  const enAz = (x: bigint, y: bigint): bigint => (x < y ? x : y);
  let fazla = arti(s.netler.reduce((t, n) => t + arti(n.red), 0n) - s.red);
  let [sahipli, kendi] = [0n, 0n];
  for (const n of s.netler) {
    const dusen = enAz(arti(n.red), fazla);
    fazla -= dusen;
    sahipli += arti(n.red) - dusen;
    const bekler = emirler.includes(n.uretimEmriId) ? 0n : aile.get(n.uretimEmriId);
    if (bekler !== undefined) kendi += arti(arti(n.red) - dusen - arti(bekler - arti(n.acik)));
  }
  const yazmayan = s.red - sahipli;
  const islerin = enAz(yazmayan, arti(s.netler.reduce((t, n) => t + n.acik, 0n) - s.acik));
  const bendeki = s.netler.reduce((t, n) => (emirler.includes(n.uretimEmriId) ? t + arti(n.acik) : t), 0n);
  return kendi + (yazmayan - islerin) + enAz(islerin, bendeki);
}
export function emirsizStatuPaylari(
  satirlar: readonly { id: number; miktar: bigint; artan?: bigint }[], rezervler: readonly (EmirPayi & { eksi?: bigint })[], kendi: ReadonlyMap<number, readonly EmirPayi[]> = new Map(),
): Map<number, EmirPayi[]> {
  const satirKalani = satirlar.map((x) => (x.miktar > 0n ? x.miktar : 0n));
  const kendisi = (satirId: number, emir: number): bigint => kendi.get(satirId)?.find((k) => k.uretimEmriId === emir)?.miktar ?? 0n;
  const emirler = [...rezervler].sort((a, b) => a.uretimEmriId - b.uretimEmriId).map((r) => {
    const ayrilan = r.miktar > 0n ? r.miktar : 0n;
    const sahipsizi = satirlar.reduce((t, x) => { const m = x.miktar > 0n ? kendisi(x.id, r.uretimEmriId) : 0n; return m > 0n ? t + m : t; }, 0n) - ayrilan;
    const eksi = r.eksi ?? 0n;
    const ek = eksi < sahipsizi ? eksi : sahipsizi;
    return { id: r.uretimEmriId, ayrilan, kalan: ayrilan + (ek > 0n ? ek : 0n) };
  });
  const paylar = satirlar.map(() => new Map<number, bigint>());
  const dagit = (istenen: (satirId: number, e: { id: number; kalan: bigint }, kalan: bigint, artan: bigint) => bigint): void => {
    for (const e of emirler) {
      for (const [i, x] of satirlar.entries()) {
        const al = [istenen(x.id, e, satirKalani[i]!, x.artan ?? 0n), satirKalani[i]!, e.kalan].reduce((a, b) => (b < a ? b : a));
        if (al <= 0n) continue;
        satirKalani[i] = satirKalani[i]! - al;
        e.kalan -= al;
        paylar[i]!.set(e.id, (paylar[i]!.get(e.id) ?? 0n) + al);
      }
    }
  };
  dagit((satirId, e) => kendisi(satirId, e.id));
  for (const e of emirler) if (e.kalan > e.ayrilan) e.kalan = e.ayrilan;
  // Bitmiş işten artan parça (4985) onaysız kullanılmaz: yeri bilinmeyen ayrılan önce öteki parçalarda aranır.
  dagit((_, e, kalan, artan) => (kalan - artan < e.kalan ? kalan - artan : e.kalan));
  dagit((_, e) => e.kalan);
  return new Map(satirlar.flatMap((x, i) => (paylar[i]!.size === 0 ? []
    : [[x.id, [...paylar[i]!].map(([uretimEmriId, miktar]) => ({ uretimEmriId, miktar })).sort((a, b) => a.uretimEmriId - b.uretimEmriId)] as const])));
}

// 4835: emirsiz lottaki şartlı satırın hareketleri sırayla okunur; emri yazılmamış çıkış da payları değiştirir. Üç torba tutulur: her emrin
// kesin payı, kesin sahipsiz, belirsiz (hangi açık emrin olduğu bilinmeyen); toplamları satırın bakiyesidir, belirsiz ile sahipsiz tek
// "emirsiz"dir. Emrin çıkışı kendi payından başlar; kolda geldiği emirlerin payı (4980), sonra sahipsiz, kapanmış emrin artığı, en son açık
// emirlerin payı gider.
export interface SartliHareket { emirId: number | null; miktar: bigint }
export function sartliHareketPaylari(
  hareketler: Iterable<SartliHareket>, kapali: ReadonlySet<number> = new Set(), ustleri: (emir: number) => readonly number[] = () => [],
): { kesin: Map<number, bigint>; emirsiz: bigint } {
  const kesin = new Map<number, bigint>();
  let [sahipsiz, belirsiz, acik] = [0n, 0n, 0n];
  const enCok = (eldeki: bigint, istenen: bigint): bigint => (eldeki < istenen ? eldeki : istenen);
  // Kimin parçasının gittiği bilinmeyen çıkış: gruptaki her emirde en az kalabilecek olan kesindir, gerisi belirsizdir.
  const belirsizCikis = (grup: 'kapali' | 'acik', eldeki: bigint, m: bigint): { giden: bigint; belirsiz: bigint } => {
    if (m === 0n) return { giden: 0n, belirsiz: eldeki };
    const emirler = [...kesin].filter(([e]) => kapali.has(e) === (grup === 'kapali'));
    const toplam = emirler.reduce((t, [, x]) => t + x, eldeki);
    const giden = enCok(toplam, m);
    let kalan = toplam - giden;
    if (giden > 0n) {
      for (const [e, x] of emirler) kesin.set(e, x - enCok(x, giden));
    }
    for (const [e] of emirler) kalan -= kesin.get(e)!;
    return { giden, belirsiz: kalan };
  };
  for (const { emirId, miktar } of hareketler) {
    if (emirId !== null && !kesin.has(emirId)) kesin.set(emirId, 0n);
    if (miktar >= 0n) {
      const kapanan = enCok(acik, miktar);
      acik -= kapanan;
      if (emirId === null) sahipsiz += miktar - kapanan;
      else kesin.set(emirId, kesin.get(emirId)! + miktar - kapanan);
      continue;
    }
    let kalan = -miktar;
    for (const e of emirId === null ? [] : [emirId, ...ustleri(emirId)]) {
      const pay = enCok(kesin.get(e) ?? 0n, kalan);
      if (pay <= 0n) continue;
      kesin.set(e, kesin.get(e)! - pay);
      kalan -= pay;
    }
    const s = enCok(sahipsiz, kalan);
    sahipsiz -= s;
    kalan -= s;
    // Kapanmış emrin artığında kimin olduğu bilinmeyen pay hiçbir açık emrin değildir: sahipsizdir.
    const k = belirsizCikis('kapali', 0n, kalan);
    sahipsiz += k.belirsiz;
    kalan -= k.giden;
    if (emirId !== null) {
      const b = enCok(belirsiz, kalan);
      belirsiz -= b;
      kalan -= b;
    }
    const a = belirsizCikis('acik', belirsiz, kalan);
    belirsiz = a.belirsiz;
    acik += kalan - a.giden;
  }
  return { kesin, emirsiz: sahipsiz + belirsiz - acik };
}
// Payların satırın serbestini aşmayan hâli (bakiye ile hareketler ayrı okunur); artan parça hiçbir emrin değildir.
export function sartliSatirPaylari(serbest: bigint, paylar: readonly EmirPayi[]): EmirPayi[] {
  let kalan = serbest;
  const sonuc: EmirPayi[] = [];
  for (const p of [...paylar].sort((a, b) => a.uretimEmriId - b.uretimEmriId)) {
    const miktar = p.miktar < kalan ? p.miktar : kalan;
    if (miktar <= 0n) continue;
    kalan -= miktar;
    sonuc.push({ uretimEmriId: p.uretimEmriId, miktar });
  }
  return sonuc;
}

// ---- Terminal üretim girişi: adımın girdisi ve çıktısı ------------------------------------------------------------------------
// Bir adet için reçete miktarı (dört ondalık) x adet (binde); stoğun üç ondalığına yukarı yuvarlanır (eksik düşülmez).
// bolen (1532 a, 1333 a): dal adımında reçete miktarı mamul başınadır, adım ise mamul başına çarpan kadar parça işler; bir parçanın
// miktarı çarpana bölünür. Bölme çarpımdan sonra yapılır, yuvarlama bir kez.
// onceki (1554 a): adımda bu sayımdan önce sayılan adet (binde). Sayım parça parça gelir; her parça ayrı yukarı yuvarlansa toplam, aynı
// adedin tek sayımından fazla düşer (çarpan 3'te üç tek sayım 1,002, tek sayım 1,000). Miktar, toplam adedin yuvarlanmış miktarından
// öncekinin yuvarlanmış miktarı çıkarılarak bulunur: sayımlar toplamı tek sayıma eşittir, geri alma aynı farkı tersler.
// 4000: taşınan stok miktarının karşıladığı tam adet (en çok `adet`). Miktar adetMiktari ile yukarı yuvarlandığı için bölme değil, istenenin
// miktarıyla karşılaştırma yapılır: tam taşımada eksik adet çıkmaz.
// 5027: aynı işin parça parça taşınanında önceki adet de verilir, eksik yuvarlama payını aşmıyorsa parça tamdır.
export function tasinanAdet(tasinan: bigint, adet: number, birimMiktar: string, onceki = 0n, hareket = 0): number {
  const olan = tasinan <= 0n ? tasinan : tasinan + yuvarlamaPayi(birimMiktar, hareket);
  const miktari = (n: number): bigint => adetMiktari(BigInt(n) * 1000n, birimMiktar, 1, onceki);
  if (olan >= miktari(adet)) return adet;
  let alt = 0;
  let ust = adet;
  while (alt < ust) {
    const orta = Math.ceil((alt + ust) / 2);
    if (miktari(orta) <= olan) alt = orta; else ust = orta - 1;
  }
  return alt;
}
// 5027: parça parça hareketin miktarı toplamın farkıdır; ayrı ayrı yuvarlanmış (eski) hareketler ise hareket başına bir binde kadar kayar.
// Pay bu kaymadır (onda bir binde), yarım parçayı aşmaz: gerçekten eksik parça var görünmez. Üç haneli birimde yuvarlama yoktur, pay sıfırdır.
function kayma(birimMiktar: string, hareket: number): bigint {
  const b = birimOku(birimMiktar);
  if (hareket <= 0 || b.onBinde <= 0n || b.onBinde % (10n * b.payda) === 0n) return 0n;
  const pay = BigInt(hareket) * 10n;
  const yarim = b.onBinde / (2n * b.payda);
  return pay < yarim ? pay : yarim;
}
export const yuvarlamaPayi = (birimMiktar: string, hareket: number): bigint => kayma(birimMiktar, hareket) / 10n;
// Miktarın karşıladığı tam adet. Adedin miktarı toplamda yukarı yuvarlanır; bir adedin yuvarlanmışına bölmek kesirli birimde adet düşürür.
export function tamAdetSayisi(miktar: bigint, birimMiktar: string, hareket = 0): bigint {
  const { onBinde, payda } = birimOku(birimMiktar);
  return miktar <= 0n || onBinde <= 0n ? 0n : ((miktar * 10n + kayma(birimMiktar, hareket)) * payda) / onBinde;
}
// 5027: hurda, hasar ve red aşağı yuvarlanır; küsurat sağlamda kalır, sonraki adımın sayımı eksik malzemeyle durmaz.
export function kayipMiktari(adetBinde: bigint, birimMiktar: string, onceki = 0n): bigint {
  const { onBinde, payda } = birimOku(birimMiktar);
  const taban = (a: bigint): bigint => (a * onBinde) / (10000n * payda);
  return taban(onceki + adetBinde) - taban(onceki);
}
// 5027: firmadan çıkacak miktar. Gereken bulunandan çoksa bulunan çıkar (adedi tamAdetSayisi sınırlar); firmadaki son parçalar da
// gidiyorsa ve artan yuvarlama payı kadarsa artan da çıkar: firmada ne parça ne küsurat kalır.
export function firmadanCikan(g: { gereken: bigint; firmada: bigint; sonu: boolean; birim: string; hareket: number }): bigint {
  const artan = g.firmada - g.gereken;
  return artan <= 0n || (g.sonu && artan <= yuvarlamaPayi(g.birim, g.hareket)) ? (g.firmada > 0n ? g.firmada : 0n) : g.gereken;
}
export function adetMiktari(adetBinde: bigint, birimMiktar: string, bolen = 1, onceki = 0n): bigint {
  const { onBinde, payda } = birimOku(birimMiktar);
  const b = BigInt(Math.max(1, bolen)) * payda;
  const tavan = (a: bigint): bigint => (a * onBinde + 10000n * b - 1n) / (10000n * b);
  const o = onceki > 0n ? onceki : 0n;
  return tavan(o + adetBinde) - tavan(o);
}
// 1554 a: öncülden gelen parçanın birikimli miktarı. Oranlı adet de toplam üzerinden aşağı yuvarlanır (oranliAdet), sonra miktar.
export function birikimliMiktar(adetBinde: bigint, onceki: bigint, birimMiktar: string, bolen?: number, oran?: GelenOrani): bigint {
  const o = oranliAdet(onceki > 0n ? onceki : 0n, oran);
  return adetMiktari(oranliAdet((onceki > 0n ? onceki : 0n) + adetBinde, oran) - o, birimMiktar, bolen, o);
}
// İşin girdisinden istenecek ya da başka yerden alınacak miktar (4868): yolda gelen de düşer, aynı malzeme iki kez istenmez. eldeki yolda sayılmadan
// yetiyorsa sıfırdır; yoldaKarsiliyor eksiği yalnız yoldakinin kapattığını söyler.
export function istenecekGirdi(m: { gereken: string; istasyonda: string; emreVerilen?: string | undefined; yolda?: string | undefined; istenen?: string | undefined }): { miktar: bigint; yoldaKarsiliyor: boolean } {
  const eldeOlmayan = binde(m.gereken) - binde(m.emreVerilen ?? '0') - binde(m.istasyonda);
  const miktar = eldeOlmayan - binde(m.yolda ?? '0') - binde(m.istenen ?? '0');
  return { miktar: miktar > 0n ? miktar : 0n, yoldaKarsiliyor: eldeOlmayan > 0n && miktar <= 0n };
}
// İş malzemesi istenemez: kalan iş yok ya da karşılanmış. Hurdaya giden parça kalandan düşer (4772); yerine malzeme genel istekle istenir.
export function isMalzemesiYeterli(kalanAdet: number, emreVerilen: boolean, yoldaBekleyen = false): string {
  if (kalanAdet > 0 && yoldaBekleyen) return 'Kalan işin malzemesi yolda; istek gerekmez, önce geleni teslim alın.';
  const neden = kalanAdet === 0 ? 'Bu adımda işlenecek parça kalmadı.' : emreVerilen ? 'Kalan işin malzemesi emre verilmiş ya da istasyonda; istek gerekmez.' : 'Kalan iş için istasyonda yeterli var.';
  return `${neden} Hurda yerine malzeme gerekiyorsa Malzeme iste'den ayrıca isteyin.`;
}
function onBindeOku(birimMiktar: string): bigint {
  const p = DORT_ONDALIK.exec(birimMiktar.trim());
  if (!p) throw new Error(`Reçete miktarı biçimi geçersiz: ${birimMiktar}`);
  return BigInt(p[1] ?? '0') * 10000n + BigInt((p[2] ?? '').padEnd(4, '0'));
}
// 5064: fasona giden parçanın birimi dal çarpanıyla tam ondalık olmayabilir (3 parçaya 2 kg). Yuvarlanırsa adetle çarpımı eldekini aşar, son
// parça gidemez; bu yüzden "2.0000/3" biçiminde kesir olarak taşınır. Kesirsiz miktar da geçerli birimdir.
const birimOku = (birim: string): { onBinde: bigint; payda: bigint } => {
  const [miktar = '', payda = '1'] = birim.split('/');
  return { onBinde: onBindeOku(miktar), payda: BigInt(payda) };
};
export const birimSayisi = (birim: string): number => { const b = birimOku(birim); return Number(b.onBinde) / 10000 / Number(b.payda); };
const onBindeMetni = (x: bigint): string => `${String(x / 10000n)}.${String(x % 10000n).padStart(4, '0')}`;
const birimMetni = (onBinde: bigint, payda: bigint): string =>
  (onBinde % payda === 0n ? onBindeMetni(onBinde / payda) : `${onBindeMetni(onBinde)}/${String(payda)}`);
// Adımın bir adedine öncülden giren stok miktarı: reçete miktarı, dal çarpanı bölenine bölünür, öncülle adımın çarpan oranıyla çarpılır.
export const gelenBirimi = (miktar: string, bolen: number | undefined, oran: GelenOrani | undefined): string =>
  birimMetni(onBindeOku(miktar) * BigInt(oran?.pay ?? 1), BigInt(Math.max(1, bolen ?? 1)) * BigInt(oran?.payda ?? 1));
// Oranlı adette sayım planı bindelik adedi aşağı yuvarlar (oranliAdet); kesirli birimin miktarından bu kadar ayrılabilir.
export const planPayi = (birim: string, hareket: number): bigint => {
  const { onBinde, payda } = birimOku(birim);
  return yuvarlamaPayi(birim, hareket) + (payda === 1n ? 0n : onBinde / 10000n + 1n);
};
// 5072: bölünmüş işte her iş, her işte sağlam ve hurda kendi toplamını yukarı yuvarlar; istenenlerin toplamı aynı adedin tek seferdeki
// ihtiyacını o kadar aşar. Bu paydan büyük olmayan eksik, eksik malzeme değildir. adetler: işlerin bugüne kadar saydığı (binde), ayrı ayrı.
export function bolunmePayi(birim: string | undefined, adetler: readonly bigint[]): bigint {
  if (birim === undefined) return 0n;
  return adetler.reduce((t, a) => t + tekSeferdekiMiktar(birim, a), 0n) - tekSeferdekiMiktar(birim, adetler.reduce((t, a) => t + a, 0n));
}
// Adedin (binde) yukarı yuvarlanan miktarı.
export function tekSeferdekiMiktar(birim: string, adet: bigint): bigint {
  const { onBinde, payda } = birimOku(birim);
  return (adet * onBinde + 10000n * payda - 1n) / (10000n * payda);
}
// Önceki adımda hurda olan parça, sonraki adımın birimiyle: adet (binde) / bolen. Yarım kalan mamul kesir olarak durur, malzemesi parçanınki kadar yuvarlanır.
export interface OncekiHurda { adet: bigint; bolen: bigint }
export const hurdayiCevir = (h: OncekiHurda, kaynakCarpan: number, hedefCarpan: number): OncekiHurda =>
  (kaynakCarpan === hedefCarpan ? h : { adet: h.adet * BigInt(hedefCarpan), bolen: h.bolen * BigInt(kaynakCarpan) });
const hurdaToplami = (hurdalar: readonly OncekiHurda[]): OncekiHurda =>
  hurdalar.reduce((t, h) => (t.bolen === h.bolen ? { adet: t.adet + h.adet, bolen: t.bolen } : { adet: t.adet * h.bolen + h.adet * t.bolen, bolen: t.bolen * h.bolen }), { adet: 0n, bolen: 1n });
export const hurdaDahaCok = (a: readonly OncekiHurda[], b: readonly OncekiHurda[]): boolean => {
  const [x, y] = [hurdaToplami(a), hurdaToplami(b)];
  return x.adet * y.bolen > y.adet * x.bolen;
};
// Adedi düşüren tam adet (binde): yarım kalan mamulün öteki parçaları yine işlenir.
export const eksilenAdet = (hurdalar: readonly OncekiHurda[]): bigint => { const t = hurdaToplami(hurdalar); return t.adet / t.bolen / 1000n * 1000n; };
const kesrinMiktari = (birim: string, h: OncekiHurda): bigint => {
  const { onBinde, payda } = birimOku(birim);
  return (h.adet * onBinde + 10000n * payda * h.bolen - 1n) / (10000n * payda * h.bolen);
};
// İşlerin adımda yapacağı adet ile önceden hurda olanın ayrı ayrı yuvarlanması tek seferdeki ihtiyacı en çok pay kadar aşar. gereken: hurdaya giden
// düşüldükten sonra ailede bulunması gereken miktar.
export function hurdaliIhtiyac(birim: string, isler: readonly { adet: bigint; hurdalar: readonly OncekiHurda[] }[]): { pay: bigint; gereken: bigint } {
  const hurdalar = isler.flatMap((i) => i.hurdalar);
  const hurdaya = hurdalar.reduce((t, h) => t + kesrinMiktari(birim, h), 0n);
  const adet = isler.reduce((t, i) => t + i.adet, 0n);
  return {
    pay: isler.reduce((t, i) => t + tekSeferdekiMiktar(birim, i.adet), hurdaya) - kesrinMiktari(birim, hurdaToplami([{ adet, bolen: 1n }, ...hurdalar])),
    gereken: tekSeferdekiMiktar(birim, isler.reduce((t, i) => t + eksilenAdet(i.hurdalar), adet)) - hurdaya,
  };
}
const yuvarlanan = (miktar: string, bolen?: number): { birim?: string } => {
  const birim = gelenBirimi(miktar, bolen, undefined);
  return yuvarlamaPayi(birim, 1) > 0n ? { birim } : {};
};
// Dal çarpanlı parça mamulde tam miktara dönse de önceki hurdası parça parça yuvarlanmıştır: birimi her zaman taşınır.
const gelenYuvarlanan = (p: { miktar: string; bolen?: number; oran?: GelenOrani }): { birim?: string } =>
  (p.oran === undefined ? yuvarlanan(p.miktar, p.bolen) : { birim: gelenBirimi(p.miktar, p.bolen, p.oran) });
// 5057: iki dalın parçası aynı kart ve hâldeyse tek kalemdir, birimleri toplanır.
export const birimTopla = (a: string, b: string): string => {
  const [x, y] = [birimOku(a), birimOku(b)];
  return birimMetni(x.onBinde * y.payda + y.onBinde * x.payda, x.payda * y.payda);
};
const onBindeCarp = (adetBinde: bigint, onBinde: bigint): bigint => (adetBinde * onBinde + 9999n) / 10000n;

// Başlatmadan önce adımın girdileri (kart #1289): istasyonda en az bir adetlik girdi yoksa eksiktir. İstenecek, emrin bütün adedi
// için gereken miktarın istasyondakinden fazlasıdır. Aynı malzeme adımda iki kez yazılmışsa miktarları toplanır.
export interface BaslatmaEksigi { malzemeId: number; gereken: bigint; istasyonda: bigint; istenecek: bigint }
// kalanlar: malzeme başına adımın kalan ihtiyacı (binde; adimKalanIhtiyaci). Verilen malzemede istek bu toplamdan açılır, yoksa adet x miktar.
export function baslatmaEksikleri(
  girdiler: readonly { malzemeNo: number; miktar: string }[], istasyonda: ReadonlyMap<number, bigint>, adetBinde: bigint,
  kalanlar?: ReadonlyMap<number, bigint>, elleVerilen?: ReadonlyMap<number, ElleVerilen>,
): BaslatmaEksigi[] {
  // Toplam, bir adetin yuvarlanmış miktarından değil reçetenin dört ondalığından çarpılır: 1000 x 0,0004 kg 1 kg değil 0,4 kg'dır.
  const birim = new Map<number, bigint>();
  for (const g of girdiler) birim.set(g.malzemeNo, (birim.get(g.malzemeNo) ?? 0n) + onBindeOku(g.miktar));
  const eksikler: BaslatmaEksigi[] = [];
  for (const [malzemeId, onBinde] of birim) {
    const gereken = onBindeCarp(1000n, onBinde);
    const mevcut = istasyonda.get(malzemeId) ?? 0n;
    if (gereken <= 0n || mevcut >= istasyondanBeklenen(gereken, elleVerilen?.get(malzemeId))) continue;
    const toplam = kalanlar?.get(malzemeId) ?? onBindeCarp(adetBinde, onBinde);
    eksikler.push({ malzemeId, gereken, istasyonda: mevcut, istenecek: toplam > mevcut ? toplam - mevcut : gereken - mevcut });
  }
  return eksikler;
}

// B-2501-3: adımın kalan malzeme ihtiyacı (binde). Brüt emrin iş emri kopyasındandır (fire payı ve dal çarpanı içinde); emre verilmiş net
// sarf malzeme başına önce önceki adımların brütüne, artanı bu adıma düşülür. Brüt dört ondalıklı metindir; binde yukarı yuvarlanır.
export function adimKalanIhtiyaci(
  ihtiyac: readonly { malzemeNo: number; opNo: number; brut: string }[], opNo: number, verilen: ReadonlyMap<number, bigint>,
): Map<number, bigint> {
  const bu = new Map<number, bigint>();
  const onceki = new Map<number, bigint>();
  for (const s of ihtiyac) {
    const m = s.opNo === opNo ? bu : s.opNo < opNo ? onceki : null;
    if (m !== null) m.set(s.malzemeNo, (m.get(s.malzemeNo) ?? 0n) + (onBindeOku(s.brut) + 9n) / 10n);
  }
  const sonuc = new Map<number, bigint>();
  for (const [malzemeNo, brut] of bu) {
    const artan = (verilen.get(malzemeNo) ?? 0n) - (onceki.get(malzemeNo) ?? 0n);
    const kalan = brut - (artan > 0n ? artan : 0n);
    sonuc.set(malzemeNo, kalan > 0n ? kalan : 0n);
  }
  return sonuc;
}

// Sayım farkının stoğa planı. Adım taşınan malzemeyi (statü kuralı: ilk adımın ilk girdisi; çıktılı adımdan sonra o adımın çıktısı)
// üç biçimde işler: ara adımda aynı malzeme kalır, önceki statüden adımın statüsüne çevrilir; çıktılı adımda (adım çıktısı dolu) taşınan
// düşülür, çıktı kartı girer; son adımda taşınan düşülür, emrin ürünü (ya da adımın çıktısı) girer. Adımın öteki girdileri üretime
// sarftır. İlk adımda taşınan malzeme adımın girdisidir: ara adımsa sarf değil çevirmedir, öteki hâllerde girdi olarak düşülür.
// Çıktı statüsüz girer; çıktılı adımdan sonraki adım taşınanı statüsüzden alır.
// Reçete girdisi; bolen: adımın kendi dal çarpanı (1532 a, adetMiktari), yoksa 1.
export interface ReceteGirdisi { malzemeNo: number; miktar: string; bolen?: number }
// miras (5019): parça üst emirden gelir (MirasParca). birim: öncülün bir adedinin miktarı; oncekiIstenen: bu adımın önceki sayımlarının istediği.
export type PlanMirasi = MirasParca & { miktar: string; bolen?: number; oran?: GelenOrani; oncekiIstenen: bigint };
export interface UretimAdimPlani {
  // tasinan: önceki adımlardan gelen parça; statüsüz olsa da istasyonda ya da üretim çıkışında bulunabilir.
  // birim: miktarı yuvarlanan kalemde bir adedin miktarı (bolunmePayi).
  sarflar: { malzemeId: number; statuId: number | null; miktar: bigint; tasinan?: true; miras?: PlanMirasi; birim?: string }[];
  cevirme: { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null; miktar: bigint; tasinan?: true; miras?: PlanMirasi; birim?: string } | null;
  // malzemeId null: emrin ürünü. statuId: birleştirmede dalların parçasından doğan ürün adımın statüsüne girer (1348 a); öteki hâllerde yok.
  giris: { malzemeId: number | null; miktar: bigint; statuId?: number | null } | null;
  // 2522 a: bu adımda daha önce sayılanın taşınan miktarı, malzeme başına (binde; adimPlaniKur ekler, dallı adımda her dalın parçası ayrı).
  // Elle sarf edilen taşınan statü zincirinin dışında kalır; mahsup bununla birikimli hesaplanır (tasinanMahsubu).
  oncekiTasinanlar?: ReadonlyMap<number, bigint>;
  // Planın sayımı (adimPlaniKur ekler): elle verilenin havuz hesabı adımın sayılanını buradan okur (elle-sayimi.ts). onceki: artışta bu sayımdan
  // önceki, azalışta sonraki sağlam. dalli: taşınanın mahsubu da o hesaptandır.
  sayim?: { uretimEmriId: number; opNo: number; onceki: bigint; adet: bigint; dalli: boolean };
}
export function uretimAdimPlani(g: {
  adet: bigint; ilkAdim: boolean; sonAdim: boolean; statuId: number | null; oncekiStatuId: number | null; oncekiCiktili: boolean;
  cikti: number | null; girdiler: readonly ReceteGirdisi[]; tasinan: ReceteGirdisi; onceki?: bigint;
}): UretimAdimPlani {
  const cevirmeli = !g.sonAdim && g.cikti === null;
  const sarflar: UretimAdimPlani['sarflar'] = [];
  let tasinanGirdide = false;
  const onceki = g.onceki ?? 0n;
  for (const x of g.girdiler) {
    if (g.ilkAdim && !tasinanGirdide && x.malzemeNo === g.tasinan.malzemeNo) {
      tasinanGirdide = true;
      if (cevirmeli) continue;
    }
    sarflar.push({ malzemeId: x.malzemeNo, statuId: null, miktar: adetMiktari(g.adet, x.miktar, x.bolen, onceki), ...yuvarlanan(x.miktar, x.bolen) });
  }
  const tasinanMiktari = adetMiktari(g.adet, g.tasinan.miktar, g.tasinan.bolen, onceki);
  const kaynak = g.ilkAdim || g.oncekiCiktili ? null : g.oncekiStatuId;
  let cevirme: UretimAdimPlani['cevirme'] = null;
  if (cevirmeli) {
    if (kaynak !== g.statuId && (!g.ilkAdim || tasinanGirdide)) {
      cevirme = { malzemeId: g.tasinan.malzemeNo, kaynakStatuId: kaynak, hedefStatuId: g.statuId, miktar: tasinanMiktari, ...yuvarlanan(g.tasinan.miktar, g.tasinan.bolen), ...(g.ilkAdim ? {} : { tasinan: true as const }) };
    }
  } else if (!g.ilkAdim) {
    sarflar.push({ malzemeId: g.tasinan.malzemeNo, statuId: kaynak, miktar: tasinanMiktari, tasinan: true, ...yuvarlanan(g.tasinan.miktar, g.tasinan.bolen) });
  }
  const giris = g.sonAdim ? { malzemeId: g.cikti, miktar: g.adet } : g.cikti === null ? null : { malzemeId: g.cikti, miktar: g.adet };
  return { sarflar, cevirme, giris };
}

// 2522 a: emre elle sarf edilen taşınan malzeme statü zincirinin dışında kalır. Zincirin her taşınan hareketinden (çevirme, statüden sarf)
// elle verilenin, adımın birikimli miktarı ihtiyacı (elle verilen düşülmüş) aştığı kadarı düşülür; elle verilen emrin sonuna sayılır
// (elleSarfMahsubu ile aynı). Hammadde bir kez düşer; zincirde eksi oluşmaz.
export function tasinanMahsubu(g: { istenen: bigint; elle: bigint; oncekiTasinan: bigint; ihtiyac: bigint | null }): bigint {
  if (g.ihtiyac === null || g.elle <= 0n) return 0n;
  const kota = sifirdan(g.ihtiyac - g.elle);
  const gecen = (toplam: bigint): bigint => enAzi(g.elle, sifirdan(toplam - kota));
  return gecen(g.oncekiTasinan + g.istenen) - gecen(g.oncekiTasinan);
}

// Dallı emirde (1348 a) adımın taşıma kaynağı, Reçete ve Rota statü kuralıyla aynı. Öncül listesi başka öncülün zaten beklediği
// öncülden arındırılır. ilk: öncülsüz dal başı ilk girdisini taşır (girdi yoksa taşımasız); oncul: tek öncülün parçasını taşır, başka dala
// geçen ve kendi girdisi olan adım ise kendi girdisini (ilk); birlesme: dalların parçası tüketilir, adım emrin ürününü taşır. Aynı öncülden
// ayrılıp onun parçasını devralacak birden çok dal varsa parçayı yalnız ilki taşır, ötekiler taşımasızdır (yok): bir parça iki kez
// tüketilmez. Listesi olmayan adım (1248 öncesi) için null.
// Çok katmanlı emirde (1476-C) başka düğümden (alt parçadan) gelen öncül, tüketen adımın montajıdır: adım birleşmedir, alt parçalar
// tüketilir ve adım kendi düğümünün malzemesini taşır (1482 a). dugum: emirdeki düğüm yolu; tek katmanlı emirde yok.
export interface ZincirAdimi {
  opNo: number; dal: string | null; adetCarpani?: number | null; onculOpNolari: readonly number[] | null; girdiler: readonly ReceteGirdisi[];
  dugum?: string | null; miras?: number;
}
// 5019: bölünen işte parçanın üst emirden gelişi. ust: parçayı üst emir üretti; o iş bölmeden önce eski kuralla sayılmış ya da parçası elle
// verilenle karşılanmış olabilir, stokta bulunan kadarı alınır. zincir: parçayı bu emrin adımı üst emrin parçasından ilerletti; onda
// bulunamayan burada da eksiktir (istenen: öncülün şimdiye kadar bırakmış olması gereken miktar).
export type MirasParca = { tur: 'ust'; opNo: number } | { tur: 'zincir'; opNo: number };
export function parcaMirasi(zincir: readonly ZincirAdimi[], opNo: number, ciktili: (opNo: number) => boolean): MirasParca | undefined {
  if (zincir.find((a) => a.opNo === opNo)?.miras !== undefined) return { tur: 'ust', opNo };
  if (ciktili(opNo)) return undefined;
  const k = tasimaKaynagi(zincir, opNo);
  return k?.tur === 'oncul' && parcaMirasi(zincir, k.opNo, ciktili) !== undefined ? { tur: 'zincir', opNo } : undefined;
}
// Adımın taşıdığı parçanın dal başından birleşmeye (yoksa son adıma) kadar geçtiği adımlar; birleşme parçayı tüketir ve yolun sonudur. Parça
// yolda başka dala da gidiyorsa yol yoktur. Bir mamuldeki parça sayısı yolda değişebilir: adımın adedi gelenOrani ile ilk adımınkine çevrilir.
export function dalYolu<T extends ZincirAdimi>(zincir: readonly T[], opNo: number): { adimlar: T[]; girdi: ReceteGirdisi; birlesir: boolean } | null {
  const bul = (op: number): T | undefined => zincir.find((a) => a.opNo === op);
  const yol: T[] = [];
  let girdi: ReceteGirdisi | null = null;
  for (let a = bul(opNo); a !== undefined && !yol.includes(a);) {
    yol.unshift(a);
    const k = tasimaKaynagi(zincir, a.opNo);
    if (k?.tur === 'ilk') girdi = k.girdi;
    a = k?.tur === 'oncul' ? bul(k.opNo) : undefined;
  }
  if (girdi === null) return null;
  let birlesir = false;
  while (!birlesir) {
    const son = yol.at(-1)!.opNo;
    const sonrakiler = zincir.filter((a) => a.onculOpNolari?.includes(son));
    if (sonrakiler.length === 0) break;
    const k = sonrakiler.length > 1 ? null : tasimaKaynagi(zincir, sonrakiler[0]!.opNo);
    if (k?.tur !== 'oncul' && k?.tur !== 'birlesme') return null;
    yol.push(sonrakiler[0]!);
    birlesir = k.tur === 'birlesme';
  }
  return { adimlar: yol, girdi, birlesir };
}
// Üst emrin parçasından ilerletilen hâlde kabul edilen eksik: öncül adımın bırakması gerekenle bıraktığı arasındaki, bu adımda henüz
// eksik sayılmamış fark.
export interface MirasHali { beklenen: bigint; akis: readonly HavuzAkisi[]; statuId: number; hedefStatuId: number | null }
function mirasHareketi(g: MirasHali): { girmeyen: bigint; cekilen: bigint } {
  let giren = 0n, cekilen = 0n;
  for (const a of g.akis) {
    if (a.kaynakStatuId === g.statuId) { if (a.tur === 'cikis' || (g.hedefStatuId !== null && a.hedefStatuId === g.hedefStatuId)) cekilen += a.miktar; else giren -= a.miktar; }
    else if (a.tur === 'transfer' && a.hedefStatuId === g.statuId) { if (g.hedefStatuId !== null && a.kaynakStatuId === g.hedefStatuId) cekilen -= a.miktar; else giren += a.miktar; }
  }
  return { girmeyen: g.beklenen - giren, cekilen };
}
export function mirasEksigi(g: MirasHali & { oncekiIstenen: bigint }): bigint {
  const { girmeyen, cekilen } = mirasHareketi(g);
  return sifirdan(girmeyen - (g.oncekiIstenen - cekilen));
}
export const mirasCekileni = (g: MirasHali): bigint => mirasHareketi(g).cekilen;
export const mirasGirmeyeni = (g: MirasHali): bigint => mirasHareketi(g).girmeyen;
// 5152: sayılanın stoktan çekmiş olması gereken miktar. Öncülün hiç bırakmadığı (elle verilenle yapılmış) parça aranmaz.
export const mirastanCekilecek = (g: MirasHali, istenen: bigint): bigint => sifirdan(istenen - sifirdan(mirasHareketi(g).girmeyen));
// 5152: azalışta geri verilen pay, düşülenin kalan sayımın gerektirdiğini aşan kadarıdır: hiç düşülmemiş parça geri gelmez.
// fazla: hiç düşülmemiş sayılabilecek en çok miktar; istenenin onu aşanı her durumda geri verilir.
export const mirasGeriPayi = (istenen: bigint, dusulen: bigint, gereken: bigint, fazla = istenen): bigint => {
  const sinirli = enAzi(istenen, sifirdan(dusulen - gereken));
  const kesin = sifirdan(istenen - fazla);
  return kesin > sinirli ? kesin : sinirli;
};
// 1360 (1257 a): öncülden gelen parça adedi = adım adedi x öncül çarpanı / adım çarpanı (uretim-emirleri onculdenGelen'in tersi; boş çarpan 1).
// Bindelik adet tam sayıya aşağı yuvarlanır.
export interface GelenOrani { pay: number; payda: number }
export const gelenOrani = (oncul: { adetCarpani?: number | null }, adim: { adetCarpani?: number | null }): GelenOrani =>
  ({ pay: oncul.adetCarpani ?? 1, payda: adim.adetCarpani ?? 1 });
export const oranliAdet = (adet: bigint, oran: GelenOrani | undefined): bigint =>
  (oran === undefined ? adet : (adet * BigInt(oran.pay)) / BigInt(oran.payda));
// Öncülün bir adedindeki miktar, adımın bir adedine: çarpan değiştiyse oranla çarpılır, payda bölene geçer; miktar yuvarlanmaz.
export function oranliGirdi(p: { miktar: string; bolen?: number }, oran: GelenOrani): { miktar: string; bolen?: number } {
  if (oran.pay === oran.payda) return { miktar: p.miktar, ...(p.bolen === undefined ? {} : { bolen: p.bolen }) };
  return { miktar: onBindeMetni(onBindeOku(p.miktar) * BigInt(oran.pay)), bolen: (p.bolen ?? 1) * oran.payda };
}
export type TasimaKaynagi =
  | { tur: 'ilk'; girdi: ReceteGirdisi | null }
  | { tur: 'oncul'; opNo: number }
  | { tur: 'birlesme'; opNolari: number[] }
  | { tur: 'yok' };
export function dalliOnculler(zincir: readonly ZincirAdimi[]): Map<number, number[] | null> {
  const sira = new Map(zincir.map((a, i) => [a.opNo, i]));
  const atalar = new Map<number, Set<number>>();
  const sonuc = new Map<number, number[] | null>();
  for (const a of zincir) {
    const i = sira.get(a.opNo)!;
    const dogrudan = a.onculOpNolari === null ? null : [...new Set(a.onculOpNolari.filter((o) => (sira.get(o) ?? i) < i))];
    const ata = new Set<number>();
    for (const o of dogrudan ?? []) { ata.add(o); for (const x of atalar.get(o) ?? []) ata.add(x); }
    atalar.set(a.opNo, ata);
    sonuc.set(a.opNo, dogrudan === null ? null : dogrudan.filter((o) => !dogrudan.some((d) => d !== o && atalar.get(d)?.has(o)))
      .sort((x, y) => sira.get(x)! - sira.get(y)!));
  }
  return sonuc;
}
export function tasimaKaynagi(zincir: readonly ZincirAdimi[], opNo: number): TasimaKaynagi | null {
  const onculler = dalliOnculler(zincir);
  const adim = zincir.find((a) => a.opNo === opNo);
  const liste = onculler.get(opNo);
  if (adim === undefined || liste === null || liste === undefined) return null;
  const ilkGirdi = (a: ZincirAdimi) => a.girdiler[0] ?? null;
  if (liste.length === 0) return { tur: 'ilk', girdi: ilkGirdi(adim) };
  const altParcadan = adim.dugum != null && liste.some((o) => (zincir.find((x) => x.opNo === o)?.dugum ?? adim.dugum) !== adim.dugum);
  if (liste.length > 1 || altParcadan) return { tur: 'birlesme', opNolari: liste };
  const oncul = liste[0]!;
  const dalDegisti = (a: ZincirAdimi) => a.dal !== (zincir.find((x) => x.opNo === oncul)?.dal ?? null) && a.girdiler.length > 0;
  if (dalDegisti(adim)) return { tur: 'ilk', girdi: ilkGirdi(adim) };
  const devralan = zincir.find((a) => onculler.get(a.opNo)?.length === 1 && onculler.get(a.opNo)![0] === oncul && !dalDegisti(a));
  return devralan?.opNo === opNo ? { tur: 'oncul', opNo: oncul } : { tur: 'yok' };
}
// Dallı emirde sayımın planı (1348 a). Gelenler öncüllerden bu adıma gelen parçalardır (birer adet için miktar). Tek öncülden devam eden
// parça ara adımda adımın statüsüne çevrilir; birleştirmede gelen her parça tüketilir ve ara adımda emrin ürünü adımın statüsüne girer.
// Dal başı uretimAdimPlani'nin ilk adımı gibidir. Son ve çıktılı adım gelenleri tüketir, ürünü ya da çıktıyı girer.
export function dalliAdimPlani(g: {
  adet: bigint; sonAdim: boolean; statuId: number | null; cikti: number | null; girdiler: readonly ReceteGirdisi[];
  tasinan: ReceteGirdisi; gelenler: readonly { malzemeId: number; statuId: number | null; miktar: string; bolen?: number; oran?: GelenOrani; miras?: MirasParca }[]; kaynak: TasimaKaynagi['tur'];
  onceki?: bigint;
}): UretimAdimPlani {
  const cevirmeli = !g.sonAdim && g.cikti === null;
  const ilk = g.kaynak === 'ilk';
  const onceki = g.onceki ?? 0n;
  const sarflar: UretimAdimPlani['sarflar'] = [];
  const mirasi = (p: (typeof g.gelenler)[number]): { miras?: PlanMirasi } => (p.miras === undefined ? {}
    : { miras: { ...p.miras, miktar: p.miktar, ...(p.bolen === undefined ? {} : { bolen: p.bolen }), ...(p.oran === undefined ? {} : { oran: p.oran }), oncekiIstenen: birikimliMiktar(onceki, 0n, p.miktar, p.bolen, p.oran) } });
  let tasinanGirdide = false;
  for (const x of g.girdiler) {
    if (ilk && cevirmeli && !tasinanGirdide && x.malzemeNo === g.tasinan.malzemeNo) { tasinanGirdide = true; continue; }
    sarflar.push({ malzemeId: x.malzemeNo, statuId: null, miktar: adetMiktari(g.adet, x.miktar, x.bolen, onceki), ...yuvarlanan(x.miktar, x.bolen) });
  }
  let cevirme: UretimAdimPlani['cevirme'] = null;
  let giris: UretimAdimPlani['giris'] = cevirmeli ? null : { malzemeId: g.cikti, miktar: g.adet };
  const devam = g.kaynak === 'oncul' ? g.gelenler[0] : undefined;
  if (cevirmeli && devam !== undefined) {
    if (devam.statuId !== g.statuId) {
      cevirme = { malzemeId: devam.malzemeId, kaynakStatuId: devam.statuId, hedefStatuId: g.statuId, miktar: birikimliMiktar(g.adet, onceki, devam.miktar, devam.bolen, devam.oran), tasinan: true, ...gelenYuvarlanan(devam), ...mirasi(devam) };
    }
    return { sarflar, cevirme, giris };
  }
  for (const p of g.gelenler) sarflar.push({ malzemeId: p.malzemeId, statuId: p.statuId, miktar: birikimliMiktar(g.adet, onceki, p.miktar, p.bolen, p.oran), tasinan: true, ...gelenYuvarlanan(p), ...mirasi(p) });
  if (cevirmeli && tasinanGirdide && g.statuId !== null) {
    cevirme = { malzemeId: g.tasinan.malzemeNo, kaynakStatuId: null, hedefStatuId: g.statuId, miktar: adetMiktari(g.adet, g.tasinan.miktar, g.tasinan.bolen, onceki), ...yuvarlanan(g.tasinan.miktar, g.tasinan.bolen) };
  } else if (cevirmeli && g.kaynak === 'birlesme') {
    giris = { malzemeId: g.tasinan.malzemeNo, miktar: g.adet, statuId: g.statuId };
  }
  return { sarflar, cevirme, giris };
}

// Denetim #1: emre elle sarf edilen statüsüz girdi sayımda yeniden düşülmez. Sayımın istediğinden, emrin ihtiyacını aşan kısım elle
// verilenden mahsup edilir (en çok elle verilen kadar): toplam düşüm ihtiyacı aşmaz. İhtiyaç bilinmiyorsa mahsup yoktur. Elle verilen
// emrin sonuna sayılır: önce gelen sayım depodan düşebilir, emir bitince toplam doğrudur.
export function elleSarfMahsubu(g: { istenen: bigint; elle: bigint; net: bigint; ihtiyac: bigint | null }): bigint {
  if (g.ihtiyac === null || g.elle <= 0n) return 0n;
  const fazla = g.net + g.istenen - g.ihtiyac;
  const m = fazla < g.elle ? fazla : g.elle;
  return m <= 0n ? 0n : m < g.istenen ? m : g.istenen;
}

// 4235 (2522 a): doğrusal rotada elle verilen taşınan zincirin dışındadır ve emrin sonuna sayılır; mahsup sayım adedinden kurulan konumla
// değil havuzun gerçek hareketinden hesaplanır, sayım sırası sonucu değiştirmez. Havuz taşınanın bulunduğu statüdür (null: statüsüz hammadde).
// kota: havuza gerçekte giren (statüsüzde ihtiyaç eksi elle verilen); cekilen: havuzdan elle dışı net çekiş; elleGecen: havuza mahsupla geçen
// (statüsüzde elle verilen); sayilanOnce: havuzdan çeken sayımların bu sayımdan önceki payı (geri almada geri alınan pay dahil).
// İleri: önce kota (al), sonra elle verilen (mahsup), artan gerçek stoktan (fazla; yalnız fiziksel eksik reddedilir). Döner: mahsup.
// Geri: tersi; önce fazla, sonra mahsup, sonra al geri verilir. Döner: geri verilmeyecek (mahsup edilmiş) pay.
export interface HavuzAkisi { tur: 'transfer' | 'cikis'; kaynakStatuId: number | null; hedefStatuId: number | null; elle: boolean; miktar: bigint }
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
// ust: havuzu besleyen adımın kaynak havuzu (statüsüz havuzda yok); ondan gelen ve ona geri dönen giren sayılır, öteki yönler çekilen.
export function havuzAkisi(akis: readonly HavuzAkisi[], havuz: number | null, ust?: number | null): { giren: bigint; cekilen: bigint; elle: bigint } {
  let giren = 0n, cekilen = 0n, elle = 0n;
  const ustten = (s: number | null) => ust !== undefined && s === ust;
  for (const a of akis) {
    if (a.tur === 'cikis') {
      if (a.elle) elle += a.miktar;
      else if (a.kaynakStatuId === havuz) cekilen += a.miktar;
      continue;
    }
    if (a.hedefStatuId === havuz) { if (ustten(a.kaynakStatuId)) giren += a.miktar; else cekilen -= a.miktar; }
    if (a.kaynakStatuId === havuz) { if (ustten(a.hedefStatuId)) giren -= a.miktar; else cekilen += a.miktar; }
  }
  return { giren, cekilen, elle };
}
export function havuzPayi(g: { q: bigint; kota: bigint; cekilen: bigint; elleGecen: bigint; sayilanOnce: bigint }): bigint {
  const al = enAzi(g.q, sifirdan(g.kota - g.cekilen));
  return enAzi(g.q - al, sifirdan(g.elleGecen - sifirdan(g.sayilanOnce - g.cekilen)));
}
// 4675: emre elle verilen malzeme istasyondan çıkmıştır (üretime sarf), bakiyede görünmez; başlatma denetimi, istek ve ekran onu sayımla aynı
// payla (havuzPayi) görür. İstenenin istasyondan beklenen kısmı döner. Elle verilen yoksa ya da ihtiyaç bilinmiyorsa istenenin hepsi.
// cekilen: havuzdan elle dışı net çekiş; sayilan: havuzdan çeken sayımların payı (bilinmiyorsa çekilen kadar); giren: önceki adımın statüsüne
// gerçekte giren (orada duran parça elle verilenden sayılmaz, istasyondan beklenir).
// aile (5010): bölünmüş işte sayımın kendi hesabından gelen kota ve elle verilenden karşılanabilecek (üst emirdeki kullanılmamış dahil).
export interface ElleVerilen { elle: bigint; ihtiyac: bigint | null; cekilen: bigint; sayilan?: bigint; giren?: bigint; aile?: { kota: bigint; elleGecen: bigint } }
export function istasyondanBeklenen(istenen: bigint, v: ElleVerilen | undefined): bigint {
  if (v?.aile !== undefined) return istenen - havuzPayi({ q: istenen, ...v.aile, cekilen: v.cekilen, sayilanOnce: v.sayilan ?? v.cekilen });
  if (v === undefined || v.elle <= 0n || v.ihtiyac === null) return istenen;
  const kalan = sifirdan(v.ihtiyac - v.elle);
  const kota = v.giren !== undefined && v.giren > kalan ? v.giren : kalan;
  return istenen - havuzPayi({ q: istenen, kota, cekilen: v.cekilen, elleGecen: v.elle, sayilanOnce: v.sayilan ?? v.cekilen });
}
// Önceki adımın statüsüne net giren ve ondan sonraki adımlara net çıkan; besleyen yön, net akışı içeri olandır. Elle verilen
// statüsüzden çıkar, burada görünmez.
export function statuAkisi(akis: readonly HavuzAkisi[], statu: number): { giren: bigint; cekilen: bigint } {
  const farklar = new Map<number | null, bigint>();
  let giren = 0n, cekilen = 0n;
  for (const a of akis) {
    if (a.tur === 'cikis') { if (a.kaynakStatuId === statu) cekilen += a.miktar; }
    else if (a.kaynakStatuId === statu) farklar.set(a.hedefStatuId, (farklar.get(a.hedefStatuId) ?? 0n) + a.miktar);
    else if (a.hedefStatuId === statu) farklar.set(a.kaynakStatuId, (farklar.get(a.kaynakStatuId) ?? 0n) - a.miktar);
  }
  for (const n of farklar.values()) if (n > 0n) cekilen += n; else giren -= n;
  return { giren, cekilen };
}
// 5163, 5165: sayımın kayıtlı hareketi, düzeltmeden sonra kalan adedin isteyebileceğini aşamaz. Mahsup hesabı elle verilen hangi parçada
// kullanıldı diye bakar; parçanın kendisi stoktan çıkmışsa aşan kadarı her durumda geri verilir. Birkaç gramlık fark yuvarlamadır;
// kalan adet yoksa yuvarlama da yoktur, kaydın hepsi döner (5224).
export const enAzGeriPayi = (istenen: bigint, kayitli: bigint, kalanGereken: bigint): bigint => {
  const asan = enAzi(istenen, sifirdan(kayitli - kalanGereken));
  return asan > 5n || kalanGereken <= 0n ? asan : 0n;
};
export function havuzGeriPayi(g: { q: bigint; kota: bigint; cekilen: bigint; sayilanOnce: bigint }): bigint {
  const fazla = enAzi(g.q, sifirdan(g.cekilen - g.kota));
  return enAzi(g.q - fazla, sifirdan(g.sayilanOnce - g.cekilen));
}

// Bulunan kaynaklardan sırayla istenen kadar alınır; yetmezse bulunan kadarı (eksik tamamlamada görünür).
export function kaynaklardanAl<T extends { serbest: string }>(kaynaklar: readonly T[], istenen: bigint): (T & { miktar: bigint })[] {
  const alinan: (T & { miktar: bigint })[] = [];
  let kalan = istenen;
  for (const k of kaynaklar) {
    if (kalan <= 0n) break;
    const s = binde(k.serbest);
    if (s <= 0n) continue;
    const al = s < kalan ? s : kalan;
    alinan.push({ ...k, miktar: al });
    kalan -= al;
  }
  return alinan;
}
// Kalite kararının çevireceği satırlar. Aynı parçadan iki iş birden karar bekleyebilir; satırdaki (yer ve lot) pay, işin oraya giren eksi
// çıkanıdır (net). yurutulen, netin harcama ve kalite değişimi dışındaki kısmıdır: bir satırda eksiyse iş oradan getirmediği parçayı kendi
// adıyla götürmüştür, başka satırdaki payının o kadarı emanettir; yoldaki (netten düşülmüş) henüz hiçbir satıra varmadığından sayılmaz. Önce işin emanet olmayan payı alınır. Sonra payı yerinden eksilmişse
// o kadarı, yalnız oradan taşınarak varılan satırlarda aranır (sahipsiz duran ya da götürende emanet olan). Öteki işlerin payına ve aynı
// yerlere varmış kendi kayıplarına kalacak parçaya geçilmez; bulunamayan kalan çevrilmez.
type StokSatiri = { konumId: number; partiId: number | null };
export type KararSatiri = StokSatiri & { miktar: string; serbest: string };
export type KararNeti = StokSatiri & { uretimEmriId: number; net: string; yurutulen: string; yolda: string; yerinde: boolean };
export type KararTasimasi = StokSatiri & { hedefKonumId: number; hedefPartiId: number | null; uretimEmriId: number | null };
export function kararPayi<T extends KararSatiri>(
  satirlar: readonly T[], netler: readonly KararNeti[], tasimalar: readonly KararTasimasi[], uretimEmriId: number, istenen: bigint,
): (T & { alinan: bigint })[] {
  const topla = <X>(l: readonly X[], f: (x: X) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
  const yer = (x: StokSatiri): string => `${String(x.konumId)}:${String(x.partiId)}`;
  const payi = (n: KararNeti): bigint => sifirdan(binde(n.net));
  const goturulen = (l: readonly KararNeti[]): bigint => topla(l, (n) => sifirdan(-binde(n.yurutulen) - binde(n.yolda)));
  const kendi = netler.filter((n) => n.uretimEmriId === uretimEmriId);
  const oteki = netler.filter((n) => n.uretimEmriId !== uretimEmriId);
  const pay = (l: readonly KararNeti[], y: string): bigint => topla(l.filter((n) => yer(n) === y), payi);
  const duran = new Map(satirlar.map((s) => [yer(s), binde(s.miktar) - topla(netler.filter((n) => yer(n) === yer(s)), (n) => binde(n.yolda))]));
  const eksik = (l: readonly KararNeti[], y: string): bigint => sifirdan(pay(l, y) - (duran.get(y) ?? 0n));

  const alinan = new Map<T, bigint>();
  let kalan = istenen;
  const al = (s: T, enCok: bigint): bigint => {
    const m = sifirdan(enAzi(kalan, enAzi(enCok, binde(s.serbest) - (alinan.get(s) ?? 0n))));
    alinan.set(s, (alinan.get(s) ?? 0n) + m);
    kalan -= m;
    return m;
  };

  // Birden çok satırda payı varsa önce kendi ürettiği ve parçası eksilmemiş satır: eksilmiş ortak satırda duran, öteki işinki olabilir.
  const emanet = goturulen(kendi);
  const geride = (s: T): number =>
    (eksik(netler, yer(s)) > 0n ? 2 : 0) + (emanet > 0n && !kendi.some((n) => yer(n) === yer(s) && n.yerinde) ? 1 : 0);
  let hak = topla(kendi, payi) - emanet;
  for (const s of [...satirlar].sort((a, b) => geride(a) - geride(b))) hak -= al(s, enAzi(hak, pay(kendi, yer(s))));

  const baskasiyla = tasimalar.filter((t) => t.uretimEmriId !== uretimEmriId).map((t) => [yer(t), yer({ konumId: t.hedefKonumId, partiId: t.hedefPartiId })] as const);
  const varilan = (baslangic: readonly string[]): Set<string> => {
    const v = new Set(baslangic);
    for (const y of v) for (const [nereden, nereye] of baskasiyla) if (nereden === y) v.add(nereye);
    return v;
  };
  const yerler = [...new Set(netler.map(yer))];
  const kaybolan = yerler.filter((y) => eksik(kendi, y) > 0n);
  const aranan = varilan(kaybolan);
  // Daha önce kararla ya da harcamayla başka satırda bulunan parça yeniden kayıp sayılmaz.
  const bulunan = (l: readonly KararNeti[]): bigint =>
    enAzi(topla(l, (n) => sifirdan(-binde(n.net) - sifirdan(-binde(n.yurutulen)))), topla(l.filter((n) => eksik(netler, yer(n)) > 0n), payi));
  const isler = [...new Set(oteki.map((n) => n.uretimEmriId))].map((id) => oteki.filter((n) => n.uretimEmriId === id));
  const otekiKayip = sifirdan(topla(yerler.filter((y) => [...varilan([y])].some((v) => aranan.has(v))), (y) => eksik(netler, y) - eksik(kendi, y)) - topla(isler, bulunan));
  const emanetler = new Map(oteki.map((n) => [n.uretimEmriId, goturulen(oteki.filter((x) => x.uretimEmriId === n.uretimEmriId))]));
  const bos = satirlar.map((s) => {
    if (!aranan.has(yer(s))) return 0n;
    const sahipli = topla(oteki.filter((n) => yer(n) === yer(s)), (n) => {
      const verilen = enAzi(emanetler.get(n.uretimEmriId)!, payi(n));
      emanetler.set(n.uretimEmriId, emanetler.get(n.uretimEmriId)! - verilen);
      return payi(n) - verilen;
    });
    return sifirdan(binde(s.serbest) - sahipli - pay(kendi, yer(s)));
  });
  let kayip = enAzi(sifirdan(topla(kaybolan, (y) => eksik(kendi, y)) - bulunan(kendi)), topla(bos, (m) => m) - otekiKayip);
  satirlar.forEach((s, i) => { kayip -= al(s, enAzi(kayip, bos[i]!)); });
  return satirlar.flatMap((s) => ((alinan.get(s) ?? 0n) > 0n ? [{ ...s, alinan: alinan.get(s)! }] : []));
}

// Kalite kararının çevireceği yoldaki teslimler (yoldaki parça gönderenin satırındadır). Teslim bölünmez: karara ve işin o satırdaki payına
// bütün olarak sığmayan çevrilmez. Başka işin adıyla yola çıkan yalnız gönderen işin o satırdaki payını aşan kadarsa (emanet) ve kararı
// verilen işin parçası satırda eksik duruyorsa çevrilir. Sahibi bilinmeyen (null) teslime dokunulmaz.
// Net, işin adıyla yola çıkanı düşülmüş gelir; satırdaki payı o kadar fazladır.
export type YoldakiTeslim = StokSatiri & { id: number; miktar: string; sahibi: number | null };
export function kararinTeslimleri<T extends YoldakiTeslim>(
  teslimler: readonly T[], satirlar: readonly KararSatiri[], netler: readonly KararNeti[], uretimEmriId: number, istenen: bigint,
): T[] {
  const ayniYer = (a: StokSatiri, b: StokSatiri): boolean => a.konumId === b.konumId && a.partiId === b.partiId;
  const yolda = (y: StokSatiri, uyar: (t: T) => boolean): bigint => teslimler.reduce((t, x) => t + (ayniYer(x, y) && uyar(x) ? binde(x.miktar) : 0n), 0n);
  const payi = (y: StokSatiri, is: number | null): bigint =>
    sifirdan(netler.reduce((t, n) => t + (n.uretimEmriId === is && ayniYer(n, y) ? binde(n.net) + binde(n.yolda) : 0n), 0n));
  const cevrilen: T[] = [];
  let kalan = istenen;
  const dene = (t: T, enCok: bigint): void => {
    const m = binde(t.miktar);
    if (m > kalan || m > enCok) return;
    cevrilen.push(t);
    kalan -= m;
  };
  const alinan = (y: StokSatiri, uyar: (t: T) => boolean): bigint => cevrilen.reduce((t, x) => t + (ayniYer(x, y) && uyar(x) ? binde(x.miktar) : 0n), 0n);
  for (const t of teslimler.filter((x) => x.sahibi === uretimEmriId)) dene(t, payi(t, uretimEmriId) - alinan(t, () => true));
  for (const t of teslimler.filter((x) => x.sahibi !== null && x.sahibi !== uretimEmriId)) {
    const emanet = yolda(t, (x) => x.sahibi === t.sahibi) - payi(t, t.sahibi) - alinan(t, (x) => x.sahibi === t.sahibi);
    // Satırda serbest duranın öteki işlerin yola çıkmamış payından artanı kararı verilen işindir.
    const digerleri = [...new Set(netler.filter((n) => n.uretimEmriId !== uretimEmriId && ayniYer(n, t)).map((n) => n.uretimEmriId))];
    const duran = sifirdan(binde(satirlar.find((s) => ayniYer(s, t))?.serbest ?? '0')
      - digerleri.reduce((x, is) => x + sifirdan(payi(t, is) - yolda(t, (y) => y.sahibi === is)), 0n));
    dene(t, enAzi(emanet, payi(t, uretimEmriId) - duran - alinan(t, () => true)));
  }
  return cevrilen;
}
// Kararın stokta karşılığı bulunamayan kısmından yolda olabilecek olan: işin adıyla ya da işi yazılmadan yola çıkmış, çevrilmeyen teslimler.
export const kararsizYolda = (kalanlar: readonly YoldakiTeslim[], uretimEmriId: number, kalan: bigint): bigint =>
  enAzi(sifirdan(kalan), kalanlar.reduce((t, x) => t + (x.sahibi === null || x.sahibi === uretimEmriId ? binde(x.miktar) : 0n), 0n));
export const yoldaKararsizIletisi = (adet: string): string =>
  `Karar yoldaki ${adet} parçaya işlenmedi; stokta "karar bekliyor" görünür. Teslim alan bu parçaları verilen karara göre ayırsın.`;
// 5383: karar verilirken uygunsuzlukta duran parça kırmızı kalır. Uygunsuzluk kapanmış ama parça bırakılmamış da olabilir.
export const uygunsuzluktaKararIletisi = (karar: 'onay' | 'ret', adet: string): string => (karar === 'onay'
  ? `${adet} adet uygunsuzlukta; onaylandı, uygunsuzluk kapanışında bırakılana kadar kırmızı kalır.`
  : `${adet} adet uygunsuzlukta; reddedildi, uygunsuzluk kapansa da kırmızı kalır.`);
export const bulunamayanKararIletisi = (adet: string): string => `${adet} adet stokta bulunamadı; karar o parçalara işlenmedi.`;

// Sayımın girdisi kaynak sırasıyla alınır; serbest olmayan (karar bekleyen, red) istasyondaki parça rezerve dışıdır ve uyarıyla
// kullanılır (135), serbestten yalnız emrin kullanabileceği kadarı (serbestHakki) alınır. kendi (5059): işin kendi payı; hak hâlin toplamından
// gelir ve başka işin eksisi kadar azdır, o eksi işin orada duran parçasını elinden almaz. Kendi payından alınan ortak hakkı da azaltır.
// aileHakki (5092): bölünmüş işte emrin, ailenin emirsiz lotta duran parçasından alabileceği; fazla sayan emir stokta boş parça dururken ya da üstü
// parçasını getirmişken ötekilerin parçasını almaz. Kimseye ayrılmamış (ortak) parça ve ailenin emirlere bölünmeyen kendi lotu buna girmez. kusurlu
// (5116): aynı sınır ailenin red ve karar bekleyen parçasında; toplam: ikisinden birlikte alınabilecek.
export interface AileHakki { serbest: bigint; kusurlu: bigint; toplam: bigint }
export function girdiSec<T extends { serbest: string; kaliteDurumu: KaliteDurumu; kendi?: true; ortak?: true; partiEmriId?: number | null }>(
  kaynaklar: readonly T[], istenen: bigint, serbestHakki: bigint, aileHakki: AileHakki | null = null,
): (T & { miktar: bigint })[] {
  const alinan: (T & { miktar: bigint })[] = [];
  let kalan = istenen;
  let hak = serbestHakki;
  const aile = aileHakki === null ? null : { ...aileHakki };
  for (const k of kaynaklar) {
    if (kalan <= 0n) break;
    const tur = aile === null || (k.partiEmriId ?? null) !== null ? null
      : k.kaliteDurumu === 'serbest' ? (k.ortak === true ? null : 'serbest') : k.kaliteDurumu === 'red' || k.kaliteDurumu === 'karar_bekliyor' ? 'kusurlu' : null;
    let s = binde(k.serbest);
    if (k.kaliteDurumu === 'serbest' && k.kendi !== true && s > hak) s = hak;
    if (aile !== null && tur !== null) for (const sinir of [aile[tur], aile.toplam]) if (s > sinir) s = sinir;
    if (s <= 0n) continue;
    const al = s < kalan ? s : kalan;
    alinan.push({ ...k, miktar: al });
    kalan -= al;
    if (k.kaliteDurumu === 'serbest') hak = al < hak ? hak - al : 0n;
    if (aile !== null && tur !== null) { aile[tur] -= al; aile.toplam -= al; }
  }
  return alinan;
}

// 4980: önce emrin kendi payı, sonra ayrılmamış kalan seçilir; aynı satırdan iki kez alınan tek hareketle düşer.
export function satirBasinaTek<T extends { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }>(alinan: readonly T[]): T[] {
  const m = new Map<string, T>();
  for (const x of alinan) {
    const a = [x.konumId, x.partiId, x.kaliteDurumu].join(':');
    const once = m.get(a);
    m.set(a, once === undefined ? x : { ...once, miktar: once.miktar + x.miktar });
  }
  return [...m.values()];
}
// Sıralı paylardan istenen kadarı, satır (parti) başına tek kalem; arkasından satırların kalanı. eksik: paylarla karşılanmayan.
export function oncelikliSec(paylar: readonly { partiId: number | null; miktar: bigint }[], istenen: bigint): { satirlar: { partiId: number | null; miktar: bigint }[]; eksik: bigint } {
  const [secilen, artan] = [new Map<number | null, bigint>(), new Map<number | null, bigint>()];
  const ekle = (m: Map<number | null, bigint>, partiId: number | null, x: bigint): void => { if (x > 0n) m.set(partiId, (m.get(partiId) ?? 0n) + x); };
  let eksik = istenen > 0n ? istenen : 0n;
  for (const { partiId, miktar } of paylar) {
    const duran = miktar > 0n ? miktar : 0n;
    const al = duran < eksik ? duran : eksik;
    eksik -= al;
    ekle(secilen, partiId, al);
    ekle(artan, partiId, duran - al);
  }
  return { satirlar: [secilen, artan].flatMap((m) => [...m].map(([partiId, miktar]) => ({ partiId, miktar }))), eksik };
}

// 4865: doğrudan sayılan hurda adıma gelen parçadır; emrin gelen hâlde payı (yolda olsa da) varken sayılmış parçasına dokunulmaz. Payı aşan
// kadarı sayılmış parçadan gider: sağlam sayılan parça sonradan hurda çıkmıştır.
export function kendiHaldenHurda(hurda: bigint, kalan: bigint, gelenPayi: bigint): bigint {
  const asan = hurda - (gelenPayi > 0n ? gelenPayi : 0n);
  if (asan <= 0n) return 0n;
  return asan < kalan ? asan : kalan;
}

// 4866: ilk adıma gelen hammaddeden henüz sayılmamış olan. null: bilinmez; emir yola çıkandan fazlasını saymış, hammaddesi kayıtlara girmeden
// işleniyordur. O durumda hurda da gelen hammaddedendir, sayılmış parça azalmaz.
export const gelecekHamPayi = (yolda: bigint, eksi: bigint): bigint | null => (eksi > yolda ? null : yolda - eksi);

// 4866: istasyondaki hâlsiz (hammadde) satırlar işlere bölünür. Sahip, birlikte bölünmüş emirlerin (aile) kimliğidir. Pay işin satıra
// getirdiği eksi harcadığıdır; işin kalan ihtiyacını (null: bilinmez, sınır yok) satırların toplamında bir kez aşar. Paylar satırda duranı
// aşarsa eski iş önce alır; hiçbir işin payı olmayan kalan ortaktır.
// Kaliteyi emirsiz bir karar değiştirdiyse işin neti eski kalitede kalır: satırında karşılığı olmayan net aynı yer ve partinin (yer) öteki
// kalitesinden alınır. Karar bekleyen ve red satır (kullanilir değil) yalnız kendi netini tutar, bölünmez ve ihtiyacı karşılamaz.
export interface HamSatir { anahtar: string; yer: string; kullanilir: boolean; miktar: bigint; sahibi: number | null; netler: ReadonlyMap<number, bigint> }
export interface HamPay { paylar: ReadonlyMap<number, bigint>; ortak: bigint }
export function hamPaylari(satirlar: readonly HamSatir[], kalanIhtiyac: ReadonlyMap<number, bigint | null>): Map<string, HamPay> {
  const kucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  const eskiOnce = (m: ReadonlyMap<number, bigint>): [number, bigint][] => [...m].sort(([a], [b]) => a - b);
  const sinir = new Map(kalanIhtiyac);
  const sinirdan = (is: number, m: bigint): bigint => {
    const kalan = sinir.get(is) ?? null;
    if (kalan === null) return m;
    const al = kucuk(kalan, m);
    sinir.set(is, kalan - al);
    return al;
  };
  // İşin kendi lotu zaten yalnız onundur: ihtiyacını önce o karşılar.
  for (const x of satirlar) if (x.kullanilir && x.sahibi !== null && x.miktar > 0n) sinirdan(x.sahibi, x.miktar);
  const bolunen = satirlar.filter((x) => x.sahibi === null).map((x) => ({ ...x, kalan: x.miktar > 0n ? x.miktar : 0n, paylar: new Map<number, bigint>() }));
  const artan = new Map<string, Map<number, bigint>>();
  for (const x of bolunen) {
    const a = artan.get(x.yer) ?? new Map<number, bigint>();
    artan.set(x.yer, a);
    let duran = x.kalan;
    for (const [is, net] of eskiOnce(x.netler)) {
      const m = net > 0n ? kucuk(net, duran) : 0n;
      duran -= m;
      if (net !== m) a.set(is, (a.get(is) ?? 0n) + net - m);
      const pay = x.kullanilir ? sinirdan(is, m) : m;
      if (pay > 0n) x.paylar.set(is, pay);
      x.kalan -= pay;
    }
  }
  for (const x of bolunen.filter((k) => k.kullanilir)) {
    for (const [is, fazla] of eskiOnce(artan.get(x.yer)!)) {
      const pay = fazla > 0n && x.kalan > 0n ? sinirdan(is, kucuk(fazla, x.kalan)) : 0n;
      if (pay === 0n) continue;
      artan.get(x.yer)!.set(is, fazla - pay);
      x.paylar.set(is, (x.paylar.get(is) ?? 0n) + pay);
      x.kalan -= pay;
    }
  }
  const bolme = new Map(bolunen.map((x) => [x.anahtar, x]));
  return new Map(satirlar.map((x): [string, HamPay] => {
    const b = bolme.get(x.anahtar);
    return [x.anahtar, b === undefined ? { paylar: new Map([[x.sahibi!, x.miktar > 0n ? x.miktar : 0n]]), ortak: 0n } : { paylar: b.paylar, ortak: b.kalan }];
  }));
}

// 5283: istasyondan giden hammadde kimin adıyla yazılmış olursa olsun duran parçadır: gidenin kendi payı ile ortağı aşan kadarı ötekilerin
// payından gitmiştir. Düşülmezse giden parçanın payı kayıtta kalır ve sonradan başka iş için geleni kapatır. Önce ötekilerin ihtiyacını aşanı,
// sonra malzemesi en önce gelen iş eksilir. Götürenin bu yüzden doğan eksisi borç değildir: sonra getirdiği yine onundur. Götürdüğünü aynı yerden
// kendi adıyla geri getirirse iadedir, giderken kimdense ona döner. Depoda götüren bağışlanmaz: işin alıp fazlasını bıraktığı depo malı onun
// değildir. Olaylar tek yer ve lotundur, yazılma sırasıyla; is null işsizdir (ortak); oteki, taşımanın öteki istasyonudur (depo değilse).
// kalanIhtiyac'ta olmayan iş kapanmıştır, artanı ortak gibi önce gider; null, ihtiyacı okunamayan iştir.
// giden: taşınan, işsiz çıkan ya da duran parçadan harcanan. borc: gelmeden harcanan (onaylı eksi), kimsenin payından gitmez. donen: sayımı
// azaltılan üretimden geri gelen; işin son harcadığı kimdense ona döner. eksik, fazla: istasyon sayımı; fazla çıkan, önceki eksiğin sahibine
// döner. degisen: yerinde kalite değişimi, çıkış değildir. sarf: işin ihtiyacından düşen harcama ve onun dönüşü.
export interface HamOlayi { is: number | null; kalite: string; miktar: bigint; tur: 'gelen' | 'giden' | 'borc' | 'donen' | 'eksik' | 'fazla' | 'degisen'; sarf: boolean; oteki: number | null }
export interface PayDuzeltmesi { is: number; kalite: string; miktar: bigint }
// Çıkanın bir kısmı kimindi. sahip: ortak ya da payı eksilen iş; kendi: çıkaranın payı ya da borcu.
interface CikanKisim { sahip: number | 'ortak' | 'kendi'; kalite: string; miktar: bigint }
export function payindanGidenler(olaylar: readonly HamOlayi[], kalanIhtiyac: ReadonlyMap<number, bigint | null>, depoda = false): PayDuzeltmesi[] {
  const kucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  const arti = (x: bigint): bigint => (x > 0n ? x : 0n);
  const duzeltmeler: PayDuzeltmesi[] = [];
  const netler = new Map<number, Map<string, bigint>>();
  const neti = (is: number): bigint => [...(netler.get(is)?.values() ?? [])].reduce((t, m) => t + m, 0n);
  // Payı olan işler, malzemesi önce gelen önce.
  const paylilar = new Set<number>();
  const ekle = (is: number, kalite: string, miktar: bigint): void => {
    const m = netler.get(is) ?? new Map<string, bigint>();
    netler.set(is, m.set(kalite, (m.get(kalite) ?? 0n) + miktar));
    if (neti(is) > 0n) paylilar.add(is);
    else paylilar.delete(is);
  };
  const duzelt = (is: number, kalite: string, miktar: bigint): void => {
    if (miktar === 0n) return;
    ekle(is, kalite, miktar);
    duzeltmeler.push({ is, kalite, miktar });
  };
  // İşin o andaki ihtiyacı: bugün kalanı ile o andan sonra bu satırdan harcadığı.
  const harcanacak = new Map<number, bigint>();
  for (const x of olaylar) if (x.is !== null && x.sarf) harcanacak.set(x.is, (harcanacak.get(x.is) ?? 0n) - x.miktar);
  const fazlasi = (is: number): bigint => {
    const kalan = kalanIhtiyac.get(is) ?? null;
    return kalan === null ? 0n : arti(neti(is) - kalan - arti(harcanacak.get(is) ?? 0n));
  };
  // Geri gelebilecek çıkanlar, son çıkan sonda: işin harcadıkları, işin aynı yere taşıdıkları ve istasyon sayımının eksikleri.
  const cikanlar = new Map<string, CikanKisim[]>();
  const yigini = (x: HamOlayi): CikanKisim[] => {
    const anahtar = x.tur === 'eksik' || x.tur === 'fazla' ? 'sayim' : x.sarf ? `harcanan:${String(x.is)}` : x.is !== null && x.oteki !== null ? `tasinan:${String(x.is)}:${String(x.oteki)}` : null;
    if (anahtar === null) return [];
    const l = cikanlar.get(anahtar) ?? [];
    cikanlar.set(anahtar, l);
    return l;
  };
  const geriGelen = ({ is, kalite, miktar }: HamOlayi, yigin: CikanKisim[]): void => {
    for (let kalan = miktar; kalan > 0n && yigin.length > 0;) {
      const son = yigin.at(-1)!;
      const m = kucuk(kalan, son.miktar);
      kalan -= m;
      son.miktar -= m;
      if (son.miktar === 0n) yigin.pop();
      if (son.sahip === 'kendi') continue;
      if (is !== null && !depoda) duzelt(is, kalite, -m);
      if (son.sahip !== 'ortak') duzelt(son.sahip, son.kalite, m);
    }
  };
  let duran = 0n;
  for (const x of olaylar) {
    const kendi = x.is === null ? 0n : arti(neti(x.is));
    const ortak = arti(duran - [...paylilar].reduce((t, is) => t + neti(is), 0n));
    duran += x.miktar;
    if (x.is !== null) {
      ekle(x.is, x.kalite, x.miktar);
      if (x.sarf) harcanacak.set(x.is, harcanacak.get(x.is)! + x.miktar);
    }
    const yigin = yigini(x);
    if (x.tur === 'donen' || x.tur === 'fazla' || x.tur === 'gelen') geriGelen(x, yigin);
    if (x.tur === 'borc') yigin.push({ sahip: 'kendi', kalite: x.kalite, miktar: -x.miktar });
    if (x.tur !== 'giden' && x.tur !== 'eksik') continue;
    const payiAsan = arti(-x.miktar - kendi);
    const ortaktan = kucuk(payiAsan, ortak);
    let baskasindan = payiAsan - ortaktan;
    for (const c of [{ sahip: 'kendi', kalite: x.kalite, miktar: -x.miktar - payiAsan }, { sahip: 'ortak', kalite: x.kalite, miktar: ortaktan }] as const) if (c.miktar > 0n) yigin.push({ ...c });
    const al = (is: number, enFazla: bigint): void => {
      let m = kucuk(enFazla, baskasindan);
      baskasindan -= m;
      const kaliteler = netler.get(is)!;
      for (const kalite of [x.kalite, ...[...kaliteler.keys()].filter((k) => k !== x.kalite)]) {
        const y = kucuk(m, arti(kaliteler.get(kalite) ?? 0n));
        duzelt(is, kalite, -y);
        if (y > 0n) yigin.push({ sahip: is, kalite, miktar: y });
        m -= y;
      }
    };
    const otekiler = [...paylilar].filter((is) => is !== x.is);
    for (const is of otekiler) if (!kalanIhtiyac.has(is)) al(is, arti(neti(is)));
    for (const is of otekiler) al(is, fazlasi(is));
    for (const is of otekiler) al(is, arti(neti(is)));
    if (x.is !== null && !depoda) duzelt(x.is, x.kalite, payiAsan);
  }
  return duzeltmeler;
}

// Rezerve sınırı: emir statüdeki toplamdan başka emirlere ayrılanı kullanamaz; istenen bunun üstündeyse kalan kadarı.
export function rezerveSiniri(toplam: bigint, digerlerine: bigint, istenen: bigint): bigint {
  const serbest = toplam - digerlerine;
  if (serbest <= 0n) return 0n;
  return istenen < serbest ? istenen : serbest;
}

// Fason gönderimi eksik gitti mi: istasyonda yeterli parça yoksa olan kadar taşınır (reddedilmez); beklenenden az taşınmışsa eksiktir.
export const fasonGonderimiEksikMi = (beklenen: bigint, tasinan: bigint): boolean => beklenen > 0n && tasinan < beklenen;

// 94 a: eski etiketin QR'ı eski kodu taşır; kodu değişip açık kalan konum yeniden basılır, kapanan konuma etiket gerekmez.
export function koduDegisenler(
  onceki: readonly { id: number; kod: string }[],
  sonraki: readonly { id: number; kod: string; tur: KonumTuru; ad: string | null; bolmeNo: number | null; katNo: number | null; aktif: boolean; satirSayisi: number }[],
): KoduDegisenKonum[] {
  const eski = new Map(onceki.map((k) => [k.id, k.kod]));
  return sonraki.flatMap((k) => {
    const eskiKod = eski.get(k.id);
    return eskiKod === undefined || eskiKod === k.kod || !k.aktif ? []
      : [{ konumId: k.id, eskiKod, yeniKod: k.kod, tur: k.tur, ad: k.ad, bolmeNo: k.bolmeNo, katNo: k.katNo, satirSayisi: k.satirSayisi }];
  }).sort((a, b) => a.yeniKod.localeCompare(b.yeniKod, 'tr'));
}

// 147 b: red parça sevke uyarıyla çıkar ve sevk kaydına "red" notu düşer; karar bekleyen parça sevke çıkamaz. Öbür çıkışlarda (sarf, fire,
// numune) karar bekleyen ve red parça uyarıyla düşer (135). Serbest ve şartlıda uyarı yok.
export function cikisKaliteKarari(kalite: KaliteDurumu, cikisNedeni: string): { engel: string } | { uyari: string; not: string | null } | null {
  if (kalite === 'serbest' || kalite === 'sartli') return null;
  if (cikisNedeni === 'sevk') {
    return kalite === 'karar_bekliyor' ? { engel: 'Karar bekleyen parça sevke çıkamaz; kalite kararını bekleyin.' }
      : { uyari: 'Red parça sevke çıktı; sevk kaydına "red" notu düştü.', not: 'Red parça' };
  }
  return { uyari: kalite === 'red' ? 'Red parça düşüldü.' : 'Karar bekleyen parça düşüldü.', not: null };
}
// Denetim #15 (229 a, 147 b): karantinadaki parça depoda yalnız imha edilir; hurdaya taşınır ya da fire nedeniyle çıkar. Serbest bırakma
// Kalite Merkezi'nin kararıyla olur (stok/disari karantinadanBirak). Karantinaya taşıma serbesttir.
export const KARANTINA_ENGELI = 'Karantinadaki parça yalnız hurdaya taşınır ya da fire nedeniyle çıkar; serbest bırakma Kalite Merkezi kararıyla olur.';
export function karantinaEngeli(kaynakTuru: KonumTuru, g: { cikisNedeni: string } | { hedefTuru: KonumTuru }): string | null {
  if (kaynakTuru !== 'karantina') return null;
  return ('cikisNedeni' in g ? g.cikisNedeni === 'fire' : g.hedefTuru === 'hurda') ? null : KARANTINA_ENGELI;
}
// ---- Emirsiz fason (4731) --------------------------------------------------------------------------------------------------------
// Fasona gidiş kaydı olmayan parçanın dönüşü hiçbir listede beklemez; bu yüzden elle seçilen hedef fason konumu olamaz.
export const FASONA_ELLE_KAPALI = "Fasona gidecek parçayı Depo işleri'nden gönderin; elle taşınırsa dönüşü listede beklemez.";
export const elleHedefEngeli = (tur: KonumTuru): string | null => (tur === 'fason' ? FASONA_ELLE_KAPALI : null);
export const EMIRSIZ_FASON_KAYNAK = 'Parça zaten firmanın konumunda; çıkacağı depo yerini seçin.';
export const EMIRSIZ_FASON_KARANTINA = 'Karantinadaki parça fasona çıkamaz; kalite kararını bekleyin.';
export const EMIRSIZ_FASON_AKISTA = 'Bu parçanın üretim emri sürüyor; üretim akışından gönderin.';
export const EMIRSIZ_FASON_NCR = 'Bu partinin açık uygunsuzluk (NCR) kaydı var; fasona çıkamaz.';
export const EMIRSIZ_FASON_BAKIYE_YOK = 'fasona çıkamaz';
// Gönderme penceresinin yerleri: çıkışta reddedilecek yer hiç önerilmez. ayrilmamis: malzemenin başka işe ayrılmamış toplamı.
export interface FasonaCikacakYer { konumId: number; konumKod: string; konumTur: string; partiId: number | null; lotNo: string | null; miktar: string; yolda: string }
export function fasonaCikacakYerler(l: readonly FasonaCikacakYer[], ayrilmamis: bigint, kapaliPartiler: ReadonlySet<number>): { konumId: number; konumKod: string; partiId: number | null; lotNo: string | null; miktar: string }[] {
  return l.flatMap((y) => {
    if (firmaKonumuMu(y.konumTur as KonumTuru) || y.konumTur === 'karantina' || (y.partiId !== null && kapaliPartiler.has(y.partiId))) return [];
    const serbest = binde(y.miktar) - binde(y.yolda), miktar = serbest < ayrilmamis ? serbest : ayrilmamis;
    return miktar <= 0n ? [] : [{ konumId: y.konumId, konumKod: y.konumKod, partiId: y.partiId, lotNo: y.lotNo, miktar: bindenMetin(miktar) }];
  });
}
export const EMIRSIZ_DONUS_MIKTARI = 'Aynı parça dönünce giden ve dönen miktar aynıdır; firmada kalan parça beklemeye devam eder, hurda olan Depo işleri\'nden yazılır.';
export const EMIRSIZ_DONUS_BAGI_KOPMAZ = 'Bu parça fasondan dönmüş yazılmış; düzeltmede gönderimine bağlı kalır. Dönmediyse miktarını 0 yazın.';
export const FASONDA_KAYITLI = 'Bu parça fasonda kayıtlı; çıkışı geri alın ya da dönüşü kabul edin';
// Firmadayken kalite kararı düşen parçada karar en sıkıdan başlayarak dağıtılır: karışık satırdan bir bölümü dönünce hangisinin döndüğü
// bilinmez, serbest sayılmaz. Toplam yetmezse null.
const KALITE_SIKILIGI: Readonly<Record<KaliteDurumu, number>> = { red: 0, karar_bekliyor: 1, sartli: 2, serbest: 3 };
export function kaliteyeDagit(satirlar: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[], miktar: bigint): { kaliteDurumu: KaliteDurumu; miktar: bigint }[] | null {
  const paylar: { kaliteDurumu: KaliteDurumu; miktar: bigint }[] = [];
  let kalan = miktar;
  for (const s of [...satirlar].sort((a, b) => KALITE_SIKILIGI[a.kaliteDurumu] - KALITE_SIKILIGI[b.kaliteDurumu])) {
    const eldeki = binde(s.miktar);
    const pay = eldeki < kalan ? eldeki : kalan;
    if (pay <= 0n) continue;
    paylar.push({ kaliteDurumu: s.kaliteDurumu, miktar: pay });
    kalan -= pay;
  }
  return kalan > 0n ? null : paylar;
}
export const KALITE_DURUMU_ADI: Readonly<Record<KaliteDurumu, string>> = { serbest: 'serbest', karar_bekliyor: 'karar bekliyor', sartli: 'şartlı', red: 'red' };
export const kaliteDokumu = (paylar: readonly { kaliteDurumu: KaliteDurumu; miktar: bigint }[]): string => paylar.map((p) => `${bindenMetin(p.miktar)} ${KALITE_DURUMU_ADI[p.kaliteDurumu]}`).join(', ');
export const EMIRSIZ_FASON_DUZELTILMEZ = 'Bu hareket fason gönderiminin; Depo işleri\'nden geri alınır.';
// Hareketin gönderimi açıklamasından bulunur (depo çıkışının öbür kalemlerindeki gibi).
export const emirsizFasonAciklamasi = (kalemId: number): string => `Depo çıkışı · kalem ${String(kalemId)} · emirsiz fason`;
export const emirsizHurdaAciklamasi = (kalemId: number, neden: string): string => `Firmada hurda / kayıp · kalem ${String(kalemId)} · ${neden}`.slice(0, 200);
export const emirsizFasonHareketiMi = (h: { akis: string | null; aciklama: string | null }): boolean =>
  h.akis === 'fason' && h.aciklama !== null && (/ · emirsiz fason$/.test(h.aciklama) || /^Firmada hurda( \/ kayıp| geri alındı) · kalem \d+/.test(h.aciklama));
// Firmada kayıtlı gönderimin parçası, kaydı kapanmadan fason konumundan eksilemez; aynı yerdeki kayıtsız fazlası düşebilir.
export const kayitliFasonEngeli = (firmada: bigint, dusen: bigint, kayitli: bigint): string | null => (kayitli > 0n && firmada - dusen < kayitli ? FASONDA_KAYITLI : null);
// 5382: firması seçilmeden fasona gönderilen parçanın yeri ve firma seçilince yazılan geçiş.
export const FIRMASIZ_FASON_YERI = 'Fasonda, firma seçilmedi';
export const FIRMA_SECILDI = 'Fason firması seçildi';
export const firmaSecimiGecisiMi = (aciklama: string | null): boolean => aciklama !== null && aciklama.startsWith(`${FIRMA_SECILDI} · `);
export const FIRMA_GECISI_KALIR = 'Bu taşıma fason firması seçilince yazıldı; geri alınmaz ve düzeltilmez. Parça firmada görünür, dönüşü oradan yazılır.';
export const FIRMASIZ_FASON_ELLE = 'Bu parça firması seçilmeden fasona gitti; dönüşünü üretim girişi tablosundan yazın ya da operasyonun firmasını seçin.';
export const FIRMASIZ_FASON_SABIT = 'Firması seçilmemiş fason parçalarının yeridir; adı, türü ve durumu değiştirilmez.';
export const FIRMASIZ_DONUS_TABLODAN = 'Bu operasyonun fason firması seçilmedi; dönüşü üretim girişi tablosundan yazın ya da önce firmayı seçin.';
// 1205, 1206: fason işinden dönen parça GKK kararına kadar karantinada karar bekliyor durur; konum seçilirse karantina türündedir.
// 4000: gönderim istasyonda parça yokken de yazılır (borç #440, 16.10); firmada parça yoksa depocuya hangisi olduğu söylenir.
// 4298 (D4 f, madde 9): doğrudan sevk (giriş + sonraki firmaya çıkış tek işlem) iletileri.
export const DOGRUDAN_SEVK_GKK = 'Arkasında GKK olan fason dönüşü önce kalite kararı bekler; sonraki firmaya gönderim karardan sonra ayrıca yazılır.';
export const DOGRUDAN_SEVK_HEDEF_YOK = 'Doğrudan sevk için sonraki adım firması seçili bir fason olmalı (yeni kontrol modelli emirde).';
export const DOGRUDAN_SEVK_GERI_ALMA = 'Bu hareket firmadan firmaya doğrudan sevkin parçası; parça sonraki firmaya çıktığı için geri alınırsa konum eksiye düşer. Farkı Stok Merkezi\'nde hareketle düzeltin.';
export const DOGRUDAN_SEVK_EKSIK = 'Girişin hepsi sonraki firmaya çıkarılamadı; doğrudan sevk yazılmadı.';
// elleOlur: işin parçası hammaddenin işlenmiş hâliyse eksik malzemeyi işe vermek dönüşü açar; ilk adımı fason olan ve dallı işte açmaz.
export const fasonDonusParcaGitmedi = (elleOlur: boolean): string =>
  `Bu işin gönderimi stoktan parça taşımadan yazılmış (gönderirken istasyonda parça yoktu); firmada bu işin parçası yok.${elleOlur ? ' İşin hammaddesi eksik verildiyse Stok Merkezi\'nde "Üretime sarf" nedeniyle bu işe verin, dönüşü yeniden yazın.' : ''} Parça başka bir konumdaysa firmanın Yolda konumuna taşıyıp dönüşü yeniden yazın.`;
// 4825: red dönen parça yeni kalite kararı beklemez; kişi onu sağlam parçayla karıştırmasın diye adedi söylenir.
export const fasonRedDondu = (adet: number, dogrudanSevk: boolean): string =>
  `Dönen parçanın ${String(adet)} adedi red: karantinaya red girdi${dogrudanSevk ? ', sonraki firmaya gitmedi' : ''}. Kararı Kalite Merkezi'ndeki uygunsuzluk kaydındadır.`;
// 5057: birleştirme fasonu.
export const birlestirmeEksikDal = (adet: number, eksikler: readonly { opNo: number; giden: number }[]): string => {
  const enCok = Math.min(...eksikler.map((e) => e.giden));
  return `Bu fason adımı dalları birleştiriyor, ${String(adet)} adet için her dalın parçası gerekir. ${eksikler.map((e) => `OP ${String(e.opNo)}: stokta ${String(e.giden)} adetlik parça var`).join('; ')}. Gidiş yazılmadı; `
    + (enCok > 0 ? `${String(enCok)} adet gönderin ya da eksik parçanın sayımını ve yerini düzeltin.` : 'eksik parçanın sayımını ve yerini düzeltin.');
};
export const BIRLESTIRME_AKTARILMAZ = 'Dalların birleştiği fason adımında parça firmadan firmaya aktarılmaz; öteki dalın parçası geride kalırdı. Parçayı mal kabulden alın, sonraki firmaya fason gidişiyle gönderin.';
export const BIRLESTIRME_DOGRUDAN_SEVK = 'Dalların birleştiği fason adımında doğrudan sevk yazılmaz; öteki dalın parçası geride kalırdı. Dönüşü doğrudan sevk seçmeden yazıp adımı tamamlayın; sonra bütün dalların parçasını sonraki firmaya fason gidişiyle gönderin.';
export const fasondaRedVar = (adet: number): string => `Firmada ${String(adet)} adet red parça daha var; gelenlerin içindeyse ayırın.`;
export const FASON_DONUS_HEPSI_DONDU = 'Bu işin firmaya giden parçalarının hepsi döndü; firmada dönecek parça kalmadı.';
// 4827: fason dönüşünde girilen sağlam adedin üçe ayrılışı. acik: gönderilenin hesabı kapanmamış adedi (hasarlı da ondan düşer); stok: firma
// konumlarında görünen adet. Açığa sığmayan fazladır (firma çok göndermiş ya da yanlış sayılmış). Açığa sığıp stokta görünmeyen fazla
// değildir: parça gitmiş ama stoktan taşınmamıştır, işin açığında kalır.
export interface FasonDonusPayi { islenen: number; fazla: number; tasinmamis: number }
export function fasonDonusPayi(d: { girilen: number; hasar: number; acik: number; stok: number }): FasonDonusPayi {
  const sigan = Math.min(d.girilen, Math.max(0, d.acik - d.hasar));
  const islenen = Math.min(sigan, Math.max(0, d.stok - d.hasar));
  return { islenen, fazla: d.girilen - sigan, tasinmamis: sigan - islenen };
}
// Girilen adet için yazılan sipariş miktarının işlenen adede düşeni; hepsi işlendiyse yazılan aynen kalır.
export function islenenPayi(yazilan: string | undefined, islenen: bigint, girilen: bigint): string | undefined {
  return yazilan === undefined || girilen <= 0n || islenen >= girilen ? yazilan : bindenMetin(binde(yazilan) * islenen / girilen);
}
export const fasonFazlasiMetni = (k: { emirNo: string; opNo: number; firmada: number; girilen: number; islenecek: number; fazla: number; tasinmamis: number }): string => [
  `${k.emirNo} OP ${String(k.opNo)}: ${k.fazla > 0 ? `firmada ${String(k.firmada)} adet görünüyor` : `işin kaydında firmada ${String(k.firmada)} adet`}, ${String(k.girilen)} girdiniz.`,
  ...(k.fazla > 0 ? [`${String(k.fazla)} adet fazla.`] : []),
  ...(k.tasinmamis > 0 ? [`${String(k.tasinmamis)} adet stokta firmada görünmüyor; işlenmez, işin firmadaki açığında kalır.`] : []),
  `İşlenecek: ${String(k.islenecek)}.`,
].join(' ');
// 5279: başka iş için istasyona getirilmiş hammaddenin gönderimi. Binde bir, birim çevriminin artığıdır; sorulmaz.
export const YUVARLAMA_ARTIGI = 1n;
export const onaydanCokMu = (eksilen: ReadonlyMap<number, bigint>, onay: readonly { uretimEmriId: number; miktar: string }[]): boolean =>
  [...eksilen].some(([is, m]) => !onay.some((o) => Number(o.uretimEmriId) === is && binde(o.miktar) >= m));
// Sayının okunuşuna göre iyelik eki: 4'ü, 6'sı, 9'u, 1,5'i (ondalıkta son okunan, ondalık kısımdır).
export function sayiyaIyelik(sayi: string): string {
  const okunan = sayi.split(/[.,]/).at(-1)!.replace(/^0+(?=\d)/, '');
  const birler: Readonly<Record<string, string>> = { 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u' };
  const onlar: Readonly<Record<string, string>> = { 1: 'u', 2: 'si', 3: 'u', 4: 'ı', 5: 'si', 6: 'ı', 7: 'i', 8: 'i', 9: 'ı' };
  const sifir = /0*$/.exec(okunan)![0].length;
  const son = okunan.at(-1 - sifir) ?? '';
  const ek = son === '' ? 'ı' : sifir === 0 ? birler[son]! : sifir === 1 ? onlar[son]! : sifir === 2 ? 'ü' : sifir < 6 ? 'i' : 'u';
  return `${sayi}'${ek}`;
}
export function baskaIsMetni(isler: readonly { emirNo: string; miktar: string; birim: string | null }[], eylem: 'gonder' | 'al'): string {
  const kadar = (x: { miktar: string; birim: string | null }): string => (x.birim === null || adetBirimiMi(x.birim) ? sayiyaIyelik(sadeMiktar(x.miktar)) : `${sadeMiktar(x.miktar)} ${x.birim} kadarı`);
  const parcalar = isler.map((x) => `${kadar(x)} ${x.emirNo}`).join(', ');
  return `Bu malzemenin ${parcalar} için getirildi. ${eylem === 'al' ? 'Alırsanız' : 'Gönderirseniz'} ${isler.length === 1 ? 'o iş' : 'bu işler'} eksik kalır.`;
}
export const baskaIsNotu = (emirNolar: readonly string[]): string => `${emirNolar.join(', ')} için getirilmişti`;
// Kayıt notu 200 karakterdir; başa yazılan kesilmez.
export const notuBasa = (bas: string | null, aciklama: string | null): string | null => (bas === null ? aciklama : [bas, aciklama].filter((x) => x !== null).join(' · ').slice(0, 200));
// 4394 yetki kartı a: `stok.fason-donus` (stok girişi olmayan planlama ve üretim müdürü) yalnız fason işine bağlı dönüş yazar; başka mal kabul
// türü, fasonsuz satır ve taslak silme bu yetkiyle girmez. 4560 D3 (tur 2 a): sipariş satırı yoksa da yazar (bağ bekler); bağı kurmak stok.giris ister.
export const FASON_DONUS_YETKI_DISI = 'Fason dönüşü yetkisiyle yalnız fason işine bağlı dönüş yazılır.';
export const yalnizFasonDonusuMu = (g: { tur: string; taslakSil?: boolean; satirlar: readonly { fasonIsi?: unknown }[] }): boolean =>
  g.tur === 'satin_alma' && g.taslakSil !== true && g.satirlar.length > 0 && g.satirlar.every((x) => x.fasonIsi !== undefined);
// 4560 D3: sonradan bağlamada bağlanacak satır yok, düzeltilmiş ya da zaten bağlı.
export const SIPARIS_BAGI_BEKLEMIYOR = 'Bu mal kabul satırı sipariş bağı beklemiyor (zaten bağlı ya da belgesi düzeltilmiş).';
export const SIPARIS_BAGI_HIZMET_DEGIL = 'Fason dönüşü yalnız hizmet sipariş satırına bağlanır.';
export const SIPARIS_BAGI_FIRMA_FARKLI = 'Sipariş satırı fason işinin firmasına ait değil.';
export const FASON_DONUS_KARANTINA = 'Fason dönüşü karantina konumuna girer; GKK kararından sonra çıkar.';
export const FASON_ISI_SIPARISTEN_FARKLI = 'Bu hizmet sipariş satırı başka bir fason işine bağlı; dönüş kendi işiyle yazılır.';
export const KARANTINA_KONUMU_YOK = 'Karantina alanı tanımlanmamış; fason dönüşü için Fabrika Haritası\'nda karantina alanı çizin.';
export const fasonDonusKonumuEngeli = (tur: KonumTuru): string | null => (tur === 'karantina' ? null : FASON_DONUS_KARANTINA);
// 1246 (1247 d, 1251): kartı GKK isteyen satın alma lotu karantinaya karar bekliyor girer; konum seçilirse karantina türündedir.
export const GKK_GIRIS_KARANTINA = 'Giriş kalite kontrolü isteyen kart karantina konumuna girer; kalite kararından sonra çıkar.';
export const GKK_KARANTINA_KONUMU_YOK = 'Karantina alanı tanımlanmamış; giriş kalite kontrolü için Fabrika Haritası\'nda karantina alanı çizin.';
export const gkkGirisKonumuEngeli = (tur: KonumTuru): string | null => (tur === 'karantina' ? null : GKK_GIRIS_KARANTINA);
// 2884: aktif karantina konumu yoksa neden haritadan söylenir; ilk ileti ne yapılacağını söyler. Haritada karantina alanı yoksa bugünkü
// ileti kalır. Alanı olan pasif konum eşlemede yeniden açılır (haritaPlani), bu yüzden "eşlenmemiş" sayılır. Karantina fabrika geneli
// türdür: bölüm deposu yoksa ANA depoya bağlanır; ikisi de yoksa konum olamaz. Stoklu konumun türü eşlemede değişmez.
export type KarantinaEksigi = 'haritada_yok' | 'eslenmemis' | 'deposuz' | 'stoklu_tur';
export function karantinaEksigi(g: { alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[]; konumlar: readonly HaritaKonumu[] }): KarantinaEksigi {
  const alanlar = g.alanlar.filter((a) => a.tur === 'karantina');
  if (alanlar.length === 0) return 'haritada_yok';
  const depolu = new Set(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [d.salonId] : [])));
  const anaVar = g.depolar.some((d) => d.kod === 'ANA' && d.aktif);
  const baglanan = alanlar.filter((a) => anaVar || depolu.has(a.salonId));
  if (baglanan.length === 0) return 'deposuz';
  const alanKonumu = new Map(g.konumlar.flatMap((k) => (k.alanId === null ? [] : [[k.alanId, k] as const])));
  const turuTakili = (a: HaritaAlani): boolean => { const k = alanKonumu.get(a.id); return k !== undefined && k.tur !== 'karantina' && k.satirSayisi > 0; };
  return baglanan.every(turuTakili) ? 'stoklu_tur' : 'eslenmemis';
}
export function karantinaYokIletisi(neden: KarantinaEksigi, amac: 'fason' | 'gkk'): string {
  const icin = amac === 'fason' ? 'fason dönüşü' : 'giriş kalite kontrolü';
  switch (neden) {
    case 'haritada_yok': return amac === 'fason' ? KARANTINA_KONUMU_YOK : GKK_KARANTINA_KONUMU_YOK;
    // 4604 D4: eşleme harita kaydında ve geçiş işinde kendiliğinden koşar; kişiye söylenecek tek adım haritayı kaydetmektir.
    case 'eslenmemis':
    case 'deposuz': return `Karantina alanı haritada var ama stok konumu henüz açılmadı; ${icin} için Fabrika Haritası'nı bir kez kaydedin.`;
    case 'stoklu_tur': return `Karantina alanının stok konumunda başka türde stok var; tür stok taşınmadan değişmez. ${icin} için stoğu taşıyın, sonra Fabrika Haritası'nı kaydedin.`;
  }
}
// 1246 (VARSAYIM): kalite kararı verilmiş GKK satırının stoğu karantinadan çıkmış ya da red olmuştur; ters hareket onu geri alamaz.
export function girisKontroluDuzeltmeEngeli(satirlar: readonly { miktar: string; bekleyen: string }[]): string | null {
  return satirlar.some((s) => binde(s.bekleyen) < binde(s.miktar))
    ? 'Bu belgede giriş kontrolü kararı verilmiş satır var; düzeltme onu geri alamaz. Farkı Kalite Merkezi ve Stok Merkezi\'nde düzeltin.'
    : null;
}
export function kaliteDegisimiEngeli(kaynak: KaliteDurumu, hedef: KaliteDurumu, mevcut: string, miktar: string): string | null {
  if (kaynak === hedef) return 'Kaynak ve hedef kalite durumu aynı.';
  if (binde(mevcut) < binde(miktar)) return `Bu kalite durumunda yeterli stok yok. Mevcut: ${bindenMetin(binde(mevcut))}.`;
  return null;
}

// 4823: kalite istasyonunun lot reddi ve kalkışı. Aranan her yer (adımın bir girdisi ya da sayılmış çıktısı) kendi miktarını satırlardan sırayla
// alır; bir satır iki yere sayılmaz. statuler null: her statü.
export interface LotReddiYeri { malzemeId: number; statuler: readonly (number | null)[] | null; adet: bigint; miktar: bigint }
export function lotReddiDagit<S extends { malzemeId: number; statuId: number | null; miktar: string }>(
  yerler: readonly LotReddiYeri[], satirlar: readonly S[],
): { yer: LotReddiYeri; alinan: (S & { alinan: bigint })[] }[] {
  const kalanlar = satirlar.map((s) => binde(s.miktar));
  return yerler.map((yer) => {
    let gereken = yer.miktar;
    const alinan: (S & { alinan: bigint })[] = [];
    satirlar.forEach((s, i) => {
      if (gereken <= 0n || s.malzemeId !== yer.malzemeId || (yer.statuler !== null && !yer.statuler.includes(s.statuId))) return;
      const m = kalanlar[i]! < gereken ? kalanlar[i]! : gereken;
      if (m <= 0n) return;
      alinan.push({ ...s, alinan: m });
      kalanlar[i]! -= m;
      gereken -= m;
    });
    return { yer, alinan };
  });
}
// Lot reddinin dokunmadığı miktar satırlardan düşülür: en eski satırdan, kol da parçasını önce oradan alır.
export function lotReddindenDus<S extends { malzemeId: number; statuId: number | null; miktar: string }>(satirlar: readonly S[], dokunulmaz: readonly LotReddiYeri[]): S[] {
  const dusulen = new Map<S, bigint>();
  const anahtarli = satirlar.map((s) => ({ ...s, satir: s }));
  for (const x of lotReddiDagit(dokunulmaz, anahtarli).flatMap((p) => p.alinan)) dusulen.set(x.satir, (dusulen.get(x.satir) ?? 0n) + x.alinan);
  return satirlar.flatMap((s) => {
    const kalan = binde(s.miktar) - (dusulen.get(s) ?? 0n);
    return kalan > 0n ? [{ ...s, miktar: bindenMetin(kalan) }] : [];
  });
}
// Redde geçen parça adedi: sayılmış çıktı (ilk `cikti` yer) ile girdinin toplamı. Birleştirmede birden çok girdi aynı parçanındır: en çoğu sayılır.
export function lotReddiAdedi(plan: readonly { yer: LotReddiYeri; alinan: readonly { alinan: bigint }[] }[], cikti: number): bigint {
  const adetler = plan.map(({ yer, alinan }) => {
    const m = alinan.reduce((t, x) => t + x.alinan, 0n);
    return m >= yer.miktar ? (yer.miktar > 0n ? yer.adet : 0n) : m * yer.adet / yer.miktar;
  });
  return adetler.slice(0, cikti).reduce((t, x) => t + x, 0n) + adetler.slice(cikti).reduce((en, x) => (x > en ? x : en), 0n);
}

// ---- Ürün sevki (235 a) -------------------------------------------------------------------------------------------------------------
// Sevkiyat işinin durum değişimi stokta adımlara açılır: yola çıkan iş ürünü müşterinin Yolda konumuna taşır, teslim Yolda'dan çıkış
// yazar; geri dönüşler bunların geri almasıdır. Havuzda ile planlandı stokta aynıdır. Atlanan ara durum (havuzdan teslime) iki adımdır.
export type UrunSevkAdimi = 'yola_cik' | 'teslim' | 'teslim_geri' | 'yola_geri';
const SEVK_SEVIYESI = { havuzda: 0, planlandi: 0, yolda: 1, tamamlandi: 2 } as const;
export function urunSevkAdimlari(onceki: keyof typeof SEVK_SEVIYESI, yeni: keyof typeof SEVK_SEVIYESI): UrunSevkAdimi[] {
  const a = SEVK_SEVIYESI[onceki], b = SEVK_SEVIYESI[yeni];
  const adimlar: UrunSevkAdimi[] = [];
  for (let s = a; s < b; s += 1) adimlar.push(s === 0 ? 'yola_cik' : 'teslim');
  for (let s = a; s > b; s -= 1) adimlar.push(s === 2 ? 'teslim_geri' : 'yola_geri');
  return adimlar;
}

// Sevkiyatın adedi dört haneli ondalıktır (numeric); stok binde tutar. Sondaki sıfırlar atılır, binde sığmayan kesir null'dur.
export function sevkAdediBinde(adet: string): bigint | null {
  const p = /^(\d+)(?:\.(\d+))?$/.exec(adet.trim());
  if (!p) return null;
  const kesir = (p[2] ?? '').replace(/0+$/, '');
  return kesir.length > 3 ? null : binde(kesir === '' ? p[1]! : `${p[1]!}.${kesir}`);
}

// Fasona giden parçanın istasyondan sonra arandığı yerler. Sevkiyat alanı ayrı bir liste ister: rafa yerleştirme, öneri ve ayırma orayı yer saymaz.
export interface FasonKaynakYerleri { turler: readonly KonumTuru[]; istasyonlar: readonly number[]; konumlar: readonly number[] }
// Alana taşıma kaydının notu; adım rotadan silinse de taşınanın bitmemiş parça olduğu buradan okunur.
export const FASON_ICIN_TASINDI = 'Fasona gidecek parça';
export const FASON_ALANI: FasonKaynakYerleri = { turler: ['sevkiyat'], istasyonlar: [], konumlar: [] };

// 5031: açık fason adımının gideceği parça müşteriye çıkmaz. gidecek: önceki adımın sağlamından firmaya gitmeyen (stok miktarı, binde). Satırlar
// adımın partilerinin duran parçasıdır; işin kendi parçası üst işinkinden önce, sonra sıra: önceki adımın yeri, sevkiyat alanı, depo.
// Parça son hâldeki ürünle aynı görünüyorsa (biten verilir) duranın bitmiş kısmı ayrılmaz; bitmiş olan önce, fasona gidecek parçanın duramayacağı
// yerde sayılır. Yalnız gidebilecek kalite (serbest, şartlı) ayrılır, karantinadaki parça gitmez.
export interface FasonaAyrilacakSatir { kendi: boolean; sira: 0 | 1 | 2 | null; kaliteDurumu: KaliteDurumu; konumTuru: KonumTuru; serbest: bigint }
export function fasonaAyir<T extends FasonaAyrilacakSatir>(satirlar: readonly T[], gidecek: bigint, biten: bigint | null): { satir: T; miktar: bigint }[] {
  const gidebilir = satirlar.filter((s) => s.serbest > 0n && s.konumTuru !== 'karantina' && (s.kaliteDurumu === 'serbest' || s.kaliteDurumu === 'sartli'));
  const adaylar = gidebilir.filter((s) => s.sira !== null);
  const topla = (l: readonly T[]): bigint => l.reduce((t, s) => t + s.serbest, 0n);
  // Gidemeyen parça (red, karar bekleyen, karantina) bitmişlerden sayılır: hangisinden olduğu bilinmez, fasona gidecek müşteriye çıkmasın.
  const bitenBurada = biten === null ? 0n : biten - topla(satirlar.filter((s) => s.serbest > 0n && !gidebilir.includes(s))) - topla(gidebilir.filter((s) => s.sira === null));
  const duran = topla(adaylar) - (bitenBurada > 0n ? bitenBurada : 0n);
  let kalan = duran < gidecek ? duran : gidecek;
  const sonuc: { satir: T; miktar: bigint }[] = [];
  for (const satir of [...adaylar].sort((a, b) => Number(b.kendi) - Number(a.kendi) || a.sira! - b.sira!)) {
    if (kalan <= 0n) break;
    const miktar = satir.serbest < kalan ? satir.serbest : kalan;
    sonuc.push({ satir, miktar });
    kalan -= miktar;
  }
  return sonuc;
}

// 147 b: karar bekleyen ve karantinadaki parça sevk edilmez; red parça uyarıyla çıkar. 1222 a: açık uygunsuzluğu (NCR) olan parti
// sevk edilmez; red parça serbest ve şartlı bitmeden alınmaz. Bunun dışında bakiyeler verilen sırayla (öncelik çağıranda) tüketilir;
// yolda teslime ayrılan dokunulmaz. Yetmezse eksik; kalite, açık NCR ve fasona gidecek olduğu için alınamayan miktar döner.
export interface SevkBakiyesi { konumId: number; konumTuru: KonumTuru; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; fasonaAyrilan?: bigint }
export function sevkKaynaklariSec(
  bakiyeler: readonly SevkBakiyesi[], istenen: bigint, acikNcrPartileri: ReadonlySet<number> = new Set(),
): { secim: (SevkBakiyesi & { alinan: bigint })[]; eksik: bigint; engelli: bigint; ncrEngelli: bigint; fasonaAyrilan: bigint } {
  const secim: (SevkBakiyesi & { alinan: bigint })[] = [];
  let kalan = istenen, engelli = 0n, ncrEngelli = 0n, fasonaAyrilan = 0n;
  const sirali = [...bakiyeler.filter((b) => b.kaliteDurumu !== 'red'), ...bakiyeler.filter((b) => b.kaliteDurumu === 'red')];
  for (const b of sirali) {
    const serbest = binde(b.miktar) - binde(b.ayrilan);
    if (serbest <= 0n) continue;
    if (b.partiId !== null && acikNcrPartileri.has(b.partiId)) { ncrEngelli += serbest; continue; }
    if (b.kaliteDurumu === 'karar_bekliyor' || b.konumTuru === 'karantina') { engelli += serbest; continue; }
    const ayrilan = b.fasonaAyrilan ?? 0n;
    fasonaAyrilan += ayrilan;
    const bos = serbest - ayrilan;
    if (kalan === 0n || bos <= 0n) continue;
    const alinan = bos < kalan ? bos : kalan;
    secim.push({ ...b, alinan });
    kalan -= alinan;
  }
  return { secim, eksik: kalan, engelli, ncrEngelli, fasonaAyrilan };
}

// Emrin henüz çıkmamış bir sevkinin kolisine girebilecek lotlar. bekleyen: emrin çıkmamış bütün sevklerinin toplam adedi; aynı stoğu birlikte
// beklerler, hangisinin önce çıkacağı bilinmez. Aynı öncelikteki (sevkiyat alanı, son hâl) lotların hepsi sayılır, toplam karşılanınca sonraki
// önceliğe geçilmez; toplam bilinmiyorsa (null) hiçbirinde durulmaz. Red parça ancak öbürleri yetmezse çıkar: o zaman öteki lot tek başına
// yazılamaz diye sayılır, ama yalnız red parça kaldıysa lotu önceden yazılmaz.
export function sevkeUygunLotlar(bakiyeler: readonly (SevkBakiyesi & { lotNo: string })[], bekleyen: bigint | null, acikNcr: ReadonlySet<number>): string[] {
  const oncelik = (b: SevkBakiyesi): number => (b.kaliteDurumu === 'red' ? 4 : (b.konumTuru === 'sevkiyat' ? 0 : 2) + (b.statuId === null ? 0 : 1));
  const lotlar = new Set<string>();
  let kalan = bekleyen;
  for (const o of [0, 1, 2, 3, 4]) {
    if ((kalan !== null && kalan <= 0n) || (o === 4 && lotlar.size === 0)) break;
    for (const b of bakiyeler.filter((x) => oncelik(x) === o)) {
      for (const s of sevkKaynaklariSec([b], binde(b.miktar), acikNcr).secim) { lotlar.add(b.lotNo); if (kalan !== null) kalan -= s.alinan; }
    }
  }
  return [...lotlar];
}

// ---- Kişi kodu (299 b): teslim alacak kişinin gösterdiği, sunucu anahtarıyla imzalı ve kısa süre geçerli kod ------------------
// Biçim KSI-<kişi>-<son>-<imza>; son, geçerliliğin bittiği an (saniye, 36 tabanında). İmzayı servis hesaplar, burada biçim ve süre.
// Süre, gönderenin miktarı yazıp göndermesine yetecek kadardır; ekran kodu süre dolmadan yeniler.
export const KISI_KODU_SURESI_SN = 120;
export const kisiKoduGovdesi = (kisiId: number, sonSn: number): string => `KSI-${kisiId}-${sonSn.toString(36).toUpperCase()}`;
export function kisiKoduAyristir(ham: string): { govde: string; kisiId: number; sonSn: number; imza: string } | null {
  const p = /^KSI-(\d{1,9})-([0-9A-Z]{1,10})-([0-9a-f]{32})$/i.exec(ham.trim());
  if (!p) return null;
  const kisiId = Number(p[1]), sonSn = parseInt(p[2]!, 36);
  return { govde: kisiKoduGovdesi(kisiId, sonSn), kisiId, sonSn, imza: p[3]!.toLowerCase() };
}
export function kisiKoduEngeli(sonSn: number, simdiSn: number, imzaDogru: boolean): string | null {
  if (!imzaDogru || sonSn > simdiSn + KISI_KODU_SURESI_SN) return 'Kişi kodu geçersiz; karşıdakinden ekrandaki kodu yeniden göstermesini isteyin.';
  if (sonSn < simdiSn) return 'Kişi kodunun süresi geçti; karşıdakinden ekrandaki yeni kodu göstermesini isteyin.';
  return null;
}

// DEP-64 (372 a, 373 a): Malzemeler ve Hizmetler'in kendi etiketi QR'a "MK:<stok kodu>" yazar; ortak sözlük bu öneki tanımaz. Stok kodu
// bu önekten çıkarılır, kart no'ya Malzemeler çevirir; önek yoksa ya da gövde boşsa null.
export function katalogEtiketiStokKodu(ham: string): string | null {
  const p = /^\s*MK\s*:\s*(\S+)\s*$/i.exec(ham);
  return p ? p[1]!.toUpperCase() : null;
}
// DEP-55: önekin çözemediği kodun geri düşmesi. Konum kodu öneksiz (A-01-01) ya da eski `LOC-` biçimindedir; kart no düz sayıdır,
// `MLZ-` öneki isteğe bağlı. Kart no değilse null; katalog etiketi ayrıca denenir.
export function geriDusmeKodlari(ham: string): { konumKodu: string; kartNo: number | null } {
  const kod = ham.trim().toUpperCase();
  const no = /^(?:MLZ[:\s-]*)?(\d{1,9})$/.exec(kod)?.[1];
  return { konumKodu: kod.replace(/^LOC[:\s-]*/, ''), kartNo: no === undefined ? null : Number(no) };
}

// ---- Refakat partisi (kart #123): emir + depodan verilen lot -------------------------------------------------------------
// Kartın okunur adı emir no ve sıradır (UE-000120-P2); emir no bilinmezse kimlik yazılır, uydurulmaz.
export const refakatEtiketi = (emirNo: string | null, uretimEmriId: number, sira: number): string => `${emirNo ?? `Emir #${uretimEmriId}`}-P${sira}`;
// Kart yalnız depoya mal kabulle girmiş lotla açılır; üretim partisi (emrin çıktısı) kaynak olmaz.
// Tek kart (614 1a): refakat kartı okutulunca tek ana eylem. Okutana kartla yolda gelen teslim varsa önce o alınır; kartın malzemesi
// okutanın kapsamındaki bir istasyonda duruyorsa iş açılır (iş başka istasyondaysa terminal söyler); yoksa malzeme teslim edilir.
// 3744: o istasyondaki adım başlamışsa iş yeniden açılmaz, işe gidilir; başlatma düğmesi başlamış adımda çıkmaz.
export type RefakatAnaEylemi = 'teslim-al' | 'isi-ac' | 'ise-git' | 'teslim-et';
export function refakatAnaEylemi(k: {
  gelenSayisi: number; kartAcik: boolean; satirIstasyonlari: readonly (number | null)[]; kapsamdakiIstasyonlar: ReadonlySet<number>; baslamisIstasyonlar: ReadonlySet<number>;
}): RefakatAnaEylemi {
  if (k.gelenSayisi > 0) return 'teslim-al';
  const buradakiler = k.satirIstasyonlari.filter((i): i is number => i !== null && k.kapsamdakiIstasyonlar.has(i));
  if (!k.kartAcik || buradakiler.length === 0) return 'teslim-et';
  return buradakiler.some((i) => k.baslamisIstasyonlar.has(i)) ? 'ise-git' : 'isi-ac';
}

// 4704: kart okutma ekranının adımı. Etiketin kendi adımı (kapsamdaysa) önce gelir; sonra istasyon grupları sırayla denenir (kartla yolda
// gelen, okutanın açık işi, atandığı, kartın parçasının durduğu, sınırlı kapsam) ve emrin adımı olan ilk grup kullanılır. Grupta çalışan adım; yoksa
// başlatılabilir adımların hepsi (sistem seçmez); yoksa bitmemiş ilk, o da yoksa sonuncu. Sınırsız kapsam (depocu, yönetici) tek başına
// istasyon sayılmaz: her emir "benim" olurdu ve depodaki kart sepet yerine iş ekranı açardı.
export function kartHedefAdimlari(k: {
  adimlar: readonly { isEmriId: number; istasyon: { id: number } | null; durum: string; baslatilabilir: boolean }[];
  etiketAdimi: number | null; kapsam: ReadonlySet<number>; sinirsiz: boolean;
  gelenIstasyonlari: readonly (number | null)[]; acikIstasyon: number | null; atananlar: readonly number[]; parcaIstasyonlari: readonly (number | null)[];
}): number[] {
  const kapsamda = k.adimlar.filter((a) => a.istasyon !== null && k.kapsam.has(a.istasyon.id));
  if (k.etiketAdimi !== null && kapsamda.some((a) => a.isEmriId === k.etiketAdimi)) return [k.etiketAdimi];
  for (const grup of [k.gelenIstasyonlari, [k.acikIstasyon], k.atananlar, k.parcaIstasyonlari, k.sinirsiz ? [] : [...k.kapsam]]) {
    const adimlar = kapsamda.filter((a) => grup.includes(a.istasyon!.id));
    if (adimlar.length === 0) continue;
    const calisan = adimlar.find((a) => a.durum === 'calisiyor');
    if (calisan !== undefined) return [calisan.isEmriId];
    const baslar = adimlar.filter((a) => a.baslatilabilir);
    if (baslar.length > 0) return baslar.map((a) => a.isEmriId);
    return [(adimlar.find((a) => a.durum !== 'tamam') ?? adimlar.at(-1)!).isEmriId];
  }
  return [];
}

// 4404 D4 (A2): okutulan malzeme etiketi (TS). Yoldaki teslimi alan istasyon tek dokunuşla alır; gönderen kendi etiketinde, kapsamı dışındaki
// kişi başka istasyona yoldakinde yalnız bilgi görür. Kapanmış etiket eskidir (R1): onunla teslim alınmaz, parçanın şimdiki yeri gösterilir.
// 4475 D4 (kart a, 4): ortak malzeme etiketi refakat kartı gibi işi odaklar ve açar, başlatmaz (2928 a). Alınmış etiket, okutanın kapsamındaki
// alan istasyonda ve parça oradan ilerlememişse (sonraki teslim yok): adım başlamadıysa "İşi aç", çalışıyorsa "İşe git"; değilse eskidir.
export type TeslimOkutEylemi = 'teslim-al' | 'isi-ac' | 'ise-git' | 'gonderdin' | 'yolda' | 'bekliyor' | 'kapandi';
// 4666: adıma bağlanmamış alınmış teslimin parçası ilerlemediyse etiket eski değildir: parça bırakıldığı yerde rotadaki sıradaki adımını
// bekler (siradakiVar); hiçbir adımın işi açılmaz.
export function teslimOkutEylemi(t: {
  durum: TeslimDurumu; gonderenBenim: boolean; alabilir: boolean; burada?: boolean; adimDurumu?: string | null; sonrakiVar?: boolean; siradakiVar?: boolean;
}): TeslimOkutEylemi {
  if (t.durum === 'teslim' && t.burada === true && t.sonrakiVar !== true) {
    if (t.adimDurumu === 'bekliyor') return 'isi-ac';
    if (t.adimDurumu === 'calisiyor') return 'ise-git';
  }
  if (t.durum === 'teslim' && t.sonrakiVar !== true && t.adimDurumu == null && t.siradakiVar === true) return 'bekliyor';
  if (t.durum !== 'yolda') return 'kapandi';
  if (t.alabilir) return 'teslim-al';
  return t.gonderenBenim ? 'gonderdin' : 'yolda';
}

// 4475 D4: okutulan etiketin alan adımı yalnız kayıttaki adımdır (D1). 4666: kayıtta adım yoksa yeniden tahmin edilmez; teslim anında
// kural (teslimAdimiBul) adım bulmadıysa parça hiçbir adımın girdisi değildir.
export function teslimHedefAdimi<A extends { isEmriId: number }>(adimlar: readonly A[], isEmriId: number | null): A | null {
  return isEmriId === null ? null : adimlar.find((a) => a.isEmriId === isEmriId) ?? null;
}

// ---- 4666: teslimin adımı parçanın rotadaki yerinden ------------------------------------------------------------------------------
// statuId adımın çıktı statüsüdür (son adımda ve statü açmayan adımda null). onculOpNolari dallı rotanın öncül bağıdır; null ise rotada
// sırayla önceki adım öncüldür.
export interface TeslimRotaAdimi { id: number; sira: number; opNo: number; ad: string; istasyonId: number | null; durum: string; statuId: number | null; onculOpNolari: number[] | null; fason?: boolean; kontrol?: boolean }
const rotaSirasi = <A extends TeslimRotaAdimi>(adimlar: readonly A[]): A[] => [...adimlar].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
// Parçanın çıktısı olduğu adım: statüsü parçanınkiyle eşleşen ilk adım. Statüsüz parça hiçbir adımın çıktısı sayılmaz.
export function parcaninCiktigiAdim<A extends TeslimRotaAdimi>(adimlar: readonly A[], parcaStatuId: number | null): A | null {
  return parcaStatuId === null ? null : rotaSirasi(adimlar).find((a) => a.statuId === parcaStatuId) ?? null;
}
// Rotada adımın hemen ardından gelen adımlar (dallıda birden çok), sıra küçükten. İptal edilmiş ardıl atlanır, onun ardılları sayılır.
export function rotadaHemenSonrakiler<A extends TeslimRotaAdimi>(adimlar: readonly A[], adim: A): A[] {
  const sirali = rotaSirasi(adimlar);
  const onculleri = (a: A, i: number): number[] => a.onculOpNolari ?? (i > 0 ? [sirali[i - 1]!.opNo] : []);
  const gorulen = new Set<number>();
  const sonuc: A[] = [];
  const yuru = (k: A): void => {
    sirali.forEach((a, i) => {
      if (a.sira <= k.sira || gorulen.has(a.id) || !onculleri(a, i).includes(k.opNo)) return;
      gorulen.add(a.id);
      if (a.durum === 'iptal') yuru(a); else sonuc.push(a);
    });
  };
  yuru(adim);
  return rotaSirasi(sonuc);
}
// Teslimin bağlandığı adım (kişi adım seçmediyse). Adım çıktısı parça yalnız rotada hemen sonraki adıma bağlanır ve o adım hedef
// istasyonda olmalıdır; değilse (başka yer, dış işlem) teslim adımsızdır, ileri adım yazılmaz. Statüsüz parçada (hammadde) hedef
// istasyonun bitmemiş ilk adımı (142 a). Statüsü rotada bulunmayan parça adımsızdır.
export function teslimAdimiBul<A extends TeslimRotaAdimi>(adimlar: readonly A[], parcaStatuId: number | null, hedefIstasyonId: number | null): A | null {
  if (hedefIstasyonId === null) return null;
  if (parcaStatuId === null) return rotaSirasi(adimlar).find((a) => a.istasyonId === hedefIstasyonId && a.durum !== 'tamam' && a.durum !== 'iptal') ?? null;
  const cikti = parcaninCiktigiAdim(adimlar, parcaStatuId);
  return cikti === null ? null : rotadaHemenSonrakiler(adimlar, cikti).find((a) => a.istasyonId === hedefIstasyonId) ?? null;
}
// 4706: depoda duran, hangi istasyona gideceği bilinmeyen hammaddenin kartındaki sonraki adım: rotanın bitmemiş ilk adımı.
export const ilkAcikAdim = <A extends TeslimRotaAdimi>(adimlar: readonly A[]): A | null =>
  rotaSirasi(adimlar).find((a) => a.durum !== 'tamam' && a.durum !== 'iptal') ?? null;
// Malzemesi bitmiş kartın adımı: malzemeyi harcayan adımın bitmemiş sonraki adımı; harcayan adım bilinmiyorsa rotanın ilk açık adımı.
export function islenenLotunAdimi<A extends TeslimRotaAdimi>(adimlar: readonly A[], harcayanIsEmriId: number | null): A | null {
  const harcayan = harcayanIsEmriId === null ? undefined : adimlar.find((a) => a.id === harcayanIsEmriId);
  return harcayan === undefined ? ilkAcikAdim(adimlar) : ilkAcikAdim(rotadaHemenSonrakiler(adimlar, harcayan));
}
// Adıma bağlanmamış teslimde parçanın rotada sıradaki adımı (etiket ve okutma gösterir, iş açmaz); adım çıktısı olmayan parçada null.
export function parcaninSiradakiAdimi<A extends TeslimRotaAdimi>(adimlar: readonly A[], parcaStatuId: number | null): A | null {
  const cikti = parcaninCiktigiAdim(adimlar, parcaStatuId);
  return cikti === null ? null : rotadaHemenSonrakiler(adimlar, cikti)[0] ?? null;
}
// Bütün parçaların beklediği tek adım; biri başka adımı bekliyorsa ya da belli değilse null (sistem seçmez).
export const ayniAdim = <A extends { id: number }>(adimlar: readonly (A | null)[]): A | null =>
  adimlar.length > 0 && adimlar.every((a) => a !== null && a.id === adimlar[0]?.id) ? adimlar[0]! : null;
export const siradakiAdimMetni = (a: Pick<TeslimRotaAdimi, 'opNo' | 'ad' | 'fason'>): string => `OP ${String(a.opNo)} ${a.ad}${a.fason === true ? ' (fason)' : ''}`;
// 5419: işlem görmüş parça işlenmemiş malzeme gibi sepete girmez, taşınmaz, düşülmez; eksi onayı da bunu açmaz. islenmemis yerde kalan işlenmemiş
// miktardır, yoksa null. Eldeki parça gerçekten işlenmemişse eksik olan onun kaydıdır; çıkışta gönderme yolu yazılmaz.
export type IslenmisParcaIslemi = 'gonderme' | 'cikis';
export function islenmisParcaEngeli(islenmemis: string | null, siradaki: Pick<TeslimRotaAdimi, 'opNo' | 'ad' | 'fason'> | null, islem: IslenmisParcaIslemi = 'gonderme'): string {
  const neden = islenmemis === null ? 'Bu parça işlem gördü; işlenmemiş malzeme olarak sepete girmez, taşınmaz, düşülmez.' : `Burada ${islenmemis} işlenmemiş var, gerisi işlem gördü; miktarı azaltın.`;
  const yol = islem === 'cikis' ? [] : [siradaki === null ? 'İşlem görmüş parçanın kartını okutup Teslim et ile gönderin.'
    : `Sırada ${siradakiAdimMetni(siradaki)}: ${siradaki.fason === true ? "Depo işleri'nden gönderin." : 'kartını okutup Teslim et ile gönderin.'}`];
  return [neden, ...yol, 'Elinizdeki parça işlenmemişse önce buraya getirilişini (taşıma ya da teslim) yazın ya da sayım girin.'].join(' ');
}
// Yeri seçilmemiş sepet satırında eksik kalan miktar, depoda işlem görmüş parça dururken yazılmaz: eldeki o olabilir, yerini kişi seçer.
export const yersizIslenmisEngeli = (ad: string, mevcut: string, yerler: readonly string[]): string =>
  `${ad}: depoda ${mevcut} işlenmemiş var; ${yerler.join(', ')} yerindeki parça işlem gördü. Satırı çıkarıp malzemeyi durduğu yerden ekleyin.`;

// 4404 D5 (Risk k3): iş malzeme etiketiyle (TS) başlar; terminal etiketi emrin refakat kartına çevirtir, başlatma kartla gider. Etiket alınmış
// teslim olmalı (yoldaki önce alınır), bu istasyona gelmiş ve bu emrin ya da yakın emrin (üst, alt) teslimi olmalı.
export function teslimBaslatmaEngeli(t: {
  durum: TeslimDurumu; hedefIstasyonId: number | null; hedefAd: string | null; istasyonId: number; teslimEmriId: number | null; uretimEmriId: number; yakinEmirler: readonly number[];
}): string | null {
  if (t.durum === 'yolda') return 'Bu malzeme etiketi henüz teslim alınmadı; önce teslim alın.';
  if (t.durum !== 'teslim') return 'Bu malzeme etiketinin teslimi kapandı (reddedildi ya da iptal); geçerli etiketi okutun.';
  if (t.hedefIstasyonId !== t.istasyonId) return `Bu malzeme etiketi ${t.hedefAd ?? 'başka bir yer'} için; bu istasyona gelen etiketi okutun.`;
  if (t.teslimEmriId === null || (t.teslimEmriId !== t.uretimEmriId && !t.yakinEmirler.includes(t.teslimEmriId))) return 'Bu malzeme etiketi bu iş emrinin değil.';
  return null;
}
// TS -> refakat kartı (Risk k3, k2 ile aynı): etiketin partisi başlatılan emrin açık kartlarından birinin partisiyse o kart; değilse (sonraki
// adımlarda parça emrin üretim partisiyle gider) emrin tek açık kartı; birden çoksa kart uydurulmaz, kişi kartı okutur. Hiç yoksa null.
// Lot kartı yoksa emrin lot bekleyen istisna kartı (parti boş) kullanılır. Kartın kendi partisiyle (üretim lotu) gelen etiket o karttır;
// kaynak mal kabul lotuna bakılmaz (4706).
// 4404 D6: kartın malzeme akışı emrin teslimleridir; başka kartın lot partisi dışarıda (lot uydurulmaz). Başka lotlu kart varken lotu ayrılamayan
// teslim (parti boş ya da emrin üretim partisi) iki kartta da görünür; toplanırsa çift sayılır, "ortak" diye işaretlenir (Risk bilgi).
export function teslimZinciriSecimi(kart: { id: number; partiId: number | null }, emrinKartlari: readonly { id: number; partiId: number | null }[]): {
  haricPartiler: number[]; ortakMi: (partiId: number | null) => boolean;
} {
  const haricPartiler = [...new Set(emrinKartlari.flatMap((k) => (k.id !== kart.id && k.partiId !== null && k.partiId !== kart.partiId ? [k.partiId] : [])))];
  return { haricPartiler, ortakMi: (partiId) => haricPartiler.length > 0 && (partiId === null || partiId !== kart.partiId) };
}
export function teslimdenKart(partiId: number | null, kartlar: readonly { id: number; partiId: number | null }[], partininKarti: number | null = null): { id: number } | 'birden' | null {
  if (partininKarti !== null && kartlar.some((k) => k.id === partininKarti)) return { id: partininKarti };
  const lotlu = kartlar.filter((k) => k.partiId !== null);
  const eslesen = partiId === null ? undefined : lotlu.find((k) => k.partiId === partiId);
  if (eslesen) return { id: eslesen.id };
  if (lotlu.length > 1) return 'birden';
  const tek = lotlu[0] ?? kartlar.find((k) => k.partiId === null);
  return tek ? { id: tek.id } : null;
}

export function refakatLotEngeli(lot: { uretimEmriId: number | null }): string | null {
  return lot.uretimEmriId !== null ? 'Bu lot bir üretim emrinin çıktısı; refakat kartı depodan verilen lotla açılır.' : null;
}
// Hiç teslimi ve sayımı olmayan parti iptal edilir; teslim ya da üretim varsa iz bozulmasın diye kalır.
export function refakatIptalEngeli(r: { durum: 'acik' | 'iptal'; verilen: string }, uretildi = false): string | null {
  if (r.durum === 'iptal') return 'Refakat kartı zaten iptal.';
  if (binde(r.verilen) > 0n) return 'Bu kartla teslim yapıldı; kart iptal edilemez.';
  return uretildi ? 'Bu kartla üretim sayıldı; kart iptal edilemez.' : null;
}
// 4877: iptal kart okutulunca denecek; bölünmüş hatalı lotunda bugün geçerli etiketler adetleriyle söylenir.
export interface IptalKart { bolunenler?: readonly { lotNo: string; adet: number | null }[] | null }
export const iptalKartIletisi = (r: IptalKart): string => ((r.bolunenler ?? []).length === 0 ? 'Malzeme kartı iptal edilmiş; geçerli kartı okutun.'
  : `Bu etiket bölündü: ${r.bolunenler!.map((x) => (x.adet === null ? x.lotNo : `${x.lotNo} ${String(x.adet)} adet`)).join(', ')}. Yeni etiketi basın.`);
// Sayım kartın emrine yazılır (#126); iptal kartla sayım olmaz. Kart yoksa sayım reddedilir (kimlik başka modülden gelir, FK yok).
// Kol (alt parti) üst emrin kartıyla sayamaz; kola üst karttan alt parti kartı açılır.
export function refakatSayimEngeli(r: { durum: 'acik' | 'iptal'; uretimEmriId: number } & IptalKart | null, uretimEmriId: number, ustEmirId: number | null = null): string | null {
  if (r === null) return 'Malzeme kartı bulunamadı.';
  if (r.uretimEmriId !== uretimEmriId && r.uretimEmriId === ustEmirId) return 'Bu kart üst partinin; bu alt parti için üst karttan alt parti kartı açın.';
  if (r.uretimEmriId !== uretimEmriId) return 'Bu malzeme kartı başka bir emrin; işin kartını okutun.';
  return r.durum === 'iptal' ? iptalKartIletisi(r) : null;
}
// Alt parti kartı üst karttan açılır: emir üst kartın emrinden bölünmüş, açık bir kol olmalı; üst kart açık ve birleşmemiş olmalı.
export function refakatKolEngeli(
  ust: { durum: 'acik' | 'iptal'; uretimEmriId: number; birlestigiRefakatPartisiId: number | null },
  kol: { ustEmirId: number | null; durum: string; emirNo: string },
): string | null {
  if (ust.durum === 'iptal') return 'Üst refakat kartı iptal edilmiş.';
  if (ust.birlestigiRefakatPartisiId !== null) return 'Üst refakat kartı başka karta birleşti; birleştiği kartı okutun.';
  if (kol.ustEmirId !== ust.uretimEmriId) return `Emir ${kol.emirNo} bu kartın emrinden bölünmüş bir alt parti değil.`;
  if (kol.durum === 'bitti' || kol.durum === 'iptal') return `Emir ${kol.emirNo} ${kol.durum === 'bitti' ? 'bitti' : 'iptal edildi'}; kart açılmaz.`;
  return null;
}
// Kartla teslimde malzeme, lot ve emir karttan gelir; gövdede verilen farklıysa teslim reddedilir (yanlış kart ya da yanlış satır).
export function refakatTeslimEngeli(
  r: { durum: 'acik' | 'iptal'; malzemeId: number; partiId: number | null; uretimEmriId: number } & IptalKart,
  g: { malzemeId: number; partiId: number | null | undefined; uretimEmriId: number | null | undefined },
): string | null {
  if (r.durum === 'iptal') return iptalKartIletisi(r);
  if (r.partiId === null) return 'Bu kart lot bekliyor; kartla teslimden önce depo kartı lota bağlar.';
  if (g.malzemeId !== r.malzemeId) return 'Malzeme malzeme kartındakiyle aynı değil.';
  if (g.partiId !== undefined && g.partiId !== null && g.partiId !== r.partiId) return 'Lot malzeme kartındakiyle aynı değil.';
  if (g.uretimEmriId !== undefined && g.uretimEmriId !== null && g.uretimEmriId !== r.uretimEmriId) return 'Emir malzeme kartındakiyle aynı değil.';
  return null;
}
// 4703: numarasız kartla lotun hangi miktarı okunur. Üretim yerindeki ya da statülü satır emirlere verilmiştir: kart yalnız kendi emrinin
// payını görür. Depodaki statüsüz satır serbest stoktur; oradan verilecek miktarı kartın kalanı söyler.
const KARTA_VERILMIS_YERLER: ReadonlySet<string> = new Set<KonumTuru>(['istasyon', 'uretim_cikisi', 'ara_alan', 'fason', 'yolda', ...TAKIM_YERI_TURLERI]);
export const kartPayliSatir = (konumTur: string, statuId: number | null): boolean => statuId !== null || KARTA_VERILMIS_YERLER.has(konumTur);
// Emrin neti hareketlerinden gelir (yoldaki düşülmüş). Hareketi emirsiz miktar kimsenin değildir, her karta görünür; başka emrin artı neti
// görünmez. serbest: satırın bakiyesi eksi yoldakiler.
export function kartPayi(serbest: bigint, netler: readonly { kendi: boolean; net: bigint }[]): bigint {
  const topla = (l: readonly { net: bigint }[]): bigint => l.reduce((t, x) => t + x.net, 0n);
  const kendi = topla(netler.filter((x) => x.kendi));
  const sahipsizle = serbest - topla(netler.filter((x) => !x.kendi && x.net > 0n));
  const pay = kendi > sahipsizle ? kendi : sahipsizle;
  const sinirli = pay < serbest ? pay : serbest;
  return sinirli > 0n ? sinirli : 0n;
}
export const kartPayiEngeli = (etiket: string, pay: bigint): string =>
  (pay === 0n ? `Bu yerde ${etiket} kartının malzemesi yok; buradaki başka emrin. O emrin kartını okutun.`
    : `Bu yerde ${etiket} için ${bindenMetin(pay)} var; kalanı başka emrin. O emrin kartını okutun.`);
// 4703: depodan karta verilecek kalan. Kartın ihtiyacı emrin ihtiyacının kart adedine düşen kısmıdır (üç haneye yukarı); adetsiz (eski)
// kartta emrinki. Emrin ve bölünme ağacının kalanı da aşılmaz: üst karta verilmiş malzeme bölünen kolda yeniden istenmez.
export interface KartKalani { ihtiyac: bigint; kalan: bigint }
export interface VerilenIhtiyac { ihtiyac: bigint; verilen: bigint }
export function kartKalani(g: { adet: number | null; emirAdet: number; karta: bigint; emir: VerilenIhtiyac; agac: VerilenIhtiyac }): KartKalani {
  const enAz = (...l: bigint[]): bigint => l.reduce((a, b) => (a < b ? a : b));
  const n = BigInt(g.emirAdet);
  const ihtiyac = g.adet === null || n <= 0n ? g.emir.ihtiyac : enAz(g.emir.ihtiyac, (g.emir.ihtiyac * BigInt(g.adet) + n - 1n) / n);
  const kalan = enAz(...(g.adet === null ? [] : [ihtiyac - g.karta]), g.emir.ihtiyac - g.emir.verilen, g.agac.ihtiyac - g.agac.verilen);
  return { ihtiyac, kalan: kalan > 0n ? kalan : 0n };
}
// Fazlası geçer (#1413 "Uyarıyla izin"); teslimin açıklamasına yazılır.
export const kartFazlaNotu = (kalan: bigint, verilen: bigint): string | null =>
  (verilen > kalan ? `kartın kalanından ${bindenMetin(verilen - kalan)} fazla (kalan ${bindenMetin(kalan)})` : null);
// Gözdeki lotun sepet satırları: her kart kendi satırıdır, ikinci emrin kartı ilkinin miktarını kendi üstüne almaz. Kart kendi satırına,
// yoksa kartsız satıra gider; kartsız okutma kartsız satıra, yoksa tek satıra. Kartsız okutmanın hangi kartın olduğu belli değilse yeni satırdır.
// `kart` satırın geçerli kartıdır (birleşen kartta son kart); ham numarası aynı olan satır önce gelir ki birleşen kart ona çarpmasın.
export function sepetSatiriSec<S extends { refakatPartisiId: number | null; kart: number | null }>(ayniLot: readonly S[], kart: number | null): S | null {
  const kartsiz = ayniLot.find((x) => x.kart === null) ?? null;
  if (kart === null) return kartsiz ?? (ayniLot.length === 1 ? ayniLot[0]! : null);
  return ayniLot.find((x) => x.refakatPartisiId === kart) ?? ayniLot.find((x) => x.kart === kart) ?? kartsiz;
}
export const SEPETTE_LOT_BITTI = 'Bu lotun gözdeki tamamı sepetinizde.';
export const LOT_YOLDA = 'Bu lotun gözdeki tamamı yolda; sepete eklenecek miktar yok.';

// 3337 (3337-2 a): malzeme kartı (lot etiketi) depoda kalır. Lotlu hammadde emre ya da istasyona refakat kartıyla gider; kart yoksa
// depo malzemeyi sepete alıp karta dönüştürür. Statülü parça, lotsuz (istisna) ve başka türler bu kuralın dışındadır.
// 4706 (3337-2 a yerine): iş kart okutulmadan başlar; okutulan kart bu emrin, emrin girdisi olan alt emrin ya da bölünmüş emrin üstünün
// açık kartı olmalı. Okutulmazsa lotu istasyondaki stok söyler (lotlariSec); gerekçe yolu üretim emirlerinde yetkiyle denetlenmiştir.
export const KARTSIZ_BASLATMA = 'Bu işin malzemesi istasyonda görünmüyor. Malzeme kartını okutun ya da numarasını girin; kart yoksa iş gerekçeyle başlatılır.';
export const BASLATMA_KARTI_YOK = 'Okutulan malzeme kartı bulunamadı.';
export const BASLATMA_KARTI_KAPALI = 'Okutulan malzeme kartı iptal edilmiş; geçerli kartı okutun.';
export const BASLATMA_KARTI_BASKA = 'Okutulan malzeme kartı bu iş emrinin değil.';
export const hangiLotla = (adlar: readonly string[]): string =>
  `Hangi lotla? İstasyonda bu işin aynı malzemesinden birden çok lot var (${adlar.join(', ')}); malzeme kartını okutun ya da listeden seçin.`;
// Malzeme başına tek lot varsa seçilecek bir şey yoktur; aynı malzemeden birden çoksa kişi seçer. Taşınan malzemenin lotu önce gelir:
// parça onun lotuyla ilerler.
export interface LotAdayi { id: number; malzemeId: number }
export interface LotSecimi { tekler: LotAdayi[]; belirsiz: LotAdayi[] }
export function lotlariSec(adaylar: readonly LotAdayi[], tasinanMalzeme: number | null): LotSecimi {
  const gruplar = new Map<number, LotAdayi[]>();
  for (const a of adaylar) gruplar.set(a.malzemeId, [...(gruplar.get(a.malzemeId) ?? []), { id: a.id, malzemeId: a.malzemeId }]);
  const sirali = [...gruplar.values()].sort((a, b) => Number(b[0]!.malzemeId === tasinanMalzeme) - Number(a[0]!.malzemeId === tasinanMalzeme));
  return { tekler: sirali.filter((g) => g.length === 1).flat(), belirsiz: sirali.filter((g) => g.length > 1).flat() };
}
export function baslatmaKartiEngeli(g: {
  refakatPartisiId: number | null; gerekce: string | null;
  kart: { durum: 'acik' | 'iptal'; uretimEmriId: number } & IptalKart | null; uretimEmriId: number; yakinEmirler: readonly number[];
}): string | null {
  if (g.gerekce !== null || g.refakatPartisiId === null) return null;
  if (g.kart === null) return BASLATMA_KARTI_YOK;
  if (g.kart.durum !== 'acik') return (g.kart.bolunenler ?? []).length > 0 ? iptalKartIletisi(g.kart) : BASLATMA_KARTI_KAPALI;
  return g.kart.uretimEmriId === g.uretimEmriId || g.yakinEmirler.includes(g.kart.uretimEmriId) ? null : BASLATMA_KARTI_BASKA;
}

// Karar 110 b, 4213 B10: başlatmada eksik girdi uyarısı. İstek açılmayan eksik (Çalışma kurallarında otomatik istek kapalı) için
// elle istenmesi söylenir. Sayım kuralı terminalin "Malzeme istasyonda yok" satırıdır (3340 Durdurur; 4390 Uyarır'da eksiye düşer).
export function baslatmaEksikUyarisi(adlar: readonly string[], istekAcilmayanVar: boolean, eksiyeDuser = false): string {
  const ek = istekAcilmayanVar ? ' Otomatik istek kapalı; gerekirse "Malzeme iste" ile isteyin.' : '';
  const sayim = eksiyeDuser ? 'malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer' : 'malzeme istasyona gelmeden sayım yazılmaz';
  return `Malzeme eksik: ${adlar.join(', ')}. İş başladı; ${sayim}.${ek}`;
}

export const KARTSIZ_TESLIM = 'Bu lot bu emre bağlanamıyor (emir kapalı ya da lot bir üretim emrinin çıktısı); teslim yapılmadı.';
export const KARTSIZ_ALMA = 'Bu lot için refakat kaydı açılamadı; alınmadı. Yeniden deneyin.';
// Emre giden malzeme kartla gider (615-2 a, 633 b, 3337): tek kural, iki soru.
// tur: kart açılacaksa hangisi (lotlu teslimde lot kartı, lotsuzda emrin lot bekleyen istisna kartı); emir yok ya da kapalıysa, ya da lot
// bir üretim emrinin çıktısıysa null. Emir durumu ve lot verilmezse tur null olur.
// zorunlu: kartsız gidemez (lotlu, statüsüz, hammadde, kalitesi serbest, emre giden); emir durumundan bağımsızdır.
// acikEmirdeZorunlu: zorunlu ve kart açılabilir (tur var); kartı depo açar, açamayan yol kartsız alıma izin vermez.
export type KartOnayiTuru = 'lot' | 'istisna';
export interface KartGerekirGirdisi {
  uretimEmriId: number | null; partiId: number | null; statuId: number | null; malzemeTuru: string | null; kalite: string;
  emirDurumu: string | null; lot: { uretimEmriId: number | null } | null;
  // Kapanmış işin duran eksisini kapatan gönderim (5060): kart açık işteki gibi açılır.
  kapaliEksisine?: boolean;
}
export function kartGerekir(g: KartGerekirGirdisi): { tur: KartOnayiTuru | null; zorunlu: boolean; acikEmirdeZorunlu: boolean } {
  const zorunlu = g.uretimEmriId !== null && g.kalite === 'serbest' && g.partiId !== null && g.statuId === null && g.malzemeTuru === 'hammadde';
  let tur: KartOnayiTuru | null = null;
  if (g.uretimEmriId !== null && g.emirDurumu !== null && (g.kapaliEksisine === true || (g.emirDurumu !== 'bitti' && g.emirDurumu !== 'iptal'))) {
    if (g.partiId === null) tur = 'istisna';
    else if (g.lot !== null && refakatLotEngeli(g.lot) === null) tur = 'lot';
  }
  return { tur, zorunlu, acikEmirdeZorunlu: zorunlu && tur !== null };
}

// İstisna kartı (Soru 129, 131 a): yalnız açık, birleşmemiş, lotsuz kart bağlanır; lot mal kabulle girmiş ve kartın malzemesinden olmalı.
// Sürüm, kartı başka biri bu arada bağladıysa ikinci bağlamayı durdurur.
export function refakatBaglamaEngeli(
  r: { durum: 'acik' | 'iptal'; partiId: number | null; malzemeId: number; birlestigiRefakatPartisiId: number | null; surum: number },
  lot: { uretimEmriId: number | null; malzemeId: number }, surum: number,
): string | null {
  if (r.durum === 'iptal') return 'Malzeme kartı iptal edilmiş.';
  if (r.birlestigiRefakatPartisiId !== null) return 'Kart başka karta birleşti; birleştiği kartı açın.';
  if (r.partiId !== null) return 'Bu kartın lotu var; yalnız lot bekleyen kart bağlanır.';
  if (r.surum !== surum) return 'Kart bu sırada değişti; listeyi yenileyip yeniden deneyin.';
  if (lot.uretimEmriId !== null) return 'Bu lot bir üretim emrinin çıktısı; kart depodan verilen lota bağlanır.';
  if (lot.malzemeId !== r.malzemeId) return 'Lot kartın malzemesinden değil.';
  return null;
}

// Yolda süresi (Soru 133, ayar `stok.yolda-suresi-dk`): süre boşsa teslim kendiliğinden düşmez. Döner: sürenin bittiği an ya da null.
export function yoldaSureSonu(gonderim: string, dakika: number | null): string | null {
  if (dakika === null || dakika <= 0) return null;
  return new Date(Date.parse(gonderim) + dakika * 60_000).toISOString();
}


// ---- Malzeme fişi (293 a, 294 c; kart #492) -------------------------------------------------------------------------------------------
// Hareketin fişi: emirli sarf, fire ve üretim girişi emrin fişine; sayım farkı komutun sayım fişine; depolar arası taşıma (iki deponun Logo
// ambarı tanımlı ve farklıysa, sorguda bakılır) komutun ambar fişine; geri alma geri aldığı hareketin fişine. Diğer hareketin fişi yok.
export type HareketFisBagi =
  | { tur: 'sarf' | 'uretim_girisi' | 'fire'; uretimEmriId: number }
  | { tur: DevreyeFisiTuru; devreyeAlmaId: number }
  | { tur: 'sayim_fazlasi' | 'sayim_eksigi' }
  | { tur: 'ambar_adayi' }
  | { tur: 'geri_alma' }
  | null;
// Hareket fişinin türü (1385 a): sayım fazlası ve eksiği tek sayım fişindedir; geri alma kendi fişindedir.
export type HareketFisiTuru = 'giris' | 'cikis' | 'transfer' | 'sayim' | 'geri_alma';
export function hareketFisiTuru(tur: string): HareketFisiTuru {
  if (tur === 'giris' || tur === 'cikis' || tur === 'transfer' || tur === 'geri_alma') return tur;
  if (tur === 'sayim_fazla' || tur === 'sayim_eksik') return 'sayim';
  throw new Error(`Bilinmeyen hareket türü: ${tur}`);
}
export function hareketinFisBagi(h: { tur: string; cikisNedeni: string | null; girisKaynagi: string | null; uretimEmriId: number | null; malzemeFissiz?: boolean; devreye?: { almaId: number; tur: DevreyeFisiTuru } }): HareketFisBagi {
  if (h.malzemeFissiz === true) return null;
  if (h.devreye !== undefined) return { tur: h.devreye.tur, devreyeAlmaId: h.devreye.almaId };
  if (h.tur === 'geri_alma') return { tur: 'geri_alma' };
  if (h.tur === 'sayim_fazla') return { tur: 'sayim_fazlasi' };
  if (h.tur === 'sayim_eksik') return { tur: 'sayim_eksigi' };
  if (h.tur === 'transfer') return { tur: 'ambar_adayi' };
  if (h.uretimEmriId === null) return null;
  if (h.tur === 'giris' && h.girisKaynagi === 'uretim') return { tur: 'uretim_girisi', uretimEmriId: h.uretimEmriId };
  if (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf') return { tur: 'sarf', uretimEmriId: h.uretimEmriId };
  if (h.tur === 'cikis' && h.cikisNedeni === 'fire') return { tur: 'fire', uretimEmriId: h.uretimEmriId };
  return null;
}

// Fiş numarası tür öneki ve fiş kimliğidir; Logo fiş numarası (FICHENO) olarak da gider ve en çok 16 karakterdir (öneki 2, kimlik en çok
// 10 hane). Emir numarası Logo'nun sınırına sığmadığı için numara olamaz; emir fişinin emri ayrı alanda (emirNo) ve Logo satır açıklamasında taşınır.
const FIS_ONEKLERI = { sarf: 'SR', uretim_girisi: 'UG', fire: 'FR', sayim_fazlasi: 'SF', sayim_eksigi: 'SE', ambar: 'AF', devreye_sarf: 'DS', devreye_giris: 'DG', devreye_ara: 'DA' } as const satisfies Record<MalzemeFisiTuru | DevreyeFisiTuru, string>;
export function malzemeFisiNo(f: { id: number; tur: MalzemeFisiTuru | DevreyeFisiTuru }): string {
  return `${FIS_ONEKLERI[f.tur]}-${String(f.id).padStart(6, '0')}`;
}
// Fiş numarası aramada kimliğe çözülür; biçime uymayan metin null. MK- mal kabul belgesidir (listede görünür, 515 a).
const ONEK_TURU = { SR: 'sarf', UG: 'uretim_girisi', FR: 'fire', SF: 'sayim_fazlasi', SE: 'sayim_eksigi', AF: 'ambar', MK: 'mal_kabul' } as const;
export function fisNoKimligi(metin: string): { tur: MalzemeFisiTuru | 'mal_kabul'; id: number } | null {
  const m = /^(SR|UG|FR|SF|SE|AF|MK)-0*(\d{1,9})$/i.exec(metin.trim());
  if (!m) return null;
  const tur = ONEK_TURU[m[1]!.toUpperCase() as keyof typeof ONEK_TURU];
  const id = Number(m[2]);
  return id >= 1 && id <= 2147483647 ? { tur, id } : null;
}

// Gönder düğmesi (295 a): elle türde gönderim bekleyen ya da hatalı fiş; satırı yoksa yalnız Logo'da duran fiş (silinmesi için).
// Logo modülü bağlı değilse ya da tür kapalıysa gönderilemez.
export function malzemeFisiGonderilebilir(logo: { durum: LogoFisDurumu; gonderimSekli: FisGonderimSekli | null; kayitNo: string | null }, satirVar: boolean): boolean {
  if (logo.gonderimSekli === null || logo.gonderimSekli === 'kapali' || logo.durum === 'bilinmiyor') return false;
  if (!satirVar && logo.kayitNo === null) return false;
  if (logo.durum === 'hata') return true;
  return logo.gonderimSekli === 'elle' && logo.durum === 'bekliyor';
}

// ---- Onaylı kapanış maddeleri (1074 a): stok, izlenebilirlik ve "stoğa işlendi" maddelerinin durumunu verir -------------------
// İzlenebilirlik: emrin iptal olmayan her refakat kartında lot ve sertifika no dolu. Kartı olmayan emir stoklu malzeme istiyorsa
// eksiktir; reçetesinde stoklu malzeme yoksa madde gerekmez.
export function kapanisIzlenebilirligi(kartlar: readonly { lotNo: string | null; sertifikaNo: string | null }[], stokluIhtiyacVar: boolean): KapanisMaddeBilgisi {
  if (kartlar.length === 0) return stokluIhtiyacVar ? { durum: 'eksik', ayrinti: 'Refakat kartı yok' } : { durum: 'gerekmez', ayrinti: 'Stoklu malzeme yok' };
  const lotsuz = kartlar.filter((k) => k.lotNo === null).length;
  const sertifikasiz = kartlar.filter((k) => k.lotNo !== null && k.sertifikaNo === null).length;
  if (lotsuz === 0 && sertifikasiz === 0) return { durum: 'tamam', ayrinti: `${kartlar.length} refakat kartında lot ve sertifika no dolu` };
  const eksikler = [...(lotsuz > 0 ? [`lot bekleyen kart: ${lotsuz}`] : []), ...(sertifikasiz > 0 ? [`sertifika no yok: ${sertifikasiz}`] : [])];
  return { durum: 'eksik', ayrinti: `${eksikler.join(', ')} (toplam ${kartlar.length} kart)` };
}
// Stoğa işlendi: emrin ürünü sağlam adedi kadar üretim girişiyle girdi, kalan sarf yok (stokta tamamlamanın "zaten tamamlandı"
// hesabı) ve emrin eksiden düştüğü istasyon satırı kapanmış (1214 O-5: teslim edilmeden sayılan parça girişi tamamlar ama istasyonda
// eksi bırakır). Sağlamsız emirde (1079 a) madde gerekmez. Bitmemiş emirde hedef emrin adedidir. Miktarlar binde.
export interface IstasyonEksisi { malzeme: string; konum: string; miktar: bigint; statulu: boolean; karsiliklar: readonly { konum: string; miktar: bigint }[] }
// K-1 a: kalan sarf maddesi yoktur (tüketim fiilidir). K-2 a (1386): istasyonda emre ait artı bakiye kalmışsa madde eksiktir; bakiye depoya
// taşıma ya da fire çıkışıyla (ikisi de fişli) kapatılır. Sağlamsız emirde giriş gerekmez ama istasyonda kalan bakiye yine kapatılır.
// bekleyen: başka işin henüz teslim almadan saydığı kadar; o iş teslim almadan taşınamaz (4975).
export interface IstasyonArtisi { malzeme: string; konum: string; miktar: bigint; statulu: boolean; bekleyen?: { miktar: bigint; isler: readonly string[] } }
const artiNotu = (x: IstasyonArtisi): string => {
  const notlar = [...(x.statulu ? ['statülü'] : []), ...(x.bekleyen === undefined ? [] : [`${bindenMetin(x.bekleyen.miktar)} kadarı ${x.bekleyen.isler.join(', ')} teslim alınca taşınabilir`])];
  return notlar.length === 0 ? '' : ` (${notlar.join('; ')})`;
};
export function kapanisStoguIslendi(g: {
  adet: number; saglamAdet: number | null; girilen: bigint; girmeyen?: number; istasyonEksileri: readonly IstasyonEksisi[]; istasyonArtilari: readonly IstasyonArtisi[];
}): KapanisMaddeBilgisi {
  // 3992: statülü stok taşımaya ve çıkışa kapalıdır (STK-S3); kapatmanın ilk adımı statüyü serbeste çevirmektir, metin bunu söyler.
  const yol = g.istasyonArtilari.some((x) => x.statulu) ? 'statülüyü önce Stok > malzeme ayrıntısında Serbeste çevir ile Serbest\'e çevirin, sonra depoya taşıyın ya da fire çıkışı yapın' : 'depoya taşıyın ya da fire çıkışı yapın';
  const artilar = g.istasyonArtilari.length === 0 ? [] : [`istasyonda kalan: ${g.istasyonArtilari.map((x) => `${x.konum} ${x.malzeme} ${bindenMetin(x.miktar)}${artiNotu(x)}`).join(', ')} (${yol})`];
  if (g.saglamAdet === 0) return artilar.length === 0 ? { durum: 'gerekmez', ayrinti: 'Sağlam parça yok' } : { durum: 'eksik', ayrinti: ['Sağlam parça yok', ...artilar].join('; ') };
  const hedef = BigInt(g.saglamAdet ?? g.adet) * 1000n;
  const girmeyen = g.girmeyen ?? 0;
  const giris = `${bindenMetin(g.girilen)} / ${bindenMetin(hedef)} stoğa girdi${girmeyen === 0 ? '' : `, ${String(girmeyen)} parça devreye alırken girilmedi (zaten kayıtlı ya da sevk edilmiş)`}`;
  if (g.girilen + BigInt(girmeyen) * 1000n >= hedef && g.istasyonEksileri.length === 0 && artilar.length === 0) return { durum: 'tamam', ayrinti: giris };
  const eksi = (x: IstasyonEksisi): string => {
    const yer = x.karsiliklar.length === 0 ? '' : `; aynı statüde ${x.karsiliklar.map((k) => `${k.konum}: ${bindenMetin(k.miktar)}`).join(', ')}`;
    return `${x.konum} ${x.malzeme} ${bindenMetin(x.miktar)}${x.statulu ? ` (statülü${yer})` : ''}`;
  };
  return { durum: 'eksik', ayrinti: [
    giris,
    ...(g.istasyonEksileri.length > 0 ? [`istasyonda eksi: ${g.istasyonEksileri.map(eksi).join(', ')}`] : []),
    ...artilar,
  ].join('; ') };
}

// Fason (3982): emrin parçası firmada (yolda ya da fason konumunda) ya da dönüşü karantinada GKK kararı bekliyorsa madde eksiktir.
// Fason adımı olmayan emirde madde Üretim Emirleri'nde gerekmez olur; çözücü yalnız fasonlu emirde çağrılır. Miktar kartın biriminde
// (statülü hammadde kg olabilir), binde; malzeme kodu birlikte yazılır.
export interface FasonParcasi { malzeme: string; birim: string | null; firmada: bigint; kararBekliyor: bigint }
export function kapanisFasonu(parcalar: readonly FasonParcasi[]): KapanisMaddeBilgisi {
  const yaz = (l: readonly FasonParcasi[], al: (p: FasonParcasi) => bigint): string =>
    l.filter((p) => al(p) > 0n).map((p) => `${p.malzeme} ${bindenMetin(al(p))}${p.birim === null ? '' : ` ${p.birim}`}`).join(', ');
  const firmada = yaz(parcalar, (p) => p.firmada);
  const bekleyen = yaz(parcalar, (p) => p.kararBekliyor);
  const eksikler = [...(firmada === '' ? [] : [`firmada: ${firmada}`]), ...(bekleyen === '' ? [] : [`karantinada GKK kararı bekleyen: ${bekleyen}`])];
  return eksikler.length === 0 ? { durum: 'tamam', ayrinti: 'Firmada ve karar bekleyen parça yok' } : { durum: 'eksik', ayrinti: eksikler.join('; ') };
}

// Sayım düşünce geri çevrilen parçanın kalitesi (1214 O-1): parça ileri çevrilirken sayımın kalitesini almış olabilir (138 a); geri
// dönen, ileri çevirmenin kaynak kalitesine döner. İleri çevirmeler en yenisi önce gelir; daha önce geri çevrilen kadarı en yenilerden
// düşülür (geri çevirme en yeniden başlar). Kaydı yetmeyen kısım (eski kayıt) varsayılan kaliteyle döner. Miktarlar binde.
export function geriCevirmeKaliteleri(
  ileri: readonly { miktar: bigint; kaynakKalite: KaliteDurumu }[], geriCevrilen: bigint, istenen: bigint, varsayilan: KaliteDurumu,
): { kalite: KaliteDurumu; miktar: bigint }[] {
  const sonuc: { kalite: KaliteDurumu; miktar: bigint }[] = [];
  const ekle = (kalite: KaliteDurumu, miktar: bigint) => {
    const son = sonuc.at(-1);
    if (son?.kalite === kalite) son.miktar += miktar;
    else sonuc.push({ kalite, miktar });
  };
  let atla = geriCevrilen, kalan = istenen;
  for (const h of ileri) {
    if (kalan <= 0n) break;
    let m = h.miktar;
    if (atla > 0n) { const d = atla < m ? atla : m; atla -= d; m -= d; }
    if (m <= 0n) continue;
    const al = m < kalan ? m : kalan;
    ekle(h.kaynakKalite, al);
    kalan -= al;
  }
  if (kalan > 0n) ekle(varsayilan, kalan);
  return sonuc;
}

// Üretim eksiye yazmaz (kart 3340): adımın girdisi istasyonda yetmiyorsa sayım yazılmaz. İlk adımda eksik olan hammaddedir, sonraki
// adımda önceki adımın parçası (1214 D-1). İstasyondaki girdi başka emre ayrılı olduğu için kullanılamadıysa (rezerve konumdan bağımsızdır)
// bu söylenir (1214 D-7); yoksa teslim istenir. Miktarlar binde.
// 3888 a: girdisiz rotada son adım, emrin GKK kararı bekleyen dönüşü varken sayılmaz; yoksa yeni giriş yazılır ve karar sonrası parça iki kez sayılır.
export function gkkBekleyenDonusEngeli(miktar: bigint): string {
  return `Fasondan dönen ${bindenMetin(miktar)} parça GKK kararı bekliyor; karar verilince son adımı sayın.`;
}

// 5019: üst emirden gelen parçanın stokta bulunmayan kadarı; sayım sürer.
export const mirasEksigiUyarisi = (opNo: number, eksik: string, birim: string | null, kod: string | null): string =>
  `OP ${String(opNo)} parçasının ${eksik}${birim === null ? '' : ` ${birim}`} kadarı${kod === null ? '' : ` (${kod})`} stokta bulunamadı; düşülmedi.`;
export function eksikGirdiEngeli(g: { ilkAdim: boolean; kod: string; eksik: bigint; baskaEmreAyrili: bigint }): string {
  const ne = g.ilkAdim ? 'Hammadde' : 'Önceki adımın parçası';
  const neyi = g.ilkAdim ? 'Hammaddeyi' : 'Parçayı';
  if (g.baskaEmreAyrili > 0n) {
    return `${ne} (${g.kod}) bu istasyonda başka emre ayrılı (${bindenMetin(g.baskaEmreAyrili)}); ${bindenMetin(g.eksik)} eksik. Ayırmayı yetkili kaldırır ya da bu emre ${ne.toLocaleLowerCase('tr')} teslim edilmeli.`;
  }
  return `${ne} (${g.kod}) bu istasyonda yetmiyor; ${bindenMetin(g.eksik)} eksik. ${neyi} bu istasyona teslim ettirin.`;
}

// ---- Seri liste (1915) ------------------------------------------------------------------------------------------
// Okutma sırası korunur; aynı sayılan etiket (lot, malzeme) üst üste gelirse yeni satır açılmaz, adet artar. Göz, raf, kart ve
// tanınmayan kod sayılmaz (adet boş). Komut barkodu listeye girmez: ekrandaki düğmedir.
export interface SeriEklemesi { sonAdet: string | null; yeni: { kod: string; adet: string | null }[]; atlanan: number }
const sayilanMi = (kod: string): boolean => { const t = kodTuru(kod).tur; return t === 'lot' || t === 'malzeme'; };
// Özet kod (CM1) aynı lotta farklı yazılabilir (yeniden basımın basım tarihi, düşen alanlar): satır birleşmesi ilk alan olan kimliğe bakar (3542 dilim 2, Risk B1).
const kodKimligi = (kod: string): string => { const o = cm1Coz(kod); return o === null ? kod : kimlikKodu(o); };
export function seriEklemeleri(son: { kod: string; adet: string | null } | null, kodlar: readonly string[]): SeriEklemesi {
  const eski = son ? { ...son } : null;
  let sonAdet: string | null = null;
  const yeni: { kod: string; adet: string | null }[] = [];
  let atlanan = 0;
  for (const ham of kodlar) {
    const kod = okutmaDuzelt(ham.trim());
    if (kod === '' || kodTuru(kod).tur === 'komut') { atlanan += 1; continue; }
    const onceki = yeni.at(-1) ?? eski;
    const sayilir = sayilanMi(kod);
    if (sayilir && onceki && kodKimligi(onceki.kod) === kodKimligi(kod) && onceki.adet !== null) {
      onceki.adet = bindenMetin(binde(onceki.adet) + 1000n);
      if (onceki === eski) sonAdet = onceki.adet;
      continue;
    }
    yeni.push({ kod, adet: sayilir ? '1' : null });
  }
  return { sonAdet, yeni, atlanan };
}

// Mal kabul (2877): sipariş satırının parça revizyonu yürürlüktekiyle karşılaştırılır; boşluk ve büyük-küçük harf gözetilmez.
// Biri yoksa karşılaştırılamaz: null (uyarı verilmez, uyuşuyor da denmez).
export function revizyonUyusmuyor(siparis: string | null | undefined, yururlukte: string | null | undefined): boolean | null {
  const a = siparis?.trim().toLocaleUpperCase('tr-TR');
  const b = yururlukte?.trim().toLocaleUpperCase('tr-TR');
  return a && b ? a !== b : null;
}

// ---- İrsaliye belgesi (3063) ---------------------------------------------------------------------------------------------
// Merkezdeki adı: irsaliye no ve mal kabul no ile aranır. İkinci ve sonraki belge sırasını taşır; ad merkezin 120 sınırına sığar.
export function irsaliyeBelgeAdi(malKabulNo: string, irsaliyeNo: string | null, sira: number): string {
  const no = irsaliyeNo?.trim() ? ` ${irsaliyeNo.trim()}` : '';
  const ek = sira > 1 ? ` · ${sira}` : '';
  return `İrsaliye${no} (${malKabulNo})${ek}`.slice(0, 120);
}

// ---- Başlangıç stoğu satır denetimi (3129, 3134 a) ---------------------------------------------------------------------------
// Excel'den gelen satır mal kabulün "Diğer" kurallarıyla denetlenir; bütün satırlar serbest girer (GKK yok), var olan bakiyeye eklenir.
// Hata satırı yüklenmez; uyarı yüklemeyi durdurmaz. Alan adları istemci tablosunun sütunlarıdır.
export interface BaslangicIletisi { alan: string; ileti: string }
export interface BaslangicSatirBaglami {
  malzemeKodu: string | null;
  malzeme: { kod: string; ad: string | null; birim: string | null; tur: MalzemeTuru; aktif: boolean } | null;
  konumKodu: string | null;
  konum: { tur: KonumTuru; aktif: boolean } | null;
  miktar: string;
  lotNo: string | null;
  // Lot no veritabanında varsa o lot; dosyanın başka satırı aynı lot no'yu başka kartla açıyorsa o kartın kodu.
  lot: { malzemeId: number; malzemeKodu: string | null; uretimEmriId: number | null; sonKullanma: string | null } | null;
  malzemeId: number | null;
  dosyadaBaskaKart: string | null;
  partiBilgisiVar: boolean;
  sonKullanma: string | null;
  sktTakipli: boolean;
  gozdeki: string | null;
  // Dosyada aynı malzeme, göz ve lotla önceki satır.
  oncekiSatir: number | null;
}
const BASLANGIC_MIKTAR = /^\d{1,11}(?:\.(\d{1,3}))?$/;
export function tarihGecerliMi(t: string): boolean {
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!p) return false;
  const d = new Date(Date.UTC(Number(p[1]), Number(p[2]) - 1, Number(p[3])));
  return d.getUTCFullYear() === Number(p[1]) && d.getUTCMonth() === Number(p[2]) - 1 && d.getUTCDate() === Number(p[3]);
}
export function baslangicSatirDenetimi(b: BaslangicSatirBaglami): { hatalar: BaslangicIletisi[]; uyarilar: BaslangicIletisi[] } {
  const hatalar: BaslangicIletisi[] = [];
  const uyarilar: BaslangicIletisi[] = [];
  const m = b.malzeme;
  if (m === null) hatalar.push({ alan: 'malzeme', ileti: b.malzemeKodu ? `Malzeme kodu bulunamadı: ${b.malzemeKodu}. Kart yoksa Malzemeler'de açın, sonra yeniden eşleyin.` : 'Malzeme kodu boş.' });
  else if (!stoklanirMi(m.tur)) hatalar.push({ alan: 'malzeme', ileti: `${m.kod}: hizmet kartı stoklanmaz.` });
  else if (!m.aktif) hatalar.push({ alan: 'malzeme', ileti: `${m.kod}: kart kullanılabilir değil (taslak ya da pasif).` });
  if (b.konum === null) hatalar.push({ alan: 'konum', ileti: b.konumKodu ? `Konum kodu bulunamadı: ${b.konumKodu}.` : 'Konum kodu boş.' });
  else if (!b.konum.aktif) hatalar.push({ alan: 'konum', ileti: 'Konum pasif; stok yazılamaz.' });
  else {
    const e = malKabulKonumuEngeli(b.konum.tur)
      ?? ((AYRILMIS_KONUM_TURLERI as readonly string[]).includes(b.konum.tur) || b.konum.tur === 'fason'
        ? 'Başlangıç stoğu serbest girer; karantina, hurda, sevkiyat ve fason konumlarına yazılmaz.' : null);
    if (e) hatalar.push({ alan: 'konum', ileti: e });
  }
  const mk = BASLANGIC_MIKTAR.exec(b.miktar);
  if (!mk) hatalar.push({ alan: 'miktar', ileti: 'Miktar en çok üç ondalıklı, sıfırdan büyük bir sayı olmalı (örnek: 12.5).' });
  else if (binde(b.miktar) <= 0n) hatalar.push({ alan: 'miktar', ileti: 'Miktar sıfırdan büyük olmalı.' });
  else if (mk[1] !== undefined && /[1-9]/.test(mk[1]) && m?.birim?.toLocaleLowerCase('tr') === 'adet') hatalar.push({ alan: 'miktar', ileti: 'Birimi adet olan kartta miktar tam sayıdır.' });
  const demirbas = m?.tur === 'demirbas';
  if (demirbas && (b.lotNo !== null || b.partiBilgisiVar)) hatalar.push({ alan: 'lotNo', ileti: 'Demirbaş parti almaz; lot ve parti bilgisini boş bırakın.' });
  if (b.lotNo !== null) {
    if (b.dosyadaBaskaKart !== null) hatalar.push({ alan: 'lotNo', ileti: `Bu lot no dosyada başka malzemeyle de geçiyor (${b.dosyadaBaskaKart}).` });
    if (b.lot !== null && b.malzemeId !== null && b.lot.malzemeId !== b.malzemeId) hatalar.push({ alan: 'lotNo', ileti: `Bu lot no başka malzemenin lotu${b.lot.malzemeKodu ? ` (${b.lot.malzemeKodu})` : ''}.` });
    else if (b.lot !== null && b.lot.uretimEmriId !== null) hatalar.push({ alan: 'lotNo', ileti: 'Bu lot bir üretim emrinin lotu; başlangıç stoğu ona eklenmez.' });
  }
  let skt: string | null = null;
  if (b.sonKullanma !== null) {
    if (!tarihGecerliMi(b.sonKullanma)) hatalar.push({ alan: 'sonKullanma', ileti: 'Son kullanma tarihi geçersiz (örnek: 2027-03-31).' });
    else if (demirbas) hatalar.push({ alan: 'sonKullanma', ileti: 'Demirbaş lot almaz; son kullanma tarihi yazılmaz.' });
    else skt = b.sonKullanma;
  }
  if (m !== null && !demirbas && (b.sonKullanma === null || skt !== null)) {
    const e = sktGirisEngeli({ takipli: b.sktTakipli, sonKullanma: skt, lotunki: b.lot?.malzemeId === b.malzemeId ? b.lot?.sonKullanma ?? null : null });
    if (e) hatalar.push({ alan: 'sonKullanma', ileti: e });
  }
  if (b.gozdeki !== null) uyarilar.push({ alan: 'konum', ileti: `Gözde zaten ${b.gozdeki}${m?.birim ? ` ${m.birim}` : ''} var; eklenecek.` });
  if (b.lot !== null && hatalar.every((h) => h.alan !== 'lotNo')) uyarilar.push({ alan: 'lotNo', ileti: 'Bu lot sistemde var; miktar lota eklenecek.' });
  if (b.oncekiSatir !== null) uyarilar.push({ alan: 'malzeme', ileti: `Aynı malzeme, göz ve lot ${b.oncekiSatir}. satırda da var; ikisi de eklenecek.` });
  return { hatalar, uyarilar };
}
// Hareketin açıklaması: belge no, tedarikçi ve not (200 karakter sınırı).
export function baslangicAciklamasi(no: string, tedarikci: string | null, not: string | null): string {
  return [`Başlangıç stoğu ${no}`, tedarikci ? `Tedarikçi: ${tedarikci}` : null, not].filter((x): x is string => !!x).join(' · ').slice(0, 200);
}
// ---- Açılış sayımı (4596 b) --------------------------------------------------------------------------------------------------
export const ACILIS_OTURUM_KAPALI = 'Bu açılış sayımı bitti; yeni satır yazılmaz.';
export const ACILIS_IPTAL_OTURUM_KAPALI = 'Bu açılış sayımı bitti; satır iptal edilmez. Düzeltme sayımla yapılır.';
// 4614 madde 6: iptal edilmiş sayım hiçbir yazım almaz; bitmiş sayım iptal edilmez (sıfırlama hareketleri yazıldı, düzeltme sayımla).
export const ACILIS_OTURUM_IPTAL = 'Bu açılış sayımı iptal edildi; yazım yapılmaz.';
export const ACILIS_IPTAL_BITMIS = 'Bitmiş açılış sayımı iptal edilmez; düzeltme sayımla yapılır.';
export const ACILIS_IPTAL_DEGISTI = 'Sayım ya da lotları bu sırada değişti; iptali yeniden deneyin.';
export const ACILIS_IPTAL_DURDU = 'Bazı paletlerin lotu sayımdan sonra taşındı, kullanıldı, kaliteye geçti ya da kartı ayrıldı; iptal durdu. Lotları gözüne geri getirin, ayırmayı kaldırın ya da sayımı bitirin.';
// Paletin geri alınamama nedeni (Durdur: ters hareket eksiye düşürür ya da başka yerin stoğunu siler). Yalnız stoğa yazılmış palet sınanır.
export function acilisIptalEngelNedeni(a: { ayrilmis: boolean; gozdeYetmez: boolean }): string | null {
  if (a.gozdeYetmez) return 'Lot gözde azaldı';
  if (a.ayrilmis) return 'Kartta ayırma var';
  return null;
}
export const ACILIS_KART_ONAYI_BEKLIYOR = 'Kart onayı bekliyor; kart onaylanınca stoğa girer.';
// Lot no satır yazılırken türe göre ayrıldı (demirbaş lotsuz); kart onayda türü değiştiyse satır yazılmaz, iptal edilip yeniden sayılır.
export const ACILIS_LOT_TURU_DEGISTI = 'Kartın türü sayımdan sonra değişti (demirbaş ya da değil); satırı iptal edip yeniden sayın.';
export const ACILIS_BELGESI_GERI_ALINMAZ = 'Bu belge açılış sayımının belgesidir; bütün olarak geri alınmaz. Yanlış satırı açılış sayımında iptal edin.';
// 4614: sayım yerinin ekrandaki adı. Raf ve göz deponun koduyla anılır (aynı raf kodu iki depoda olabilir).
export function acilisYerAdi(o: { kapsamTur: 'depo' | 'raf' | 'goz'; depoKod: string; depoAd: string; rafKod: string | null; konumKod: string | null }): string {
  if (o.kapsamTur === 'raf') return `Raf ${o.rafKod ?? '?'} · ${o.depoKod}`;
  if (o.kapsamTur === 'goz') return `Göz ${o.konumKod ?? '?'} · ${o.depoKod}`;
  return o.depoAd;
}
// Satır sayımın yerindeki göze yazılır (depo sayımında deponun gözü, raf ve göz sayımında açılıştaki küme); öteki yerin sayımına karışmaz.
export function acilisKonumEngeli(a: { kapsamda: boolean; yer: string }): string | null {
  return a.kapsamda ? null : `Bu göz ${a.yer} sayımının dışında; açılış sayımı yalnız kendi yerine yazar.`;
}
// 4614: aynı yer iki sayımda olmaz; kesişen açık sayım varsa yeni sayım açılmaz (o sayıma devam edilir).
export function acilisKesismeEngeli(suren: readonly string[]): string | null {
  return suren.length === 0 ? null : `Bu yerde açık sayım var: ${suren.join(', ')}. O sayıma devam edin ya da önce bitirin.`;
}
// Hareketin açıklaması: belge no, palet sırası, tedarikçi lotu (200 karakter sınırı).
export function acilisAciklamasi(no: string, paletNo: number, tedarikciPartiNo: string | null): string {
  return [`Açılış sayımı ${no}`, `Palet ${paletNo}`, tedarikciPartiNo ? `Tedarikçi lotu: ${tedarikciPartiNo}` : null].filter((x): x is string => !!x).join(' · ').slice(0, 200);
}
// Excel başlangıç yüklemesi açılış sayımı süren depoya yazmaz (Risk R-4): aynı stok iki yoldan girmesin.
export function acilisYuklemeEngeli(depoKodlari: readonly string[]): string | null {
  return depoKodlari.length === 0 ? null : `${depoKodlari.join(', ')} deposunda açılış sayımı sürüyor; Excel ile başlangıç stoğu yüklenmez. Sayımı bitirin ya da başka depoya yükleyin.`;
}
// Kısmi geri alma yok (KURGU V7): satırlardan biri sonradan hareket gördüyse bütün belge durur.
export function baslangicGeriAlmaEngeli(hareketGorenler: readonly string[]): string | null {
  if (hareketGorenler.length === 0) return null;
  const ilk = hareketGorenler.slice(0, 10).join(', ');
  return `Şu lotlar hareket gördü: ${ilk}${hareketGorenler.length > 10 ? ` ve ${hareketGorenler.length - 10} lot daha` : ''}; önce onları geri alın ya da satır satır düzeltin.`;
}

// ---- Emrin fişleri (3175 a) ---------------------------------------------------------------------------------------------------
// Hareketin emir sayfasındaki fişi asıl hareketten okunur (geri almada geri alınan): üretimden giriş, sarf, fire; transfer teslim kaydına
// bağlıysa teslim, değilse ambar transferi. Başka hareket (sayım, mal kabul) emrin fişlerinde yoktur.
export function emirHareketiTuru(h: { asilTur: string; cikisNedeni: string | null; girisKaynagi: string | null; teslimNo: string | null; devreyeFisi?: DevreyeFisiTuru | null }): EmirFisKarti | null {
  if (h.devreyeFisi != null) return 'devreye';
  if (h.asilTur === 'giris' && h.girisKaynagi === 'uretim') return 'uretim_girisi';
  if (h.asilTur === 'cikis' && h.cikisNedeni === 'uretime_sarf') return 'sarf';
  if (h.asilTur === 'cikis' && h.cikisNedeni === 'fire') return 'fire';
  if (h.asilTur === 'transfer') return h.teslimNo === null ? 'ambar' : 'teslim';
  return null;
}
// Hareketi yazan akış (hareket fişinin akışı); akış yoksa hareket Stok Merkezi'nden elle yazılmıştır.
export function hareketYazani(akis: string | null): HareketYazani {
  if (akis === null) return 'elle';
  return (HAREKET_YAZANLARI as readonly string[]).includes(akis) ? (akis as HareketYazani) : 'elle';
}
// 3179 a: ayırma kaydını kendiliğinden yazan olaylar (emir açılışı, mal kabul, emrin bitişi, iptali, parti birleşmesi) bu nedenleri yazar;
// başka nedenli ya da nedensiz kayıt Stok Merkezi'nden elle yapılmıştır. Kayıtta akış tutulmaz, kaynak nedenden okunur.
export const EMIR_BITTI_NEDENI = 'Emir bitti';
// 5098: bitişi geri alınan emrin ayırması bütünüyle geri yazılır, boşta kalmayan kısmı ikinci nedenle düşer: her bitiş bir kez karşılanır.
export const BITIS_GERI_ALINDI_NEDENI = 'Bitiş geri alındı';
export const BOSTA_KALMADI_NEDENI = 'Bitiş geri alındı, boşta kalmadı';
const REZERVE_SISTEM_NEDENLERI: readonly string[] = ['Emir açılışı', 'Mal kabul', EMIR_BITTI_NEDENI, BITIS_GERI_ALINDI_NEDENI, BOSTA_KALMADI_NEDENI, 'Emir iptal edildi'];
export function rezerveYazani(neden: string | null): HareketYazani {
  return neden !== null && (REZERVE_SISTEM_NEDENLERI.includes(neden) || neden.startsWith('Parti birleşti:')) ? 'emir' : 'elle';
}
const LOGO_KOTULUK: Record<LogoFisDurumu, number> = { hata: 4, bekliyor: 3, bilinmiyor: 2, gonderildi: 1, gonderilmez: 0 };
// Kart başına özet: emrin fişleri (sarf, üretimden giriş, fire emirle birlikte açılır, 294 c) hareketi olmasa da kartta numarasıyla durur.
// Toplam yalnız tek birimde; birim karışık ya da satır yoksa null. Birden çok Logo fişinde en kötü durum gösterilir; teslim Logo'ya gitmez.
export function emirFisKartlari(
  hareketler: readonly { tur: EmirFisKarti; belgeNo: string | null; miktar: string; birim: string | null; zaman: string }[],
  fisler: readonly { tur: string; no: string; logo: LogoFisDurumu }[],
): EmirFisKartiCevabi[] {
  // Devreye alma kartı yalnız devreye alınmış emirde gelir; toplamı yoktur (düşülen hammadde ile giren parça toplanmaz). Logo durumu da yoktur:
  // her fiş ayrı gönderilir, tek rozet ötekiler için yanlış olurdu; fiş başına durum kendi listesindedir.
  return EMIR_FIS_KARTLARI.filter((tur) => tur !== 'devreye' || hareketler.some((h) => h.tur === tur)).map((tur) => {
    const satir = hareketler.filter((h) => h.tur === tur);
    const kendiFisleri = fisler.filter((f) => f.tur === tur);
    const belgeler = [...new Set([...kendiFisleri.map((f) => f.no), ...satir.flatMap((h) => (h.belgeNo === null ? [] : [h.belgeNo]))])];
    const birimler = [...new Set(satir.map((h) => h.birim))];
    const toplam = tur !== 'devreye' && satir.length > 0 && birimler.length === 1 && birimler[0] !== null ? bindenMetin(satir.reduce((t, h) => t + binde(h.miktar), 0n)) : null;
    const logo = tur === 'teslim' || tur === 'rezerve' || tur === 'devreye' || kendiFisleri.length === 0 ? null
      : kendiFisleri.map((f) => f.logo).reduce((a, b) => (LOGO_KOTULUK[b] > LOGO_KOTULUK[a] ? b : a));
    return {
      tur, no: belgeler.length === 1 ? belgeler[0]! : null, belgeSayisi: belgeler.length, satirSayisi: satir.length,
      toplam, birim: toplam === null ? null : birimler[0]!, sonHareket: satir.reduce<string | null>((s, h) => (s === null || h.zaman > s ? h.zaman : s), null), logo,
    };
  });
}

// 3332: mal kabulde sipariş kaleminin birimi ile kartın stok birimi arasındaki dönüşüm. Sipariş katsayısı 1 sipariş biriminin kaç stok
// birimi olduğudur: aynı birimde 1; kalem kg ise stok biriminin kg'ı (satın almanın 2891-1 kuralı) ile; kalem kartın alış birimindeyse
// (323 b) alış katsayısıyla; bilinmiyorsa null (uydurulmaz). kgBasina stok biriminin bir birimi kaç kg; parcaKg kg stoklu kartta bir
// parçanın (boy, levha) ağırlığıdır (3100). Ekran bu üçüyle girilen miktarın öbür birim karşılığını hesaplar.
export interface MalKabulDonusumu { siparisKatsayisi: string | null; kgBasina: string | null; parcaKg: string | null }
const birimAdi = (b: string | null | undefined): string => (b ?? '').trim().toLocaleLowerCase('tr-TR');
const katsayiMetni = (n: number): string | null => (Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(6))) : null);
export function malKabulDonusumu(
  siparisBirimi: string,
  kart: { stokBirimi: string | null; kgBasina: number | null; birimKg: number | null; alisBirimi: string | null; alisKatsayisi: string | null } | undefined,
): MalKabulDonusumu | null {
  if (kart === undefined) return null;
  const stok = birimAdi(kart.stokBirimi);
  if (stok === '') return null;
  const siparis = birimAdi(siparisBirimi);
  const kgBasina = kart.kgBasina !== null && kart.kgBasina > 0 ? kart.kgBasina : null;
  const siparisKatsayisi = siparis === stok ? '1'
    : siparis === 'kg' && kgBasina !== null ? katsayiMetni(1 / kgBasina)
      : kart.alisBirimi !== null && kart.alisKatsayisi !== null && birimAdi(kart.alisBirimi) === siparis ? katsayiMetni(Number(kart.alisKatsayisi))
        : null;
  const parcaKg = stok === 'kg' && kart.birimKg !== null && kart.birimKg > 0 ? katsayiMetni(kart.birimKg) : null;
  return { siparisKatsayisi, kgBasina: kgBasina === null ? null : katsayiMetni(kgBasina), parcaKg };
}

// 3332-2 a: siparişe teslim sipariş satırının biriminde yazılır. Stok birimindeki mal kabul miktarı aynı birimde kendisi, kg siparişte
// stok biriminin kg'ıyla çarpılır, kartın alış biriminde katsayıya bölünür; dönüşüm bilinmiyorsa null (uydurulmaz, satır reddedilir).
export interface KartDonusumBilgisi { stokBirimi: string | null; kgBasina: number | null; birimKg: number | null; alisBirimi: string | null; alisKatsayisi: string | null }
const dortHane = (n: number): string | null => (Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(4))) : null);
export function siparisBirimineCevir(stokMiktari: string, siparisBirimi: string, kart: KartDonusumBilgisi | undefined): string | null {
  const stok = birimAdi(kart?.stokBirimi);
  const siparis = birimAdi(siparisBirimi);
  if (kart === undefined || stok === '' || siparis === stok) return stokMiktari;
  const m = Number(stokMiktari);
  if (siparis === 'kg' && kart.kgBasina !== null && kart.kgBasina > 0) return dortHane(m * kart.kgBasina);
  if (kart.alisBirimi !== null && kart.alisKatsayisi !== null && birimAdi(kart.alisBirimi) === siparis && Number(kart.alisKatsayisi) > 0) return dortHane(m / Number(kart.alisKatsayisi));
  return null;
}
// 4828: fason dönüşünün siparişe yazılan teslimi. Fason siparişi parça sayar: adet siparişte dönen adet yazılır; başka birimde dönen kartın
// stok miktarı çevrilir. Dönüşüm bilinmiyorsa null: kg siparişe adet yazmak da, adet siparişe kg yazmak gibi, siparişi yanlış kapatır.
export function fasonTeslimMiktari(g: { adet: string; stokMiktari: string; siparisBirimi: string; kart: KartDonusumBilgisi | undefined }): string | null {
  if (birimAdi(g.siparisBirimi) === 'adet') return g.adet;
  return birimAdi(g.kart?.stokBirimi) === '' ? null : siparisBirimineCevir(g.stokMiktari, g.siparisBirimi, g.kart);
}
export const SIPARIS_BAGI_ADET_YOK = 'Bu dönüşün adet kaydı bulunamadı.';
export const siparisBagiBirimYok = (siparisBirimi: string, stokBirimi: string | null): string =>
  `Sipariş ${siparisBirimi}, dönen parça ${stokBirimi ?? 'birimsiz'}; kartta dönüşüm yok.`;
export const siparisMiktariYazin = (siparisBirimi: string): string => `Siparişe teslim edilen miktarı (${siparisBirimi}) yazın.`;
export const donusBaglanmadi = (kart: string, neden: string): string => `${kart}: siparişe bağlanmadı. ${neden} Mal kabul > Sipariş bağı bekliyor'dan bağlayın.`;

// 3337-3 a: kart adedi açılışta bir kez yazılır. Öneri, lot miktarının karşıladığı parça (miktar ÷ parça başı girdi), emrin bu
// malzemede karta yazılmamış kalanıyla sınırlı; miktar ya da girdi bilinmezse kalan. Pozitif değilse null: kart adetsiz açılır.
export function kartAdediOnerisi(g: { emirAdet: number; ayrilmis: number; brut: number | null; miktar: string | null }): number | null {
  const kalan = g.emirAdet - g.ayrilmis;
  const lotunKarsiladigi = g.miktar === null || g.brut === null || g.brut <= 0 || g.emirAdet <= 0 ? null
    : Math.floor((Number(g.miktar) * g.emirAdet) / g.brut + 1e-9);
  const adet = lotunKarsiladigi === null ? kalan : Math.min(kalan, lotunKarsiladigi);
  return adet > 0 ? adet : null;
}
// 4736: bölünen lottan ayrılan parça, üst lotun parçasıdır: emrin karta yazılmamış kalanına bakılmaz. adetBasina bir parçanın bu malzemedeki
// miktarıdır; bilinmiyorsa ya da ayrılan bir parçadan azsa null (adet uydurulmaz).
export function bolunenLotAdedi(g: { ustKalan: number | null; miktar: string; adetBasina: number | null }): number | null {
  if (g.adetBasina === null || g.adetBasina <= 0) return null;
  const adet = Math.floor(Number(g.miktar) / g.adetBasina + 1e-9);
  const sinirli = g.ustKalan === null ? adet : Math.min(adet, g.ustKalan);
  return sinirli > 0 ? sinirli : null;
}
// 4348 A1: emre verilen lotun malzemesi emrin girdilerinde ya da onaylı ikamesinde (3437, ana ya da alternatif kart) yoksa reçete dışıdır.
// Reçetesiz emirde (girdi okunamadı ya da yok) denetim yoktur: uyarı uydurulmaz.
export function receteDisiLot(girdiler: readonly number[] | null, ikameler: readonly { anaMalzemeNo: number; alternatifMalzemeNo: number }[], malzemeId: number): boolean {
  if (girdiler === null || girdiler.length === 0) return false;
  if (girdiler.includes(malzemeId)) return false;
  return !ikameler.some((k) => k.anaMalzemeNo === malzemeId || k.alternatifMalzemeNo === malzemeId);
}
export const receteDisiMetni = (malzeme: string, emirNo: string): string => `${malzeme} emir ${emirNo} reçetesinde yok. Yanlış lot olabilir.`;
export const KART_ADEDI_FAZLA = 'Kart adedi emrin adedini geçemez.';
export const kartAdediEngeli = (adet: number, emirAdet: number): string | null => (adet > emirAdet ? KART_ADEDI_FAZLA : null);

// ---- Sayım ve düzeltme (3417 a) ------------------------------------------------------------------------------------------------
// Kartı sıfırlama yalnız serbest stoğa dokunur (sayım gibi, STK-S3): statüdeki (emre ayrılmış) ya da kalitesi serbest olmayan satır statü veya
// kalite kararıyla serbeste döner; bekleyen farkı olan göz önce o farkın kararını bekler.
export function sifirlamaSatirEngeli(b: { statuId: number | null; kaliteDurumu: KaliteDurumu }, bekleyenFarkVar: boolean): 'statude' | 'kalite' | 'bekleyen_fark' | null {
  if (b.statuId !== null) return 'statude';
  if (b.kaliteDurumu !== 'serbest') return 'kalite';
  return bekleyenFarkVar ? 'bekleyen_fark' : null;
}
// Serbest stoktan emre ayırma (statüsüz rezerve) ya da açık "stoktan karşıla" isteği varken kart sıfırlanmaz: ayrılan stok kaybolurdu.
export function sifirlamaKartEngeli(rezerveler: readonly { statuId: number | null; emirNo: string | null; uretimEmriId: number }[], ayirmaIstekleri: readonly { talepNo: string }[]): string | null {
  const serbestAyrilan = rezerveler.filter((r) => r.statuId === null);
  if (serbestAyrilan.length > 0) {
    return `Bu kartın serbest stoğu emre ayrılmış (${serbestAyrilan.map((r) => r.emirNo ?? `emir ${r.uretimEmriId}`).join(', ')}); önce ayırma kaldırılır.`;
  }
  if (ayirmaIstekleri.length > 0) return `Bu kart için açık stoktan karşılama isteği var (${ayirmaIstekleri.map((a) => a.talepNo).join(', ')}); önce istek kapanır.`;
  return null;
}

// 3613, 4968: sağlam takım rafa döner; aşınmış ve kırıkta yeri iade edenin seçtiği sonuç belirler (bilenecek ya da hurda).
// CHECK ile yazılamaz (konumun türü başka satırda).
export type IadeDurumu = 'saglam' | 'asinmis' | 'kirik';
export const IADE_DURUMLARI: readonly IadeDurumu[] = ['saglam', 'asinmis', 'kirik'];
export type IadeSonucu = 'bileme' | 'hurda';
export const iadeHedefTuru = (sonuc: IadeSonucu | null): 'raf_gozu' | 'bileme_bekler' | 'hurda' => (sonuc === null ? 'raf_gozu' : sonuc === 'bileme' ? 'bileme_bekler' : 'hurda');
export function iadeEngeli(durum: IadeDurumu, neden: string | null, sonuc: IadeSonucu | null): { alan: 'neden' | 'sonuc'; ileti: string } | null {
  if (durum === 'saglam') return sonuc === null ? null : { alan: 'sonuc', ileti: 'Sağlam takım rafa döner; sonuç seçilmez.' };
  if (neden === null || neden.trim() === '') return { alan: 'neden', ileti: 'Aşınmış ya da kırık iade için neden yazılır.' };
  return sonuc === null ? { alan: 'sonuc', ileti: 'Takım bilenecek mi, hurda mı seçilir.' } : null;
}
// Takımhane'nin elden taşıması (4968): eski aşınmış iadeler ara alanda durur, oradan da çıkarılır; ara alana yeniden yazılmaz.
export const TAKIM_TASIMA_KAYNAKLARI = ['bileme_bekler', 'bilemede', 'ara_alan', 'hurda'] as const satisfies readonly KonumTuru[];
export const TAKIM_TASIMA_HEDEFLERI = ['bileme_bekler', 'bilemede', 'raf_gozu', 'hurda'] as const satisfies readonly KonumTuru[];
export type TakimTasimaKaynagi = (typeof TAKIM_TASIMA_KAYNAKLARI)[number];
export type TakimTasimaHedefi = (typeof TAKIM_TASIMA_HEDEFLERI)[number];
// Hurdadan yalnız Takımhane'nin oraya gönderdiği ve dönmemiş adet geri alınır; Stok'un kendi hurdası bu yoldan çıkmaz.
export const takimTasinabilir = (kaynak: TakimTasimaKaynagi, serbest: number, hurdayaGiden: number): number =>
  Math.max(0, kaynak === 'hurda' ? Math.min(serbest, hurdayaGiden) : serbest);
// İade edilen adet teslimdeki adedi aşamaz ve sıfırdan büyük olmalı.
export const iadeAdediEngeli = (adet: number, eldeki: number): string | null =>
  !Number.isInteger(adet) || adet < 1 ? 'İade adedi en az 1 olmalı.' : adet > eldeki ? `Elde ${String(eldeki)} adet var; fazlası iade edilemez.` : null;

// ---- Fason dönüşünün GKK'sı (3809) ------------------------------------------------------------------------------------------------
// Bekleyen: dönüşle karantinaya karar bekliyor giren eksi Kalite Merkezi'nin kararladığı; karantinadaki bakiye (elle taşınmış ya da imha
// edilmiş olabilir) bundan azsa bakiye kadar. Eksi çıkmaz.
export function fasonGkkBekleyeni(giren: string, kararlanan: string, bakiye: string): bigint {
  const fark = binde(giren) - binde(kararlanan);
  const b = binde(bakiye);
  const bekleyen = fark < b ? fark : b;
  return bekleyen > 0n ? bekleyen : 0n;
}
// Karar adetle verilir (fason dönüşü adetle girer); sıfır ya da bekleyeni aşan karar verilmez.
export function fasonGkkKarariEngeli(bekleyenAdet: number, adet: number): string | null {
  if (!Number.isInteger(adet) || adet <= 0) return 'Karar adedi sıfırdan büyük tam sayıdır.';
  if (bekleyenAdet <= 0) return 'Bu fason dönüşünde karar bekleyen parça yok.';
  if (adet > bekleyenAdet) return `Karar adedi bekleyeni aşıyor. Bekleyen: ${String(bekleyenAdet)} adet.`;
  return null;
}
export const FASON_GKK_GOREVI = 'stok.fason-gkk-bekliyor';
export const fasonGkkKaynagi = (uretimEmriId: number, opNo: number): string => `fason-gkk:${String(uretimEmriId)}:${String(opNo)}`;
// Stok miktarının adedi: adet başına miktar (dönen kartın biriminde) bilinmiyorsa null.
// Bir parçanın miktarı yuvarlanmadan bilinsin diye 10.000 parçanınkiyle verilir (5027). Ayrı kararların toplamı birkaç binde kayar: onda bir
// parçayı (en az 2 binde, en çok yarım parça) aşmayan eksik yuvarlamadır. Yuvarlaması olmayan birimde pay yoktur.
export const FASON_OLCEK = 10_000_000n;
const fasonPayi = (olcekli: bigint): bigint => {
  if (olcekli % 10_000n === 0n) return 0n;
  const pay = olcekli / 10n > 20_000n ? olcekli / 10n : 20_000n;
  return pay < olcekli / 2n ? pay : olcekli / 2n;
};
export const fasonAdedi = (miktar: bigint, olcekli: bigint | null): number | null =>
  olcekli === null || olcekli <= 0n ? null : miktar <= 0n ? 0 : Number((miktar * 10_000n + fasonPayi(olcekli)) / olcekli);
export const fasonKusurati = (miktar: bigint, olcekli: bigint | null): boolean => olcekli !== null && miktar > 0n && miktar * 10_000n <= fasonPayi(olcekli);
// 5027: GKK kararının miktarı. Kabul, kabul toplamının miktarına tamamlar (kabul edilen adet sonraki adımda eksik gelmez), bekleyenin sonu
// kabulse kalanın hepsini alır. Red, red toplamının aşağı yuvarlanmış miktarına tamamlar (ayrı ayrı yuvarlanan küçük kararlar adet düşürmez);
// kalan küsuratı ancak adımda dönecek parça kalmadıysa alır.
export function gkkKararMiktari(g: {
  red: boolean; adet: number; bekleyenAdet: number; bekleyen: bigint; kabul: bigint; oncekiRed: bigint; olcekli: bigint; gelecekVar: boolean;
}): bigint {
  const enCok = (x: bigint): bigint => (x < g.bekleyen ? x : g.bekleyen);
  const sonu = g.adet === g.bekleyenAdet;
  if (g.red) {
    const asagi = (adet: number): bigint => (BigInt(adet) * g.olcekli) / 10_000n;
    const tamamlayan = asagi((fasonAdedi(g.oncekiRed, g.olcekli) ?? 0) + g.adet) - g.oncekiRed;
    const m = tamamlayan > asagi(g.adet) ? tamamlayan : asagi(g.adet);
    return sonu && !(g.gelecekVar && fasonKusurati(g.bekleyen - m, g.olcekli)) ? g.bekleyen : enCok(m);
  }
  if (sonu) return g.bekleyen;
  const miktari = (n: number): bigint => (BigInt(n) * g.olcekli + 9_999n) / 10_000n;
  const kabulAdet = fasonAdedi(g.kabul, g.olcekli) ?? 0;
  const fazla = g.kabul - miktari(kabulAdet);
  const kusurat = fazla * 10_000n <= fasonPayi(g.olcekli) && fazla * -10_000n <= fasonPayi(g.olcekli) ? fazla : 0n;
  return enCok(miktari(kabulAdet + g.adet) - miktari(kabulAdet) - kusurat);
}

// 4825: karantinadaki red satırdan serbest bırakılan miktarın fason adımlarına düşen bölümleri, adımların sırasıyla. Adımın `miktar`ı dönüşünden
// karantinada duranın hepsidir; karar bekleyen bölümü red satırda aranmaz, artan red başka işindir ve hiçbir adımın sağlamına girmez. Lot
// ortaksa önce kendi dönüşü red olan adım, sonra ötekiler alır.
export function fasonRedBolumleri(birakilan: bigint, bekleyen: bigint, adimlar: readonly { miktar: bigint; redDuran: bigint }[]): bigint[] {
  const enAz = (x: bigint, y: bigint): bigint => (x < y ? x : y);
  let kalan = enAz(birakilan, adimlar.reduce((t, a) => t + a.miktar, 0n) - bekleyen);
  const bolumler = adimlar.map(() => 0n);
  for (const tavanlar of [adimlar.map((a) => enAz(a.redDuran, a.miktar)), adimlar.map((a) => a.miktar)]) {
    tavanlar.forEach((tavan, i) => {
      const ek = enAz(tavan - bolumler[i]!, kalan);
      if (ek > 0n) { bolumler[i] = bolumler[i]! + ek; kalan -= ek; }
    });
  }
  return bolumler;
}

// 4282 (Risk p6): emrin ayrılanı partilere adet oranında paylaştırılır. Pay malzemenin stok birimi hassasiyetindedir (adet biriminde tam
// sayı, diğerinde binde bir); yuvarlamadan artan son paya eklenir, toplam ayrılanı aşmaz ve eksik bırakmaz. Ağırlığı 0 olan pay 0'dır.
export function rezervePaylari(miktar: bigint, agirliklar: readonly number[], tamSayi: boolean): bigint[] {
  const toplam = agirliklar.reduce((t, a) => t + BigInt(a), 0n);
  if (toplam <= 0n || miktar <= 0n) return agirliklar.map(() => 0n);
  const adim = tamSayi ? 1000n : 1n;
  const paylar = agirliklar.map((a) => ((miktar * BigInt(a)) / toplam / adim) * adim);
  let son = -1;
  agirliklar.forEach((a, i) => { if (a > 0) son = i; });
  paylar[son] = paylar[son]! + miktar - paylar.reduce((t, p) => t + p, 0n);
  return paylar;
}

// 4359: malzemenin stok ayrıntısını açan ucun yetkisi (uclar.ts GET /stok/malzemeler/:id; testle eşit tutulur).
export const STOK_OKUMA_ISLEMLERI = ['sayfa.stok', ...STOK_ISLEMLERI] as const;

// 4404: malzeme etiketindeki adımlar. 4666: sonraki teslim kaydındaki adımdır (hedefIsEmriId; teslim anında teslimAdimiBul ya da kişinin
// seçimi), etiket tahmin etmez. Adım çıktısı parçada yapıldığı parçanın çıktığı adım; kayıtta adım yoksa sonraki rotadaki sıradaki adımdır
// (bağlı değil: rotadan, bırakılan yerden değil). Statüsüz parçada yapıldığı kaynak istasyonda sonrakinden önceki son adım; sonraki yoksa
// kaynak istasyonun son adımı. Karşılığı yoksa null (uydurulmaz).
export function teslimEtiketAdimlari<A extends TeslimRotaAdimi>(
  adimlar: readonly A[], kaynakIstasyonId: number | null, hedefIsEmriId: number | null, parcaStatuId: number | null,
): { kaynak: A | null; hedef: A | null; bagli: boolean } {
  const sirali = rotaSirasi(adimlar);
  const kayitli = hedefIsEmriId === null ? null : sirali.find((a) => a.id === hedefIsEmriId) ?? null;
  const cikti = parcaninCiktigiAdim(sirali, parcaStatuId);
  if (cikti !== null) return { kaynak: cikti, hedef: kayitli ?? parcaninSiradakiAdimi(sirali, parcaStatuId), bagli: kayitli !== null };
  const kaynaktakiler = kaynakIstasyonId === null ? [] : sirali.filter((a) => a.istasyonId === kaynakIstasyonId && (kayitli === null || a.sira < kayitli.sira));
  return { kaynak: kaynaktakiler.at(-1) ?? null, hedef: kayitli, bagli: kayitli !== null };
}

// 4492: sayım düzeltmesi önce emrin eksiden çevirdiği partisiz payı geri çevirir; istasyondaki açık eksi kapanır, partili parça adım
// statüsünde kalır. Pay partisiz satırların gerçek bakiyesini aşmaz (Risk U1: adım statüsünde kimliksiz eksi doğmaz); kalan bugünkü sırayla.
// paylar (4989): önce kendi sırasıyla, her sınırda satırdan en çok o kadar alınır; kalan bugünkü sırayla.
export function eksiOnceGeriCevir<T extends { partiId: number | null; serbest: string; kaliteDurumu?: KaliteDurumu }>(
  kaynaklar: readonly T[], istenen: bigint, eksiPayi: bigint, paylar: { sira: readonly T[]; sinirlar: readonly ((kaynak: T) => bigint)[] } = { sira: [], sinirlar: [] },
  tavan: (kalite: KaliteDurumu, istenen: bigint) => bigint = kaliteTavanlariyla([]),
): (T & { miktar: bigint })[] {
  const alinan = new Map<T, bigint>();
  let kalan = istenen;
  const al = (k: T, sinir: bigint): bigint => {
    const m = tavan(k.kaliteDurumu ?? 'serbest', enAzi(enAzi(binde(k.serbest) - (alinan.get(k) ?? 0n), sinir), kalan));
    if (m <= 0n) return 0n;
    alinan.set(k, (alinan.get(k) ?? 0n) + m);
    kalan -= m;
    return m;
  };
  let pay = enAzi(eksiPayi, istenen);
  for (const k of kaynaklar) if (k.partiId === null && pay > 0n) pay -= al(k, pay);
  for (const sinir of paylar.sinirlar) for (const k of paylar.sira) al(k, sinir(k) - (alinan.get(k) ?? 0n));
  for (const k of kaynaklar) if (kalan > 0n) al(k, kalan);
  return [...alinan].map(([k, miktar]) => ({ ...k, miktar }));
}

// 4989: aynı lotta birden çok emrin parçası, ayrı kalite satırlarında durabilir. Geri çevrilen parça önce emrin satırdaki kendi payı, sonra geldiği
// emirlerinki, sonra kimsenin olmayanıdır; öteki emirlerin kesin payına (kapanmış emrinki dahil) ancak bunlar yetmeyince geçilir.
export function geriCevirmeSinirlari<T>(emir: number, ustler: readonly number[], satir: (kaynak: T) => { serbest: bigint; kesin: ReadonlyMap<number, bigint> }): ((kaynak: T) => bigint)[] {
  const payi = (kaynak: T, emirler: readonly number[]): bigint => emirler.reduce((t, e) => t + (satir(kaynak).kesin.get(e) ?? 0n), 0n);
  return [(k) => payi(k, [emir]), (k) => payi(k, [emir, ...ustler]), (k) => satir(k).serbest - payi(k, [...satir(k).kesin.keys()].filter((e) => e !== emir && !ustler.includes(e)))];
}

// 4883: sağlam sayı istasyondan ayrılmış parçanın altına inemez. Miktarlar binde, malzeme biriminde; adetler binde.
// emirler: emir ve katılmış kolları. paylar: konumda bu hâlde her emrin payı. duran: konumda emrin görebildiği bakiye; aynı lottaki başka
// emrin payı ondan düşülür. Emirsiz taşıma payları bozabildiğinden emrin kendi payı ile "başkasından kalan"ın büyüğü alınır.
// Sayımı stoğa hiç yansımamış kısım engel olmaz. Döner null: geçer. ayrilan: istasyondan ayrılmış adet (yukarı yuvarlanır); buradan:
// işlemenin bir kısmı başka istasyonda, bu istasyondan en çok bu kadar geri alınır.
// konumdakiPay: emrin orada duran parçası; geri çevirme de bunu aşmaz (yansımamış sayım, aynı lottaki öteki emrin parçasını geri çevirmez).
interface KonumPaylari { emirler: readonly number[]; paylar: readonly { uretimEmriId: number; miktar: bigint }[]; duran: bigint }
const miktarlar = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
export function konumdakiPay(g: KonumPaylari): bigint {
  const benim = (id: number): boolean => g.emirler.includes(id);
  const pay = miktarlar(g.paylar.filter((p) => benim(p.uretimEmriId)));
  const baskasi = miktarlar(g.paylar.filter((p) => !benim(p.uretimEmriId) && p.miktar > 0n));
  const enCok = pay > g.duran - baskasi ? pay : g.duran - baskasi;
  return enCok <= 0n ? 0n : enAzi(enCok, g.duran);
}
export type AyrilanSiniri = { ayrilan: bigint } | { buradan: bigint } | { yolda: bigint };
export function ayrilanSiniri(g: KonumPaylari & {
  cevrilen: readonly { burada: boolean; miktar: bigint }[]; istenen: bigint; azalis: { adet: bigint; kalan: bigint };
}): AyrilanSiniri | null {
  if (g.istenen <= 0n || g.azalis.adet <= 0n) return null;
  const eldeki = konumdakiPay(g);
  const sayilan = g.istenen * (g.azalis.kalan + g.azalis.adet) / g.azalis.adet;
  const yansiyan = enAzi(sayilan, miktarlar(g.cevrilen));
  const gereken = g.istenen - (sayilan - yansiyan);
  if (gereken <= eldeki) return null;
  const adede = (m: bigint, yukari: boolean): bigint => (m * g.azalis.adet + (yukari ? g.istenen * 1000n - 1n : 0n)) / (g.istenen * 1000n);
  const baskaYerde = miktarlar(g.cevrilen.filter((x) => !x.burada && x.miktar > 0n));
  if (baskaYerde > 0n && gereken > yansiyan - baskaYerde) return { buradan: adede(eldeki, false) };
  return { ayrilan: adede(yansiyan - baskaYerde - eldeki, true) };
}
const opOnEki = (opNo: number | null): string => (opNo === null ? '' : `OP ${String(opNo)}: `);
export const ayrilanEngeli = (opNo: number | null, s: AyrilanSiniri): string => opOnEki(opNo) + ('yolda' in s
  ? `kalite kararı bekleyen ${String(s.yolda)} adet yolda; sayıyı azaltmak için önce teslimi geri çekin.`
  : 'buradan' in s
  ? `bu istasyondan en çok ${String(s.buradan)} adet geri alınabilir; kalanını sayıldığı istasyondan geri alın.`
  : `${String(s.ayrilan)} adet bu istasyondan ayrıldı (gönderildi, sonraki adımda sayıldı ya da hurdaya ayrıldı); sayı bunun altına düşürülemez.`);
export const ayrilanUyarisi = (opNo: number | null, s: AyrilanSiniri): string => ('yolda' in s
  ? `${opOnEki(opNo)}kalite kararı bekleyen ${String(s.yolda)} adet yolda olduğu için stokta işlenmiş kaldı.`
  : 'buradan' in s
  ? `${opOnEki(opNo)}işlenen parçanın bir kısmı başka istasyonda; stokta işlenmiş kaldı.`
  : `${opOnEki(opNo)}${String(s.ayrilan)} adet istasyondan ayrıldığı için stokta işlenmiş kaldı.`);

// 4492: hurda ve sarf geri almada emrin onaylı eksi partisiz çıkışı, yerinde (konum, statü) partisiz bakiye hâlâ eksiyken önce geri alınır;
// öne alınan miktar yer başına açık eksiyi aşmaz (Risk U2: kimliksiz artı stok doğmaz). Adımlar sırayla geri alınır; son adım kalan
// çıkışlar ve kalan miktardır (bugünkü sıra, en yeniden).
export const eksiYeri = (konumId: number, statuId: number | null): string => `${String(konumId)}:${String(statuId)}`;
export function eksiOnceGeriAlimi<T extends { miktar: string; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; onayliEksi: boolean }>(
  cikislar: readonly T[], acikEksi: ReadonlyMap<string, bigint>, istenen: bigint,
): { cikislar: T[]; miktar: bigint }[] {
  const adimlar: { cikislar: T[]; miktar: bigint }[] = [];
  const kullanilan = new Set<T>();
  let kalan = istenen;
  const eksiler = cikislar.filter((h) => h.onayliEksi && h.partiId === null && h.kaliteDurumu === 'serbest');
  for (const yer of new Set(eksiler.map((h) => eksiYeri(h.konumId, h.statuId)))) {
    const satirlar = eksiler.filter((h) => eksiYeri(h.konumId, h.statuId) === yer);
    const miktar = enAzi(enAzi(kalan, acikEksi.get(yer) ?? 0n), satirlar.reduce((t, h) => t + binde(h.miktar), 0n));
    if (miktar <= 0n) continue;
    const secilen: T[] = [];
    let t = 0n;
    for (const h of satirlar) { if (t >= miktar) break; secilen.push(h); kullanilan.add(h); t += binde(h.miktar); }
    adimlar.push({ cikislar: secilen, miktar });
    kalan -= miktar;
  }
  adimlar.push({ cikislar: cikislar.filter((h) => !kullanilan.has(h)), miktar: kalan });
  return adimlar;
}

// 5055: azalan sayımdan sonra adımda kalan adedin bu kalemden gerektirdiği miktar (yukarı yuvarlı); miktar azalan adedin payıdır.
export const kalanSarfi = (miktar: bigint, sayim: { onceki: bigint; adet: bigint }): bigint =>
  sayim.adet <= 0n || sayim.onceki <= 0n ? 0n : (miktar * sayim.onceki + sayim.adet - 1n) / sayim.adet;
// Çıkışların hâl hâl, kalan sayımın gerektirdiğini aşan payı; toplamı en çok istenen kadar.
export function fazlaCikislar(
  cikislar: readonly { statuId: number | null; miktar: string }[], kalemler: readonly { statuId: number | null; gereken: bigint }[], istenen: bigint,
): { statuId: number | null; miktar: bigint }[] {
  const fazlalar: { statuId: number | null; miktar: bigint }[] = [];
  let kalan = istenen;
  for (const statuId of new Set(cikislar.map((h) => h.statuId))) {
    const duran = cikislar.filter((h) => h.statuId === statuId).reduce((t, h) => t + binde(h.miktar), 0n);
    const gereken = kalemler.filter((k) => k.statuId === statuId).reduce((t, k) => t + k.gereken, 0n);
    const miktar = enAzi(kalan, duran - gereken);
    if (miktar <= 0n) continue;
    fazlalar.push({ statuId, miktar });
    kalan -= miktar;
  }
  return fazlalar;
}

// 4748: açık eksinin bu teslimden kapanacak payı. Eksi teslim gönderilmeden önce yazıldıysa sayılan parça teslimin içinde değildir, defterde
// kaynakta durur: önce kaynakta kalandan kapanır. Alınandan kapansaydı eldeki parça sonraki sayımda eksik çıkardı. Yolda iken sayılan parça ise
// teslimin kendisidir.
export function eksiKapanisPayi(eksi: { miktar: bigint; teslimdenOnce: boolean }, kalan: { alinan: bigint; kaynakta: bigint }): { kaynaktan: bigint; alinandan: bigint } {
  const kaynaktan = eksi.teslimdenOnce ? enAzi(eksi.miktar, kalan.kaynakta) : 0n;
  return { kaynaktan, alinandan: enAzi(eksi.miktar - kaynaktan, kalan.alinan) };
}

// 4940: ortak lotsuz satırda ailenin (emir ve bölünen kolları) açık eksisi: satırın kendi eksisi ya da öteki emirlerin neti (oteki) düşülünce
// kalan eksi, hangisi büyükse; en çok ailenin kendi eksi neti. Öteki emrin parçası satırı yükseltir ama bu eksiyi kapatmaz; emirsiz giriş
// (sayım fazlası) kapatır. Ötekilerin eksisi de düşülür, yoksa sayımla kapanmış eksi yeniden açık görünür.
export const lotsuzSatirAcigi = (s: { bakiye: bigint; kendi: bigint; oteki: bigint }): bigint => {
  const satirda = s.oteki > 0n ? s.oteki - s.bakiye : -s.bakiye;
  const acik = enAzi(satirda, -s.kendi);
  return acik > 0n ? acik : 0n;
};

// 4919: işin ortak lotsuz satırda duran kendi parçası (yola çıkan düşülmüş), satırda gerçekten duran kadar: bakiye ile başka işlerin orada açık
// eksisi. gorunen: işe bakiyeden zaten verilen.
export const ortuluPay = (s: { kendi: bigint; kendiYolda: bigint; bakiye: bigint; yolda: bigint; otekiEksi: bigint }, gorunen: bigint): bigint => {
  const pay = enAzi(s.kendi - s.kendiYolda, s.bakiye - s.yolda + s.otekiEksi) - gorunen;
  return pay > 0n ? pay : 0n;
};

// 4975: ortak lotsuz satırda her emrin açık eksisi. Satırın bakiyesi yalnız toplamı söyler: bir emrin duran parçası ötekinin eksisini gizler.
// Toplam açık, ailelerin duran parçası eksi bakiyedir (emirsiz giriş, ör. sayım fazlası, kapatır); eski emirden başlayarak düşülür. Emrinki ne
// kendi eksi netini ne ailesinin açığını aşar: kolun ya da üstün orada duran parçası ailenin eksisini karşılar. netler: katılmış kolunki
// katıldığı emirde toplanmış. ayrilmis: satırda sahibi yazılmadan duran ama başka işe ayrılmış parça; o eksiyi kapatmaz (5048).
export function lotsuzSatirEksileri(bakiye: bigint, netler: ReadonlyMap<number, bigint>, ustleri: (emir: number) => readonly number[], ayrilmis = 0n): Map<number, bigint> {
  const kendi = kolEksisiUstten(netler, ustleri);
  const kok = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  const aileler = new Map<number, bigint>();
  for (const [emir, net] of kendi) aileler.set(kok(emir), (aileler.get(kok(emir)) ?? 0n) + net);
  let kalan = [...aileler.values()].reduce((t, x) => (x > 0n ? t + x : t), 0n) + ayrilmis - bakiye;
  const eksiler = new Map<number, bigint>();
  for (const [emir, net] of [...kendi].sort(([a], [b]) => a - b)) {
    const acik = enAzi(enAzi(-net, -aileler.get(kok(emir))!), kalan);
    if (acik <= 0n) continue;
    eksiler.set(emir, acik);
    aileler.set(kok(emir), aileler.get(kok(emir))! + acik);
    kalan -= acik;
  }
  return eksiler;
}
// 5048: işin eksisi satırdan harcadığını aşmaz. İş yazılmadan gelmiş parçayı taşıyan ya da onayla başka işe veren işin neti eksi görünür; eksi değildir.
export const eksiNeti = (net: bigint, tuketilen: bigint): bigint => (net >= 0n ? net : -enAzi(-net, tuketilen));
// 4975: kapanan emrin istasyondaki eksisini aynı yerdeki öteki satırlar (lotlu ya da başka kalite) karşılar: parça geldi, eksi satır durur. Ailenin
// kendi parçası yalnız onun eksisini karşılar, başka emrinki karşılamaz; kimsenin olmayan (emirsiz gelmiş lot) eski emirden başlayarak dağıtılır.
export function karsilanmayanEksiler(
  eksiler: ReadonlyMap<number, bigint>, satirlar: readonly { bakiye: bigint; netler: ReadonlyMap<number, bigint> }[], kok: (emir: number) => number,
): Map<number, bigint> {
  const kalan = new Map([...eksiler].sort(([a], [b]) => a - b));
  let sahipsiz = 0n;
  for (const s of satirlar) {
    const aileler = new Map<number, bigint>();
    for (const [emir, net] of s.netler) aileler.set(kok(emir), (aileler.get(kok(emir)) ?? 0n) + net);
    let artan = s.bakiye;
    for (const net of aileler.values()) if (net > 0n) artan -= net;
    if (artan > 0n) sahipsiz += artan;
    for (const [emir, eksi] of kalan) {
      const al = enAzi(enAzi(eksi, aileler.get(kok(emir)) ?? 0n), s.bakiye);
      if (al <= 0n) continue;
      kalan.set(emir, eksi - al);
      aileler.set(kok(emir), aileler.get(kok(emir))! - al);
    }
  }
  for (const [emir, eksi] of kalan) {
    const al = enAzi(eksi, sahipsiz);
    if (al <= 0n) continue;
    kalan.set(emir, eksi - al);
    sahipsiz -= al;
  }
  return new Map([...kalan].filter(([, eksi]) => eksi > 0n));
}

// 5000: kapanmış işin parçası yalnız sonraki istasyondaki eksisini kapatmak için gönderilir ya da alınır.
export const kapaliIsIletisi = (durum: 'bitti' | 'iptal', pay: bigint): string => {
  const is = durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi';
  return pay === 0n ? `${is}; buradaki parça onun eksiğini kapatmaz.` : `${is}; eksiğini kapatmak için buradan en çok ${bindenMetin(pay)} gönderilir.`;
};
// 5060: hammadde hangi raftan çıkarsa çıksın eksiği kapatır; sınır gittiği istasyondaki eksiktir.
export const kapaliIsFazlaIletisi = (durum: 'bitti' | 'iptal', enCok: bigint): string =>
  `${durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi'}; eksiğinden fazlası alınmaz, en çok ${bindenMetin(enCok)} alınabilir.`;
export const kapaliIsHamIletisi = (durum: 'bitti' | 'iptal', eksik: bigint): string => {
  const is = durum === 'bitti' ? 'Bu iş bitti' : 'Bu iş iptal edildi';
  return eksik === 0n ? `${is}; seçilen istasyonda bu hammaddeden eksiği yok.` : `${is}; eksiğini kapatmak için seçilen istasyona en çok ${bindenMetin(eksik)} gönderilir.`;
};
// 4475: depo emrin seçilen adımına teslim eder. Adım o emrin olmalı ve teslim yeri adımın istasyonu olmalı; ikisi tutmazsa etiket
// yanlış adımı yazardı (kayıt bozulur). Bitmiş adıma teslim engel değildir (ekran uyarır); iptal edilmiş adımda iş yapılmaz.
// İstasyonsuz adımda yer denetlenmez.
export function hedefAdimEngeli(adim: { opNo: number; istasyonId: number | null; iptal?: boolean } | undefined, hedefIstasyonId: number | null): string | null {
  if (adim === undefined) return 'Seçilen adım bu emrin adımı değil.';
  if (adim.iptal === true) return `Seçilen adım (OP ${String(adim.opNo)}) iptal edilmiş.`;
  if (adim.istasyonId !== null && adim.istasyonId !== hedefIstasyonId) return `Teslim yeri seçilen adımın (OP ${String(adim.opNo)}) istasyonu değil.`;
  return null;
}

// 4494 D2: lotsuz teslimle açılacak kartın lotu emrin mal kabul lotlarından çıkarılır; yalnız tek lot varsa ve o lot kart açılabilir
// bir lotsa. Birden çok lot ya da hiç lot yoksa lot uydurulmaz (kart lotsuz, "Lot bekliyor").
export function kartLotuSec(lotlar: readonly { id: number; uretimEmriId: number | null }[]): number | null {
  const ayri = [...new Map(lotlar.map((l) => [l.id, l])).values()];
  return ayri.length === 1 && refakatLotEngeli(ayri[0]!) === null ? ayri[0]!.id : null;
}

// ---- Depo işleri (4470) ----------------------------------------------------------------------------------------
// İşler tablosu var olan iş listelerini tek satır biçiminde toplar. Her kaynak yalnız bugünkü okuma ucunun yetkisini taşıyana
// gelir (KURGU 6b); eylem yalnız eylem ucunun işlemini taşıyana gider. Satırda fiyat ve tutar yoktur.
export const bosIsler = (): IslerCevabi => ({
  satirlar: [], sayilar: Object.fromEntries(IS_TURLERI.map((t) => [t, 0])) as IslerCevabi['sayilar'], okunamayanlar: [],
});
export const IS_KAYNAKLARI = ['siparis', 'sevk', 'emirsiz-donus', 'urun-sevki', 'fasona', 'parca', 'rafa', 'istek', 'toplama', 'teslim', 'sayim', 'sayim-farki', 'defter', 'pano', 'fazla'] as const;
export type IsKaynagi = (typeof IS_KAYNAKLARI)[number];
// Kaynağın okuma işlemi; null: /stok/isler'in kendi okuma yetkisi yeter (kaynak ucu da OKUMA ister).
export const IS_KAYNAK_OKUMASI: Record<IsKaynagi, readonly string[] | null> = {
  siparis: ['stok.giris', 'plan.planlama-oku'],
  sevk: ['stok.cikis', 'stok.giris'],
  'emirsiz-donus': ['stok.cikis', 'stok.giris'],
  'urun-sevki': null,
  fasona: null,
  parca: null,
  rafa: null,
  istek: null,
  toplama: null,
  teslim: ['stok.istek'],
  sayim: null,
  'sayim-farki': ['stok.sayim-onayla', 'stok.sayim'],
  defter: ['stok.eksi-onayla'],
  pano: null,
  // Satır sipariş no'sunu ve tedarikçiyi gösterir; onları zaten görene gelir.
  fazla: ['stok.giris', 'plan.planlama-oku', 'satin-alma.oku'],
};
// Kaynak okunamazsa "okunamadı" diye gösterilecek türler.
export const IS_KAYNAK_TURLERI: Record<IsKaynagi, readonly IsTuru[]> = {
  siparis: ['mal_kabul', 'fason'], sevk: ['sevk'], 'emirsiz-donus': ['fason'], 'urun-sevki': ['sevk'], fasona: ['fason'], parca: ['transfer'], rafa: ['mal_kabul'], istek: ['istek'], toplama: ['transfer'], teslim: ['teslim'], sayim: ['sayim'],
  'sayim-farki': ['sayim'], defter: ['uyari'], pano: ['fason', 'uyari'], fazla: ['fazla'],
};
export const isKaynagiOkunurMu = (k: IsKaynagi, islemler: readonly string[]): boolean => {
  const gerek = IS_KAYNAK_OKUMASI[k];
  return gerek === null || gerek.some((i) => islemler.includes(i));
};
// Eylemin yazma işlemi (bugünkü uçların yetkisi); null: yalnız açar, yazmaz. Fason dönüşünü dar yetki de kabul eder (4394).
export function isEylemiIslemleri(tur: IsTuru, eylem: IsEylemiAnahtari): readonly string[] | null {
  if (eylem === 'kabul-et') return tur === 'fason' ? ['stok.giris', 'stok.fason-donus'] : ['stok.giris'];
  if (eylem === 'sevk-et' || eylem === 'fason-hurda') return ['stok.cikis'];
  if (eylem === 'transfer-et' || eylem === 'teslim-et' || eylem === 'rafa-yerlestir' || eylem === 'uretime-ver') return ['stok.transfer'];
  if (eylem === 'say') return ['stok.sayim'];
  if (eylem === 'malzeme-hazirla' || eylem === 'parca-hazirla' || eylem === 'fasona-gonder' || eylem === 'alana-al' || eylem === 'sevkiyata-birak') return ['stok.transfer'];
  return null;
}
// 4638 D3 (Risk 2): "Malzeme hazırla" istek açar ve hazırlar; iki yetki birlikte gerekir (uç ikisini ayrı denetler).
const EYLEMIN_EK_ISLEMI: Partial<Record<IsEylemiAnahtari, string>> = { 'malzeme-hazirla': 'stok.istek', 'parca-hazirla': 'stok.istek', 'uretime-ver': 'stok.istek', 'alana-al': 'stok.istek' };
export function isEylemiYetkisiVarMi(tur: IsTuru, eylem: IsEylemiAnahtari, islemler: readonly string[]): boolean {
  const g = isEylemiIslemleri(tur, eylem);
  const ek = EYLEMIN_EK_ISLEMI[eylem];
  return (g === null || g.some((i) => islemler.includes(i))) && (ek === undefined || islemler.includes(ek));
}
export function isEylemleriniSuz(s: IsSatiri, islemler: readonly string[]): IsSatiri {
  // 4731: emirsiz dönüş olağan mal kabuldür; dar fason dönüşü yetkisi (4394) yalnız emrin fason işini kabul eder.
  const tur = s.emirsizDonus === true ? 'mal_kabul' : s.tur;
  const eylemler = s.eylemler.filter((e) => isEylemiYetkisiVarMi(tur, e.anahtar, islemler));
  // 4699: bırakma anahtarı yalnız düğmesiyle birlikte gider.
  return { ...s, eylemler, ...(s.birak == null || eylemler.some((e) => e.anahtar === 'fasona-gonder' || e.anahtar === 'sevkiyata-birak') ? {} : { birak: null }) };
}

type IsSiparisi = Pick<AcikSiparisSatiri, 'id' | 'siparisNo' | 'tedarikciAdi' | 'kalemAdi' | 'kalanMiktar' | 'birim' | 'beklenenTeslim' | 'isEmriId' | 'emirNo'> & { talepNo?: string; uretimEmriId?: number | null };
// Beklenen teslim günü geçtiyse gecikmiştir; gün tesis gününe göre karşılaştırılır (bugun: YYYY-AA-GG).
export function siparisIsi(a: IsSiparisi, bugun: string, uyari: string | null = null): IsSatiri {
  const fason = a.isEmriId !== null && a.isEmriId !== undefined;
  const gecikti = a.beklenenTeslim !== null && a.beklenenTeslim < bugun;
  return {
    anahtar: `siparis:${a.id}`, tur: fason ? 'fason' : 'mal_kabul', no: a.siparisNo, ozet: fason ? `Fason dönüşü${a.emirNo ? ` · ${a.emirNo}` : ''}` : 'Siparişin malı gelecek',
    malzeme: a.kalemAdi, miktar: a.kalanMiktar, birim: a.birim, nereden: a.tedarikciAdi, nereye: 'Depo',
    // 4638 D4: emir için açılmış siparişte talebi de yazar (emrin tedariki depo işinde izlenir).
    aciklama: `${a.uretimEmriId != null && a.talepNo ? `Talep ${a.talepNo} · ` : ''}${a.beklenenTeslim === null ? 'Teslim tarihi yazılmamış.' : `Beklenen teslim ${a.beklenenTeslim}.`}${uyari === null ? '' : ` ${uyari}.`}`,
    durum: gecikti ? 'Gecikti' : 'Bekliyor', ton: gecikti ? 'hata' : 'bilgi', zaman: null,
    eylemler: [{ anahtar: 'kabul-et', kayitId: a.id }],
    etiket: null,
  };
}
// 4827: siparişten fazla gelen (ya da fason dönüşünde fazlası bildirilen) kalem. Miktar fazlanın kendisidir; istenen ve gelen açıklamada.
export function fazlaIsi(f: { anahtar: string; no: string; malzeme: string | null; firmaAd: string | null; ozet: FazlaOzeti; kisiAd: string | null; zaman: string }): IsSatiri {
  const o = f.ozet;
  const yaz = (x: string): string => x.replace('.', ',');
  const m = fazlaMiktari(o);
  return {
    anahtar: f.anahtar, tur: 'fazla', no: f.no, ozet: o.fazla !== null ? 'Siparişten fazla geldi' : 'Fason dönüşünde fazla bildirildi', malzeme: f.malzeme,
    miktar: m?.miktar ?? null, birim: m?.birim ?? null, nereden: f.firmaAd, nereye: 'Depo',
    aciklama: [
      ...(o.istenen === null || o.gerceklesen === null ? [] : [`İstenen ${yaz(o.istenen)}, gelen ${yaz(o.gerceklesen)} ${o.birim}.`]),
      ...(o.bildirilen > 0 && o.fazla !== null ? [`${String(o.bildirilen)} adet fason dönüşünde fazla bildirildi, stoğa girmedi.`] : []),
      ...(f.kisiAd === null ? [] : [`Son kayıt: ${f.kisiAd}.`]),
    ].join(' '),
    durum: 'Fazla', ton: 'uyari', zaman: f.zaman, eylemler: [{ anahtar: 'incele', kayitId: null }], etiket: null,
  };
}
// 4746: parçanın durduğu yer. Kullanılamayan kalite (karar bekleyen, red) yanında yazar; yoldaki teslime ayrılan kısım "kaynak › hedef"
// diye ayrı yerdir. Aynı yerin adetleri toplanır; hiç yer bulunamazsa yer uydurulmaz. birAdet: bir parçanın stoktaki miktarı (kg, metre).
export interface ParcaYeri { yer: string; kalite: KaliteDurumu; miktar: string; yolda: string; hedef: string | null; birAdet?: number }
export const YERI_BILINMIYOR = 'Yeri bilinmiyor';
const YER_KALITESI: Partial<Record<KaliteDurumu, string>> = { karar_bekliyor: ' (kalite kararı bekliyor)', red: ' (red)' };
export function parcaYerleri(l: readonly ParcaYeri[]): { yer: string; adet: number }[] {
  return konumlariTopla(l.flatMap((p) => {
    const yolda = binde(p.yolda) < binde(p.miktar) ? binde(p.yolda) : binde(p.miktar);
    const ek = YER_KALITESI[p.kalite] ?? '';
    const adet = (m: bigint): number => Math.round(Number(m) / (p.birAdet ?? 1)) / 1000;
    return [
      { yer: `${p.yer}${ek}`, adet: adet(binde(p.miktar) - yolda) },
      { yer: `${p.yer} › ${p.hedef ?? 'Yolda'}${ek}`, adet: adet(yolda) },
    ];
  }));
}
export const yerMetni = (l: readonly ParcaYeri[]): string =>
  parcaYerleri(l).map((k) => `${k.yer} ${String(k.adet).replace('.', ',')}`).join(' · ') || YERI_BILINMIYOR;
// Fason adımı parçanın hâlini değiştirmiyorsa dönen ile gidecek aynı görünür. Kabuldeki parça ancak başka yerdekiler gidecek adede
// yetmiyorsa gidecektir; depocu dönmüş parçayı yeniden göndermesin.
export function gidecekYerleri<T extends ParcaYeri & { konumTur: string }>(l: readonly T[], gidecek: number): T[] {
  const disarida = l.filter((p) => p.konumTur !== 'kabul');
  const adet = disarida.reduce((t, p) => t + Number(p.miktar) / (p.birAdet ?? 1), 0);
  return adet + 0.001 >= gidecek ? disarida : [...l];
}
export interface UrunSevkiGirdisi {
  kalemId: number; emirNo: string; malzemeAd: string | null; adet: string | null; firmaAd: string | null; siparisNo: string | null;
  asama: 'birakilir' | 'sevkiyatta'; birak: string | null; planGunu: string | null; bekliyor: string | null;
}
// 4746: biten ürün son çıkış listesine düşene kadar da depo işidir: önce bırakılır, sonra sevkiyatı bekler (düğmesiz).
export function urunSevkiIsi(u: UrunSevkiGirdisi, nereden: string): IsSatiri {
  const birakilir = u.asama === 'birakilir';
  return {
    anahtar: `urun-sevki:${String(u.kalemId)}`, tur: 'sevk', no: u.emirNo, ozet: birakilir ? 'Biten ürün sevkiyata bırakılacak' : 'Biten ürün sevkiyatı bekliyor',
    malzeme: u.malzemeAd, miktar: u.adet === null ? null : String(Number(u.adet)), birim: 'adet', nereden, nereye: u.firmaAd,
    aciklama: [
      u.siparisNo === null ? 'Siparişe bağlı değil.' : `Sipariş ${u.siparisNo}.`,
      ...(birakilir ? [] : [u.planGunu === null ? 'Araç planlanmadı.' : `Sevk günü ${u.planGunu}.`]),
    ].join(' '),
    durum: birakilir ? 'Bırakılacak' : 'Sevk bekliyor', ton: birakilir ? 'bilgi' : 'pasif', zaman: u.bekliyor,
    eylemler: u.birak === null ? [] : [{ anahtar: 'sevkiyata-birak', kayitId: null }], birak: u.birak, etiket: null,
  };
}
// nereden: çıkacak parçanın gerçek yeri; emre bağlı olmayan çıkışta (sipariş kalemi, elle iş) yer çıkışta seçilir.
export function sevkIsi(d: DepoSevkSatiri, nereden = 'Depo'): IsSatiri {
  const cikis = d.is === 'cikis';
  return {
    anahtar: `sevk:${d.kalemId}`, tur: 'sevk', no: d.emirNo ?? `Kalem ${d.kalemId}`, ozet: cikis ? 'Depodan çıkacak' : 'Depoya kabul edilecek',
    malzeme: d.malzemeAd, miktar: d.adet, birim: null, nereden: cikis ? nereden : d.firmaAd, nereye: cikis ? d.firmaAd : 'Depo',
    aciklama: cikis ? 'Sevkiyat tetikledi; çıkış bu satırdan yazılır.' : 'Gelen kalem mal kabul belgesiyle kapanır.',
    durum: d.erken ? 'Erken' : 'Bekliyor', ton: d.erken ? 'uyari' : 'bilgi', zaman: d.tetiklendi,
    eylemler: cikis ? [{ anahtar: 'sevk-et', kayitId: d.kalemId }] : [{ anahtar: 'kabul-et', kayitId: d.siparisSatirId }],
    etiket: null, ...(d.adetSabit === true ? { adetSabit: true } : {}), ...(cikis && d.kaynak === 'urun' ? { urunCikisi: true } : {}),
  };
}
// 4731: üretim emri olmayan fason gönderiminin dönüşü. Gidişi çıkmamış gönderimin satırı görünür, eylemi yoktur.
export interface EmirsizDonusGirdisi {
  kalemId: number; siparisNo: string | null; malzemeAd: string | null; birim: string | null; firmaAd: string | null; adet: string; kalan: string; islem: string;
  donusTarihi: string | null; gonderildi: string | null; acildi: string;
}
export function emirsizDonusIsi(d: EmirsizDonusGirdisi): IsSatiri {
  const birim = d.birim ?? 'adet', kapanan = binde(d.adet) - binde(d.kalan), firmada = d.gonderildi !== null;
  const yaz = (m: bigint): string => bindenMetin(m).replace('.', ',');
  return {
    anahtar: `sevk:${String(d.kalemId)}`, tur: 'fason', no: d.siparisNo ?? `Kalem ${String(d.kalemId)}`, ozet: 'Fasondan dönecek', malzeme: d.malzemeAd, miktar: d.kalan, birim,
    nereden: d.firmaAd, nereye: 'Depo',
    aciklama: [d.islem, kapanan > 0n ? `${yaz(binde(d.adet))} ${birim} gitti, ${yaz(kapanan)} kapandı` : null, d.donusTarihi === null ? null : `dönüş ${d.donusTarihi.split('-').reverse().join('.')}`].filter(Boolean).join(' · '),
    durum: firmada ? 'Fasonda' : 'Araç bekliyor', ton: firmada ? 'bilgi' : 'pasif', zaman: d.gonderildi ?? d.acildi, emirsizDonus: true,
    eylemler: firmada ? [{ anahtar: 'kabul-et', kayitId: null }, { anahtar: 'fason-hurda', kayitId: d.kalemId }] : [], etiket: null,
  };
}
// 4699: fason siparişi (no, firma, adet); fiyat yoktur.
export interface FasonSiparisi { no: string | null; firma: string | null; miktar: string | null; birim: string | null }
export const fasonSiparisMetni = (l: readonly FasonSiparisi[]): string => (l.length === 0 ? FASON_SIPARISI_YOK
  : l.map((s) => [s.no ?? 'Siparişin nosu yok', s.firma, s.miktar === null ? null : `${s.miktar.replace('.', ',')} ${s.birim ?? 'adet'}`].filter(Boolean).join(' · ')).join('; '));
const fasonSiparisNo = (l: readonly FasonSiparisi[]): string | null => {
  const nolar = [...new Set(l.flatMap((s) => (s.no === null ? [] : [s.no])))];
  return nolar.length === 0 ? null : nolar.length === 1 ? nolar[0]! : `${nolar[0]!} +${String(nolar.length - 1)}`;
};
const fasonFirmasi = (firma: string | null, l: readonly FasonSiparisi[]): string | null => firma ?? ([...new Set(l.flatMap((s) => (s.firma === null ? [] : [s.firma])))].join(' / ') || null);
export interface FasonGidisGirdisi {
  isEmriId: number; emirNo: string; malzemeAd: string | null; firmaAd: string | null; siparisler: readonly FasonSiparisi[];
  // null: firması seçilmemiş adım.
  firmaId?: number | null;
  gonderilen: number; gidecek: number; cikacak: number; fasonda: number; asama: 'birakilir' | 'depoda' | 'sevkiyatta' | 'firma-yok' | null; birak: string | null;
}
const FASON_GIDIS_DURUMU = {
  birakilir: { durum: 'Gidecek', ton: 'bilgi' }, sevkiyatta: { durum: 'Sevk bekliyor', ton: 'bilgi' }, 'firma-yok': { durum: 'Firma seçilmedi', ton: 'uyari' },
} as const;
// 4699: önceki adımın ürettiği sağlamdan gönderilmeyen kadarı "Fasona gidecek" satırıdır; sipariş yoksa da görünür. Depoda son çıkış
// bekleyen kısım sevk listesinin satırıdır, burada ikinci satır olmaz. Hiç parça gitmemiş ve henüz üretilmemiş adımda satır yalnız
// siparişin dönüş satırıyla birleşmek içindir (fasonBekliyor).
// alanDisinda (5031): gidecek parçadan sevkiyat alanında olmayan var; aynı satırdan alana alınır.
export function fasonaIsi(g: FasonGidisGirdisi, nereden: string | null = 'Depo', alanDisinda = false): (IsSatiri & FasonEsi) | null {
  const bekliyor = g.gidecek === 0 && g.gonderilen === 0;
  if (!bekliyor && (g.gidecek === 0 || g.asama === null || g.asama === 'depoda')) return null;
  const d = bekliyor ? { durum: 'Üretim bekliyor', ton: 'pasif' as const } : FASON_GIDIS_DURUMU[g.asama as keyof typeof FASON_GIDIS_DURUMU];
  return {
    anahtar: `fasona:${String(g.isEmriId)}`, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? g.emirNo, ozet: fasonaOzeti(g.fasonda),
    malzeme: g.malzemeAd, miktar: bekliyor ? null : String(g.gidecek), birim: bekliyor ? null : 'adet', nereden, nereye: fasonFirmasi(g.firmaAd, g.siparisler),
    aciklama: fasonSiparisMetni(g.siparisler), durum: d.durum, ton: d.ton, zaman: null,
    eylemler: [...(g.birak === null ? [] : [{ anahtar: 'fasona-gonder' as const, kayitId: null }]), ...(alanDisinda && !bekliyor ? [{ anahtar: 'alana-al' as const, kayitId: g.isEmriId }] : [])],
    birak: g.birak, etiket: null, isEmriId: g.isEmriId, fasonGidisi: true, fasonda: g.fasonda, ...(bekliyor ? { fasonBekliyor: true } : {}),
  };
}
export const FIRMASIZ_DONECEK = 'Firma seçilmedi. Dönüşünü üretim girişi tablosundan yazın ya da operasyonun firmasını seçin.';
// 4746: firmada duran parçanın dönüşü siparişe ya da sevkiyat kalemine bağlı olmasa da depo işidir; "Kabul et" mal kabulü o fason işiyle açar.
// Firması seçilmeden giden parçanın dönüşü mal kabulden alınmaz (5382): düğme yerine çaresi yazar.
export function fasondanDonecekIsi(g: Pick<FasonGidisGirdisi, 'isEmriId' | 'emirNo' | 'malzemeAd' | 'firmaAd' | 'firmaId' | 'siparisler' | 'fasonda'>): (IsSatiri & FasonEsi) | null {
  if (g.fasonda <= 0) return null;
  return {
    anahtar: `fasonda:${String(g.isEmriId)}`, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? g.emirNo, ozet: 'Fasondan dönecek',
    malzeme: g.malzemeAd, miktar: String(g.fasonda), birim: 'adet', nereden: fasonFirmasi(g.firmaAd, g.siparisler), nereye: 'Depo',
    aciklama: g.firmaId === null ? FIRMASIZ_DONECEK : fasonSiparisMetni(g.siparisler), durum: 'Fasonda', ton: 'bilgi', zaman: null,
    eylemler: g.firmaId === null ? [] : [{ anahtar: 'kabul-et', kayitId: null }], etiket: null,
    isEmriId: g.isEmriId, fasonDonecek: true,
  };
}
const fasonaOzeti = (fasonda: number | undefined): string => (fasonda === undefined || fasonda === 0 ? 'Fasona gidecek' : `Fasona gidecek, ${String(fasonda)} adet fasonda`);
// 4699: depoda son çıkış bekleyen fason gidişi de siparişini ve firmasını taşır; adımın öteki gidişiyle aynı bilgi.
export const fasonSevkIsi = (s: IsSatiri, g: Pick<FasonGidisGirdisi, 'firmaAd' | 'siparisler' | 'fasonda'>): IsSatiri & FasonEsi => ({
  ...s, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? s.no, ozet: fasonaOzeti(g.fasonda), miktar: s.miktar === null ? null : String(Number(s.miktar)), birim: 'adet',
  nereye: s.nereye ?? fasonFirmasi(g.firmaAd, g.siparisler),
  durum: s.durum === 'Erken' ? s.durum : 'Gidecek', aciklama: fasonSiparisMetni(g.siparisler), fasonda: g.fasonda,
});
// 4638: fason işin gidişi ve dönüşü (fason sipariş satırı) aynı iş emrindeyse tek satırdır. Yalnız görünüm: satırın eylemi gidişin var
// olan eylemidir; gidiş yapılınca dönüş bugünkü satırıyla kalır. İş emri boş ya da eşi olmayan satır değişmez. Satırın emri ve projesi
// gidişinkidir (ikisi aynı iş emrinin emri). 4699: firmada parça varken aynı satırdan dönüş de kabul edilir; hiç parça gitmemişken
// kabul düğmesi yoktur (fasonda bilinmiyorsa dönüş satırı olduğu gibi kalır).
// 4746: fasonDonecek, firmadaki parçanın kendi satırıdır; dönüşü siparişte ya da sevkiyatta satır olarak duruyorsa ikinci satır olmaz.
export interface FasonEsi { isEmriId?: number | null; fasonGidisi?: boolean; fasonda?: number; fasonBekliyor?: boolean; fasonDonecek?: boolean; malzemeId?: number | null; gelis?: readonly IsGelisIzi[] }
export function fasonSatirlariniBirlestir<T extends IsSatiri & FasonEsi>(tumu: readonly T[]): T[] {
  // 4699: erken bırakılmış gidiş hiç üretilmemişken de son çıkış listesindedir; adımın "bekliyor" satırı onun yanında ikinci satır olmaz.
  const gidisli = new Set(tumu.flatMap((s) => (s.fasonGidisi === true && s.fasonBekliyor !== true && s.isEmriId != null ? [s.isEmriId] : [])));
  const donuslu = new Set(tumu.flatMap((s) => (s.fasonDonecek !== true && s.isEmriId != null && (s.anahtar.startsWith('siparis:') || s.anahtar.startsWith('sevk:')) && s.fasonGidisi !== true ? [s.isEmriId] : [])));
  const satirlar = tumu.filter((s) => s.isEmriId == null || ((s.fasonBekliyor !== true || !gidisli.has(s.isEmriId)) && (s.fasonDonecek !== true || !donuslu.has(s.isEmriId))));
  // Risk (D1 bakışı): parçalı gidiş ya da bölünmüş dönüşte (iş emrinde birden çok gidiş ya da dönüş) satırlar olduğu gibi kalır;
  // birleşme yalnız tam bir gidiş ve tam bir dönüş olduğunda, ki hiçbir kalemin eylemi kaybolmasın.
  const donusler = new Map<number, T[]>();
  const gidisler = new Map<number, T[]>();
  const ekle = (m: Map<number, T[]>, id: number, s: T): void => { m.set(id, [...m.get(id) ?? [], s]); };
  const donusMu = (s: T): boolean => s.tur === 'fason' && s.anahtar.startsWith('siparis:');
  for (const s of satirlar) {
    if (s.isEmriId == null) continue;
    if (donusMu(s)) ekle(donusler, s.isEmriId, s);
    else if (s.fasonGidisi === true) ekle(gidisler, s.isEmriId, s);
  }
  const tekEs = (id: number | null | undefined): boolean => id != null && donusler.get(id)?.length === 1 && gidisler.get(id)?.length === 1;
  const l: T[] = [];
  for (const s of satirlar) {
    if (!tekEs(s.isEmriId)) {
      if (s.fasonBekliyor === true) continue;
      const gitmedi = donusMu(s) && s.isEmriId != null && gidisler.get(s.isEmriId)?.some((g) => g.fasonda === 0) === true;
      l.push(gitmedi ? { ...s, durum: 'Önce gönderilir', ton: 'pasif', eylemler: s.eylemler.filter((e) => e.anahtar !== 'kabul-et') } : s);
      continue;
    }
    if (s.fasonGidisi !== true) continue;
    const d = donusler.get(s.isEmriId!)![0]!;
    const fasonda = s.fasonda ?? 0;
    const donus = `${d.aciklama.charAt(0).toLocaleLowerCase('tr')}${d.aciklama.slice(1)}`;
    l.push({
      ...s, anahtar: `fason:${String(s.isEmriId)}`, tur: 'fason', no: d.no, ozet: fasonda > 0 ? fasonaOzeti(fasonda) : 'Fasona gidecek, dönüşü bu satırdan', malzeme: s.malzeme ?? d.malzeme,
      // 4661 D3: gidişte parçanın adı yoksa satır hizmetin adını taşır, işlenen malzeme altında kalır.
      malzemeId: s.malzemeId ?? d.malzemeId ?? null, gelis: [...s.gelis ?? [], ...d.gelis ?? []], islenen: (s.malzeme === null ? d.islenen : s.islenen) ?? null,
      nereye: d.nereden ?? s.nereye, aciklama: `${fasonda > 0 ? `${String(fasonda)} adet fasonda` : 'Önce gönderilir'}; dönüş ${donus}`,
      durum: s.tur === 'fason' ? s.durum : 'Gidecek', ton: s.ton,
      eylemler: fasonda > 0 ? [...s.eylemler, ...d.eylemler] : s.eylemler,
    });
  }
  return l;
}
// Depo işi olan istek: açık ya da stok yok ve yolda teslimi yok; iş kutusunun "teslim bekleyen istek" sayısıyla aynı koşul.
export const istekDepoIsiMi = (i: Pick<MalzemeIstegi, 'durum' | 'yoldaTeslim' | 'yoldaKismi'>): boolean =>
  (i.durum === 'acik' || i.durum === 'stok_yok') && ((i.yoldaTeslim ?? null) === null || (i.yoldaKismi ?? null) !== null);
export function istekIsi(i: MalzemeIstegi): IsSatiri {
  const kismi = i.yoldaKismi ?? null;
  const metin = i.aciklama ?? (i.durum === 'stok_yok' ? 'Açılışta stok istenenden azdı.' : 'Hazırlanıp teslim edilecek.');
  return {
    anahtar: `istek:${i.id}`, tur: 'istek', no: i.no, ozet: i.istasyonAd ? `${i.istasyonAd} istiyor` : 'Malzeme istendi',
    malzeme: i.malzemeAd, miktar: kismi?.kalan ?? i.miktar, birim: null, nereden: 'Depo', nereye: i.istasyonAd,
    aciklama: kismi === null ? metin : `${kismiMetni({ yolda: sadeMiktar(kismi.yolda), kalan: sadeMiktar(kismi.kalan) })}. ${metin}`,
    durum: kismi !== null ? 'Kısmen yolda' : i.durum === 'stok_yok' ? 'Stok yok' : 'Açık', ton: i.durum === 'stok_yok' ? 'uyari' : 'bilgi', zaman: i.acilis,
    eylemler: [{ anahtar: 'teslim-et', kayitId: i.id }],
    etiket: null,
  };
}
export function toplamaIsi(t: ToplamaOzeti): IsSatiri {
  return {
    anahtar: `toplama:${t.id}`, tur: 'transfer', no: t.no, ozet: t.ad,
    malzeme: t.malzemeAd === null ? null : t.malzemeSayisi > 1 ? `${t.malzemeAd} +${t.malzemeSayisi - 1} malzeme` : t.malzemeAd,
    miktar: t.istenen, birim: t.birim, nereden: 'Depo', nereye: null,
    aciklama: `${t.toplanan}/${t.adimSayisi} adım toplandı${t.eksikVar ? '; eksik var' : ''}.`, durum: 'Topluyor', ton: t.eksikVar ? 'uyari' : 'bilgi', zaman: t.acilis,
    eylemler: [{ anahtar: 'incele', kayitId: t.id }],
    etiket: null,
  };
}
export function teslimIsi(t: Teslim): IsSatiri {
  return {
    anahtar: `teslim:${t.id}`, tur: 'teslim', no: t.no, ozet: t.gonderenAd ? `${t.gonderenAd} gönderdi` : 'Teslim geldi',
    malzeme: t.malzemeAd, miktar: t.miktar, birim: null, nereden: t.kaynak.ad ?? t.kaynak.kod, nereye: t.hedef.ad ?? t.hedef.kod,
    aciklama: t.aciklama ?? 'Teslim alınınca stok hedefe geçer.', durum: 'Yolda', ton: 'bilgi', zaman: t.gonderim,
    eylemler: [{ anahtar: 'incele', kayitId: t.id }],
    etiket: null,
  };
}
export function sayimIsi(g: { konumId: number; kod: string; sonSayim: string | null }, gun: number): IsSatiri {
  return {
    anahtar: `sayim:${g.konumId}`, tur: 'sayim', no: g.kod, ozet: 'Sayım zamanı geldi', malzeme: null, miktar: null, birim: null, nereden: g.kod, nereye: null,
    aciklama: g.sonSayim === null ? 'Bu göz hiç sayılmadı.' : `Son sayım ${gun} günden eski.`, durum: 'Bekliyor', ton: g.sonSayim === null ? 'uyari' : 'bilgi',
    zaman: g.sonSayim, eylemler: [{ anahtar: 'say', kayitId: g.konumId }],
    etiket: null,
  };
}
export function sayimFarkiIsi(f: SayimFarkiSatiri): IsSatiri {
  return {
    anahtar: `sayim-farki:${f.id}`, tur: 'sayim', no: f.konumKod, ozet: 'Sayım farkı onay bekliyor', malzeme: f.malzemeAd, miktar: f.fark, birim: null,
    nereden: f.konumKod, nereye: null, aciklama: `Sistem ${sadeMiktar(f.sistemMiktar)}, sayılan ${sadeMiktar(f.sayilanMiktar)}${f.sayanAd ? `; ${f.sayanAd} saydı` : ''}.`,
    durum: 'Onay bekliyor', ton: 'uyari', zaman: f.sayimZamani, eylemler: [{ anahtar: 'incele', kayitId: f.id }],
    etiket: f.partiId === null || f.partiEtiketi === null ? null : { partiId: f.partiId, no: f.partiEtiketi.split(' · ')[0] ?? f.partiEtiketi },
  };
}
export function defterIsi(f: DefterFarki, zaman: string): IsSatiri {
  return {
    anahtar: `defter:${f.malzemeId}:${f.konumId}:${f.partiId ?? 0}:${f.statuId ?? 0}:${f.kaliteDurumu}`, tur: 'uyari', no: f.konumKod ?? '-', ozet: 'Defter farkı',
    malzeme: f.malzemeAd, miktar: null, birim: null, nereden: f.konumKod, nereye: null, aciklama: `Bakiye ${sadeMiktar(f.bakiye)}, hareket defteri ${sadeMiktar(f.defter)}.`,
    durum: 'Fark var', ton: 'hata', zaman, eylemler: [{ anahtar: 'incele', kayitId: f.malzemeId }],
    etiket: f.partiId === null || f.lotNo === null ? null : { partiId: f.partiId, no: f.lotNo },
  };
}
// 4592 (kart a, madde 5): kabul alanındaki kullanılabilir lot (serbest ya da şartlı) lot başına "Rafa yerleştir" işidir. GKK bekleyen,
// kalite kararı bekleyen ve red lot satır olmaz (önce kalite). Kısmi kabulde yalnız serbest ya da şartlı bakiye satırı gelir. Nereye
// göz önerisidir (DEP-34); öneri yoksa boş kalır, göz uydurulmaz.
export interface KabuldekiLot {
  bakiyeId: number; partiId: number | null; lotNo: string | null; malzemeAd: string | null; birim: string | null; miktar: string; konumKod: string;
  kaliteDurumu: KaliteDurumu; konumaGelis: string | null; belgeNo: string | null;
  // 4656: depo zeminine ya da depo istasyonuna teslimle gelen lotun teslim no'su; kabul alanındaki lotta null.
  teslimNo?: string | null;
  // 4685: bakiye tipi "depo" olan istasyonun konumunda duruyor.
  depoIstasyonunda?: boolean;
  // 4682: rafa konmadan üretime de verilebilir (uretimeVerilirMi).
  uretimeVerilir?: boolean;
}
export interface RafaGkkOzeti { gkkNo: string | null; kabulMiktar: string | null; hataliMiktar: string | null; karar: 'kabul' | 'sartli_kabul' | 'red' | null }
export const RAFA_ISI_OZETI = 'Rafa yerleştir';
// 4682 b: mal kabulde seçilen hedef raf önerinin önüne geçer; depocu pencerede değiştirebilir.
export function rafaYerlestirIsi(l: KabuldekiLot, gkk: RafaGkkOzeti | null, oneriKod: string | null, hedefKod: string | null = null): IsSatiri {
  const sartli = l.kaliteDurumu === 'sartli';
  const hatali = gkk?.hataliMiktar !== null && gkk?.hataliMiktar !== undefined && binde(gkk.hataliMiktar) > 0n ? `, ${sadeMiktar(gkk.hataliMiktar)} hatalı` : '';
  const kontrol = l.teslimNo != null ? `${l.teslimNo} ile depoya teslim edildi.` : l.depoIstasyonunda === true ? 'Depo istasyonunda duruyor.' : gkk === null ? 'GKK kaydı yok.'
    : `${gkk.gkkNo ?? 'GKK'}: ${gkk.kabulMiktar === null ? 'kabul' : `${sadeMiktar(gkk.kabulMiktar)} kabul`}${hatali}${gkk.karar === 'sartli_kabul' ? ' (şartlı kabul)' : ''}.`;
  return {
    anahtar: `rafa:${l.bakiyeId}`, tur: 'mal_kabul', no: l.lotNo ?? l.belgeNo ?? `Bakiye ${l.bakiyeId}`, ozet: RAFA_ISI_OZETI,
    malzeme: l.malzemeAd, miktar: l.miktar, birim: l.birim, nereden: l.konumKod, nereye: hedefKod ?? oneriKod,
    aciklama: `${kontrol}${sartli ? ' Şartlı lot rafta da şartlı kalır.' : ''}${hedefKod !== null ? ' Hedef raf mal kabulde seçildi.' : oneriKod === null ? ' Göz önerisi yok; gözü seçin.' : ''}`,
    durum: sartli ? 'Şartlı' : 'Rafa yerleşecek', ton: sartli ? 'uyari' : 'bilgi', zaman: l.konumaGelis,
    eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: l.bakiyeId }, ...(l.uretimeVerilir === true ? [{ anahtar: 'uretime-ver' as const, kayitId: l.bakiyeId }] : [])],
    // 4600: kabuldeki lotun etiketi (kabulde basılmamışsa ya da yıprandıysa buradan yeniden basılır).
    etiket: l.partiId === null || l.lotNo === null ? null : { partiId: l.partiId, no: l.lotNo },
  };
}
// Rafa yerleştirmenin hedefi depoda kalıcı yerdir; kabul, fason, istasyon, yolda, karantina, hurda ve sevkiyat hedef olmaz.
export const RAFA_HEDEF_TURLERI = ['raf_gozu', 'depo_zemini', 'palet', 'oda', 'cam_oda', 'bolge'] as const satisfies readonly KonumTuru[];
export const rafaHedefOlurMu = (tur: KonumTuru): boolean => (RAFA_HEDEF_TURLERI as readonly KonumTuru[]).includes(tur);
export const HEDEF_RAF_YALNIZ_GKK = 'Hedef raf yalnız giriş kalite kontrolüne giden kalemde seçilir; bu kalemde yeri Konum alanından seçin.';
export const RAFA_KABULDE_DEGIL = 'Bu lot artık kabul alanında, depo zemininde ya da depo istasyonunda değil; listeyi yenileyin.';
export const RAFA_KALITE_BEKLIYOR = 'Lot kalite kararı bekliyor (GKK ya da karar); karardan sonra rafa yerleşir.';
export const RAFA_RED = 'Reddedilen lot rafa yerleşmez; iade ya da karantina akışından çıkar.';
export const RAFA_HEDEF_GECERSIZ = 'Hedef depoda kalıcı bir yer olmalı (raf gözü, depo zemini, palet, oda ya da bölge).';
// 4685: deponun kendi istasyonu (tipi "depo") da kaynaktır; üretim istasyonundaki parça rafa buradan yerleşmez, önce depoya teslim edilir.
export function rafaKaynakEngeli(konumTur: KonumTuru, kalite: KaliteDurumu, depoIstasyonu: boolean): string | null {
  // 4656: depo zeminine teslimle gelen malzeme de rafa buradan yerleşir.
  if (konumTur !== 'kabul' && konumTur !== 'depo_zemini' && !(konumTur === 'istasyon' && depoIstasyonu)) return RAFA_KABULDE_DEGIL;
  if (kalite === 'red') return RAFA_RED;
  if (kalite === 'karar_bekliyor') return RAFA_KALITE_BEKLIYOR;
  return null;
}
// 4682 (kullanıcı 22.12): GKK'dan geçen lot rafa konmadan üretime de verilebilir. Teslim penceresi yalnız serbest ve statüsüz stoğu
// verir; bu yüzden şartlı ve statülü lotta yol kapalıdır.
export const uretimeVerilirMi = (konumTur: KonumTuru, kalite: KaliteDurumu, statuId: number | null): boolean => konumTur === 'kabul' && kalite === 'serbest' && statuId === null;
export const URETIME_VERILMEZ = 'Bu lot doğrudan üretime verilemez: kabul alanında, serbest ve statüsüz olmalı. Listeyi yenileyin.';
export interface UretimeVerAdayi {
  emirId: number; oncelik: number; teslim: string | null; istasyonAd: string | null;
  eksik: bigint; ayrilan: bigint;
  // Emrin serbest stoktan kullanabileceği (başka açık emirlere ayrılan düşülmüş), açık isteğinin miktarı ve isteğin yoldaki teslimi.
  hak: bigint; istenen: bigint | null; yoldaTeslimNo: string | null;
}
// Bu lottan verilebilecek ve seçilemiyorsa nedeni. Sıra: verilebilenler önce; aralarında malzemesi ayrılmış emir, sonra öncelik (1 acil),
// termin (boş en sonda), açılış; bekleyen emirlerin rezerve sırasıyla aynı.
export function uretimeVerSirala<T extends UretimeVerAdayi>(adaylar: readonly T[], lotMiktari: bigint): (T & { verilebilecek: bigint; engel: string | null })[] {
  return adaylar.map((a) => {
    const ust = [lotMiktari, a.hak, a.istenen ?? a.eksik, a.eksik].reduce((x, y) => (y < x ? y : x));
    const verilebilecek = ust > 0n ? ust : 0n;
    const engel = a.istasyonAd === null ? 'Adımın istasyonu yok ya da adım fasonda; buradan verilmez.'
      : a.yoldaTeslimNo !== null ? `${a.yoldaTeslimNo} yolda; istasyon alınca kalanı verilir.`
        : verilebilecek === 0n ? 'Stok başka emirlere ayrılmış.' : null;
    return { ...a, verilebilecek, engel };
  }).sort((a, b) => Number(a.engel !== null) - Number(b.engel !== null) || Number(b.ayrilan > 0n) - Number(a.ayrilan > 0n) || a.oncelik - b.oncelik
    || (a.teslim ?? '9999-12-31').localeCompare(b.teslim ?? '9999-12-31') || a.emirId - b.emirId);
}
// Kullanılabilir miktar bakiye eksi yoldaki teslime ayrılandır; fazlası istenirse eksiye düşmez, reddedilir (iki depocu aynı satırda).
export function rafaMiktarEngeli(kullanilabilir: bigint, miktar: bigint): string | null {
  if (miktar <= 0n) return 'Miktar sıfırdan büyük olmalı.';
  if (kullanilabilir <= 0n) return RAFA_KABULDE_DEGIL;
  return miktar > kullanilabilir ? `Bu yerde bu lottan ${bindenMetin(kullanilabilir)} var; fazlası yerleştirilmez.` : null;
}
// 4685 (Risk K1): taşınan miktar kaynaktaki emirlerin netine bölünür (netler en eskiden); pay kalanı aşmaz, eksi net sıfırdır, artan
// emirsizdir. Hareket emri taşımazsa parça rafta sahipsiz kalır ve emrin istasyondaki neti hiç kapanmaz.
export function emirlereBol(miktar: bigint, netler: readonly { uretimEmriId: number; net: bigint }[]): { uretimEmriId: number | null; miktar: bigint }[] {
  const paylar: { uretimEmriId: number | null; miktar: bigint }[] = [];
  let kalan = miktar;
  for (const n of netler) {
    const pay = n.net < kalan ? n.net : kalan;
    if (pay <= 0n) continue;
    paylar.push({ uretimEmriId: n.uretimEmriId, miktar: pay });
    kalan -= pay;
  }
  return kalan > 0n ? [...paylar, { uretimEmriId: null, miktar: kalan }] : paylar;
}
// 4685: Nereden listesinde adım statüsündeki parçanın depodaki yeri görünür ama seçilmez: malzeme isteği statü taşımaz, depo ham malzeme gönderir.
export const DEPODAKI_ADIM_PARCASI = 'Depoda; depocu teslimle gönderir';
// 4746: depoda duran, sıradaki adımını bekleyen emir parçası (fasondan dönen, rafa konan). Depodaki yerler rafın yerleri, kabul alanı,
// karantina ve serbest ara alandır; deponun kendi istasyonu ayrıca verilir.
const PARCANIN_DEPO_YERLERI: readonly KonumTuru[] = [...RAFA_HEDEF_TURLERI, 'kabul', 'karantina', 'ara_alan'];
export const parcaDepodaMi = (konumTur: KonumTuru, depoIstasyonunda: boolean): boolean => PARCANIN_DEPO_YERLERI.includes(konumTur) || (konumTur === 'istasyon' && depoIstasyonunda);
export interface ParcaAdimi {
  isEmriId: number; opNo: number; ad: string; istasyonId: number | null; acik: boolean;
  // Adımın önceki adımdan aldığı parçalar ve bir adet için stoktaki miktarı (binde).
  girdiler: readonly { malzemeId: number; statuId: number | null; birAdet: bigint }[];
  // Fason adımda: gidecek ve gidişi yazılıp depodan çıkmamış adet; istasyon adımında null.
  fasonaAyrilan: number | null;
}
export interface DepodakiParca { malzemeId: number; statuId: number | null; kalite: KaliteDurumu; konumTur: KonumTuru; istasyonId: number | null; miktar: bigint; yolda: bigint }
// Emrin depodaki parçalarının sıradaki istasyon adımı ve gönderilebilecek payı. Fasona gidecek parça burada iş olmaz ("Fasona gönder"
// satırıdır). Fason parçanın statüsünü değiştirmediyse dönen ile gidecek aynı görünür: gidecek kadarı ayrılır, artan sıradaki adımındır;
// kabul alanındaki parça dönen sayılır, ayrılan önce öteki yerlerden düşer. Zaten adımın istasyonunda duran parça iş değildir.
export function parcaHedefleri<P extends DepodakiParca, A extends ParcaAdimi>(parcalar: readonly P[], adimlar: readonly A[]): { parca: P; adim: A; birAdet: bigint; pay: bigint }[] {
  const anahtar = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}:${String(x.statuId)}`;
  const gruplar = new Map<string, P[]>();
  for (const p of parcalar) {
    if (p.kalite !== 'serbest' && p.kalite !== 'sartli') continue;
    gruplar.set(anahtar(p), [...(gruplar.get(anahtar(p)) ?? []), p]);
  }
  const sonuc: { parca: P; adim: A; birAdet: bigint; pay: bigint }[] = [];
  for (const [k, l] of gruplar) {
    let ayrilan = 0n;
    let hedef: { adim: A; birAdet: bigint } | null = null;
    // İstasyonu olmayan adım (fason dönüşünün giriş kalite kontrolü) yalnız ardından aynı parçayı alan istasyon adımı yoksa hedeftir.
    for (const adim of adimlar) {
      const girdi = adim.acik ? adim.girdiler.find((g) => anahtar(g) === k) : undefined;
      if (girdi === undefined) continue;
      if (adim.fasonaAyrilan === null) {
        if (hedef === null || adim.istasyonId !== null) hedef = { adim, birAdet: girdi.birAdet };
        if (adim.istasyonId !== null) break;
        continue;
      }
      hedef = null;
      ayrilan += BigInt(Math.max(0, adim.fasonaAyrilan)) * girdi.birAdet;
    }
    if (hedef === null) continue;
    for (const parca of [...l].sort((a, b) => Number(a.konumTur === 'kabul') - Number(b.konumTur === 'kabul'))) {
      const serbest = parca.miktar - parca.yolda;
      if (serbest <= 0n) continue;
      const dusen = serbest < ayrilan ? serbest : ayrilan;
      ayrilan -= dusen;
      if (serbest > dusen && !(parca.istasyonId !== null && parca.istasyonId === hedef.adim.istasyonId)) sonuc.push({ parca, ...hedef, pay: serbest - dusen });
    }
  }
  return sonuc;
}
// Kalite kararını bekleyen parçanın karardan sonraki adımı (yalnız gösterim); son adımdan çıkan parçada null.
export function karardanSonrakiAdim<A extends ParcaAdimi>(parca: { malzemeId: number; statuId: number | null }, adimlar: readonly A[]): A | null {
  const uyan = adimlar.filter((a) => a.acik && a.fasonaAyrilan === null && a.girdiler.some((g) => g.malzemeId === parca.malzemeId && g.statuId === parca.statuId));
  return uyan.find((a) => a.istasyonId !== null) ?? uyan[0] ?? null;
}
export interface ParcaIsiGirdisi {
  emirId: number; emirNo: string; bakiyeId: number; malzemeAd: string | null; adet: string; yolda: string | null; yer: string; partiId: number | null; lotNo: string | null;
  kalite: KaliteDurumu; konumaGelis: string | null; opNo: number | null; adimAd: string | null; istasyonAd: string | null;
  // Parça bu yerden rafa da kalkabilir (rafaKaynakEngeli yok): satırda ikinci düğme olur, ayrı "Rafa yerleştir" satırı açılmaz.
  rafaKalkar: boolean;
}
export const PARCA_ISTASYONU_YOK = 'Adımın istasyonu seçilmemiş; planlama istasyonu seçince gönderilir.';
export function parcaIsi(p: ParcaIsiGirdisi): IsSatiri {
  const kararda = p.kalite === 'karar_bekliyor';
  const adim = p.opNo === null ? null : `OP ${String(p.opNo)}${p.adimAd === null ? '' : ` ${p.adimAd}`}`;
  const gider = !kararda && p.istasyonAd !== null;
  return {
    anahtar: `parca:${String(p.bakiyeId)}:${String(p.emirId)}`, tur: 'transfer', no: p.emirNo,
    ozet: kararda ? 'Parça kalite kararı bekliyor' : 'Parça sıradaki adıma verilecek', malzeme: p.malzemeAd, miktar: p.adet, birim: 'adet', nereden: p.yer, nereye: p.istasyonAd,
    aciklama: [
      adim === null ? 'Rotanın son adımı bitti.' : `Sıradaki adım ${adim}.`,
      ...(kararda ? ['Karardan sonra hazırlanır.'] : p.istasyonAd === null ? [PARCA_ISTASYONU_YOK] : []),
      ...(p.yolda === null ? [] : [`${p.yolda.replace('.', ',')} adet yolda.`]),
      ...(p.kalite === 'sartli' ? ['Şartlı parça, istasyonda da şartlı kalır.'] : []),
    ].join(' '),
    durum: kararda ? 'Kararda' : gider ? 'Hazırlanacak' : 'İstasyon bekliyor', ton: gider ? 'bilgi' : 'pasif', zaman: p.konumaGelis,
    eylemler: kararda ? [] : [
      ...(gider ? [{ anahtar: 'parca-hazirla' as const, kayitId: p.bakiyeId }] : []), ...(p.rafaKalkar ? [{ anahtar: 'rafa-yerlestir' as const, kayitId: p.bakiyeId }] : []),
    ],
    etiket: p.partiId === null || p.lotNo === null ? null : { partiId: p.partiId, no: p.lotNo }, lotKalite: p.kalite,
  };
}
export const PARCA_ARTIK_YOK = 'Bu parça artık bu yerde bu emrin sıradaki adımını beklemiyor; listeyi yenileyin.';
export function parcaHazirlaEngeli(aday: { istasyonId: number | null; adet: bigint } | undefined, istenen: bigint): string | null {
  if (aday === undefined) return PARCA_ARTIK_YOK;
  if (aday.istasyonId === null) return PARCA_ISTASYONU_YOK;
  return istenen > aday.adet ? `Emrin burada gönderilebilecek ${bindenMetin(aday.adet)} adedi var; fazlası gönderilmez.` : null;
}
// Emrin payı kaç parça: stoktaki miktar yukarı yuvarlandığı için (kg, metre) en yakın tam adet; bir adetten azsa olduğu gibi.
export function payAdedi(pay: bigint, birAdet: bigint): bigint {
  const adet = (pay * 1000n + birAdet / 2n) / birAdet;
  const tam = ((adet + 500n) / 1000n) * 1000n;
  return tam === 0n ? adet : tam;
}
// İstenen adedin stoktaki miktarı; tamamı isteniyorsa payın kendisi (yuvarlama artığı yerde kalmaz), hiçbir durumda payı aşmaz.
export function adedinMiktari(istenen: bigint, aday: { adet: bigint; pay: bigint; birAdet: bigint }): bigint {
  const miktar = (istenen * aday.birAdet) / 1000n;
  return istenen === aday.adet || miktar > aday.pay ? aday.pay : miktar;
}
// Aynı yerdeki lotun "Rafa yerleştir" satırı, tamamı düğmeli parça satırlarındaysa düşer (düğmesi o satırlardadır); artan varsa kalır.
export function rafaSatirlariniSadelestir<T extends Pick<IsSatiri, 'anahtar' | 'miktar'> & { parcaMiktari?: bigint }>(l: readonly T[]): T[] {
  const parcada = new Map<string, bigint>();
  for (const s of l) {
    if (s.parcaMiktari === undefined) continue;
    const rafa = `rafa:${s.anahtar.split(':')[1]!}`;
    parcada.set(rafa, (parcada.get(rafa) ?? 0n) + s.parcaMiktari);
  }
  return l.filter((s) => !parcada.has(s.anahtar) || s.miktar === null || parcada.get(s.anahtar)! < binde(s.miktar));
}
// Bugünkü iş kutusunun sayıları: tek tek kaydı başka listede olan uyarılar özet satırı olur (sayı 0 ise satır yok).
export function panoIsleri(k: Pick<IsKutusuCevabi, 'eksiBakiye' | 'kritik' | 'logoFarki' | 'logoHatasi' | 'fasondaEksik'>): IsSatiri[] {
  const ozet = (anahtar: string, tur: IsTuru, sayi: number, ozetMetni: string, aciklama: string, ton: IsSatiri['ton'], eylemler: IsSatiri['eylemler']): IsSatiri[] =>
    sayi > 0 ? [{ anahtar: `pano:${anahtar}`, tur, no: String(sayi), ozet: ozetMetni, malzeme: null, miktar: null, birim: null, nereden: null, nereye: null, aciklama, durum: 'Bekliyor', ton, zaman: null, eylemler, etiket: null }] : [];
  return [
    ...ozet('fasonda-eksik', 'fason', k.fasondaEksik, `${k.fasondaEksik} kapanmış emrin parçası fasonda`, 'Gönderilen, dönen ve hurda tutmuyor.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('eksi', 'uyari', k.eksiBakiye, `${k.eksiBakiye} malzeme eksi bakiyede`, 'Defterde eksiye düşen bakiye; sayım ya da düzeltme gerekir.', 'hata', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('kritik', 'uyari', k.kritik, `${k.kritik} malzeme kritik seviyede`, 'Stok kritik seviyenin altında.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('logo-farki', 'uyari', k.logoFarki, `${k.logoFarki} mal kabulde Logo farkı`, 'Logo ile kabul miktarı tutmuyor.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('logo-hatasi', 'uyari', k.logoHatasi, `${k.logoHatasi} fiş Logo'ya gidemedi`, 'Logo gönderimi hata verdi.', 'hata', [{ anahtar: 'incele', kayitId: null }]),
  ];
}
// 5136: işi depoya düşüren kaydın yeri. Sipariş satırı, sevk kalemi, fason adım (öncülünün üretimi ya da kendi gidişi), emir (son adımının
// üretimi) ve bakiye (oraya getiren hareket); adı kaynağında bilinen işte adın kendisi.
export type IsGelisIzi = { tur: 'siparis' | 'sevk' | 'fasona' | 'fasonda' | 'emir' | 'bakiye'; id: number; emirId?: number } | { tur: 'ad'; ad: string | null };
export interface IsGelisi { zaman: string | null; kimden: string | null }
// Anı kaynağında belli olan satırın kişisi yalnız o kaynağındır; an bilinmiyorsa an ve kişi aynı kayıttan gelir, iki kayıt karışmaz.
export function gelisSec(zaman: string | null, adaylar: readonly IsGelisi[]): IsGelisi {
  if (zaman !== null) return { zaman, kimden: adaylar[0]?.kimden ?? null };
  return adaylar.find((a) => a.zaman !== null) ?? { zaman: null, kimden: adaylar.find((a) => a.kimden !== null)?.kimden ?? null };
}
// Sayım işi gözün sayım süresi dolduğunda düşer; hiç sayılmamış gözde an yoktur.
export const sayimDustu = (sonSayim: string | null, gun: number): string | null => (sonSayim === null ? null : new Date(Date.parse(sonSayim) + gun * 86_400_000).toISOString());
// Kaynak başına en çok bu kadar satır gösterilir; çip sayısı kaynağın bütün satırlarını sayar.
export const IS_KAYNAK_SINIRI = 200;
// 5136 (kullanıcı): son gelen en üstte; anı olmayan sonda, türlerin sırasıyla.
const sonGelenOnce = (a: IsSatiri, b: IsSatiri): number => (a.zaman === null ? 1 : 0) - (b.zaman === null ? 1 : 0)
  || (a.zaman !== null && b.zaman !== null ? Date.parse(b.zaman) - Date.parse(a.zaman) : 0) || IS_TURLERI.indexOf(a.tur) - IS_TURLERI.indexOf(b.tur);
export function isleriBirlestir(parcalar: readonly { satirlar: readonly IsSatiri[] }[], okunamayanlar: readonly IsTuru[], islemler: readonly string[]): IslerCevabi {
  const sayilar = bosIsler().sayilar;
  const satirlar: IsSatiri[] = [];
  for (const p of parcalar) {
    for (const s of p.satirlar) sayilar[s.tur] += 1;
    // Sınırdan önce sıralanır: sınır aşılırsa düşen, en eski iştir.
    satirlar.push(...[...p.satirlar].sort(sonGelenOnce).slice(0, IS_KAYNAK_SINIRI).map((s) => isEylemleriniSuz(s, islemler)));
  }
  // Fazla satırları bekleyen iş değil düzeltilecek kayıttır: hepsinin altında durur. Ötekilerde son gelen üsttedir.
  satirlar.sort((a, b) => Number(a.tur === 'fazla') - Number(b.tur === 'fazla') || sonGelenOnce(a, b));
  return { satirlar, sayilar, okunamayanlar: IS_TURLERI.filter((t) => okunamayanlar.includes(t)) };
}

// ---- 4500: üretim akışından düzeltme -----------------------------------------------------------------------------------------------
// Satırda açılabilen düzeltmeler ve düzeltilemeyen satırın nedeni. Taşıma (alınmış teslimin taşıması dahil): Nereye, Nereden, Miktar,
// Geri al; üretime sarf: Nereden, Miktar, Geri al; yoldaki teslim: Hedefi düzelt, Geri çek. Öteki hareketler akıştan düzeltilmez.
export const AKIS_DUZELT_GERI_ALMA = 'Geri alma hareketi düzeltilmez.';
export const AKIS_DUZELT_GERI_ALINDI = 'Bu hareket geri alındı; düzeltilmez.';
export const AKIS_DUZELT_MAL_KABUL = 'Mal kabul hareketi tek başına düzeltilmez; mal kabul belgesini düzeltin.';
export const AKIS_DUZELT_KALITE = 'Kalite kararı hareketi akıştan düzeltilmez; Kalite Merkezi kararını değiştirin.';
export const AKIS_DUZELT_SEVK = 'Sevk çıkışı akıştan düzeltilmez; sevkiyattan düzeltin.';
export const AKIS_DUZELT_SAYIM = 'Sayım düzeltmesi akıştan düzeltilmez; yeni sayım girin.';
export const AKIS_DUZELT_URETIM_GIRISI = 'Üretim girişi sayım satırından düzeltilir (Düzelt).';
export const AKIS_DUZELT_EKSI = 'Bu hareketi eksi kapatma yazdı, geri alınmaz ve düzeltilmez; sayım yanlışsa sayım satırını düzeltin.';
export const AKIS_DUZELT_STATU = 'Statü değişimi akıştan düzeltilmez.';
export const AKIS_DUZELT_TUR = 'Bu hareket akıştan düzeltilmez; Stok Merkezi\'nden geri alın.';
export type AkisDuzeltEylemi = 'nereye' | 'nereden' | 'miktar' | 'geri_al' | 'geri_cek';
export interface AkisDuzeltGirdisi {
  hareketId: number | null; teslimId: number | null; teslimDurumu: string | null;
  // Hareketin kendisi: tür (giris, cikis, transfer, sayim_*, geri_alma), neden ve izler.
  hareketTuru: string | null; cikisNedeni: string | null; girisKaynagi: string | null; statuDegisti: boolean;
  geriAlindi: boolean; malKabulSatiriMi: boolean; kaliteKarari: boolean; eksiKapanisi: boolean;
}
export interface AkisDuzeltBilgisi { tur: 'hareket' | 'teslim'; id: number; eylemler: AkisDuzeltEylemi[]; engel: string | null }
const TASIMA_EYLEMLERI: AkisDuzeltEylemi[] = ['nereye', 'nereden', 'miktar', 'geri_al'];
const SARF_EYLEMLERI: AkisDuzeltEylemi[] = ['nereden', 'miktar', 'geri_al'];
export function akisDuzeltBilgisi(g: AkisDuzeltGirdisi): AkisDuzeltBilgisi | null {
  if (g.teslimId !== null && g.teslimDurumu === 'yolda') return { tur: 'teslim', id: g.teslimId, eylemler: ['nereye', 'geri_cek'], engel: null };
  if (g.hareketId === null) return null;
  const h = (eylemler: AkisDuzeltEylemi[], engel: string | null): AkisDuzeltBilgisi => ({ tur: 'hareket', id: g.hareketId!, eylemler, engel });
  if (g.hareketTuru === 'geri_alma') return h([], AKIS_DUZELT_GERI_ALMA);
  if (g.geriAlindi) return h([], AKIS_DUZELT_GERI_ALINDI);
  if (g.malKabulSatiriMi) return h([], AKIS_DUZELT_MAL_KABUL);
  if (g.kaliteKarari) return h([], AKIS_DUZELT_KALITE);
  if (g.hareketTuru === 'sayim_fazla' || g.hareketTuru === 'sayim_eksik') return h([], AKIS_DUZELT_SAYIM);
  if (g.eksiKapanisi) return h([], AKIS_DUZELT_EKSI);
  if (g.hareketTuru === 'transfer') return g.statuDegisti ? h([], AKIS_DUZELT_STATU) : h(TASIMA_EYLEMLERI, null);
  if (g.hareketTuru === 'cikis') {
    if (g.cikisNedeni === 'uretime_sarf') return h(SARF_EYLEMLERI, null);
    return h([], g.cikisNedeni === 'sevk' ? AKIS_DUZELT_SEVK : AKIS_DUZELT_TUR);
  }
  if (g.hareketTuru === 'giris' && g.girisKaynagi === 'uretim') return h([], AKIS_DUZELT_URETIM_GIRISI);
  return h([], AKIS_DUZELT_TUR);
}

// 4596 Logo farkı (M9: yalnız sayım onaylayan görür). Anahtar CORE stok kodudur: Logo satırı eşlemesi varsa eşlenen koda, yoksa kendi koduna
// bağlanır. Sayılan = oturumun stoktaki ve kart onayı bekleyen paletleri (iptal hariç). Okunamayan miktar satırı farksız bırakır.
export type AcilisFarkDurumu = 'esit' | 'fark' | 'sayilmadi' | 'logoda-yok';
export interface AcilisFarkSatiri {
  malzemeId: number | null; kod: string; ad: string | null; birim: string | null;
  logo: string | null; sayilan: string | null; fark: string | null; durum: AcilisFarkDurumu;
}
const bindeOlabilir = (m: string): bigint | null => { try { return binde(m); } catch { return null; } };
export function acilisLogoFarki(
  sayilanlar: readonly { malzemeId: number; kod: string; ad: string | null; birim: string | null; miktar: string }[],
  logo: readonly { logoKodu: string; ad: string | null; stokKodu: string | null; miktar: string }[],
): AcilisFarkSatiri[] {
  const logoKodla = new Map<string, { ad: string | null; toplam: bigint | null; metin: string }>();
  for (const l of logo) {
    const kod = (l.stokKodu ?? l.logoKodu).trim().toUpperCase();
    const v = bindeOlabilir(l.miktar);
    const o = logoKodla.get(kod);
    if (o) { o.toplam = o.toplam === null || v === null ? null : o.toplam + v; o.metin = o.toplam === null ? l.miktar : bindenMetin(o.toplam); }
    else logoKodla.set(kod, { ad: l.ad, toplam: v, metin: v === null ? l.miktar : bindenMetin(v) });
  }
  const satirlar: AcilisFarkSatiri[] = [];
  for (const x of sayilanlar) {
    const kod = x.kod.trim().toUpperCase();
    const l = logoKodla.get(kod);
    logoKodla.delete(kod);
    const sayilan = binde(x.miktar);
    const temel = { malzemeId: x.malzemeId, kod: x.kod, ad: x.ad, birim: x.birim, sayilan: bindenMetin(sayilan) };
    if (!l) { satirlar.push({ ...temel, logo: null, fark: null, durum: 'logoda-yok' }); continue; }
    const fark = l.toplam === null ? null : sayilan - l.toplam;
    satirlar.push({ ...temel, logo: l.metin, fark: fark === null ? null : bindenMetin(fark), durum: fark === 0n ? 'esit' : 'fark' });
  }
  for (const [kod, l] of logoKodla) satirlar.push({ malzemeId: null, kod, ad: l.ad, birim: null, logo: l.metin, sayilan: null, fark: null, durum: 'sayilmadi' });
  const sira: Record<AcilisFarkDurumu, number> = { sayilmadi: 0, fark: 1, 'logoda-yok': 2, esit: 3 };
  return satirlar.sort((a, b) => sira[a.durum] - sira[b.durum] || a.kod.localeCompare(b.kod, 'tr'));
}

// 4596 D5 (Risk R-1): bitirde açılış görüntüsündeki eski bakiye anahtar başına min(şimdiki, açılıştaki) kadar sıfırlanır; açılıştan sonra giren
// (ve sayılan paletler, kendi yeni lotlarıyla) korunur. Eksi ya da sıfır olan anahtar dokunulmaz. Akıştaki gözde, emre ayrılmış (statülü), kalitede bekleyen
// ya da serbest stoğu emre ayrılmış/ayırma isteği olan kartın satırı sıfırlanmaz: ayrılan ve karar bekleyen stok kaybolurdu (Uyarıyla geç).
// Akıştaki gözdeki stok (makinede, fasonda, yolda, kişide, sevkte) depo sayımında sayılmaz; sıfırlanırsa üretimdeki malzeme kaybolurdu.
export const ACILIS_SAYIM_DISI_KONUMLAR: readonly KonumTuru[] = ['istasyon', 'uretim_cikisi', 'fason', 'yolda', 'kisi', 'sevkiyat', 'hurda', ...TAKIM_YERI_TURLERI];
// 4614: tek göz sayım yeri olmayan konumlar: akıştakiler ve başlangıç stoğu almayan karantina (sayılan palet oraya yazılamaz).
export const ACILIS_YERI_OLMAYAN_KONUMLAR: readonly KonumTuru[] = [...ACILIS_SAYIM_DISI_KONUMLAR, 'karantina'];
export type AcilisSifirEngeli = 'akista' | 'statude' | 'kalite' | 'ayrilmis';
export interface AcilisGoruntuAnahtari {
  malzemeId: number; konumId: number; konumTuru: KonumTuru; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; acilis: string; simdiki: string;
}
export function acilisSifirlamasi(a: AcilisGoruntuAnahtari, kartAyrilmis: boolean): { sifirlanacak: string; engel: AcilisSifirEngeli | null } {
  const acilis = binde(a.acilis);
  const simdiki = binde(a.simdiki);
  const miktar = acilis > 0n && simdiki > 0n ? (acilis < simdiki ? acilis : simdiki) : 0n;
  if (miktar === 0n) return { sifirlanacak: '0', engel: null };
  const engel = ACILIS_SAYIM_DISI_KONUMLAR.includes(a.konumTuru) ? 'akista'
    : a.statuId !== null ? 'statude' : a.kaliteDurumu !== 'serbest' ? 'kalite' : kartAyrilmis ? 'ayrilmis' : null;
  return { sifirlanacak: bindenMetin(miktar), engel };
}

// 4596 M7 (Risk plan tur 3): sayımdan gelen onay bekleyen kart var olan aktif kartla birleştirilir. Birim aynıysa miktar aynen geçer; farklıysa
// hedef kartın alış birimi taslak kartın birimiyse (hedefin stok birimine) katsayıyla çevrilir. Dönüşüm yoksa birleştirme durur: miktarı
// yanlış birimle stoğa yazmaktansa paletler iptal edilip hedef kartla yeniden sayılır. Logo'dan gelen kart birleştirilmez (Logo kaydı pasife
// alınmak zorunda kalırdı); stoğa yazılmış paleti olan kart da (taslak kartın stoğu olmaz, olduysa kart onaydan geri dönmüştür).
export interface AcilisBirlestirmeKarti { id: number; kod: string; birim: string | null; onayDurumu: string; logoda: boolean }
export function acilisBirlestirmesi(a: {
  taslak: AcilisBirlestirmeKarti | null; hedef: AcilisBirlestirmeKarti | null; yazilmisPalet: number;
  donusum: { stokBirimi: string | null; alisBirimi: string; katsayi: string } | null;
}): { engel: string } | { carpan: string } {
  const { taslak, hedef } = a;
  if (taslak === null || (taslak.onayDurumu !== 'taslak' && taslak.onayDurumu !== 'onayda')) return { engel: 'Kart artık onay beklemiyor; birleştirilmez.' };
  if (hedef === null || hedef.id === taslak.id) return { engel: 'Birleştirilecek başka bir kart seçin.' };
  if (hedef.onayDurumu !== 'aktif') return { engel: `${hedef.kod} aktif değil; yalnız aktif kartla birleştirilir.` };
  if (taslak.logoda) return { engel: 'Logo\'dan gelen kart birleştirilmez; kartı Malzemeler\'de onaylayın ya da Logo eşlemesini orada düzeltin.' };
  if (a.yazilmisPalet > 0) return { engel: 'Kartın stoğa yazılmış paleti var; birleştirilmez.' };
  const tb = (taslak.birim ?? '').trim();
  const hb = (hedef.birim ?? '').trim();
  if (tb === hb) return { carpan: '1' };
  const d = a.donusum;
  if (d !== null && d.alisBirimi.trim() === tb && (d.stokBirimi ?? '').trim() === hb && Number(d.katsayi) > 0) return { carpan: d.katsayi };
  return { engel: `Birimler farklı (${tb || 'birimsiz'}, ${hb || 'birimsiz'}) ve ${hedef.kod} kartında bu birimden dönüşüm yok; paletleri iptal edip ${hedef.kod} ile yeniden sayın.` };
}

// 4596 M8 (Risk plan tur 3-4): tekrar sayım. İstek açık oturumda, iptal edilmemiş palette; sayan ilk sayan olamaz (kör ikinci göz). Kararda fark
// = seçilen - satırın o ana kadarki miktarı (ilk sayım + önceki tekrar kararları); stoğa yazılmış palette fark o lota hareketle yazılır,
// bekleyen palette yalnız satırın miktarı değişir.
export const ACILIS_TEKRAR_ILK_SAYAN = 'Paleti ilk sayan tekrar sayamaz; başka biri saymalı.';
export function acilisTekrarIstekEngeli(a: { oturumAcik: boolean; satirDurumu: string }): string | null {
  if (!a.oturumAcik) return 'Bu açılış sayımı bitti; tekrar sayım istenmez.';
  if (a.satirDurumu === 'iptal') return 'İptal edilen palet tekrar sayılmaz.';
  return null;
}
export function acilisTekrarSayimEngeli(a: { oturumAcik: boolean; gorevDurumu: string; sayanId: number; ilkSayanId: number; miktar: string }): string | null {
  if (!a.oturumAcik) return 'Bu açılış sayımı bitti; tekrar sayım yazılmaz.';
  if (a.gorevDurumu !== 'bekliyor') return 'Bu palet tekrar sayıldı ya da görev kapandı.';
  if (a.sayanId === a.ilkSayanId) return ACILIS_TEKRAR_ILK_SAYAN;
  if (binde(a.miktar) <= 0n) return 'Miktar sıfırdan büyük olmalı; palet yoksa onaylayan paleti iptal eder.';
  return null;
}
export function acilisTekrarKarari(a: { secim: 'ilk' | 'ikinci'; taban: string; ikinci: string }): { secilen: string; fark: bigint } {
  const secilen = a.secim === 'ilk' ? a.taban : a.ikinci;
  return { secilen: bindenMetin(binde(secilen)), fark: binde(secilen) - binde(a.taban) };
}

// ---- 4638 D3: emir satırı (emrin ilk hammadde adımının malzeme işi) --------------------------------------------------------------
// İlk hammadde adımı: hammadde bileşeni olan en küçük OP; o OP'nin hammaddeleri ve brüt ihtiyacı (tamamlamadaki yuvarlamayla).
export interface MalzemeAdimi { opNo: number; ihtiyac: Map<number, bigint> }
export const ilkHmAdimi = (satirlar: readonly { malzemeNo: number; opNo: number | null; brut: string }[], hammaddeMi: (malzemeId: number) => boolean): MalzemeAdimi | null =>
  malzemeAdimlari(satirlar, hammaddeMi)[0] ?? null;
// 4746: malzeme isteyen bütün adımlar, OP sırasıyla.
export function malzemeAdimlari(satirlar: readonly { malzemeNo: number; opNo: number | null; brut: string }[], verilirMi: (malzemeId: number) => boolean): MalzemeAdimi[] {
  const l = satirlar.filter((x) => x.opNo !== null && verilirMi(x.malzemeNo));
  return [...new Set(l.map((x) => x.opNo!))].sort((a, b) => a - b)
    .map((opNo) => ({ opNo, ihtiyac: ihtiyacToplami(l.filter((x) => x.opNo === opNo).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut }))) }));
}
// Depodan istasyona verilen kart türleri; hizmet, demirbaş ve sarf adıma verilmez (ilk adım kuralı yalnız hammaddeye bakar).
export const ADIMA_VERILEN_TURLER: ReadonlySet<string> = new Set(['hammadde', 'yarimamul', 'ticari_mal']);
// Emre verilen toplam, malzemeyi isteyen adımlara OP sırasıyla sayılır: önceki adımların ihtiyacından artan bu adımındır,
// ihtiyacını aşanı da aynı malzemeyi isteyen sonraki adıma kalır.
export function adimaVerilen(verilen: bigint, adimlar: readonly MalzemeAdimi[], opNo: number, malzemeId: number): bigint {
  const artan = verilen - adimlar.filter((a) => a.opNo < opNo).reduce((t, a) => t + (a.ihtiyac.get(malzemeId) ?? 0n), 0n);
  const kendi = adimlar.find((a) => a.opNo === opNo)?.ihtiyac.get(malzemeId) ?? 0n;
  if (artan > kendi && adimlar.some((a) => a.opNo > opNo && a.ihtiyac.has(malzemeId))) return kendi;
  return artan > 0n ? artan : 0n;
}
// Aynı malzemeyi birden çok adım istiyorsa istek, istasyonu tutan adımındır; tutan yoksa ilkinindir.
export function istegiAdiminMi(istek: { malzemeId: number; istasyonId: number | null }, adimlar: readonly { opNo: number; istasyonId: number | null; ihtiyac: ReadonlyMap<number, bigint> }[], opNo: number): boolean {
  const adaylar = adimlar.filter((a) => a.ihtiyac.has(istek.malzemeId));
  return (adaylar.find((a) => a.istasyonId !== null && a.istasyonId === istek.istasyonId) ?? adaylar[0])?.opNo === opNo;
}
// Depoda verilecek serbest malzeme yokken istek açmak ancak satın almaya haber vermek içindir; malzeme zaten karantinada ya da siparişteyse
// hazırlanacak bir şey yoktur, neden yazılır. Depo ve satın alma bilgisi okunmadıysa engel yazılmaz.
export function malzemeEngeli(g: { serbest: bigint; karantinada: bigint; birim: string | null; siparis: { no: string | null; termin: string | null } | null }): string | null {
  if (g.serbest > 0n) return null;
  const miktar = `${bindenMetin(g.karantinada).replace('.', ',')}${g.birim === null ? '' : ` ${g.birim}`}`;
  const siparis = g.siparis === null ? null : `Sipariş ${g.siparis.no ?? 'numarasız'} bekleniyor${g.siparis.termin === null ? '' : `, termin ${tarihMetni(g.siparis.termin)}`}.`;
  const parcalar = [g.karantinada > 0n ? `Karantinada ${miktar}, kalite kararı bekliyor.` : null, siparis].filter((x) => x !== null);
  return parcalar.length === 0 ? null : (g.karantinada > 0n ? parcalar : ['Depoda yok.', ...parcalar]).join(' ');
}
// V2 (Risk 1): adıma verilen, emre teslim alınan ile net sarfın büyüğüdür; toplam değil (teslim edilip sarf edilen iki kez sayılmaz).
export const emreVerilen = (teslimAlinan: bigint, netSarf: bigint): bigint => (teslimAlinan > netSarf ? teslimAlinan : netSarf);
// 4746: bölünen emre verilen malzeme partilerindir, depo yeniden vermez. Üstün kendi ihtiyacından artanı (dağıtılmış üst kaydın kendi
// ihtiyacı yoktur) doğrudan partilerine kimlik sırasıyla, her birine eksiği kadar geçer; toplam verilen artmaz. İptal parti pay almaz.
// Emrin ayrıntısında bir malzemenin satırı: listedeki emir satırıyla aynı kural (emirIsi), tek malzeme için.
export function adimMalzemesiIsi(g: Omit<EmirIsiGirdisi, 'malzemeler'>, m: EmirMalzemesi, islemler: readonly string[]): { durum: string; ton: EmirYoluTonu; eylem: 'malzeme-hazirla' | 'teslim-et' | null; neden: string | null } | null {
  const is = emirIsi({ ...g, malzemeler: [m] });
  if (is === null) return null;
  const e = is.eylemler[0]?.anahtar;
  const yetkili = isEylemleriniSuz(is, islemler).eylemler.length > 0;
  const eylem = yetkili && (e === 'malzeme-hazirla' || e === 'teslim-et') ? e : null;
  const neden = e !== undefined ? null : is.durum === 'Depoda yok' ? m.engel ?? null : is.durum === 'Ana emirde istendi' ? 'Bölünmeden önce ana emre açılan istekle verilecek.' : null;
  return { durum: is.durum, ton: is.ton === 'uyari' ? 'uyari' : neden !== null ? 'pasif' : 'bilgi', eylem, neden };
}
// 4746: emrin adımında elle yapılabilecek depo işlerinden o an yapılamayanlar ve nedeni. Yapılabilen iş (Depo işleri satırı) burada yoktur.
export interface AdimEngeliGirdisi {
  fason: boolean; tamam: boolean; firmaVar: boolean; onceki: { opNo: number; hazir: number | null } | null; fasonda: number; eylemler: ReadonlySet<string>;
  // Adımın işi var ama kişiye düğmesi gelmedi (yetki): iş yok denmez.
  dugmesizIs: boolean; islemler: readonly string[];
}
export function adimEngelleri(a: AdimEngeliGirdisi): { eylem: 'parca-hazirla' | 'fasona-gonder' | 'kabul-et'; neden: string }[] {
  if (a.tamam || a.dugmesizIs) return [];
  const parcaYok = a.onceki !== null && !((a.onceki.hazir ?? 0) > 0) ? `OP ${String(a.onceki.opNo)} henüz parça bitirmedi.` : null;
  const yetkili = (e: 'parca-hazirla' | 'fasona-gonder' | 'kabul-et') => isEylemiYetkisiVarMi(a.fason ? 'fason' : 'transfer', e, a.islemler);
  if (!a.fason) return a.onceki === null || a.eylemler.has('parca-hazirla') || !yetkili('parca-hazirla') ? [] : [{ eylem: 'parca-hazirla', neden: parcaYok ?? 'Depoda bu operasyonu bekleyen parça yok.' }];
  return [
    ...(a.eylemler.has('fasona-gonder') || a.eylemler.has('sevk-et') || !yetkili('fasona-gonder') ? []
      : [{ eylem: 'fasona-gonder' as const, neden: parcaYok ?? (a.firmaVar ? 'Gidecek parça yok.' : 'Fason firması seçilmedi.') }]),
    ...(a.eylemler.has('kabul-et') || a.fasonda > 0 || !yetkili('kabul-et') ? [] : [{ eylem: 'kabul-et' as const, neden: 'Firmada parça yok.' }]),
  ];
}
// Ürün sevkinin nedeni: emir sürerken üretilen parçayı erken bırakmak gerekçe ister, planlamanın işidir.
export function sevkEngeli(g: { isVar: boolean; tamamlandi: boolean; uretilen: number | null; emirBitti: boolean; islemler: readonly string[] }): { eylem: 'sevk-et'; neden: string }[] {
  if (g.isVar || g.tamamlandi || !isEylemiYetkisiVarMi('sevk', 'sevk-et', g.islemler)) return [];
  return [{ eylem: 'sevk-et', neden: !((g.uretilen ?? 0) > 0) ? 'Biten ürün yok.' : g.emirBitti ? 'Depodan çıkacak ürün yok.' : 'Emir bitince sevk edilir; erken çıkışı planlama bırakır.' }];
}
// Emre bağlı siparişin durumu; gelen bilinmiyorsa kalan da bilinmez. Satışta gelen, müşteriye gidendir.
export function emirSiparisiDurumu(s: { tur: 'satis' | 'malzeme' | 'fason'; miktar: bigint | null; gelen: bigint | null; kapali: boolean; termin: string | null }, bugun: string): { kalan: bigint | null; durum: string; ton: EmirYoluTonu } {
  const kalan = s.miktar === null || s.gelen === null ? null : s.miktar > s.gelen ? s.miktar - s.gelen : 0n;
  if (kalan === 0n) return { kalan, durum: s.tur === 'satis' ? 'Sevk edildi' : 'Tamamlandı', ton: 'tamam' };
  if (s.kapali) return { kalan, durum: 'Kapatıldı', ton: 'pasif' };
  const gecikti = s.termin !== null && s.termin < bugun;
  const kismi = s.gelen !== null && s.gelen > 0n;
  const durum = kismi ? (s.tur === 'satis' ? 'Kısmi gitti' : 'Kısmi geldi') : s.tur === 'satis' ? 'Sevk bekliyor' : 'Bekleniyor';
  return { kalan, durum: gecikti ? `${durum}, gecikti` : durum, ton: gecikti ? 'hata' : kismi ? 'uyari' : 'bilgi' };
}
// cekilen: emrin ağaçta çektiği (verilen-kurallar.ts); üstün dağıtılmadan önce kullandığı partisine geçmez.
export interface BolunenEmir { id: number; ustId: number | null; ustKayit: boolean; iptal: boolean; ihtiyac: bigint; verilen: bigint; cekilen?: bigint }
export function bolunenVerilenler(l: readonly BolunenEmir[]): Map<number, bigint> {
  const kimlikler = new Set(l.map((e) => e.id));
  const sonuc = new Map(l.map((e) => [e.id, e.verilen]));
  const sirali = [...l].sort((a, b) => a.id - b.id);
  const paylastir = (ust: BolunenEmir): void => {
    let artan = sonuc.get(ust.id)! - (ust.ustKayit || ust.iptal ? ust.cekilen ?? 0n : ust.ihtiyac);
    for (const p of sirali.filter((e) => e.ustId === ust.id)) {
      const eksik = p.iptal ? 0n : p.ihtiyac - p.verilen;
      const pay = artan <= 0n || eksik <= 0n ? 0n : artan < eksik ? artan : eksik;
      artan -= pay;
      sonuc.set(p.id, p.verilen + pay);
      sonuc.set(ust.id, sonuc.get(ust.id)! - pay);
      paylastir(p);
    }
  };
  for (const kok of sirali.filter((e) => e.ustId === null || !kimlikler.has(e.ustId))) paylastir(kok);
  return sonuc;
}
// 4695 D5: ilk adıma giren parça sayısı: her hammaddenin net teslimi / parça başı miktarı (aşağı yuvarlanır), en az geleni sınırdır. Miktarların
// ikisi de kartın stok birimindedir. Bir hammaddenin kaydı yoksa ya da eksikse giren bilinmez (null).
export function ilkAdimaGiren(
  hammaddeler: readonly { malzemeId: number; miktar: string }[], teslimler: readonly { malzemeId: number; net: string; yolda: boolean }[], acikIstekli: ReadonlySet<number>,
): number | null {
  if (hammaddeler.length === 0) return null;
  let enAz: bigint | null = null;
  for (const h of hammaddeler) {
    const t = teslimler.find((x) => x.malzemeId === h.malzemeId);
    const miktar = onBinde(h.miktar);
    if (t === undefined || t.yolda || t.net.startsWith('-') || acikIstekli.has(h.malzemeId) || miktar <= 0n) return null;
    const parca = onBinde(t.net) / miktar;
    if (enAz === null || parca < enAz) enAz = parca;
  }
  return enAz === null || enAz === 0n ? null : Number(enAz);
}
// engel: depoda verilecek serbest malzeme yok ve nedeni belli (malzemeEngeli). ustteIstenen: bölünmeden önce ana emre açılmış isteklerden bu partiye düşen, daha verilmemiş miktar.
export interface EmirMalzemesi { malzemeId: number; ad: string | null; birim: string | null; ihtiyac: bigint; verilen: bigint; rezerve: bigint; ustteIstenen?: bigint; engel?: string | null;
  // verilenin gerçekte verilmemiş, çeken adım bittiği için artık istenmeyen kısmı (kısa biten adım); ekranda verilen diye yazılmaz.
  kapanan?: bigint;
}
export interface EmirIsiGirdisi {
  emirId: number; emirNo: string; acilma: string; opNo: number; istasyonAd: string | null; malzemeler: readonly EmirMalzemesi[];
  // Emrin ilk adım malzemelerinden açık (teslim edilmemiş, iptal edilmemiş) ilk istek.
  // yolda ve kalan: isteğe gönderilmiş, teslim alınmamış miktar ve gönderilecek kalan.
  istek: { id: number; durum: MalzemeIstegiDurumu; yolda?: bigint; kalan?: bigint } | null;
  rezerveFisNo: string | null;
  // 4638 D4: ilk adım malzemelerinin satın alması (talep ya da açık sipariş); yoksa boş.
  tedarik?: readonly EmirTedarigi[];
}
export interface EmirTedarigi { asama: 'talep' | 'siparis'; talepNo: string; talepDurumu: string; siparisNo: string | null; termin: string | null }
const TALEP_ASAMASI: Readonly<Record<string, string>> = {
  taslak: 'talep taslakta', talep_onayda: 'talep onayda', onayi_kaldirildi: 'onayı kaldırıldı', teklif_isteniyor: 'teklif isteniyor', degerlendirme: 'teklifler değerlendiriliyor', onayda: 'sipariş onayda',
  siparis_verildi: 'sipariş verildi',
};
// Talep aşamasında talep no ve durumu, sipariş aşamasında sipariş no ve termini; aynı belge bir kez.
export function tedarikMetni(l: readonly EmirTedarigi[]): string {
  const parcalar = l.map((t) => (t.asama === 'siparis' ? `Sipariş ${t.siparisNo ?? t.talepNo}${t.termin === null ? '' : `, termin ${t.termin}`}` : `Talep ${t.talepNo}: ${TALEP_ASAMASI[t.talepDurumu] ?? t.talepDurumu}`));
  return [...new Set(parcalar)].join(' · ');
}
const ISTEKLI_DURUM: Partial<Record<MalzemeIstegiDurumu, string>> = { acik: 'İstek açık', stok_yok: 'Stok yok', hazirlaniyor: 'Hazırlanıyor', hazirlandi: 'Hazırlandı' };
// Satır, ilk adımın bir malzemesi bile verilmemişken durur; hepsi verilince düşer. İstek varsa sıradaki iş teslimdir, yoksa hazırlamak.
export function emirIsi(g: EmirIsiGirdisi): IsSatiri | null {
  const eksikler = g.malzemeler.filter((m) => m.ihtiyac > m.verilen);
  if (eksikler.length === 0) return null;
  const tek = g.malzemeler.length === 1 ? g.malzemeler[0]! : null;
  const rezerve = g.malzemeler.reduce((a, m) => a + m.rezerve, 0n);
  const yolda = g.istek?.yolda ?? 0n;
  const kalan = g.istek?.kalan ?? 0n;
  const yoldaMetni = yolda === 0n ? '' : kalan > 0n ? ` · ${kismiMetni({ yolda: bindenMetin(yolda), kalan: bindenMetin(kalan) })}` : ` · ${bindenMetin(yolda)} yolda`;
  // Bölünmeden önce ana emre açılan istek eksiği karşılıyorsa parti ayrıca istemez; o istek kendi satırında teslim edilir.
  const ustte = g.istek === null && eksikler.every((m) => (m.ustteIstenen ?? 0n) >= m.ihtiyac - m.verilen);
  const engelli = g.istek === null && !ustte && eksikler.every((m) => (m.engel ?? null) !== null);
  const durum = yolda > 0n ? (kalan > 0n ? 'Kısmen yolda' : 'Yolda') : g.istek !== null ? ISTEKLI_DURUM[g.istek.durum] ?? 'İstek açık' : ustte ? 'Ana emirde istendi' : engelli ? 'Depoda yok' : rezerve > 0n ? 'Rezerve var' : 'Malzeme bekliyor';
  const verilenMetni = tek === null ? eksikler.length < g.malzemeler.length ? `Eksik: ${eksikler.map((m) => m.ad ?? '—').join(', ')}` : `${eksikler.length} malzeme bekliyor` : `Verilen ${bindenMetin(tek.verilen - (tek.kapanan ?? 0n))}`;
  const rezerveMetni = rezerve === 0n ? '' : tek === null ? ' · Rezerve var' : ` · Rezerve ${bindenMetin(tek.rezerve)}${tek.birim ? ` ${tek.birim}` : ''}`;
  return {
    anahtar: `emir:${g.emirId}`, tur: 'uretim', no: g.emirNo, ozet: `İlk HM adımı OP ${g.opNo}`,
    malzeme: tek !== null ? tek.ad : eksikler.length < g.malzemeler.length ? eksikler.map((m) => m.ad ?? '—').join(', ') : `${g.malzemeler.length} malzeme`, miktar: tek === null ? null : bindenMetin(tek.ihtiyac), birim: tek?.birim ?? null,
    nereden: 'Depo', nereye: g.istasyonAd,
    aciklama: `${verilenMetni}${yoldaMetni}${rezerveMetni}${g.rezerveFisNo === null ? '' : ` (${g.rezerveFisNo})`}${(g.tedarik ?? []).length === 0 ? '' : ` · ${tedarikMetni(g.tedarik!)}`}.`,
    durum, ton: g.istek?.durum === 'stok_yok' ? 'uyari' : 'bilgi', zaman: g.acilma,
    eylemler: ustte || engelli ? [] : g.istek === null ? [{ anahtar: 'malzeme-hazirla', kayitId: g.emirId }] : yolda > 0n && kalan <= 0n ? [] : [{ anahtar: 'teslim-et', kayitId: g.istek.id }],
    etiket: null,
  };
}
// ---- 4655: Üretim emri işleri ------------------------------------------------------------------------------------------------------
export type EmirYoluTonu = 'bilgi' | 'tamam' | 'uyari' | 'hata' | 'pasif';
export interface EmirYoluAdimGirdisi {
  durum: 'bekliyor' | 'calisiyor' | 'tamam'; fason: boolean; gonderilen: number; donenSaglam: number; donenHurda: number;
  // Fason adımı sırada ve gönderilecek parçası var (uretim-emirleri fasonGonderimleri; kural orada, burada kopyalanmaz).
  gidecek: boolean;
}
// Operasyon satırının durumu. Fasonda dönmeyen parça varken "Fasonda"; hepsi döndü ama kalanı yine gidecekse (kısmi gidiş) "Gidecek".
export function emirYoluAdimDurumu(a: EmirYoluAdimGirdisi): { durum: string; ton: EmirYoluTonu } {
  if (!a.fason) {
    if (a.durum === 'tamam') return { durum: 'Bitti', ton: 'tamam' };
    return a.durum === 'calisiyor' ? { durum: 'Çalışıyor', ton: 'bilgi' } : { durum: 'Bekliyor', ton: 'pasif' };
  }
  if (a.durum === 'tamam') return { durum: 'Döndü', ton: 'tamam' };
  if (a.gonderilen > a.donenSaglam + a.donenHurda) return { durum: 'Fasonda', ton: 'uyari' };
  if (a.gidecek) return { durum: 'Gidecek', ton: 'bilgi' };
  return a.gonderilen > 0 ? { durum: 'Döndü', ton: 'tamam' } : { durum: 'Bekliyor', ton: 'pasif' };
}
// 4699: fason adımında adetler: firmadaki ve gidecek (depodan çıkmamış gidiş de gidecektir). Adet yoksa durumun kendisi.
export function fasonAdimMetni(durum: string, g: { fasonda: number; gidecek: number; cikacak: number } | undefined): string {
  if (g === undefined) return durum;
  const gidecek = g.gidecek + g.cikacak;
  return [g.fasonda > 0 ? `Fasonda ${String(g.fasonda)}` : null, gidecek > 0 ? `Gidecek ${String(gidecek)}` : null].filter(Boolean).join(' · ') || durum;
}
// Ürün sevkinin durumu (sevkiyat bekleme listesi ve işi); listeye düşmemiş emirde null.
export interface EmirSevkGirdisi { kaldirildi: string | null; isDurumu: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi' | null; isIptalEdildi: boolean }
const SEVK_DURUMU: Record<NonNullable<EmirSevkGirdisi['isDurumu']>, { durum: string; ton: EmirYoluTonu }> = {
  havuzda: { durum: 'Havuzda', ton: 'bilgi' }, planlandi: { durum: 'Planlandı', ton: 'bilgi' }, yolda: { durum: 'Yolda', ton: 'uyari' }, tamamlandi: { durum: 'Tamamlandı', ton: 'tamam' },
};
export function emirSevkDurumu(d: EmirSevkGirdisi | undefined): { durum: string; ton: EmirYoluTonu } | null {
  if (d === undefined || d.kaldirildi !== null) return null;
  if (d.isDurumu === null || d.isIptalEdildi) return { durum: 'Sevk bekliyor', ton: 'bilgi' };
  return SEVK_DURUMU[d.isDurumu];
}
// Emir satırının aşaması: malzeme verilmeden malzeme, sonra fason (gidecek ya da fasonda adım), sonra açık sevk; yoksa üretimde.
export function emirYoluAsamasi(g: {
  malzeme: { bekliyor: boolean; durum: string; ton: EmirYoluTonu } | null;
  adimlar: readonly { fason: boolean; durum: string; durumMetni?: string; ton: EmirYoluTonu }[];
  sevk: { durum: string; ton: EmirYoluTonu } | null;
  // Emrin depodan çıkacak ürün sevki işi var (Depo işleri satırı); sevk durumu okunamasa da aşama sevktir (Sevk et düğmesiyle tutarlı).
  sevkIsi?: boolean;
}): { tur: 'malzeme' | 'fason' | 'sevk' | 'uretim'; metin: string; ton: EmirYoluTonu } {
  if (g.malzeme?.bekliyor) return { tur: 'malzeme', metin: g.malzeme.durum === 'Malzeme bekliyor' ? g.malzeme.durum : `Malzeme: ${g.malzeme.durum}`, ton: g.malzeme.ton };
  const f = g.adimlar.find((a) => a.fason && (a.durum === 'Fasonda' || a.durum === 'Gidecek'));
  if (f !== undefined) return { tur: 'fason', metin: `Fason: ${f.durumMetni ?? f.durum}`, ton: f.ton };
  if (g.sevk !== null && g.sevk.durum !== 'Tamamlandı') return { tur: 'sevk', metin: `Sevk: ${g.sevk.durum}`, ton: g.sevk.ton };
  if (g.sevkIsi === true) return { tur: 'sevk', metin: 'Sevk: Depodan çıkacak', ton: 'bilgi' };
  return { tur: 'uretim', metin: 'Üretimde', ton: 'bilgi' };
}
// Aynı yerdeki adetler toplanır, ilk görülme sırasıyla; sıfır adet yazılmaz.
export function konumlariTopla(l: readonly { yer: string; adet: number }[]): { yer: string; adet: number }[] {
  const m = new Map<string, number>();
  for (const k of l) m.set(k.yer, (m.get(k.yer) ?? 0) + k.adet);
  return [...m].filter(([, adet]) => adet !== 0).map(([yer, adet]) => ({ yer, adet }));
}

// ---- 4707: Türkiye haritasında dışarıda işi olan firmalar ----

export interface DisStok { firmaId: number; yer: 'yolda' | 'fason'; malzemeId: number; miktar: string; uretimEmriId: number | null; netler: readonly { uretimEmriId: number; net: string }[] }
export interface DisAdim { uretimEmriId: number; firmaId: number | null; opNo: number; adim: string | null; gonderilen: number | null; donen: number | null; hurda: number | null; termin: string | null; gecikme: number | null }
export interface DisGidis { uretimEmriId: number; firmaId: number | null; malzemeNo: number | null; opNo: number; gidecek: number }
export type DisIs = Omit<DisFirmaIsi, 'malzeme' | 'birim' | 'emirNo'> & { malzemeId: number | null };

// Firma başına iş satırları. Miktar yalnız bakiyedir: tedarikçi partisindeki parça emirlerin netine bölünür, artan emirsiz yazılır,
// firmanın toplamı stoktaki toplamla aynı kalır. Adım ve termin üretimden yalnız etiket olarak eklenir.
export function disFirmaIsleri(g: {
  stok: readonly DisStok[]; adimlar: readonly DisAdim[]; gidisler: readonly DisGidis[];
  sevkGunu: (uretimEmriId: number, firmaId: number) => string | null; tedarikci: (firmaId: number) => boolean;
}): Map<number, DisIs[]> {
  const miktarlar = new Map<string, { firmaId: number; yer: 'yolda' | 'fason'; malzemeId: number; uretimEmriId: number | null; miktar: bigint }>();
  for (const s of g.stok) {
    const m = binde(s.miktar);
    const paylar = s.uretimEmriId === null
      ? emirlereBol(m, s.netler.map((n) => ({ uretimEmriId: n.uretimEmriId, net: binde(n.net) }))) : [{ uretimEmriId: s.uretimEmriId, miktar: m }];
    for (const p of paylar) {
      const anahtar = `${s.firmaId}:${s.yer}:${s.malzemeId}:${String(p.uretimEmriId)}`;
      const onceki = miktarlar.get(anahtar);
      miktarlar.set(anahtar, { firmaId: s.firmaId, yer: s.yer, malzemeId: s.malzemeId, uretimEmriId: p.uretimEmriId, miktar: (onceki?.miktar ?? 0n) + p.miktar });
    }
  }
  const sonuc = new Map<number, DisIs[]>();
  const ekle = (firmaId: number, is: DisIs): void => { sonuc.set(firmaId, [...sonuc.get(firmaId) ?? [], is]); };
  for (const m of miktarlar.values()) {
    const acik = g.adimlar.filter((a) => a.firmaId === m.firmaId && a.uretimEmriId === m.uretimEmriId && (a.gonderilen ?? 0) > (a.donen ?? 0) + (a.hurda ?? 0));
    const fason = m.yer === 'fason' || acik.length > 0 || g.tedarikci(m.firmaId);
    const tek = acik.length === 1 ? acik[0]! : null;
    ekle(m.firmaId, {
      yer: m.yer === 'fason' ? 'firmada' : 'yolda', tur: fason ? 'fason' : 'sevkiyat', malzemeId: m.malzemeId, miktar: bindenMetin(m.miktar),
      uretimEmriId: m.uretimEmriId, opNo: tek?.opNo ?? null, adim: tek?.adim ?? null,
      tarih: fason ? acik.flatMap((a) => (a.termin === null ? [] : [a.termin])).sort()[0] ?? null : m.uretimEmriId === null ? null : g.sevkGunu(m.uretimEmriId, m.firmaId),
      gecikme: Math.max(0, ...acik.map((a) => a.gecikme ?? 0)) || null,
    });
  }
  // Gidecek parça henüz bizdedir: bakiyeye katılmaz, dönüş günü ve gecikmesi yoktur.
  for (const d of g.gidisler) {
    if (d.firmaId === null || d.gidecek <= 0) continue;
    ekle(d.firmaId, {
      yer: 'gidecek', tur: 'fason', malzemeId: d.malzemeNo, miktar: String(d.gidecek), uretimEmriId: d.uretimEmriId, opNo: d.opNo,
      adim: g.adimlar.find((a) => a.uretimEmriId === d.uretimEmriId && a.opNo === d.opNo)?.adim ?? null, tarih: null, gecikme: null,
    });
  }
  return sonuc;
}

// 4852: işlenmiş parçanın adımın istasyonunda hâlâ duranı.
export const yerindeKalan = (islenen: bigint, ileriGiden: bigint): bigint => (islenen > ileriGiden ? islenen - ileriGiden : 0n);
// Adımın daha işleyebileceği girdi: raftakinden hatalı ve işlenmiş duran düşülür; önceki adım aynı yerdeyse ondan geçenle sınırlıdır.
export function kullanilabilirGirdi(g: { istasyonda: bigint; hatali: bigint; islenmis: bigint; enCok: bigint | null }): bigint {
  const kalan = g.istasyonda - g.hatali - g.islenmis;
  const sinirli = g.enCok !== null && g.enCok < kalan ? g.enCok : kalan;
  return sinirli > 0n ? sinirli : 0n;
}

// 4826: red kararlı parçanın hâlâ rafta duran miktarı, kayıt başına. Elle çıkan parça, o an red kararı verilmiş ve emri tutan en eski
// kayıttan düşer; bir çıkış bir kez düşer, geri dönen en son düşülene geri verilir. Emri bilinmeyen çıkış
// hiçbir kayda yazılmaz: fazla istemek, olmayan malzemeyi var göstermekten güvenlidir.
export interface RedKaydi { kayitId: number; miktar: bigint; zaman: string; emirler: readonly number[] }
export function raftaKalanRedler(kayitlar: readonly RedKaydi[], cikanlar: readonly { emirId: number | null; miktar: bigint; zaman: string }[]): Map<number, bigint> {
  const sirali = [...kayitlar].sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman) || a.kayitId - b.kayitId);
  const kalan = new Map(sirali.map((k) => [k.kayitId, k.miktar]));
  for (const c of cikanlar) {
    if (c.emirId === null) continue;
    const uygun = sirali.filter((k) => Date.parse(k.zaman) <= Date.parse(c.zaman) && k.emirler.includes(c.emirId!));
    let m = c.miktar < 0n ? -c.miktar : c.miktar;
    for (const k of c.miktar < 0n ? uygun.reverse() : uygun) {
      const simdi = kalan.get(k.kayitId)!;
      const yer = c.miktar < 0n ? k.miktar - simdi : simdi;
      const al = yer < m ? yer : m;
      kalan.set(k.kayitId, c.miktar < 0n ? simdi + al : simdi - al);
      m -= al;
    }
  }
  return kalan;
}

// ---- 4935: satış satırının ayırma isteği kısmi çıkışta bölünür, çıkışın geri alınmasıyla birleşir ----
const miktarOnBinde = (x: number): number => Math.round(x * 10000);
// İsteğin tuttuğu stoktan parcaya düşen: miktarla aynı oranda bölünür, böylece iki parçanın tuttuğu toplam değişmez.
export function ayirmaPayi<T extends { stokMiktari: number | null; karsilanan: number }>(kaynaklar: readonly T[], toplam: number, parca: number): T[] {
  const pay = (x: number): number => miktarOnBinde((x * parca) / toplam) / 10000;
  return kaynaklar.map((k) => ({ ...k, stokMiktari: k.stokMiktari === null ? null : pay(k.stokMiktari), karsilanan: pay(k.karsilanan) }));
}
export interface TeslimAyirmasi { id: number; miktar: number }
export interface AyirmaGeriAcilisi {
  // Teslimden düşen parçalar, yeniden eskiye; kalan 0 ise istek kapanır.
  dusen: { id: number; kalan: number }[];
  // Yeniden ayrılacak miktar; sipariş artık onaylı değilse ya da kalem stoktan çıktıysa 0.
  acilan: number;
}
// Teslim edilmiş görünen ama artık çıkmış olmayan miktar teslimden düşer. İhtiyaç (satırın miktarı eksi çıkmış) kadar yeniden ayrılır:
// açık istek satırın çıkmamış miktarını aşmaz.
export function ayirmaGeriAcilisi(g: { teslimler: readonly TeslimAyirmasi[]; cikmis: number; acik: number; satirMiktari: number | null }): AyirmaGeriAcilisi {
  let kalan = Math.max(0, g.teslimler.reduce((t, r) => t + miktarOnBinde(r.miktar), 0) - miktarOnBinde(g.cikmis));
  const geri = kalan;
  const dusen: AyirmaGeriAcilisi['dusen'] = [];
  for (const r of g.teslimler) {
    if (kalan === 0) break;
    const al = Math.min(kalan, miktarOnBinde(r.miktar));
    dusen.push({ id: r.id, kalan: (miktarOnBinde(r.miktar) - al) / 10000 });
    kalan -= al;
  }
  const yer = g.satirMiktari === null ? 0 : Math.max(0, miktarOnBinde(g.satirMiktari) - miktarOnBinde(g.cikmis) - miktarOnBinde(g.acik));
  return { dusen, acilan: Math.min(geri, yer) / 10000 };
}
