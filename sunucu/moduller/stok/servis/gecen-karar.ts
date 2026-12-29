import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, isEmriOzetleri, stogaYansiyanlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import {
  baskaKarariBeklerIletisi, BEKLEMEYEN_PARCA, type HalHesabi, ilerideRedIletisi, kararDagilimi, KUSKULU_PARCA, kuskuluIletisi, malzemesiniBeklerIletisi, reddiBulunamayanIletisi, serbesttenRedIletileri, stoktaDuran,
} from '../gecen-karar-kurallar.ts';
import { binde, bulunamayanKararIletisi, kararPayi, kararinTeslimleri, kararsizYolda, uygunsuzluktaKararIletisi, yoldaKararsizIletisi } from '../kurallar.ts';
import { ILK_PARCA_RETI, KALITE_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bekleyenSartli } from './bekleyen-sarti.ts';
import { adimParcasi } from './dis-akis.ts';
import { sartliSayilan } from './donen-parca.ts';
import { disaridanGirenler, type Hal, halleriKilitle, type HalStogu, isinHalleri, karantinasiz, karantinayiOku, stoktaOku, type YoldakiBekleyen } from './isin-halleri.ts';
import { duranPay, HEPSI, serbestteniCevir } from './isin-payi.ts';
import { type AyrilabilirParca, parcaKalitesiniCevir, type ParcaKalitesiIstegi } from './olcum-ayirmasi.ts';
import { korumali } from './ortak.ts';
import { besledigiEmreAyir } from './rezerve.ts';
import { type BekleyenHal, type KararIsleyici, kararIsleyicisi } from './uygunsuzluk-karari.ts';
import { kartOnce } from './yazim-tipleri.ts';

// ---- Kalite kararı (131 b, 136 a) ----------------------------------------------------------------------------------------------
// İlk parça kararı adımın karar bekleyen parçasını her konumda serbest (onay) ya da red (ret) yapar; red parça uyarıyla akışta kalır (135).
// 5401: parça kararını beklerken sonraki adıma geçmişse karar onu orada ve üründe bulur; başka adımın kararını da bekleyen serbest kalmaz.
export interface KaliteKarariYansimasi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; karar: 'onay' | 'ret'; adet: string;
  partiler: readonly { refakatPartisiId: number | null; adet: string }[];
  // İşin parçalarının geçtiği adımlar, karar satırları yazılmadan önce. Yoksa karar yalnız adımın kendi parçasınındır.
  gecis?: AdimGecisi | null;
}
type Kart = { id: number; partiler: number[] } | undefined;
interface KartKalani { kart: Kart; kalan: bigint }
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

const kartiOku = async (db: Db, id: number | null): Promise<Kart> =>
  (id === null ? undefined : { id, partiler: await sorgular.refakatStokPartileri(db, await sorgular.refakatSoyu(db, id)) });

// Miktar önce kendi lotunun kartından, sonra kartsız sayılandan, sonra ötekilerden düşer.
function kartlardanDus(kalanlar: readonly KartKalani[], partiId: number | null, miktar: bigint): void {
  const sira = (k: KartKalani): number => (partiId !== null && k.kart?.partiler.includes(partiId) === true ? 0 : k.kart === undefined ? 1 : 2);
  let dusulecek = miktar;
  for (const k of [...kalanlar].sort((a, b) => sira(a) - sira(b))) {
    const d = enAzi(k.kalan, dusulecek);
    k.kalan -= d;
    dusulecek -= d;
  }
}

