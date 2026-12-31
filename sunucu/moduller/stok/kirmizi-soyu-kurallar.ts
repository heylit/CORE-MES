import { eksiKapanisiMi, kapananinAciklamasi } from './kurallar.ts';
import { type BekleyenKaynak, KARARINI_BEKLER, type KaynakBolumu, type RedHareketi, type RedHesabi, redHesabi, type RedPayi, type RedSonucu, type RedYeri, SARTLI_KABUL_EDILDI, type Soy } from './red-paylari-kurallar.ts';

// 5398: uygunsuz malzemeden yapılmış parça hangi uygunsuzluğundur (saf). Sayım, malzemenin kırmızı çıkışını ve ürünün kırmızı girişini aynı işlemde
// yazar; lot değiştirme tek harekettir, fason dönüşü çıkışını gösterir. Hesap adetledir; kaynağı bulunamayan pay başka kararla kırmızı sayılır.

// Sayımın yazdığı hareket: girenler ürün ya da adımın hâline çevrilen parça, çıkanlar sarf edilen malzeme. Kalitesi ne olursa olsun hepsi gelir;
// malzemenin ürüne oranı bunların toplamından bulunur.
export interface SayimHareketi {
  id: number; islem: string; uretimEmriId: number | null; aciklama: string | null; giren: boolean; cevirme: boolean;
  malzemeId: number; statuId: number | null; partiId: number | null; kirmizi: boolean; miktar: bigint;
}
export interface RedLotu { hareketler: readonly RedHareketi[]; bakiyeler: readonly (RedYeri & { miktar: bigint })[] }

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const kirmiziMi = (h: RedHareketi, uc: 'kaynak' | 'hedef'): boolean => h[uc]?.kalite === 'red';
const yukari = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

// Kaynağı başka hareketlerde aranacak kırmızı giriş: üretimin girişi, lot değiştirme, başka lottan çıkıp fasondan dönen ve yan malzemesi
// yüzünden (ya da kendisi kırmızıyken) adımın hâline çevrilen parça.
export const kaynagiAranir = (h: RedHareketi, partiId: number): boolean =>
  h.sahip === null && h.hedef?.partiId === partiId && kirmiziMi(h, 'hedef') && !h.geriCevirme && h.tur !== 'geri_alma'
  && (h.uretimGirisi || h.donenCikisId !== null || lotDegistirme(h) || hatalidanDonen(h) || cevirme(h));
export const lotDegistirme = (h: RedHareketi): boolean => h.kaynak !== null && kirmiziMi(h, 'kaynak') && h.kaynak.partiId !== null && h.kaynak.partiId !== h.hedef?.partiId;
// 5349: hatalı ayrılan kırmızı parça kendi lotunda kararını bekler (ayrilanHatali), kararla ayrıldığı kaliteye, kırmızıya döner.
export const hatalidanDonen = (h: RedHareketi): boolean => h.kaynak !== null && !kirmiziMi(h, 'kaynak') && kirmiziMi(h, 'hedef') && h.kaynak.partiId !== null && h.kaynak.partiId !== h.hedef!.partiId;
export const ayrilanHatali = (h: RedHareketi, partiId: number): boolean => h.hedef?.partiId === partiId && !kirmiziMi(h, 'hedef') && kirmiziMi(h, 'kaynak') && h.kaynak!.partiId !== null && h.kaynak!.partiId !== partiId;
const cevirme = (h: RedHareketi): boolean => h.uretimEmriId !== null && h.kaynak !== null && h.kaynak.partiId === h.hedef?.partiId && h.kaynak.statuId !== h.hedef?.statuId;

// Bir işlemde birden çok işin ve adımın sayımı yazılabilir (üretim girişi tablosu). Malzemenin açıklaması girişinkinin aynısı ya da başıdır.
const ayniSayim = (giren: { islem: string; uretimEmriId: number | null; aciklama: string | null }, cikan: SayimHareketi): boolean =>
  giren.islem === cikan.islem && giren.uretimEmriId !== null && giren.uretimEmriId === cikan.uretimEmriId && giren.aciklama !== null && cikan.aciklama !== null
  && (giren.aciklama === cikan.aciklama || giren.aciklama.startsWith(`${cikan.aciklama} · `) || kapananMi(giren.aciklama, cikan.aciklama));
