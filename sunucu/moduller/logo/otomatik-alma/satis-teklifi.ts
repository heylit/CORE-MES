import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import type { TeklifEkleVerisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kullaniciYukle } from '../../kisiler/disari.ts';
import { logoCarisiOlanFirmalar } from '../../musteri-tedarikci/disari.ts';
import {
  acikTeklifEslesmesi, logoBagsizTeklifler, logoTeklifSiraFirmalari, logodanAlinanTeklifSatirlari, logodanTeklifAc, teklifiLogoKaydinaBagla, teklifNoAyir, teklifNoVarMi, teklifRetleri,
} from '../../siparisler/disari.ts';
import { belgeIceriginiAyikla } from '../belge-icerigi.ts';
import { BOS_DEGISEN_SAYFASI, degisenOku, satisTeklifListesiOku, type DegisenBasligi } from '../degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { kartlar, teklifCorelari } from '../logodan-alma.ts';
import { LOGODAN_ALMA_ILETILERI } from '../logodan-alma-kurallari.ts';
import { LOGO_DOVIZ_TURLERI } from '../kurallar.ts';
import * as ls from '../sorgular.ts';
import { teklifFarkBelgesi } from './fark-kurallari.ts';
import {
  CIFT_SAYIM_ILETILERI, LogodaYokHatasi, LogoOkumaHatasi, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, SATIS_TEKLIFI_ILETILERI, coreNumarasi, degisenImleci, logoDegismesi, logoTeklifiDegerlendir,
} from './kurallar.ts';
import type { AynaDegerlendirmesi, AynaIcerigi, DegisenOkunan, OtomatikAlmaTurKaydi, YeniOkunan } from './servis.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';
import * as s from './sorgular.ts';

// 4422 D4 (SENKRON S4): Logo satış teklifinin tür kaydı. Liste SalesOffer/list (4419 S5, imleçli, sayfalı), içerik Document/teklif/{ref}
// (4172-6). Logo'da satış teklifi firma tablosudur (dönemsiz); zarf açık dönemi taşır, ayna dönemi sabit 1 yazılır (dönem değişince aynı teklif
// aynaya ikinci kez girmesin, imleç sıfırlanmasın). Logo'ya yazılmaz.
const SAYFA_SINIRI = 50;
const AYNA_DONEMI = 1;
const GIDEN_TURU = 'siparisler-teklifi';
const PARA = Object.fromEntries(Object.entries(LOGO_DOVIZ_TURLERI).map(([k, v]) => [v, k])) as Record<number, string>;

const baslikCevir = (firma: number, b: DegisenBasligi): LogoBasligi => ({
  firma, donem: AYNA_DONEMI, logoKayitNo: b.logoKayitNo, logoNo: b.no, tarih: b.tarih, cariKodu: b.cariKodu, cariAdi: b.cariAdi,
  net: b.net, paraBirimi: b.dovizTuru === null || b.dovizTuru === 0 ? 'TRY' : PARA[b.dovizTuru] ?? null, logoDurumu: b.durum,
  degisme: logoDegismesi(b.degisme), ek: { iptal: b.iptal },
});

async function listeOku(kopru: KopruIstemcisi, a: { since: number; from: string }): Promise<YeniOkunan> {
  const sonuc: LogoBasligi[] = [];
  let yer: YeniOkunan['yer'] = null;
  let since = a.since;
  for (let i = 0; i < SAYFA_SINIRI; i += 1) {
    const r = await satisTeklifListesiOku(kopru, since, a.from);
    if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
    yer ??= { firma: r.veri.firma, donem: AYNA_DONEMI };
    for (const b of r.veri.kayitlar) sonuc.push(baslikCevir(r.veri.firma, b));
    if (r.veri.sonraki === null) return { yer, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: true };
    since = r.veri.sonraki;
  }
  return { yer, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: false };
}

