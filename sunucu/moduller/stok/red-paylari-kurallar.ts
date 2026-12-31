import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin, type KararNeti, type KararSatiri } from './kurallar.ts';

// 5383: lottaki kırmızı (red) parça nereden geldi, adetle (saf hesap). Uygunsuzluğun aldığı parça kapanışta önceki hâline döner, sayımda bulunan
// onunla birlikte çıkar, başka kararla kırmızı olan kalır. Kırmızı lotta hangi parçanın hangisi olduğu bilinmez; hesap adetledir.

// Kararı tanıtan başlıklar; hareketi yazan yer de bunları kullanır.
export const KALITE_KARARI = 'Kalite kararı';
// 5612: ara hâlden eksiye serbest yazılmış geçişin kırmızı ya da bekleyen parçadan yeniden yazılması.
export const KUSURLU_GECIS = 'Önceki operasyonun parçası sonradan sayıldı';
export const ILK_PARCA_RETI = `${KALITE_KARARI}: ret`;
// 5717: lotuna ayrılmamış reddedilen parçanın kırmızıya alınması; kaydın payından ne kadarının serbestten çıktığı buradan okunur.
export const AYRILAN_REDDI = `${KALITE_KARARI} red · hatalı kaydı `;
export const ayrilanReddiAciklamasi = (hataliKaydiId: number): string => `${AYRILAN_REDDI}${String(hataliKaydiId)}`;
export const OLCUM_KARARI = 'Sınır dışı ölçüm';
export const NUMUNE_REDDI = 'Numune reddi';
export const GIRIS_KONTROLU = 'Giriş kontrolü';
export const FASON_GKK_ACIKLAMASI = 'Fason GKK kararı';
// Kalite istasyonunun lot reddi (564 6 a, 4823). Reddin hareketi ve kalkışı bu başlıktan tanınır.
export const LOT_REDDI = 'Lot reddi';
export const LOT_REDDI_KALKTI = 'Lot reddi kalktı';
// Hatalı ayrılan parçanın kararıyla kalkan ret; karar parçayı aynı işlemde sayar.
export const KARARLA_KALKTI = `${LOT_REDDI_KALKTI} · hatalı parça kararı`;
// Kararını beklerken uygunsuzluğu kapanmış parçanın bırakılması (5620); hareketin sonunda yazar.
export const UYGUNSUZLUK_KAPANDI = ' · uygunsuzluk kapandı';
// Kırmızı malzemeden sayılan parça kırmızı girer; kararı bekleniyorsa sayımın hareketi sonunda bunu söyler.
export const KARARINI_BEKLER = ' · kararını bekler';
// Kırmızı parçaya verilen şartlı kabul (5574): parça kırmızı kalır, uygunsuzluk kapanınca şartlı olur. Kararın hareketi sonunda bunu söyler.
export const SARTLI_KABUL_EDILDI = ' · şartlı kabul edildi';
// Sayımın kendi kararını bekleyen girişi: beklemede ya da reddedilmiş girdiden kırmızı.
export const kendiKararini = (g: { kalite: string; aciklama: string | null }): boolean => g.kalite === 'karar_bekliyor' || (g.kalite === 'red' && g.aciklama?.endsWith(KARARINI_BEKLER) === true);
// Uygunsuzluk sürerken verilen karar parçayı uygunsuzluktan çeker, serbest kalanı geri verir. Bu iki hareket uygunsuzluğun ayırması ya da bırakması
// değildir.
export const KARAR_ICIN_ALINDI = `${KALITE_KARARI} için uygunsuzluktan alındı`;
export const UYGUNSUZLUK_SURUYOR = ' · uygunsuzluk sürüyor';
// Kalkan lot reddinin parçası, hâlâ açık uygunsuzluğuna döner. Başlığı lot reddininki değildir: yeni bir ret sayılmaz.
export const RET_KALKINCA_VERILDI = `${KALITE_KARARI}${UYGUNSUZLUK_SURUYOR} · lot reddi kalktı`;
const kararlaKalkti = (h: { aciklama: string | null }): boolean => h.aciklama?.includes(KARARLA_KALKTI) === true;
export const kararinHareketiMi = (aciklama: string | null): boolean => aciklama?.startsWith(KARAR_ICIN_ALINDI) === true || aciklama?.includes(UYGUNSUZLUK_SURUYOR) === true;
// 5383'ten önce yazılmış kapanışın hareketi defterde yoktur, açıklamasından tanınır.
const ESKI_KAPANIS = /^Uygunsuzluk .+ MRB kararı/;

