import { inspect } from 'node:util';
import { kayitNoktasi, vtHataIzi, type Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAilesi, emirDurumlari, parcayiBirakanEmirler, parcayiUsttenAlanKollar, type UsttenAlanKol, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, eksiKapanisPayi, etiketsizKalan } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { TeslimHam } from '../sorgular.ts';
import { bakiyeDegistir, hareket, siraliKilitle } from './ortak.ts';

// 4748: teslim alınmadan sayılan parça istasyonda emrin adına lotsuz eksiye düşer; teslim alınınca lotlu satıra yazılır ve ikisi birbirini
// görmez. Açık kalırsa sayılmış parça sonraki emre boşta görünür. Emrin parçası istasyona alınırken emrin aynı malzeme ve statüdeki açık eksisi
// önce kapanır: eksi hareket lotsuz geri çevrilir, aynı miktar gelen lottan yeniden yazılır; ürün lotunu da geri kazanır. İki hareket birbirinin
// tersi olduğu için emrin ayrılanı ve malzemenin toplamı değişmez, ayrılan bu yüzden yazılmaz.
// Bölünen adımın parçası üst emrin adıyla gelir; kol onu alınmadan saymışsa eksi kolundur ve aynı teslimle kapanır. Kol sayarken payını
// üstten zaten almıştır (4756), ayrılan yine yazılmaz.
// D1b: lotsuz ürün sonraki adımda sarf edilmiş ya da hurda olmuşsa karşılık o çıkıştır: çıkış geri alınır, ürün lotuna kavuşur, aynı çıkış
// lotla yeniden yazılır. Lot geldiğinde ürün yolda, etiketli ya da fasondaysa eksi açık kalır, ürün ilerleyince kapanır (ilerleyinceEksiyiKapat).
// 4862: hatalı ayrılıp kabul edilen (ya da hurda) parçanın eksisi kendi kolundadır, aynı teslimle kapanır. Katılmış kolun parçasını katıldığı
// emir taşır ve kullanır: karşılık birimde (o emir ile ona katılmış kollar) aranır; çevirme eksinin sahibi, çıkış kendi emri adına yazılır.
interface Birim { id: number; uyeler: readonly number[] }
interface EmirEksisi { uretimEmriId: number; birim: Birim; eksiler: sorgular.AcikEksi[]; urunler: sorgular.LotsuzUrun[]; cikislar: sorgular.LotsuzCikis[] }
export type EksiKapanisi = EmirEksisi[];
// Eksiyi kapatan parça: teslim alınan ya da (id ve no null) eksinin yerinde duran.
type Gelen = Pick<TeslimHam, 'malzemeId' | 'partiId' | 'statuId' | 'kaynakKonumId' | 'hedefKonumId' | 'uretimEmriId'> & { id: number | null; no: string | null };
type EmirliGelen = Gelen & { uretimEmriId: number };
const EKSI_KAPANAN_YERLER = ['istasyon', 'ara_alan'];
type Anahtar = Parameters<typeof siraliKilitle>[1];

