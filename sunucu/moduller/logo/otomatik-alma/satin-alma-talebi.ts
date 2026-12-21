import type { Db } from '#cekirdek/db.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kisiAdlari, kullaniciYukle } from '../../kisiler/disari.ts';
import { logodanTalepAc, logoKaydinaBagliTalepler, talepLogoDevriniBagla, talepNumarasiCoredaMi } from '../../satin-alma/disari.ts';
import { belgeIceriginiAyikla } from '../belge-icerigi.ts';
import { BOS_DEGISEN_SAYFASI, degisenOku } from '../degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { donemdekiBaglar } from '../logodan-alma.ts';
import { baglamlar, talepDevirAdaylari, talepDevirSatirlari } from '../logodan-talep-alma.ts';
import { logodanTalepDegerlendir, SATIN_ALMA_TALEBI_ILETILERI, talepBekler, talepTuruOkunmamisMi } from '../logodan-talep-alma-kurallari.ts';
import { talepBasliklariniAyikla } from '../talep-fisi.ts';
import { DEVIR_BAGI_ILETILERI, devirBagla } from './devir-bagi.ts';
import { LogoOkumaHatasi, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, degisenImleci, logoDegismesi } from './kurallar.ts';
import type { AynaDegerlendirmesi, AynaIcerigi, DegisenOkunan, OtomatikAlmaTurKaydi, YeniOkunan } from './servis.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';
import * as s from './sorgular.ts';

// 4419 S3 (SENKRON): Logo satın alma talep fişinin tür kaydı. Başlıklar DemandFiche/list (imleçli, sayfalı), içerik belge içeriği
// (/api/Document/talep/{ref}: kalemler, karşılanan). Eşleşme 4268'in saf kuralı (logodanTalepDegerlendir) aynen; açma satin-alma
// logodanTalepAc (taslak talep, Logo kaydına bağlı; Logo'ya yazılmaz). Talepte CORE onay basamağı yoktur (Madde 3 a: onay beklemez). Yalnız GET.
const SAYFA_SINIRI = 50;
// Talep listesinin zarfı firma ve dönem taşımaz; değişenler ucunun zarfı taşır (satın alma siparişiyle aynı; VARSAYIM aynı yardımcı ayarı).
const DONEM_ANI = '2999-12-31T00:00:00Z';

async function listeOku(kopru: KopruIstemcisi, a: { since: number; from: string }): Promise<YeniOkunan> {
  const zarf = await degisenOku(kopru, 'satin-alma-talebi', DONEM_ANI, 0, a.from);
  if (zarf.tur !== 'basarili') throw new LogoOkumaHatasi(zarf.ileti);
  const { firma, donem } = zarf.veri;
  const sonuc: LogoBasligi[] = [];
  let since = a.since;
  for (let i = 0; i < SAYFA_SINIRI; i += 1) {
    const r = await kopru.ekOku(`/api/DemandFiche/list?since=${String(since)}&from=${encodeURIComponent(a.from)}`, talepBasliklariniAyikla);
    if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
    for (const b of r.veri.basliklar) {
      if (b.tarih === null) continue;
      sonuc.push({
        firma, donem, logoKayitNo: b.logicalRef, logoNo: b.no ?? `Logo kaydı ${String(b.logicalRef)}`, tarih: b.tarih.slice(0, 10), cariKodu: null,
        cariAdi: null, net: null, paraBirimi: null, logoDurumu: b.durum, degisme: null, ek: {},
      });
    }
    if (r.veri.sonraki === null) return { yer: { firma, donem }, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: true };
    since = r.veri.sonraki;
  }
  return { yer: { firma, donem }, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: false };
}

