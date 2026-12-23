import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kullaniciYukle } from '../../kisiler/disari.ts';
import {
  acikSiparisEslesmesi, logoBagsizSiparisler, logodanAlinanSatirlar, logodanAlinanSiparis, logodanSatirEkle, logodanSiparisIptal, logodanTerminDoldur, logoKaydinaBagla,
  logoSiraFirmalari, siparisNoAyir, siparisNoVarMi,
} from '../../siparisler/disari.ts';
import { BOS_DEGISEN_SAYFASI, degisenOku } from '../degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { baglamlar, corelar, eksikliBaglam, GIDEN_TURU, logodanSiparisAcOkunmus } from '../logodan-alma.ts';
import { eksikliAlmaDegerlendir, eksikliSatirlar, LOGODAN_ALMA_ILETILERI, paraBirimiBul as siparisParaBirimi } from '../logodan-alma-kurallari.ts';
import { kalanMiktar } from '../logodan-talep-alma-kurallari.ts';
import {
  satisSiparisiIceriginiAyikla, satisSiparisiIcerikYolu, satisSiparisiListesiYolu, satisSiparisiSayfasiniAyikla, type SatisSiparisiIcerigi,
} from '../satis-siparisi-sozlesmesi.ts';
import * as ls from '../sorgular.ts';
import { satisFarkBelgesi } from './fark-kurallari.ts';
import { CIFT_SAYIM_ILETILERI, LogodaYokHatasi, satisSatirDurumlari, SATIR_BEKLIYOR, SATIR_FIYATSIZ, LOGO_SATIS_SEVK_EDILEBILIR, LogoOkumaHatasi, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, coreNumarasi, degisenImleci, logoDegismesi, SATIS_SIPARISI_ILETILERI, satisSiparisiBekler } from './kurallar.ts';
import type { AynaDegerlendirmesi, AynaIcerigi, SatirTamamlama, DegisenOkunan, OtomatikAlmaTurKaydi, YeniOkunan } from './servis.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';
import * as s from './sorgular.ts';

// 4422 D2 (SENKRON S2): Logo satış siparişinin tür kaydı. Liste SalesOrder/list (imleçli, sayfalı), içerik SalesOrder/{no}/content;
// 4763: eksikli sipariş de CORE'da görünür (eksikliAlmaDegerlendir): başlığı tamsa tam satırlarıyla açılır, eksik satır aynada bekler; başlığı
// eksikse ya da Logo'da öneriyse belge ayrılmış CORE numarasıyla aynada bekler. Logo'ya yazılmaz.
const SAYFA_SINIRI = 50;

async function listeOku(kopru: KopruIstemcisi, a: { since: number; from: string }): Promise<YeniOkunan> {
  const sonuc: LogoBasligi[] = [];
  let yer: YeniOkunan['yer'] = null;
  let since = a.since;
  for (let i = 0; i < SAYFA_SINIRI; i += 1) {
    const r = await kopru.ekOku(satisSiparisiListesiYolu(since, a.from, null), satisSiparisiSayfasiniAyikla);
    if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
    yer ??= { firma: r.veri.firma, donem: r.veri.donem };
    for (const b of r.veri.kayitlar) {
      sonuc.push({
        firma: r.veri.firma, donem: r.veri.donem, logoKayitNo: b.logoKayitNo, logoNo: b.siparisNo, tarih: b.tarih, cariKodu: b.cariKodu, cariAdi: null,
        net: b.net, paraBirimi: null, logoDurumu: b.durum, degisme: logoDegismesi(b.degisme), ek: { belgeNo: b.belgeNo, iptal: b.iptal },
      });
    }
    if (r.veri.sonraki === null) return { yer, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: true };
    since = r.veri.sonraki;
  }
  return { yer, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: false };
}

