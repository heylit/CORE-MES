// 4620: üretim lotunun numara kuralı. Saf; veritabanı ve saat yok. Kök numara ayardaki kalıptan (stok.uretim-lotu-no, sayaç yıla
// göre) gelir; bölme ve birleşme kökün harf sayacından, kalite ayrımı kökün K/H/W sayacından ek alır. Ek uzamaz: UL-2600123-C bölününce
// -D ve -E doğar, -C1 doğmaz; geçmiş soy tablosundadır (T5).

import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { BASKA_NUMARA } from './artan-kurallar.ts';
import { binde, bindenMetin, iptalKartIletisi, KALITE_DURUMU_ADI } from './kurallar.ts';
import type { IptalKart } from './kurallar.ts';
import { YUVARLAMA, type GirdiPayi } from './hatali-pay-kurallar.ts';

// I ve O rakamla, K/H/W kalite ekleriyle karışmasın diye atlanır (V4): 21 harf.
export const LOT_HARFLERI = 'ABCDEFGJLMNPQRSTUVXYZ' as const;
const TABAN = LOT_HARFLERI.length;
// İki harfe kadar (A..Z, AA..ZZ): ek sütununun biçimi bunu taşır.
export const LOT_HARF_SIRASI_EN_COK = TABAN + TABAN * TABAN;

export type LotEkTuru = 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework';

// Kökün ek sayaçları (stok_refakat_partisi.son_harf_sira, k_sira, h_sira, w_sira).
export interface KokSayaclari { harf: number; k: number; h: number; w: number }
export const BOS_SAYACLAR: KokSayaclari = { harf: 0, k: 0, h: 0, w: 0 };

// 1 -> A, 21 -> Z, 22 -> AA, 23 -> AB ... (iki basamaklı harf dizisi). Sınır dışında null: çağıran reddeder.
export function harfEki(sira: number): string | null {
  if (!Number.isInteger(sira) || sira < 1 || sira > LOT_HARF_SIRASI_EN_COK) return null;
  if (sira <= TABAN) return LOT_HARFLERI[sira - 1]!;
  const n = sira - TABAN - 1;
  return LOT_HARFLERI[Math.floor(n / TABAN)]! + LOT_HARFLERI[n % TABAN]!;
}

export const lotNoEkli = (kokNo: string, ek: string): string => `${kokNo}-${ek}`;
// 4620 D5c, 4694 b: hatalı parçanın lotu kalite kararını bekler; stok taşımaz (parça stoğa kalite kararında girer, D5d). Numarası kökte
// ilk hatalıda -H, sonrakilerde -H02, -H03'tür: baştaki sıfır onu eski kuralın hurda lotundan (-H1) ayırır. Eski -K'ler numarasını korur.
export const karantinaLotuMu = (lotNo: string | null): boolean => lotNo !== null && /-(K[0-9]+|H|H0[0-9]+)$/.test(lotNo);
export const KARANTINA_SECENEGI = 'Kalite kararı bekliyor.';
export const KURUL_SECENEGI = 'Kurul imzasında; imzalar bitince karar uygulanır.';
export const KARANTINA_BEKLER = 'Lot kalite kararı bekliyor (hatalı parça); kalite kararından önce teslim edilmez, bölünmez.';

