// 4819: satış kaleminin takvim satırını (takvimsizde kalemi) aşan sevk yazılmadan önce sorulur. Denetim yazımdan sonra aynı işlemde koşar:
// onaysız fazlada ret bütün komutu geri alır, onaylıda kimin neyi onayladığı kaydolur. Kural kurallar.ts artanFazlalar'dadır; burada yalnız
// bağlar okunur. Emirsiz ve satırsız kalem kuralın dışındadır.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, onayGerekli } from '#cekirdek/hata.ts';
import type { FazlaSevkOnayi, FazlaSevkSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { iadeEkli, satirIadeleri, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { siparisSatirlarininEmirTakvimleri, uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import { artanFazlalar, fazlaOnayliMi, fazlaSevkIletisi, iptalSiparisReddi } from './kurallar.ts';
import type { ArtanFazla, SayilanSevk } from './kurallar.ts';
import * as sorgu from './sorgular.ts';

export async function emirlerinSatisSatirlari(db: Db, emirIdleri: readonly number[]): Promise<number[]> {
  const sonuc = new Set<number>();
  for (const id of new Set(emirIdleri)) {
    const satirId = (await uretimEmriOzeti(db, id))?.siparisSatiriId ?? null;
    if (satirId !== null) sonuc.add(satirId);
  }
  return [...sonuc];
}
export async function kalemlerinSatisSatirlari(db: Db, kalemIdleri: readonly number[]): Promise<number[]> {
  const kalemler = await sorgu.sevkBaglari(db, kalemIdleri);
  return [
    ...kalemler.flatMap((k) => (k.kaynak === 'siparis' && k.satisSiparisSatiriId !== null ? [k.satisSiparisSatiriId] : [])),
    ...await emirlerinSatisSatirlari(db, kalemler.flatMap((k) => (k.kaynak === 'urun' && k.uretimEmriId !== null ? [k.uretimEmriId] : []))),
  ];
}
// Artan sırada: iki komut aynı satırları ters sırada kilitleyip birbirini beklemesin.
export async function satisSatirlariniKilitle(db: Db, satirIdleri: readonly number[]): Promise<number[]> {
  const sirali = [...new Set(satirIdleri)].sort((a, b) => a - b);
  for (const id of sirali) await sorgu.siparisKalemiKilidi(db, id);
  return sirali;
}
// Kalem kilidinden önce çağrılır: kilit sırası her komutta satış satırı, sonra sevk kalemidir.
export const kalemlerinSatirlariniKilitle = async (db: Db, kalemIdleri: readonly number[]): Promise<number[]> =>
  satisSatirlariniKilitle(db, await kalemlerinSatisSatirlari(db, kalemIdleri));

// Satış satırı başına sevk edilmiş sayılan kalemler, kendi teslim satırlarıyla: ürün kalemi emrinin bağlı olduğu satıra sayılır.
export async function satirlarinSayilanSevkleri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, SayilanSevk[]>> {
  const emirler = await siparisSatirlarininEmirTakvimleri(db, satirIdleri);
  const emirBagi = new Map(emirler.map((e) => [e.emirId, e]));
  const sonuc = new Map<number, SayilanSevk[]>();
  for (const k of await sorgu.sayilanSevkBaglari(db, satirIdleri, emirler.map((e) => e.emirId))) {
    const emir = k.uretimEmriId === null ? undefined : emirBagi.get(k.uretimEmriId);
    const [satirId, takvimId] = k.kaynak === 'siparis' ? [k.satisSiparisSatiriId, k.satisTakvimId] : [emir?.satirId ?? null, emir?.takvimId ?? null];
    if (satirId !== null) sonuc.set(satirId, [...(sonuc.get(satirId) ?? []), { id: k.id, takvimId, adet: Number(k.adet) }]);
  }
  return sonuc;
}

export async function fazlaSevkDenetle(db: Db, kisiId: number, kalemIdleri: readonly number[], gorulen: FazlaSevkOnayi = []): Promise<void> {
  // Satır kilidi toplamdan önce: aynı satırı yazan öteki komut ya bitmiştir ve sayılır, ya bunu bekler.
  const satirIdleri = await kalemlerinSatirlariniKilitle(db, kalemIdleri);
  if (satirIdleri.length === 0) return;
  const satirlar = await siparisSatiriOzetleri(db, satirIdleri);
  // Sipariş iptali aynı satırları kilitler: önce biten iptal burada görülür, sonra gelen iptal çıkışı ya da işi görür.
  const iptal = iptalSiparisReddi(satirlar.values());
  if (iptal !== null) throw cakisma(iptal);
  const sayilan = await satirlarinSayilanSevkleri(db, satirIdleri);
  const iadeler = await satirIadeleri(db, satirIdleri);
  const simdiki = new Set(kalemIdleri);
  const bulunan: { satirId: number; f: ArtanFazla }[] = [];
  for (const satirId of satirIdleri) {
    const satir = satirlar.get(satirId);
    if (satir === undefined) continue;
    const siparisin = { miktar: satir.miktar, takvim: satir.teslimTakvimi };
    bulunan.push(...artanFazlalar(iadeEkli(siparisin, iadeler.get(satirId)), sayilan.get(satirId) ?? [], simdiki, siparisin).map((f) => ({ satirId, f })));
  }
  if (bulunan.length === 0) return;
  const onaylar = await sorgu.fazlaOnaylari(db, satirIdleri);
  const sorulan = bulunan.filter(({ satirId, f }) => !fazlaOnayliMi(f, onaylar.filter((o) => o.satirId === satirId)));
  // Biri bile onaysızsa hepsi birlikte döner: kişi tek pencerede bütün fazlaları görür.
  if (sorulan.some(({ satirId, f }) => !gorulen.some((g) => g.satirId === satirId && g.takvimId === f.takvimId && g.fazla >= f.fazla))) {
    const birimler = await malzemeOzetleri(db, sorulan.map(({ satirId }) => satirlar.get(satirId)!.malzemeNo));
    const fazlaSevk = sorulan.map(({ satirId, f }): FazlaSevkSatiri => {
      const s = satirlar.get(satirId)!, bekleyen = iadeler.get(satirId)?.bekleyen ?? 0;
      return {
        satirId, takvimId: f.takvimId, siparisNo: s.siparisNo, kalemSira: s.sira, teslimSira: f.sira, teslimSayisi: s.teslimTakvimi.length, birim: birimler.get(s.malzemeNo)?.birim ?? null,
        siparis: f.siparis, onceki: f.onceki, simdiki: f.simdiki, satirdaSayilan: f.satirdaSayilan, fazla: f.fazla,
        ...(f.hedef > f.siparis ? { iadeYerine: Math.round((f.hedef - f.siparis) * 10_000) / 10_000 } : {}), ...(bekleyen > 0 ? { bekleyenIade: bekleyen } : {}),
      };
    });
    throw onayGerekli(fazlaSevkIletisi(fazlaSevk), { fazlaSevk });
  }
  // Aynı satırdan birden çok kalem birlikte aşıyorsa onay her birinin ayrıntısında görünür.
  for (const { satirId, f } of sorulan) {
    for (const bekleyenId of f.simdikiler) {
      await sorgu.fazlaOnayiEkle(db, { bekleyenId, satirId, takvimId: f.takvimId, siparis: f.siparis, onceki: f.onceki, simdiki: f.simdiki, fazla: f.fazla, kapsanan: f.sayilanlar, kisiId });
    }
  }
}
