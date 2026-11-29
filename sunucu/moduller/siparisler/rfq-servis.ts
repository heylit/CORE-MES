import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type { Rfq, RfqAyrintisi, RfqEkleVerisi, RfqGuncelleVerisi, RfqIptalVerisi, RfqListesiSuzgeci } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { firmaKoduSecimi, numaraAl } from '../ayarlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzetleri, satisBirimleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { BIRIM_LISTEDE_YOK, FIRMA_YOK, NUMARA_UZUN, RFQ_YOK, aramaKalibi, rfqDuzenlemeReddi, rfqIptalReddi, rfqMusteriReddi } from './kurallar.ts';
import { rfqDegistiBildir } from './siparis-olaylari.ts';
import * as sorgular from './sorgular.ts';
import type { RfqAlanlari, RfqSatiri } from './sorgular.ts';
import { firmayiDenetle, kartlariDenetle } from './teklif-servis.ts';

// 3829 dilim 2a: satış RFQ kaydı (müşterinin teklif isteği). Değerlendirme, GO/NO-GO ve teklife aktarım sonraki dilimlerdedir.

const KISITLAR = {
  siparisler_rfq_firma: { ileti: FIRMA_YOK, alan: 'firmaId' },
  siparisler_rfq_kalemi_malzeme: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeNo' },
  siparisler_rfq_no_bicim: NUMARA_UZUN,
} as const;

async function cevir(db: Db, satirlar: RfqSatiri[]): Promise<Rfq[]> {
  const firmalar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  const kisiler = await kisiAdlari(db, satirlar.map((s) => s.olusturan_id));
  return satirlar.map((s) => ({
    id: s.id, no: s.no, durum: s.durum, firmaId: s.firma_id, firmaAd: firmalar.get(s.firma_id) ?? null, firmaKodu: s.firma_kodu, konu: s.konu,
    ilgiliKisi: s.ilgili_kisi, istenenTarih: s.istenen_tarih, sonTarih: s.son_tarih, paraBirimi: s.para_birimi, aciklama: s.aciklama,
    iptalNedeni: s.iptal_nedeni, kalemSayisi: s.kalem_sayisi, teklifId: s.teklif_id, teklifNo: s.teklif_no,
    olusturan: kisiler.get(s.olusturan_id) ?? null, olusturma: s.olusturma, guncelleme: s.guncelleme, surum: s.surum,
  }));
}

export async function rfqListesi(db: Db, sorgu: RfqListesiSuzgeci): Promise<SayfaliListe<Rfq>> {
  const suzgec = { kalip: aramaKalibi(sorgu.ara), durum: sorgu.durum ?? null };
  return sayfaliListe(sorgu, {
    say: () => sorgular.rfqSay(db, suzgec),
    satirlar: async (dilim) => cevir(db, await sorgular.rfqSatirlari(db, suzgec, sorgu, dilim)),
  });
}

// 3829 dilim 2b: belge klasörünün adı ve arşivi için kaydın özeti (Ortak Dosyalar kablolamada okur); kayıt yoksa null.
export async function rfqKlasorOzeti(db: Db, id: number): Promise<{ id: number; no: string; konu: string; firmaId: number; iptal: boolean } | null> {
  const s = await sorgular.rfqGetir(db, id);
  return s === null ? null : { id: s.id, no: s.no, konu: s.konu, firmaId: s.firma_id, iptal: s.durum === 'iptal' };
}

export async function rfqAyrintisi(db: Db, id: number): Promise<RfqAyrintisi> {
  const satir = await sorgular.rfqGetir(db, id);
  if (satir === null) throw bulunamadi(RFQ_YOK);
  const [rfq] = await cevir(db, [satir]);
  if (rfq === undefined) throw new Error('RFQ çevrilemedi');
  const kalemler = await sorgular.rfqKalemleri(db, id);
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzeme_no === null ? [] : [k.malzeme_no])));
  return {
    ...rfq,
    kalemler: kalemler.map((k) => {
      const kart = k.malzeme_no === null ? undefined : kartlar.get(k.malzeme_no);
      return { id: k.id, sira: k.sira, malzemeNo: k.malzeme_no, malzemeKodu: kart?.kod ?? null, tanim: k.tanim, birim: k.birim ?? kart?.birim ?? null, miktar: k.miktar };
    }),
  };
}

