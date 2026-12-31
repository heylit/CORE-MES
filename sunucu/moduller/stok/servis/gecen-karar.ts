import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayilanReddiniYaz } from './ayrilan-reddi.ts';
import { type AdimGecisi, isEmriOzetleri, stogaYansiyanlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import {
  baskaKarariBeklerIletisi, BEKLEMEYEN_PARCA, type HalHesabi, ilerideRedIletisi, kararDagilimi, KUSKULU_PARCA, kuskuluIletisi, malzemesiniBeklerIletisi, reddiBulunamayanIletisi, serbesttenRedIletileri, stogaGirmeyenAdet, stoktaDuran,
} from '../gecen-karar-kurallar.ts';
import { binde, bulunamayanKararIletisi, kararPayi, kararinTeslimleri, kararsizYolda, uygunsuzluktaKararIletisi, yoldaKararsizIletisi } from '../kurallar.ts';
import { ILK_PARCA_RETI, KALITE_KARARI } from '../red-paylari-kurallar.ts';
import { sahipsizBekleyen } from '../sahipsiz-bekleyen-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bekleyenSartli } from './bekleyen-sarti.ts';
import { hesabinPayi, kendisiOnce, type PaySahibi, teslimleriyle } from './aile-payi.ts';
import { adimParcasi } from './dis-akis.ts';
import { sartliSayilan } from './donen-parca.ts';
import { ilerleyinceEksiyiKapat, onaylananlaEksiyiKapat } from './eksi-kapat.ts';
import { malzemesiSerbestDegil, disaridanGirenler, giristekiler, type Hal, halleriKilitle, type HalStogu, isinHalleri, karantinasiz, karantinayiOku, reddedilenAltParca, stoktaOku, type YoldakiBekleyen } from './isin-halleri.ts';
import { duranPay, HEPSI, serbestteniCevir } from './isin-payi.ts';
import { kusurluGecisiYaz, sirasizinKalitesiniYaz } from './kusurlu-gecis.ts';
import { type AyrilabilirParca, parcaKalitesiniCevir, type ParcaKalitesiIstegi } from './olcum-ayirmasi.ts';
import { korumali } from './ortak.ts';
import { besledigiEmreAyir, ustIstekiKirmizilar } from './rezerve.ts';
import { onaylananiPartilereAyir } from './rezerve-paylastir.ts';
import { type BekleyenHal, type KararIsleyici, kararIsleyicisi } from './uygunsuzluk-karari.ts';
import { rettedeRedineYetistir, yersizKirmizi } from './urun-hesabi.ts';
import { kartOnce } from './yazim-tipleri.ts';

// ---- Kalite kararı (131 b, 136 a) ----------------------------------------------------------------------------------------------
// İlk parça kararı adımın karar bekleyen parçasını her konumda serbest (onay) ya da red (ret) yapar; red parça uyarıyla akışta kalır (135).
// 5401: parça kararını beklerken sonraki adıma geçmişse karar onu orada ve üründe bulur; başka adımın kararını da bekleyen serbest kalmaz.
export interface KaliteKarariYansimasi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; karar: 'onay' | 'ret'; adet: string;
  partiler: readonly { refakatPartisiId: number | null; adet: string }[];
  // İşin parçalarının geçtiği adımlar, karar satırları yazılmadan önce. Yoksa karar yalnız adımın kendi parçasınındır.
  gecis?: AdimGecisi | null;
  // Kararını beklerken üst işlerde işlenmiş miktar (5834): karar ona orada işler, burada bulunamamış sayılmaz.
  usteGecen?: bigint;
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

// Bir hâlin bekleyeninden kartların kalanı kadar karara bağlanır; yalnız işin payı çevrilir (kararPayi), emrin partisi önce, sonra en eski giriş.
// Bulunamayan kartlarda kalır; bütün olarak sığmayan teslim çevrilmez, döner. hurdada: kararını beklerken hurdaya çıkmış olan; işin kendi payında
// bulunamayandan düşülür (aranmayan), yerine öteki partinin parçası alınmaz.
// Onay yalnız kendi adımınındır, bekleyenin şartını kaldırmaz (5538). bekleyen: önceki operasyonda şartlı kabul edilmiş ya da şartlı dönmüş kadarı;
// malzemesi: şartlı malzemeyle yapılmış kadarı; sonradan: malzemesi alındıktan sonra şartlı kabul edilmiş kadarı, ikisinin dışındadır (5787); yerinde: şartlının verilen yerde durduğu bilinen kadarı, yeri bilinmeyen kalanı sıradakinden düşer.
interface Sart {
  bekleyen: (kimin: PaySahibi) => Promise<bigint>; malzemesi?: bigint; sonradan?: bigint;
  yerinde?: (yer: { konumId: number; partiId: number | null; bekleyen: bigint }, miktar: bigint, kimin: PaySahibi) => Promise<bigint>;
}
export async function kararaBagla(
  db: Db, isleyici: KararIsleyici, hedef: KaliteDurumu, teslimler: readonly YoldakiBekleyen[], kalanlar: readonly KartKalani[], sahip: PaySahibi, sart: Sart | null, hurdada = 0n,
): Promise<{ cevrilmeyen: YoldakiBekleyen[]; aranmayan: bigint }> {
  let aranmayan = 0n, cevrilmeyen = [...teslimler], malzemesi = sart?.malzemesi ?? 0n, sonradan = sart?.sonradan ?? 0n;
  const kalani = (): bigint => topla(kalanlar, (k) => k.kalan);
  for (const [i, kimin] of kendisiOnce(sahip).entries()) {
    const yerindeki = async (yer: Parameters<NonNullable<Sart['yerinde']>>[0], miktar: bigint): Promise<bigint> => await sart?.yerinde?.(yer, miktar, kimin) ?? 0n;
    let oncesinden = 0n;
    const yeriBilinmeyen = async (): Promise<bigint> => {
      if (sart === null) return 0n;
      const bekleyen = await sart.bekleyen(kimin);
      oncesinden = bekleyen > malzemesi ? bekleyen : malzemesi;
      const sartli = oncesinden + sonradan;
      if (sartli === 0n || sart.yerinde === undefined) return sartli;
      const { satirlar, netler, tasimalar } = await isleyici.oku(kimin);
      let bilinen = 0n;
      for (const a of kararPayi(satirlar, netler, tasimalar, kimin.kok, kalani())) bilinen += await yerindeki(a, a.alinan);
      return sartli > bilinen ? sartli - bilinen : 0n;
    };
    let yersiz = await yeriBilinmeyen();
    const sartliYap = (miktar: bigint): void => {
      malzemesi -= enAzi(malzemesi, miktar);
      const ondan = enAzi(oncesinden, miktar);
      oncesinden -= ondan;
      sonradan -= enAzi(sonradan, miktar - ondan);
    };
    if (cevrilmeyen.length > 0) {
      // Teslim adımın toplam kararına göre seçilir: iki kartın parçasını birlikte taşıyan teslim kartların hiçbirine tek başına sığmaz.
      const kartlar = { id: 0, partiler: kalanlar.flatMap((k) => k.kart?.partiler ?? []) }, cevrilen = new Set<number>();
      const { satirlar, netler } = await isleyici.oku(kimin);
      for (const t of kararinTeslimleri(kartOnce(await teslimleriyle(kimin, cevrilmeyen), kartlar), kartOnce(satirlar, kartlar), netler, kimin.kok, kalani())) {
        // Önce teslim: yolda sayılan miktar satırın eski kalitesinden düşülmezse bakiye çevrilemez.
        // Teslimin kalitesi tektir: şartlı parça geri kalan yerlere sığmıyorsa teslim bütünüyle şartlıdır.
        const miktar = binde(t.miktar), sartli = yersiz > 0n && (yersiz >= miktar || yersiz > kalani() - miktar), sonucu = sartli ? 'sartli' : hedef;
        await sorgular.teslimKalitesiYaz(db, t.id, sonucu);
        await isleyici.cevir({ konumId: t.konumId, partiId: t.partiId, hedef: sonucu }, miktar);
        if (sartli) {
          yersiz -= enAzi(yersiz, miktar);
          sartliYap(miktar);
        }
        kartlardanDus(kalanlar, t.partiId, miktar);
        cevrilen.add(t.id);
      }
      cevrilmeyen = cevrilmeyen.filter((t) => !cevrilen.has(t.id));
    }
    for (const k of kalanlar.filter((x) => x.kalan > 0n)) {
      const { satirlar, netler, tasimalar } = await isleyici.oku(kimin);
      for (const a of kararPayi(kartOnce(satirlar, k.kart), netler, tasimalar, kimin.kok, k.kalan)) {
        const bilinen = await yerindeki(a, a.alinan), ek = enAzi(a.alinan - bilinen, yersiz), sartlisi = bilinen + ek;
        if (sartlisi > 0n) await isleyici.cevir({ ...a, hedef: 'sartli' }, sartlisi);
        if (a.alinan > sartlisi) await isleyici.cevir({ ...a, bekleyen: a.bekleyen > sartlisi ? a.bekleyen - sartlisi : 0n }, a.alinan - sartlisi);
        yersiz -= ek;
        sartliYap(sartlisi);
        k.kalan -= a.alinan;
      }
    }
    if (i === 0) {
      aranmayan = enAzi(hurdada, kalani());
      kartlardanDus(kalanlar, null, aranmayan);
    }
  }
  return { cevrilmeyen, aranmayan };
}

export async function kaliteKarariYansit(db: Db, g: KaliteKarariYansimasi): Promise<{ uyari: string | null }> {
  const { gecis, isEmriId } = g;
  const malzemesiBekler = g.karar === 'onay' && gecis != null && await malzemesiSerbestDegil(db, (await hesabinPayi(db, g.uretimEmriId, gecis)).uyeler, gecis);
  const iletiler = await korumali(() => (gecis == null || isEmriId === null || (gecis.yalnizAdimda(isEmriId) && !malzemesiBekler) ? adimdakiKarar(db, g) : gecenKarar(db, {
    ...g, gecis, isEmriId, neden: g.karar === 'ret' ? ILK_PARCA_RETI : `${KALITE_KARARI}: onay`, isle: () => { gecis.kararVer(isEmriId, g.karar === 'ret'); }, ...(g.karar === 'ret' ? { urunuYetistir: rettenSonra(db, gecis, g, isEmriId) } : {}),
  })));
  if (g.karar === 'onay') iletiler.push(...await onaydanSonra(db, g, binde(g.adet)));
  iletiler.push(...await korumali(() => kusurluGecisiYaz(db, g)), ...await ustIstekiKirmizilar(db));
  await korumali(() => sirasizinKalitesiniYaz(db, g));
  return { uyari: tekSatir(iletiler) };
}
// adet: onaylanan (binde).
async function onaydanSonra(db: Db, g: { uretimEmriId: number; isEmriId: number | null; kisiId: number }, adet: bigint): Promise<string[]> {
  await onaylananlaEksiyiKapat(db, g.kisiId, g.uretimEmriId);
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, adet);
  if (parca !== null) await onaylananiPartilereAyir(db, g, parca);
  return sayilanReddiniYaz(db, g.kisiId, g.uretimEmriId, parca?.statuId ?? null);
}
// Stokla uzlaştırılmış hesap, sırası bozuk işte stoktaki kaymayı da taşır: ürünün reddi sayımların kendisinden okunur.
function rettenSonra(db: Db, gecis: AdimGecisi, g: { uretimEmriId: number; kisiId: number }, isEmriId: number): () => Promise<number> {
  const temiz = gecis.stoktakiUrune();
  temiz.kararVer(isEmriId, true);
  return () => rettedeRedineYetistir(db, temiz, g);
}
const tekSatir = (iletiler: readonly string[]): string | null => (iletiler.length === 0 ? null : iletiler.join(' '));