// 5771: sayılmış sarf, lot gelince kırmızı lottan yeniden yazılır, ürün aynı işlemde kırmızıya döner. İşaret birinde başta, ötekinde sondadır; uzun
// açıklamanın sonu kesilmiş olabilir.
const kapananMi = (giren: string, cikan: string): boolean => {
  if (!eksiKapanisiMi(giren) || !eksiKapanisiMi(cikan)) return false;
  const [a, b] = [kapananinAciklamasi(giren), kapananinAciklamasi(cikan)];
  return a.startsWith(b) || b.startsWith(a);
};

interface Bolum { miktar: bigint; baska: RedPayi | null; soy: readonly Soy[]; onceki: RedPayi['onceki']; bekleyenler: readonly BekleyenKaynak[] }
export interface SayimKaynagi { malzemeId: number; statuId: number | null; toplam: bigint; giden: readonly (RedPayi & { partiId: number })[]; bilinmeyen: bigint }

const soyunaEkle = (a: readonly Soy[], b: readonly Soy[]): Soy[] => {
  const sonuc = [...a];
  for (const s of b) {
    const i = sonuc.findIndex((x) => x.sahip === s.sahip);
    if (i < 0) sonuc.push(s);
    // Aynı uygunsuzluğun iki malzemesinden sonra sayılanı geçerlidir: karardan sonraysa parça bırakılmaz.
    else if (sonuc[i]!.partiId !== null && (s.partiId === null || s.zaman > sonuc[i]!.zaman)) sonuc[i] = s;
  }
  return sonuc;
};
const kaynakSoyu = (p: RedPayi & { partiId: number }, statuId: number | null, zaman: bigint): Soy[] =>
  (p.turetilen ?? []).map((s) => (s.partiId === null ? { sahip: s.sahip, partiId: p.partiId, statuId, zaman } : { ...s, statuId }))
    .concat(p.turetilen === undefined && p.sahip !== null ? [{ sahip: p.sahip, partiId: p.partiId, statuId, zaman }] : []);
const yerleriBirlestir = (l: readonly BekleyenKaynak[]): BekleyenKaynak[] =>
  l.filter((a, i) => l.findIndex((b) => a.partiId === b.partiId && a.konumId === b.konumId && a.statuId === b.statuId && a.uretimEmriId === b.uretimEmriId) === i);
// Yapılmış parçanın kararını beklediği girişinde yazmayabilir: yeri her zaman verilir, kararı orada aranır.
const bekleyenleri = (p: RedPayi & { partiId: number }): BekleyenKaynak[] => [
  ...(p.bekleyenKaynaklar ?? []),
  ...(p.onceki === 'karar_bekliyor' || p.turetilen !== undefined ? [{ partiId: p.partiId, konumId: p.konumId, statuId: p.statuId, uretimEmriId: p.uretimEmriId }] : []),
];

