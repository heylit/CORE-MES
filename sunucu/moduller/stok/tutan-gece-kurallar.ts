import { binde } from './kurallar.ts';
import type { AcilacakSatir } from './tutan-kurallar.ts';

// 5563 3b-1c: tutma kaydının gece karşılaştırması. Bilinen neden yalnız kanıtladığı adet kadar açıklar, artanı açıklanamayandır. Miktarlar binde tam sayıdır.

// Kapanışta stokun hesabı, lotun satırı satırı. enCok: bırakılabilecek en çok; yolda: teslime ayrıldığı için bırakılamayan; sayim: sayımda bulunan, kaydı
// olmayan; bekleyen: başka kararı bekler dönecek; sayilan: başka uygunsuzluk da saydığı için bırakılmayan; kontrolsuz: bekliyordu, kararsız açılacak.
export interface KapanisSatiri { konum: number; statu: number | null; enCok: string; yolda: string; sayim: string; bekleyen: string; sayilan: string; kontrolsuz: string }
export interface KapanisEnCok {
  lotlar: { parti: number; belirsiz: string; satirlar: KapanisSatiri[] }[];
  // Lotuna uyan başka açık uygunsuzluk olduğu için bütünüyle tutulan lotlar.
  acikta: number[];
  // Kapanışın yazdığı bırakma hareketleri.
  hareketler: number[];
}

// ---- Gecenin farkları ----------------------------------------------------------------------------------------------------
export interface GeceYeri { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string }
export interface GeceSatiri extends GeceYeri { bakiye: bigint; dilim: bigint; bilinmiyor: bigint }
// Kaydı olmayan tutulan parçanın bilinen nedeni. onceden: kayıt başlamadan önce tutulmuştu; olaysiz: sayım fazlası, sayılmadan geçen, dönen parçanın kararı.
export interface BilinenSatir extends GeceYeri { onceden: bigint; olaysiz: bigint }
// Son geceden beri tutulan kaliteye olay yazılmadan giren miktar: olaysiz yollardan, tutulan başka yerden taşınarak, tutulan malzemeden dönüşerek ya da
// kayıttan önceki hareketin geri alınmasıyla.
export interface OlaysizGiris extends GeceYeri { yol: 'olaysiz' | 'tasima' | 'donusum' | 'donen'; miktar: bigint }
export type GeceFarkTuru = 'kayitsiz' | 'stokta-yok' | 'serbestte' | 'bilinmeyen' | 'tutmayani-birakan' | 'hatali-adedi';
export interface GeceFarki { tur: GeceFarkTuru; yer: GeceYeri | null; malzemeId: number | null; kayit: string | null; stokta: bigint; kayitta: bigint; miktar: bigint }

const TUTULAN = ['red', 'karar_bekliyor'];
export const yerNo = (y: GeceYeri): string => [y.malzemeId, y.konumId, y.partiId, y.statuId, y.kalite].join('/');
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const topla = <T>(l: readonly T[], miktar: (x: T) => bigint): bigint => l.reduce((t, x) => t + miktar(x), 0n);
const topluca = <T>(l: readonly T[], anahtar: (x: T) => string | number, miktar: (x: T) => bigint): Map<string | number, bigint> => {
  const m = new Map<string | number, bigint>();
  for (const x of l) m.set(anahtar(x), (m.get(anahtar(x)) ?? 0n) + miktar(x));
  return m;
};

export interface GeceGirdisi {
  // null: karşılaştırılacak önceki gece yok; nedeni bulunamayan eksik "kayıttan önce" sayılır ve ertesi gece artamaz.
  onceki: { satirlar: readonly BilinenSatir[]; bilinmeyen: ReadonlyMap<number, bigint> } | null;
  // Önceki gecelerde hiç karşılaştırılamamış malzemeler: onlar için de önceki gece yoktur.
  ilkler?: ReadonlySet<number>;
  satirlar: readonly GeceSatiri[]; girisler: readonly OlaysizGiris[];
  // Önceki geceden beri işlenen hareketlerin malzeme başına sayıları.
  islenen: ReadonlyMap<number, { tutmayaniBirakti: bigint; oncedenBilinmeyen: bigint }>;
  hatalilar: readonly { kayit: string; adet: bigint; dilim: bigint }[];
}
export interface GeceSonucu { farklar: GeceFarki[]; bilinen: BilinenSatir[]; bilinmeyen: Map<number, bigint> }

