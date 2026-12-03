import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SiparisAyrintisi, SiparisEkleVerisi } from '#paylasilan/sozlesme/siparisler.ts';
import { durumDegistir, siparisEkle } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4174: Logo'da açılmış satış siparişini CORE'a alma (Logo modülü çağırır; yetki onun ucunda, transaction çağıranın). Alan sipariş onaylama
// yetkisindeyse sipariş onaylı açılır (madde 3 a), değilse taslak açılır ve onay bekler (onay yetkisi kartı b). Logo sırasına "gönderildi, Logo'dan alındı" yazılır: teklifsizdir, Logo işi onu hiç seçmez, CORE Logo'ya bir şey göndermez.
// Satır sırası gövdedeki sırayla aynıdır; satirKayitNolari[i] Logo'daki satırın kaydıdır (sıranın satır refleri).
export const LOGODAN_ALINMIS = 'Bu Logo kaydı CORE\'a daha önce alınmış.';

export async function logodanSiparisAc(
  db: Db, kullanici: Kullanici,
  g: { siparis: SiparisEkleVerisi; logoKayitNo: string; satirKayitNolari: readonly number[]; onayla: boolean; projeKodu?: string; projeId?: number },
): Promise<{ siparis: SiparisAyrintisi; siraId: number }> {
  // Taslak açılan sipariş bugünkü gibi "onay bekleyen sipariş" bildirimini gönderir; onaylı açılanda bildirim yok.
  const acilan = await siparisEkle(db, kullanici, g.siparis, true, null, g.onayla);
  const refler = Object.fromEntries(acilan.satirlar.map((s, i) => [String(s.id), String(g.satirKayitNolari[i])]));
  const sira = await kisitKorumali({ siparisler_logo_gonderim_alinan_kayit: LOGODAN_ALINMIS }, () => sorgular.logodanAlinanSiraYaz(db, acilan.id, g.logoKayitNo, refler));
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