// 4515 madde 4: değişenler ucu (tek sayfa); zarf firma ve dönemi taşır. Ucu olmayan eski yardımcıda boş sayfa.
async function degisenleriOku(kopru: KopruIstemcisi, a: { after: string; since: number; from: string }): Promise<DegisenOkunan> {
  const r = await degisenOku(kopru, 'satin-alma-talebi', a.after, a.since, a.from, BOS_DEGISEN_SAYFASI);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  const basliklar = r.veri.kayitlar.map((b): LogoBasligi => ({
    firma: r.veri.firma, donem: r.veri.donem, logoKayitNo: b.logoKayitNo, logoNo: b.no, tarih: b.tarih, cariKodu: null,
    cariAdi: null, net: null, paraBirimi: null, logoDurumu: b.durum, degisme: logoDegismesi(b.degisme), ek: {},
  }));
  const son = r.veri.kayitlar.at(-1);
  const degisme = degisenImleci(son?.degisme ?? null);
  return { basliklar, imlec: son === undefined || degisme === null ? null : { degisme, ref: son.logoKayitNo }, devam: r.veri.sonraki !== null };
}

async function icerikOku(kopru: KopruIstemcisi, b: LogoBasligi): Promise<AynaIcerigi> {
  const r = await kopru.ekOku<LogoBelgeIcerigi | null>(`/api/Document/talep/${String(b.logoKayitNo)}`, (g) => belgeIceriginiAyikla(g, 'talep', false), null);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  if (r.veri === null) throw new LogoOkumaHatasi(SATIN_ALMA_TALEBI_ILETILERI.logodaYok);
  const satirlar: LogoAynaKalemi[] = r.veri.satirlar.map((x) => ({ kod: x.kod, ad: x.ad, miktar: x.miktar, birim: x.birim, birimFiyat: null, tutar: null, eksik: null, aciklama: x.aciklama ?? null,
    satirTuru: x.satirTuru ?? null,
  }));
  return { satirlar, ek: { icerik: r.veri }, logoDurumu: b.logoDurumu };
}

const icerigi = (a: AynaKaydi): LogoBelgeIcerigi => {
  const i = a.ek['icerik'];
  if (i === null || typeof i !== 'object') throw new LogoOkumaHatasi(SATIN_ALMA_TALEBI_ILETILERI.icerikYok);
  return i as LogoBelgeIcerigi;
};

const yeri = (a: AynaKaydi) => ({ firma: a.firma, donem: a.donem });
async function degerlendirme(db: Db, a: AynaKaydi, icerik: LogoBelgeIcerigi) {
  const [b] = await baglamlar(db, [icerik], yeri(a), a.ilkGorulme);
  return { ...logodanTalepDegerlendir(icerik, b!), devir: b!.devir ?? null, kartlar: b!.kartlar };
}

// 4540 (1): kalemlerin CORE eksiği; yalnız okur (devir bağı ve açma değerlendirmededir).
async function kalemEksikleri(db: Db, a: AynaKaydi): Promise<LogoAynaKalemi[]> {
  const d = await degerlendirme(db, a, icerigi(a));
  return a.satirlar.map((k, i) => ({ ...k, eksik: SATIN_ALMA_TALEBI_ILETILERI.kalemEksigi(d.kayit.satirlar[i]?.durum) }));
}

// Değerlendirme: 4268 kuralının eksikleri; Logo'da iptal edilmiş fiş alınmaz. Kalem eksikleri ayna kalemlerine yazılır.
async function degerlendir(db: Db, a: AynaKaydi): Promise<AynaDegerlendirmesi> {
  const icerik = icerigi(a);
  const d = await degerlendirme(db, a, icerik);
  await s.icerikYaz(db, a.id, { satirlar: a.satirlar.map((k, i) => ({ ...k, eksik: SATIN_ALMA_TALEBI_ILETILERI.kalemEksigi(d.kayit.satirlar[i]?.durum) })) });
  if (d.kayit.durum === 'iptal') return { alinir: false, durum: 'salt', nedenler: d.kayit.eksikler };
  // 4431 D2: devir bağı (talepte tedarikçi yok); bağlanırsa talep açılmaz, ayna "bagli".
  const bag = await devirBagla(db, 'satin-alma-talebi', {
    logoKayitNo: a.logoKayitNo, no: icerik.no, ilkGorulme: a.ilkGorulme, satirlar: talepDevirSatirlari(icerik, d.kartlar),
  }, yeri(a), await talepDevirAdaylari(db), (g, esle) => talepLogoDevriniBagla(db, g, esle));
  if (bag?.tur === 'bagli') return { alinir: false, durum: 'bagli', bag: { coreId: bag.coreId, coreNo: bag.coreNo } };
  if (bag?.tur === 'cakisti') return { alinir: false, durum: 'bekliyor', nedenler: [DEVIR_BAGI_ILETILERI.cakisti(bag.coreNo)] };
  const beklet = talepBekler({
    numaraCoreda: await talepNumarasiCoredaMi(db, [icerik.no ?? '']),
    bilinmeyenGonderimVar: (await s.sonucuBilinmeyenGidenler(db, 'talep')).length > 0,
  });
  if (d.devir !== null) beklet.push(SATIN_ALMA_TALEBI_ILETILERI.devir(d.devir));
  if (beklet.length > 0) return { alinir: false, durum: 'bekliyor', nedenler: beklet };
  return d.kalemler !== null ? { alinir: true } : { alinir: false, durum: 'salt', nedenler: d.kayit.eksikler };
}

