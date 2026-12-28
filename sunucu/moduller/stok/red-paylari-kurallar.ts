import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin, type KararNeti, type KararSatiri } from './kurallar.ts';

// 5383: lottaki kırmızı (red) parça nereden geldi, adetle (saf hesap). Uygunsuzluğun aldığı parça kapanışta önceki hâline döner, sayımda bulunan
// onunla birlikte çıkar, başka kararla kırmızı olan kalır. Kırmızı lotta hangi parçanın hangisi olduğu bilinmez; hesap adetledir.

// Kararı tanıtan başlıklar; hareketi yazan yer de bunları kullanır.
export const KALITE_KARARI = 'Kalite kararı';
export const ILK_PARCA_RETI = `${KALITE_KARARI}: ret`;
export const OLCUM_KARARI = 'Sınır dışı ölçüm';
export const NUMUNE_REDDI = 'Numune reddi';
export const GIRIS_KONTROLU = 'Giriş kontrolü';
export const FASON_GKK_ACIKLAMASI = 'Fason GKK kararı';
// Kalite istasyonunun lot reddi (564 6 a, 4823). Reddin hareketi ve kalkışı bu başlıktan tanınır.
export const LOT_REDDI = 'Lot reddi';
export const LOT_REDDI_KALKTI = 'Lot reddi kalktı';
// Kırmızı malzemeden sayılan parça kırmızı girer; kararı bekleniyorsa sayımın hareketi sonunda bunu söyler.
export const KARARINI_BEKLER = ' · kararını bekler';
// Uygunsuzluk sürerken verilen karar parçayı uygunsuzluktan çeker, serbest kalanı geri verir. Bu iki hareket uygunsuzluğun ayırması ya da bırakması
// değildir.
export const KARAR_ICIN_ALINDI = `${KALITE_KARARI} için uygunsuzluktan alındı`;
export const UYGUNSUZLUK_SURUYOR = ' · uygunsuzluk sürüyor';
export const kararinHareketiMi = (aciklama: string | null): boolean => aciklama?.startsWith(KARAR_ICIN_ALINDI) === true || aciklama?.includes(UYGUNSUZLUK_SURUYOR) === true;
// 5383'ten önce yazılmış kapanışın hareketi defterde yoktur, açıklamasından tanınır.
const ESKI_KAPANIS = /^Uygunsuzluk .+ MRB kararı/;

export type RedNedeni = 'ilk_parca' | 'olcum' | 'lot_reddi' | 'numune' | 'giris_kontrolu' | 'diger';
const NEDENLER: readonly (readonly [string, RedNedeni])[] = [
  [ILK_PARCA_RETI, 'ilk_parca'], [OLCUM_KARARI, 'olcum'], [LOT_REDDI, 'lot_reddi'], [NUMUNE_REDDI, 'numune'], [GIRIS_KONTROLU, 'giris_kontrolu'], [FASON_GKK_ACIKLAMASI, 'giris_kontrolu'],
];

export interface RedYeri { konumId: number; statuId: number | null }
export interface RedPayi extends RedYeri {
  tur: 'uygunsuzluk' | 'sayim' | 'baska';
  // Uygunsuzlukta: kaydın kimliği, parçanın ondan önceki hâli ve alındığı iş. Başka kararda: kararın nedeni.
  sahip: string | null; onceki: KaliteDurumu | null; uretimEmriId: number | null; neden: RedNedeni | null;
  miktar: bigint;
}
export interface RedUcu extends RedYeri { partiId: number | null; kalite: KaliteDurumu }
export interface RedHareketi {
  id: number; islem: string; tur: string; miktar: bigint; kaynak: RedUcu | null; hedef: RedUcu | null; uretimEmriId: number | null; aciklama: string | null;
  // Üretimin girişi (sayım düzeltmesinin yeniden yazdığı kalan da öyledir).
  uretimGirisi: boolean;
  // Ara adımın sayımı azaltıldı: parça yerinde, önceki hâline döndü.
  geriCevirme: boolean;
  geriAlinanId: number | null;
  // Fasondan dönen parçanın firmadan çıkışı.
  donenCikisId: number | null;
  // Hareketi defterine yazan uygunsuzluk.
  sahip: string | null;
}