type Aile = Awaited<ReturnType<typeof bolunmeAilesi>>;
function emrinBirimi(aile: Aile, emirId: number): Birim {
  const id = aile.find((x) => x.emirId === emirId)?.birimId ?? emirId;
  return { id, uyeler: aile.filter((x) => x.birimId === id).map((x) => x.emirId) };
}
// Teslimin parçasını alanlar. kendi: teslimin emri ve katıldığı emirler; kolların payı adımlarına bakılarak bulunur.
interface TeslimiAlanlar { kendi: number[]; kollar: UsttenAlanKol[] }
// Lot ve bakiyeden önce çağrılır, teslimin emrini de kilitler: sayım ve karar da önce emirlerini, sonra lotu kilitler. Kararı bekleyen kol da
// kilitlenir ki karar ile teslim birbirini görsün. Kola katılmış kolun çıkışı da yeniden yazılabilir: o da kilitlenir. Hâlsiz (hammadde) teslimde bölünen adımın kolu parçasını kendi adıyla alır.
export async function teslimdenAlanKollariKilitle(db: Db, t: TeslimHam): Promise<TeslimiAlanlar> {
  if (t.uretimEmriId === null) return { kendi: [], kollar: [] };
  // Kolun adıyla yola çıkan parça, kol o arada katılmışsa katıldığı emrindir: onun eksisi de aynı teslimle kapanır.
  const [katildigi, kendi] = [await ustleriyleStoktanOnceKilitle(db, [t.uretimEmriId]), [t.uretimEmriId]];
  for (let e = katildigi.get(t.uretimEmriId) ?? null; e !== null && !kendi.includes(e); e = katildigi.get(e) ?? null) kendi.push(e);
  if (t.partiId === null) return { kendi, kollar: [] };
  const kollar = await parcayiUsttenAlanKollar(db, t.uretimEmriId, t.statuId !== null);
  await ustleriyleStoktanOnceKilitle(db, kollar.map((x) => x.emirId), { katilanlar: true });
  return { kendi, kollar };
}
// Bakiye kilitlerinden önce çağrılır (emir satırları kilitlidir); kilitler teslimin satırlarıyla birlikte, tek sırada alınır. adimAliyorMu:
// kolun adımı bu parçayı (malzeme ve statü) alıyor mu; adım başına bir kez sorulur.
export async function eksiKapanisiHazirla(
  db: Db, t: TeslimHam, { kendi, kollar }: TeslimiAlanlar, adimAliyorMu: (kol: UsttenAlanKol) => Promise<boolean>,
): Promise<EksiKapanisi | null> {
  if (t.uretimEmriId === null || t.partiId === null || t.kaliteDurumu !== 'serbest') return null;
  if (!EKSI_KAPANAN_YERLER.includes((await sorgular.konumBul(db, t.hedefKonumId))?.tur ?? '')) return null;
  const emirler = [...new Set([...kendi, ...kollar.map((x) => x.emirId)])];
  const hepsi = await sorgular.emirlerinAcikEksileri(db, { emirler, malzemeId: t.malzemeId, statuId: t.statuId, teslimId: t.id });
  if (hepsi.length === 0) return null;
  const alanAdimlar = new Map<number, boolean>();
  const kolunMu = async (emirId: number): Promise<boolean> => {
    for (const kol of kollar.filter((x) => x.emirId === emirId)) {
      if (!alanAdimlar.has(kol.isEmriId)) alanAdimlar.set(kol.isEmriId, await adimAliyorMu(kol));
      if (alanAdimlar.get(kol.isEmriId) === true) return true;
    }
    return false;
  };
  const eksiliEmirler: number[] = [];
  for (const emirId of emirler) if (hepsi.some((e) => e.uretimEmriId === emirId) && (kendi.includes(emirId) || await kolunMu(emirId))) eksiliEmirler.push(emirId);
  if (eksiliEmirler.length === 0) return null;
  const aile = await bolunmeAilesi(db, t.uretimEmriId);
  const karsiliklar = new Map<number, Karsilik>();
  const kapanis: EksiKapanisi = [];
  for (const uretimEmriId of eksiliEmirler) {
    const [birim, eksiler] = [emrinBirimi(aile, uretimEmriId), hepsi.filter((e) => e.uretimEmriId === uretimEmriId)];
    if (!karsiliklar.has(birim.id) && cevirmeVarMi(eksiler)) karsiliklar.set(birim.id, await kilitliKarsilik(db, t, birim, eksiler[0]!.konumId));
    kapanis.push({ uretimEmriId, birim, eksiler, ...(karsiliklar.get(birim.id) ?? KARSILIKSIZ) });
  }
  return kapanis;
}
type Karsilik = Pick<EmirEksisi, 'urunler' | 'cikislar'>;
const KARSILIKSIZ: Karsilik = { urunler: [], cikislar: [] };
const cevirmeVarMi = (eksiler: readonly sorgular.AcikEksi[]): boolean => eksiler.some((e) => e.cikis === null);
async function birimKarsiligi(db: Db, t: Gelen, birim: Birim, onceKonumId: number): Promise<Karsilik> {
  const [malzemeId, statuId] = [t.malzemeId, t.statuId];
  return {
    urunler: await sorgular.birimLotsuzUrunleri(db, { birim: birim.uyeler, malzemeId, haricStatuId: statuId, onceKonumId }),
    cikislar: await sorgular.birimLotsuzCikislari(db, { birim: birim.uyeler, malzemeId, statuId }),
  };
}
// Birimin satırına etiket, katıldığı emrin adıyla basılır: eşzamanlı basım onun anahtarında bekler.
async function kilitliKarsilik(db: Db, t: Gelen, birim: Birim, onceKonumId: number): Promise<Karsilik> {
  const k = await birimKarsiligi(db, t, birim, onceKonumId);
  for (const u of k.urunler) await sorgular.uretimEtiketiSatiriniKilitle(db, { ...u, malzemeId: t.malzemeId, partiId: null, uretimEmriId: birim.id });
  return k;
}
async function emrinEksisi(db: Db, t: Gelen, uretimEmriId: number, birim: Birim): Promise<EmirEksisi> {
  const eksiler = await sorgular.emirlerinAcikEksileri(db, { emirler: [uretimEmriId], malzemeId: t.malzemeId, statuId: t.statuId, teslimId: t.id });
  return { uretimEmriId, birim, eksiler, ...(cevirmeVarMi(eksiler) ? await birimKarsiligi(db, t, birim, eksiler[0]!.konumId) : KARSILIKSIZ) };
}
// Fasondan dönen parça karantinada karar bekler, kararla mal kabul alanına çıkar.
const donusYeriMi = (u: sorgular.LotsuzUrun): boolean => u.konumTuru === 'karantina' || u.konumTuru === 'kabul';
export const eksiKapanisiKilitleri = (t: Gelen, k: EksiKapanisi | null): Anahtar[] => (k ?? []).flatMap((x) => [
  ...x.eksiler.flatMap((e) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: e.konumId, partiId, statuId: t.statuId, kaliteDurumu: 'serbest' as const }))),
  ...[...x.urunler, ...x.cikislar].flatMap((u) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: u.konumId, partiId, statuId: u.statuId, kaliteDurumu: u.kaliteDurumu }))),
  // Fason dönüşü eksinin yerinden geçer (lotaKavustur).
  ...x.urunler.filter(donusYeriMi).flatMap((u) => x.eksiler.flatMap((e) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: e.konumId, partiId, statuId: u.statuId, kaliteDurumu: 'serbest' as const })))),
]);