// Bir hâlin bekleyeninden kartların kalanı kadar karara bağlanır; yalnız işin kendi payı çevrilir (kararPayi), emrin partisi önce, sonra en eski
// giriş. Bulunamayan kartlarda kalır; bütün olarak sığmayan teslim çevrilmez, döner.
// sart.miktar: bekleyenin önceki operasyonda şartlı kabul edilmiş, şartlı dönmüş ya da şartlı malzemeyle yapılmış kadarı; onay yalnız kendi
// adımınındır, o şartı kaldırmaz (5538). sart.yerinde: o miktarın verilen yerde durduğu bilinen kadarı; yeri bilinmeyen kalanı sıradakinden düşer.
interface Sart { miktar: bigint; yerinde?: (yer: { konumId: number; partiId: number | null; bekleyen: bigint }, miktar: bigint) => Promise<bigint> }
const SARTSIZ: Sart = { miktar: 0n };
async function kararaBagla(
  db: Db, isleyici: KararIsleyici, hedef: KaliteDurumu, teslimler: readonly YoldakiBekleyen[], kalanlar: readonly KartKalani[], uretimEmriId: number, sart: Sart,
): Promise<YoldakiBekleyen[]> {
  const cevrilen = new Set<number>();
  let sartliKalan = hedef === 'serbest' ? sart.miktar : 0n;
  const yerindeki = async (yer: Parameters<NonNullable<Sart['yerinde']>>[0], miktar: bigint): Promise<bigint> => (hedef === 'serbest' ? await sart.yerinde?.(yer, miktar) ?? 0n : 0n);
  const yeriBilinmeyen = async (): Promise<bigint> => {
    if (sartliKalan === 0n || sart.yerinde === undefined) return sartliKalan;
    const { satirlar, netler, tasimalar } = await isleyici.oku();
    let bilinen = 0n;
    for (const a of kararPayi(satirlar, netler, tasimalar, uretimEmriId, topla(kalanlar, (k) => k.kalan))) bilinen += await yerindeki(a, a.alinan);
    return sartliKalan > bilinen ? sartliKalan - bilinen : 0n;
  };
  let yersiz = await yeriBilinmeyen();
  if (teslimler.length > 0) {
    // Teslim adımın toplam kararına göre seçilir: iki kartın parçasını birlikte taşıyan teslim kartların hiçbirine tek başına sığmaz.
    const kartlar = { id: 0, partiler: kalanlar.flatMap((k) => k.kart?.partiler ?? []) };
    const { satirlar, netler } = await isleyici.oku();
    for (const t of kararinTeslimleri(kartOnce(teslimler, kartlar), kartOnce(satirlar, kartlar), netler, uretimEmriId, topla(kalanlar, (k) => k.kalan))) {
      // Önce teslim: yolda sayılan miktar satırın eski kalitesinden düşülmezse bakiye çevrilemez.
      // Teslimin kalitesi tektir: şartlı parça geri kalan yerlere sığmıyorsa teslim bütünüyle şartlıdır.
      const miktar = binde(t.miktar), sonucu = yersiz > 0n && (yersiz >= miktar || yersiz > topla(kalanlar, (k) => k.kalan) - miktar) ? 'sartli' : hedef;
      await sorgular.teslimKalitesiYaz(db, t.id, sonucu);
      await isleyici.cevir({ konumId: t.konumId, partiId: t.partiId, hedef: sonucu }, miktar);
      if (sonucu !== hedef) {
        sartliKalan -= enAzi(sartliKalan, miktar);
        yersiz -= enAzi(yersiz, miktar);
      }
      kartlardanDus(kalanlar, t.partiId, miktar);
      cevrilen.add(t.id);
    }
    yersiz = await yeriBilinmeyen();
  }
  for (const k of kalanlar.filter((x) => x.kalan > 0n)) {
    const { satirlar, netler, tasimalar } = await isleyici.oku();
    for (const a of kararPayi(kartOnce(satirlar, k.kart), netler, tasimalar, uretimEmriId, k.kalan)) {
      const bilinen = await yerindeki(a, a.alinan), ek = enAzi(a.alinan - bilinen, yersiz), sartlisi = bilinen + ek;
      if (sartlisi > 0n) await isleyici.cevir({ ...a, hedef: 'sartli' }, sartlisi);
      if (a.alinan > sartlisi) await isleyici.cevir({ ...a, bekleyen: a.bekleyen > sartlisi ? a.bekleyen - sartlisi : 0n }, a.alinan - sartlisi);
      yersiz -= ek;
      k.kalan -= a.alinan;
    }
  }
  return teslimler.filter((t) => !cevrilen.has(t.id));
}

