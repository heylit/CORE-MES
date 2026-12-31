import { type Db, kayitNoktasi, vtGeciciCakisma } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { KmAyirma, KmAyirmaAyrintisi, KmAyirmalarCevabi, KmAyirmaOnizlemesi, KmGorulenAyirma, KmYenidenAyirGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { hurdaNedenleriniListele } from '../../durus-nedenleri/disari.ts';
import { makineler } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { type AyrilabilirParca, ayrilabilirParca, emrinRefakatKartlari, OLCUM_KARARI, parcaKalitesiniCevir } from '../../stok/disari.ts';
import {
  acikAyrilanlar, ayrilanSatirlari, emirAdimlari, ilkParcaBekleyenSayimlari, isEmriOzetleri, type KaliteKarariOlayi, kapanisSonuclari, olcumAyirmasiIcinKilitle, olcumAyirmasiOkumasi, sayilanMakineler, sayimlariAyir,
  uretimEmriOzetleri,
} from '../../uretim-emirleri/disari.ts';
import { araliktaMi, ayirmaAdaylari, ayirmaHesabi, AYRILAMADI, lotlaraGoreKes, lotToplamlari, supheliAralik, type SupheliAralik } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const YOK = 'Ayırma kaydı bulunamadı.';
const DEGISTI = 'Ayrılacak parça değişti; yeni adede bakıp yeniden onaylayın.';
const AYNI = 'Ayrılabilir parça hâlâ yok.';
const SECILI_DEGIL = 'Ölçümün iş emri ve makinesi seçilmeli.';

interface Hedef { tetik: sorgular.TetikOlcumu; isEmriId: number; makineId: number }

async function aralikBul(db: Db, h: Hedef): Promise<SupheliAralik> {
  const olcumler = await sorgular.balonOlcumleri(db, { balonIdleri: [h.tetik.balonId], isEmriId: h.isEmriId, makineId: h.makineId });
  return aralik(olcumler, h);
}
const aralik = (olcumler: Parameters<typeof supheliAralik>[0], { tetik, isEmriId, makineId }: Hedef): SupheliAralik =>
  supheliAralik(olcumler, { id: tetik.olcumId, balonId: tetik.balonId, isEmriId, makineId, zaman: tetik.olcumZamani, sonuc: 'sinir-disi', yanlisYazim: false });

// Ayrılacak parça: sayım adayları, sonraki adımın almadığı ve stokta serbest duran; üçünün en küçüğü. Okur, yazmaz.
async function hazirla(db: Db, h: Hedef) {
  const okuma = await olcumAyirmasiOkumasi(db, h.isEmriId, h.makineId, await sorgular.balonunAyirmalari(db, { balonId: h.tetik.balonId, isEmriId: h.isEmriId, makineId: h.makineId }));
  const aday = ayirmaAdaylari(okuma.sayimlar, h.makineId, await aralikBul(db, h), okuma.kararliSaglam);
  const istek = { uretimEmriId: okuma.uretimEmriId, isEmriId: h.isEmriId, kartlar: lotToplamlari(aday.satirlar), enCok: okuma.ilerlememis };
  return { okuma, aday, istek };
}
type Hazirlik = Awaited<ReturnType<typeof hazirla>>;
const topla = (l: readonly { adet: number }[]): number => l.reduce((t, x) => t + x.adet, 0);
const hesap = ({ okuma, aday }: Hazirlik, parca: AyrilabilirParca) =>
  ayirmaHesabi({ aday: topla(aday.satirlar), gecmis: aday.gecmis, ilerlememis: okuma.ilerlememis, ayrilan: topla(parca.kartlar), stok: parca });

// Kilitleri çağıran almıştır. Stok kalitesi önce çevrilir: çevrilen adet kadar sayım ayrılır, ikisi ayrışmaz.
async function ayir(db: Db, h: Hedef, ayirmaId: number, kisiId: number): Promise<sorgular.Deneme> {
  const secilen = { isEmriId: h.isEmriId, makineId: h.makineId };
  const g = await hazirla(db, h);
  if (g.okuma.kapanisTamam) return { ...secilen, gereken: 0, ayrilan: 0, kalan: [], neden: 'emirKapandi' };
  const parca = await parcaKalitesiniCevir(db, { ...g.istek, ayirmaId, kisiId, kaynak: 'serbest', hedef: 'karar_bekliyor', aciklama: `${OLCUM_KARARI} (balon ${String(h.tetik.balonNo)}): kalite kararına ayrıldı` });
  await sayimlariAyir(db, { uretimEmriId: g.okuma.uretimEmriId, isEmriId: h.isEmriId, ayirmaId, kisiId, satirlar: lotlaraGoreKes(g.aday.satirlar, parca.kartlar) });
  const s = hesap(g, parca);
  return { ...secilen, ...s, neden: s.ayrilan === 0 ? 'parcaYok' : null };
}

// Ölçümün cevabı ayırmanın hatasıyla düşmez: yazılanlar geri alınır, ayrılamayan iş kaliteye açık kalır. Kilit çakışması iş açmaz, istek yinelenir.
async function dene(db: Db, h: { tetik: sorgular.TetikOlcumu; isEmriId: number | null; makineId: number | null }, ayirmaId: number, kisiId: number, gunluk: Gunluk): Promise<sorgular.Deneme> {
  const { tetik, isEmriId, makineId } = h;
  const yok = { isEmriId, makineId, gereken: 0, ayrilan: 0, kalan: [] };
  if (isEmriId === null) return { ...yok, neden: 'isEmri' };
  if (makineId === null) return { ...yok, neden: 'makine' };
  try {
    const r = await kayitNoktasi(db, () => ayir(db, { tetik, isEmriId, makineId }, ayirmaId, kisiId));
    if (r.tamam) return r.deger;
    gunluk.uyar('Sınır dışı ölçümde parça ayrılamadı', r.hata);
  } catch (hata) {
    if (vtGeciciCakisma(hata)) throw hata;
    gunluk.uyar('Sınır dışı ölçümde parça ayrılamadı', hata);
  }
  return { ...yok, neden: 'hata' };
}

async function onizle(db: Db, h: { tetik: sorgular.TetikOlcumu; isEmriId: number | null; makineId: number | null }): Promise<KmAyirmaOnizlemesi> {
  const bos = { ayrilacak: 0, kalan: [], yerler: [], baskaMakine: false };
  const { tetik, isEmriId, makineId } = h;
  if (isEmriId === null) return { ...bos, neden: 'isEmri' };
  if (makineId === null) return { ...bos, neden: 'makine' };
  const g = await hazirla(db, { tetik, isEmriId, makineId });
  if (g.okuma.kapanisTamam) return { ...bos, neden: 'emirKapandi' };
  const parca = await ayrilabilirParca(db, g.istek);
  const s = hesap(g, parca);
  return {
    ayrilacak: s.ayrilan, kalan: s.kalan, neden: s.ayrilan === 0 ? 'parcaYok' : null, yerler: parca.yerler,
    baskaMakine: topla(g.okuma.sayimlar.filter((x) => !x.gecmis && x.makineId !== null && x.makineId !== makineId)) > 0,
  };
}

const ayniMi = (a: KmGorulenAyirma, b: KmGorulenAyirma): boolean =>
  a.ayrilacak === b.ayrilacak && a.kalan.length === b.kalan.length && a.kalan.every((k) => b.kalan.some((x) => x.yer === k.yer && x.adet === k.adet));

export async function olcumAyirmaOnizlemesi(db: Db, olcumId: number): Promise<KmAyirmaOnizlemesi> {
  const tetik = await sorgular.tetikBul(db, olcumId);
  if (tetik === null) throw bulunamadi('Ölçüm bulunamadı.');
  return onizle(db, { tetik, isEmriId: tetik.olcumIsEmriId, makineId: tetik.olcumMakineId });
}

// Ölçümün "doğru" cevabıyla aynı işlemdedir; ayrılan adedi döner. Gördüğü adet değişen kişi cevabı da yazmaz.
export async function olcumuAyir(db: Db, kisiId: number, olcumId: number, gorulen: KmGorulenAyirma, gunluk: Gunluk): Promise<number> {
  const tetik = (await sorgular.tetikBul(db, olcumId))!;
  const h = { tetik, isEmriId: tetik.olcumIsEmriId, makineId: tetik.olcumMakineId };
  if (!ayniMi(await onizle(db, h), gorulen)) throw cakisma(DEGISTI);
  const ayirmaId = await sorgular.ayirmaEkle(db, { olcumId, kisiId });
  const d = await dene(db, h, ayirmaId, kisiId, gunluk);
  await sorgular.denemeEkle(db, ayirmaId, kisiId, d);
  return d.ayrilan;
}

const secilen = (a: sorgular.AyirmaSatiri, g: { isEmriId?: number | undefined; makineId?: number | undefined }) =>
  ({ tetik: a, isEmriId: a.olcumIsEmriId ?? g.isEmriId ?? a.isEmriId, makineId: a.olcumMakineId ?? g.makineId ?? a.makineId });

async function ayirmaBul(db: Db, id: number): Promise<sorgular.AyirmaSatiri> {
  const a = await sorgular.ayirmaBul(db, id);
  if (a === null) throw bulunamadi(YOK);
  return a;
}
// Kilitten sonra yeniden okunur: aynı ayırmaya iki kişi aynı anda karar verebilir.
export async function ayirmayiKilitle(db: Db, id: number): Promise<sorgular.AyirmaSatiri> {
  await olcumAyirmasiIcinKilitle(db, (await ayirmaBul(db, id)).uretimEmriId);
  return ayirmaBul(db, id);
}

export async function yenidenOnizle(db: Db, ayirmaId: number, g: { isEmriId?: number | undefined; makineId?: number | undefined }): Promise<KmAyirmaOnizlemesi> {
  return onizle(db, secilen(await ayirmaBul(db, ayirmaId), g));
}
export async function yenidenAyir(db: Db, kisiId: number, ayirmaId: number, g: KmYenidenAyirGovdesi, gunluk: Gunluk): Promise<KmAyirmaOnizlemesi> {
  const a = await ayirmayiKilitle(db, ayirmaId);
  const h = secilen(a, g);
  if (h.isEmriId === null || h.makineId === null) throw cakisma(SECILI_DEGIL);
  if (h.isEmriId !== a.isEmriId && (await isEmriOzetleri(db, [h.isEmriId])).get(h.isEmriId)?.uretimEmriId !== a.uretimEmriId) throw cakisma(SECILI_DEGIL);
  const onizleme = await onizle(db, h);
  if (!ayniMi(onizleme, g.gorulen)) throw cakisma(DEGISTI);
  if (onizleme.neden === 'emirKapandi') throw cakisma(AYRILAMADI.emirKapandi);
  if (onizleme.ayrilacak === 0 && h.isEmriId === a.isEmriId && h.makineId === a.makineId) throw cakisma(AYNI);
  const d = await dene(db, h, ayirmaId, kisiId, gunluk);
  await sorgular.denemeEkle(db, ayirmaId, kisiId, d);
  return { ...onizleme, ayrilacak: d.ayrilan, kalan: d.kalan, neden: d.neden };
}

// Sayılan parça açık bir aralığa düşüyorsa o ayırmanın bekleyenidir; birden çoksa en eskisinin. Kural sayımın kendi anına bakar.
export async function sayimiTutanAyirma(db: Db, g: { isEmriId: number; makineId: number; an: string }): Promise<number | null> {
  return (await adimAraliklari(db, g.isEmriId, g.makineId)).find((a) => araliktaMi(a.aralik, g.an))?.id ?? null;
}
async function adimAraliklari(db: Db, isEmriId: number, makineId: number): Promise<{ id: number; aralik: SupheliAralik }[]> {
  const ayirmalar = await sorgular.adiminAyirmalari(db, isEmriId, makineId);
  if (ayirmalar.length === 0) return [];
  const olcumler = await sorgular.balonOlcumleri(db, { balonIdleri: ayirmalar.map((a) => a.balonId), isEmriId, makineId });
  return ayirmalar.map((a) => ({ id: a.id, aralik: aralik(olcumler, { tetik: a, isEmriId, makineId }) }));
}

// İlk parça onayının sağlama geçirmeyeceği bekleyen: şüpheli aralıkta sayılmıştır, onayla ayrılanlara geçer.
export async function onaydaAyrilacak(db: Db, uretimEmriId: number, isEmriId: number): Promise<number> {
  const bekleyenler = await ilkParcaBekleyenSayimlari(db, uretimEmriId, isEmriId);
  let adet = 0;
  for (const makineId of new Set(bekleyenler.flatMap((b) => b.makineId ?? []))) {
    const araliklar = await adimAraliklari(db, isEmriId, makineId);
    adet += topla(bekleyenler.filter((b) => b.makineId === makineId && araliklar.some((a) => araliktaMi(a.aralik, b.zaman))));
  }
  return Math.max(0, adet);
}

export const kaydiActiMi = (db: Db, hataliKaydiId: number): Promise<boolean> => sorgular.kaydiActiMi(db, hataliKaydiId);

// İlk parça onayı bekleyen sayımı sağlama geçirir; şüpheli aralığa düşeni bu, aynı işlemde ayırmaya alır. Hatası onayı düşürür: parça sorgusuz
// açık kalmasın. Emri onay kilitlemiştir.
export async function ilkParcaOnayiniAyir(db: Db, o: KaliteKarariOlayi): Promise<{ uyari: string | null }> {
  if (o.karar !== 'onay' || o.isEmriId === null) return { uyari: null };
  let yolda = 0;
  for (const a of await sorgular.adiminAyirmalari(db, o.isEmriId)) {
    if (a.makineId === null) continue;
    const d = await ayir(db, { tetik: a, isEmriId: o.isEmriId, makineId: a.makineId }, a.id, o.kisiId);
    // Yeni ayrılan da ayrılamayan da yoksa son denemenin söylediği geçerlidir.
    if (d.ayrilan > 0 || d.kalan.length > 0) await sorgular.denemeEkle(db, a.id, o.kisiId, d);
    yolda += topla(d.kalan.filter((k) => k.yer === 'yolda'));
  }
  // Onay yoldaki parçayı da serbest bırakır; sınır dışı ölçüm aralığındaki yolda ayrılamaz, onu durduracak olan kararı verendir.
  return { uyari: yolda === 0 ? null : `Sınır dışı ölçüm aralığındaki ${String(yolda)} parça yolda olduğu için ayrılamadı ve serbest; teslim alınınca kontrol edin.` };
}

async function listeSatirlari(db: Db, satirlar: readonly sorgular.AyirmaSatiri[], aciklar: ReadonlyMap<number, { adet: number; sonradan: number }>): Promise<KmAyirma[]> {
  if (satirlar.length === 0) return [];
  const emirler = await uretimEmriOzetleri(db, [...new Set(satirlar.map((a) => a.uretimEmriId))]);
  const parcalar = await malzemeOzetleri(db, [...new Set([...emirler.values()].flatMap((e) => e.malzemeNo ?? []))]);
  const adimlar = await isEmriOzetleri(db, satirlar.flatMap((a) => a.isEmriId ?? []));
  const makineAdi = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((a) => a.kisiId))]);
  return satirlar.map((a) => {
    const emir = emirler.get(a.uretimEmriId);
    const acik = aciklar.get(a.id)?.adet ?? 0;
    return {
      id: a.id, uretimEmriId: a.uretimEmriId, emirNo: emir?.emirNo ?? '', parcaNo: (emir?.malzemeNo == null ? undefined : parcalar.get(emir.malzemeNo))?.kod ?? '',
      isEmriId: a.isEmriId, opNo: a.isEmriId === null ? null : adimlar.get(a.isEmriId)?.opNo ?? null, makine: a.makineId === null ? null : { id: a.makineId, ad: makineAdi.get(a.makineId) ?? '' },
      balonNo: a.balonNo, nominal: a.nominal, alt: a.alt, ust: a.ust, deger: a.deger, nitel: a.nitel, olcumZamani: a.olcumZamani, kisi: adlar.get(a.kisiId) ?? null, zaman: a.zaman,
      acik, sonradanSayilan: Math.min(acik, aciklar.get(a.id)?.sonradan ?? 0), kalan: a.kapandi ? [] : a.kalan, neden: a.kapandi ? null : a.neden,
    };
  });
}
const acikHaritasi = async (db: Db): Promise<Map<number, { adet: number; sonradan: number }>> => new Map((await acikAyrilanlar(db)).map((a) => [a.ayirmaId, a]));