export async function eksiyiKapat(db: Db, kisiId: number, t: Gelen, alinan: bigint, kapanis: EksiKapanisi): Promise<void> {
  const kalan = { alinan, kaynakta: await kaynaktaKalan(db, t) };
  const aciklar = new Map<number, bigint>();
  for (const e of kapanis.flatMap((k) => k.eksiler)) {
    if (aciklar.has(e.konumId)) continue;
    const b = await sorgular.bakiyeKilitle(db, t.malzemeId, e.konumId, null, t.statuId);
    aciklar.set(e.konumId, b === null || binde(b.miktar) >= 0n ? 0n : -binde(b.miktar));
  }
  for (const onceki of kapanis) {
    // Aynı emrin başka teslimi ya da sayımı bakiye kilidi beklenirken eksiyi kapatmış olabilir: yalnız kilitli satırlar, güncel hâliyle.
    const k = kilitliKalan(onceki, await emrinEksisi(db, t, onceki.uretimEmriId, onceki.birim));
    const sahibi: EmirliGelen = { ...t, uretimEmriId: k.uretimEmriId };
    for (const e of k.eksiler) {
      const acik = aciklar.get(e.konumId)!;
      const pay = eksiKapanisPayi({ miktar: binde(e.miktar) < acik ? binde(e.miktar) : acik, teslimdenOnce: e.teslimdenOnce }, kalan);
      const yerler = [{ konumId: t.kaynakKonumId, miktar: pay.kaynaktan }, { konumId: t.hedefKonumId, miktar: pay.alinandan }].filter((y) => y.miktar > 0n);
      if (yerler.length === 0) continue;
      const kapanan = e.cikis === null ? await cevirmeyiKapat(db, kisiId, sahibi, t, e, yerler, k) : await cikisiKapat(db, kisiId, sahibi, t, e, e.cikis, yerler);
      kalan.kaynakta -= kapanan.get(t.kaynakKonumId) ?? 0n;
      kalan.alinan -= kapanan.get(t.hedefKonumId) ?? 0n;
      aciklar.set(e.konumId, acik - [...kapanan.values()].reduce((x, m) => x + m, 0n));
    }
  }
}