export function geceFarklari(g: GeceGirdisi): GeceSonucu {
  const farklar: GeceFarki[] = [], bilinen: BilinenSatir[] = [], bilinmeyen = new Map<number, bigint>();
  const onceki = new Map((g.onceki?.satirlar ?? []).map((s) => [yerNo(s), s]));
  const giren = (yol: OlaysizGiris['yol']): ReadonlyMap<string | number, bigint> => topluca(g.girisler.filter((x) => x.yol === yol), yerNo, (x) => x.miktar);
  const olaysizlar = giren('olaysiz'), tasinanlar = giren('tasima'), donusenler = giren('donusum'), donenler = giren('donen');
  const malzemeler = new Set([...g.satirlar, ...g.onceki?.satirlar ?? [], ...g.girisler].map((s) => s.malzemeId));
  for (const id of g.islenen.keys()) malzemeler.add(id);
  for (const malzemeId of malzemeler) {
    const satirlar = g.satirlar.filter((s) => s.malzemeId === malzemeId), ilk = g.onceki === null || g.ilkler?.has(malzemeId) === true;
    const eksikler = satirlar.filter((s) => TUTULAN.includes(s.kalite)).map((s) => {
      const no = yerNo(s), o = onceki.get(no), eksik = sifirdan(s.bakiye - s.dilim - s.bilinmiyor);
      const onceden = enAz(eksik, o?.onceden ?? 0n), olaysiz = enAz(eksik - onceden, (o?.olaysiz ?? 0n) + (olaysizlar.get(no) ?? 0n));
      return { s, no, onceden, olaysiz, kalan: eksik - onceden - olaysiz };
    });
    // Yerinden ayrılan bilinen parça malzemenin başka yerinde aranır, ama ancak oraya tutulan yerden taşınmış miktar kadar.
    let ayrilan = topla([...onceki.values()].filter((o) => o.malzemeId === malzemeId), (o) => o.onceden + o.olaysiz)
      + topla(g.girisler.filter((x) => x.malzemeId === malzemeId && x.yol === 'olaysiz'), (x) => x.miktar) - topla(eksikler, (e) => e.onceden + e.olaysiz);
    // Tutulan malzemeden dönüşen ya da geri dönen, kaydı olmayan girişin yerinde bulunamayanı.
    let kayitsizGiren = topla(g.girisler.filter((x) => x.malzemeId === malzemeId && (x.yol === 'donusum' || x.yol === 'donen')), (x) => x.miktar);
    for (const e of eksikler) {
      const ekle = (m: bigint): void => { e.onceden += m; e.kalan -= m; };
      const once = e.kalan;
      ekle(enAz(e.kalan, donenler.get(e.no) ?? 0n));
      const tasinan = enAz(enAz(e.kalan, tasinanlar.get(e.no) ?? 0n), sifirdan(ayrilan));
      ekle(tasinan);
      ayrilan -= tasinan;
      ekle(enAz(e.kalan, donusenler.get(e.no) ?? 0n));
      kayitsizGiren -= once - e.kalan - tasinan;
      if (ilk) ekle(e.kalan);
      const { s } = e, yer: GeceYeri = { malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: s.statuId, kalite: s.kalite };
      if (e.onceden + e.olaysiz > 0n) bilinen.push({ ...yer, onceden: e.onceden, olaysiz: e.olaysiz });
      if (e.kalan > 0n) farklar.push({ tur: 'kayitsiz', yer, malzemeId, kayit: null, stokta: s.bakiye, kayitta: s.dilim, miktar: e.kalan });
    }
    for (const s of satirlar) {
      const yer: GeceYeri = { malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: s.statuId, kalite: s.kalite };
      if (TUTULAN.includes(s.kalite) && s.dilim > s.bakiye) farklar.push({ tur: 'stokta-yok', yer, malzemeId, kayit: null, stokta: s.bakiye, kayitta: s.dilim, miktar: s.dilim - sifirdan(s.bakiye) });
      // Şartlı parçada süren tutma fark değildir: şartlı kabul tutmayı bırakmaz.
      if (s.kalite === 'serbest' && s.dilim > 0n) farklar.push({ tur: 'serbestte', yer, malzemeId, kayit: null, stokta: 0n, kayitta: s.dilim, miktar: s.dilim });
    }
    const i = g.islenen.get(malzemeId), kimin = topla(satirlar, (s) => s.bilinmiyor), donmus = enAz(kimin, (g.onceki?.bilinmeyen.get(malzemeId) ?? 0n) + (i?.oncedenBilinmeyen ?? 0n));
    // Kaydı olmayan bilinen parça uygunsuzluğa alınınca dilimi doğar, onu önce kimin tuttuğu yine bilinmez. Bir kez açıklar: bırakılana sayılmaz.
    const alinan = enAz(kimin - donmus, sifirdan(ayrilan)), aciklanan = ilk ? kimin : donmus + alinan + enAz(kimin - donmus - alinan, sifirdan(kayitsizGiren));
    ayrilan -= alinan;
    if (aciklanan > 0n) bilinmeyen.set(malzemeId, aciklanan);
    if (kimin > aciklanan) farklar.push({ tur: 'bilinmeyen', yer: null, malzemeId, kayit: null, stokta: 0n, kayitta: kimin, miktar: kimin - aciklanan });
    // Kaydı olmayan bilinen parçanın bırakılması da tutmayanı bırakmaktır.
    const birakilan = i === undefined || ilk ? 0n : sifirdan(i.tutmayaniBirakti - sifirdan(ayrilan));
    if (birakilan > 0n) farklar.push({ tur: 'tutmayani-birakan', yer: null, malzemeId, kayit: null, stokta: birakilan, kayitta: 0n, miktar: birakilan });
  }
  for (const h of g.hatalilar) {
    if (h.adet !== h.dilim) farklar.push({ tur: 'hatali-adedi', yer: null, malzemeId: null, kayit: h.kayit, stokta: h.adet, kayitta: h.dilim, miktar: h.adet > h.dilim ? h.adet - h.dilim : h.dilim - h.adet });
  }
  return { farklar, bilinen, bilinmeyen };
}

