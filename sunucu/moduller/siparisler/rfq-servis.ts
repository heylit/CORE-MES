import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { PARA_BIRIMI_LISTEDE_YOK, paraBirimiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import type {
  Rfq, RfqAyrintisi, RfqDegerlendirmeVerisi, RfqDegerlendirmesi, RfqEkleVerisi, RfqGuncelleVerisi, RfqIptalVerisi, RfqKararVerisi, RfqListesiSuzgeci,
} from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { firmaKoduSecimi, numaraAl } from '../ayarlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzetleri, satisBirimleri } from '../malzemeler/disari.ts';
import { firmaAdlari, firmaAra } from '../musteri-tedarikci/disari.ts';
import {
  BIRIM_LISTEDE_YOK, FIRMA_YOK, NUMARA_UZUN, RFQ_GECIS_KAYNAKLARI, RFQ_KALEMI_YOK, RFQ_YOK, aramaKalibi, rfqDegerlendirmeEksikleri, rfqDuzenlemeReddi, rfqEngelVarMi,
  rfqAramaSiniri, rfqGecisReddi, rfqIptalReddi, rfqKalemTekrari, rfqKararReddi, rfqMusteriReddi, rfqTeklifAciklamasi,
  RFQ_DUZENLEME_DURUMLARI,
} from './kurallar.ts';
import type { RfqDegerlendirmeDurumu, RfqGecisi } from './kurallar.ts';
import { rfqBelgeleri } from './rfq-belgeleri.ts';
import { rfqFormlari } from './rfq-formlari.ts';
import { rfqDegistiBildir } from './siparis-olaylari.ts';
import * as sorgular from './sorgular.ts';
import type { RfqAlanlari, RfqDegerlendirmeSatiri, RfqSatiri } from './sorgular.ts';
import { firmayiDenetle, kartlariDenetle, teklifEkle } from './teklif-servis.ts';

// 3829: satış RFQ kaydı (müşterinin teklif isteği; dilim 2a), ön teknik değerlendirme ve GO / NO-GO (dilim 3), GO'dan teklif (dilim 4a).

const KISITLAR = {
  siparisler_rfq_firma: { ileti: FIRMA_YOK, alan: 'firmaId' },
  siparisler_rfq_kalemi_malzeme: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeNo' },
  siparisler_rfq_no_bicim: NUMARA_UZUN,
} as const;

async function cevir(db: Db, satirlar: RfqSatiri[]): Promise<Rfq[]> {
  const firmalar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  const kisiler = await kisiAdlari(db, satirlar.map((s) => s.olusturan_id));
  return satirlar.map((s) => ({
    id: s.id, no: s.no, musteriRfqNo: s.musteri_rfq_no, durum: s.durum, firmaId: s.firma_id, firmaAd: firmalar.get(s.firma_id) ?? null, firmaKodu: s.firma_kodu, konu: s.konu,
    ilgiliKisi: s.ilgili_kisi, istenenTarih: s.istenen_tarih, sonTarih: s.son_tarih, paraBirimi: s.para_birimi, aciklama: s.aciklama,
    iptalNedeni: s.iptal_nedeni, oncekiDurum: s.onceki_durum, beklemeNotu: s.bekleme_notu, kalemSayisi: s.kalem_sayisi, teklifId: s.teklif_id, teklifNo: s.teklif_no,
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
export async function rfqKlasorOzeti(db: Db, id: number): Promise<{ id: number; no: string; musteriRfqNo: string | null; konu: string; firmaId: number; iptal: boolean } | null> {
  const s = await sorgular.rfqGetir(db, id);
  return s === null ? null : { id: s.id, no: s.no, musteriRfqNo: s.musteri_rfq_no, konu: s.konu, firmaId: s.firma_id, iptal: s.durum === 'iptal' };
}

export const rfqOkuyabilir = (k: Kullanici): boolean => islemVarMi(k, 'siparisler.oku') || islemVarMi(k, 'siparisler.rfq-degerlendir');

// 3902 (3904-1 ile): toplantı modülü RFQ'yu yalnız okur; karar RFQ'da verilir. Kişi RFQ'yu okuyamıyorsa ya da RFQ yoksa null.
// Belgeler kişinin Ortak Dosyalar düzeyiyle döner (ADR 0030); klasörü görmüyorsa null.
export interface RfqToplantiOzeti {
  rfqId: number; no: string; musteriRfqNo: string | null; konu: string; durum: Rfq['durum']; firmaAd: string | null;
  kalemler: { tanim: string; miktar: string; birim: string | null }[];
  belgeler: { dosyaId: number; ad: string; tur: string }[] | null;
  onTeknik: { uygun: number; risk: number; engel: number; oneri: 'go' | 'sartli' | 'no-go' | null } | null;
  karar: { karar: 'go' | 'no-go'; zaman: string } | null;
}

export async function rfqToplantiOzeti(db: Db, kullanici: Kullanici, rfqId: number): Promise<RfqToplantiOzeti | null> {
  if (!rfqOkuyabilir(kullanici)) return null;
  if ((await sorgular.rfqGetir(db, rfqId)) === null) return null;
  const r = await rfqAyrintisi(db, rfqId);
  const b = await rfqBelgeleri(db, kullanici, rfqId);
  const d = r.degerlendirme;
  const say = (x: 'uygun' | 'risk' | 'engel') => (d === null ? 0 : Object.values(d.basliklar).filter((v) => v.durum === x).length);
  return {
    rfqId: r.id, no: r.no, musteriRfqNo: r.musteriRfqNo, konu: r.konu, durum: r.durum, firmaAd: r.firmaAd,
    kalemler: r.kalemler.map((k) => ({ tanim: k.tanim, miktar: k.miktar, birim: k.birim })),
    belgeler: b.belgeler === null ? null : b.belgeler.map((x) => ({ dosyaId: x.dosyaId, ad: x.ad, tur: x.tur })),
    onTeknik: d === null ? null : { uygun: say('uygun'), risk: say('risk'), engel: say('engel'), oneri: d.oneri },
    karar: r.karar === null ? null : { karar: r.karar.karar, zaman: r.karar.zaman },
  };
}

// 3902-4 (3904-1): toplantı konusu seçicisi RFQ'yu buradan arar. RFQ okuyamayana boş liste; metin boşsa en yeni RFQ'lar.
// Arama no, müşteri RFQ no, konu (ILIKE; % ve _ düz metin) ve firma adında (musteri-tedarikci araması); iptal dahil.
export interface RfqKonuOzeti { id: number; no: string; musteriRfqNo: string | null; konu: string; firmaAd: string | null; durum: Rfq['durum'] }

async function konuOzetleri(db: Db, satirlar: sorgular.RfqAramaSatiri[]): Promise<RfqKonuOzeti[]> {
  const firmalar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  return satirlar.map((s) => ({ id: s.id, no: s.no, musteriRfqNo: s.musteri_rfq_no, konu: s.konu, firmaAd: firmalar.get(s.firma_id) ?? null, durum: s.durum }));
}

export async function rfqAra(db: Db, kullanici: Kullanici, s: { metin: string; sinir: number }): Promise<RfqKonuOzeti[]> {
  if (!rfqOkuyabilir(kullanici)) return [];
  const kalip = aramaKalibi(s.metin);
  const firmaIdler = kalip === null ? [] : (await firmaAra(db, { metin: s.metin, sinir: 50, yalnizAktif: false })).map((f) => f.id);
  return konuOzetleri(db, await sorgular.rfqAramaSatirlari(db, { kalip, firmaIdler, sinir: rfqAramaSiniri(s.sinir) }));
}

export async function rfqKonuOzeti(db: Db, kullanici: Kullanici, rfqId: number): Promise<RfqKonuOzeti | null> {
  if (!rfqOkuyabilir(kullanici)) return null;
  const s = await sorgular.rfqGetir(db, rfqId);
  if (s === null) return null;
  const [o] = await konuOzetleri(db, [{ id: s.id, no: s.no, musteri_rfq_no: s.musteri_rfq_no, konu: s.konu, firma_id: s.firma_id, durum: s.durum }]);
  return o ?? null;
}

// 3902-5 (3958): proses ön rotası RFQ kalemlerinden dolar, ön teknik başlıklar satırda salt okunur görünür. Okuyamayana ya da yoksa null.
export interface RfqOnRotaKaynagi {
  rfqId: number; no: string; konu: string; durum: Rfq['durum'];
  kalemler: { id: number; sira: number; malzemeNo: number | null; tanim: string; miktar: string; birim: string | null }[];
  onTeknik: RfqDegerlendirmesi['basliklar'] | null;
}

export async function rfqOnRotaKaynagi(db: Db, kullanici: Kullanici, rfqId: number): Promise<RfqOnRotaKaynagi | null> {
  if (!rfqOkuyabilir(kullanici)) return null;
  const s = await sorgular.rfqGetir(db, rfqId);
  if (s === null) return null;
  const kalemler = await sorgular.rfqKalemleri(db, rfqId);
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzeme_no === null ? [] : [k.malzeme_no])));
  const d = await sorgular.rfqDegerlendirmesi(db, rfqId);
  return {
    rfqId: s.id, no: s.no, konu: s.konu, durum: s.durum,
    kalemler: kalemler.map((k) => ({
      id: k.id, sira: k.sira, malzemeNo: k.malzeme_no, tanim: k.tanim, miktar: k.miktar,
      birim: k.birim ?? (k.malzeme_no === null ? undefined : kartlar.get(k.malzeme_no)?.birim) ?? null,
    })),
    onTeknik: d === null ? null : degerlendirmeCevabi(d).basliklar,
  };
}

// Ön rota listesinde RFQ numarası için kalem künyesi. Yetki denetlemez (çağıran proses.oku ile korur); olmayan kimlik haritada yoktur.
export async function rfqKalemKunyeleri(db: Db, kalemIdler: number[]): Promise<Map<number, { rfqId: number; rfqNo: string; sira: number; tanim: string; malzemeNo: number | null }>> {
  const satirlar = kalemIdler.length === 0 ? [] : await sorgular.rfqKalemKunyeleri(db, [...new Set(kalemIdler)]);
  return new Map(satirlar.map((k) => [k.id, { rfqId: k.rfq_id, rfqNo: k.rfq_no, sira: k.sira, tanim: k.tanim, malzemeNo: k.malzeme_no }]));
}

export async function rfqAyrintisi(db: Db, id: number): Promise<RfqAyrintisi> {
  const satir = await sorgular.rfqGetir(db, id);
  if (satir === null) throw bulunamadi(RFQ_YOK);
  const [rfq] = await cevir(db, [satir]);
  if (rfq === undefined) throw new Error('RFQ çevrilemedi');
  const kalemler = await sorgular.rfqKalemleri(db, id);
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzeme_no === null ? [] : [k.malzeme_no])));
  const d = await sorgular.rfqDegerlendirmesi(db, id);
  const kisiler = await kisiAdlari(db, [...(d === null ? [] : [d.yazan_id]), ...(satir.karar_veren_id === null ? [] : [satir.karar_veren_id])]);
  return {
    ...rfq,
    kalemler: kalemler.map((k) => {
      const kart = k.malzeme_no === null ? undefined : kartlar.get(k.malzeme_no);
      return {
        id: k.id, sira: k.sira, malzemeNo: k.malzeme_no, malzemeKodu: kart?.kod ?? null, tanim: k.tanim, birim: k.birim ?? kart?.birim ?? null, miktar: k.miktar,
        yillikAdet: k.yillik_adet, partiMiktari: k.parti_miktari, yapilabilirlik: k.yapilabilirlik, degerlendirmeNotu: k.degerlendirme_notu,
      };
    }),
    formlar: await rfqFormlari(db, id),
    degerlendirme: d === null ? null : { ...degerlendirmeCevabi(d), yazan: kisiler.get(d.yazan_id) ?? null, guncelleme: d.guncelleme },
    karar: satir.karar === null || satir.karar_zamani === null ? null : {
      karar: satir.karar, neden: satir.karar_nedeni, aciklama: satir.karar_aciklamasi,
      veren: satir.karar_veren_id === null ? null : kisiler.get(satir.karar_veren_id) ?? null, zaman: satir.karar_zamani,
    },
    yenidenGerekcesi: satir.yeniden_gerekcesi,
  };
}