function kilitliKalan(kilitli: EmirEksisi, simdi: EmirEksisi): EmirEksisi {
  const yer = (u: { konumId: number; statuId: number; kaliteDurumu: string }): string => [u.konumId, u.statuId, u.kaliteDurumu].join(':');
  const [konumlar, yerler] = [new Set(kilitli.eksiler.map((e) => e.konumId)), new Set([...kilitli.urunler, ...kilitli.cikislar].map(yer))];
  return {
    ...simdi, eksiler: simdi.eksiler.filter((e) => konumlar.has(e.konumId)),
    urunler: simdi.urunler.filter((u) => yerler.has(yer(u))), cikislar: simdi.cikislar.filter((c) => yerler.has(yer(c))),
  };
}

// Kaynakta duran, emrin (ona katılmış kollarla) oraya bıraktığı parça. Başkasının parçası emrin eksisini kapatmaz: emrinki oradan emirsiz
// çıkmışsa aynı satırda kalan, öteki açık emrindir.
async function kaynaktaKalan(db: Db, t: Gelen): Promise<bigint> {
  const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.kaynakKonumId, t.partiId, t.statuId);
  if (b === null) return 0n;
  const serbest = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, t.malzemeId, t.kaynakKonumId, t.partiId, t.statuId, 'serbest'));
  const aile = await bolunmeAilesi(db, t.uretimEmriId!);
  const emirler = [...new Set([t.uretimEmriId!, ...emrinBirimi(aile, t.uretimEmriId!).uyeler])];
  const net = (await sorgular.emrinKonumdakiNeti(db, emirler, aile, t.kaynakKonumId, t.malzemeId, t.statuId))
    .filter((n) => n.partiId === t.partiId && n.kaliteDurumu === 'serbest').reduce((x, n) => x + binde(n.miktar), 0n);
  if (net <= 0n) return 0n;
  const otekiler = await sorgular.satirdakiOtekiNetler(db, { malzemeId: t.malzemeId, konumId: t.kaynakKonumId, partiId: t.partiId, statuId: t.statuId, emirler });
  const durumlar = otekiler.length === 0 ? null : await emirDurumlari(db, otekiler.map((x) => x.uretimEmriId));
  const bos = serbest - otekiler.reduce((x, n) => x + ((ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar?.get(n.uretimEmriId) ?? '') ? binde(n.net) : 0n), 0n);
  const enAz = bos < net ? bos : net;
  return enAz > 0n ? enAz : 0n;
}

type Yer = { konumId: number; miktar: bigint };
const notu = (t: Gelen, aciklama: string | null): string => [t.no === null ? `İlerleyen parça ${sorgular.EKSI_KAPANDI}` : `Teslim ${t.no} ${sorgular.EKSI_KAPANDI}`, aciklama].filter((x) => x !== null).join(' · ').slice(0, 200);
// Çıkışın kendi açıklaması başta kalır: hurda düzeltmesi geri alacağı çıkışı onun başından tanır.
const cikisNotu = (t: Gelen, aciklama: string | null): string => [aciklama, notu(t, null)].filter((x) => x !== null).join(' · ').slice(0, 200);