type Pay = RedPayi & { hareketId: number | null };
type Uyar = (p: Pay) => boolean;
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const ayniYer = (a: RedYeri, b: RedYeri): boolean => a.konumId === b.konumId && a.statuId === b.statuId;

const HALLER: readonly KaliteDurumu[] = ['serbest', 'sartli', 'karar_bekliyor'];
const baska: Uyar = (p) => p.tur === 'baska';
const sayim: Uyar = (p) => p.tur === 'sayim';
const uygunsuz: Uyar = (p) => p.tur === 'uygunsuzluk';
const uygunsuzluk = (uyar: Uyar = uygunsuz): Uyar[] => HALLER.map((h) => (p) => uygunsuz(p) && p.onceki === h && uyar(p));

const basligi = (h: RedHareketi, baslik: string): boolean => h.aciklama?.startsWith(baslik) === true;
const nedeni = (h: RedHareketi): RedNedeni => (h.aciklama === null || h.kaynak?.kalite === 'red' ? 'diger' : NEDENLER.find(([b]) => basligi(h, b))?.[1] ?? 'diger');

// Uygunsuzluğun kendi hareketi: önce hedefteki hâlden alınmış payı, sonra ötekileri; sayımda bulunan ondan sonra gelir.
const sahibinin = (h: RedHareketi): Uyar[] => {
  const kendi: Uyar = (p) => p.sahip === h.sahip, emrin: Uyar = (p) => kendi(p) && p.uretimEmriId === h.uretimEmriId;
  const buHalden = (uyar: Uyar): Uyar => (p) => uyar(p) && p.onceki === h.hedef?.kalite;
  return [buHalden(emrin), buHalden(kendi), ...uygunsuzluk(emrin), ...uygunsuzluk(kendi), sayim, ...uygunsuzluk(), baska];
};