// ---- Kapanış ---------------------------------------------------------------------------------------------------------------
// esit: bütünü bırakıldı, satır satır aynı. kismi: bırakılabilecek aynı, kişi azını bıraktı. aciklanan: fark, kayıtta olmayan bilinen bir kuraldan.
// bekleyen: yalnız reddedilmişi bekler sandı. birakmayan: iki tarafta da açılacak yok.
export const KAPANIS_SINIFLARI = ['esit', 'kismi', 'aciklanan', 'bekleyen', 'fark', 'karsilastirilamadi', 'birakmayan'] as const;
export type KapanisSinifi = typeof KAPANIS_SINIFLARI[number];
// fazla: kayıt stoktan çok bırakırdı (tehlikeli yön); az: stokun bırakabileceğini kayıt bırakmazdı.
export interface KapanisSonucu { sinif: KapanisSinifi; birakilan: bigint; fazla: bigint; az: bigint; aciklanan: bigint; bekleyen: bigint }
interface Kirmizi { partiId: number | null; konumId: number; statuId: number | null }
export function kapanisiKiyasla(birakan: boolean, enCok: KapanisEnCok | null, kayitta: readonly AcilacakSatir[] | null, birakilanlar: readonly (Kirmizi & { miktar: bigint })[]): KapanisSonucu {
  const s: KapanisSonucu = { sinif: 'karsilastirilamadi', birakilan: topla(birakilanlar, (b) => b.miktar), fazla: 0n, az: 0n, aciklanan: 0n, bekleyen: 0n };
  if (enCok === null) return birakan ? s : { ...s, sinif: 'birakmayan' };
  // null: kayıt gece işi dışında işlenmiş, payı saklanmamış. Boş dizi ise kaydın hiç parça bırakmadığıdır.
  if (kayitta === null) return s;
  if (enCok.lotlar.some((l) => binde(l.belirsiz) > 0n) || kayitta.some((k) => k.bilinmiyor > 0n)) return s;
  const no = (x: Kirmizi): string => [x.partiId, x.konumId, x.statuId].join('/');
  const stokta = new Map(enCok.lotlar.flatMap((l) => l.satirlar.map((x) => [no({ partiId: l.parti, konumId: x.konum, statuId: x.statu }), x] as const)));
  const kayit = new Map(kayitta.map((k) => [no(k), k])), partisiz = (l: readonly Kirmizi[]): boolean => l.some((x) => x.partiId === null);
  // Lotu olmayan parça kapanışta sorulmaz, firmadaki ret adetle kalkar: ikisi aynı değilse nedeni bilinmez.
  if (partisiz(kayitta) || partisiz(birakilanlar)) {
    const lotsuz = (l: readonly (Kirmizi & { m: bigint })[]): bigint => topla(l.filter((x) => x.partiId === null), (x) => x.m);
    if (lotsuz(kayitta.map((k) => ({ ...k, m: k.acilan + k.bekleyen }))) !== lotsuz(birakilanlar.map((b) => ({ ...b, m: b.miktar })))) return s;
  }
  let enCokToplam = 0n;
  for (const k of new Set([...stokta.keys(), ...kayit.keys()])) {
    const r = kayit.get(k), x = stokta.get(k), acilan = r?.acilan ?? 0n, bekleyen = r?.bekleyen ?? 0n;
    if (r?.partiId === null) continue;
    if (r !== undefined && r.partiId !== null && enCok.acikta.includes(r.partiId)) { s.aciklanan += acilan + bekleyen; continue; }
    const sorulan = binde(x?.enCok ?? '0');
    enCokToplam += sorulan;
    const beklenenBekleyen = binde(x?.bekleyen ?? '0');
    let a = acilan - (sorulan + binde(x?.yolda ?? '0') - binde(x?.sayim ?? '0') - beklenenBekleyen), b = bekleyen - beklenenBekleyen;
    // Kararı artık verilemeyen ya da kontrolüne dönmeyen parça kayıtta bekler, stokta açılır.
    const kontrolsuz = enAz(enAz(sifirdan(b), sifirdan(-a)), binde(x?.kontrolsuz ?? '0'));
    a += kontrolsuz; b -= kontrolsuz;
    const sayilan = enAz(sifirdan(a), binde(x?.sayilan ?? '0'));
    a -= sayilan;
    s.aciklanan += kontrolsuz + sayilan;
    s.fazla += sifirdan(a);
    s.az += sifirdan(-a) + sifirdan(-b);
    s.bekleyen += sifirdan(b);
  }
  const sinif = (): KapanisSinifi => {
    if (s.fazla + s.az > 0n) return 'fark';
    if (s.bekleyen > 0n) return 'bekleyen';
    if (s.aciklanan > 0n) return 'aciklanan';
    if (s.birakilan === 0n && enCokToplam === 0n) return 'birakmayan';
    return s.birakilan < enCokToplam ? 'kismi' : 'esit';
  };
  return { ...s, sinif: sinif() };
}