export type RedNedeni = 'ilk_parca' | 'olcum' | 'lot_reddi' | 'numune' | 'giris_kontrolu' | 'diger';
const NEDENLER: readonly (readonly [string, RedNedeni])[] = [
  [ILK_PARCA_RETI, 'ilk_parca'], [OLCUM_KARARI, 'olcum'], [LOT_REDDI, 'lot_reddi'], [NUMUNE_REDDI, 'numune'], [GIRIS_KONTROLU, 'giris_kontrolu'], [FASON_GKK_ACIKLAMASI, 'giris_kontrolu'],
];

export interface RedYeri { konumId: number; statuId: number | null }
// 5398: parçayı kırmızı yapan uygunsuzluklardan biri. partiId: uygunsuz malzemenin lotu; parçayı uygunsuzluk kendisi aldıysa null. statuId, zaman: o
// malzemeyle sayıldığı hâl ve an.
export interface Soy { sahip: string; partiId: number | null; statuId: number | null; zaman: bigint }
export interface RedPayi extends RedYeri {
  tur: 'uygunsuzluk' | 'sayim' | 'baska';
  // Uygunsuzlukta: kaydın kimliği, parçanın ondan önceki hâli ve alındığı iş. Başka kararda: kararın nedeni.
  sahip: string | null; onceki: KaliteDurumu | null; uretimEmriId: number | null; neden: RedNedeni | null;
  // Kırmızı malzemeden yapılmış parçada: uygunsuzluklarının hepsi (sahip ilkidir). Sayımda bulunan ya da başka kararla kırmızı malzemeden yapılmışsa boştur.
  turetilen?: readonly Soy[];
  // Malzemesinin, kararı verilmemiş ya da ret olabilecek hâlleri: kararını beklerken ya da adım adım yapılırken geçtiği yerler.
  bekleyenKaynaklar?: readonly BekleyenKaynak[];
  miktar: bigint;
}
export interface BekleyenKaynak extends RedYeri { partiId: number; uretimEmriId: number | null }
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
  // Hatalı lotundan şartlı kabul kararıyla dönen parça.
  sartliDonen?: boolean;
  // Mikrosaniye.
  zaman?: bigint;
}
// Kırmızı girişin kaynağına göre bölümleri (kirmizi-soyu-kurallar). alinan: lotun içinde taşınan parçanın kendi payları. null: kaynağı bilinmiyor.
export type KaynakBolumu = Omit<RedPayi, 'konumId' | 'statuId'>;
export type KaynakBulucu = (h: RedHareketi, alinan: readonly RedPayi[]) => KaynakBolumu[] | null;
export interface RedHesabi {
  // Hareketleri verilen işlemle birlikte işler; verilmezse hepsini. false: o işlem şu an işleniyor (zincir kendine döndü).
  ilerle(islem?: string): boolean;
  // Lottan çıkan hareketin götürdüğü paylar; geri alınmış çıkışta yazıldığı andakiler.
  giden(hareketId: number): readonly RedPayi[];
  bitir(bakiyeler: readonly (RedYeri & { miktar: bigint })[]): RedSonucu;
}
export interface RedSonucu {
  paylar: RedPayi[]; belirsiz: bigint;
  // Lottan çıkan hareketin götürdüğü paylar; geri alınmış çıkış yoktur.
  gidenler: ReadonlyMap<number, readonly RedPayi[]>;
  // Lottan çıkmış yapılmış parça, çıkışı başına; geri alınmış çıkış yoktur.
  yapilmisCikan: { hareketId: number; statuId: number | null; uretimEmriId: number | null; miktar: bigint }[];
  // Lota uygunsuz malzemeden yapılmış parça girmiş; bugün durmasa da.
  yapilmisGirdi?: true;
}