const degerlendirmeCevabi = (d: RfqDegerlendirmeSatiri): Omit<RfqDegerlendirmesi, 'yazan' | 'guncelleme'> => ({
  basliklar: {
    geometri: { durum: d.geometri, not: d.geometri_notu }, tezgah: { durum: d.tezgah, not: d.tezgah_notu },
    malzeme: { durum: d.malzeme, not: d.malzeme_notu }, fason: { durum: d.fason, not: d.fason_notu },
    kalite: { durum: d.kalite, not: d.kalite_notu }, takim: { durum: d.takim, not: d.takim_notu },
  },
  cevrimDk: d.cevrim_dk, hazirlikDk: d.hazirlik_dk, oneri: d.oneri, acikSorular: d.acik_sorular,
});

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
  firmaId: g.firmaId, musteriRfqNo: g.musteriRfqNo, konu: g.konu, ilgiliKisi: g.ilgiliKisi, istenenTarih: g.istenenTarih, sonTarih: g.sonTarih, paraBirimi: g.paraBirimi, aciklama: g.aciklama,
});

// Numara kayıt anında verilir (belge klasörü numarayla açılır); silinen taslağın numarası geri verilmez.
export async function rfqEkle(db: Db, kullanici: Kullanici, g: RfqEkleVerisi): Promise<RfqAyrintisi> {
  await firmayiDenetle(db, g.firmaId, null);
  const kalemler = await kalemleriHazirla(db, g.kalemler);
  const firmaKodu = await firmaKoduSecimi(db, g.firmaKodu, 'firmaKodu');
  const no = await numaraAl(db, 'siparisler.rfq-no', { alanlar: { FIRMA: firmaKodu }, varMi: (n) => sorgular.rfqNoVarMi(db, n) });
  const id = await kisitKorumali(KISITLAR, () => sorgular.rfqEkle(db, no, { ...alanlar(g), firmaKodu }, kullanici.id));
  await kisitKorumali(KISITLAR, () => sorgular.rfqKalemleriniYaz(db, id, kalemler.map((k) => ({ ...k, id: null }))));
  await rfqDegistiBildir(db, { rfqId: id, kullanici });
  return rfqAyrintisi(db, id);
}