// ---- D5d: kalite eki lotlarının durumu (KURGU 4620 madde 5, T5) --------------------------------------------------------------------
// Hatalı lotu kararla kapanır: hurdada kendisi hurda lotudur (eski -K'den ayrı -H1 doğar), reworkte -W doğar; kabul ve red alt lot
// doğurmaz. Hurda lotu hareket etmez; -W rework parçasının lotudur, öteki lotlar gibi yürür. Durum numaranın ekinden ve karar sütunundan okunur.
export const hurdaLotuMu = (lotNo: string | null): boolean => lotNo !== null && /-H[1-9][0-9]*$/.test(lotNo);
// 4694 b: yeni numaralı hatalı lotu (-H, -H02); hurda kararında ikinci lot doğmaz.
export const hataliLotuMu = (lotNo: string | null): boolean => karantinaLotuMu(lotNo) && !/-K[0-9]+$/.test(lotNo!);
export const reworkLotuMu = (lotNo: string | null): boolean => lotNo !== null && /-W[0-9]+$/.test(lotNo);
export const KALITE_KARARI_ADI: Readonly<Record<string, string>> = { hurda: 'hurda', red: 'red', rework: 'rework', kabul: 'kabul', sartli_kabul: 'şartlı kabul' };
export const HURDA_LOTU = 'Hurda lotu; teslim edilmez, bölünmez, işe alınmaz.';
export const kararliKarantina = (karar: string): string => `Lot kalite kararıyla kapandı (${KALITE_KARARI_ADI[karar] ?? karar}); teslim edilmez, bölünmez.`;
export type KaliteLotu = 'kalitede' | 'kapandi' | 'hurda' | 'rework';
export function kaliteLotu(lotNo: string | null, kaliteKarari: string | null | undefined): KaliteLotu | null {
  if (karantinaLotuMu(lotNo)) return kaliteKarari == null ? 'kalitede' : kaliteKarari === 'hurda' && hataliLotuMu(lotNo) ? 'hurda' : 'kapandi';
  if (hurdaLotuMu(lotNo)) return 'hurda';
  return reworkLotuMu(lotNo) ? 'rework' : null;
}
// Kartsız girilen hatalı parçanın lot adayları. Kolun kendi lotu varken üst işin aynı istasyonda duran ama bu adımda sayılmamış lotu aday
// değildir: kolun parçası kendi lotundadır, sorulsa kişi yalnız onu seçebilirdi.
export interface HataliLotAdayi { lotNo: string; kendi: boolean; sayildi: boolean; malzemeId: number }
// İstasyonda öteki dalın ya da yan malzemenin lotu da durabilir: parçanın malzemesi biliniyorsa onlar aday değildir.
// artikta: içinde yalnız yuvarlama artığı kalan lotlar (5770); parça duran başka lot varken onlar sorulmaz.
export function hataliLotAdaylari(bulunan: ReadonlyMap<number, HataliLotAdayi>, malzemeler: ReadonlySet<number>, artikta: ReadonlySet<number> = new Set()): Map<number, string> {
  const uygunlar = [...bulunan].filter(([, l]) => malzemeler.size === 0 || malzemeler.has(l.malzemeId)), dolu = uygunlar.filter(([id]) => !artikta.has(id));
  const lotlar = dolu.length > 0 ? dolu : uygunlar;
  const kendiVar = lotlar.some(([, l]) => l.kendi);
  return new Map(lotlar.filter(([, l]) => !kendiVar || l.kendi || l.sayildi).map(([id, l]) => [id, l.lotNo]));
}
// Lotta duran, bir parçaya yetmiyorsa ve yuvarlama kadarsa parça değil, bölünme artığıdır. Payı bilinmeyen adımda karar verilmez.
export function artikLotlar(duran: readonly { id: number; miktar: string }[], pay: readonly GirdiPayi[], adet: number): Set<number> {
  const enAz = pay.reduce<bigint | null>((m, k) => (m === null || k.miktar < m ? k.miktar : m), null);
  return new Set(enAz === null ? [] : duran.filter((d) => binde(d.miktar) <= YUVARLAMA && binde(d.miktar) * BigInt(adet) < enAz).map((d) => d.id));
}
// Hatalı parçanın aranacağı malzemeler: parça ilerleyen malzemenin lotundadır (4706); adımdaki parça onu içermiyorsa kendi malzemesinin. İşte
// birbirinin yerine geçen kartlar aynı malzemedir: değişimden önce verilen lot da parçanın olabilir. Boş: parçanın malzemesi bilinmiyor.
export function parcaninMalzemeleri(parcada: readonly number[], tasinan: number | null, ikameler: readonly { anaMalzemeNo: number; alternatifMalzemeNo: number }[]): ReadonlySet<number> {
  const malzemeler = new Set(tasinan !== null && parcada.includes(tasinan) ? [tasinan] : parcada);
  for (let once = -1; once !== malzemeler.size;) {
    once = malzemeler.size;
    for (const i of ikameler) if (malzemeler.has(i.anaMalzemeNo) || malzemeler.has(i.alternatifMalzemeNo)) malzemeler.add(i.anaMalzemeNo).add(i.alternatifMalzemeNo);
  }
  return malzemeler;
}
// 4752: hatalı ya da hurda lotuyla iş başlatılmaz, sayım girilmez; stok taşımaz, girdi sağlam lottan düşerdi. Kabul edilen parçanın
// etiketi hatalı lotunda kalır, parça geçerlidir.
export const HATALI_LOTLA_CALISILMAZ = (durum: string): string =>
  `Bu lot hatalı parçanın lotu (${durum}); onunla çalışılmaz. Sağlam parçaların lotunu seçin ya da kartını okutun.`;
export function calisilanLotEngeli(lotNo: string | null, kaliteKarari: string | null | undefined): string | null {
  const l = kaliteLotu(lotNo, kaliteKarari);
  if (l === null || l === 'rework' || kaliteKarari === 'kabul' || kaliteKarari === 'sartli_kabul') return null;
  return HATALI_LOTLA_CALISILMAZ(l === 'kalitede' ? 'karar bekliyor' : l === 'hurda' ? 'hurda' : KALITE_KARARI_ADI[kaliteKarari!] ?? kaliteKarari!);
}
// D6 (T6): birleşen lotun eski kartı teslim, bölme, iş emri ve -K kaynağı olamaz; stok birleştiği lottadır.
export const BIRLESMIS_LOT = 'Lot başka lota birleşti; birleştiği lotun kartını okutun.';
// Lotun kalite ekinden doğan engel (teslim, bölme, iş emri); yoksa null. Kısa metin Okut seçeneklerinde.
export function kaliteLotuEngeli(lotNo: string | null, kaliteKarari: string | null | undefined): { ileti: string; kisa: string } | null {
  switch (kaliteLotu(lotNo, kaliteKarari)) {
    case 'kalitede': return { ileti: KARANTINA_BEKLER, kisa: KARANTINA_SECENEGI };
    case 'kapandi': return { ileti: kararliKarantina(kaliteKarari!), kisa: 'Kalite kararıyla kapandı.' };
    case 'hurda': return { ileti: HURDA_LOTU, kisa: 'Hurda lotu.' };
    case 'rework':
    case null: return null;
  }
}

export type SonrakiEk = { tamam: true; ek: string; sayaclar: KokSayaclari } | { tamam: false; neden: string };

