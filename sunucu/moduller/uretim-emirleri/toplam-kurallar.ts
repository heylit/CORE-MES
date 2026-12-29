import { BIZDE_MUAYENE_TERMINALDE } from '#paylasilan/kaynakta-muayene.ts';
import type { FasonYolu } from '#paylasilan/fason-kontrol.ts';
import type { ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { GirisBagi } from './uretim-girisi-okumasi.ts';

// 4770 D2: üretim girişi tablosunda yazılan doğru toplamın saf kuralları.

export const TOPLAM_FIRMA_SEC = "Fason firmasını seçin ya da henüz belli değil'i işaretleyin.";
export const firmaYazilir = (ad: string, isaretlenir: boolean): string => `Fason firması ${ad} olarak yazılır${isaretlenir ? '; firma fason olarak işaretlenir' : ''}.`;
export const TOPLAM_FASON_BITTI = 'Fason operasyonu kapanmış; gideni ve döneni değiştirilmez.';
export const TOPLAM_FASON_DONMEZ = 'Parça buradan doğrudan sonraki firmaya gidiyor; atölyeye dönüş yazılmaz.';
export const TOPLAM_FASON_HASARLI = 'Hatalı kararını kalite kontrol verir; hasarlı adet buradan girilmez.';
export const TOPLAM_KONTROL = 'Kontrol operasyonunun adedi kalite kararıyla yazılır.';
export const TOPLAM_ISTASYONSUZ = 'İstasyonu atanmamış operasyona üretim girilmez; önce operasyonun kaynağını seçin.';
export const TOPLAM_KOL = 'Bölünmüş emrin kolu; adedi buradan değiştirilmez.';
export const TOPLAM_DAL = 'Dallı rotada adet buradan değiştirilmez.';
export function toplamKilidi(a: { fason: boolean; kontrol: boolean; muayene?: boolean; istasyonId: number | null; bag: GirisBagi; kol: boolean; bitmis: boolean }): string | null {
  if (a.kol) return TOPLAM_KOL;
  if (!a.fason && a.kontrol) return TOPLAM_KONTROL;
  if (a.muayene === true) return BIZDE_MUAYENE_TERMINALDE;
  if (a.bag === 'dal') return TOPLAM_DAL;
  if (a.fason) return a.bitmis ? TOPLAM_FASON_BITTI : null;
  return a.istasyonId === null ? TOPLAM_ISTASYONSUZ : null;
}

// Fasonda dönenin ve hasarlının kendi kilidi: parçası dönmeyen işte ikisi de, dönüşte kararı kalitenin verdiği işte hasarlı yazılmaz.
export function donusKilitleri(yol: FasonYolu): { saglam: string | null; hurda: string | null } {
  if (yol.kapanis !== 'donus') return { saglam: TOPLAM_FASON_DONMEZ, hurda: TOPLAM_FASON_DONMEZ };
  return { saglam: null, hurda: yol.malKabul === 'adet-hasar' ? null : TOPLAM_FASON_HASARLI };
}

// 5381: operasyonda katılacak açık kol ve neyi beklediği. planlama: planlamanın ya da kısmi fasonun ayırdığı kol; ötekiler hatalı parçanındır
// ('kolda': kararı kabul, parça önceki operasyonları kendi kolunda yapıyor).
export interface KatilacakKol { emirNo: string; adet: number; cins: 'karar' | 'kurul' | 'rework' | 'kolda' | 'planlama' }
const KOL_METNI: readonly (readonly [KatilacakKol['cins'], string])[] = [
  ['karar', 'kalite kararı bekliyor'], ['kurul', 'kurul imzası bekliyor'], ['rework', "rework'te"], ['kolda', 'kendi kolunda işleniyor'], ['planlama', 'ayrı partide'],
];
const kolAdetleri = (kollar: readonly KatilacakKol[]): string => KOL_METNI.flatMap(([cins, metin]) => {
  const adet = kollar.reduce((n, k) => n + (k.cins === cins ? k.adet : 0), 0);
  return adet === 0 ? [] : [`${String(adet)} parça ${metin}`];
}).join(', ');
const kolNolari = (kollar: readonly KatilacakKol[], emirNo: string): string => kollar.map((k) => (k.emirNo.startsWith(`${emirNo}/`) ? k.emirNo.slice(emirNo.length) : k.emirNo)).join(', ');
export const katilacakBilgisi = (kollar: readonly KatilacakKol[], emirNo: string): string => `${kolAdetleri(kollar)}, bu operasyonda katılacak (${kolNolari(kollar, emirNo)}).`;
export const katilincaArtar = (kollar: readonly KatilacakKol[]): string =>
  `${kolAdetleri(kollar)}; ${kollar.some((k) => k.cins === 'karar' || k.cins === 'kurul') ? 'kabul edilip ' : ''}katılınca bu adet artar.`;
export const beklenenKollar = (kollar: readonly KatilacakKol[]): string => `Beklenen: ${kollar.map((k) => k.emirNo).join(', ')}.`;
// Hatalı parça beklenirken operasyon tablodan kendiliğinden bitmez: biterse birleşme ileri kayar, kabul edilen parçanın adedi bu satıra gelmez.
export const hataliKolVar = (kollar: readonly KatilacakKol[]): boolean => kollar.some((k) => k.cins !== 'planlama');
// Birleşme yalnız bütün kollar hatalı parçanınsa kayar (birlesmeBitisi); planlamanın kolu varken bitirme sorulmaz.
export const beklemedenBiter = (kollar: readonly KatilacakKol[]): boolean => kollar.length > 0 && kollar.every((k) => k.cins !== 'planlama');
export const TOPLAM_BITIR_ACIK_CALISMA = 'Operasyonda açık çalışma var; terminalden bitirilir.';
export const TOPLAM_BITIR_SMARTES = "SmartES'in saydığı operasyon buradan bitirilmez.";
export const TOPLAM_BITIR_ACIK_DEGIL = 'Operasyon çalışmıyor; bitirilemez.';
export const TOPLAM_BITIR_YETKI = 'Operasyonu bitirmek için terminalde üretim yetkisi gerekir.';
export const bitirEksik = (gelen: number, islenen: number): string => `Gelen ${String(gelen)}, yazılan ${String(islenen)}; ikisi eşit olmadan operasyon buradan bitirilmez.`;
export const bitirFirmada = (adet: number): string => `${String(adet)} parça hâlâ firmada; dönmeden operasyon bitirilmez.`;
export const TOPLAM_ACIK_BIRAKILDI = 'adedi tamam, bitirilmedi.';

export const TOPLAM_GIDEN_FASONSUZ = 'Giden yalnız fason operasyonunda yazılır.';
export const TOPLAM_DONEN_AZALMAZ = 'Dönen adet azaltılamaz.';
export const TOPLAM_DONUS_KALICI = 'Fason dönüşü sonradan azaltılamaz.';
export const TOPLAM_YALNIZ_HASARLI = 'Hasarlı adet dönen sağlamla birlikte yazılır.';
export const donusErken = (adet: number): string => `Seçilen güne en çok ${String(adet)} adet dönüş yazılabilir; kalanı fasona o günden sonra gitmiş.`;
export const FASON_KAPATMA_YETKISI = 'fasonu kapatma yetkiniz yok.';
export const gidenSiniri = (kalan: number): string => (kalan <= 0 ? 'Önceki operasyondan gelenin hepsi gönderilmiş; fazlası gönderilemez.' : `Önceki operasyondan en çok ${String(kalan)} adet daha gönderilebilir.`);
export const gidenEnAz = (firmada: number, enAz: number): string => `Firmada ${String(firmada)} adet kaldı; giden en az ${String(enAz)} yazılabilir.`;
export const firmadaYetmez = (firmada: number): string => `Firmada ${String(firmada)} adet var; fazlasını Mal kabul'den girin.`;
export const gidenBulunamadi = (adet: number): string => `Gidecek parçanın ${String(adet)} adedi önceki istasyonda ve depoda bulunamadı; stoksuz gidiş Kayıtlar sayfasından yazılır.`;
export const kontrolEklenir = (opNo: number, ad: string): string => `Gidişle rotaya OP ${String(opNo)} ${ad} eklenir.`;
export const TOPLAM_SEVKIYAT = 'Sevkiyatta teslimat bekleyen kalem açılır.';
export const TOPLAM_FIRMASIZ = 'Firma seçilmediği için sevkiyat işi açılmaz.';
export const firmayaGecer = (adet: number): string => `Fasondaki ${String(adet)} parça seçilen firmaya geçer.`;
export const kalitedeBekler = (opNo: number): string => `OP ${String(opNo)}: dönen parça kalite kararı bekler; operasyon kararla kapanır.`;
// Fasonun ardındaki operasyona parça, fason kapanınca ya da kalite kabul edince girer.
export const fasonArdiKapali = (opNo: number, karantina: boolean): string => (karantina ? `OP ${String(opNo)} kalite kararı bekliyor.` : `OP ${String(opNo)} kapanınca yazılır.`);

// Hatalı parçanın kolunu bekleyen fason kapanmadan da dönen kadar verir.
export const fasondanDonen = (opNo: number, donen: number): string => (donen === 0
  ? `OP ${String(opNo)} fasonundan henüz parça dönmedi.` : `OP ${String(opNo)} fasonundan ${String(donen)} sağlam döndü; kalanı dönünce bu adet artar.`);

// Geçmiş güne yazılabilecek dönüş: o günde ve sonraki her günün sonunda firmada kalan adedin en azı. giren: gidiş artı, dönüş eksi.
export function gundeFirmada(hareketler: readonly { gun: string; giren: number }[], gun: string): number {
  const gunler = [gun, ...hareketler.map((h) => h.gun).filter((g) => g > gun)];
  return Math.max(0, Math.min(...gunler.map((g) => hareketler.reduce((n, h) => (h.gun <= g ? n + h.giren : n), 0))));
}

// Gidenin azalışı en yeni gidişten geriye dağılır; düzeltilmiş gidişin yalnız kalanı azalır.
export interface AzaltilacakGidis { hareketId: number; net: number }
export function gidisAzalisi(gidisler: readonly AzaltilacakGidis[], azalis: number): { hareketId: number; eski: number; yeni: number }[] {
  const sonuc: { hareketId: number; eski: number; yeni: number }[] = [];
  let kalan = azalis;
  for (const g of gidisler) {
    const pay = Math.min(kalan, g.net);
    if (pay <= 0) continue;
    sonuc.push({ hareketId: g.hareketId, eski: g.net, yeni: g.net - pay });
    kalan -= pay;
  }
  return sonuc;
}

export const TOPLAM_DEGISTI = 'Bu arada değişti; yeni sayılara bakıp yeniden deneyin.';
export const TOPLAM_DEGISIKLIK_YOK = 'Yazılan toplam bugünküyle aynı; değişiklik yok.';
export const TOPLAM_NEDEN = 'Azaltmada neden zorunlu.';
export const TOPLAM_TELAFI_NEDEN = "SmartES'in saydığı operasyonda neden zorunlu.";
export const TOPLAM_TELAFI_ILK_PARCA = 'İlk parçası onaylanmamış bitmiş operasyona sağlam yazılmaz; önce ilk parça kararı verilmeli.';
export const TOPLAM_URETEN = 'Eklenen üretim için üreteni seçin.';
export const TOPLAM_KAPANIS_FARKLI = 'Kapanış adedi sayım toplamından farklı; bu operasyona buradan ekleme yapılmaz.';
export const TOPLAM_ILK_PARCA = 'İlk parçası onaylanmamış bitmiş operasyona sağlam yazılmaz; önce bitişi geri alın.';
export const ilkParcaBekleyecek = (opNo: number, adet: number): string => `OP ${String(opNo)}: ilk parça onaylanmadığı için ${String(adet)} sağlam kalite kararı bekler; onaylanınca sağlama eklenir.`;
export const YENI_ENGEL = 'Kontrolden sonra yeni bir engel çıktı; listeyi yeniden onaylayın.';
export const oncekiArtmali = (opNo: number, kilit: string | null): string => (kilit === null
  ? `Daha çoğu için önceki operasyonun (OP ${String(opNo)}) toplamı da artmalı; ikisi birlikte yazılabilir.`
  : `Daha çoğu için önceki operasyonun toplamı da artmalı. OP ${String(opNo)}: ${kilit}`);
export const acikKalacak = (opNo: number, neden: string): string => `OP ${String(opNo)} açık kalacak: ${neden}`;

// Azaltma en yeni kayıttan geriye dağılır. engel: düzeltilemeyen kaydın nedeni; o kayıt atlanır.
export interface AzaltilacakKayit { sayimId: number; etkin: number; engel: string | null }
export function azalisiDagit(kayitlar: readonly AzaltilacakKayit[], azalis: number): { yazilacak: { sayimId: number; eski: number; yeni: number }[]; eksik: number; engel: string | null } {
  const yazilacak: { sayimId: number; eski: number; yeni: number }[] = [];
  let kalan = azalis;
  for (const k of kayitlar) {
    if (kalan === 0) break;
    if (k.engel !== null || k.etkin <= 0) continue;
    const pay = Math.min(kalan, k.etkin);
    yazilacak.push({ sayimId: k.sayimId, eski: k.etkin, yeni: k.etkin - pay });
    kalan -= pay;
  }
  return { yazilacak, eksik: kalan, engel: kalan === 0 ? null : kayitlar.find((k) => k.engel !== null && k.etkin > 0)?.engel ?? null };
}
// Aynı operasyonda sağlamdan hurdaya (ya da tersi) geçen adet, düştüğü lotlara aynı paylarla döner: başka lota yazılsa birinin hammaddesi
// kullanılmamış görünür, ötekininki iki kez düşer. kalan, yer değiştirmeyen artıştır (yeni üretim).
export function tasinanPaylar(dusen: readonly { refakatPartisiId: number | null; adet: number }[], artan: number): { paylar: { refakatPartisiId: number | null; adet: number }[]; kalan: number } {
  const paylar = new Map<number | null, number>();
  let kalan = artan;
  for (const d of dusen) {
    const pay = Math.min(kalan, d.adet);
    if (pay > 0) paylar.set(d.refakatPartisiId, (paylar.get(d.refakatPartisiId) ?? 0) + pay);
    kalan -= pay;
  }
  return { paylar: [...paylar].map(([refakatPartisiId, adet]) => ({ refakatPartisiId, adet })), kalan };
}
const TUR_ADI: Readonly<Record<ToplamTuru, string>> = { saglam: 'sağlam', hurda: 'hurda' };
export const enAzToplam = (opNo: number, tur: ToplamTuru, enAz: number, neden: string | null): string =>
  `OP ${String(opNo)}: ${TUR_ADI[tur]} en az ${String(enAz)} yazılabilir. ${neden ?? 'Kalan adet düzeltilebilir bir kayda bağlı değil.'}`;

// Bitmiş adımda toplam artmıyorsa düzeltmedir, bitiş durur; artıyorsa adım açılır, yazılır, yeniden biter.
export type AdimYolu = 'acik' | 'duzeltme' | 'yeniden-ac';
export const adimYolu = (bitmis: boolean, fark: { saglam: number; hurda: number }): AdimYolu =>
  (!bitmis ? 'acik' : fark.saglam + fark.hurda > 0 ? 'yeniden-ac' : 'duzeltme');

// Kişinin onayladığı engel listesi: aynı operasyonda aynı engel, içindeki hiçbir sayı büyümediyse yeniden sorulmaz.
export interface ToplamEngeli { isEmriId: number; metin: string }
const SAYI = /\d+/g;
export function yeniEngeller<T extends ToplamEngeli>(gorulen: readonly ToplamEngeli[], simdi: readonly T[]): T[] {
  const kalip = (m: string): string => m.replace(SAYI, '#');
  const sayilar = (m: string): number[] => (m.match(SAYI) ?? []).map(Number);
  return simdi.filter((e) => !gorulen.some((g) => {
    if (g.isEmriId !== e.isEmriId || kalip(g.metin) !== kalip(e.metin)) return false;
    const once = sayilar(g.metin);
    return sayilar(e.metin).every((n, i) => n <= once[i]!);
  }));
}