// Anahtarı son açan kişi adına; kişinin satın alma yazma yetkisi yoksa alınmaz (satır nedeni yazar).
async function ac(db: Db, a: AynaKaydi, kisiId: number): Promise<{ coreId: number; coreNo: string }> {
  const kullanici = await kullaniciYukle(db, kisiId);
  if (kullanici === null || !islemVarMi(kullanici, 'satin-alma.yaz')) throw new LogoOkumaHatasi(SATIN_ALMA_TALEBI_ILETILERI.yetkisiz);
  const icerik = icerigi(a);
  const d = await degerlendirme(db, a, icerik);
  if (d.kalemler === null) throw new LogoOkumaHatasi(SATIN_ALMA_TALEBI_ILETILERI.icerikYok);
  const ad = (await kisiAdlari(db, [kisiId])).get(kisiId) ?? `#${String(kisiId)}`;
  const r = await logodanTalepAc(db, kullanici, {
    logoKayitNo: icerik.logoKayitNo, logoNo: d.kayit.no, logoTarihi: icerik.tarih, projeId: d.projeId, kalemler: d.kalemler,
    kaynak: `${OTOMATIK_ALMA_KAYNAGI} (${ad})`, yer: yeri(a),
  }, () => undefined);
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'satin-alma.yaz',
    parametre: { tur: 'satin-alma-talebi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, talepId: r.id, talepNo: r.no, kalemSayisi: r.kalemSayisi },
  });
  return { coreId: r.sayiId, coreNo: r.no };
}

export const SATIN_ALMA_TALEBI_TURU: OtomatikAlmaTurKaydi = {
  tur: 'satin-alma-talebi',
  yeniOku: listeOku,
  icerikOku,
  // 4429: bağ yalnız aynı firma ve dönemde sayılır (yeni dönemde aynı kayıt numarası başka fiştir).
  coreBagi: async (db, b) => {
    const [t] = await donemdekiBaglar(db, 'satin-alma-talebi', (await logoKaydinaBagliTalepler(db, [b.logoKayitNo])).get(b.logoKayitNo) ?? [],
      { firma: b.firma, donem: b.donem });
    return t === undefined ? null : { coreId: t.sayiId, coreNo: t.no };
  },
  degerlendir,
  ac,
  // 4667: eski yardımcının okuduğu içerikte satır türü yok (hizmet satırı yanlış malzemeyle görünebilir); yeni yardımcı gelene kadar yeniden
  // okunur, türler gelince durur. Aynada kalan içerik yanlış malzeme adıyla kalmaz.
  icerikEski: (a) => {
    const i = a.ek['icerik'];
    return i !== null && typeof i === 'object' && talepTuruOkunmamisMi(i as LogoBelgeIcerigi);
  },
  // 4515: geçmiş talep "CORE'a al" ile taslak talep olur (hareket yok); çift sayım koruması devir bağıdır (bagli/bekliyor).
  gecmisAlinir: true,
  degisenleriOku,
  kalemEksikleri,
};
