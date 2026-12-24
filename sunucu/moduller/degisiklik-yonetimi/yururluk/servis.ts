import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, onayGerekli, yetkiYok } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { YURURLUK_DEGISEN_SINIRI, YURURLUK_KAYDI_HALI_ADLARI, YURURLUK_UYARI_NEDENI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type {
  CcbGovdesi, YururlukDegiseni, YururlukKabulGovdesi, YururlukKaydiCevabi, YururlukKaydiSatiri, YururlukKayitlariCevabi, YururlukKayitlariSorgusu, YururlukTuru, YururlukUyarisi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { kisiAdlari, kisilerinVerilenIslemleri } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { konununKurulu, kurulBildirimleriAc, kurulBildirimleriniKapat, kurulCevabi, kurulImzala, kurulKisisi, kurulOku } from '../kurul.ts';
import type { KurulBildirimi, KurulKonusu } from '../kurul.ts';
import { kurulGorevleri, type GorevAdimi } from '../kurallar.ts';
import { olayEkle, yayindakiEcoOgesiVarMi } from '../sorgular.ts';
import { ilkHal, KABUL_ISLEMI, kabulEngeli, kabulGorevlisiMi, kayitNo, retHali, revizyonAdi, sorulurMu, yururlukKipi } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { YururlukKaydi } from './sorgular.ts';

/* ---------------- Kapı ---------------- */

// 3908, 4952: rota ve teknik resim sahibi modülde yürürlüğe girerken sorulur; bağı kablolama.ts kurar (bu modül onları ithal ettiğinden).
// Parçanın ilk revizyonu, yayına alınmış değişiklik emrindeki revizyon ve daha önce yürürlükte olmuş revizyona dönüş ayara bakılmadan
// geçer. Gerisinde tür başına ayar söyler: Geçer kaydını tutar, Uyarır kişiye sorar ve dört birimin onayını arkadan ister, Durdurur
// yürürlüğe almaz. Kapı yetkiye bağlı değildir: yayın yetkisinin bir role verilmesi davranışını değiştirmez.
export interface YururlukKapisiGirdisi {
  tur: 'cizim' | 'rota';
  malzemeler: readonly { malzemeId: number; ilk: boolean }[];
  revizyonId: number;
  // Yürürlükten inecek revizyon; bağlamada ve ilk revizyonda yoktur.
  yerineGecilenId: number | null;
  eskiEtiket: string | null;
  etiket: string;
  geriDonus: boolean;
  kisiId: number;
  // Kişi uyarıyı gördü ve sürdürdü.
  emirsizOnay: boolean;
  // Durdurur'da 'hata' 409 verir, 'don' uyarıyı döner: çağıran yürürlük dışındaki işini yazar (rotanın onayı, karttan eklenen taslak).
  dursa: 'hata' | 'don';
  // Kişiye sorulacak ekranı olmayan yol: Uyarır da Durdurur gibi yürürlüğe almaz, uyarıyı döner.
  sorulamaz?: boolean;
  // Yalnız kayıt ya da ayar gerekince hesaplanır. yalnizSure rotada ayarın türünü seçer.
  degisenler: () => Promise<{ yalnizSure: boolean; satirlar: readonly YururlukDegiseni[] }>;
}

async function uyariKur(db: Db, tur: YururlukTuru, kip: 'durdur' | 'uyar', malzemeIdleri: readonly number[], musteriOnayi: YururlukUyarisi['musteriOnayi']): Promise<YururlukUyarisi> {
  const ozetler = await malzemeOzetleri(db, [...malzemeIdleri]);
  return {
    neden: YURURLUK_UYARI_NEDENI, kip, tur, musteriOnayi,
    malzemeler: malzemeIdleri.map((malzemeId) => ({ malzemeId, kod: ozetler.get(malzemeId)?.kod ?? null, ad: ozetler.get(malzemeId)?.ad ?? null })),
  };
}
const parcaAdlari = (u: YururlukUyarisi): string => u.malzemeler.map((m) => m.kod ?? m.ad ?? `No ${String(m.malzemeId)}`).join(', ');

export async function ecoKapisi(db: Db, g: YururlukKapisiGirdisi): Promise<YururlukUyarisi | null> {
  const revizyon = { ogeTuru: g.tur, revizyonId: g.revizyonId, revizyonSurumu: null };
  const malzemeIdleri = [...new Set(g.malzemeler.map((m) => m.malzemeId))];
  const emirsiz: number[] = [];
  for (const m of g.malzemeler) {
    if (!m.ilk && !emirsiz.includes(m.malzemeId) && !(await yayindakiEcoOgesiVarMi(db, { tur: g.tur, malzemeId: m.malzemeId, revizyonId: g.revizyonId }))) emirsiz.push(m.malzemeId);
  }
  const kayitli = await s.kayitliParcalar(db, revizyon, emirsiz);
  const bakilan = g.geriDonus ? [] : emirsiz.filter((id) => !kayitli.includes(id));
  let kayitId: number | null = null;
  if (bakilan.length > 0) {
    const { yalnizSure, satirlar } = await g.degisenler();
    const tur: YururlukTuru = g.tur === 'cizim' ? 'teknik-resim' : yalnizSure ? 'rota-sure' : 'rota-operasyon';
    // Ayar yürürlükle aynı işlemde okunur: uyarı açıkken değişen ayar geçerlidir.
    const kip = yururlukKipi(await sistemAyariOku(db, `degisiklik-yonetimi.yururluk-${tur}`));
    const talepler = await s.musteriOnayiBekleyenTalepler(db, bakilan);
    if (kip === 'durdur') {
      const uyari = await uyariKur(db, tur, 'durdur', bakilan, talepler);
      if (g.dursa === 'don') return uyari;
      throw cakisma(`${parcaAdlari(uyari)}: ${revizyonAdi({ tur, etiket: g.etiket })} yayına alınmış bir değişiklik emrinde yok; yürürlüğe alınmadı. Önce Değişiklik Yönetimi'nde değişiklik emri açıp yayına alın.`, uyari);
    }
    if (sorulurMu(kip, g.emirsizOnay)) {
      const uyari = await uyariKur(db, tur, 'uyar', bakilan, talepler);
      if (g.sorulamaz === true) return uyari;
      throw onayGerekli(`${parcaAdlari(uyari)}: ${revizyonAdi({ tur, etiket: g.etiket })} değişiklik emrinde yok. Sürdürürseniz yürürlüğe girer, dört birimin onayı arkadan toplanır.`, uyari);
    }
    kayitId = await s.kayitEkle(db, {
      tur, eskiEtiket: g.eskiEtiket, etiket: g.etiket, kip, hal: ilkHal(kip), kisiId: g.kisiId, degisenler: satirlar.slice(0, YURURLUK_DEGISEN_SINIRI),
      degisenToplam: satirlar.length, musteriTalepleri: talepler.map((t) => t.id), revizyon, malzemeIdleri: bakilan,
    });
    if (kip === 'uyar') {
      const kayit = await kaydiAl(db, kayitId);
      const konu = kurulKonusu(kayit);
      await kurulBildirimleriAc(db, konu, await kurulBildirimi(db, kayit), await konununKurulu(db, konu));
    }
  }
  for (const malzemeId of emirsiz.filter((id) => g.geriDonus || bakilan.includes(id))) {
    await olayEkle(db, {
      tur: 'kayitsiz_yururluk', ilgili: g.tur === 'rota' ? 'rota' : 'belge-merkezi', kayitNo: revizyonAdi({ tur: g.tur === 'rota' ? 'rota-operasyon' : 'teknik-resim', etiket: g.etiket }),
      alanlar: { malzemeId: String(malzemeId), revizyonId: String(g.revizyonId), ...(kayitId === null ? { neden: 'geri dönüş' } : { kayit: kayitNo(kayitId) }) },
    });
  }
  await s.yururlukteOlaniYaz(db, { ogeTuru: g.tur, girenId: g.revizyonId, inenId: g.yerineGecilenId, malzemeIdleri });
  return null;
}
export type EcoKapisi = typeof ecoKapisi;

// Teknik resim malzemeden kalkınca ya da arşive girince reddedilmiş kaydın işi o parçada biter; geri gelince sürer. Bağı kablolama kurar.
export const cizimYururluguDegisti = (db: Db, g: { revizyonId: number; malzemeIdleri: readonly number[]; yururlukte: boolean }): Promise<void> =>
  s.yururlukteOlaniYaz(db, { ogeTuru: 'cizim', girenId: g.yururlukte ? g.revizyonId : null, inenId: g.yururlukte ? null : g.revizyonId, malzemeIdleri: g.malzemeIdleri });

/* ---------------- Kayıt ---------------- */

async function kaydiAl(db: Db, id: number, kilitle = false): Promise<YururlukKaydi> {
  const k = kilitle ? await s.kayitKilitle(db, id) : await s.kayitGetir(db, id);
  if (k === null) throw bulunamadi('Yürürlük kaydı bulunamadı.');
  return k;
}

const kurulKonusu = (k: YururlukKaydi): KurulKonusu => ({ tur: 'yururluk', id: k.id, acanKisiId: k.alanKisiId, acik: k.hal === 'bekliyor' });

// Reddedilen kaydın işi yalnız revizyonun hâlâ yürürlükte olduğu parçalardadır.
async function kayitBasligi(db: Db, k: YururlukKaydi): Promise<string> {
  const idler = k.hal === 'reddedildi' ? k.yururluktekiler : k.malzemeIdleri;
  const ozetler = await malzemeOzetleri(db, idler);
  return `${idler.map((id) => ozetler.get(id)?.kod ?? `No ${String(id)}`).join(', ')}: ${revizyonAdi(k)}`;
}
const kurulBildirimi = async (db: Db, k: YururlukKaydi): Promise<KurulBildirimi> =>
  ({ kayitNo: kayitNo(k.id), baslik: `${await kayitBasligi(db, k)} değişiklik emri olmadan yürürlüğe girdi`, yol: `/degisiklik-yonetimi/degisiklikler/emirsiz/${String(k.id)}` });

async function satirCevirici(db: Db, kayitlar: readonly YururlukKaydi[]): Promise<(k: YururlukKaydi) => YururlukKaydiSatiri> {
  const adlar = await kisiAdlari(db, kayitlar.map((k) => k.alanKisiId));
  const ozetler = await malzemeOzetleri(db, [...new Set(kayitlar.flatMap((k) => k.malzemeIdleri))]);
  return (k) => ({
    id: k.id, tur: k.tur, hal: k.hal, kip: k.kip, eskiRevizyon: k.eskiEtiket, revizyon: k.etiket,
    malzemeler: k.malzemeIdleri.map((malzemeId) => ({ malzemeId, kod: ozetler.get(malzemeId)?.kod ?? null, ad: ozetler.get(malzemeId)?.ad ?? null, yururlukte: k.yururluktekiler.includes(malzemeId) })),
    alan: { kisiId: k.alanKisiId, kisiAdi: adlar.get(k.alanKisiId) ?? null, zaman: k.zaman },
    onaySayisi: k.onaySayisi, musteriOnayi: k.musteriOnayi,
  });
}

export async function yururlukKayitlari(db: Db, q: YururlukKayitlariSorgusu): Promise<YururlukKayitlariCevabi> {
  const { toplam, acikSayisi, enEskiAcik } = await s.kayitSayilari(db);
  const liste = await sayfaliListe(q, { say: () => Promise.resolve(toplam), satirlar: (dilim) => s.kayitListesi(db, dilim) });
  return { ...liste, satirlar: liste.satirlar.map(await satirCevirici(db, liste.satirlar)), acikSayisi, enEskiAcik };
}

export async function yururlukKaydi(db: Db, kullanici: Kullanici, id: number): Promise<YururlukKaydiCevabi> {
  const k = await kaydiAl(db, id);
  const i = await s.kayitIcerigi(db, id);
  const kabulAdi = i.kabulEdenKisiId === null ? null : (await kisiAdlari(db, [i.kabulEdenKisiId])).get(i.kabulEdenKisiId) ?? null;
  const kabulYetkisi = islemVarMi(kullanici, KABUL_ISLEMI);
  const engel = kabulEngeli(k, kullanici.id);
  return {
    ...(await satirCevirici(db, [k]))(k),
    degisenler: { toplam: i.degisenToplam, satirlar: i.degisenler },
    kurul: k.kip === 'uyar' ? await kurulCevabi(db, kurulKonusu(k), kullanici) : null,
    emir: i.emirId === null || i.emirNo === null ? null : { id: i.emirId, no: i.emirNo },
    kabul: i.kabulEdenKisiId === null || i.kabulZamani === null || i.kabulGerekcesi === null ? null
      : { kisiId: i.kabulEdenKisiId, kisiAdi: kabulAdi, zaman: i.kabulZamani, gerekce: i.kabulGerekcesi },
    kabulEdebilir: kabulYetkisi && engel === null, kabulEngeli: kabulYetkisi && engel?.tur === 'yetki' ? engel.ileti : null,
  };
}

// Kurul talepteki kurallarla imzalar; sonuç revizyonun yürürlüğünü değiştirmez.
export async function yururlukImzasi(db: Db, kullanici: Kullanici, id: number, g: CcbGovdesi): Promise<YururlukKaydiCevabi> {
  const k = await kaydiAl(db, id, true);
  if (k.hal !== 'bekliyor') throw cakisma(`Kayıt kurul imzasına açık değil: ${YURURLUK_KAYDI_HALI_ADLARI[k.hal].toLocaleLowerCase('tr')}.`);
  const { sonuc } = await kurulImzala(db, kullanici, kurulKonusu(k), await kurulBildirimi(db, k), g);
  if (sonuc === 'ret') await s.halYaz(db, id, retHali(k.yururluktekiler.length));
  if (sonuc === 'onay') await s.halYaz(db, id, 'onaylandi');
  return yururlukKaydi(db, kullanici, id);
}

export async function yururlukKabulu(db: Db, kullanici: Kullanici, id: number, g: YururlukKabulGovdesi): Promise<YururlukKaydiCevabi> {
  const engel = kabulEngeli(await kaydiAl(db, id, true), kullanici.id);
  if (engel !== null) throw engel.tur === 'cakisma' ? cakisma(engel.ileti) : yetkiYok(engel.ileti);
  await s.kabulYaz(db, id, { kisiId: kullanici.id, gerekce: g.gerekce });
  return yururlukKaydi(db, kullanici, id);
}

// Emir yayına alınınca revizyonları emirle onaylanmış olur; bekleyen birim görevleri kapanır.
export async function emirYayinlandi(db: Db, emirId: number): Promise<void> {
  for (const id of await s.emirleKapat(db, emirId)) await kurulBildirimleriniKapat(db, { tur: 'yururluk', id });
}

/* ---------------- Görevler ve emir satırı ---------------- */

export interface YururlukGorevi extends GorevAdimi { id: number; no: string; baslik: string; sonAdim: string; benim: boolean }
export async function yururlukGorevleri(db: Db, kullanici: Kullanici): Promise<YururlukGorevi[]> {
  const kayitlar = await s.acikKayitlar(db);
  if (kayitlar.length === 0) return [];
  const kisi = await kurulKisisi(db, kullanici);
  const kurullar = await kurulOku(db, kayitlar.map(kurulKonusu).filter((k) => k.acik));
  const yetkiler = kayitlar.some((k) => k.hal === 'reddedildi') ? await kisilerinVerilenIslemleri(db) : new Map<number, readonly string[]>();
  const gorevler: YururlukGorevi[] = [];
  for (const k of kayitlar) {
    const ortak = { id: k.id, no: kayitNo(k.id), baslik: await kayitBasligi(db, k), sonAdim: k.retZamani ?? k.zaman };
    if (k.hal === 'bekliyor') gorevler.push(...kurulGorevleri(kurullar.get(k.id) ?? [], kisi, k.alanKisiId).map((g) => ({ ...ortak, ...g })));
    else gorevler.push({ ...ortak, adim: 'Reddedilen revizyonu düzelt ya da gerekçeyle kabul et', islem: KABUL_ISLEMI, benim: kabulGorevlisiMi(k, kisi, yetkiler) });
  }
  return gorevler;
}

// Üretim emrinin bilgi satırı; bağı kablolama kurar. Yetki denetlemez.
export const musteriOnayiBekleyenRevizyonlar = async (db: Db, malzemeId: number): Promise<{ talepNo: string; ad: string }[]> =>
  (await s.musteriOnayiBekleyenRevizyonlar(db, malzemeId)).map((r) => ({ talepNo: r.talepNo, ad: revizyonAdi(r) }));