export async function kaliteKarariYansit(db: Db, g: KaliteKarariYansimasi): Promise<{ uyari: string | null }> {
  const { gecis, isEmriId } = g;
  const iletiler = await korumali(() => (gecis == null || isEmriId === null || gecis.yalnizAdimda(isEmriId) ? adimdakiKarar(db, g) : gecenKarar(db, {
    ...g, gecis, isEmriId, neden: g.karar === 'ret' ? ILK_PARCA_RETI : `${KALITE_KARARI}: onay`, isle: () => { gecis.kararVer(isEmriId, g.karar === 'ret'); },
  })));
  return { uyari: tekSatir(iletiler) };
}
const tekSatir = (iletiler: readonly string[]): string | null => (iletiler.length === 0 ? null : iletiler.join(' '));

// 4877 D3c: ölçüm yüzünden ayrılana sağlam denmesi. Parça adımda ayrıldığı satırda, sonraki adımlarda hesabın gösterdiği hâlde bulunur.
export interface AyrilanOnayi extends Omit<ParcaKalitesiIstegi, 'kaynak' | 'hedef'> { ayirmaId: number; gecis: AdimGecisi | null }
export async function ayrilanOnayiniYansit(db: Db, { gecis, ayirmaId, ...g }: AyrilanOnayi): Promise<AyrilabilirParca & { uyari: string | null }> {
  const cevir = (enCok: number): ReturnType<typeof parcaKalitesiniCevir> => parcaKalitesiniCevir(db, { ...g, enCok, kaynak: 'karar_bekliyor', hedef: 'serbest' });
  if (gecis === null || gecis.yalnizAdimda(g.isEmriId)) return { ...await cevir(g.enCok), uyari: null };
  let adimda!: AyrilabilirParca;
  const iletiler = await korumali(() => gecenKarar(db, {
    ...g, gecis, karar: 'onay', neden: g.aciklama, kendiHaric: true, isle: async () => {
      // Adımda duran bekleyenin hepsi ayrılan olmayabilir (ilk parça da bekler): ilerlemiş olanın yerine o çevrilmez.
      adimda = await cevir(Math.min(g.enCok, Math.ceil(gecis.ayrilanDuran(g.isEmriId, ayirmaId))));
      const cevrilen = new Map(adimda.kartlar.map((k) => [k.refakatPartisiId, k.adet]));
      gecis.ayrilaniOnayla(g.isEmriId, ayirmaId, {
        duran: adimda.kartlar.map((k) => ({ kart: k.refakatPartisiId, adet: k.adet })),
        gecen: g.kartlar.map((k) => ({ kart: k.refakatPartisiId, adet: k.adet - (cevrilen.get(k.refakatPartisiId) ?? 0) })),
      });
    },
  }));
  return { ...adimda, uyari: tekSatir(iletiler) };
}

