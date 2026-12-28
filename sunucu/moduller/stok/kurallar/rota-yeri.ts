// Teslimin adımı, parçanın rotadaki yerinden.
import type { KonumTuru, TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { TAKIM_YERI_TURLERI } from './depo.ts';
import { type TeslimRotaAdimi, binde, bindenMetin } from './ortak.ts';
import { rotaSirasi } from './yardimci.ts';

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