// 4515 madde 4: değişenler ucu (tek sayfa). Belge no (docode) bu başlıkta yoktur: aynadaki ek korunur, içerik yeniden okunurken gelir.
async function degisenleriOku(kopru: KopruIstemcisi, a: { after: string; since: number; from: string }): Promise<DegisenOkunan> {
  const r = await degisenOku(kopru, 'satis-siparisi', a.after, a.since, a.from, BOS_DEGISEN_SAYFASI);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  const basliklar = r.veri.kayitlar.map((b): LogoBasligi => ({
    firma: r.veri.firma, donem: r.veri.donem, logoKayitNo: b.logoKayitNo, logoNo: b.no, tarih: b.tarih, cariKodu: b.cariKodu, cariAdi: null,
    net: b.net, paraBirimi: null, logoDurumu: b.durum, degisme: logoDegismesi(b.degisme), ek: { iptal: b.iptal },
  }));
  const son = r.veri.kayitlar.at(-1);
  const degisme = degisenImleci(son?.degisme ?? null);
  return { basliklar, imlec: son === undefined || degisme === null ? null : { degisme, ref: son.logoKayitNo }, devam: r.veri.sonraki !== null };
}

async function icerikOku(kopru: KopruIstemcisi, b: LogoBasligi): Promise<AynaIcerigi> {
  const r = await kopru.ekOku<SatisSiparisiIcerigi | null>(satisSiparisiIcerikYolu(b.logoNo), satisSiparisiIceriginiAyikla, null);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  // İçerik numarayla okunur: numara başka kayda geçtiyse bu belge Logo'da yoktur.
  if (r.veri === null || r.veri.logoKayitNo !== b.logoKayitNo) throw new LogodaYokHatasi(SATIS_SIPARISI_ILETILERI.logodaYok);
  const satirlar: LogoAynaKalemi[] = r.veri.satirlar.map((x) => ({
    kod: x.kod, ad: null, miktar: x.miktar, birim: x.birim, birimFiyat: x.fiyat, tutar: x.tutar, eksik: null,
  }));
  return { satirlar, ek: { icerik: r.veri }, logoDurumu: r.veri.durum };
}

const icerigi = (a: AynaKaydi): SatisSiparisiIcerigi => {
  const i = a.ek['icerik'];
  if (i === null || typeof i !== 'object') throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.icerikYok);
  return i as SatisSiparisiIcerigi;
};

async function cifteSayimSuphesi(db: Db, icerik: SatisSiparisiIcerigi, firmaId: number | null): Promise<string[]> {
  const numaraCoreda = (await siparisNoVarMi(db, coreNumarasi(icerik.siparisNo)))
    || (icerik.belgeNo !== null && await siparisNoVarMi(db, coreNumarasi(icerik.belgeNo)));
  const bilinmeyenFirmalar = firmaId === null ? [] : await logoSiraFirmalari(db, await s.sonucuBilinmeyenGidenler(db, 'siparisler-siparisi'));
  return satisSiparisiBekler({ numaraCoreda, bilinmeyenGonderimVar: firmaId !== null && bilinmeyenFirmalar.includes(firmaId) });
}

// Kişi "yeni sipariş olarak al" dedi: müşteri sipariş no'su başka siparişte kullanılmışsa (tekil) boş bırakılır, siparişin açıklamasına yazılır.
async function onayliIcerik(db: Db, a: AynaKaydi): Promise<{ icerik: SatisSiparisiIcerigi; not: string | null }> {
  const icerik = icerigi(a);
  if (!a.ciftSayimOnayli || icerik.musteriSiparisNo === null) return { icerik, not: null };
  const [b] = await baglamlar(db, [icerik], { firma: a.firma, donem: a.donem });
  if (b?.musteriNoKullanan == null) return { icerik, not: null };
  return { icerik: { ...icerik, musteriSiparisNo: null }, not: CIFT_SAYIM_ILETILERI.musteriNoBos(icerik.musteriSiparisNo, b.musteriNoKullanan) };
}