// Kartlı kalemde birim kartındır (yazılmaz); kartsız kalemin birimi aktif satış birimlerinde olmalı (teklif talep satırı gibi).
async function kalemleriHazirla(db: Db, kalemler: RfqEkleVerisi['kalemler']): Promise<RfqEkleVerisi['kalemler']> {
  await kartlariDenetle(db, kalemler, (i, ad) => `kalemler.${i}.${ad}`);
  const birimler = new Set((await satisBirimleri(db)).map((b) => b.kod));
  return kalemler.map((k, i) => {
    if (k.malzemeNo !== null) return { ...k, birim: null };
    if (k.birim !== null && !birimler.has(k.birim)) throw dogrulama(BIRIM_LISTEDE_YOK, `kalemler.${i}.birim`);
    return k;
  });
}

const alanlar = (g: RfqEkleVerisi): RfqAlanlari => ({
  firmaId: g.firmaId, konu: g.konu, ilgiliKisi: g.ilgiliKisi, istenenTarih: g.istenenTarih, sonTarih: g.sonTarih, paraBirimi: g.paraBirimi, aciklama: g.aciklama,
});

// Numara kayıt anında verilir (belge klasörü numarayla açılır); silinen taslağın numarası geri verilmez.
export async function rfqEkle(db: Db, kullanici: Kullanici, g: RfqEkleVerisi): Promise<RfqAyrintisi> {
  await firmayiDenetle(db, g.firmaId, null);
  const kalemler = await kalemleriHazirla(db, g.kalemler);
  const firmaKodu = await firmaKoduSecimi(db, g.firmaKodu, 'firmaKodu');
  const no = await numaraAl(db, 'siparisler.rfq-no', { alanlar: { FIRMA: firmaKodu }, varMi: (n) => sorgular.rfqNoVarMi(db, n) });
  const id = await kisitKorumali(KISITLAR, () => sorgular.rfqEkle(db, no, { ...alanlar(g), firmaKodu }, kullanici.id));
  await kisitKorumali(KISITLAR, () => sorgular.rfqKalemleriniYaz(db, id, kalemler));
  await rfqDegistiBildir(db, { rfqId: id, kullanici });
  return rfqAyrintisi(db, id);
}

async function kilitle(db: Db, id: number): Promise<{ durum: Rfq['durum']; firma_id: number }> {
  const mevcut = await sorgular.rfqKilitle(db, id);
  if (mevcut === null) throw bulunamadi(RFQ_YOK);
  return mevcut;
}

const surumluYaz = (db: Db, id: number, guncelle: () => Promise<{ id: number } | null>) =>
  kisitKorumali(KISITLAR, () => surumluGuncelle({ guncelle, varMi: () => sorgular.rfqVarMi(db, id), bulunamadiIletisi: RFQ_YOK }));

export async function rfqGuncelle(db: Db, kullanici: Kullanici, id: number, g: RfqGuncelleVerisi): Promise<RfqAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = rfqDuzenlemeReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  const musteriRet = rfqMusteriReddi(mevcut.firma_id, g.firmaId);
  if (musteriRet !== null) throw dogrulama(musteriRet, 'firmaId');
  await firmayiDenetle(db, g.firmaId, mevcut.firma_id);
  const kalemler = await kalemleriHazirla(db, g.kalemler);
  await surumluYaz(db, id, () => sorgular.rfqGuncelle(db, id, alanlar(g), g.surum, kullanici.id));
  await kisitKorumali(KISITLAR, () => sorgular.rfqKalemleriniYaz(db, id, kalemler));
  await rfqDegistiBildir(db, { rfqId: id, kullanici });
  return rfqAyrintisi(db, id);
}

export async function rfqIptal(db: Db, kullanici: Kullanici, id: number, g: RfqIptalVerisi): Promise<RfqAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = rfqIptalReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  await surumluYaz(db, id, () => sorgular.rfqIptalEt(db, id, g.neden, g.surum, kullanici.id));
  await rfqDegistiBildir(db, { rfqId: id, kullanici });
  return rfqAyrintisi(db, id);
}
