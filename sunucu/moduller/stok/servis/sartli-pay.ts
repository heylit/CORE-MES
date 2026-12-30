import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import { binde, kolEksisiUstten, sartliHareketPaylari, type EmirPayi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, emirleriyle, type EmirAilesi } from './kol-emri.ts';

// Şartlı kabul edilen parça serbest satırdan ayrı durur; emirsiz lotta emri rezervden değil hareketinden bilinir. 4835: emri yazılmamış çıkış
// da hesaba girer. Sepet, teslim sınırı, parça yeri, kart payı, rafa taşıma ve fason gidişi bu tek hesabı okur.
export interface SartliSatir { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null }
// Kolun parçası `anaEmirId`nin hesabındadır; uretimEmriId hareketin emridir. duran: satırdaki kesin payı, pay: ondan yola çıkan düşülmüş.
export interface SartliEmirPayi { uretimEmriId: number; anaEmirId: number; duran: bigint; pay: bigint }
export interface SartliPaylar {
  // Hesap yalnız emirsiz lotu okur; lotu bir emrin olan satırda null döner, pay hareket netinden okunur.
  satirda: (x: SartliSatir) => SartliEmirPayi[] | null;
  // Açık emirlerin payı, kolları ana emirde toplanmış; kapanmış emrin artığı hiçbir emrin değildir.
  acikEmirler: (x: SartliSatir) => EmirPayi[];
  // Emrin ayrılanını karşılayan şartlı parçanın üst sınırı: hareketlerindeki neti, ama öteki emirlerin kesin payı dışında duran parçayı aşmaz.
  toplam: (anaEmirId: number, malzemeId: number, statuId: number | null) => bigint;
}

const satirAnahtari = (x: SartliSatir): string => [x.malzemeId, x.konumId, x.partiId, x.statuId].join(':');
const art = (x: bigint): bigint => (x > 0n ? x : 0n);
const kucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
type Kayit = sorgular.SartliHareketHam & { anaEmirId: number | null };

// Ana emrin payı kollarının kendi netiyle ayrılır; artan ana emrindir (o satırda hareketi yoksa ilk kolundur).
function kollaraAyir(hareketler: readonly Kayit[], kesin: ReadonlyMap<number, bigint>): Map<number, bigint> {
  const netler = new Map<number, { emir: number; ana: number; net: bigint }>();
  for (const h of hareketler) {
    if (h.uretimEmriId === null) continue;
    const once = netler.get(h.uretimEmriId)?.net ?? 0n;
    netler.set(h.uretimEmriId, { emir: h.uretimEmriId, ana: h.anaEmirId!, net: once + binde(h.miktar) });
  }
  const sonuc = new Map<number, bigint>();
  for (const [ana, pay] of kesin) {
    const uyeler = [...netler.values()].filter((x) => x.ana === ana).sort((a, b) => Number(b.emir === ana) - Number(a.emir === ana) || a.emir - b.emir);
    let kalan = pay;
    for (const u of uyeler.slice(1)) {
      const m = kucuk(art(u.net), kalan);
      kalan -= m;
      sonuc.set(u.emir, m);
    }
    sonuc.set(uyeler[0]!.emir, kalan);
  }
  return sonuc;
}