// Değerlendirme (eksikliAlmaDegerlendir); çift sayım şüphesi (numara CORE'da var, firmaya sonucu bilinmeyen gönderim ya da müşteri sipariş
// no'su kullanılmış) "bekliyor" ve numarasızdır. Kalem eksikleri ayna kalemlerine yazılır (ayrıntıda "CORE kartı" sütunu).
async function degerlendir(db: Db, a: AynaKaydi): Promise<AynaDegerlendirmesi> {
  const { icerik } = await onayliIcerik(db, a);
  const b = await eksikliBaglam(db, icerik, { firma: a.firma, donem: a.donem });
  if (b.core !== null) return { alinir: false, durum: 'bagli', bag: { coreId: b.core.siparisId, coreNo: b.core.no } };
  const d = eksikliAlmaDegerlendir(icerik, b);
  await s.icerikYaz(db, a.id, { satirlar: a.satirlar.map((k, i) => ({ ...k, eksik: d.satirlar[i]?.etiket ?? null })) });
  if (d.sonuc === 'iptal') return { alinir: false, durum: 'iptal', nedenler: d.nedenler };
  if (d.sonuc === 'alinmaz') return { alinir: false, durum: 'salt', nedenler: d.nedenler };
  if (!a.ciftSayimOnayli) {
    const bekler = await cifteSayimSuphesi(db, icerik, b.firma?.id ?? null);
    if (bekler.length > 0) return { alinir: false, durum: 'bekliyor', nedenler: bekler };
  }
  if (d.sonuc === 'cift-sayim') return { alinir: false, durum: 'bekliyor', nedenler: d.nedenler };
  if (d.sonuc === 'bekler') return { alinir: false, durum: 'salt', nedenler: d.nedenler, numaraAyrilir: true };
  return { alinir: true, eksikSatir: d.eksikSatir, nedenler: d.nedenler };
}

const yetkiliKullanici = async (db: Db, kisiId: number) => {
  const kullanici = await kullaniciYukle(db, kisiId);
  return kullanici !== null && islemVarMi(kullanici, 'siparisler.yaz') && islemVarMi(kullanici, 'siparisler.fiyat-oku') ? kullanici : null;
};

// Hep taslak (4422 Madde 1 b), anahtarı son açan kişi adına; kişinin sipariş açma ve fiyat görme yetkisi yoksa alınmaz (satır nedeni yazar).
async function ac(db: Db, a: AynaKaydi, kisiId: number): Promise<{ coreId: number; coreNo: string }> {
  const kullanici = await yetkiliKullanici(db, kisiId);
  if (kullanici === null) throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.yetkisiz);
  const { icerik, not } = await onayliIcerik(db, a);
  const r = await logodanSiparisAcOkunmus(db, kullanici, icerik, new Date(), { firma: a.firma, donem: a.donem }, a.ayrilanNo, not);
  // Ortada uç yok: denetim kaydı kaynağı ve kimin adına açıldığını taşır (aynı transaction; açma geri alınırsa kayıt da geri alınır).
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'siparisler.yaz',
    parametre: { tur: 'satis-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, siparisId: r.siparisId, siparisNo: r.siparisNo, durum: 'taslak' },
  });
  return { coreId: r.siparisId, coreNo: r.siparisNo };
}