// ---- Gecenin hükmü ve sayaç ------------------------------------------------------------------------------------------------
export type GeceDurumu = 'ilk' | 'temiz' | 'bos' | 'yeniden' | 'yarim' | 'farkli';
// tutulan: kayıtla tutulan parça; tutanHareket: o gün işlenen, tutma ya da bırakma yazılmış hareket. İkisi de yoksa sıfır fark bir şey kanıtlamaz.
export function geceDurumu(g: { ilk: boolean; fark: boolean; eksik: boolean; yenidenBasladi: boolean; tutulan: bigint; tutanHareket: number }): GeceDurumu {
  if (g.fark) return 'farkli';
  if (g.eksik) return 'yarim';
  if (g.ilk) return 'ilk';
  if (g.yenidenBasladi) return 'yeniden';
  return g.tutulan > 0n && g.tutanHareket > 0 ? 'temiz' : 'bos';
}
// En yeniden geriye: temiz gece sayılır; bir şey kanıtlamayan gece ne ekler ne koparır; fark, yarım gece ve satırı olmayan gün koparır.
export function artArdaTemiz(geceler: readonly { gun: string; durum: GeceDurumu }[]): number {
  let sayi = 0, beklenen: number | null = null;
  for (const g of [...geceler].sort((a, b) => (a.gun < b.gun ? 1 : -1))) {
    const gun = Date.parse(`${g.gun}T00:00:00Z`) / 86_400_000;
    if ((beklenen !== null && gun !== beklenen) || g.durum === 'farkli' || g.durum === 'yarim') break;
    if (g.durum === 'temiz') sayi += 1;
    beklenen = gun - 1;
  }
  return sayi;
}