// Eksi başka yerdeyse (önceki istasyonda kalan parça ya da istasyondan ayrı giriş yeri) lot önce emrin adıyla oraya taşınır: lotlu düşüm lotun
// bulunmadığı yerde yazılmaz.
async function lotuGetir(db: Db, kisiId: number, t: Gelen, y: Yer, hedefKonumId: number, aciklama: string): Promise<void> {
  if (y.konumId === hedefKonumId) return;
  const [malzemeId, partiId, statuId] = [t.malzemeId, t.partiId, t.statuId];
  const b = await sorgular.bakiyeKilitle(db, malzemeId, y.konumId, partiId, statuId);
  await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId, miktar: bindenMetin(y.miktar), kisiId, partiId, partiSecimi: 'kisi', uretimEmriId: t.uretimEmriId, aciklama,
    kaynakKonumId: y.konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: 'serbest', hedefKonumId, hedefStatuId: statuId, hedefKaliteDurumu: 'serbest',
  }));
  await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId, statuId, fark: -y.miktar });
  await bakiyeDegistir(db, { malzemeId, konumId: hedefKonumId, partiId, statuId, fark: y.miktar, ilkGiris: b?.ilkGiris ?? null });
}

// Lotsuz sarf ya da hurda çıkışı bütün geri alınır; lotla payı gelen lottan (getir onu çıkışın yerine getirir), kalan yine lotsuz yazılır;
// kalanın hareketi döner.
type Cikis = Omit<sorgular.LotsuzCikis, 'statuId' | 'isEmriId'> & { statuId: number | null; isEmriId: number | null };
async function cikisiLotla(
  db: Db, kisiId: number, t: EmirliGelen, c: Cikis, lotla: bigint, aciklama: string, getir: () => Promise<void>,
): Promise<number | null> {
  const { malzemeId } = t;
  let kalanId: number | null = null;
  const { uretimEmriId, konumId, statuId, kaliteDurumu } = c;
  await sorgular.hareketYaz(db, hareket({
    tur: 'geri_alma', malzemeId, miktar: c.miktar, kisiId, hedefKonumId: konumId, hedefStatuId: statuId, hedefKaliteDurumu: kaliteDurumu, uretimEmriId, geriAlinanId: c.hareketId, aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId, konumId, partiId: null, statuId, kaliteDurumu, fark: binde(c.miktar) });
  await getir();
  for (const [miktar, partiId] of [[lotla, t.partiId], [binde(c.miktar) - lotla, null]] as const) {
    if (miktar <= 0n) continue;
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId, miktar: bindenMetin(miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: konumId, kaynakStatuId: statuId,
      kaynakKaliteDurumu: kaliteDurumu, onayliEksi: partiId === null && c.onayliEksi, cikisNedeni: c.neden, uretimEmriId, isEmriId: c.isEmriId, aciklama: partiId === null ? c.aciklama : cikisNotu(t, c.aciklama),
    }));
    await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId, kaliteDurumu, fark: -miktar });
    if (partiId === null) kalanId = id;
  }
  return kalanId;
}
// Eksinin kendisi sarf ya da hurda çıkışıysa çıkış lotla yeniden yazılır; kapanmayan kalan onaylı eksi kalır.
async function cikisiKapat(
  db: Db, kisiId: number, t: EmirliGelen, gelen: Gelen, e: sorgular.AcikEksi, c: NonNullable<sorgular.AcikEksi['cikis']>, yerler: readonly Yer[],
): Promise<Map<number, bigint>> {
  const aciklama = notu(t, c.aciklama);
  await cikisiLotla(db, kisiId, t, { ...c, uretimEmriId: e.uretimEmriId, konumId: e.konumId, statuId: t.statuId, kaliteDurumu: 'serbest', miktar: e.miktar, onayliEksi: true }, yerler.reduce((x, y) => x + y.miktar, 0n), aciklama,
    async () => { for (const y of yerler) await lotuGetir(db, kisiId, gelen, y, e.konumId, aciklama); });
  return new Map(yerler.map((y) => [y.konumId, y.miktar]));
}

