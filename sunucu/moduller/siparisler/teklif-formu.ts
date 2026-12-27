import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  FormTuru, SiparisFormuMetniCevabi, TeklifFormuCevabi, TeklifFormuMetni, TeklifFormuKurumu, TeklifFormuSablonKaydetVerisi, TeklifFormuSorgusu, TeklifFormuVerisiCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaOzeti } from '../musteri-tedarikci/disari.ts';
import {
  KURUM_SATIRI_YOK, SABLON_ADI_KULLANILIYOR, SABLON_YOK, SIPARIS_YOK, SURUM_YOK, TEKLIF_YOK, siparisFormMetniReddi, firmaAdresi, formMetni, formToplamlari, kurumIcerigi, sablonIcerigi, sablonKopyasi,
} from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const KISITLAR = {
  siparisler_teklif_formu_sablonu_ad_tek: { ileti: SABLON_ADI_KULLANILIYOR, alan: 'ad' },
} as const;

// Teklif ve sipariş formu aynı antedi ve şablon tablosunu kullanır; liste yalnız istenen türün şablonlarını taşır.
export async function teklifFormu(db: Db, tur: FormTuru = 'teklif'): Promise<TeklifFormuCevabi> {
  const kurum = await sorgular.teklifFormuKurumu(db);
  if (kurum === null) throw bulunamadi(KURUM_SATIRI_YOK);
  const sablonlar = await sorgular.teklifFormuSablonlari(db, tur);
  return {
    kurum: kurumIcerigi(kurum.icerik),
    kurumSurum: kurum.surum,
    sablonlar: sablonlar.map((s) => ({ id: s.id, ad: s.ad, dil: s.dil, tur: s.tur, varsayilan: s.varsayilan, icerik: sablonIcerigi(s.icerik), surum: s.surum })),
  };
}

// Şablon komutları şablonun kendi türündeki listeyi döner; bulunmayan şablonda tür teklif sayılır (komut zaten 404 vermiştir).
async function sablonTuru(db: Db, id: number): Promise<FormTuru> {
  return (await sorgular.teklifFormuSablonTuru(db, id))?.tur ?? 'teklif';
}

// antet tek; satın almanın teklif isteme formu da bunu basar (yalnız okuma, disari.ts).
export async function kurumBilgisi(db: Db): Promise<TeklifFormuKurumu> {
  return kurumIcerigi((await sorgular.teklifFormuKurumu(db))?.icerik ?? null);
}

export async function sablonKaydet(db: Db, k: Kullanici, id: number, g: TeklifFormuSablonKaydetVerisi): Promise<TeklifFormuCevabi> {
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.teklifFormuSablonuGuncelle(db, id, g, g.surum, k.id),
    varMi: () => sorgular.teklifFormuSablonuVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  }));
  return teklifFormu(db, await sablonTuru(db, id));
}

export async function sablonKopyala(db: Db, k: Kullanici, id: number, ad: string): Promise<TeklifFormuCevabi> {
  const kaynak = await sorgular.teklifFormuSablonuGetir(db, id);
  if (kaynak === null) throw bulunamadi(SABLON_YOK);
  await kisitKorumali(KISITLAR, () => sorgular.teklifFormuSablonuEkle(db, sablonKopyasi(kaynak, ad), k.id));
  return teklifFormu(db, kaynak.tur);
}

export async function varsayilanYap(db: Db, k: Kullanici, id: number, surum: number): Promise<TeklifFormuCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.teklifFormuVarsayilanYap(db, id, surum, k.id),
    varMi: () => sorgular.teklifFormuSablonuVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  });
  return teklifFormu(db, await sablonTuru(db, id));
}

export async function kurumKaydet(db: Db, k: Kullanici, kurum: TeklifFormuKurumu, surum: number): Promise<TeklifFormuCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.teklifFormuKurumGuncelle(db, kurum, surum, k.id),
    varMi: async () => (await sorgular.teklifFormuKurumu(db)) !== null,
    bulunamadiIletisi: KURUM_SATIRI_YOK,
  });
  return teklifFormu(db);
}

// Formun müşteri kutusu firma kartından okunur; kart silinmiş ya da adres girilmemişse alan boş gelir, uydurulmaz.
// Toplamlar seçilen sürümden hesaplanır; KDV oranı pencereden gelir (teklifte tutulmaz).
export async function teklifFormuVerisi(db: Db, teklifId: number, s: TeklifFormuSorgusu): Promise<TeklifFormuVerisiCevabi> {
  const teklif = await sorgular.teklifGetir(db, teklifId);
  if (teklif === null) throw bulunamadi(TEKLIF_YOK);
  const toplam = await sorgular.teklifFormuToplamlari(db, teklifId, s.surumNo, s.kdvOrani);
  if (toplam === null) throw bulunamadi(SURUM_YOK);
  const firma = await firmaOzeti(db, teklif.firma_id);
  const hazirlayan = (await kisiAdlari(db, [teklif.olusturan_id])).get(teklif.olusturan_id) ?? null;
  const musteriReferansi = teklif.rfq_id === null ? null : await sorgular.rfqMusteriNo(db, teklif.rfq_id);
  return {
    musteri: firma === null ? { ad: null, adres: null, vergiDairesi: null, vergiNo: null }
      : { ad: firma.ad, adres: firmaAdresi(firma), vergiDairesi: firma.vergiDairesi, vergiNo: firma.vergiNo },
    ...formToplamlari(toplam.ara_toplam, toplam.kdv_haric, toplam.kdv_tutari, s.kdvOrani),
    metin: formMetni(await sorgular.teklifFormMetni(db, teklifId)), surum: teklif.surum,
    hazirlayan, musteriReferansi,
  };
}

// 4516 a (M2): siparişe özel form metni. null: siparişin türündeki varsayılan şablon basılır. Kayıt siparişin sürümünü artırır
// (teklif form metniyle aynı); başka bir düzenleme aynı anda açıksa eski sürüm uyarısı alır.
export async function siparisFormMetni(db: Db, id: number): Promise<SiparisFormuMetniCevabi> {
  const s = await sorgular.siparisFormMetni(db, id);
  if (s === null) throw bulunamadi(SIPARIS_YOK);
  return { metin: formMetni(s.form_metni), surum: s.surum, degisir: siparisFormMetniReddi(s.durum) === null };
}

export async function siparisFormMetniKaydet(
  db: Db, k: Kullanici, id: number, g: { surum: number; metin: TeklifFormuMetni | null },
): Promise<SiparisFormuMetniCevabi> {
  const s = await sorgular.siparisFormMetni(db, id, true);
  if (s === null) throw bulunamadi(SIPARIS_YOK);
  const ret = siparisFormMetniReddi(s.durum);
  if (ret !== null) throw gecersiz(ret);
  await surumluGuncelle({
    guncelle: () => sorgular.siparisFormMetniYaz(db, id, g.metin, g.surum, k.id),
    varMi: async () => true,
    bulunamadiIletisi: SIPARIS_YOK,
  });
  return siparisFormMetni(db, id);
}
