// Üretim sayımının stoğa yansıması ve istasyon sepeti.
import type { IstasyonEtiketleriCevabi, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin } from './ortak.ts';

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
  // Sonra beklemeyen, bekleyen, kırmızı: bekleyen ve reddedilmiş parça sayılmış kalır (5401). Bekler bulunmayan bekleyen önce kırmızıda aranır: uygunsuzluğa alınmıştır.
  const sira: readonly KaliteDurumu[] = kalite === 'karar_bekliyor' ? [kalite, 'red'] : [kalite, 'serbest', 'sartli', 'karar_bekliyor', 'red'];
  const uzaklik = (b: IstasyonEmirBakiyesi): number => { const i = sira.indexOf(b.kaliteDurumu ?? 'serbest'); return i < 0 ? sira.length : i; };
  adimdaki.sort((a, b) => uzaklik(a) - uzaklik(b));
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

// 5417: okutulan kartta işlenmemiş malzemenin gideceği adım. Açık isteğin istasyonu önce gelir; istasyondaki malzeme orada onu alan bitmemiş
// adım varsa orada işlenir. Malzemeyi alan adımların hepsi bittiyse artandır, sonraki adıma gitmez. Depodaki statüsüz ürünün hangi adımdan
// çıktığı bilinmez, adım uydurulmaz.
export function islenmemisinSiradakisi(rota: readonly SepetAdimi[], g: {
  istasyonId: number | null; istek: number | null; urunMu: boolean; alanlar: ReadonlySet<number>; acik: ReadonlySet<number>;
}): { opNo: number | null; istasyonId: number | null } | 'artan' | null {
  const yol = rota.filter((a) => a.ugramaz !== true).sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  const alan = yol.filter((a) => g.alanlar.has(a.opNo));
  const artan = alan.length > 0 && !alan.some((a) => g.acik.has(a.opNo));
  // Bitmiş adımın kapanmamış isteği malzemeyi oraya çağırmaz.
  if (artan && (g.istek === null || alan.some((a) => a.istasyonId === g.istek))) return 'artan';
  if (g.istek !== null) return { opNo: yol.find((a) => a.istasyonId === g.istek && g.acik.has(a.opNo))?.opNo ?? null, istasyonId: g.istek };
  const burada = g.istasyonId === null ? undefined : yol.find((a) => a.istasyonId === g.istasyonId && g.acik.has(a.opNo) && (g.alanlar.size === 0 || g.alanlar.has(a.opNo)));
  if (burada !== undefined) return { opNo: burada.opNo, istasyonId: burada.istasyonId };
  if (g.urunMu && g.istasyonId === null) return null;
  const s = g.urunMu ? sonrakiIstasyon(rota, g.istasyonId!, null) : hammaddeninSonrakiYeri(rota, g.istasyonId, g.alanlar);
  return !('yok' in s) ? { opNo: s.opNo, istasyonId: s.istasyonId } : 'adim' in s && s.yok === 'fason' ? { opNo: s.adim.opNo, istasyonId: null } : null;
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
// kararaCikti: parça aynı satırda kalite kararı beklemeye geçti; etiketin böyle çıkan payı `bekleyen`dir (5429).
export interface EtiketCikisi { emirId: number | null; an: number; miktar: bigint; karsi: string | null; donus: boolean; kararaCikti: boolean }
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
export function yerindeCikanlariDus<T extends { emirId: number; an: number; acik: bigint }>(etiketler: readonly T[], hareketler: readonly EtiketCikisi[]): (T & { bekleyen: bigint })[] {
  const sonuc = etiketler.map((e) => ({ ...e, bekleyen: 0n }));
  for (const c of donusleriDus(hareketler)) {
    let kalan = c.miktar;
    for (const e of sonuc) {
      if (e.acik <= 0n || e.an >= c.an || (c.emirId !== null && c.emirId !== e.emirId)) continue;
      const m = e.acik < kalan ? e.acik : kalan;
      e.acik -= m;
      if (c.kararaCikti) e.bekleyen += m;
      kalan -= m;
    }
  }
  return sonuc;
}
// 5429: satırda hâlâ karar bekleyen parça, karara çıkmış payı olan etiketlerin en yenisinden dağıtılır: çıkış en eskiden düştüğü için kararı
// verilip satırdan ayrılan da en eskinindir.
export function kararBekleyenEtiketler(etiketler: readonly { etiketId: number; bekleyen: bigint }[], bakiye: bigint): number[] {
  let kalan = bakiye;
  const sonuc: number[] = [];
  for (const e of [...etiketler].sort((a, b) => b.etiketId - a.etiketId)) {
    if (kalan <= 0n) break;
    if (e.bekleyen <= 0n) continue;
    sonuc.push(e.etiketId);
    kalan -= e.bekleyen;
  }
  return sonuc;
}
// 5429: üretim etiketinin terminaldeki hali. ham: teslime bağlanmamış pay; acik: ondan yerinde çıkan (5348) da düşülmüş, sepetin saydığı pay.
// Çıkan payı aynı satırda kalite kararı bekliyorsa (kararBekleyen) etiketi üstündedir. Bir kısmı teslim edilmiş etiket, kalanı
// yerinde bitse de teslim edilmiş sayılır.
export function uretimEtiketiHali(e: { miktar: bigint; ham: bigint; acik: bigint; yolda: boolean; kararBekleyen: boolean }): Pick<IstasyonEtiketleriCevabi['etiketler'][number], 'durum' | 'hal'> {
  if (e.acik > 0n) return { durum: 'sepette' };
  if (e.ham > 0n && e.kararBekleyen) return { durum: 'sepette', hal: 'karar-bekliyor' };
  if (e.yolda) return { durum: 'yolda' };
  return e.ham >= e.miktar ? { durum: 'teslim', hal: 'kapandi' } : { durum: 'teslim' };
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

// 5231: istasyona başka yerlerden gelen parça, karşı konum başına. gelen: oradan ilk kez gelen (oraya gidip dönen bir kez sayılır); giden: oraya gidip
// dönmeyen. 5578: bir kez dönmüş parça sonraki fasona gidince önceki turdaki gelişi ve gidişi kapanır; yoksa dönünce ikinci kez gelmiş sayılır.
export interface IstasyonYolu { kaynakId: number; hedefId: number; miktar: bigint; yon: 'tasima' | 'gidis' | 'donus'; op: number | null }
export function istasyonaGelenleriSay(konumId: number, yol: readonly IstasyonYolu[]): { konumId: number; gelen: bigint; giden: bigint }[] {
  const yerler = new Map<number, { gelen: bigint; giden: bigint }>();
  const yeri = (id: number): { gelen: bigint; giden: bigint } => { const y = yerler.get(id) ?? { gelen: 0n, giden: 0n }; yerler.set(id, y); return y; };
  // Dönüşler, operasyon başına: dönen adet ve ilk dönüşünden sonra istasyona gelen.
  const donusler = new Map<number, { donen: bigint; sonra: bigint }>();
  for (const h of yol) {
    if (h.yon === 'donus' && h.op !== null) {
      const d = donusler.get(h.op) ?? { donen: 0n, sonra: 0n };
      donusler.set(h.op, { ...d, donen: d.donen + h.miktar });
    }
    if (h.yon === 'gidis') { if (h.op !== null) turuKapat(h.kaynakId, h.op, h.miktar); continue; }
    if (h.hedefId === konumId) {
      const y = yeri(h.kaynakId), donen = h.miktar < y.giden ? h.miktar : y.giden, yeni = h.miktar - donen;
      y.giden -= donen;
      y.gelen += yeni;
      for (const d of donusler.values()) d.sonra += yeni;
    } else if (h.kaynakId === konumId) yeri(h.hedefId).giden += h.miktar;
  }
  function turuKapat(kaynakId: number, op: number, miktar: bigint): void {
    // Bu operasyondan (ya da sonrakinden) dönüp gelen parça bir daha ona gitmez; gidebilecek olan önceki turlarınkidir.
    const donmus = [...donusler].filter(([o]) => o >= op).reduce((t, [, d]) => { const x = d.donen < d.sonra ? d.donen : d.sonra; return x > t ? x : t; }, 0n);
    let kalan = [...yerler.values()].reduce((t, y) => t + y.gelen, 0n) - donmus;
    if (miktar < kalan) kalan = miktar;
    const dus = (alan: 'gelen' | 'giden', istenen: bigint): bigint => {
      let al = istenen;
      for (const [, y] of [...yerler].sort(([a], [b]) => Number(b === kaynakId) - Number(a === kaynakId))) {
        const m = y[alan] < al ? y[alan] : al;
        if (m > 0n) { y[alan] -= m; al -= m; }
      }
      return istenen - al;
    };
    if (kalan <= 0n) return;
    // İstasyondan geçip başka yere gitmiş parça oradan gönderildiyse gidişi de kapanır; istasyondan hiç geçmemiş olan hiçbir şeyi kapatmaz.
    dus('gelen', kaynakId === konumId ? kalan : dus('giden', kalan));
  }
  return [...yerler].map(([id, y]) => ({ konumId: id, ...y })).sort((a, b) => a.konumId - b.konumId);
}
