import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { HucreTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { UretimGirisiKontrolGirdisi, UretimGirisiSecimi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { firmaOzetleri, type DefterEki } from '../musteri-tedarikci/disari.ts';
import { elleZamanlari } from './elle-hareket-kurallar.ts';
import { fasonGidisDuzelt } from './fason-gidis-duzelt.ts';
import { fasonSiparisleri } from './fason-siparis.ts';
import { fasonBaglami, fasonGidisiKaydet, fasonTamamla, gidisFirmasiniYaz, islemDenetle, oncekiAdim } from './is-emri-servis.ts';
import { canliGidisler, fasonAcigi, fasonGidisAsimi } from './kurallar.ts';
import * as s from './sorgular.ts';
import {
  donusErken, FASON_KAPATMA_YETKISI, firmaYazilir, firmadaYetmez, gidenBulunamadi, gidenEnAz, gidenSiniri, gidisAzalisi, gundeFirmada, kalitedeBekler, kontrolEklenir, TOPLAM_DONUS_KALICI,
  firmayaGecer, TOPLAM_FIRMA_SEC, TOPLAM_FIRMASIZ, TOPLAM_SEVKIYAT, TOPLAM_YALNIZ_HASARLI,
} from './toplam-kurallar.ts';

// 4770 D3: fason operasyonunun giden ve dönen toplamı. Gidiş ve azaltması bugünkü fason yollarından, dönüş mal kabulden yazılır; mal kabul
// stoğundur, çağıran verir. Yetkiyi yazan yol kendisi sorar.
type MalzemeCevaplari = UretimGirisiKontrolGirdisi['operasyonlar'][number]['malzemeler'];
export interface FasonDonusu { emirId: number; isEmriId: number; opNo: number; saglam: number; hasarli: number; an: string; siparisSatirId: number | null; malzemeler: MalzemeCevaplari }
export interface FasonBaglari {
  // Dönüşü mal kabulle yazar; kişiye söylenecekleri döner.
  donusYaz: (g: FasonDonusu) => Promise<string[]>;
  // Gideni azalan parçanın döndüğü yerin adı.
  donulenYer: (g: { oncekiIsEmriId: number | null; hedefKonumId: number | null }) => Promise<string>;
  // Fason işaretlenen firmanın işlem izine yazılan farkı.
  denetimEki: DefterEki;
}
// firmasiz: kişi firmayı bilerek boş geçti.
export interface FasonDegisimi { emirId: number; isEmriId: number; opNo: number; fark: Record<HucreTuru, number>; siparisSatirId: number | null; malzemeler: MalzemeCevaplari; hedefKonumId: number | null; firma: { firmaId: number; fasonIsaretle: boolean } | null; firmasiz: boolean }
export interface DusulenGidis { kisiId: number; zaman: string; eski: number; yeni: number }

export async function gideniAzalt(db: Db, kullanici: Kullanici, d: FasonDegisimi, neden: string, bag: FasonBaglari): Promise<{ dusulen: DusulenGidis[]; uyarilar: string[] }> {
  const azalis = -d.fark.giden;
  const { durum, oncekiIsEmriId } = await fasonBaglami(db, d.emirId, d.isEmriId);
  const acik = Math.max(0, fasonAcigi(durum));
  if (azalis > acik) throw cakisma(gidenEnAz(acik, durum.gonderilen - acik));
  const gidisler = canliGidisler(await s.fasonHareketleriGetir(db, [d.isEmriId])).sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman) || b.id - a.id);
  const netler = [];
  for (const h of gidisler) netler.push({ hareketId: h.id, net: (await s.gidisNetAdedi(db, h.id)) ?? 0 });
  const [dusulen, uyarilar]: [DusulenGidis[], string[]] = [[], []];
  for (const y of gidisAzalisi(netler, azalis)) {
    const h = gidisler.find((x) => x.id === y.hareketId)!;
    const r = await fasonGidisDuzelt(db, kullanici, d.emirId, d.isEmriId, y.hareketId, { dogruAdet: y.yeni, hedefKonumId: d.hedefKonumId, gerekce: neden });
    dusulen.push({ kisiId: h.kisiId, zaman: h.zaman, eski: y.eski, yeni: y.yeni });
    uyarilar.push(...r.uyarilar);
  }
  // İlk operasyonun malzemesi geldiği yerlere döner; neresi olduğunu düzeltmenin kendisi söyler (5464).
  if (oncekiIsEmriId === null && d.hedefKonumId === null) return { dusulen, uyarilar };
  return { dusulen, uyarilar: [`${String(azalis)} parça ${await bag.donulenYer({ oncekiIsEmriId, hedefKonumId: d.hedefKonumId })} konumuna döner.`, ...uyarilar] };
}