async function kilitle(db: Db, id: number): Promise<{ durum: Rfq['durum']; firma_id: number; surum: number }> {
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
  await surumluYaz(db, id, () => sorgular.rfqGuncelle(db, id, alanlar(g), g.surum, kullanici.id, RFQ_DUZENLEME_DURUMLARI.rfq));
  const kimlikli = kalemler.filter((k) => k.id !== null).length;
  const guncellenen = await kisitKorumali(KISITLAR, () => sorgular.rfqKalemleriniYaz(db, id, kalemler));
  if (guncellenen !== kimlikli) throw dogrulama(RFQ_KALEMI_YOK, 'kalemler');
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

// ---- Dilim 3: durum geçişleri ----
// Kilit altında durum denetlenir (anlamlı 422); sürüm koşullu yazım arada değişeni 409'a çevirir.
async function gecisDenetle(db: Db, id: number, gecis: RfqGecisi): Promise<void> {
  const mevcut = await kilitle(db, id);
  const ret = rfqGecisReddi(gecis, mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
}

export async function rfqDegerlendirmeyeGonder(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'gonder');
  await surumluYaz(db, id, () => sorgular.rfqDurumYaz(db, id, { beklenen: RFQ_GECIS_KAYNAKLARI.gonder, yeni: 'degerlendirmede', surum: g.surum, kisiId: kullanici.id }));
  // Dilim 2b'den kalan, hiç düzenlenmemiş RFQ'nun klasörü "Anlaşmalar"ı yalnız bu olayla alır; gizli belge değerlendirmeden önce yüklenebilmeli.
  await rfqDegistiBildir(db, { rfqId: id, kullanici });
  return rfqAyrintisi(db, id);
}

// Değerlendirme taslak gibi parça parça kaydedilir; kalem notları kalemin kendisine yazılır (kimlik değişmez).
export async function rfqDegerlendirmeYaz(db: Db, kullanici: Kullanici, id: number, g: RfqDegerlendirmeVerisi): Promise<RfqAyrintisi> {
  const ret = rfqDuzenlemeReddi((await kilitle(db, id)).durum, 'on-teknik');
  if (ret !== null) throw gecersiz(ret);
  const tekrar = rfqKalemTekrari(g.kalemler.map((k) => k.id));
  if (tekrar !== null) throw dogrulama('Aynı kalem iki kez gönderildi.', `kalemler.${tekrar}.id`);
  await surumluYaz(db, id, () => sorgular.rfqSurumuDurumdaArtir(db, id, RFQ_DUZENLEME_DURUMLARI['on-teknik'], g.surum, kullanici.id));
  const b = g.basliklar;
  await sorgular.rfqDegerlendirmeYaz(db, id, {
    geometri: b.geometri.durum, geometri_notu: b.geometri.not, tezgah: b.tezgah.durum, tezgah_notu: b.tezgah.not,
    malzeme: b.malzeme.durum, malzeme_notu: b.malzeme.not, fason: b.fason.durum, fason_notu: b.fason.not,
    kalite: b.kalite.durum, kalite_notu: b.kalite.not, takim: b.takim.durum, takim_notu: b.takim.not,
    cevrim_dk: g.cevrimDk, hazirlik_dk: g.hazirlikDk, oneri: g.oneri, acik_sorular: g.acikSorular,
  }, kullanici.id);
  const yazilan = await sorgular.rfqKalemDegerlendirmeYaz(db, id, g.kalemler);
  if (yazilan !== g.kalemler.length) throw dogrulama(RFQ_KALEMI_YOK, 'kalemler');
  return rfqAyrintisi(db, id);
}

async function degerlendirmeDurumu(db: Db, id: number): Promise<RfqDegerlendirmeDurumu> {
  const d = await sorgular.rfqDegerlendirmesi(db, id);
  const kalemler = await sorgular.rfqKalemleri(db, id);
  return {
    basliklar: d === null ? null : degerlendirmeCevabi(d).basliklar,
    oneri: d?.oneri ?? null,
    kalemler: kalemler.map((k) => ({ sira: k.sira, yapilabilirlik: k.yapilabilirlik, not: k.degerlendirme_notu })),
  };
}

export async function rfqDegerlendirmeyiBitir(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'bitir');
  const eksik = rfqDegerlendirmeEksikleri(await degerlendirmeDurumu(db, id));
  const ilk = eksik[0];
  if (ilk !== undefined) throw dogrulama(eksik.length === 1 ? ilk.ileti : `${ilk.ileti} (${eksik.length} eksik)`, ilk.alan);
  await surumluYaz(db, id, () => sorgular.rfqDurumYaz(db, id, { beklenen: RFQ_GECIS_KAYNAKLARI.bitir, yeni: 'karar-bekliyor', surum: g.surum, kisiId: kullanici.id }));
  return rfqAyrintisi(db, id);
}