// Kökün sayaçlarından sıradaki ek. Kalite ekleri kök başına ayrı sayılır: ilk hatalı -H, ikinci -H02 (H sayacı); reworkte doğan -W1 kökün
// W sayacından alır (karar hatalı lotunun soyuna yazılır). Eski -K'nin hurda kararı -H<n> doğurur; H sayacı ortak olduğundan sıra çakışmaz.
export function sonrakiEk(s: KokSayaclari, tur: LotEkTuru): SonrakiEk {
  if (tur === 'bolme' || tur === 'birlesme') {
    const ek = harfEki(s.harf + 1);
    if (ek === null) return { tamam: false, neden: `Lotun harf eki bitti (${String(LOT_HARF_SIRASI_EN_COK)} bölme ve birleşme). Yeni lot kökten açılmalı.` };
    return { tamam: true, ek, sayaclar: { ...s, harf: s.harf + 1 } };
  }
  if (tur === 'rework') return { tamam: true, ek: `W${String(s.w + 1)}`, sayaclar: { ...s, w: s.w + 1 } };
  const h = s.h + 1;
  return { tamam: true, ek: tur === 'hurda' ? `H${String(h)}` : h === 1 ? 'H' : `H0${String(h)}`, sayaclar: { ...s, h } };
}

// ---- 4694 b: hatalı ayrılınca kalan sağlamların numarası değişir (0001 -> 0001-A) --------------------------------------------------
// Numara değişmezse hatalı lotu yine doğar; neden operatöre yazılır ve iz kalır. Değişmeme nedenleri: yoldaki ya da teslim için ayrılmış
// parça eski numarayla gider; hazırlık isteği yerindeki lota bakar; eksi satır taşınmaz; -W numarası rework niteliğini taşır.
export interface NumaraDurumu { rework: boolean; yoldaki: string | null; ayrilan: boolean; hazirlikta: boolean; eksi: boolean }
export function numaraDegismezNedeni(d: NumaraDurumu): string | null {
  if (d.rework) return 'rework lotu numarasını korur';
  if (d.yoldaki !== null) return `lot yolda (${d.yoldaki})`;
  if (d.ayrilan) return 'lotun bir kısmı teslim için ayrılmış';
  if (d.hazirlikta) return 'lot hazırlık yerinde';
  return d.eksi ? 'lotun eksiye düşmüş stoğu var' : null;
}
export const numaraDegismedi = (lotNo: string, neden: string): string => `${lotNo} numarası değişmedi: ${neden}.`;
export const numaraDegisti = (eski: string, yeni: string): string => `Sağlam parçaların lotu artık ${yeni}; ${eski} kartı kapandı.`;

// ---- Hazırlıkta doğum (D2, madde 11a) -------------------------------------------------------------------------------------------
// Biten hazırlık listesinde her lotlu isteğin karşılanan miktarı, aynı malzemenin toplanan adımlarına sırayla dağıtılır; her (adım, emir)
// parçası bir üretim lotudur (çift doğum anahtarı, T3). Aynı emrin aynı adımdan iki isteği tek lotta birleşir. Parça toplamı karşılanan
// toplamına eşittir ve hiçbir adımın toplananını aşmaz (Risk madde 11 notu 3). Miktarlar bin katı tam sayıdır (binde).
export interface LotAdimi { adimId: number; malzemeId: number; partiId: number | null; toplanan: bigint }
export interface LotIstegi { istekId: number; malzemeId: number; uretimEmriId: number; karsilanan: bigint }
export interface LotParcasi { adimId: number; malzemeId: number; partiId: number | null; uretimEmriId: number; miktar: bigint }
export function lotDagilimi(adimlar: readonly LotAdimi[], istekler: readonly LotIstegi[]): LotParcasi[] {
  const kalan = adimlar.map((a) => ({ ...a, kalan: a.toplanan > 0n ? a.toplanan : 0n }));
  const parcalar = new Map<string, LotParcasi>();
  for (const i of istekler) {
    let istenen = i.karsilanan;
    for (const a of kalan) {
      if (istenen <= 0n) break;
      if (a.malzemeId !== i.malzemeId || a.kalan <= 0n) continue;
      const m = a.kalan < istenen ? a.kalan : istenen;
      a.kalan -= m;
      istenen -= m;
      const anahtar = `${String(a.adimId)}:${String(i.uretimEmriId)}`;
      const p = parcalar.get(anahtar);
      if (p) p.miktar += m;
      else parcalar.set(anahtar, { adimId: a.adimId, malzemeId: a.malzemeId, partiId: a.partiId, uretimEmriId: i.uretimEmriId, miktar: m });
    }
  }
  return [...parcalar.values()];
}
export const LOT_AKISI_ESKI_YOL = 'Bu emirde malzeme kartı verişte kendiliğinden açılır; malzemeyi Teslim et ile verin.';
// Lot akışındaki işe verilemeyen parçanın nedeni: karar bekleyen ve reddedilmiş malzemeden, işlenmiş parçadan lot doğmaz.
export function lotDogmazNedeni(t: { statuId?: number | null; kalite?: KaliteDurumu }): string {
  if (t.kalite === 'karar_bekliyor') return 'Kararı bekleyen malzeme bu işe verilemez; önce kalite kararı verilsin.';
  if (t.kalite === 'red') return 'Reddedilmiş malzeme bu işe verilemez; önce kalite kararı verilsin.';
  if (t.statuId !== undefined && t.statuId !== null) return 'İşlenmiş parça bu işe malzeme olarak verilemez; parça işin kendi malzeme kartıyla taşınır.';
  return LOT_AKISI_ESKI_YOL;
}
export const LOT_HEDEFI_ISTASYON = 'Üretim lotu depoda hazırlanır; teslim yerini depo konumu seçin. İstasyona Okut > Teslim et ile gider.';
export const LOT_KARISIK_LISTE = 'Üretim lotu istekleri ile eski akıştaki istekler aynı listede hazırlanmaz; ayrı liste açın.';