// Kapanışı tamam emrin sayımı değişmez; kalan parçanın kararı kapanışın gerekçesinde verilmiştir. Emir kapandıktan sonra cevaplanan ölçüm görünür.
export async function ayirmalar(db: Db): Promise<KmAyirmalarCevabi> {
  const aciklar = await acikHaritasi(db);
  const satirlar = await sorgular.isBekleyenler(db, [...aciklar.keys()]);
  const kapanislar = await kapanisSonuclari(db, [...new Set(satirlar.map((a) => a.uretimEmriId))]);
  return { ayirmalar: await listeSatirlari(db, satirlar.filter((a) => a.neden === 'emirKapandi' || kapanislar.get(a.uretimEmriId) == null), aciklar) };
}

export async function yerindekiParca(db: Db, a: sorgular.AyirmaSatiri, satirlar: Awaited<ReturnType<typeof ayrilanSatirlari>>): Promise<AyrilabilirParca> {
  return ayrilabilirParca(db, { uretimEmriId: a.uretimEmriId, isEmriId: a.isEmriId!, kartlar: lotToplamlari(satirlar.map((x) => ({ ...x, gecmis: false }))), enCok: topla(satirlar) }, 'karar_bekliyor');
}

export async function ayirmaAyrintisi(db: Db, id: number): Promise<KmAyirmaAyrintisi> {
  const a = await ayirmaBul(db, id);
  const [ozet] = await listeSatirlari(db, [a], await acikHaritasi(db));
  const satirlar = await ayrilanSatirlari(db, id);
  const etiketler = new Map((await emrinRefakatKartlari(db, a.uretimEmriId, null)).map((k) => [k.id, k.etiket]));
  const parca = satirlar.length === 0 ? null : await yerindekiParca(db, a, satirlar);
  const yerinde = topla(parca?.kartlar ?? []);
  const kararlar = await sorgular.kararlar(db, id);
  const adlar = await kisiAdlari(db, [...new Set(kararlar.map((k) => k.kisiId))]);
  const secimGerekli = a.olcumIsEmriId === null || a.olcumMakineId === null;
  const sayilan = secimGerekli ? await sayilanMakineler(db, a.uretimEmriId) : [];
  const makineAdi = new Map((secimGerekli ? await makineler(db, { pasiflerDahil: true }) : []).map((m) => [m.id, m.ad]));
  return {
    ...ozet!,
    lotlar: lotToplamlari(satirlar.map((x) => ({ ...x, gecmis: false }))).map((l) => ({ ...l, etiket: l.refakatPartisiId === null ? null : etiketler.get(l.refakatPartisiId) ?? null })),
    yerinde, yolda: Math.min(parca?.yolda ?? 0, topla(satirlar) - yerinde),
    hataliYolu: a.isEmriId === null ? 'red' : hataliYolu(await olcumAyirmasiOkumasi(db, a.isEmriId, a.makineId ?? 0, [])),
    hurdaNedenleri: (await hurdaNedenleriniListele(db, { yalnizAktif: true })).map((n) => ({ kod: n.kod, ad: n.ad })),
    kararlar: kararlar.map(({ kisiId, ...k }) => ({ ...k, kisi: adlar.get(kisiId) ?? null })),
    adimlar: secimGerekli ? (await emirAdimlari(db, [a.uretimEmriId])).filter((i) => a.olcumIsEmriId === null || i.isEmriId === a.olcumIsEmriId).map((i) => ({
      isEmriId: i.isEmriId, opNo: i.opNo, ad: i.ad, makineler: sayilan.filter((s) => s.isEmriId === i.isEmriId).map((s) => ({ id: s.makineId, ad: makineAdi.get(s.makineId) ?? '' })),
    })).filter((i) => i.makineler.length > 0) : [],
  };
}

// Bitmiş adımın, ardılı başlamış işin ya da SmartES'in yönettiği emrin parçası kola ayrılamaz; ilk parça reddindeki gibi redde geçer.
export const hataliYolu = (o: { calisiyor: boolean; ardiliBasladi: boolean; smartesYonetiyor: boolean }): 'hatali' | 'red' =>
  (o.calisiyor && !o.ardiliBasladi && !o.smartesYonetiyor ? 'hatali' : 'red');