export async function rfqBeklet(db: Db, kullanici: Kullanici, id: number, g: { not: string; surum: number }): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'beklet');
  await surumluYaz(db, id, () => sorgular.rfqBeklet(db, id, g.not, g.surum, kullanici.id));
  return rfqAyrintisi(db, id);
}

export async function rfqDevamEt(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'devam');
  await surumluYaz(db, id, () => sorgular.rfqDevamEt(db, id, g.surum, kullanici.id));
  return rfqAyrintisi(db, id);
}

export async function rfqKararVer(db: Db, kullanici: Kullanici, id: number, g: RfqKararVerisi): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'karar');
  const d = await sorgular.rfqDegerlendirmesi(db, id);
  const ret = rfqKararReddi(g, rfqEngelVarMi(d === null ? null : degerlendirmeCevabi(d).basliklar));
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  await surumluYaz(db, id, () => sorgular.rfqKararYaz(db, id, g, g.surum, kullanici.id));
  return rfqAyrintisi(db, id);
}

export async function rfqYenidenDegerlendir(db: Db, kullanici: Kullanici, id: number, g: { gerekce: string; surum: number }): Promise<RfqAyrintisi> {
  await gecisDenetle(db, id, 'yeniden');
  await surumluYaz(db, id, () => sorgular.rfqYenidenDegerlendir(db, id, g.gerekce, g.surum, kullanici.id));
  return rfqAyrintisi(db, id);
}