// Karar yalnız adımın kendi parçasında. Parça numunedeki gibi bulunur.
async function adimdakiKarar(db: Db, g: KaliteKarariYansimasi): Promise<string[]> {
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, binde(g.adet));
  if (parca === null || parca.miktar <= 0n) return [];
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  const hedef: KaliteDurumu = g.karar === 'onay' ? 'serbest' : 'red';
  // Teslim, bakiyeden önce kilitlenir (teslim alma da öyle).
  const teslimler = await sorgular.kararBekleyenTeslimler(db, parca.malzemeId, parca.statuId);
  // 5383: parçanın uygunsuzluktaki payı satırlar kilitliyken okunur; açılış ve kapanış aynı satırları bekler.
  await sorgular.parcaSatirlariniKilitle(db, [parca], null);
  const isleyici = await kararIsleyicisi(db, {
    kisiId: g.kisiId, malzemeId: parca.malzemeId, statuId: parca.statuId, uretimEmriId: g.uretimEmriId, emirNo: emir?.emirNo ?? String(g.uretimEmriId), hedef,
    aciklama: g.karar === 'onay' ? `${KALITE_KARARI}: onay` : ILK_PARCA_RETI,
  });
  // Karar, sayımın kartının partisine önce uygulanır; kart artık geçersizse de karar düşmez (sayım zaten yazılmıştı).
  const kalanlar: KartKalani[] = [];
  for (const p of g.partiler) {
    const kalan = (await adimParcasi(db, g.uretimEmriId, g.isEmriId, binde(p.adet)))?.miktar ?? 0n, kart = await kartiOku(db, p.refakatPartisiId);
    if (kalan > 0n) kalanlar.push({ kart, kalan });
  }
  // Kart başına yuvarlama ya da eksiye düzeltilmiş kart, kartların toplamını adımın kararından ayırabilir; stok adımın kararı kadar çevrilir.
  const kartlarinFarki = topla(kalanlar, (k) => k.kalan) - parca.miktar;
  if (kartlarinFarki > 0n) kartlardanDus(kalanlar, null, kartlarinFarki);
  else if (kalanlar[0] !== undefined) kalanlar[0].kalan -= kartlarinFarki;
  const cevrilmeyen = await kararaBagla(db, isleyici, hedef, teslimler, kalanlar, g.uretimEmriId, { miktar: g.karar === 'onay' ? await bekleyenSartli(db, parca, g.uretimEmriId) : 0n });
  const kalan = topla(kalanlar, (k) => k.kalan);
  const yoldaKalan = kararsizYolda(cevrilmeyen, g.uretimEmriId, kalan);
  // Miktar stok biriminde (kilo, boy) olabilir; kişiye parça sayısı söylenir.
  const adedi = (miktar: bigint): string | null => {
    if (miktar <= 0n) return null;
    const adet = (miktar * binde(g.adet) * 2n + parca.miktar * 1000n) / (parca.miktar * 2000n);
    return String(adet < 1n ? 1n : adet);
  };
  if (g.karar === 'onay' && parca.malzemeId === emir?.malzemeNo) {
    await besledigiEmreAyir(db, g.kisiId, emir.besledigiEmirId, parca.malzemeId, parca.miktar - kalan - isleyici.uygunsuzluktan());
  }
  const uygunsuzlukta = adedi(isleyici.uygunsuzluktan()), yolda = adedi(yoldaKalan), bulunamayan = adedi(isleyici.uygunsuzlukVar ? kalan - yoldaKalan : 0n);
  return [
    uygunsuzlukta === null ? [] : uygunsuzluktaKararIletisi(g.karar, uygunsuzlukta), yolda === null ? [] : yoldaKararsizIletisi(yolda), bulunamayan === null ? [] : bulunamayanKararIletisi(bulunamayan),
  ].flat();
}

