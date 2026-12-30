// Çıkış önerisi, parti seçimi, sayım, Logo, mal kabul gözü, toplama rotası, açılış stoğu.
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KaliteDurumu, KonumTuru, LotSirasi } from '#paylasilan/sozlesme/stok.ts';
import {
  type MalzemeTuru,
  binde,
  bindenMetin,
  malKabulKonumuEngeli,
  sktGecmisMi,
  sktGirisEngeli,
  stoklanirMi,
} from './ortak.ts';
import { sktSirasi } from './yardimci.ts';

// ---- Çıkış önerisi: en eski giriş önce (DEP-05, DEP-06, DEP-07, DEP-08) --------------------------------------------
// sonKullanma: lotun SKT'si (2099-2 c, YYYY-AA-GG); takipsiz lotta yok ya da null.
export interface OneriSatiri {
  bakiyeId: number; konumId: number; konumKod: string; konumTur: string; partiId: number | null; partiEtiketi: string | null; miktar: string; ilkGiris: string;
  sonKullanma?: string | null;
  // 5459: once işin müşterisinin partisidir, bizimkinden önce gelir; onerilmez başka müşterinindir ya da işi belli değildir.
  once?: true; onerilmez?: true;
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
// Serbest sayılan yerlerden malzemenin işlenmeyi beklediği ya da işlendiği yerler; kalanı depodur.
const URETIM_YERI_TURLERI: readonly KonumTuru[] = ['istasyon', 'ara_alan', 'uretim_cikisi', 'kisi'];
// 5593: ham madde üretim yerinden depoya dönerken serbest toplamda kalır, kimsenin ayrılanından yemez. Tipi depo olan istasyon depodur (4685).
export interface TasimaUcu { tur: KonumTuru; depoIstasyonu: boolean }
export const depodaMi = (y: TasimaUcu): boolean => y.depoIstasyonu || (SERBEST_YERLER[y.tur] && !URETIM_YERI_TURLERI.includes(y.tur));
export const depoyaDonerMi = (kaynak: TasimaUcu, hedef: TasimaUcu): boolean => SERBEST_YERLER[kaynak.tur] && !depodaMi(kaynak) && depodaMi(hedef);
export const serbestYerMi = (konumTur: string): boolean => SERBEST_YERLER[konumTur as KonumTuru];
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
  .sort((a, b) => Number(b.once === true) - Number(a.once === true) || LOT_SIRALAMASI[sira](a, b));
export function cikisOnerisi(satirlar: readonly OneriSatiri[], istenen: string, bugun: string | null = null, sira: LotSirasi = 'fefo') {
  const uygun = oneriSirasi(satirlar.filter((s) => s.onerilmez !== true), bugun, sira);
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