// Lotun paylarının yer ve statü başına toplamı kırmızı bakiyeye eşittir. birakmayan: bırakmayan bir kararla (Hurda gibi) kapanmış ya da silinmiş
// uygunsuzluklar. belirsiz: çıkışı ayırt edilemeyen adet; bırakılabilecek paydan o kadarı aslında başka kararla kırmızı olan parça olabilir.
export function redPaylari(
  partiId: number, hareketler: readonly RedHareketi[], bakiyeler: readonly (RedYeri & { miktar: bigint })[], birakmayan: ReadonlySet<string> = new Set(),
): { paylar: RedPayi[]; belirsiz: bigint } {
  // Hangi parçanın gittiği bilinmiyorsa önce kararı verilmiş olan gitmiş sayılır.
  const kararli: Uyar = (p) => baska(p) || (p.sahip !== null && birakmayan.has(p.sahip));
  const bilinmeyen: readonly Uyar[] = [kararli, sayim, ...uygunsuzluk()];
  const sayimEksigi: readonly Uyar[] = [sayim, kararli, ...uygunsuzluk()];
  // Sayımın azaltılması kararı verilmiş parçaya dokunmaz; önce sayımı azaltılan işin uygunsuzluktaki parçası eksilir.
  const azaltma = (...emirler: (number | null)[]): Uyar[] => [...uygunsuzluk((p) => p.uretimEmriId === null || emirler.includes(p.uretimEmriId)), ...uygunsuzluk(), sayim, baska];
  let paylar: Pay[] = [];
  let belirsiz = 0n;
  let toplam = 0n;
  const giren = (h: RedHareketi): RedUcu | null => (h.hedef?.partiId === partiId && h.hedef.kalite === 'red' ? h.hedef : null);
  const cikan = (h: RedHareketi): RedUcu | null => (h.kaynak?.partiId === partiId && h.kaynak.kalite === 'red' ? h.kaynak : null);

  const koy = (yer: RedYeri, miktar: bigint, p: Partial<Pay> = {}): void => {
    if (miktar <= 0n) return;
    paylar.push({ tur: 'baska', sahip: null, onceki: null, uretimEmriId: null, neden: 'diger', hareketId: null, ...p, konumId: yer.konumId, statuId: yer.statuId, miktar });
  };
  const al = (yer: RedYeri, miktar: bigint, sira: readonly Uyar[]): Pay[] => {
    const alinan: Pay[] = [];
    let kalan = miktar;
    for (const uyar of sira) {
      for (const p of paylar) {
        const m = enAz(kalan, p.miktar);
        if (m <= 0n || !ayniYer(p, yer) || !uyar(p)) continue;
        p.miktar -= m;
        kalan -= m;
        alinan.push({ ...p, miktar: m });
      }
    }
    paylar = paylar.filter((p) => p.miktar > 0n);
    return alinan;
  };
  const tasi = (nereden: RedYeri, nereye: RedYeri, miktar: bigint, sira: readonly Uyar[], yeniHal: (p: Pay) => Partial<Pay> = () => ({})): void => {
    const alinan = al(nereden, miktar, sira);
    for (const p of alinan) koy(nereye, p.miktar, { ...p, ...yeniHal(p) });
    koy(nereye, miktar - topla(alinan));
  };
  // Sayım uygunsuzluktaki parçanın önceki hâlini de değiştirir: sayılan parça kararını beklemeye başlar, işlenmemiş malzemeye dönen artık beklemez.
  const sayilinca = (h: RedHareketi, nereye: RedYeri) => (p: Pay): Partial<Pay> => {
    if (!uygunsuz(p) || p.statuId === nereye.statuId) return {};
    if (!h.geriCevirme && h.aciklama?.endsWith(KARARINI_BEKLER) === true) return { onceki: 'karar_bekliyor', uretimEmriId: h.uretimEmriId };
    if (p.onceki !== 'karar_bekliyor') return {};
    return nereye.statuId === null ? { onceki: 'serbest' } : { uretimEmriId: p.uretimEmriId ?? h.uretimEmriId };
  };

  const gir = (h: RedHareketi, yer: RedUcu): void => {
    if (h.sahip !== null) {
      // Ölçümle ayrılmış parçanın kararı verilmiştir: kaydı kapanınca yeniden karar beklemez.
      const onceki = basligi(h, OLCUM_KARARI) ? 'serbest' : h.kaynak?.kalite ?? 'serbest';
      koy(yer, h.miktar, { tur: 'uygunsuzluk', sahip: h.sahip, onceki, uretimEmriId: h.uretimEmriId, neden: null });
    } else if (h.tur === 'sayim_fazla') koy(yer, h.miktar, { tur: 'sayim', neden: null });
    else koy(yer, h.miktar, { neden: nedeni(h), hareketId: h.id });
  };
  const cik = (h: RedHareketi, yer: RedUcu): void => {
    if (h.sahip !== null) al(yer, h.miktar, sahibinin(h));
    else if (h.aciklama !== null && ESKI_KAPANIS.test(h.aciklama)) al(yer, h.miktar, [uygunsuz, sayim, baska]);
    else if (h.hedef?.partiId === partiId) al(yer, h.miktar, [(p) => basligi(h, LOT_REDDI_KALKTI) && p.neden === 'lot_reddi', ...bilinmeyen]);
    else belirsiz += topla(al(yer, h.miktar - (donenler.get(h.id)?.miktar ?? 0n), h.tur === 'sayim_eksik' ? sayimEksigi : bilinmeyen).filter(kararli));
  };
  // Sayımın azaltılması üretimin girişini bütün olarak geri alır, kalanını yeniden girer; ikisinin farkı uygunsuzluktaki parçanın eksilmesidir.
  const sayimiDuzelt = (islem: readonly RedHareketi[]): RedHareketi[] => {
    const duzeltmeler = islem.filter((h) => h.tur === 'geri_alma' && cikan(h) !== null);
    const yerler = duzeltmeler.map((h) => cikan(h)!).filter((y, i, l) => l.findIndex((x) => ayniYer(x, y)) === i);
    const yeniden = islem.filter((h) => giren(h) !== null && (h.uretimGirisi || (h.kaynak !== null && h.kaynak.partiId !== partiId)) && yerler.some((y) => ayniYer(y, giren(h)!)));
    for (const yer of yerler) {
      const buYerin = duzeltmeler.filter((h) => ayniYer(cikan(h)!, yer));
      const fark = topla(buYerin) - topla(yeniden.filter((h) => ayniYer(giren(h)!, yer)));
      const girisler = new Set(buYerin.map((h) => h.geriAlinanId));
      al(yer, fark, [(p) => p.hareketId !== null && girisler.has(p.hareketId), ...azaltma(...buYerin.map((h) => h.uretimEmriId))]);
      koy(yer, -fark);
    }
    return islem.filter((h) => !duzeltmeler.includes(h) && !yeniden.includes(h));
  };

  // Geri alınan hareket tersiyle birlikte hiç yazılmamış sayılır. Üretimin girişi bunun dışındadır: kalanı aynı işlemde yeniden yazılmış olabilir.
  const kimlikler = new Map(hareketler.map((h) => [h.id, h]));
  const silinen = new Set(hareketler.flatMap((h) => {
    const o = h.geriAlinanId === null ? undefined : kimlikler.get(h.geriAlinanId);
    return o === undefined || o.uretimGirisi ? [] : [h.id, o.id];
  }));
  // Fasondan kırmızı dönen parça lottan çıkmış sayılmaz, yer değiştirmiştir; yalnız dönmeyeni çıkar.
  const donenler = new Map(hareketler.flatMap((h): [number, { yer: RedYeri; miktar: bigint }][] => {
    const c = h.donenCikisId === null || giren(h) === null ? undefined : kimlikler.get(h.donenCikisId);
    const yer = c === undefined ? null : cikan(c);
    return c === undefined || yer === null ? [] : [[c.id, { yer, miktar: enAz(c.miktar, h.miktar) }]];
  }));
  const islemler = new Map<string, RedHareketi[]>();
  for (const h of [...hareketler].sort((a, b) => a.id - b.id)) if (!silinen.has(h.id)) islemler.set(h.islem, [...islemler.get(h.islem) ?? [], h]);

  for (const islem of islemler.values()) {
    for (const h of sayimiDuzelt(islem)) {
      const nereye = giren(h), nereden = cikan(h), donen = h.donenCikisId === null ? undefined : donenler.get(h.donenCikisId);
      if (nereye !== null && nereden !== null) {
        tasi(nereden, nereye, h.miktar, h.sahip !== null ? sahibinin(h) : h.geriCevirme ? azaltma(h.uretimEmriId) : bilinmeyen, sayilinca(h, nereye));
      } else if (nereye !== null && donen !== undefined) {
        tasi(donen.yer, nereye, donen.miktar, bilinmeyen);
        koy(nereye, h.miktar - donen.miktar);
      } else if (nereye !== null) gir(h, nereye);
      else if (nereden !== null) cik(h, nereden);
    }
    toplam += topla(islem.filter((h) => giren(h) !== null)) - topla(islem.filter((h) => cikan(h) !== null));
    if (toplam <= 0n) paylar = [];
    belirsiz = enAz(belirsiz, topla(paylar.filter((p) => !kararli(p))));
  }

  // Hareketlerden bulunamayan fark: fazlası aynı statünün eksik yerine yazılır, kalan eksik kimsenin değildir.
  const yerler = [...bakiyeler, ...paylar].filter((y, i, l) => l.findIndex((x) => ayniYer(x, y)) === i);
  const farki = (y: RedYeri): bigint => topla(bakiyeler.filter((b) => ayniYer(b, y))) - topla(paylar.filter((p) => ayniYer(p, y)));
  for (const eksik of yerler) {
    for (const fazla of yerler.filter((y) => y.statuId === eksik.statuId)) {
      const m = enAz(farki(eksik), -farki(fazla));
      if (m > 0n) tasi(fazla, eksik, m, bilinmeyen);
    }
  }
  for (const y of yerler) { al(y, -farki(y), bilinmeyen); koy(y, farki(y)); }

  const sonuc: RedPayi[] = [];
  for (const { hareketId: _, ...p } of paylar) {
    const ayni = sonuc.find((x) => ayniYer(x, p) && x.tur === p.tur && x.sahip === p.sahip && x.onceki === p.onceki && x.uretimEmriId === p.uretimEmriId && x.neden === p.neden);
    if (ayni === undefined) sonuc.push(p); else ayni.miktar += p.miktar;
  }
  return { paylar: sonuc, belirsiz };
}