// Eksiden çevrilen parça lotsuzdur ve ilerlemiş olabilir: nerede, hangi statüdeyse orada lotuna kavuşur; sarf edilmiş ya da hurda olmuşsa çıkışı
// lotla yeniden yazılır. Üretim etiketi basılmış parça lotsuz kalır (etiket lotsuz satırı gösterir); lotsuz ürünü kalmayan pay açık kalır,
// uydurma karşılık yazılmaz.
async function cevirmeyiKapat(
  db: Db, kisiId: number, t: EmirliGelen, gelen: Gelen, e: sorgular.AcikEksi, yerler: readonly Yer[], k: EmirEksisi,
): Promise<Map<number, bigint>> {
  const { malzemeId, partiId, uretimEmriId } = t;
  const kapanan = new Map<number, bigint>();
  const bekleyen = yerler.map((y) => ({ ...y }));
  const aciklama = notu(t, e.aciklama);
  const eksik = (): bigint => bekleyen.reduce((x, y) => x + y.miktar, 0n);
  type UrunYeri = { konumId: number; statuId: number; kaliteDurumu: sorgular.LotsuzUrun['kaliteDurumu'] };
  // Ürünün yerinde duran lotsuz parçanın miktar kadarı eksiye geri çevrilir ve gelen lottan yeniden yazılır. Fason dönüşü
  // bağını korur: giriş kontrolü ve sonraki adım parçayı ondan bulur. Dönüş birimin başka emrininse parça istasyona onun adıyla gidip gelir.
  const lotaKavustur = async (u: UrunYeri, miktar: bigint, ilkGiris: string | null, donus: sorgular.FasonDonusBagi | null = null): Promise<void> => {
    let urun = miktar;
    for (const y of bekleyen) {
      const m = urun < y.miktar ? urun : y.miktar;
      if (m <= 0n) continue;
      type Yeri = { konumId: number; statuId: number | null; kalite: UrunYeri['kaliteDurumu'] };
      const tasi = async (parti: number | null, kaynak: Yeri, hedef: Yeri, kimin: number, not: string): Promise<void> => {
        await sorgular.hareketYaz(db, hareket({
          tur: 'transfer', malzemeId, miktar: bindenMetin(m), kisiId, partiId: parti, partiSecimi: parti === null ? null : 'kisi', uretimEmriId: kimin, aciklama: not,
          kaynakKonumId: kaynak.konumId, kaynakStatuId: kaynak.statuId, kaynakKaliteDurumu: kaynak.kalite, hedefKonumId: hedef.konumId, hedefStatuId: hedef.statuId, hedefKaliteDurumu: hedef.kalite,
          // Geri gelen ve yeniden giden parça depolar arasında yer değiştirmemiştir; Logo'ya ambar fişi çıkmaz.
          malzemeFissiz: true,
        }));
        await bakiyeDegistir(db, { malzemeId, konumId: kaynak.konumId, partiId: parti, statuId: kaynak.statuId, kaliteDurumu: kaynak.kalite, fark: -m });
        await bakiyeDegistir(db, { malzemeId, konumId: hedef.konumId, partiId: parti, statuId: hedef.statuId, kaliteDurumu: hedef.kalite, fark: m, ilkGiris });
      };
      await lotuGetir(db, kisiId, gelen, { konumId: y.konumId, miktar: m }, e.konumId, aciklama);
      const eksiYeri = { konumId: e.konumId, statuId: t.statuId, kalite: 'serbest' as const };
      const urunYeri = { konumId: u.konumId, statuId: u.statuId, kalite: u.kaliteDurumu };
      const donusNotu = donus === null ? aciklama : cikisNotu(t, donus.bag);
      if (donus === null || donus.uretimEmriId === uretimEmriId) {
        await tasi(null, urunYeri, eksiYeri, uretimEmriId, donusNotu);
        await tasi(partiId, eksiYeri, urunYeri, uretimEmriId, donusNotu);
      } else {
        const cevrildigiYer = { ...eksiYeri, statuId: u.statuId };
        await tasi(null, urunYeri, cevrildigiYer, donus.uretimEmriId, donusNotu);
        await tasi(null, cevrildigiYer, eksiYeri, uretimEmriId, aciklama);
        await tasi(partiId, eksiYeri, cevrildigiYer, uretimEmriId, aciklama);
        await tasi(partiId, cevrildigiYer, urunYeri, donus.uretimEmriId, donusNotu);
      }
      kapanan.set(y.konumId, (kapanan.get(y.konumId) ?? 0n) + m);
      y.miktar -= m;
      urun -= m;
    }
  };
  for (const u of k.urunler) {
    if (eksik() <= 0n) break;
    const b = await sorgular.bakiyeKilitle(db, malzemeId, u.konumId, null, u.statuId, u.kaliteDurumu);
    if (b === null) continue;
    const etiketli = (await sorgular.lotsuzSatirinAcikEtiketleri(db, { konumId: u.konumId, malzemeId, statuId: u.statuId, emirler: k.birim.uyeler })).reduce((x, p) => x + binde(p.acik), 0n);
    const serbest = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, malzemeId, u.konumId, null, u.statuId, u.kaliteDurumu));
    const once = eksik();
    let kalan = etiketsizKalan(bindenMetin(serbest < binde(u.emrinki) ? serbest : binde(u.emrinki)), bindenMetin(etiketli));
    for (const d of donusYeriMi(u) ? await sorgular.birimFasonDonusBaglari(db, { birim: k.birim.uyeler, malzemeId, ...u }) : []) {
      const pay = kalan < binde(d.miktar) ? kalan : binde(d.miktar);
      await lotaKavustur(u, pay, b.ilkGiris, d);
      kalan -= pay;
    }
    await lotaKavustur(u, kalan, b.ilkGiris);
    u.emrinki = bindenMetin(binde(u.emrinki) - (once - eksik()));
  }
  // Eksiye düşmüş çıkışın ürünü henüz gelmemiştir: satırda duran eksi kadarı kendi teslimini bekler.
  const aciklar = new Map<string, bigint>();
  for (const c of [...k.cikislar]) {
    if (eksik() <= 0n) break;
    const yer = [c.konumId, c.statuId, c.kaliteDurumu].join(':');
    if (!aciklar.has(yer)) aciklar.set(yer, -binde((await sorgular.bakiyeKilitle(db, malzemeId, c.konumId, null, c.statuId, c.kaliteDurumu))?.miktar ?? '0'));
    const acik = c.onayliEksi && aciklar.get(yer)! > 0n ? aciklar.get(yer)! : 0n;
    const gelmis = binde(c.miktar) - acik;
    if (acik > 0n) aciklar.set(yer, gelmis > 0n ? 0n : -gelmis);
    if (gelmis <= 0n) continue;
    const lotla = gelmis < eksik() ? gelmis : eksik();
    const kalanId = await cikisiLotla(db, kisiId, t, c, lotla, notu(t, c.aciklama), () => lotaKavustur(c, lotla, null));
    // Emrin sıradaki eksisi de aynı çıkışın kalanından kapanabilir.
    k.cikislar.splice(k.cikislar.indexOf(c), 1, ...(kalanId === null ? [] : [{ ...c, hareketId: kalanId, miktar: bindenMetin(binde(c.miktar) - lotla) }]));
  }
  return kapanan;
}