// 4515 madde 4: değişenler ucu (tek sayfa); teklif firma tablosudur, dönem sabit.
async function degisenleriOku(kopru: KopruIstemcisi, a: { after: string; since: number; from: string }): Promise<DegisenOkunan> {
  const r = await degisenOku(kopru, 'satis-teklifi', a.after, a.since, a.from, BOS_DEGISEN_SAYFASI);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  const son = r.veri.kayitlar.at(-1);
  const degisme = degisenImleci(son?.degisme ?? null);
  return {
    basliklar: r.veri.kayitlar.map((b) => baslikCevir(r.veri.firma, b)),
    imlec: son === undefined || degisme === null ? null : { degisme, ref: son.logoKayitNo }, devam: r.veri.sonraki !== null,
  };
}

async function icerikOku(kopru: KopruIstemcisi, b: LogoBasligi): Promise<AynaIcerigi> {
  const r = await kopru.ekOku<LogoBelgeIcerigi | null>(`/api/Document/teklif/${String(b.logoKayitNo)}`, (g) => belgeIceriginiAyikla(g, 'teklif', true), null);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  if (r.veri === null) throw new LogodaYokHatasi(SATIS_TEKLIFI_ILETILERI.logodaYok);
  const satirlar: LogoAynaKalemi[] = r.veri.satirlar.map((x) => ({
    kod: x.kod, ad: x.ad, miktar: x.miktar, birim: x.birim, birimFiyat: x.fiyat, tutar: x.tutar, eksik: null,
  }));
  return { satirlar, ek: { icerik: r.veri } };
}

const icerigi = (a: AynaKaydi): LogoBelgeIcerigi => {
  const i = a.ek['icerik'];
  if (i === null || typeof i !== 'object') throw new LogoOkumaHatasi(SATIS_TEKLIFI_ILETILERI.icerikYok);
  return i as LogoBelgeIcerigi;
};

async function baglam(db: Db, t: LogoBelgeIcerigi) {
  const firmalar = t.cariKodu === null ? new Map() : await logoCarisiOlanFirmalar(db, [t.cariKodu]);
  const firma = t.cariKodu === null ? null : firmalar.get(t.cariKodu.trim().toUpperCase()) ?? null;
  const paraBirimi = t.dovizTuru === null || t.dovizTuru === 0 ? 'TRY' : PARA[t.dovizTuru] ?? null;
  const kartHaritasi = await kartlar(db, t.satirlar.flatMap((x) => (x.kod === null ? [] : [x.kod])));
  const retler = await teklifRetleri(db, firma?.id ?? null, t.satirlar.map((x) => ({ malzemeNo: x.kod === null ? null : kartHaritasi.get(x.kod)?.no ?? null, miktar: x.miktar })));
  const kartsizSatirlar = new Set(retler.satirlar.flatMap((r, i) => (r === null ? [] : [i])));
  const firmaEksigi = t.cariKodu === null ? LOGODAN_ALMA_ILETILERI.cariYok
    : firma === null ? LOGODAN_ALMA_ILETILERI.firmaYok(t.cariKodu)
      : !firma.aktif ? LOGODAN_ALMA_ILETILERI.firmaPasif(firma.ad) : retler.firma === null ? null : `${firma.ad}: ${retler.firma}`;
  const d = logoTeklifiDegerlendir(
    { no: t.no, iptal: t.iptal, dovizTuru: t.dovizTuru, kur: t.kur, satirlar: t.satirlar },
    { firmaVar: firma !== null && firma.aktif, firmaEksigi, kartlar: kartHaritasi, kartsizSatirlar, paraBirimi, paraEksigi: paraBirimi === null ? LOGODAN_ALMA_ILETILERI.para(t.dovizTuru ?? 0) : null },
  );
  return { firmaId: firma === null ? null : firma.id as number, d, kartHaritasi, kartsizSatirlar };
}

