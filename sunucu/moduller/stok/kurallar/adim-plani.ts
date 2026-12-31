// Terminal üretim girişi: adımın girdisi ve çıktısı.
import type { KaliteDurumu, KoduDegisenKonum, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { binde } from './ortak.ts';
import { DORT_ONDALIK, enAzi } from './yardimci.ts';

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
// Adım girdisinin satırları; aynı malzeme iki satırdaysa sayım satır başına ayrı düşer.
export interface GirdiPayi { miktar: string; bolen?: number | undefined; oran?: GelenOrani | undefined }
// Bir parçanın yuvarlanmamış stok miktarı (0,0175 çubuk). Stok üç ondalıktır; yuvarlanmışına (0,018) bölünen 1,75 çubuk 97 parça çıkar.
export const birParca = (p: GirdiPayi): number => (Number(p.miktar) * (p.oran?.pay ?? 1)) / ((p.oran?.payda ?? 1) * Math.max(1, p.bolen ?? 1));
export const birParcaMetni = (paylar: readonly GirdiPayi[]): string => paylar.reduce((t, p) => t + birParca(p), 0).toFixed(9).replace(/\.?0+$/, '');
// Stoktaki miktar (binde) kaç parça. Üç ondalığa yuvarlamanın farkı tam parçayı bozmaz: 25 parça 0,437 ya da 0,438 durur, son parça 0,017.
export function parcaSayisi(miktar: bigint, birAdet: number): number {
  if (birAdet === 1) return Number(miktar) / 1000;
  const n = Number(miktar) / 1000 / birAdet, tam = Math.round(n);
  return Math.abs(n - tam) <= Math.min(0.49, Math.max(0.01, 0.0011 / birAdet)) ? tam : Math.round(n * 1000) / 1000;
}
// `onceki` adet sayıldıktan sonra gelen `adet` parçanın stok miktarı. Parça başına yuvarlanıp çarpılmaz: 0,0175 x 100 öyle 1,8 çıkar,
// sayım 1,75 düşer.
export const girdiMiktari = (paylar: readonly GirdiPayi[], adet: bigint, onceki: bigint): bigint =>
  adet <= 0n ? 0n : paylar.reduce((t, p) => t + birikimliMiktar(adet * 1000n, onceki * 1000n, p.miktar, p.bolen, p.oran), 0n);
// Adımda daha işlenecek `adet` parçanın miktarı: bütün işin miktarından sayımın düştüğü çıkar. Sağlam ve hurda ayrı yuvarlanıp düşer; öyle
// çıkarılmazsa malzemesi tam gelmiş iş sayım ortasında binde bir eksik görünür.
export function kalanGirdi(paylar: readonly GirdiPayi[], adet: bigint, sayilan: { saglam: number; hurda: number }): bigint {
  if (adet <= 0n) return 0n;
  const saglam = BigInt(sayilan.saglam), hurda = BigInt(sayilan.hurda);
  const kalan = girdiMiktari(paylar, saglam + hurda + adet, 0n) - girdiMiktari(paylar, saglam, 0n) - girdiMiktari(paylar, hurda, 0n);
  return kalan > 0n ? kalan : 0n;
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
// 5437: aynı pay iş malzemesi listesinde. Bölünen işin ayrı ayrı yuvarlanan parçaları malzemesi tam gelmiş işte binde birkaç eksik gösterir; eksik
// aileninki (adetler) kadarsa sayım durmaz, istenecek bir şey de yoktur: gereken eldekine iner. Elde hiç yoksa inmez.
export function ayrilanPayi(paylar: readonly GirdiPayi[], adetler: readonly number[], m: { gereken: bigint; elde: bigint }): bigint {
  const eksik = m.gereken - m.elde;
  if (eksik <= 0n || m.elde <= 0n) return 0n;
  const pay = paylar.reduce((t, p) => t + bolunmePayi(gelenBirimi(p.miktar, p.bolen, p.oran), adetler.map((a) => BigInt(a) * 1000n)), 0n);
  return eksik <= pay ? eksik : 0n;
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
// Önceden hurda olanın götürdüğü miktar: her hurda ayrı yuvarlanır.
export const hurdayaGiden = (birim: string, hurdalar: readonly OncekiHurda[]): bigint => hurdalar.reduce((t, h) => t + kesrinMiktari(birim, h), 0n);
// İşlerin adımda yapacağı adedin, bu adımda yazılan hurdanın (o adedin içindedir) ve önceden hurda olanın ayrı ayrı yuvarlanması tek seferdeki
// ihtiyacı en çok pay kadar aşar. gereken: hurdaya giden düşüldükten sonra ailede bulunması gereken miktar.
export function hurdaliIhtiyac(birim: string, isler: readonly { adet: bigint; hurda?: bigint; hurdalar: readonly OncekiHurda[] }[]): { pay: bigint; gereken: bigint } {
  const hurdalar = isler.flatMap((i) => i.hurdalar);
  const hurdaya = hurdayaGiden(birim, hurdalar);
  const adet = isler.reduce((t, i) => t + i.adet, 0n);
  return {
    pay: isler.reduce((t, { adet: a, hurda = 0n }) => t + (hurda < a ? tekSeferdekiMiktar(birim, a - hurda) + tekSeferdekiMiktar(birim, hurda) : tekSeferdekiMiktar(birim, a)), hurdaya)
      - kesrinMiktari(birim, hurdaToplami([{ adet, bolen: 1n }, ...hurdalar])),
    gereken: tekSeferdekiMiktar(birim, isler.reduce((t, i) => t + eksilenAdet(i.hurdalar), adet)) - hurdaya,
  };
}
const yuvarlanan = (miktar: string, bolen?: number): { birim?: string } => {
  const birim = gelenBirimi(miktar, bolen, undefined);
  const { onBinde, payda } = birimOku(birim);
  return onBinde % (10n * payda) === 0n ? {} : { birim };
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

// 5470: parçayı bu adıma getiren önceki adımlar. Parça malzemesinin yazılı olduğu ya da çıktı kartı olan ilk adımda başlar; onun önündeki adım
// parçayı taşımaz.
export function parcaOncekileri(b: { oncekiOpNolari: readonly number[]; oncekiParcali: readonly boolean[] }): number[] {
  const bas = b.oncekiParcali.indexOf(true);
  return bas < 0 ? [] : b.oncekiOpNolari.slice(bas);
}
// Adımda çıkan hurdanın çektiği girdi: parçanın başladığı adımın ilk girdisi; onun önündeki malzemesiz adımda işin (dallı işte dalın) taşınan
// malzemesi. Parça önceki adımdan geldiyse hurda malzeme çekmez, parçayı düşer.
export function hurdaninGirdisi(b: ParcaYeri & { girdiler: readonly ReceteGirdisi[]; tasinan: ReceteGirdisi | null; zincirDisi: boolean }): ReceteGirdisi | null {
  const k = b.onculOpNolari === null || b.zincirDisi ? null : tasimaKaynagi(b.emirAdimlari, b.opNo);
  if (k !== null) return k.tur === 'ilk' ? k.girdi ?? ondekiHurdaGirdisi(b.emirAdimlari, b.opNo) : null;
  if (parcaOncekileri(b).length > 0) return null;
  return b.girdiler[0] ?? (b.onculOpNolari === null && !b.zincirDisi ? b.tasinan : null);
}
type ParcaYeri = Parameters<typeof parcaOncekileri>[0] & { opNo: number; onculOpNolari: readonly number[] | null; emirAdimlari: readonly ZincirAdimi[] };
// Parça bu adımda başlıyor ve önünde (dallı işte dalında) yalnız malzemesiz adım var.
export function onuMalzemesiz(b: ParcaYeri): boolean {
  if (b.onculOpNolari === null) return b.oncekiOpNolari.length > 0 && parcaOncekileri(b).length === 0;
  const onculler = dalliOnculler(b.emirAdimlari).get(b.opNo) ?? [];
  return onculler.length === 1 && !parcaliAdim(b.emirAdimlari, onculler[0]!) && tasimaKaynagi(b.emirAdimlari, b.opNo)?.tur === 'ilk';
}
// 5487: parçası henüz stokta olmayan adım: malzemesi yok, parçayı getiren önceki adım da yok (çıktı kartı ayrıca sorulur).
export const parcasiYok = (b: Parameters<typeof parcaOncekileri>[0] & { girdiler: readonly unknown[]; onculOpNolari: readonly number[] | null }): boolean =>
  b.onculOpNolari === null && b.girdiler.length === 0 && parcaOncekileri(b).length === 0;
// Parçanın stokta başladığı adım, önünde malzemesiz adım varken: onların kararı parçaya ilk burada işler.
export const oncesiStoksuz = (b: Parameters<typeof parcaOncekileri>[0] & { onculOpNolari: readonly number[] | null }): boolean =>
  b.onculOpNolari === null && b.oncekiOpNolari.length > 0 && parcaOncekileri(b).length === 0;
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
  // birim: miktarı yuvarlanan kalemde bir adedin miktarı (bolunmePayi). oran: bir adede birden çok parça giriyorsa (kusurluAdet).
  sarflar: { malzemeId: number; statuId: number | null; miktar: bigint; tasinan?: true; miras?: PlanMirasi; birim?: string; oran?: GelenOrani }[];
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

// Parçanın başladığı adımda ham maddesi: çevrilen ya da, ürün veya çıktı kartı giriyorsa, ilk girdi (statü kuralı). Ötekiler yan malzemedir.
export function parcaninHammaddesi({ sarflar, cevirme, giris }: UretimAdimPlani): { malzemeId: number; miktar: bigint } | undefined {
  if (cevirme !== null) return cevirme.kaynakStatuId === null && cevirme.tasinan !== true ? cevirme : undefined;
  const ilk = giris === null ? undefined : sarflar[0];
  return ilk?.statuId === null && ilk.tasinan !== true ? ilk : undefined;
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
  // Önünde malzeme olmayan malzemesiz adımın çıktı kartı var (adimBilgisi yazar): parça orada başlar.
  ciktili?: boolean;
  // Dal başında kalan hatalı adımın yerine geçen tekrar adımı: sonraki adımlar ona bağlıdır.
  tekrari?: number;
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
  // Öncül parça taşımıyorsa (malzemesiz dal başı) parça burada başlar.
  if (dalDegisti(adim) || !parcaliAdim(zincir, oncul)) return { tur: 'ilk', girdi: ilkGirdi(adim) };
  const devralan = zincir.find((a) => onculler.get(a.opNo)?.length === 1 && onculler.get(a.opNo)![0] === oncul && !dalDegisti(a));
  return devralan?.opNo === opNo ? { tur: 'oncul', opNo: oncul } : { tur: 'yok' };
}
// Adımdan sonra elde bir parça var mı: malzemesi ya da çıktı kartı olan adımda başlar, birleşmede ürün doğar. Üst işin adımı zincirde girdisiyle durur.
export function parcaliAdim(zincir: readonly ZincirAdimi[], opNo: number): boolean {
  const a = zincir.find((x) => x.opNo === opNo);
  if (a === undefined || a.girdiler.length > 0 || a.ciktili === true) return true;
  const k = tasimaKaynagi(zincir, opNo);
  return k?.tur === 'birlesme' || (k?.tur === 'oncul' && parcaliAdim(zincir, k.opNo));
}
// Malzemesiz dal başında bozulan parçanın malzemesi: dalda parçanın başladığı operasyonun ilk girdisi, bu adımın adediyle. Dal ayrılıyor ya da
// malzeme girmeden birleşiyorsa hangi malzeme olduğu bilinmez.
export function ondekiHurdaGirdisi(zincir: readonly ZincirAdimi[], opNo: number): ReceteGirdisi | null {
  if (parcaliAdim(zincir, opNo)) return null;
  for (let op = opNo; ;) {
    const tekrari = zincir.find((x) => x.opNo === op)?.tekrari;
    if (tekrari !== undefined) { op = tekrari; continue; }
    const sonrakiler = zincir.filter((a) => a.onculOpNolari?.includes(op));
    const a = sonrakiler.length === 1 ? sonrakiler[0]! : undefined, k = a === undefined ? null : tasimaKaynagi(zincir, a.opNo);
    if (a === undefined || k?.tur !== 'ilk') return null;
    if (k.girdi !== null) return { malzemeNo: k.girdi.malzemeNo, ...oranliGirdi(k.girdi, gelenOrani(a, zincir.find((x) => x.opNo === opNo)!)) };
    op = a.opNo;
  }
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
  for (const p of g.gelenler) sarflar.push({ malzemeId: p.malzemeId, statuId: p.statuId, miktar: birikimliMiktar(g.adet, onceki, p.miktar, p.bolen, p.oran), tasinan: true, ...gelenYuvarlanan(p), ...mirasi(p), ...(p.oran !== undefined && p.oran.pay > p.oran.payda ? { oran: p.oran } : {}) });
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
export const ayrilanRedBulunamadi = (miktar: string, o: { kod: string | null; birim: string | null } | null): string =>
  `Reddedilen parçanın ${miktar}${o?.birim == null ? '' : ` ${o.birim}`} kadarı${o?.kod == null ? '' : ` (${o.kod})`} stokta bulunamadı; kırmızıya alınmadı.`;
export const ayrilanRedLotuBelirsiz = (miktar: string, o: { kod: string | null; birim: string | null } | null): string =>
  `Reddedilen parçanın ${miktar}${o?.birim == null ? '' : ` ${o.birim}`} kadarı${o?.kod == null ? '' : ` (${o.kod})`} hangi lottan ayrıldığı yazılmadığı için kırmızıya alınmadı; lotta serbest duruyor.`;
export const bulunamayanKararIletisi = (adet: string): string => `${adet} adet stokta bulunamadı; karar o parçalara işlenmedi.`;

// Sayımın girdisi kaynak sırasıyla alınır; serbest olmayan (karar bekleyen, red) istasyondaki parça rezerve dışıdır ve uyarıyla
// kullanılır (135), serbestten yalnız emrin kullanabileceği kadarı (serbestHakki) alınır. kendi (5059): işin kendi payı; hak hâlin toplamından
// gelir ve başka işin eksisi kadar azdır, o eksi işin orada duran parçasını elinden almaz. Kendi payından alınan ortak hakkı da azaltır.
// aileHakki (5092): bölünmüş işte emrin, ailenin emirsiz lotta duran parçasından alabileceği; fazla sayan emir stokta boş parça dururken ya da üstü
// parçasını getirmişken ötekilerin parçasını almaz. Kimseye ayrılmamış (ortak) parça ve ailenin emirlere bölünmeyen kendi lotu buna girmez. kusurlu
// (5116): aynı sınır ailenin red ve karar bekleyen parçasında; toplam: ikisinden birlikte alınabilecek. bizdenHakki (5459): müşterinin partisi
// olmayan satırlardan alınabilecek; öteki işlerin bizimkinden payı müşterinin işine verilmez.
export interface AileHakki { serbest: bigint; kusurlu: bigint; toplam: bigint }
export function girdiSec<T extends { serbest: string; kaliteDurumu: KaliteDurumu; kendi?: true; ortak?: true; musterinin?: true; partiEmriId?: number | null }>(
  kaynaklar: readonly T[], istenen: bigint, serbestHakki: bigint, aileHakki: AileHakki | null = null, bizdenHakki: bigint = serbestHakki,
): (T & { miktar: bigint })[] {
  const alinan: (T & { miktar: bigint })[] = [];
  let kalan = istenen;
  let hak = serbestHakki;
  let bizden = bizdenHakki;
  const aile = aileHakki === null ? null : { ...aileHakki };
  for (const k of kaynaklar) {
    if (kalan <= 0n) break;
    const tur = aile === null || (k.partiEmriId ?? null) !== null ? null
      : k.kaliteDurumu === 'serbest' ? (k.ortak === true ? null : 'serbest') : k.kaliteDurumu === 'red' || k.kaliteDurumu === 'karar_bekliyor' ? 'kusurlu' : null;
    let s = binde(k.serbest);
    if (k.kaliteDurumu === 'serbest' && k.kendi !== true && s > hak) s = hak;
    if (k.kaliteDurumu === 'serbest' && k.kendi !== true && k.musterinin !== true && s > bizden) s = bizden;
    if (aile !== null && tur !== null) for (const sinir of [aile[tur], aile.toplam]) if (s > sinir) s = sinir;
    if (s <= 0n) continue;
    const al = s < kalan ? s : kalan;
    alinan.push({ ...k, miktar: al });
    kalan -= al;
    if (k.kaliteDurumu === 'serbest') hak = al < hak ? hak - al : 0n;
    if (k.kaliteDurumu === 'serbest' && k.musterinin !== true) bizden = al < bizden ? bizden - al : 0n;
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

// 5594: açık işin lotlarında duran ham maddenin başka işe ayrılamayan kısmı: hâlâ gereken, işe zaten ayrılmış ya da firmada duran düşülmüş.
export function korunanMiktar(g: { lotta: bigint; gereken: bigint; ayrilan: bigint; firmada: bigint }): bigint {
  const gereken = g.gereken - (g.ayrilan > g.firmada ? g.ayrilan : g.firmada);
  if (gereken <= 0n) return 0n;
  return g.lotta < gereken ? g.lotta : gereken;
}
// 5594: süren işin lotundan giden çıkınca işin eksileni ve ayrılanından düşecek. baskaKarsilik: ayrılanın, işin kendi lotları dışındaki karşılığı.
// alan: lotu alan iş; ihtiyacını aşan ayrılanı serbest kalır. gereken null: işin ihtiyacında bu malzeme yok (muadil), ne kadar gerektiği bilinmez, verilenin tamamı eksilir.
export function lotuVerileninKalani(g: { lotta: bigint; gereken: bigint | null; ayrilan: bigint; firmada: bigint; baskaKarsilik: bigint; giden: bigint; alan: { gereken: bigint; ayrilan: bigint } }): { eksilen: bigint; dusecek: bigint } {
  const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b), sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);
  const [ayrilan, kalanLot] = [sifirdan(g.ayrilan - g.firmada), sifirdan(g.lotta - g.giden)];
  const acilan = enAz(sifirdan(g.alan.ayrilan + g.giden - g.alan.gereken), enAz(g.alan.ayrilan, g.giden));
  const [once, sonra] = [sifirdan(g.baskaKarsilik), sifirdan(g.baskaKarsilik + acilan)];
  const gereken = g.gereken === null ? null : sifirdan(g.gereken - g.firmada);
  const eldeki = (lot: bigint, baska: bigint): bigint => enAz(gereken!, lot + enAz(ayrilan, baska));
  return { eksilen: gereken === null ? g.giden : sifirdan(eldeki(g.lotta, once) - eldeki(kalanLot, sonra)), dusecek: sifirdan(ayrilan - kalanLot - sonra) };
}
// Karşılıksız kalan ayırma, ayırma sırasının tersiyle düşer: en son ayrılacak iş ilk bırakır. bizden: müşterinin işlerinden, onun kendi partisi
// yetmediği için bizimkinden karşılanan; kendi partisinden karşılanan ayırma düşmez, düşse eksik kapanmazdı (5459).
export function ayirmadanDus<T extends { miktar: bigint; musteri?: number | null }>(sirali: readonly T[], eksik: bigint, bizden: ReadonlyMap<number, bigint> = new Map()): T[] {
  const dusen: T[] = [];
  const pay = new Map(bizden);
  let kalan = eksik;
  for (const x of [...sirali].reverse()) {
    const sinir = x.musteri == null ? undefined : pay.get(x.musteri);
    const istenen = sinir !== undefined && sinir < x.miktar ? sinir : x.miktar;
    const miktar = istenen < kalan ? istenen : kalan;
    if (miktar <= 0n) continue;
    dusen.push({ ...x, miktar });
    if (sinir !== undefined) pay.set(x.musteri!, sinir - miktar);
    kalan -= miktar;
  }
  return dusen;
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
// Hâlli parçanın stoğunu üretim sayımı düşer; reddedilenin sayımı olmayacağı için imhası elle yazılır.
export const HALLI_CIKIS_ENGELI = 'İşlenmiş parça elle düşülmez; yalnız reddedilen parça fire nedeniyle çıkar.';
export const halliCikisEngeli = (statuId: number | null, kalite: KaliteDurumu, cikisNedeni: string): string | null =>
  (statuId === null || (kalite === 'red' && cikisNedeni === 'fire') ? null : HALLI_CIKIS_ENGELI);
// Denetim #15 (229 a, 147 b): karantinadaki parça depoda yalnız imha edilir; hurdaya taşınır ya da fire nedeniyle çıkar. Serbest bırakma
// Kalite Merkezi'nin kararıyla olur (stok/disari karantinadanBirak). Karantinaya taşıma serbesttir.
export const KARANTINA_ENGELI = 'Karantinadaki parça yalnız hurdaya taşınır ya da fire nedeniyle çıkar; serbest bırakma Kalite Merkezi kararıyla olur.';
export function karantinaEngeli(kaynakTuru: KonumTuru, g: { cikisNedeni: string } | { hedefTuru: KonumTuru }): string | null {
  if (kaynakTuru !== 'karantina') return null;
  return ('cikisNedeni' in g ? g.cikisNedeni === 'fire' : g.hedefTuru === 'hurda') ? null : KARANTINA_ENGELI;
}