// Kısa beklenir: kapanma, onu tetikleyen sayımı ya da teslimi bekletmez ve kilitlenmeye sokmaz.
const KILIT_BEKLEME_MS = 200;
// Emrin lotsuz ürünü ilerleyince (teslim alındı, fasondan döndü, sonraki adımda düşüldü) lot geldiğinde kapanamayan eksi yeniden denenir.
// Lot, eksinin yerinde duran parçadandır: emrin (kolda üstünün) oraya bıraktığı, ilk giren önce; başka emrin parçası alınmaz. Tetikleyen işin
// bütün yazmalarından sonra çağrılır. Kapanamazsa iş sürer, eksi açık kalır ve ürünün sonraki ilerleyişinde yeniden denenir.
// Katılmış kolun parçasını emir ilerletir: birimin bütün açık eksileri denenir. Stok satırları kilitlidir; kol emri burada kilitlenmez.
export async function ilerleyinceEksiyiKapat(db: Db, kisiId: number, uretimEmriId: number, malzemeId: number): Promise<void> {
  const aile = await bolunmeAilesi(db, uretimEmriId);
  const birim = emrinBirimi(aile, uretimEmriId);
  const yerler = await sorgular.emirlerinEksiYerleri(db, birim.uyeler, malzemeId);
  if (yerler.length === 0) return;
  const kapanmadi = (hata: unknown): void => { process.stderr.write(`Emrin (${String(uretimEmriId)}) eksisi kapatılamadı, açık kalır: ${inspect(vtHataIzi(hata) ?? hata)}\n`); };
  try {
    const r = await kayitNoktasi(db, async () => {
      await sorgular.kilitBeklemesiniSinirla(db, KILIT_BEKLEME_MS);
      await duranlaKapat(db, kisiId, birim, aile, malzemeId, yerler);
      await sorgular.kilitBeklemesiniSinirla(db, null);
    });
    if (!r.tamam) kapanmadi(r.hata);
  } catch (hata) {
    kapanmadi(hata);
  }
}
async function duranlaKapat(
  db: Db, kisiId: number, birim: Birim, aile: Aile, malzemeId: number, yerler: readonly { uretimEmriId: number; konumId: number; statuId: number | null }[],
): Promise<void> {
  const satirlar = await sorgular.malzemeBakiyeleri(db, malzemeId);
  const sahipler = new Map<number, Birim[]>();
  const isler: { gelen: Gelen; eksi: EmirEksisi }[] = [];
  for (const { uretimEmriId, konumId, statuId } of yerler) {
    const yerinde = { id: null, no: null, malzemeId, statuId, kaynakKonumId: konumId, hedefKonumId: konumId };
    const e = await emrinEksisi(db, { ...yerinde, partiId: null, uretimEmriId }, uretimEmriId, birim);
    const eksi = { ...e, eksiler: e.eksiler.filter((x) => x.konumId === konumId) };
    if (eksi.eksiler.length === 0) continue;
    if (!sahipler.has(uretimEmriId)) {
      const birimler = (await parcayiBirakanEmirler(db, uretimEmriId)).map((x) => emrinBirimi(aile, x));
      sahipler.set(uretimEmriId, birimler.filter((x, i) => birimler.findIndex((y) => y.id === x.id) === i));
    }
    const lotlar: { partiId: number; sahip: number }[] = [];
    for (const sahip of sahipler.get(uretimEmriId)!) {
      const birakilan = new Set((await sorgular.emrinKonumdakiNeti(db, sahip.uyeler, aile, konumId, malzemeId, statuId)).filter((n) => n.kaliteDurumu === 'serbest').map((n) => n.partiId));
      for (const b of satirlar) {
        if (b.konumId === konumId && b.statuId === statuId && b.kaliteDurumu === 'serbest' && b.partiId !== null && birakilan.has(b.partiId)) lotlar.push({ partiId: b.partiId, sahip: sahip.id });
      }
    }
    if (lotlar.length === 0) continue;
    for (const u of eksi.urunler) await sorgular.uretimEtiketiSatiriniKilitle(db, { ...u, malzemeId, partiId: null, uretimEmriId: birim.id });
    isler.push(...lotlar.map((l) => ({ gelen: { ...yerinde, partiId: l.partiId, uretimEmriId: l.sahip }, eksi })));
  }
  await siraliKilitle(db, ...isler.flatMap((x) => eksiKapanisiKilitleri(x.gelen, [x.eksi])));
  for (const x of isler) await eksiyiKapat(db, kisiId, x.gelen, 0n, [x.eksi]);
}