// 4877 D3c: ölçüm yüzünden ayrılana sağlam denmesi. Parça adımda ayrıldığı satırda, sonraki adımlarda hesabın gösterdiği hâlde bulunur.
export interface AyrilanOnayi extends Omit<ParcaKalitesiIstegi, 'kaynak' | 'hedef'> { ayirmaId: number; gecis: AdimGecisi | null }
export async function ayrilanOnayiniYansit(db: Db, { gecis, ayirmaId, ...g }: AyrilanOnayi): Promise<AyrilabilirParca & { uyari: string | null }> {
  const cevir = (enCok: number): ReturnType<typeof parcaKalitesiniCevir> => parcaKalitesiniCevir(db, { ...g, enCok, kaynak: 'karar_bekliyor', hedef: 'serbest' });
  if (gecis === null || gecis.yalnizAdimda(g.isEmriId)) {
    const cevrilen = await cevir(g.enCok);
    return { ...cevrilen, uyari: tekSatir(await onaydanSonra(db, g, BigInt(g.enCok) * 1000n)) };
  }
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
  iletiler.push(...await onaydanSonra(db, g, BigInt(g.enCok) * 1000n));
  return { ...adimda, uyari: tekSatir(iletiler) };
}

// 5405: kararı verilen adımın, işin payında ve sonraki hâllerde bulunamayan parçası. Çevrilen miktar döner.
async function sahipsiziCevir(isleyici: KararIsleyici, sahip: PaySahibi, karantina: ReadonlySet<number>, istenen: bigint): Promise<bigint> {
  let cevrilen = 0n;
  if (istenen > 0n) for (const s of sahipsizBekleyen(await isleyici.oku(sahip), { is: sahip.kok, karantina, istenen })) {
    await isleyici.cevir(s, s.alinan);
    cevrilen += s.alinan;
  }
  return cevrilen;
}