// 4763: açılmış siparişin aynada bekleyen satırları. Eksiği giderilen taslak siparişe kendiliğinden, onaylı siparişe yalnız `onayliya` ile
// eklenir (ucu siparisler.onayla ister). Logo'da iptal edilen siparişe satır eklenmez.
async function satirTamamla(db: Db, a: AynaKaydi & { coreId: number }, kisi: number | Kullanici): Promise<SatirTamamlama> {
  const icerik = icerigi(a);
  const kullanici = typeof kisi === 'number' ? await yetkiliKullanici(db, kisi) : kisi;
  if (kullanici === null) throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.yetkisiz);
  const siparis = await logodanAlinanSiparis(db, a.coreId);
  const b = await eksikliBaglam(db, icerik, { firma: a.firma, donem: a.donem });
  const { satirlar } = eksikliSatirlar(icerik, b, siparis.kdvOrani);
  const paraRet = icerik.iptal ? LOGODAN_ALMA_ILETILERI.iptal : siparisParaBirimi(icerik.dovizTuru) === siparis.paraBirimi ? null : SATIS_SIPARISI_ILETILERI.paraDegismis;
  const adaylar = paraRet !== null ? [] : satirlar.flatMap((x, i) => (x.kalem === null ? [] : [{ logoKayitNo: x.logoKayitNo, kod: icerik.satirlar[i]?.kod ?? '', kalem: x.kalem }]));
  const logoMalzemeleri = new Map(icerik.satirlar.flatMap((r) => { const k = r.kod === null ? undefined : b.kartlar.get(r.kod); return k === undefined ? [] : [[r.logoKayitNo, k.no] as const]; }));
  const { bagli, sonuclar } = await logodanSatirEkle(db, kullanici, a.coreId, adaylar, logoMalzemeleri, typeof kisi !== 'number');
  const eklenen = sonuclar.filter((r) => r.sonuc === 'eklendi').map((r) => r.logoKayitNo);
  // Senkronun eklemesinde ortada uç yok; açılıştaki gibi denetim kaydı kaynağı ve satırları taşır.
  if (typeof kisi === 'number' && eklenen.length > 0) await denetimYaz(db, {
    kisiId: kisi, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'siparisler.yaz',
    parametre: { tur: 'satis-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, islem: 'satir-ekle', siparisId: siparis.siparisId, siparisNo: siparis.siparisNo, logoSatirlari: eklenen },
  });
  const bekleyen = new Map(sonuclar.flatMap((r) => (r.sonuc === 'bekliyor' ? [[r.logoKayitNo, r.neden] as const] : [])));
  const acik = satirlar.filter((x) => !bagli.has(x.logoKayitNo) && (x.sonuc === 'eksik' || (x.sonuc === 'tam' && (paraRet !== null || bekleyen.has(x.logoKayitNo)))));
  const fiyatsizRefler = new Set(sonuclar.flatMap((r) => (r.sonuc === 'bekliyor' && r.fiyatsiz === true ? [r.logoKayitNo] : [])));
  const acikRefler = new Set(acik.map((x) => x.logoKayitNo));
  await s.icerikYaz(db, a.id, {
    satirlar: a.satirlar.map((k, i) => {
      const x = satirlar[i];
      if (x === undefined) return k;
      return { ...k, eksik: x.sonuc === 'tam' ? (!acikRefler.has(x.logoKayitNo) ? null : fiyatsizRefler.has(x.logoKayitNo) ? SATIR_FIYATSIZ : SATIR_BEKLIYOR) : bagli.has(x.logoKayitNo) ? null : x.etiket };
    }),
  });
  return {
    siparisId: siparis.siparisId, siparisNo: siparis.siparisNo, eklenen: eklenen.length, eksikSatir: acik.length,
    nedenler: acik.length === 0 ? [] : [...new Set([...(paraRet === null ? [] : [paraRet]), ...acik.flatMap((x) => bekleyen.get(x.logoKayitNo) ?? x.neden ?? [])])],
  };
}

// 4515 R1: geçmiş fişin kartları ve miktarları (Logo miktarı ve sevkten kalan) firmanın açık CORE siparişinde varsa olası eşleşme.
async function olasiEslesme(db: Db, a: AynaKaydi): Promise<string | null> {
  const icerik = icerigi(a);
  const [b] = await baglamlar(db, [icerik], { firma: a.firma, donem: a.donem });
  const firmaId = b?.firma?.id ?? null;
  if (b === undefined || firmaId === null) return null;
  const kalemler = icerik.satirlar.flatMap((r) => {
    const kart = r.kod === null ? undefined : b.kartlar.get(r.kod);
    return kart === undefined || r.iptal ? [] : [...new Set([r.miktar, kalanMiktar(r.miktar, r.sevkEdilen)])].map((miktar) => ({ malzemeNo: kart.no, miktar }));
  });
  return acikSiparisEslesmesi(db, firmaId, kalemler);
}