// ---- Uygunsuzluk sürerken verilen karar -------------------------------------------------------------------------------------------
export type LotPayi = RedPayi & { partiId: number };
export interface LotYeri { konumId: number; partiId: number | null }
export const ayniLot = (a: LotYeri, b: LotYeri): boolean => a.konumId === b.konumId && a.partiId === b.partiId;
export interface KaliteSatiri { konumId: number; partiId: number | null; partiEmriId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; serbest: string }
// bekleyen: serbest miktarın gerçekten karar bekleyen (kırmızı olmayan) bölümü.
export type KararYeri = KararSatiri & { partiEmriId: number | null; bekleyen: bigint };

// Uygunsuzluğa alınmış bekleyen paylar uygunsuzluk hiç açılmamış gibi kendi yerinde ve kendi işinde durur. Karar bu hâle göre dağıtılır; uygunsuzluktan
// önce de sonra da verilse aynı parçaya düşer. Kırmızının yoldaki teslime ayrılmış bölümü serbest görünmez.
export function uygunsuzluksuzHal(
  satirlar: readonly KaliteSatiri[], netler: readonly KararNeti[], paylar: readonly LotPayi[],
): { satirlar: KararYeri[]; netler: KararNeti[] } {
  const yerler: KararYeri[] = [];
  for (const s of satirlar) {
    const kirmizi = s.kaliteDurumu === 'red';
    const miktar = kirmizi ? topla(paylar.filter((p) => ayniLot(p, s))) : binde(s.miktar);
    if (miktar <= 0n) continue;
    const kullanilabilir = binde(s.serbest) > 0n ? binde(s.serbest) : 0n;
    const serbest = kirmizi ? enAz(miktar, kullanilabilir) : binde(s.serbest);
    let yer = yerler.find((y) => ayniLot(y, s));
    if (yer === undefined) yerler.push(yer = { konumId: s.konumId, partiId: s.partiId, partiEmriId: s.partiEmriId, miktar: '0', serbest: '0', bekleyen: 0n });
    yer.miktar = bindenMetin(binde(yer.miktar) + miktar);
    yer.serbest = bindenMetin(binde(yer.serbest) + serbest);
    if (!kirmizi) yer.bekleyen = kullanilabilir;
  }
  const sonuc = netler.map((n) => ({ ...n }));
  for (const { konumId, partiId, uretimEmriId, miktar } of paylar) {
    if (uretimEmriId === null) continue;
    const net = sonuc.find((n) => ayniLot(n, { konumId, partiId }) && n.uretimEmriId === uretimEmriId);
    if (net === undefined) sonuc.push({ konumId, partiId, uretimEmriId, net: bindenMetin(miktar), yurutulen: '0', yolda: '0', yerinde: true });
    else net.net = bindenMetin(binde(net.net) + miktar);
  }
  return { satirlar: yerler, netler: sonuc };
}