// Önce gidiş, sonra dönüş; parçanın hepsi dönmüşse ve kararı kalite vermiyorsa operasyon da kapanır, sonraki operasyon aynı kayıtta yazılabilir.
// kapansin false: dönen yazılır, kapanışa çağıran karar verir. acikKaldi: kapanışın reddi.
export async function fasonArtir(
  db: Db, kullanici: Kullanici, d: FasonDegisimi, tarih: string | null, bag: FasonBaglari, kapansin: boolean,
): Promise<{ uyarilar: string[]; acikKaldi: string | null }> {
  const { giden, saglam, hurda } = d.fark;
  const uyarilar: string[] = [];
  const an = await kayitAni(db, tarih);
  const donusVar = saglam > 0 || hurda > 0;
  uyarilar.push(...await gidisFirmasi(db, kullanici, d, bag));
  if (giden > 0) uyarilar.push(...await gonder(db, kullanici, d, an, donusVar || tarih !== null));
  if (!donusVar) return { uyarilar, acikKaldi: null };
  if (saglam <= 0) throw cakisma(TOPLAM_YALNIZ_HASARLI);
  const once = await fasonBaglami(db, d.emirId, d.isEmriId);
  const firmada = Math.max(0, fasonAcigi(once.durum));
  if (saglam + Math.max(0, hurda) > firmada) throw cakisma(firmadaYetmez(firmada));
  const hareketler = (await s.fasonHareketleriGetir(db, [d.isEmriId])).map((h) => ({ gun: tesisGunu(Date.parse(h.zaman)), giren: h.yon === 'gidis' ? h.adet : -(h.adet + (h.hurdaAdet ?? 0)) }));
  const yazilabilir = gundeFirmada(hareketler, tesisGunu(Date.parse(an)));
  if (saglam + Math.max(0, hurda) > yazilabilir) throw dogrulama(donusErken(yazilabilir), 'tarih');
  uyarilar.push(...await bag.donusYaz({ emirId: d.emirId, isEmriId: d.isEmriId, opNo: d.opNo, saglam, hasarli: Math.max(0, hurda), an, siparisSatirId: d.siparisSatirId, malzemeler: d.malzemeler }));
  uyarilar.push(TOPLAM_DONUS_KALICI);
  if (once.yol.malKabul !== 'adet-hasar') return { uyarilar: [...uyarilar, kalitedeBekler(d.opNo)], acikKaldi: null };
  return { uyarilar, acikKaldi: kapansin && saglam + Math.max(0, hurda) === firmada ? await kapat(db, kullanici, d) : null };
}

async function kayitAni(db: Db, tarih: string | null): Promise<string> {
  const simdi = await s.anAl(db);
  if (tarih === null) return simdi;
  const z = elleZamanlari(Date.parse(simdi), null, tarih);
  if ('ileti' in z) throw dogrulama(z.ileti, 'tarih');
  return new Date(z.sayim).toISOString();
}

// Firması seçilmemiş adımın gidişinde ve dönüşünde pencere firmayı sorar: seçilen firma aynı işlemde adıma yazılır, kişi "belli değil" dediyse
// adım firmasız kalır. Adımın firması bu arada seçildiyse aynı firma geçer, farklısını yazan yol reddeder; "belli değil" seçilmiş firmayı bozmaz.
async function gidisFirmasi(db: Db, kullanici: Kullanici, d: FasonDegisimi, bag: FasonBaglari): Promise<string[]> {
  const firmasiz = (await s.isEmriBul(db, d.isEmriId))?.fasonFirmasiz === true;
  if (d.firma === null) {
    if (!firmasiz || d.firmasiz) return [];
    const sp = (await fasonSiparisleri(db, [d.isEmriId])).get(d.isEmriId);
    const siparis = sp === undefined ? null : { no: sp.siparisNo, firmaId: sp.firmaId, tedarikciAdi: sp.tedarikciAdi };
    throw dogrulama(TOPLAM_FIRMA_SEC, 'firmaId', { secim: { tur: 'firma', isEmriId: d.isEmriId, siparis } satisfies UretimGirisiSecimi });
  }
  const once = (await firmaOzetleri(db, [d.firma.firmaId])).get(d.firma.firmaId);
  const disarida = firmasiz ? Math.max(0, fasonAcigi((await fasonBaglami(db, d.emirId, d.isEmriId)).durum)) : 0;
  await gidisFirmasiniYaz(db, kullanici, d.emirId, d.isEmriId, { ...d.firma, ek: bag.denetimEki });
  return firmasiz ? [firmaYazilir(once?.ad ?? '', once?.fason === false), ...(disarida > 0 ? [firmayaGecer(disarida)] : [])] : [];
}

async function gonder(db: Db, kullanici: Kullanici, d: FasonDegisimi, an: string, geriyeDonuk: boolean): Promise<string[]> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.fason']);
  const { durum, hepsi, isEmri } = await fasonBaglami(db, d.emirId, d.isEmriId);
  if (fasonGidisAsimi(durum, d.fark.giden) > 0) {
    const onceki = oncekiAdim(hepsi, isEmri)?.opNo;
    throw cakisma(gidenSiniri(durum.gonderilebilir - durum.gonderilen), onceki === undefined ? undefined : { artmasiGerekenOp: onceki });
  }
  const { tasinamayan, uyari } = await fasonGidisiKaydet(db, kisiId, d.emirId, d.isEmriId, d.fark.giden, null, undefined, undefined, { an, geriyeDonuk, firmasiz: d.firmasiz });
  if ((tasinamayan ?? 0) > 0) throw cakisma(gidenBulunamadi(tasinamayan!));
  const eklenen = (await s.isEmirleriGetir(db, [d.emirId])).filter((a) => !hepsi.some((x) => x.id === a.id));
  return [...(uyari === undefined ? [] : [uyari]), ...eklenen.map((a) => kontrolEklenir(a.opNo, a.ad)), ...(isEmri.fasonFirmasiz ? [TOPLAM_FIRMASIZ] : geriyeDonuk ? [] : [TOPLAM_SEVKIYAT])];
}

// Kapanışın reddi dönüşü düşürmez: parça geldi, operasyon açık kalır ve nedeni yazar.
async function kapat(db: Db, kullanici: Kullanici, d: FasonDegisimi): Promise<string | null> {
  if (!islemVarMi(kullanici, 'uretim-emirleri.fason')) return FASON_KAPATMA_YETKISI;
  const r = await kayitNoktasi(db, () => fasonTamamla(db, kullanici, d.emirId, d.isEmriId));
  return r.tamam ? null : r.hata.message;
}
