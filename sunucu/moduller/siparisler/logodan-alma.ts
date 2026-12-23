import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { LogodanSiparisVerisi, SiparisAyrintisi, TeklifAyrintisi, TeklifEkleVerisi } from '#paylasilan/sozlesme/siparisler.ts';
import { kalemEklemeReddi } from './kurallar.ts';
import { durumDegistir, type EklenecekKalem, siparisAyrintisi, siparisEkle, siparisKalemEkle, siparisKilitliAyrinti } from './servis.ts';
import { surumVer, teklifEkle } from './teklif-servis.ts';
import * as sorgular from './sorgular.ts';

// 4174: Logo'da açılmış satış siparişini CORE'a alma (Logo modülü çağırır; yetki onun ucunda, transaction çağıranın). Alan sipariş onaylama
// yetkisindeyse sipariş onaylı açılır (madde 3 a), değilse taslak açılır ve onay bekler (onay yetkisi kartı b). Logo sırasına "gönderildi, Logo'dan alındı" yazılır: teklifsizdir, Logo işi onu hiç seçmez, CORE Logo'ya bir şey göndermez.
// Satır sırası gövdedeki sırayla aynıdır; satirKayitNolari[i] Logo'daki satırın kaydıdır (sıranın satır refleri).
export const LOGODAN_ALINMIS = 'Bu Logo kaydı CORE\'a daha önce alınmış.';
// 4428: Logo kaydının firma ve dönemi (teklifte dönem yok); tekillik bunlarla. Bilinmiyorsa null (eski satırlar gibi).
export type LogoYeri = { firma: number; donem: number | null } | null;

export async function logodanSiparisAc(
  db: Db, kullanici: Kullanici,
  g: {
    siparis: LogodanSiparisVerisi; ayrilanNo?: string | undefined; logoKayitNo: string; logoYeri?: LogoYeri; satirKayitNolari: readonly number[]; onayla: boolean; projeKodu?: string; projeId?: number;
  },
): Promise<{ siparis: SiparisAyrintisi; siraId: number }> {
  // Taslak açılan sipariş bugünkü gibi "onay bekleyen sipariş" bildirimini gönderir; onaylı açılanda bildirim yok.
  const acilan = await siparisEkle(db, kullanici, { ...g.siparis, ayrilanNo: g.ayrilanNo, logodan: true }, true, null, g.onayla);
  const refler = Object.fromEntries(acilan.satirlar.map((s, i) => [String(s.id), String(g.satirKayitNolari[i])]));
  const sira = await kisitKorumali({ siparisler_logo_gonderim_alinan_kayit: LOGODAN_ALINMIS }, () => sorgular.logodanAlinanSiraYaz(db, acilan.id, g.logoKayitNo, refler, g.logoYeri ?? null));
  if (sira === null) throw cakisma(LOGODAN_ALINMIS);
  if (!g.onayla) return { siparis: acilan, siraId: sira.id };
  const onay = { surum: acilan.surum, ...(g.projeKodu === undefined ? {} : { projeKodu: g.projeKodu }), ...(g.projeId === undefined ? {} : { projeId: g.projeId }) };
  const siparis = await durumDegistir(db, kullanici, acilan.id, 'onayla', onay);
  return { siparis, siraId: sira.id };
}

// 4763: Logo'dan alınmış siparişin satır ekleme bilgisi: tuttuğu tek KDV oranı ve para birimi.
export interface LogodanAlinanSiparis { siparisId: number; siparisNo: string; kdvOrani: string; paraBirimi: string }
export async function logodanAlinanSiparis(db: Db, siparisId: number): Promise<LogodanAlinanSiparis> {
  const s = await siparisAyrintisi(db, siparisId);
  return { siparisId: s.id, siparisNo: s.no, kdvOrani: s.kdvOrani, paraBirimi: s.paraBirimi };
}

export const LOGODAN_SATIR_ILETILERI = {
  onayBekler: 'Sipariş onaylı; "Siparişe ekle" ile eklenir.',
  elleFarkli: (kod: string, core: string, logo: string) => `Malzeme ${kod} siparişe elle eklenmiş, miktarı farklı (CORE ${core}, Logo ${logo}); eşitlenince satır tamamlanır.`,
  fiyatYok: (kod: string) => `Malzeme ${kod}: Logo'da fiyatı yok; onaylı siparişe fiyatsız satır eklenmez.`,
  gerekce: 'Logo\'daki eksik satır tamamlandı.',
} as const;
export interface LogoSiparisSatiri { logoKayitNo: number; kod: string; kalem: EklenecekKalem }
type BekleyenSatir = { logoKayitNo: number; sonuc: 'bekliyor'; neden: string; fiyatsiz?: boolean };
export type LogoSatirSonucu = { logoKayitNo: number; sonuc: 'eklendi' | 'bagli' } | BekleyenSatir;