// Bir sayımın kırmızı girişlerini sırayla böler. girenToplam: sayımın verdiği parça, kalitesine bakmadan.
export function sayimBolucusu(kaynaklar: readonly SayimKaynagi[], girenToplam: bigint, tasinanYerinde: boolean): (h: RedHareketi, alinan: readonly RedPayi[]) => KaynakBolumu[] {
  // Taşınan parça adet adet gider; yan malzemenin hangi parçaya girdiği bilinmez. Hangisinin taşınan olduğu seçilemiyorsa hepsi yan malzemedir.
  const adaylar = tasinanYerinde ? [] : kaynaklar.length === 1 ? kaynaklar : kaynaklar.filter((k) => k.statuId !== null);
  const tasinan = adaylar.length === 1 ? adaylar[0]! : null;
  const adetle = (k: SayimKaynagi, miktar: bigint): bigint => (k.toplam <= 0n ? girenToplam : yukari(miktar * girenToplam, k.toplam));
  const baskasi = (k: SayimKaynagi): { miktar: bigint; ornek: RedPayi | null } => {
    const l = k.giden.filter((p) => p.tur === 'baska');
    return { miktar: adetle(k, topla(l) + k.bilinmeyen), ornek: l[0] ?? null };
  };
  const yanlar = kaynaklar.filter((k) => k !== tasinan);
  const yanBaskasi = yanlar.map(baskasi).filter((b) => b.miktar > 0n);
  let yanBaska = topla(yanBaskasi);
  const sirala = (k: SayimKaynagi) => k.giden.filter((p) => p.tur !== 'baska');
  const yanBolumu = (h: RedHareketi): Pick<Bolum, 'soy' | 'onceki' | 'bekleyenler'> & { var: boolean } => {
    const l = yanlar.flatMap(sirala), statuId = h.hedef!.statuId;
    return { var: l.length > 0, soy: l.reduce((t, p) => soyunaEkle(t, kaynakSoyu(p, statuId, h.zaman ?? 0n)), [] as Soy[]), onceki: l.some((p) => p.onceki === 'sartli') ? 'sartli' : 'serbest', bekleyenler: l.flatMap(bekleyenleri) };
  };
  // Taşınanın kuyruğu: başka kararın payı önce ayrılır.
  const kuyruk: { miktar: bigint; pay: (RedPayi & { partiId: number }) | null; baska: boolean }[] = [];
  if (tasinan !== null) {
    const b = baskasi(tasinan);
    if (b.miktar > 0n) kuyruk.push({ miktar: b.miktar, pay: b.ornek as (RedPayi & { partiId: number }) | null, baska: true });
    for (const p of sirala(tasinan)) kuyruk.push({ miktar: adetle(tasinan, p.miktar), pay: p, baska: false });
  }
  const tasinanBolumu = (h: RedHareketi, pay: RedPayi & { partiId: number }, miktar: bigint): Bolum =>
    ({ miktar, baska: null, soy: kaynakSoyu(pay, h.hedef!.statuId, h.zaman ?? 0n), onceki: pay.onceki === 'sartli' ? 'sartli' : 'serbest', bekleyenler: bekleyenleri(pay) });

  return (h, alinan) => {
    const kapanan = eksiKapanisiMi(h.aciklama) ? h.kaynak?.kalite : undefined;
    const bekler = kapanan === 'karar_bekliyor' || h.aciklama?.endsWith(KARARINI_BEKLER) === true, sartli = kapanan === 'sartli' || h.aciklama?.endsWith(SARTLI_KABUL_EDILDI) === true;
    const temel: (Bolum & { asil?: RedPayi })[] = [];
    let kalan = h.miktar;
    const ver = (b: Bolum & { asil?: RedPayi }): void => { if (b.miktar > 0n) { temel.push(b); kalan -= b.miktar; } };
    if (tasinanYerinde) for (const p of alinan) ver({ miktar: p.miktar, baska: p.tur === 'baska' ? p : null, soy: [], onceki: p.onceki, bekleyenler: p.bekleyenKaynaklar ?? [], asil: p });
    // Kararını bekleyen giriş önce kararını bekleyen malzemeden gelir.
    for (const k of bekler ? [...kuyruk].sort((a, b) => Number(b.pay?.onceki === 'karar_bekliyor') - Number(a.pay?.onceki === 'karar_bekliyor')) : kuyruk) {
      const m = enAz(k.miktar, kalan);
      if (m <= 0n) continue;
      k.miktar -= m;
      ver(k.baska || k.pay === null ? { miktar: m, baska: k.pay ?? BILINMEYEN, soy: [], onceki: null, bekleyenler: [] } : tasinanBolumu(h, k.pay, m));
    }
    const yan = yanBolumu(h);
    // Giren kırmızı çıkandan çoksa artanı da aynı sebepler kırmızı yapmıştır.
    if (kalan > 0n) {
      const sebepler = tasinan === null ? [] : sirala(tasinan).map((p) => tasinanBolumu(h, p, 0n));
      if (sebepler.length > 0 || yan.var) {
        ver({
          miktar: kalan, baska: null, soy: sebepler.reduce((t, b) => soyunaEkle(t, b.soy), [] as Soy[]),
          onceki: sebepler.some((b) => b.onceki === 'sartli') ? 'sartli' : h.kaynak !== null && h.kaynak.kalite !== 'red' ? h.kaynak.kalite : 'serbest',
          bekleyenler: sebepler.flatMap((b) => b.bekleyenler),
        });
      } else ver({ miktar: kalan, baska: kuyruk[0]?.pay ?? yanBaskasi[0]?.ornek ?? BILINMEYEN, soy: [], onceki: null, bekleyenler: [] });
    }
    const sonuc: KaynakBolumu[] = [];
    for (const { asil, ...b } of temel) {
      const reddedilen = b.baska !== null ? 0n : enAz(yanBaska, b.miktar);
      yanBaska -= reddedilen;
      if (reddedilen > 0n) sonuc.push(baskaPayi(yanBaskasi[0]?.ornek ?? BILINMEYEN, h, reddedilen));
      const miktar = b.miktar - reddedilen;
      if (miktar <= 0n) continue;
      if (asil !== undefined && (b.baska !== null || yan.soy.length === 0)) { sonuc.push({ ...asil, miktar }); continue; }
      if (b.baska !== null) { sonuc.push(baskaPayi(b.baska, h, miktar)); continue; }
      const kendi: Soy[] = asil === undefined ? [...b.soy]
        : asil.turetilen !== undefined ? [...asil.turetilen] : asil.sahip === null ? [] : [{ sahip: asil.sahip, partiId: null, statuId: null, zaman: 0n }];
      const soy = soyunaEkle(kendi, yan.soy);
      const bekleyenler = yerleriBirlestir([...b.bekleyenler, ...yan.bekleyenler]);
      sonuc.push({
        tur: soy.length > 0 ? 'uygunsuzluk' : 'sayim', sahip: soy[0]?.sahip ?? null, neden: null, uretimEmriId: asil?.uretimEmriId ?? h.uretimEmriId, miktar, turetilen: soy,
        onceki: bekler ? 'karar_bekliyor' : soy.length === 0 ? null : sartli && asil?.onceki !== 'karar_bekliyor' ? 'sartli' : asil?.onceki === 'karar_bekliyor' || yan.onceki !== 'sartli' ? b.onceki ?? 'serbest' : 'sartli',
        ...(bekleyenler.length === 0 ? {} : { bekleyenKaynaklar: bekleyenler }),
      });
    }
    return sonuc;
  };
}
const BILINMEYEN: RedPayi = { konumId: 0, statuId: null, tur: 'baska', sahip: null, onceki: null, uretimEmriId: null, neden: 'diger', miktar: 0n };
const baskaPayi = (p: RedPayi, h: RedHareketi, miktar: bigint): KaynakBolumu => ({
  tur: 'baska', sahip: null, onceki: null, uretimEmriId: h.uretimEmriId, neden: p.neden ?? 'diger', miktar, ...(p === BILINMEYEN ? {} : { turetilen: [] }),
});