// ---- D4: lot bazlı teslim et / teslim al (KURGU 4620 madde 9-10, T1, T4) ------------------------------------------------------------
// Kartla teslimde lotun stoğu lotun kendi partisindedir; yoldaki lot ikinci kez gönderilmez (önce alınır ya da geri çekilir, 409).
export function uretimLotuTeslimEngeli(
  l: { durum: 'acik' | 'iptal'; malzemeId: number; uretimEmriId: number; lotPartisi: number | null; yoldaki: { no: string } | null; uretimLotNo?: string | null; kaliteKarari?: string | null;
    birlestigiRefakatPartisiId?: number | null } & IptalKart,
  g: { malzemeId: number; partiId: number | null | undefined; uretimEmriId: number | null | undefined },
): { ileti: string; cakisma: boolean } | null {
  const red = (ileti: string) => ({ ileti, cakisma: false });
  if (l.durum === 'iptal') return red(iptalKartIletisi(l));
  if (l.birlestigiRefakatPartisiId != null) return red(BIRLESMIS_LOT);
  const kalite = kaliteLotuEngeli(l.uretimLotNo ?? null, l.kaliteKarari);
  if (kalite !== null) return red(kalite.ileti);
  if (g.malzemeId !== l.malzemeId) return red('Malzeme malzeme kartındakiyle aynı değil.');
  if (g.uretimEmriId !== undefined && g.uretimEmriId !== null && g.uretimEmriId !== l.uretimEmriId) return red('Emir malzeme kartındakiyle aynı değil.');
  if (l.lotPartisi === null) return red('Lotun stoğu yok; lot kaynak lotunu bekliyor.');
  if (g.partiId !== undefined && g.partiId !== null && g.partiId !== l.lotPartisi) return red('Lot malzeme kartındakiyle aynı değil.');
  if (l.yoldaki !== null) return { ileti: `Lot yolda (${l.yoldaki.no}); önce alınsın ya da geri çekilsin.`, cakisma: true };
  return null;
}
// T1 (lot tek yerde, tek durumda): lotun bütünü gider. D5: gönderilen satır lotun tek satırıysa ve miktar ondan azsa giden kısım
// bölünür (yeni harf, yeni kart). Durdur (Risk D4 soru 1, D5 plan): lot başka yerde ya da aynı yerde başka statü/kalitede de payı
// varken bölme hangi miktarın hangi alt lota ait olduğunu soy tablosuna doğru yazamaz; gönderilen satırda olmayan pay nedeniyle yazılır.
export interface LotBakiyesi { konumId: number; statuId: number | null; kaliteDurumu: string; miktar: bigint }
export type LotGonderimi = { tur: 'tamami' } | { tur: 'bolme' } | { tur: 'red'; ileti: string };
const ayniSatir = (b: LotBakiyesi, g: { konumId: number; statuId: number | null; kaliteDurumu: string }): boolean =>
  b.konumId === g.konumId && b.statuId === g.statuId && b.kaliteDurumu === g.kaliteDurumu;
function karisikNedeni(dolu: readonly LotBakiyesi[], g: { konumId: number; statuId: number | null; kaliteDurumu: string }): string | null {
  const baska = dolu.filter((b) => !ayniSatir(b, g));
  if (baska.length === 0) return null;
  return baska.some((b) => b.konumId !== g.konumId) ? 'Lotun bir kısmı başka yerde.' : 'Lotun bir kısmı bu yerde başka durumda (statü ya da kalite).';
}
export function lotGonderimi(bakiyeler: readonly LotBakiyesi[], g: { konumId: number; statuId: number | null; kaliteDurumu: string; miktar: bigint }): LotGonderimi {
  const dolu = bakiyeler.filter((b) => b.miktar > 0n);
  const toplam = dolu.reduce((t, b) => t + b.miktar, 0n);
  const neden = karisikNedeni(dolu, g);
  if (neden === null && toplam > 0n) {
    if (g.miktar === toplam) return { tur: 'tamami' };
    if (g.miktar > 0n && g.miktar < toplam) return { tur: 'bolme' };
  }
  // Eksik alınan ya da iptal edilen teslimin kalanı: işlenmemiş malzemenin burada duran satırının bütünü gider, hangi miktar olduğu bellidir.
  const burada = dolu.find((b) => ayniSatir(b, g));
  if (g.statuId === null && burada?.miktar === g.miktar && dolu.every((b) => b === burada || b.konumId !== g.konumId)) return { tur: 'bolme' };
  return { tur: 'red', ileti: `Lotun tamamı gönderilir (${bindenMetin(toplam)}).${neden === null ? '' : ` ${neden}`} Kısmi teslim yalnız lot tek yerde ve tek durumdayken bölünerek yapılır.` };
}
// Elle bölme: lotun o malzemede tek dolu satırı olmalı; miktar sıfırdan büyük, satırdan küçük. Döner: bölünecek satır ya da neden.
export function lotBolmeSatiri(bakiyeler: readonly LotBakiyesi[], miktar: bigint): { satir: LotBakiyesi } | { ileti: string } {
  const dolu = bakiyeler.filter((b) => b.miktar > 0n);
  if (dolu.length === 0) return { ileti: 'Lotun stoğu yok; bölünecek miktar yok.' };
  const ilk = dolu[0]!;
  const neden = karisikNedeni(dolu, ilk);
  if (neden !== null) return { ileti: `${neden} Lot yalnız tek yerde ve tek durumdayken bölünür.` };
  if (miktar <= 0n || miktar >= ilk.miktar) return { ileti: `Bölme lotun tamamından (${bindenMetin(ilk.miktar)}) az ve sıfırdan büyük olur.` };
  return { satir: ilk };
}