// 4763 (Risk K1): eksiği giderilen Logo satırları açılmış siparişe eklenir. Önce sipariş, sonra bağ satırı kilitlenir; bağlı satır ikinci kez
// eklenmez. Kişi aynı malzemeyi siparişe elle eklediyse miktarı aynı olan kalem satıra bağlanır, ikinci kalem açılmaz. Onaylı siparişe yalnız
// `onayliya` ile (onay yetkisini ucu denetler) eklenir; fiyatsız satır bekler, ötekileri durdurmaz. bagli: işlem sonunda siparişte olan Logo satırları. logoMalzemeleri: belgenin her Logo satırının CORE kartı.
export async function logodanSatirEkle(
  db: Db, kullanici: Kullanici, siparisId: number, satirlar: readonly LogoSiparisSatiri[], logoMalzemeleri: ReadonlyMap<number, number>, onayliya: boolean,
): Promise<{ bagli: ReadonlySet<number>; sonuclar: LogoSatirSonucu[] }> {
  const siparis = await siparisKilitliAyrinti(db, siparisId);
  const bag = await sorgular.logodanAlinanBaglar(db, siparisId);
  if (bag === null) throw cakisma('Sipariş Logo\'dan alınmamış; Logo satırı eklenmez.');
  const bagli = new Set(Object.values(bag.satir_refleri));
  const kapali = kalemEklemeReddi(siparis.durum, siparis.arsiv != null);
  // Logo'dan gelmemiş kalemler: malzemesi bağlı bir Logo satırında olmayanlar.
  const logodanGelen = new Set([...logoMalzemeleri].flatMap(([ref, no]) => (bagli.has(String(ref)) ? [no] : [])));
  const elle = siparis.satirlar.filter((k) => !logodanGelen.has(k.malzemeNo));
  const refler: Record<string, string> = {};
  const eklenecek: LogoSiparisSatiri[] = [];
  const sonuclar = satirlar.map((x): LogoSatirSonucu => {
    if (bagli.has(String(x.logoKayitNo))) return { logoKayitNo: x.logoKayitNo, sonuc: 'bagli' };
    const elleKalemler = elle.filter((k) => k.malzemeNo === x.kalem.malzemeNo && refler[String(k.id)] === undefined);
    const ayni = elleKalemler.find((k) => Number(k.miktar) === Number(x.kalem.miktar));
    if (ayni !== undefined) {
      refler[String(ayni.id)] = String(x.logoKayitNo);
      return { logoKayitNo: x.logoKayitNo, sonuc: 'bagli' };
    }
    const bekliyor = (neden: string): BekleyenSatir => ({ logoKayitNo: x.logoKayitNo, sonuc: 'bekliyor', neden });
    if (kapali !== null) return bekliyor(kapali);
    if (elleKalemler[0] !== undefined) return bekliyor(LOGODAN_SATIR_ILETILERI.elleFarkli(x.kod, elleKalemler[0].miktar, x.kalem.miktar));
    if (siparis.durum === 'onayli' && x.kalem.birimFiyat === null) return { ...bekliyor(LOGODAN_SATIR_ILETILERI.fiyatYok(x.kod)), fiyatsiz: true };
    if (siparis.durum === 'onayli' && !onayliya) return bekliyor(LOGODAN_SATIR_ILETILERI.onayBekler);
    eklenecek.push(x);
    return { logoKayitNo: x.logoKayitNo, sonuc: 'eklendi' };
  });
  if (eklenecek.length > 0) {
    const idler = await siparisKalemEkle(db, kullanici, siparisId, eklenecek.map((x) => x.kalem), LOGODAN_SATIR_ILETILERI.gerekce);
    idler.forEach((id, i) => { refler[String(id)] = String(eklenecek[i]!.logoKayitNo); });
  }
  if (Object.keys(refler).length > 0) await sorgular.logodanAlinanBagEkle(db, bag.id, refler);
  return { bagli: new Set([...bagli, ...Object.values(refler)].map(Number)), sonuclar };
}

// Önizleme: aynı firmada aynı müşteri sipariş no'lu CORE siparişi (siparisler_siparis_musteri_no_tekil açılışı reddederdi).
export function musteriNoluSiparisler(db: Db, ciftler: readonly { firmaId: number; musteriSiparisNo: string }[]): Promise<{ id: number; no: string; firmaId: number; musteriSiparisNo: string }[]> {
  if (ciftler.length === 0) return Promise.resolve([]);
  return sorgular.musteriNoluSiparisler(db, ciftler.map((c) => c.firmaId), ciftler.map((c) => c.musteriSiparisNo));
}

// 4422 D4: Logo'da açılmış satış teklifini CORE'a alma (Logo modülünün otomatik alma işi çağırır; transaction ve yetki onundur). Teklif açılır,
// Logo'daki fiyatlarla tek sürüm verilir ("verildi"); o sürümün Logo sırası "gönderildi, Logo'dan alındı" olur, CORE onu Logo'ya göndermez.
// Fiyatlar satır sırasıyla (talep satırıyla aynı sıra); satirKayitNolari[i] Logo'daki satırın kaydıdır.
export async function logodanTeklifAc(
  db: Db, kullanici: Kullanici,
  g: {
    teklif: TeklifEkleVerisi; birimFiyatlar: readonly string[]; kdvOrani: string | null; gecerlilik: string | null; aciklama: string | null;
    logoKayitNo: string; logoYeri?: LogoYeri; satirKayitNolari: readonly number[];
  },
): Promise<{ teklif: TeklifAyrintisi; siraId: number }> {
  const acilan = await teklifEkle(db, kullanici, g.teklif);
  const fiyatlar = acilan.satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: g.birimFiyatlar[i] ?? '0' }));
  const teklif = await surumVer(db, kullanici, acilan.id, {
    surum: acilan.surum, fiyatlar, iskontoOrani: '0', kdvOrani: g.kdvOrani, teslimGun: null, odemeKosulu: null, gecerlilik: g.gecerlilik,
    aciklama: g.aciklama, terminTarihi: null, planTaslagi: null,
  });
  const surumNo = teklif.sonSurumNo ?? 1;
  const refler = Object.fromEntries(acilan.satirlar.map((s, i) => [String(s.id), String(g.satirKayitNolari[i])]));
  const sira = await kisitKorumali({ siparisler_logo_gonderim_alinan_kayit: LOGODAN_ALINMIS },
    () => sorgular.logodanAlinanTeklifSirasiYaz(db, acilan.id, surumNo, g.logoKayitNo, refler, g.logoYeri ?? null));
  if (sira === null) throw cakisma(LOGODAN_ALINMIS);
  return { teklif, siraId: sira.id };
}