// ---- Sonraki adımlara geçmiş parça (5401) ----------------------------------------------------------------------------------------
interface GecenKarar {
  uretimEmriId: number; isEmriId: number; kisiId: number; karar: 'onay' | 'ret'; gecis: AdimGecisi;
  // Hareketlerin açıklaması; emrin ve adımın numarası eklenir.
  neden: string;
  // Kararı hesaba işler. kendiHaric: adımda duranı da kendisi çevirir.
  isle: () => Promise<void> | void; kendiHaric?: true;
}
// "Stoğa girişi sınırlar"da sayılıp stoğa girmemiş parça: kaybolmuş değildir, stokta aranmaz (5487).
async function stogaGirmeyen(db: Db, gecis: AdimGecisi, haller: readonly Hal[]): Promise<number> {
  const adimlar = haller.flatMap((h) => h.adimlar), giren = (await stogaYansiyanlari(db, adimlar)).get(adimlar[0]!);
  return giren === undefined ? 0 : Math.max(0, ...adimlar.map((id) => gecis.sayilanlar(id).reduce((t, x) => t + x.adet, 0) - giren));
}
// Karar J adımının; parçası sonraki adımlarda ve üründe de aranır. Hangi parçanın hangi kararı beklediğini sayım hesabı (gecis), yerini stok bilir.
async function gecenKarar(db: Db, g: GecenKarar): Promise<string[]> {
  const { gecis, uretimEmriId, isEmriId, kisiId } = g, ret = g.karar === 'ret', hedef: KaliteDurumu = ret ? 'red' : 'serbest';
  const haller = await isinHalleri(db, uretimEmriId, isEmriId, gecis);
  if (haller.length === 0) {
    await g.isle();
    return [];
  }
  const emir = (await uretimEmriOzeti(db, uretimEmriId))!, opNo = (await isEmriOzetleri(db, [isEmriId])).get(isEmriId)?.opNo;
  const teslimler = await halleriKilitle(db, haller), karantina = await karantinayiOku(db, uretimEmriId), sartliMalzemeli = new Map<Hal, bigint>();
  const isleyiciAc = async (h: Hal, sonuc: KaliteDurumu, aciklama: string): Promise<KararIsleyici> => {
    const i = await kararIsleyicisi(db, {
      kisiId, malzemeId: h.malzemeId, statuId: h.statuId, uretimEmriId, hedef: sonuc, aciklama, emirNo: h.kendi || opNo === undefined ? emir.emirNo : `${emir.emirNo} · OP ${String(opNo)}`,
    });
    return { ...i, oku: async (): Promise<BekleyenHal> => karantinasiz(await i.oku(), h, karantina) };
  };
  // Önceki adımın onayı, fason dönüşünün ve sonraki adımda giren malzemenin şartını kaldırmaz.
  const sarti = async (h: Hal): Promise<Sart> => {
    const bekleyen = await bekleyenSartli(db, h, uretimEmriId), malzemesi = sartliMalzemeli.get(h) ?? 0n;
    if (h.kendi) return { miktar: bekleyen };
    return {
      miktar: bekleyen > malzemesi ? bekleyen : malzemesi,
      yerinde: async ({ konumId, partiId, bekleyen: duran }, miktar) => (partiId === null ? 0n
        : sartliSayilan(db, { malzemeId: h.malzemeId, konumId, emirler: [uretimEmriId] }, { partiId, statuId: h.statuId }, enAzi(miktar, duran))),
    };
  };
  const isleyiciler = new Map<Hal, KararIsleyici>(), stok = new Map<Hal, HalStogu>();
  for (const h of haller) {
    const i = await isleyiciAc(h, hedef, g.neden);
    isleyiciler.set(h, i);
    stok.set(h, await stoktaOku(db, h, i, { uretimEmriId, gecis, teslimler: teslimler.get(h)!, karantina }));
  }
  gecis.uzlastir(haller.map((h) => ({ adimlar: h.adimlar, ...stoktaDuran(stok.get(h)!.pay) })));
  const once = gecis.yerler();
  await g.isle();
  const sonra = gecis.yerler(), hesap = (h: Hal): Omit<HalHesabi, 'malzemesiBekleyen'> => ({ once: once.filter((y) => h.adimlar.includes(y.adim)), sonra: sonra.filter((y) => h.adimlar.includes(y.adim)), stok: stok.get(h)!.pay });
  const disaridan = await disaridanGirenler(db, { uretimEmriId, isEmriId, haller, gecis });
  const dagilim = kararDagilimi(haller.map((h, i) => ({ ...hesap(h), malzemesiBekleyen: disaridan.bekleyen[i]! })), { ret, birebir: gecis.birebir(), kalanKarar: disaridan.bekleyenVar ? 'bilinmiyor' : gecis.kalanKarar() });
  // Şartlı malzemeyle yapılmış olabilecek, şartlısı burada ve ilerisinde durmayan parça.
  for (const [i, h] of haller.entries()) {
    if (disaridan.sartli[i]! <= 0) continue;
    let kalan = disaridan.sartli[i]!;
    for (const x of haller.slice(i)) kalan -= x.olcek.adede(topla(await duranPay(db, x, 'sartli', uretimEmriId), (p) => p.alinan));
    if (kalan > 0) sartliMalzemeli.set(h, Number.isFinite(kalan) ? h.miktari(BigInt(kalan) * 1000n) : HEPSI);
  }

  const iletiler: string[] = [];
  let ilerideRed = 0, serbestUrun = 0n;
  for (const [i, h] of haller.entries()) {
    if (h.kendi && g.kendiHaric === true) continue;
    const d = dagilim.haller[i]!, isleyici = isleyiciler.get(h)!, s = stok.get(h)!, urun = h.malzemeId === emir.malzemeNo;
    // Son kalan adet miktarın hepsini alır: yuvarlamadan artan bekler kalmasın.
    let kalanAdet = s.pay.bekleyen, kalanMiktar = s.bekleyen;
    const miktari = (adet: number): bigint => {
      const m = adet >= kalanAdet - 1e-6 ? kalanMiktar : enAzi(h.miktari(BigInt(Math.round(adet * 1000))), kalanMiktar);
      kalanAdet -= adet;
      kalanMiktar -= m;
      return m;
    };
    const adedi = (miktar: bigint): number => (miktar <= 0n ? 0 : Math.max(1, h.olcek.adede(miktar)));
    const kalanlar: KartKalani[] = [];
    for (const k of d.kararlar) kalanlar.push({ kart: await kartiOku(db, k.kart), kalan: miktari(k.adet) });
    if (!ret && d.serbeste > 0) kalanlar.push({ kart: undefined, kalan: miktari(d.serbeste) });
    const istenen = topla(kalanlar, (k) => k.kalan), cevrilmeyen = await kararaBagla(db, isleyici, hedef, teslimler.get(h)!, kalanlar, uretimEmriId, ret ? SARTSIZ : await sarti(h));
    const kalan = topla(kalanlar, (k) => k.kalan), yoldaKalan = kararsizYolda(cevrilmeyen, uretimEmriId, kalan);
    if (urun && !ret) serbestUrun += istenen - kalan - isleyici.uygunsuzluktan();
    if (ret && !h.kendi) ilerideRed += adedi(istenen - kalan);
    for (const [adet, sonuc, aciklama] of [[ret ? d.serbeste : 0, 'serbest', BEKLEMEYEN_PARCA], [d.kuskulu, 'red', KUSKULU_PARCA]] as const) {
      if (adet > 0) await kararaBagla(db, await isleyiciAc(h, sonuc, aciklama), sonuc, cevrilmeyen, [{ kart: undefined, kalan: miktari(adet) }], uretimEmriId, sonuc === 'serbest' ? await sarti(h) : SARTSIZ);
    }
    if (d.serbestten > 0) await serbestteniCevir(db, h, 'red', { kisiId, uretimEmriId, miktar: h.miktari(BigInt(Math.round(d.serbestten * 1000))), aciklama: `${g.neden} · emir ${emir.emirNo}${h.kendi || opNo === undefined ? '' : ` · OP ${String(opNo)}`}` });
    const uygunsuzlukta = adedi(isleyici.uygunsuzluktan()), yolda = adedi(yoldaKalan), bulunamayan = isleyici.uygunsuzlukVar ? adedi(kalan - yoldaKalan) : 0;
    if (uygunsuzlukta > 0) iletiler.push(uygunsuzluktaKararIletisi(g.karar, String(uygunsuzlukta)));
    if (yolda > 0) iletiler.push(yoldaKararsizIletisi(String(yolda)));
    if (bulunamayan > 0) iletiler.push(bulunamayanKararIletisi(String(bulunamayan)));
    iletiler.push(...serbesttenRedIletileri({ ...d, urun, teslimler: s.yoldakiler }), ...kuskuluIletisi(d.kuskulu, urun), ...malzemesiniBeklerIletisi(d.malzemesiniBekler, urun));
  }
  if (serbestUrun > 0n) await besledigiEmreAyir(db, kisiId, emir.besledigiEmirId, emir.malzemeNo!, serbestUrun);
  if (ret) return [...ilerideRedIletisi(ilerideRed), ...iletiler, ...reddiBulunamayanIletisi(dagilim.bulunamayan > 0 ? dagilim.bulunamayan - await stogaGirmeyen(db, gecis, haller) : 0)];
  // Bu kararı da bekleyip serbest kalmayan: öteki adımın kararını bekliyor.
  const toplam = (l: typeof once, uyar: (y: (typeof once)[number]) => boolean): number => l.reduce((t, y) => t + (uyar(y) ? y.adet : 0), 0);
  const bekler = (l: typeof once): number => toplam(l, (y) => y.hal === 'bekleyen' && y.bekler.includes(isEmriId)), bekleyen = (l: typeof once): number => toplam(l, (y) => y.hal === 'bekleyen');
  const otekiler = [...new Set(once.filter((y) => y.bekler.includes(isEmriId)).flatMap((y) => y.bekler).filter((id) => id !== isEmriId))];
  const opNolari = await isEmriOzetleri(db, otekiler);
  return [...iletiler, ...baskaKarariBeklerIletisi(bekler(once) - bekler(sonra) - (bekleyen(once) - bekleyen(sonra)), otekiler.flatMap((id) => opNolari.get(id)?.opNo ?? []))];
}