// Lotların payları, kırmızı girişlerin kaynağı öteki lotlardan bulunarak. lotlar kaynak lotları da içerir; içermediği lottan gelen pay başka kararındır.
// Her lot kendi hareketlerini sırasıyla işler; girişe gelince kaynak lot o işleme kadar ilerletilir. Aynı işlemde kendine dönen zincirin kaynağı
// bulunamaz, parça kırmızı kalır.
export function soyluRedler(
  lotlar: ReadonlyMap<number, RedLotu>, sayimlar: readonly SayimHareketi[], birakmayan: ReadonlySet<string> = new Set(),
): Map<number, RedSonucu> {
  const cikislar = new Map([...lotlar].flatMap(([partiId, l]) => l.hareketler.filter((h) => h.kaynak?.partiId === partiId && kirmiziMi(h, 'kaynak')).map((h) => [h.id, { partiId, h }] as const)));
  const hesaplar = new Map<number, RedHesabi>();
  const goturulen = new Map<number, (RedPayi & { partiId: number })[]>();
  const giden = (cikisId: number): (RedPayi & { partiId: number })[] => {
    const c = cikislar.get(cikisId), hesap = c === undefined ? undefined : hesaplar.get(c.partiId);
    if (c === undefined || hesap === undefined || !hesap.ilerle(c.h.islem)) return [];
    return hesap.giden(cikisId).map((p) => ({ ...p, partiId: c.partiId }));
  };
  // Tek hareketle gelen (lot değiştirme) ya da parça parça dönen (fason) paylar; başka kararın payı önce gelir.
  const tekKaynaktan = (cikisId: number, h: RedHareketi, bolumu: (p: RedPayi & { partiId: number }) => Omit<KaynakBolumu, 'miktar'>): KaynakBolumu[] => {
    let l = goturulen.get(cikisId);
    if (l === undefined) goturulen.set(cikisId, l = giden(cikisId).sort((a, b) => Number(b.tur === 'baska') - Number(a.tur === 'baska')));
    const sonuc: KaynakBolumu[] = [];
    let kalan = h.miktar;
    for (const p of l) {
      const m = enAz(kalan, p.miktar);
      if (m <= 0n) continue;
      p.miktar -= m;
      kalan -= m;
      sonuc.push({ ...bolumu(p), miktar: m });
    }
    return sonuc;
  };
  // Lotta kalan pay başka lota kendi hâliyle geçer.
  const oldugu = ({ partiId: _, konumId: _k, statuId: _s, ...p }: RedPayi & { partiId: number }): Omit<KaynakBolumu, 'miktar'> => p;
  const hatalidan = (h: RedHareketi): KaynakBolumu[] => {
    const sonuc: KaynakBolumu[] = [];
    for (const a of lotlar.get(h.kaynak!.partiId!)?.hareketler ?? []) {
      const miktar = h.miktar - topla(sonuc);
      if (miktar > 0n && a.id < h.id && ayrilanHatali(a, h.kaynak!.partiId!) && a.hedef!.statuId === h.kaynak!.statuId) sonuc.push(...tekKaynaktan(a.id, { ...h, miktar }, oldugu));
    }
    return sonuc;
  };
  const boluculer = new Map<string, ReturnType<typeof sayimBolucusu>>();
  const bolucu = (h: RedHareketi, partiId: number): ReturnType<typeof sayimBolucusu> | null => {
    const kendi = sayimlar.find((s) => s.giren && s.id === h.id);
    // Kapanışta yeniden yazılan sarfın lotsuz kalanı, kırmızıya dönen ürünün malzemesi değildir.
    const cikanlar = kendi === undefined ? [] : sayimlar.filter((s) => !s.giren && ayniSayim(h, s) && (s.kirmizi || !eksiKapanisiMi(h.aciklama)));
    if (kendi === undefined || !cikanlar.some((s) => s.kirmizi)) return null;
    const anahtar = `${h.islem}:${String(kendi.cevirme)}:${cikanlar.map((s) => s.id).join()}`;
    let b = boluculer.get(anahtar);
    if (b === undefined) {
      const kaynaklar: SayimKaynagi[] = [];
      for (const s of cikanlar) {
        let k = kaynaklar.find((x) => x.malzemeId === s.malzemeId && x.statuId === s.statuId);
        if (k === undefined) kaynaklar.push(k = { malzemeId: s.malzemeId, statuId: s.statuId, toplam: 0n, giden: [], bilinmeyen: 0n });
        k.toplam += s.miktar;
        if (!s.kirmizi) continue;
        const l = s.partiId === partiId ? [] : giden(s.id);
        k.giden = [...k.giden, ...l];
        k.bilinmeyen += s.miktar - topla(l);
      }
      const girenToplam = topla(sayimlar.filter((s) => s.giren && s.islem === h.islem && s.cevirme === kendi.cevirme && cikanlar.every((c) => ayniSayim(s, c))));
      boluculer.set(anahtar, b = sayimBolucusu(kaynaklar, girenToplam, kendi.cevirme));
    }
    return b;
  };
  for (const [partiId, { hareketler }] of lotlar) {
    hesaplar.set(partiId, redHesabi(partiId, hareketler, birakmayan, (h, alinan) => {
      if (!kaynagiAranir(h, partiId)) return null;
      if (h.donenCikisId !== null) return tekKaynaktan(h.donenCikisId, h, (p) => sayimBolucusu([{ malzemeId: 0, statuId: null, toplam: 1n, giden: [{ ...p, miktar: 1n }], bilinmeyen: 0n }], 1n, false)({ ...h, miktar: 1n }, [])[0]!);
      if (lotDegistirme(h)) return tekKaynaktan(h.id, h, oldugu);
      if (hatalidanDonen(h)) return hatalidan(h);
      return bolucu(h, partiId)?.(h, alinan) ?? null;
    }));
  }
  return new Map([...lotlar].map(([partiId, { bakiyeler }]) => [partiId, hesaplar.get(partiId)!.bitir(bakiyeler)]));
}