// ---- D4b: Okut'ta lot kartının üç seçeneği (KURGU 4620 madde 9, ön izleme tur 3 A) ------------------------------------------------
// Uymayan seçenek kapalıdır, metni nedenidir; açık olanın metni ne olacağıdır. Önerilen bugünkü ana eylemdir (sıra değişmez).
export interface LotSecenegi { acik: boolean; metin: string }
export type LotAnaEylemi = 'teslim-al' | 'isi-ac' | 'ise-git' | 'teslim-et';
export function uretimLotuSecenekleri(k: {
  kartAcik: boolean; gelen: { hedef: string | null; miktar: string } | null; yoldaki: { hedef: string | null } | null;
  yerVar: boolean; stoklu: boolean; istasyonda: boolean; baslamis: boolean; siradaki: string | null; anaEylem: LotAnaEylemi; kaliteEngeli?: string | null;
  // Malzemesi bitmiş lotta ne olduğu (islenmisLotMetni); verilmezse lota hiç stok girmemiş sayılır.
  islendi?: string | null;
}): { isEmri: LotSecenegi; teslimEt: LotSecenegi; teslimAl: LotSecenegi; onerilen: 'is-emri' | 'teslim-et' | 'teslim-al' } {
  const kapali = (metin: string): LotSecenegi => ({ acik: false, metin });
  const stoksuz = k.islendi ?? 'Lotun stoğu yok.';
  const yolda = k.yoldaki === null ? null : `Lot ${k.yoldaki.hedef ?? 'başka bir yer'} için yolda.`;
  const teslimAl = k.gelen !== null ? { acik: true, metin: `${k.gelen.hedef ?? 'Buraya'} için yolda · ${k.gelen.miktar}` } : kapali(yolda ?? 'Bu yere yolda değil.');
  const teslimEt = !k.kartAcik ? kapali('Kart kapalı.') : k.kaliteEngeli != null ? kapali(k.kaliteEngeli) : k.yoldaki !== null ? kapali('Lot yolda; önce teslim alınsın.')
    : !k.stoklu ? kapali(stoksuz) : !k.yerVar ? kapali('Lot senin yerinde değil.')
    : { acik: true, metin: k.siradaki === null ? 'Nereye: istasyon ya da yer okut.' : `Sıradaki: ${k.siradaki}` };
  const isEmri = !k.kartAcik ? kapali('Kart kapalı.') : k.kaliteEngeli != null ? kapali(k.kaliteEngeli) : k.yoldaki !== null ? kapali('Lot yolda; önce teslim alınsın.')
    : k.istasyonda ? { acik: true, metin: k.baslamis ? 'İşe geç' : 'İşi aç' }
    : kapali(k.stoklu ? 'Lot bir istasyonunda değil; önce istasyona teslim edilir.' : stoksuz);
  const onerilen = k.anaEylem === 'teslim-al' ? 'teslim-al' : k.anaEylem === 'teslim-et' ? 'teslim-et' : 'is-emri';
  return { isEmri, teslimEt, teslimAl, onerilen };
}
export const islenmisLotMetni = (siradaki: { opNo: number; ad: string } | null): string =>
  siradaki === null ? 'Bu malzeme işlendi; emrin adımları bitti.' : `Bu malzeme işlendi; sıradaki adım OP ${String(siradaki.opNo)} ${siradaki.ad}.`;

// ---- D6: elle birleştirme (KURGU 4620 madde 2 a, 6, T9; Risk D6 plan soru 1-2) ----------------------------------------------------
// Durdur (neden: lot tek konum, tek statü ve tek kalite taşır; aksi toplam çift sayılır ya da soy yanlış yazılır). Aynı emir ve aynı
// kaynak malzeme lotu (döküm) zorunlu (madde 2 a); revler ve atlanan adımlar aynı; her lotun stoğu her malzemede tek satırda ve bu satır
// lotlar arasında aynı. Farklı kökten gelen lotlar birleşir; ama kökleri farklı hazırlık listesinden doğduysa ya da biri hazırlık yerinde
// duruyorsa durur: hazırlık isteği kökün soyundaki bakiyeye bakar, başka köke geçen stok isteği erken kapatırdı.
export const BIRLESME_EN_COK = 20;
export interface BirlesecekLot {
  id: number; lotNo: string; uretimEmriId: number; malzemeId: number; kaynakPartiId: number | null; rotaRevizyonuId: number | null;
  mamulRevizyonu: string | null; atlananAdimlar: readonly number[]; durum: 'acik' | 'iptal'; birlesti: boolean; kaliteKarari: string | null;
  yoldaki: string | null; kokId: number; toplamaId: number | null; hazirlikta: boolean;
  stok: readonly { malzemeId: number; satirlar: readonly LotBakiyesi[] }[];
}
export type BirlesmeEngeli = { ileti: string; cakisma: boolean };
// D7c2b (Ana lota kat): -W ana lota yalnız aynı son adımdayken katılır; kolun emri ana emre katılmış olmalıdır. Servis kilitten sonra doldurur.
export interface ReworkKatilimi { katilanEmirler: ReadonlySet<number>; sonAdimlar: ReadonlyMap<number, { opNo: number | null; belirsiz: boolean }> }
export const reworkAyriSurer = (opNo: number | null): string =>
  `${opNo === null ? 'Ana lot henüz adım bitirmedi' : `Ana lotun son adımı OP${String(opNo)}`}; -W bu adımda değil, kalan adımlarla ayrı sürer.`;