// Karar yalnız adımın kendi parçasında. Parça numunedeki gibi bulunur.
async function adimdakiKarar(db: Db, g: KaliteKarariYansimasi): Promise<string[]> {
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, binde(g.adet));
  if (parca === null || parca.miktar <= 0n) return [];
  const emir = await uretimEmriOzeti(db, g.uretimEmriId), sahip = await hesabinPayi(db, g.uretimEmriId, g.gecis ?? null), urunun = sahip.kok === g.uretimEmriId ? emir : await uretimEmriOzeti(db, sahip.kok);
  const hedef: KaliteDurumu = g.karar === 'onay' ? 'serbest' : 'red';
  // Teslim, bakiyeden önce kilitlenir (teslim alma da öyle).
  const teslimler = await sorgular.kararBekleyenTeslimler(db, parca.malzemeId, parca.statuId);
  // 5383: parçanın uygunsuzluktaki payı satırlar kilitliyken okunur; açılış ve kapanış aynı satırları bekler.
  await sorgular.parcaSatirlariniKilitle(db, [parca], null);
  const karantina = await karantinayiOku(db, sahip), isleyici = await kararIsleyicisi(db, {
    kisiId: g.kisiId, malzemeId: parca.malzemeId, statuId: parca.statuId, sahip, donusler: giristekiler(parca, karantina), emirNo: emir?.emirNo ?? String(g.uretimEmriId), hedef,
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
  const sart: Sart | null = g.karar === 'onay' ? { bekleyen: (kimin) => bekleyenSartli(db, parca, kimin.uyeler) } : null;
  const hurdada = g.gecis == null || g.isEmriId === null ? 0n : parca.miktar * binde(String(g.gecis.hurdadaBekleyen(g.isEmriId))) / binde(g.adet);
  const { cevrilmeyen, aranmayan } = await kararaBagla(db, isleyici, hedef, teslimler, kalanlar, sahip, sart, hurdada);
  const islenmeyen = topla(kalanlar, (k) => k.kalan), yoldaKalan = kararsizYolda(await teslimleriyle(sahip, cevrilmeyen), sahip.kok, islenmeyen);
  const kalan = islenmeyen - await sahipsiziCevir(isleyici, sahip, karantina.konumlar, islenmeyen - yoldaKalan);
  // Miktar stok biriminde (kilo, boy) olabilir; kişiye parça sayısı söylenir.
  const adedi = (miktar: bigint): string | null => {
    if (miktar <= 0n) return null;
    const adet = (miktar * binde(g.adet) * 2n + parca.miktar * 1000n) / (parca.miktar * 2000n);
    return String(adet < 1n ? 1n : adet);
  };
  if (g.karar === 'onay' && parca.malzemeId === urunun?.malzemeNo) {
    await besledigiEmreAyir(db, g.kisiId, urunun.besledigiEmirId, parca.malzemeId, parca.miktar - aranmayan - kalan - isleyici.uygunsuzluktan());
  }
  const uygunsuzlukta = adedi(isleyici.uygunsuzluktan()), yolda = adedi(yoldaKalan), bulunamayan = adedi(kalan - yoldaKalan - (g.usteGecen ?? 0n));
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
  // Ürün satırları işlendikten sonra: ürünün eksik kalan reddini serbestten alır, aldığı adedi döner (5494). İzlenmeyen işte sorulmaz.
  urunuYetistir?: () => Promise<number>;
  usteGecen?: bigint;
}
async function stogaGirmeyen(db: Db, gecis: AdimGecisi, haller: readonly Hal[]): Promise<number> {
  const adimlar = haller.flatMap((h) => h.adimlar).map((a) => gecis.esleri(a).map((id) => ({ id, sayilan: gecis.sayilanlar(id).reduce((t, x) => t + x.adet, 0) })));
  return stogaGirmeyenAdet(adimlar, await stogaYansiyanlari(db, adimlar[0]!.map((x) => x.id)));
}
// Karar J adımının; parçası sonraki adımlarda ve üründe de aranır. Hangi parçanın hangi kararı beklediğini sayım hesabı (gecis), yerini stok bilir.
async function gecenKarar(db: Db, g: GecenKarar): Promise<string[]> {
  const { gecis, uretimEmriId, isEmriId, kisiId } = g, ret = g.karar === 'ret', hedef: KaliteDurumu = ret ? 'red' : 'serbest';
  const haller = await isinHalleri(db, gecis, isEmriId);
  if (haller.length === 0) {
    await g.isle();
    return [];
  }
  // Ürün, kolun parçası katıldığı ana emrinkidir.
  const sahip = await hesabinPayi(db, uretimEmriId, gecis), emir = (await uretimEmriOzeti(db, uretimEmriId))!, urunun = sahip.kok === uretimEmriId ? emir : (await uretimEmriOzeti(db, sahip.kok))!;
  const opNo = (await isEmriOzetleri(db, [isEmriId])).get(isEmriId)?.opNo, teslimler = await halleriKilitle(db, haller), karantina = await karantinayiOku(db, sahip), sartliMalzemeli = new Map<Hal, { malzemesi: bigint; sonradan: bigint }>();
  const isleyiciAc = async (h: Hal, sonuc: KaliteDurumu, aciklama: string): Promise<KararIsleyici> => {
    const i = await kararIsleyicisi(db, {
      kisiId, malzemeId: h.malzemeId, statuId: h.statuId, sahip, donusler: h.kendi ? giristekiler(h, karantina) : [], hedef: sonuc, aciklama, emirNo: h.kendi || opNo === undefined ? emir.emirNo : `${emir.emirNo} · OP ${String(opNo)}`,
    });
    return { ...i, oku: async (kimin): Promise<BekleyenHal> => karantinasiz(await i.oku(kimin), h, karantina) };
  };
  // Önceki adımın onayı, fason dönüşünün ve sonraki adımda giren malzemenin şartını kaldırmaz.
  const sarti = (h: Hal): Sart => {
    const bekleyen: Sart['bekleyen'] = (kimin) => bekleyenSartli(db, h, kimin.uyeler);
    const malzemeden = sartliMalzemeli.get(h);
    if (h.kendi) return { bekleyen, ...malzemeden };
    return {
      bekleyen, ...malzemeden,
      yerinde: async ({ konumId, partiId, bekleyen: duran }, miktar, kimin) => (partiId === null ? 0n
        : sartliSayilan(db, { malzemeId: h.malzemeId, konumId, emirler: [...kimin.uyeler] }, { partiId, statuId: h.statuId }, enAzi(miktar, duran))),
    };
  };
  const isleyiciler = new Map<Hal, KararIsleyici>(), stok = new Map<Hal, HalStogu>();
  for (const h of haller) {
    const i = await isleyiciAc(h, hedef, g.neden);
    isleyiciler.set(h, i);
    stok.set(h, await stoktaOku(db, h, i, { sahip, gecis, teslimler: teslimler.get(h)!, karantina }));
  }
  const urunHali = haller.find((h) => h.malzemeId === urunun.malzemeNo), urundeki = urunHali === undefined ? undefined : stok.get(urunHali)!.pay;
  if (ret && sahip.uyeler.length === 1 && urundeki !== undefined && urundeki.red > 0) urundeki.yersizRed = Math.max(-urundeki.serbest, Math.min(urundeki.red, await yersizKirmizi(db, sahip.kok, urunun.malzemeNo!)));
  gecis.uzlastir(haller.map((h) => ({ adimlar: h.adimlar, ...stoktaDuran(stok.get(h)!.pay) })));
  const once = gecis.yerler();
  await g.isle();
  const sonra = gecis.yerler(), hesap = (h: Hal): Omit<HalHesabi, 'malzemesiBekleyen'> => ({
    once: once.filter((y) => h.adimlar.includes(y.adim)), sonra: sonra.filter((y) => h.adimlar.includes(y.adim)), stok: stok.get(h)!.pay, ilerideBekleyen: gecis.ilerideBekleyen(h.adimlar),
  });
  const disaridan = await disaridanGirenler(db, { sahip, isEmriId, haller, gecis, retMi: ret });
  let reddedilenler: number[] | undefined;
  const dagilim = kararDagilimi(haller.map((h, i) => ({ ...hesap(h), malzemesiBekleyen: disaridan.bekleyen[i]! })), { ret, birebir: gecis.birebir(), kalanKarar: disaridan.bekleyenVar ? 'bilinmiyor' : gecis.kalanKarar() });
  // Eksinin yerinde bekleyen parça, alındıktan sonra reddedilmiş alt parçayla yapılmış olabilir: kırmızısı burada durmayan o kadarı serbest kalmaz (5834).
  if (ret) for (const [i, d] of dagilim.haller.entries()) {
    if (d.serbeste <= 0 || stok.get(haller[i]!)!.pay.acik <= 0) continue;
    reddedilenler ??= await reddedilenAltParca(db, { emirler: sahip.uyeler, gecis, haller });
    const kirmizi = Math.min(d.serbeste, Math.max(0, reddedilenler[i]! - haller.slice(0, i + 1).reduce((t, h) => t + stok.get(h)!.pay.red, 0)));
    d.serbeste -= kirmizi;
    d.kuskulu += kirmizi;
  }
  // Şartlı malzemeyle yapılmış olabilecek, şartlısı burada ve ilerisinde durmayan parça.
  for (const [i, h] of haller.entries()) {
    const sonradan = disaridan.sonraSartli[i]!;
    let kalan = disaridan.sartli[i]! + sonradan;
    if (kalan <= 0) continue;
    for (const x of haller.slice(i)) kalan -= x.olcek.adede(topla(await duranPay(db, x, 'sartli', sahip), (p) => p.alinan));
    const miktari = (adet: number): bigint => (Number.isFinite(adet) ? h.miktari(BigInt(adet) * 1000n) : HEPSI);
    if (kalan > 0) sartliMalzemeli.set(h, { malzemesi: miktari(sonradan >= kalan ? 0 : kalan - sonradan), sonradan: miktari(Math.min(kalan, sonradan)) });
  }

  const iletiler: string[] = [];
  let ilerideRed = 0, serbestUrun = 0n, yetisenler = 0;
  for (const [i, h] of haller.entries()) {
    if (h.kendi && g.kendiHaric === true) continue;
    const d = dagilim.haller[i]!, isleyici = isleyiciler.get(h)!, s = stok.get(h)!, urun = h.malzemeId === urunun.malzemeNo;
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
    const istenen = topla(kalanlar, (k) => k.kalan), { cevrilmeyen } = await kararaBagla(db, isleyici, hedef, teslimler.get(h)!, kalanlar, sahip, ret ? null : sarti(h));
    const kalan = topla(kalanlar, (k) => k.kalan), yoldaKalan = kararsizYolda(await teslimleriyle(sahip, cevrilmeyen), sahip.kok, kalan);
    if (urun && !ret) serbestUrun += istenen - kalan - isleyici.uygunsuzluktan();
    if (ret && !h.kendi) ilerideRed += adedi(istenen - kalan);
    for (const [adet, sonuc, aciklama] of [[ret ? d.serbeste : 0, 'serbest', BEKLEMEYEN_PARCA], [d.kuskulu, 'red', KUSKULU_PARCA]] as const) {
      if (adet > 0) await kararaBagla(db, await isleyiciAc(h, sonuc, aciklama), sonuc, cevrilmeyen, [{ kart: undefined, kalan: miktari(adet) }], sahip, sonuc === 'serbest' ? sarti(h) : null);
    }
    if (d.serbestten > 0) await serbestteniCevir(db, h, 'red', { kisiId, sahip, miktar: h.miktari(BigInt(Math.round(d.serbestten * 1000))), aciklama: `${g.neden} · emir ${emir.emirNo}${h.kendi || opNo === undefined ? '' : ` · OP ${String(opNo)}`}` });
    const yetisen = urun && haller.some((x) => x.malzemeId !== urunun.malzemeNo) ? await g.urunuYetistir?.() ?? 0 : 0;
    yetisenler += yetisen;
    const uygunsuzlukta = adedi(isleyici.uygunsuzluktan()), yolda = adedi(yoldaKalan), bulunamayan = isleyici.uygunsuzlukVar ? adedi(kalan - yoldaKalan) : 0;
    if (uygunsuzlukta > 0) iletiler.push(uygunsuzluktaKararIletisi(g.karar, String(uygunsuzlukta)));
    if (yolda > 0) iletiler.push(yoldaKararsizIletisi(String(yolda)));
    if (bulunamayan > 0) iletiler.push(bulunamayanKararIletisi(String(bulunamayan)));
    iletiler.push(...serbesttenRedIletileri({ ...d, serbestten: d.serbestten + yetisen, urun, teslimler: s.yoldakiler }), ...kuskuluIletisi(d.kuskulu, urun), ...malzemesiniBeklerIletisi(d.malzemesiniBekler, urun));
  }
  // Küsurlu adette (dallı rotada oran) yuvarlama artığı bulunamamış sayılmaz.
  let bulunamayan = dagilim.bulunamayan - yetisenler > 1e-6 ? Math.max(0, dagilim.bulunamayan - yetisenler - await stogaGirmeyen(db, gecis, haller)) : 0;
  const kendi = haller.find((h) => h.kendi);
  if (bulunamayan > 0 && kendi !== undefined && g.kendiHaric !== true) {
    const cevrilen = await sahipsiziCevir(isleyiciler.get(kendi)!, sahip, karantina.konumlar, kendi.miktari(BigInt(Math.round(bulunamayan * 1000))));
    if (cevrilen > 0n) bulunamayan = Math.max(0, bulunamayan - kendi.olcek.adede(cevrilen));
    if (!ret && kendi.malzemeId === urunun.malzemeNo) serbestUrun += cevrilen;
  }
  if (serbestUrun > 0n) await besledigiEmreAyir(db, kisiId, urunun.besledigiEmirId, urunun.malzemeNo!, serbestUrun);
  // Yan yana sayan partilerde biri ötekinin parçasını kullanmışsa onun yerine bekleyen parça serbest kalınca, önceki istasyondaki eksi onunla kapanır.
  if (sahip.uyeler.length > 1) {
    for (const malzemeId of new Set(haller.map((h) => h.malzemeId))) if (malzemeId !== urunun.malzemeNo) await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
  }
  if (urunHali !== undefined && g.usteGecen !== undefined) bulunamayan = Math.max(0, bulunamayan - urunHali.olcek.adede(g.usteGecen));
  if (ret) return [...ilerideRedIletisi(ilerideRed), ...iletiler, ...reddiBulunamayanIletisi(bulunamayan)];
  // Bu kararı da bekleyip serbest kalmayan: öteki adımın kararını bekliyor.
  const toplam = (l: typeof once, uyar: (y: (typeof once)[number]) => boolean): number => l.reduce((t, y) => t + (uyar(y) ? y.adet : 0), 0);
  const bekler = (l: typeof once): number => toplam(l, (y) => y.hal === 'bekleyen' && y.bekler.includes(isEmriId)), bekleyen = (l: typeof once): number => toplam(l, (y) => y.hal === 'bekleyen');
  const otekiler = [...new Set(once.filter((y) => y.bekler.includes(isEmriId)).flatMap((y) => y.bekler).filter((id) => id !== isEmriId))];
  const opNolari = await isEmriOzetleri(db, otekiler);
  return [...iletiler, ...baskaKarariBeklerIletisi(bekler(once) - bekler(sonra) - (bekleyen(once) - bekleyen(sonra)), otekiler.flatMap((id) => opNolari.get(id)?.opNo ?? []))];
}