// 4763: eksiği giderilebilecek teklif CORE numarasıyla bekler; teklif müşteriye tek belge olarak verildiğinden kısmen açılmaz.
async function degerlendir(db: Db, a: AynaKaydi): Promise<AynaDegerlendirmesi> {
  const t = icerigi(a);
  const { firmaId, d, kartHaritasi, kartsizSatirlar } = await baglam(db, t);
  // 4552: kartsız kalem teklifi durdurmaz (tanım satırı olur); listede yine de "kart yok" görünür, satırdan CORE'a alınabilsin.
  await s.icerikYaz(db, a.id, {
    satirlar: a.satirlar.map((k, i) => ({
      ...k,
      eksik: d.kalemEksikleri[i] ?? (k.kod !== null && kartHaritasi.get(k.kod)?.aktif !== true ? SATIS_TEKLIFI_ILETILERI.kartYokTanim
        : kartsizSatirlar.has(i) ? SATIS_TEKLIFI_ILETILERI.kartGirmezTanim : null),
    })),
  });
  if (t.iptal) return { alinir: false, durum: 'iptal', nedenler: [SATIS_TEKLIFI_ILETILERI.iptal] };
  if (!d.bekler) return { alinir: false, durum: 'salt', nedenler: d.eksikler };
  const suphe = a.ciftSayimOnayli ? [] : await cifteSayim(db, t, firmaId);
  if (suphe.length > 0) return { alinir: false, durum: 'bekliyor', nedenler: suphe };
  return d.taslak !== null ? { alinir: true } : { alinir: false, durum: 'salt', nedenler: d.eksikler, numaraAyrilir: true };
}
// Numara CORE'da bir teklifin numarası ya da firmaya sonucu bilinmeyen teklif gönderimi var: kişi karar verene kadar alınmaz.
async function cifteSayim(db: Db, t: LogoBelgeIcerigi, firmaId: number | null): Promise<string[]> {
  const numaralar = [t.no, t.belgeNo].flatMap((n) => (n === null ? [] : [coreNumarasi(n)]));
  let numaraCoreda = false;
  for (const n of numaralar) if (await teklifNoVarMi(db, n)) numaraCoreda = true;
  const bilinmeyen = firmaId === null ? [] : await logoTeklifSiraFirmalari(db, await s.sonucuBilinmeyenGidenler(db, GIDEN_TURU));
  return [
    ...(numaraCoreda ? [SATIS_TEKLIFI_ILETILERI.numaraCoreda] : []),
    ...(firmaId !== null && bilinmeyen.includes(firmaId) ? [SATIS_TEKLIFI_ILETILERI.bilinmeyenGonderim] : []),
  ];
}

// Teklif "verildi" açılır (tek sürüm, Logo fiyatlarıyla), anahtarı son açan kişi adına; kişinin teklif yazma ve fiyat görme yetkisi yoksa alınmaz.
async function ac(db: Db, a: AynaKaydi, kisiId: number): Promise<{ coreId: number; coreNo: string }> {
  const kullanici = await kullaniciYukle(db, kisiId);
  if (kullanici === null || !islemVarMi(kullanici, 'siparisler.yaz') || !islemVarMi(kullanici, 'siparisler.fiyat-oku')) {
    throw new LogoOkumaHatasi(SATIS_TEKLIFI_ILETILERI.yetkisiz);
  }
  const t = icerigi(a);
  const { firmaId, d } = await baglam(db, t);
  if (d.taslak === null || firmaId === null) throw new LogoOkumaHatasi(d.eksikler.join(' ') || SATIS_TEKLIFI_ILETILERI.icerikYok);
  const r = await logodanTeklifAc(db, kullanici, {
    teklif: {
      firmaId, baslik: `Logo teklifi ${a.logoNo}`.slice(0, 200), // PARA yalnız LOGO_DOVIZ_TURLERI anahtarlarını (USD, EUR) ve TRY verir; hepsi CORE para birimidir.
      paraBirimi: d.taslak.paraBirimi as TeklifEkleVerisi['paraBirimi'], istenenTarih: null, aciklama: null,
      satirlar: d.taslak.satirlar.map((x) => ({ ...x, yerlilikOrani: null, siparisBirimiId: null })),
    },
    birimFiyatlar: d.taslak.birimFiyatlar, kdvOrani: d.taslak.kdvOrani, gecerlilik: null, aciklama: `Logo'dan alındı: ${a.logoNo}.`,
    logoKayitNo: String(a.logoKayitNo), logoYeri: { firma: a.firma, donem: null }, satirKayitNolari: t.satirlar.map((x) => x.logoKayitNo),
    ...(a.ayrilanNo === null ? {} : { ayrilanNo: a.ayrilanNo }),
  });
  const simdi = new Date();
  await ls.elleBagYaz(db, GIDEN_TURU, r.siraId, String(a.logoKayitNo), kisiId, simdi, { firma: a.firma, donem: null });
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'siparisler.yaz',
    parametre: { tur: 'satis-teklifi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, teklifId: r.teklif.id, teklifNo: r.teklif.no, durum: r.teklif.durum },
  });
  return { coreId: r.teklif.id, coreNo: r.teklif.no };
}