export const REWORK_ADIMI_BELIRSIZ = 'Lotlardan birinin son adımı belirsiz; -W ana lota katılmaz, ayrı sürer.';
export const REWORK_ANA_LOT_YOK = 'Rework lotu yalnız ana emrin lotuna katılır; ana lotu da seçin.';
// Yeni lotun üstü: -W varsa ana emrin en küçük kimlikli lotu (yeni lot ana emirde ve ana lotun kökünde doğar), yoksa en küçük kimlik.
export function birlesmeUstu<T extends Pick<BirlesecekLot, 'id' | 'lotNo' | 'kaliteKarari'>>(lotlar: readonly T[]): T {
  const ana = lotlar.filter((l) => kaliteLotu(l.lotNo, l.kaliteKarari) !== 'rework');
  return (ana.length > 0 ? ana : lotlar).reduce((a, b) => (b.id < a.id ? b : a));
}
const satirAnahtari = (b: LotBakiyesi): string => `${String(b.konumId)}|${String(b.statuId)}|${b.kaliteDurumu}`;
export function birlesmeEngeli(lotlar: readonly BirlesecekLot[], rework?: ReworkKatilimi): BirlesmeEngeli | null {
  const red = (ileti: string): BirlesmeEngeli => ({ ileti, cakisma: false });
  if (lotlar.length < 2) return red('Birleştirmek için en az iki lot seçin.');
  if (lotlar.length > BIRLESME_EN_COK) return red(`Bir seferde en çok ${String(BIRLESME_EN_COK)} lot birleşir.`);
  if (new Set(lotlar.map((l) => l.id)).size !== lotlar.length) return red('Aynı lot iki kez seçildi.');
  for (const l of lotlar) {
    if (l.durum === 'iptal') return red(`${l.lotNo}: malzeme kartı iptal edilmiş.`);
    if (l.birlesti) return { ileti: `${l.lotNo}: lot az önce başka lota birleşti; yeniden seçin.`, cakisma: true };
    const kalite = kaliteLotu(l.lotNo, l.kaliteKarari);
    if (kalite !== null && (kalite !== 'rework' || rework === undefined)) return red(`${l.lotNo}: ${kaliteLotuEngeli(l.lotNo, l.kaliteKarari)?.ileti ?? 'Rework lotu birleştirilmez.'}`);
    if (l.yoldaki !== null) return { ileti: `${l.lotNo}: lot yolda (${l.yoldaki}); önce alınsın ya da geri çekilsin.`, cakisma: true };
    const dolu = l.stok.map((s) => ({ ...s, satirlar: s.satirlar.filter((b) => b.miktar > 0n) })).filter((s) => s.satirlar.length > 0);
    if (dolu.length === 0) return red(`${l.lotNo}: lotun stoğu yok.`);
    if (dolu.some((s) => s.satirlar.length > 1)) return red(`${l.lotNo}: lot birden çok yerde ya da durumda; önce tek yere toplansın.`);
  }
  const ilk = birlesmeUstu(lotlar);
  const reworkler = lotlar.filter((l) => kaliteLotu(l.lotNo, l.kaliteKarari) === 'rework');
  if (reworkler.includes(ilk) && rework !== undefined) return red(REWORK_ANA_LOT_YOK);
  const ayniEmir = (l: BirlesecekLot): boolean =>
    l.uretimEmriId === ilk.uretimEmriId || (rework !== undefined && reworkler.includes(l) && rework.katilanEmirler.has(l.uretimEmriId));
  const tekSatir = (l: BirlesecekLot): Map<number, string> =>
    new Map(l.stok.flatMap((s) => s.satirlar.filter((b) => b.miktar > 0n).map((b) => [s.malzemeId, satirAnahtari(b)] as const)));
  const ilkSatir = tekSatir(ilk);
  for (const l of lotlar.filter((x) => x !== ilk)) {
    if (!ayniEmir(l)) return red(`${l.lotNo}: başka emrin lotu; yalnız aynı emrin lotları birleşir.`);
    if (l.malzemeId !== ilk.malzemeId || l.kaynakPartiId !== ilk.kaynakPartiId) return red(`${l.lotNo}: malzeme ya da malzeme lotu (döküm) farklı.`);
    if (l.rotaRevizyonuId !== ilk.rotaRevizyonuId || l.mamulRevizyonu !== ilk.mamulRevizyonu || l.atlananAdimlar.join(',') !== ilk.atlananAdimlar.join(',')) {
      return red(`${l.lotNo}: rota ya da mamul revizyonu farklı.`);
    }
    const s = tekSatir(l);
    if (s.size !== ilkSatir.size || [...s.keys()].some((m) => !ilkSatir.has(m))) return red(`${l.lotNo}: lotlardaki malzemeler farklı.`);
    if ([...s].some(([m, a]) => ilkSatir.get(m) !== a)) return red(`${l.lotNo}: yer, son operasyon (statü) ya da kalite durumu farklı.`);
  }
  // Yer, statü ve emir uyduktan sonra: -W ana lotla aynı son adımda olmalı (Risk D7c2b: kilit altında yeniden okunur).
  if (reworkler.length > 0 && rework !== undefined) {
    const adim = (l: BirlesecekLot) => rework.sonAdimlar.get(l.id) ?? { opNo: null, belirsiz: true };
    if (lotlar.some((l) => adim(l).belirsiz)) return { ileti: REWORK_ADIMI_BELIRSIZ, cakisma: true };
    if (lotlar.some((l) => adim(l).opNo !== adim(ilk).opNo)) return { ileti: reworkAyriSurer(adim(ilk).opNo), cakisma: true };
  }
  if (new Set(lotlar.map((l) => l.kokId)).size > 1) {
    if (new Set(lotlar.map((l) => l.toplamaId)).size > 1) return red('Lotlar farklı hazırlık listelerinden doğdu; birleşmez.');
    const h = lotlar.find((l) => l.hazirlikta);
    if (h !== undefined) return red(`${h.lotNo}: lot hazırlık yerinde; önce teslim edilsin.`);
  }
  return null;
}
// Soy satırının miktarı (UNIQUE üst, alt, tür: lot başına tek satır; miktar > 0): kart malzemesindeki miktar, o malzemede yoksa ilk stoklu
// malzemeninki.
export function birlesmeSoyMiktari(l: Pick<BirlesecekLot, 'malzemeId' | 'stok'>): bigint {
  const toplam = (s: { satirlar: readonly LotBakiyesi[] }): bigint => s.satirlar.reduce((t, b) => t + (b.miktar > 0n ? b.miktar : 0n), 0n);
  const kart = l.stok.find((s) => s.malzemeId === l.malzemeId);
  if (kart !== undefined && toplam(kart) > 0n) return toplam(kart);
  return l.stok.map(toplam).find((m) => m > 0n) ?? 0n;
}