// ---- Dilim 4a: GO'dan "Teklif hazırla" (KURGU 6) ----
// RFQ kilit altında GO'da olmalı; teklif bugünkü teklif açma kurallarıyla açılır (firma, kart, birim, numara), RFQ'ya bağlanır ve RFQ
// teklife döner. Hepsi tek transaction'dadır: herhangi bir ret teklifi de numarayı da geri alır. Fiyat aktarılmaz; fiyat teklifte verilir.
export async function rfqTeklifHazirla(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<RfqAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = rfqGecisReddi('teklif', mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  if (mevcut.surum !== g.surum) throw eskiSurum();
  const satir = await sorgular.rfqGetir(db, id);
  if (satir === null) throw bulunamadi(RFQ_YOK);
  const kalemler = await sorgular.rfqKalemleri(db, id);
  const d = await sorgular.rfqDegerlendirmesi(db, id);
  const paraBirimi = paraBirimiSemasi.safeParse(satir.para_birimi);
  if (!paraBirimi.success) throw dogrulama(PARA_BIRIMI_LISTEDE_YOK, 'paraBirimi');
  const teklif = await teklifEkle(db, kullanici, {
    firmaId: satir.firma_id,
    firmaKodu: satir.firma_kodu,
    baslik: satir.konu,
    paraBirimi: paraBirimi.data,
    istenenTarih: satir.istenen_tarih,
    aciklama: rfqTeklifAciklamasi(satir.aciklama, d?.acik_sorular ?? null),
    satirlar: kalemler.map((k) => ({ malzemeNo: k.malzeme_no, tanim: k.tanim, miktar: k.miktar, birim: k.birim, yerlilikOrani: null })),
  });
  if (!(await sorgular.teklifRfqBagla(db, teklif.id, id))) throw new Error('Yeni teklif RFQ\'ya bağlanamadı');
  await surumluYaz(db, id, () => sorgular.rfqDurumYaz(db, id, { beklenen: RFQ_GECIS_KAYNAKLARI.teklif, yeni: 'teklife-dondu', surum: g.surum, kisiId: kullanici.id }));
  return rfqAyrintisi(db, id);
}
