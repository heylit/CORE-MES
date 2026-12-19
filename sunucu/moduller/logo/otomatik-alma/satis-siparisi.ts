import type { Db } from '#cekirdek/db.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kullaniciYukle } from '../../kisiler/disari.ts';
import { acikSiparisEslesmesi, logoSiraFirmalari, siparisNoVarMi } from '../../siparisler/disari.ts';
import { BOS_DEGISEN_SAYFASI, degisenOku } from '../degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { baglamlar, corelar, logodanSiparisAcOkunmus } from '../logodan-alma.ts';
import { logodanAlmaDegerlendir } from '../logodan-alma-kurallari.ts';
import { kalanMiktar } from '../logodan-talep-alma-kurallari.ts';
import {
  satisSiparisiIceriginiAyikla, satisSiparisiIcerikYolu, satisSiparisiListesiYolu, satisSiparisiSayfasiniAyikla, type SatisSiparisiIcerigi,
} from '../satis-siparisi-sozlesmesi.ts';
import { satisSatirDurumlari, LOGO_SATIS_SEVK_EDILEBILIR, LogoOkumaHatasi, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, coreNumarasi, degisenImleci, logoDegismesi, SATIS_SIPARISI_ILETILERI, kalemEksigi, satisSiparisiBekler } from './kurallar.ts';
import type { AynaDegerlendirmesi, AynaIcerigi, DegisenOkunan, OtomatikAlmaTurKaydi, YeniOkunan } from './servis.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';
import * as s from './sorgular.ts';

// 4422 D2 (SENKRON S2): Logo satış siparişinin tür kaydı. Liste SalesOrder/list (imleçli, sayfalı), içerik SalesOrder/{no}/content;
// eşleşme 4174 kuralı (logodanAlmaDegerlendir) aynen; yalnız Logo'da "sevk edilebilir" sipariş alınır. Logo'ya yazılmaz.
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
  if (r.veri === null) throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.logodaYok);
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

// Değerlendirme: 4174 kuralının eksikleri; Logo'da sevk edilebilir değilse bekler; çift sayım şüphesi (numara CORE'da var ya da firmaya
// sonucu bilinmeyen gönderim) "bekliyor". Kalem eksikleri ayna kalemlerine yazılır (ayrıntıda "CORE kartı" sütunu).
async function degerlendir(db: Db, a: AynaKaydi): Promise<AynaDegerlendirmesi> {
  const icerik = icerigi(a);
  const [b] = await baglamlar(db, [icerik], { firma: a.firma, donem: a.donem });
  const d = logodanAlmaDegerlendir(icerik, b!, false);
  await s.icerikYaz(db, a.id, { satirlar: a.satirlar.map((k, i) => ({ ...k, eksik: kalemEksigi(d.kayit.satirlar[i]?.durum) })) });
  const numaraCoreda = (await siparisNoVarMi(db, coreNumarasi(icerik.siparisNo)))
    || (icerik.belgeNo !== null && await siparisNoVarMi(db, coreNumarasi(icerik.belgeNo)));
  const firmaId = b!.firma?.id ?? null;
  const bilinmeyenFirmalar = firmaId === null ? [] : await logoSiraFirmalari(db, await s.sonucuBilinmeyenGidenler(db, 'siparisler-siparisi'));
  const bekler = satisSiparisiBekler({ numaraCoreda, bilinmeyenGonderimVar: firmaId !== null && bilinmeyenFirmalar.includes(firmaId) });
  if (bekler.length > 0) return { alinir: false, durum: 'bekliyor', nedenler: bekler };
  const nedenler = [...(icerik.durum === LOGO_SATIS_SEVK_EDILEBILIR ? [] : [SATIS_SIPARISI_ILETILERI.oneri]), ...d.kayit.eksikler];
  return nedenler.length === 0 && d.govde !== null ? { alinir: true } : { alinir: false, durum: 'salt', nedenler };
}

// Hep taslak (4422 Madde 1 b), anahtarı son açan kişi adına; kişinin sipariş açma ve fiyat görme yetkisi yoksa alınmaz (satır nedeni yazar).
async function ac(db: Db, a: AynaKaydi, kisiId: number): Promise<{ coreId: number; coreNo: string }> {
  const kullanici = await kullaniciYukle(db, kisiId);
  if (kullanici === null || !islemVarMi(kullanici, 'siparisler.yaz') || !islemVarMi(kullanici, 'siparisler.fiyat-oku')) {
    throw new LogoOkumaHatasi(SATIS_SIPARISI_ILETILERI.yetkisiz);
  }
  const r = await logodanSiparisAcOkunmus(db, kullanici, icerigi(a), new Date(), { firma: a.firma, donem: a.donem });
  // Ortada uç yok: denetim kaydı kaynağı ve kimin adına açıldığını taşır (aynı transaction; açma geri alınırsa kayıt da geri alınır).
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'siparisler.yaz',
    parametre: { tur: 'satis-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, siparisId: r.siparisId, siparisNo: r.siparisNo, durum: 'taslak' },
  });
  return { coreId: r.siparisId, coreNo: r.siparisNo };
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
  gecmisAlinir: true,
  olasiEslesme,
  degisenleriOku,
  // 4635: fiş ve satır bazında Logo onay, sevk ve kapanma durumu.
  logoSatirDurumlari: (ek) => {
    const i = ek['icerik'];
    return i === null || typeof i !== 'object' ? null : satisSatirDurumlari(i as SatisSiparisiIcerigi);
  },
};