// ---- D7d3: sahipsiz lotu yeni emre bağlama (KURGU 4620 madde 9 a; Risk D7d3 plan koşul 1-4) ---------------------------------------
// Durdur (neden: yanlış emre bağlı lot sayımı, soyu ve rezerveyi kalıcı bozar, parça iki emirde sayılır). Lota ait koşullar (lotDevirEngeli)
// sahipsiz listesinde de gösterilir (MRP aynı sonucu okur); hedefe ait koşullar (hedefDevirEngeli) yalnız bağlamada. Servis kilitlerden
// sonra okunan durumla çağırır (Risk koşul 1).
export interface DevredilecekLot {
  lotNo: string; durum: 'acik' | 'iptal'; birlesti: boolean; kaliteKarari: string | null; yoldaki: string | null; rezerveli: boolean;
  emirAcik: boolean | null; urunMalzemeNo: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null;
  stok: readonly { malzemeId: number; satirlar: readonly LotBakiyesi[] }[];
}
export interface DevirAdimi { opNo: number | null; belirsiz: boolean }
export interface DevirHedefi { acik: boolean; urunMalzemeNo: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null }
export const LOT_EMRI_ACIK = 'Lotun emri açık; fazla üretim bu yoldan başka emre bağlanmaz.';
// sonrasiVar: lotun emrinde son adımından sonra gelen adım var; numara sıra olmadığından çağıran öncüllere bakar.
export function lotDevirEngeli(l: DevredilecekLot, sonAdim: DevirAdimi, sonrasiVar: boolean): BirlesmeEngeli | null {
  const red = (ileti: string): BirlesmeEngeli => ({ ileti, cakisma: false });
  const cak = (ileti: string): BirlesmeEngeli => ({ ileti, cakisma: true });
  if (l.durum === 'iptal') return red(`${l.lotNo}: malzeme kartı iptal edilmiş.`);
  if (l.birlesti) return cak(`${l.lotNo}: lot başka lota birleşti ya da devredildi; o lotu seçin.`);
  if (kaliteLotu(l.lotNo, l.kaliteKarari) !== null) return red(`${l.lotNo}: kalite eki lotu (-K, -H, -W) başka emre bağlanmaz.`);
  if (l.yoldaki !== null) return cak(`${l.lotNo}: lot yolda (${l.yoldaki}); önce alınsın ya da geri çekilsin.`);
  const dolu = l.stok.map((s) => s.satirlar.filter((b) => b.miktar > 0n)).filter((s) => s.length > 0);
  if (dolu.length === 0) return red(`${l.lotNo}: lotun stoğu yok.`);
  const satirlar = dolu.flat();
  if (dolu.some((s) => s.length > 1) || new Set(satirlar.map((b) => b.konumId)).size > 1) return red(`${l.lotNo}: lot birden çok yerde ya da durumda; önce tek yere toplansın.`);
  const kalite = satirlar.find((b) => b.kaliteDurumu !== 'serbest');
  if (kalite !== undefined) return cak(`${l.lotNo}: lotun kalitesi serbest değil (${LOT_KALITESI_ADI[kalite.kaliteDurumu] ?? kalite.kaliteDurumu}); kalite kararından sonra bağlanır.`);
  if (l.rezerveli) return cak(`${l.lotNo}: lotun stoğu teslim için ayrılmış; önce teslim sonuçlansın.`);
  if (l.emirAcik === null) return red(`${l.lotNo}: lotun emri bulunamadı.`);
  if (l.emirAcik) return cak(`${l.lotNo}: ${LOT_EMRI_ACIK}`);
  if (sonAdim.belirsiz) return cak(`${l.lotNo}: lotun son adımı belirsiz (birden çok adımda sayılmış); bağlanmaz.`);
  if (sonAdim.opNo !== null && !sonrasiVar) return cak(`${l.lotNo}: lot son adımı (OP${String(sonAdim.opNo)}) bitirmiş; mamul stoktan sevk edilir.`);
  return null;
}
const LOT_KALITESI_ADI: Readonly<Record<string, string>> = KALITE_DURUMU_ADI;
// hal null: lotun stoğu operasyon hâli taşımıyor; parçanın nereden çıktığı bilinmediğinden iki revizyon aynı olmalıdır.
export function hedefDevirEngeli(l: DevredilecekLot, h: DevirHedefi, hal: { beklemiyor: string | null; ayniNumara: boolean } | null): BirlesmeEngeli | null {
  if (!h.acik) return { ileti: 'Hedef emir açık değil (bitti ya da iptal); lot bağlanmaz.', cakisma: true };
  if (l.urunMalzemeNo === null || h.urunMalzemeNo === null || l.urunMalzemeNo !== h.urunMalzemeNo) return { ileti: `${l.lotNo}: lot başka ürünün; yalnız aynı ürünün emrine bağlanır.`, cakisma: false };
  // Risk D7d3 koşul 2: bilinmeyen revizyon eşit sayılmaz.
  if (l.rotaRevizyonuId === null || h.rotaRevizyonuId === null) return { ileti: `${l.lotNo}: rota revizyonu bilinmiyor; lot bu emre bağlanmaz.`, cakisma: true };
  if (hal !== null && hal.beklemiyor !== null) return { ileti: `${l.lotNo}: ${hal.beklemiyor}`, cakisma: true };
  if (hal !== null && !hal.ayniNumara) return { ileti: `${l.lotNo}: ${BASKA_NUMARA}`, cakisma: true };
  if (hal === null && l.rotaRevizyonuId !== h.rotaRevizyonuId) return { ileti: `${l.lotNo}: lotun rota revizyonu emrinkinden farklı; lot bu emre bağlanmaz.`, cakisma: true };
  if (l.mamulRevizyonu === null || h.mamulRevizyonu === null) return { ileti: `${l.lotNo}: mamul revizyonu bilinmiyor; lot bu emre bağlanmaz.`, cakisma: true };
  if (l.mamulRevizyonu !== h.mamulRevizyonu) return { ileti: `${l.lotNo}: lotun mamul revizyonu (${l.mamulRevizyonu}) emrinkinden (${h.mamulRevizyonu}) farklı; lot bu emre bağlanmaz.`, cakisma: true };
  return null;
}
// Uyarı (Uyarıyla geç): lot adedi emrin lotlarla karşılanmamış adedini aşarsa ve hammadde ayrımının kaydığı (Risk koşul 2-3).
export function devirUyarisi(g: { lotAdedi: number | null; emirAdedi: number; emirLotAdedi: number; eksikPay: readonly { ad: string; miktar: bigint }[] }): string {
  const parcalar: string[] = [];
  if (g.lotAdedi !== null) {
    const kalan = Math.max(g.emirAdedi - g.emirLotAdedi, 0);
    if (g.lotAdedi > kalan) parcalar.push(`Lot ${String(g.lotAdedi)} adet, emrin lotsuz kalanı ${String(kalan)}; fazla ${String(g.lotAdedi - kalan)} adet emirde artar.`);
  }
  parcalar.push('Emrin hammadde ayrımı lotun bitirdiği adımlar kadar lotun statüsüne kaydı.');
  if (g.eksikPay.length > 0) parcalar.push(`Statüsüz ayrım yetmedi: ${g.eksikPay.map((e) => `${e.ad} ${bindenMetin(e.miktar)}`).join(', ')} düşülemedi.`);
  if (g.lotAdedi === null) parcalar.push('Lot adedi bilinmiyor; statüsüz ayrım düşülmedi.');
  return parcalar.join(' ');
}

// Bölünen parça adımdan geçmiş mi: malzemesi ve statüsü o adımın ya da sonraki bir adımın çıktısıysa evet; önceki adımın çıktısı ya da
// işlenmemiş malzemeyse hayır. Statüsüz rotada işlenmemiş malzeme ile adımın çıktısı ayırt edilemez: null (bilinmiyor).
export interface AdimCiktisi { malzemeId: number; statuId: number | null; kendisi: boolean; gecmis: boolean }
export function bolunenSayildiMi(ciktilar: readonly AdimCiktisi[], p: { malzemeId: number; statuId: number | null; islenmemis: boolean }): boolean | null {
  const uyan = ciktilar.filter((c) => c.malzemeId === p.malzemeId && c.statuId === p.statuId);
  if (!uyan.some((c) => c.gecmis)) return false;
  return p.islenmemis || uyan.some((c) => !c.gecmis) ? null : true;
}