// 5549: şartlı partiden yeniden hatalı ayrılan kolun parçası da şartlıdır, ama hareketi partinindir ve parti kapanınca katıldığı işin adına okunur.
// Kolun ayrılanı kadarı kolundur; yoksa ayrılanı serbest satırda pay arar ve başka partinin parçasını alır.
type KolPayi = (kesin: ReadonlyMap<number, bigint>, x: SartliSatir, yolda: boolean) => Map<number, bigint>;
async function kolPaylari(db: Db, ham: readonly sorgular.SartliHareketHam[], aile: EmirAilesi, analar: ReadonlyMap<number, number>, satirlar: readonly { x: SartliSatir; kesin: ReadonlyMap<number, bigint>; yolda: boolean }[]): Promise<KolPayi> {
  const hal = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}:${String(x.statuId)}`;
  const partiler = new Map<string, Set<number>>();
  for (const h of ham) if (h.uretimEmriId !== null && binde(h.miktar) > 0n && aile.hatalisi(h.uretimEmriId) !== null) partiler.set(hal(h), (partiler.get(hal(h)) ?? new Set()).add(h.uretimEmriId));
  if (partiler.size === 0) return (kesin) => new Map(kesin);
  const gecen = new Map<string, { ana: number; kol: number; m: bigint }[]>();
  const satir = (x: SartliSatir, yolda: boolean): string => `${satirAnahtari(x)}:${String(yolda)}`;
  // Kapalı işte unutulmuş ayrılan pay almaz: parça kimsenin göremediği paya düşerdi.
  const ayrilanlar = (await sorgular.rezerveler(db, [...new Set(ham.map((h) => h.malzemeId))])).filter((r) => partiler.has(hal(r)) && aile.hatalisi(r.uretimEmriId) !== null);
  const durumlar = await emirDurumlari(db, [...new Set(ayrilanlar.map((r) => r.uretimEmriId))]);
  for (const r of ayrilanlar.filter((x) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(x.uretimEmriId) ?? ''))) {
    const parti = partiler.get(hal(r));
    let ayrildigi = aile.hatalisi(r.uretimEmriId);
    while (ayrildigi !== null && parti?.has(ayrildigi) !== true) ayrildigi = aile.hatalisi(ayrildigi);
    if (ayrildigi === null) continue;
    const ana = analar.get(ayrildigi) ?? ayrildigi;
    if (ana === r.uretimEmriId) continue;
    const yoldaki = ham.reduce((t, h) => (h.yolda && h.uretimEmriId === r.uretimEmriId && hal(h) === hal(r) ? t - binde(h.miktar) : t), 0n);
    for (const yolda of [false, true]) {
      const bu = satirlar.filter((s) => s.yolda === yolda && hal(s.x) === hal(r));
      let eksik = bu.reduce((t, s) => t - (s.kesin.get(r.uretimEmriId) ?? 0n), binde(r.miktar) - (yolda ? yoldaki : 0n));
      for (const s of bu) {
        const l = gecen.get(satir(s.x, yolda)) ?? [];
        const m = kucuk(art(eksik), l.reduce((t, g) => (g.ana === ana ? t - g.m : t), s.kesin.get(ana) ?? 0n));
        if (m <= 0n) continue;
        eksik -= m;
        gecen.set(satir(s.x, yolda), [...l, { ana, kol: r.uretimEmriId, m }]);
      }
    }
  }
  return (kesin, x, yolda) => {
    const sonuc = new Map(kesin);
    for (const { ana, kol, m } of gecen.get(satir(x, yolda)) ?? []) {
      const al = kucuk(m, art(sonuc.get(ana) ?? 0n));
      sonuc.set(ana, (sonuc.get(ana) ?? 0n) - al);
      sonuc.set(kol, (sonuc.get(kol) ?? 0n) + al);
    }
    return sonuc;
  };
}

export async function sartliPaylari(db: Db, malzemeler: readonly number[]): Promise<SartliPaylar> {
  const ham = malzemeler.length === 0 ? [] : await sorgular.sartliHareketler(db, [...new Set(malzemeler)]);
  const analar = await emirleriyle(db, ham);
  const emirler = [...new Set(analar.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
  const durumlar = emirler.length === 0 ? new Map<number, string>() : await emirDurumlari(db, emirler);
  const aile = await emirAilesi(db, emirler);
  const { ustleri } = aile;
  const kapali = new Set(emirler.filter((id) => !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(id) ?? '')));
  const satirlar = new Map<string, Kayit[]>();
  for (const [i, x] of analar.entries()) {
    const a = satirAnahtari(x);
    const l = satirlar.get(a) ?? [];
    l.push({ ...ham[i]!, anaEmirId: x.uretimEmriId });
    satirlar.set(a, l);
  }
  const kesinler = (l: readonly Kayit[]) => sartliHareketPaylari(l.map((x) => ({ emirId: x.anaEmirId, miktar: binde(x.miktar) })), kapali, ustleri).kesin;
  const hesap = new Map([...satirlar].map(([a, l]) => {
    const duranlar = l.filter((x) => !x.yolda);
    return [a, { hepsi: l, duranlar, bakiye: duranlar.reduce((t, x) => t + binde(x.miktar), 0n), duran: kesinler(duranlar) }] as const;
  }));
  const kolPayi = await kolPaylari(db, ham, aile, new Map(ham.flatMap((h, i) => (h.uretimEmriId === null ? [] : [[h.uretimEmriId, analar[i]!.uretimEmriId!] as const]))),
    [...hesap.values()].flatMap((s) => [{ x: s.hepsi[0]!, kesin: s.duran, yolda: false }, { x: s.hepsi[0]!, kesin: kesinler(s.hepsi), yolda: true }]));
  return {
    acikEmirler: (x) => [...kolPayi(kesinler(hesap.get(satirAnahtari(x))?.hepsi ?? []), x, true)].flatMap(([uretimEmriId, miktar]) => (kapali.has(uretimEmriId) ? [] : [{ uretimEmriId, miktar }])),
    satirda: (x) => {
      const s = hesap.get(satirAnahtari(x));
      if (s === undefined) return null;
      const paylar = kollaraAyir(s.hepsi, kesinler(s.hepsi));
      const ana = new Map(s.hepsi.flatMap((h) => (h.uretimEmriId === null ? [] : [[h.uretimEmriId, h.anaEmirId!] as const])));
      return [...kollaraAyir(s.duranlar, s.duran)].map(([emir, duran]) => ({ uretimEmriId: emir, anaEmirId: ana.get(emir)!, duran, pay: kucuk(paylar.get(emir) ?? 0n, duran) }))
        .sort((a, b) => a.uretimEmriId - b.uretimEmriId);
    },
    toplam: (anaEmirId, malzemeId, statuId) => {
      let [net, otekilerdenKalan] = [0n, 0n];
      for (const s of hesap.values()) {
        if (s.hepsi[0]!.malzemeId !== malzemeId || s.hepsi[0]!.statuId !== statuId) continue;
        const netler = new Map<number, bigint>();
        for (const h of s.duranlar) if (h.anaEmirId !== null) netler.set(h.anaEmirId, (netler.get(h.anaEmirId) ?? 0n) + binde(h.miktar));
        net += kolPayi(kolEksisiUstten(netler, ustleri), s.hepsi[0]!, false).get(anaEmirId) ?? 0n;
        otekilerdenKalan += [...kolPayi(s.duran, s.hepsi[0]!, false)].reduce((t, [e, m]) => (e === anaEmirId ? t : t - m), art(s.bakiye));
      }
      return art(kucuk(net, otekilerdenKalan));
    },
  };
}