type Pay = RedPayi & { hareketId: number | null };
type Uyar = (p: Pay) => boolean;
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
export const soyAnahtari = (p: RedPayi): string =>
  (p.turetilen === undefined ? '' : JSON.stringify([p.turetilen.map((s) => [s.sahip, s.partiId, s.statuId, String(s.zaman)]), p.bekleyenKaynaklar ?? null]));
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
export const redPaylari = (
  partiId: number, hareketler: readonly RedHareketi[], bakiyeler: readonly (RedYeri & { miktar: bigint })[], birakmayan: ReadonlySet<string> = new Set(),
): RedSonucu => redHesabi(partiId, hareketler, birakmayan).bitir(bakiyeler);

export function redHesabi(
  partiId: number, hareketler: readonly RedHareketi[], birakmayan: ReadonlySet<string> = new Set(), kaynagi: KaynakBulucu | null = null,
): RedHesabi {
  // Hangi parçanın gittiği bilinmiyorsa önce kararı verilmiş olan gitmiş sayılır.
  const kararli: Uyar = (p) => baska(p) || (p.sahip !== null && birakmayan.has(p.sahip)) || p.turetilen?.some((s) => birakmayan.has(s.sahip)) === true;
  const bilinmeyen: readonly Uyar[] = [kararli, sayim, ...uygunsuzluk()];
  let gidenSirasi: readonly Uyar[] = bilinmeyen, donusten: Uyar = () => false;
  let karari: (p: Pay) => Partial<Pay> = () => ({});
  const sayimEksigi: readonly Uyar[] = [sayim, kararli, ...uygunsuzluk()];
  // Sayımın azaltılması kararı verilmiş parçaya dokunmaz; önce sayımı azaltılan işin uygunsuzluktaki parçası eksilir. Aynı işte hurda gibi bırakmayan
  // kararla kapanmış uygunsuzluğunki, açık olanınkinden sonra gelir.
  const azaltma = (...emirler: (number | null)[]): Uyar[] => {
    const emrin: Uyar = (p) => p.uretimEmriId === null || emirler.includes(p.uretimEmriId);
    return [...uygunsuzluk((p) => !kararli(p) && emrin(p)), ...uygunsuzluk(emrin), ...uygunsuzluk((p) => !kararli(p)), ...uygunsuzluk(), sayim, baska];
  };
  let paylar: Pay[] = [];
  let belirsiz = 0n;
  let toplam = 0n;
  const yapilmisCikan: RedSonucu['yapilmisCikan'] = [];
  let yapilmisGirdi = false;
  const gidenler = new Map<number, Pay[]>();
  // Süren karar için uygunsuzluktan çekilmiş paylar: geri verilince bütün sahipleriyle döner, defterde yalnız biri yazar.
  const cekilenler: Pay[] = [];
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
  const tasi = (
    nereden: RedYeri, nereye: RedYeri, miktar: bigint, sira: readonly Uyar[], yeniHal: (p: Pay) => Partial<Pay> = () => ({}), bol: (l: Pay[]) => readonly KaynakBolumu[] = (l) => l,
  ): void => {
    const alinan = al(nereden, miktar, sira).map((p) => ({ ...p, ...yeniHal(p) }));
    for (const p of bol(alinan)) koy(nereye, p.miktar, { hareketId: null, ...p });
    koy(nereye, miktar - topla(alinan));
  };
  // Azaltılan sayımın yan malzemesi geri verilmiştir: parça onun uygunsuzluğundan kurtulur.
  const soyundan = (p: Pay, statuId: number | null): Partial<Pay> => {
    const kalan = p.turetilen?.filter((s) => s.partiId === null || s.statuId !== statuId);
    return kalan === undefined || kalan.length === 0 || kalan.length === p.turetilen!.length ? {} : { sahip: kalan[0]!.sahip, turetilen: kalan };
  };
  // Sayım uygunsuzluktaki parçanın önceki hâlini de değiştirir: sayılan parça kararını beklemeye başlar, işlenmemiş malzemeye dönen artık beklemez.
  const sayilinca = (h: RedHareketi, nereye: RedYeri) => (p: Pay): Partial<Pay> => {
    if (!uygunsuz(p) || p.statuId === nereye.statuId) return {};
    if (!h.geriCevirme && h.aciklama?.endsWith(KARARINI_BEKLER) === true) return { onceki: 'karar_bekliyor', uretimEmriId: h.uretimEmriId };
    if (p.onceki === 'serbest' && !h.geriCevirme && h.aciklama?.endsWith(SARTLI_KABUL_EDILDI) === true) return { onceki: 'sartli' };
    if (p.onceki !== 'karar_bekliyor') return {};
    return nereye.statuId === null ? { onceki: 'serbest' } : { uretimEmriId: p.uretimEmriId ?? h.uretimEmriId };
  };

  const gir = (h: RedHareketi, yer: RedUcu): void => {
    if (h.sahip !== null) {
      // Ölçümle ayrılmış parçanın kararı verilmiştir: kaydı kapanınca yeniden karar beklemez.
      const onceki = basligi(h, OLCUM_KARARI) ? 'serbest' : h.kaynak?.kalite ?? 'serbest';
      let kalan = h.miktar;
      for (const c of kararinHareketiMi(h.aciklama) ? cekilenler : []) {
        const m = enAz(kalan, c.miktar);
        if (m <= 0n || c.sahip !== h.sahip || !ayniYer(c, yer)) continue;
        c.miktar -= m;
        kalan -= m;
        koy(yer, m, { ...c, onceki, uretimEmriId: h.uretimEmriId, ...(kararlaKalkti(h) ? { hareketId: h.id } : {}) });
      }
      koy(yer, kalan, { tur: 'uygunsuzluk', sahip: h.sahip, onceki, uretimEmriId: h.uretimEmriId, neden: null, hareketId: h.id });
    } else if (h.tur === 'sayim_fazla') koy(yer, h.miktar, { tur: 'sayim', neden: null });
    else {
      const bolumler = kaynagi?.(h, []) ?? [];
      yapilmisGirdi ||= bolumler.some((b) => b.turetilen !== undefined);
      for (const b of bolumler) koy(yer, b.miktar, { ...b, hareketId: h.id });
      koy(yer, h.miktar - topla(bolumler), { neden: nedeni(h), hareketId: h.id });
    }
  };
  const cik = (h: RedHareketi, yer: RedUcu): void => {
    if (h.sahip !== null) {
      const alinan = al(yer, h.miktar, sahibinin(h));
      if (kararinHareketiMi(h.aciklama)) cekilenler.push(...alinan);
    }
    else if (h.aciklama !== null && ESKI_KAPANIS.test(h.aciklama)) al(yer, h.miktar, [uygunsuz, sayim, baska]);
    else if (h.hedef?.partiId === partiId) {
      // Yan malzemesi kırmızı olduğu için kırmızı sayılmış parça, sayımı azaltılınca önceki hâline döner.
      const buSayimin: Uyar = (p) => p.turetilen !== undefined && h.uretimEmriId !== null && p.uretimEmriId === h.uretimEmriId && yer.statuId !== h.hedef!.statuId;
      al(yer, h.miktar, [(p) => donusten(p) && (!basligi(h, LOT_REDDI_KALKTI) || p.neden === 'lot_reddi'), (p) => basligi(h, LOT_REDDI_KALKTI) && p.neden === 'lot_reddi', buSayimin, ...bilinmeyen]);
    } else {
      const alinan = al(yer, h.miktar - (donenler.get(h.id)?.miktar ?? 0n), h.tur === 'sayim_eksik' ? sayimEksigi : gidenSirasi).map((p) => ({ ...p, ...karari(p) }));
      gidenler.set(h.id, alinan);
      for (const p of alinan) if (uygunsuz(p) && p.turetilen !== undefined) yapilmisCikan.push({ hareketId: h.id, statuId: p.statuId, uretimEmriId: p.uretimEmriId, miktar: p.miktar });
      belirsiz += topla(alinan.filter(kararli));
    }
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
      const girisin: Uyar = (p) => p.hareketId !== null && girisler.has(p.hareketId);
      al(yer, fark, [(p) => girisin(p) && !baska(p), girisin, ...azaltma(...buYerin.map((h) => h.uretimEmriId))]);
      koy(yer, -fark);
      // Kalan artık yeniden yazılan girişindir; sayım yine azaltılırsa oradan bulunur.
      const yeniGiris = yeniden.find((h) => ayniYer(giren(h)!, yer))?.id ?? null;
      for (const p of paylar) if (girisin(p)) p.hareketId = yeniGiris;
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
  for (const h of [...hareketler].sort((a, b) => Number(silinen.has(a.id)) - Number(silinen.has(b.id)) || a.id - b.id)) islemler.set(h.islem, [...islemler.get(h.islem) ?? [], h]);
  const sirayla = [...islemler].map(([kimlik, l]) => ({ kimlik, silinenler: l.filter((h) => silinen.has(h.id)), islem: l.filter((h) => !silinen.has(h.id)) }))
    .sort((a, b) => (a.islem[0] ?? a.silinenler[0]!).id - (b.islem[0] ?? b.silinenler[0]!).id);

  // Geri alınmış çıkış lottan bir şey götürmez; ürünü aynı sayımın kalanıyla durabilir, kaynağı bundan okunur.
  const gidecekti = (cikislar: readonly RedHareketi[]): void => {
    const duran = paylar.map((p) => ({ ...p }));
    for (const h of cikislar) gidenler.set(h.id, al(cikan(h)!, h.miktar, bilinmeyen));
    paylar = duran;
  };
  const isle = ({ islem, silinenler }: { islem: readonly RedHareketi[]; silinenler: readonly RedHareketi[] }): void => {
    // Kararla başka lottan dönen parça aynı işlemde sayılır ya da hurdaya çıkar: o hareketler önce onu götürür, şartlı kararı da onunla gider.
    // Dönüşte açık uygunsuzluğa katılmış ya da lot reddi kalkınca kaydına geri verilmiş parça da öyledir: katılışı aynı işlemdedir.
    const donusler = new Map(islem.filter((h) => h.kaynak !== null && h.kaynak.kalite !== 'red' && (h.kaynak.partiId !== partiId || (h.sahip !== null && (!kararinHareketiMi(h.aciklama) || kararlaKalkti(h))))).map((h) => [h.id, h.sartliDonen === true]));
    donusten = (p) => p.hareketId !== null && donusler.has(p.hareketId);
    gidenSirasi = donusler.size === 0 ? bilinmeyen : [donusten, ...bilinmeyen];
    karari = (p) => (p.onceki === 'serbest' && p.hareketId !== null && donusler.get(p.hareketId) === true ? { onceki: 'sartli' } : {});
    gidecekti(silinenler.filter((h) => h.geriAlinanId === null && cikan(h) !== null && h.hedef?.partiId !== partiId));
    for (const h of sayimiDuzelt(islem)) {
      const nereye = giren(h), nereden = cikan(h), donen = h.donenCikisId === null ? undefined : donenler.get(h.donenCikisId);
      if (nereye !== null && nereden !== null) {
        const yeniHal = sayilinca(h, nereye);
        tasi(nereden, nereye, h.miktar, h.sahip !== null ? sahibinin(h) : h.geriCevirme ? azaltma(h.uretimEmriId) : gidenSirasi,
          (p) => ({ ...karari(p), ...yeniHal(p), ...(h.geriCevirme ? soyundan(p, nereden.statuId) : {}) }),
          (l) => (h.sahip !== null || h.geriCevirme || nereden.statuId === nereye.statuId ? null : kaynagi?.(h, l)) ?? l);
      } else if (nereye !== null && donen !== undefined) {
        tasi(donen.yer, nereye, donen.miktar, bilinmeyen);
        koy(nereye, h.miktar - donen.miktar);
      } else if (nereye !== null) gir(h, nereye);
      else if (nereden !== null) cik(h, nereden);
    }
    toplam += topla(islem.filter((h) => giren(h) !== null)) - topla(islem.filter((h) => cikan(h) !== null));
    if (toplam <= 0n) paylar = [];
    belirsiz = enAz(belirsiz, topla(paylar.filter((p) => !kararli(p))));
  };
  let sirada = 0, suruyor = false;
  const ilerle = (kimlik?: string): boolean => {
    const son = kimlik === undefined ? sirayla.length - 1 : sirayla.findIndex((x) => x.kimlik === kimlik);
    if (suruyor) return son < sirada;
    suruyor = true;
    for (; sirada <= son; sirada++) isle(sirayla[sirada]!);
    suruyor = false;
    return true;
  };

  const bitir: RedHesabi['bitir'] = (bakiyeler) => {
    ilerle();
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
      const ayni = sonuc.find((x) => ayniYer(x, p) && x.tur === p.tur && x.sahip === p.sahip && x.onceki === p.onceki && x.uretimEmriId === p.uretimEmriId && x.neden === p.neden && soyAnahtari(x) === soyAnahtari(p));
      if (ayni === undefined) sonuc.push(p); else ayni.miktar += p.miktar;
    }
    return { paylar: sonuc, belirsiz, gidenler: new Map([...gidenler].filter(([id]) => !silinen.has(id))), yapilmisCikan, ...(yapilmisGirdi ? { yapilmisGirdi } : {}) };
  };
  return { ilerle, bitir, giden: (id) => gidenler.get(id) ?? [] };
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

// İşi yazılmadan alınmış payın önünden sayılan ya da sayımı geri alınan, işin kırmızı netini eksiye düşürür; bekleyen neti eski yerinde kalır. Eksilenin
// bekleyen mi serbest mi olduğu yazmaz: net, yerde duran bekleyeni aştığı kadar düşer. Aşmıyorsa eksilen serbestti.
export function kirmizidanEksileniDus({ satirlar, netler }: { satirlar: readonly KararYeri[]; netler: readonly KararNeti[] }, kirmizi: readonly KararNeti[]): KararNeti[] {
  const sonuc = netler.map((n) => ({ ...n }));
  for (const k of kirmizi) {
    const eksi = -binde(k.net), n = sonuc.find((x) => x.uretimEmriId === k.uretimEmriId && ayniLot(x, k));
    if (eksi <= 0n || n === undefined) continue;
    const yerin = sonuc.filter((x) => ayniLot(x, k));
    const duran = satirlar.filter((s) => ayniLot(s, k)).reduce((t, s) => t + binde(s.miktar), 0n) - yerin.reduce((t, x) => t + binde(x.yolda), 0n);
    const fazla = yerin.reduce((t, x) => t + (binde(x.net) > 0n ? binde(x.net) : 0n), 0n) - (duran > 0n ? duran : 0n);
    if (fazla > 0n) n.net = bindenMetin(binde(n.net) - enAz(eksi, fazla));
  }
  return sonuc;
}