// 4515 R1: geçmiş teklifin kartları ve miktarları firmanın açık CORE teklifinde varsa olası eşleşme.
async function olasiEslesme(db: Db, a: AynaKaydi): Promise<string | null> {
  const t = icerigi(a);
  const firmaId = t.cariKodu === null ? null : (await logoCarisiOlanFirmalar(db, [t.cariKodu])).get(t.cariKodu.trim().toUpperCase())?.id ?? null;
  if (firmaId === null) return null;
  const kartHaritasi = await kartlar(db, t.satirlar.flatMap((x) => (x.kod === null ? [] : [x.kod])));
  const kalemler = t.satirlar.flatMap((r) => {
    const kart = r.kod === null ? undefined : kartHaritasi.get(r.kod);
    return kart === undefined ? [] : [{ malzemeNo: kart.no, miktar: r.miktar }];
  });
  return acikTeklifEslesmesi(db, firmaId, kalemler);
}

async function varOlanaBagla(db: Db, kullanici: Kullanici, a: AynaKaydi, teklifId: number, firmaId: number | null, simdi: Date): Promise<{ siparisNo: string }> {
  if (firmaId === null) throw cakisma(CIFT_SAYIM_ILETILERI.firmaYok);
  const r = await teklifiLogoKaydinaBagla(db, teklifId, { firmaId, logoKayitNo: String(a.logoKayitNo) });
  const yer = { firma: a.firma, donem: null };
  if (!(await ls.suphedenBagYaz(db, GIDEN_TURU, r.siraId, String(a.logoKayitNo), kullanici.id, simdi, yer))) throw cakisma(CIFT_SAYIM_ILETILERI.gonderiliyor);
  return { siparisNo: r.no };
}

export const SATIS_TEKLIFI_TURU: OtomatikAlmaTurKaydi = {
  tur: 'satis-teklifi',
  yeniOku: listeOku,
  icerikOku,
  coreBagi: async (db, b) => {
    const c = (await teklifCorelari(db, [b.logoKayitNo], b.firma)).get(b.logoKayitNo);
    return c === undefined ? null : { coreId: c.teklifId, coreNo: c.no };
  },
  degerlendir,
  ac,
  numaraAyir: teklifNoAyir,
  farkBelgesi: (ek) => {
    const i = ek['icerik'];
    return i === null || typeof i !== 'object' ? null : teklifFarkBelgesi(i as LogoBelgeIcerigi);
  },
  siparisSatirlari: logodanAlinanTeklifSatirlari,
  // Teklifin "iptal" durumu yoktur; reddedildi saymak satış sonucunu değiştirirdi. Teklif değişmez, kişi uyarılır.
  iptalEt: () => Promise.resolve({ engel: SATIS_TEKLIFI_ILETILERI.verilmis }),
  bagAdaylari: async (db, firmaId) => (firmaId === null ? [] : logoBagsizTeklifler(db, firmaId)),
  varOlanaBagla,
  gecmisAlinir: true,
  olasiEslesme,
  degisenleriOku,
};
