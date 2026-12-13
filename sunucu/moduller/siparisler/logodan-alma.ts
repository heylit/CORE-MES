import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SiparisAyrintisi, SiparisEkleVerisi, TeklifAyrintisi, TeklifEkleVerisi } from '#paylasilan/sozlesme/siparisler.ts';
import { durumDegistir, siparisEkle } from './servis.ts';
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
    siparis: SiparisEkleVerisi; logoKayitNo: string; logoYeri?: LogoYeri; satirKayitNolari: readonly number[]; onayla: boolean; projeKodu?: string; projeId?: number;
  },
): Promise<{ siparis: SiparisAyrintisi; siraId: number }> {
  // Taslak açılan sipariş bugünkü gibi "onay bekleyen sipariş" bildirimini gönderir; onaylı açılanda bildirim yok.
  const acilan = await siparisEkle(db, kullanici, g.siparis, true, null, g.onayla);
  const refler = Object.fromEntries(acilan.satirlar.map((s, i) => [String(s.id), String(g.satirKayitNolari[i])]));
  const sira = await kisitKorumali({ siparisler_logo_gonderim_alinan_kayit: LOGODAN_ALINMIS }, () => sorgular.logodanAlinanSiraYaz(db, acilan.id, g.logoKayitNo, refler, g.logoYeri ?? null));
  if (sira === null) throw cakisma(LOGODAN_ALINMIS);
  if (!g.onayla) return { siparis: acilan, siraId: sira.id };
  const onay = { surum: acilan.surum, ...(g.projeKodu === undefined ? {} : { projeKodu: g.projeKodu }), ...(g.projeId === undefined ? {} : { projeId: g.projeId }) };
  const siparis = await durumDegistir(db, kullanici, acilan.id, 'onayla', onay);
  return { siparis, siraId: sira.id };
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