// 4763 S5: sipariş olmuş belgenin Logo'daki değişikliğe ve iptale eşlenmesi; senkronu açan kişi adına, denetim kaydıyla.
const eslemeDenetimi = (db: Db, a: AynaKaydi & { coreId: number }, kisiId: number, govde: Record<string, unknown>): Promise<void> => denetimYaz(db, {
  kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'siparisler.yaz',
  parametre: { tur: 'satis-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo }, govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, siparisId: a.coreId, ...govde },
});
async function senkronKisisi(db: Db, kisiId: number): Promise<Kullanici> {
  const kullanici = await yetkiliKullanici(db, kisiId);
  if (kullanici === null) throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.yetkisiz);
  return kullanici;
}
async function terminDoldur(db: Db, a: AynaKaydi & { coreId: number }, terminler: ReadonlyMap<number, string>, kisiId: number): Promise<ReadonlySet<number>> {
  const dolan = await logodanTerminDoldur(db, await senkronKisisi(db, kisiId), a.coreId, terminler);
  if (dolan.size > 0) await eslemeDenetimi(db, a, kisiId, { islem: 'termin-doldur', logoSatirlari: [...dolan] });
  return dolan;
}
async function iptalEt(db: Db, a: AynaKaydi & { coreId: number }, kisiId: number, neden: string): Promise<{ engel: string | null }> {
  const r = await logodanSiparisIptal(db, await senkronKisisi(db, kisiId), a.coreId, neden);
  if (r.engel === null) await eslemeDenetimi(db, a, kisiId, { islem: 'iptal', neden });
  return r;
}
async function varOlanaBagla(db: Db, kullanici: Kullanici, a: AynaKaydi, siparisId: number, firmaId: number | null, simdi: Date): Promise<{ siparisNo: string }> {
  if (firmaId === null) throw cakisma(CIFT_SAYIM_ILETILERI.firmaYok);
  const yer = { firma: a.firma, donem: a.donem };
  const r = await logoKaydinaBagla(db, siparisId, { firmaId, logoKayitNo: String(a.logoKayitNo), yer });
  if (!(await ls.suphedenBagYaz(db, GIDEN_TURU, r.siraId, String(a.logoKayitNo), kullanici.id, simdi, yer))) throw cakisma(CIFT_SAYIM_ILETILERI.gonderiliyor);
  return { siparisNo: r.siparisNo };
}

export const SATIS_SIPARISI_TURU: OtomatikAlmaTurKaydi = {
  tur: 'satis-siparisi',
  yeniOku: listeOku,
  icerikOku,
  // Logo'da öneri durumundaki sipariş sevk edilebilir yapılınca alınsın diye içerik yeniden okunur.
  yenidenOkunur: (a) => a.logoDurumu !== LOGO_SATIS_SEVK_EDILEBILIR,
  coreBagi: async (db, b) => {
    const c = (await corelar(db, [b.logoKayitNo], { firma: b.firma, donem: b.donem })).get(b.logoKayitNo);
    return c === undefined ? null : { coreId: c.siparisId, coreNo: c.no };
  },
  degerlendir,
  ac,
  numaraAyir: siparisNoAyir,
  satirTamamla,
  gecmisAlinir: true,
  olasiEslesme,
  degisenleriOku,
  farkBelgesi: (ek) => {
    const i = ek['icerik'];
    return i === null || typeof i !== 'object' ? null : satisFarkBelgesi(i as SatisSiparisiIcerigi);
  },
  siparisSatirlari: logodanAlinanSatirlar,
  terminDoldur,
  iptalEt,
  bagAdaylari: async (db, firmaId) => (firmaId === null ? [] : logoBagsizSiparisler(db, firmaId)),
  varOlanaBagla,
  // 4635: fiş ve satır bazında Logo onay, sevk ve kapanma durumu.
  logoSatirDurumlari: (ek) => {
    const i = ek['icerik'];
    return i === null || typeof i !== 'object' ? null : satisSatirDurumlari(i as SatisSiparisiIcerigi);
  },
};
