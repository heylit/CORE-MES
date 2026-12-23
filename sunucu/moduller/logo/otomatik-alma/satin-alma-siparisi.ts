import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kisiAdlari, kullaniciYukle } from '../../kisiler/disari.ts';
import { logoCarisiOlanFirmalar } from '../../musteri-tedarikci/disari.ts';
import { projeKoduIleBul } from '../../projeler/disari.ts';
import {
  logoBagliAcikSiparisler, logoBagsizSiparisler, logodanAlinanSatirlar, logodanSiparisAc, logodanSiparisIptal, logodanSiparisSatiriEkle, logodanSiparisTerminDoldur,
  logoKaydinaBagla, logoKaydinaBagliSiparisler, siparisLogoDevriniBagla, siparisNoAyir, siparisNumarasiCoredaMi,
  siparissizAcikTalepKalemleri, siparisVeGrupFirmalari,
} from '../../satin-alma/disari.ts';
import { belgeIceriginiAyikla } from '../belge-icerigi.ts';
import { BOS_DEGISEN_SAYFASI, degisenOku } from '../degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { siparisIcerigiAyikla, type LogoSiparisIcerigi } from '../kurallar.ts';
import { devirOlabilir, donemdekiBaglar, kartlar } from '../logodan-alma.ts';
import {
  eksikSatirMi, LOGO_SIPARIS_SEVK_EDILEBILIR, LOGODAN_SATIN_ALMA_ILETILERI, logodanSatinAlmaDegerlendir, satinAlmaEkleriniAyikla, satinAlmaParaBirimi,
  satinAlmaSatirlari, SATIN_ALMA_SIPARISI_ILETILERI, type SatinAlmaIcerigi, type SatinAlmaSatiri,
} from '../logodan-satin-alma-kurallari.ts';
import { satinAlmaBasliklariniAyikla } from '../satin-alma-siparisi.ts';
import { DEVIR_BAGI_ILETILERI, devirBagla } from './devir-bagi.ts';
import * as ls from '../sorgular.ts';
import { satinAlmaFarkBelgesi } from './fark-kurallari.ts';
import { CIFT_SAYIM_ILETILERI, LogodaYokHatasi, LogoOkumaHatasi, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, degisenImleci, logoDegismesi, SATIR_BEKLIYOR, SATIS_SIPARISI_ILETILERI, satisSiparisiBekler } from './kurallar.ts';
import type { AynaDegerlendirmesi, AynaIcerigi, DegisenOkunan, OtomatikAlmaTurKaydi, SatirTamamlama, YeniOkunan } from './servis.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';
import * as s from './sorgular.ts';

// 4419 S1 (SENKRON): Logo satın alma siparişinin tür kaydı. Başlıklar PurchaseOrder/list (imleçli, sayfalı), içerik belge içeriği
// (/api/Document/satin-alma-siparisi/{ref}: tutar, sevk, satır türü) ve sipariş içeriği (/api/PurchaseOrder/{no}/content: satır termini).
// Eşleşme saf kuraldadır (logodanSatinAlmaDegerlendir). 4763: başlığı tam sipariş tam satırlarıyla açılır, eksik satır aynada bekler; başlığı
// eksik ya da öneri sipariş ayrılmış CORE numarasıyla aynada bekler. Açma satin-alma logodanSiparisAc (onaysız, Madde 3 a); Logo'ya
// yazılmaz. Yalnız GET.
const SAYFA_SINIRI = 50;
// Satın alma listesinin zarfı firma ve dönem taşımaz; değişenler ucunun zarfı taşır. Sonrası olmayan bir anla boş sayfa istenir (tek küçük GET).
// VARSAYIM: yardımcı aynı firma ve dönemi okur (tek ayar dosyası, Ayar.cs FirmaNo/DonemNo).
const DONEM_ANI = '2999-12-31T00:00:00Z';

async function listeOku(kopru: KopruIstemcisi, a: { since: number; from: string }): Promise<YeniOkunan> {
  const zarf = await degisenOku(kopru, 'satin-alma-siparisi', DONEM_ANI, 0, a.from);
  if (zarf.tur !== 'basarili') throw new LogoOkumaHatasi(zarf.ileti);
  const { firma, donem } = zarf.veri;
  const sonuc: LogoBasligi[] = [];
  let since = a.since;
  for (let i = 0; i < SAYFA_SINIRI; i += 1) {
    const r = await kopru.ekOku(`/api/PurchaseOrder/list?since=${String(since)}&from=${encodeURIComponent(a.from)}`, satinAlmaBasliklariniAyikla);
    if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
    for (const b of r.veri.basliklar) {
      // Liste from gününden sonrasını verir; tarihsiz başlık gelmez (gelirse aynaya yazılamaz, atlanır).
      if (b.tarih === null) continue;
      sonuc.push({
        firma, donem, logoKayitNo: b.logicalRef, logoNo: b.no ?? `Logo kaydı ${String(b.logicalRef)}`, tarih: b.tarih.slice(0, 10), cariKodu: b.cariKodu,
        cariAdi: null, net: b.net === null ? null : String(b.net), paraBirimi: null, logoDurumu: b.durum, degisme: null, ek: { iptal: b.iptal },
      });
    }
    if (r.veri.sonraki === null) return { yer: { firma, donem }, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: true };
    since = r.veri.sonraki;
  }
  return { yer: { firma, donem }, basliklar: sonuc.sort((x, y) => x.logoKayitNo - y.logoKayitNo), eksiksiz: false };
}

// 4515 madde 4: değişenler ucu (tek sayfa); zarf firma ve dönemi taşır. Ucu olmayan eski yardımcıda boş sayfa.
async function degisenleriOku(kopru: KopruIstemcisi, a: { after: string; since: number; from: string }): Promise<DegisenOkunan> {
  const r = await degisenOku(kopru, 'satin-alma-siparisi', a.after, a.since, a.from, BOS_DEGISEN_SAYFASI);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  const basliklar = r.veri.kayitlar.map((b): LogoBasligi => ({
    firma: r.veri.firma, donem: r.veri.donem, logoKayitNo: b.logoKayitNo, logoNo: b.no, tarih: b.tarih, cariKodu: b.cariKodu,
    cariAdi: null, net: b.net, paraBirimi: null, logoDurumu: b.durum, degisme: logoDegismesi(b.degisme), ek: { iptal: b.iptal },
  }));
  const son = r.veri.kayitlar.at(-1);
  const degisme = degisenImleci(son?.degisme ?? null);
  return { basliklar, imlec: son === undefined || degisme === null ? null : { degisme, ref: son.logoKayitNo }, devam: r.veri.sonraki !== null };
}

async function icerikOku(kopru: KopruIstemcisi, b: LogoBasligi): Promise<AynaIcerigi> {
  const r = await kopru.ekOku<SatinAlmaIcerigi | null>(`/api/Document/satin-alma-siparisi/${String(b.logoKayitNo)}`,
    (g) => satinAlmaEkleriniAyikla(g, belgeIceriginiAyikla(g, 'satin-alma-siparisi', true)), null);
  if (r.tur !== 'basarili') throw new LogoOkumaHatasi(r.ileti);
  if (r.veri === null) throw new LogodaYokHatasi(SATIN_ALMA_SIPARISI_ILETILERI.logodaYok);
  // Termin yalnız sipariş içeriğinde gelir (Logo ORFLINE.DUEDATE); okunamazsa terminsiz kalır, değerlendirme eksik yazar.
  const p = r.veri.no === null ? null : await kopru.ekOku<LogoSiparisIcerigi | null>(`/api/PurchaseOrder/${encodeURIComponent(r.veri.no)}/content`, siparisIcerigiAyikla, null);
  const icerik = p?.tur === 'basarili' && p.veri !== null && p.veri.ref === r.veri.logoKayitNo ? p.veri : null;
  const terminler = icerik === null ? null : Object.fromEntries(icerik.satirlar.map((x) => [String(x.ref), x.termin]));
  // 4552: satır açıklaması da sipariş içeriğindedir (Logo LINEEXP); okunamazsa kalem açıklamasız kalır.
  const aciklamalar = new Map(icerik?.satirlar.map((x) => [x.ref, x.aciklama]) ?? []);
  const satirlar: LogoAynaKalemi[] = r.veri.satirlar.map((x) => ({
    kod: x.kod, ad: x.ad, miktar: x.miktar, birim: x.birim, birimFiyat: x.fiyat, tutar: x.tutar, eksik: null, aciklama: aciklamalar.get(x.logoKayitNo) ?? null,
  }));
  return { satirlar, ek: { icerik: r.veri, terminler }, logoDurumu: r.veri.durum };
}

const icerigi = (a: AynaKaydi): { icerik: SatinAlmaIcerigi; terminler: Record<string, string | null> | null } => {
  const i = a.ek['icerik'];
  if (i === null || typeof i !== 'object') throw new LogoOkumaHatasi(SATIN_ALMA_SIPARISI_ILETILERI.icerikYok);
  const t = a.ek['terminler'];
  return { icerik: i as SatinAlmaIcerigi, terminler: t !== null && typeof t === 'object' ? t as Record<string, string | null> : null };
};

function terminYenidenOkunur(a: AynaKaydi): boolean {
  const t = a.ek['terminler'];
  if (t === null || typeof t !== 'object') return true;
  return Object.values(t as Record<string, string | null>).some((x) => x === null || x < a.tarih);
}

// Çift sayım şüphesi (SENKRON kesin cevaplar 2): Logo numarası CORE'un bir sipariş ya da grup numarasıysa ya da bu firmaya sonucu bilinmeyen
// CORE sipariş gönderimi varsa alınmaz, "bekliyor".
async function bekler(db: Db, icerik: SatinAlmaIcerigi, firmaId: number | null): Promise<string[]> {
  const numaraCoreda = await siparisNumarasiCoredaMi(db, [icerik.no ?? '', icerik.belgeNo ?? '']);
  if (firmaId === null) return satisSiparisiBekler({ numaraCoreda, bilinmeyenGonderimVar: false });
  const firmalar = await siparisVeGrupFirmalari(db, await s.sonucuBilinmeyenGidenler(db, 'siparis'), await s.sonucuBilinmeyenGidenler(db, 'siparis-grubu'));
  return satisSiparisiBekler({ numaraCoreda, bilinmeyenGonderimVar: firmalar.includes(firmaId) });
}

async function baglam(db: Db, icerik: SatinAlmaIcerigi) {
  const firmalar = icerik.cariKodu === null ? new Map() : await logoCarisiOlanFirmalar(db, [icerik.cariKodu]);
  const firma = icerik.cariKodu === null ? null : firmalar.get(icerik.cariKodu.trim().toUpperCase()) ?? null;
  const kartHaritasi = await kartlar(db, icerik.satirlar.flatMap((r) => (r.kod === null ? [] : [r.kod])));
  const acik = await siparissizAcikTalepKalemleri(db, [...new Set([...kartHaritasi.values()].map((k) => k.no))]);
  const kodu = new Map([...kartHaritasi.values()].map((k) => [k.no, k.kod]));
  return {
    firma: firma === null ? null : { id: firma.id, ad: firma.ad, aktif: firma.aktif },
    kartlar: kartHaritasi, core: null,
    acikTalepler: acik.map((x) => ({ talepId: x.talepId, no: x.no, malzemeKodu: kodu.get(x.malzemeNo)! })),
  };
}

const eksikleriyle = (kalemler: readonly LogoAynaKalemi[], satirlar: readonly SatinAlmaSatiri[]): LogoAynaKalemi[] =>
  kalemler.map((k, i) => ({ ...k, eksik: SATIN_ALMA_SIPARISI_ILETILERI.kalemEksigi(satirlar[i]?.durum) }));

// 4540 (1): geçmiş siparişin içeriği okununca kalemlerin CORE eksiği (yalnız okur; açmaz, bağlamaz).
async function kalemEksikleri(db: Db, a: AynaKaydi): Promise<LogoAynaKalemi[]> {
  const { icerik } = icerigi(a);
  return eksikleriyle(a.satirlar, satinAlmaSatirlari(icerik, (await baglam(db, icerik)).kartlar, null));
}

// Bu fiş CORE'da başka kaynaktan var mı: devirse bağlanır, şüpheliyse bekler; yoksa null.
async function cifteSayim(
  db: Db, a: AynaKaydi, icerik: SatinAlmaIcerigi, firma: { id: number } | null, satirlar: readonly SatinAlmaSatiri[],
): Promise<AynaDegerlendirmesi | null> {
  const acik = await logoBagliAcikSiparisler(db, firma?.id ?? null);
  // 4431 D2: devir bağı yalnız aynı tedarikçide (aday sorgusu firmayla süzülü); bağlanırsa sipariş alınmaz, ayna "bagli".
  if (firma !== null) {
    const bag = await devirBagla(db, 'satin-alma-siparisi', {
      logoKayitNo: a.logoKayitNo, no: icerik.no, ilkGorulme: a.ilkGorulme,
      satirlar: satirlar.map((x) => ({ anahtar: String(x.logoKayitNo), malzemeNo: x.malzemeNo, miktar: x.miktar, kalan: x.kalan })),
    }, { firma: a.firma, donem: a.donem }, acik, (g, esle) => siparisLogoDevriniBagla(db, firma.id, g, esle));
    if (bag?.tur === 'bagli') return { alinir: false, durum: 'bagli', bag: { coreId: bag.coreId, coreNo: bag.coreNo } };
    if (bag?.tur === 'cakisti') return { alinir: false, durum: 'bekliyor', nedenler: [DEVIR_BAGI_ILETILERI.cakisti(bag.coreNo)] };
  }
  const beklet = await bekler(db, icerik, firma?.id ?? null);
  // 4430: tedarikçi bilinmiyorsa kalem kümesiyle (C2) bakılmaz; yalnız Logo numarası (C1).
  const devir = await devirOlabilir(db, 'satin-alma-siparisi', { no: icerik.no, satirlar: firma === null ? [] : satirlar, ilkGorulme: a.ilkGorulme },
    { firma: a.firma, donem: a.donem }, acik);
  if (devir !== null) beklet.push(SATIN_ALMA_SIPARISI_ILETILERI.devir(devir));
  if (beklet.length > 0) return { alinir: false, durum: 'bekliyor', nedenler: beklet };
  return null;
}

// Değerlendirme: çift sayım şüphesi "bekliyor" ve numarasızdır; eksik ya da öneri sipariş numara ayrılarak bekler. Kalem eksikleri ayna
// kalemlerine yazılır (ayrıntıda "CORE kartı" sütunu).
async function degerlendir(db: Db, a: AynaKaydi): Promise<AynaDegerlendirmesi> {
  const { icerik, terminler } = icerigi(a);
  const b = await baglam(db, icerik);
  const d = logodanSatinAlmaDegerlendir(icerik, b, terminler);
  await s.icerikYaz(db, a.id, { satirlar: eksikleriyle(a.satirlar, d.satirlar) });
  if (d.durum === 'iptal') return { alinir: false, durum: 'iptal', nedenler: d.eksikler };
  if (d.durum === 'alinmaz') return { alinir: false, durum: 'salt', nedenler: d.eksikler };
  // Kişi "yeni sipariş olarak al" dediyse şüphe yeniden sorulmaz.
  const suphe = a.ciftSayimOnayli ? null : await cifteSayim(db, a, icerik, b.firma, d.satirlar);
  if (suphe !== null) return suphe;
  if (d.govde === null) return { alinir: false, durum: 'salt', nedenler: d.eksikler, numaraAyrilir: true };
  return { alinir: true, eksikSatir: d.eksikSatir, nedenler: d.eksikler };
}

const yetkiliKullanici = async (db: Db, kisiId: number): Promise<Kullanici> => {
  const kullanici = await kullaniciYukle(db, kisiId);
  if (kullanici === null || !islemVarMi(kullanici, 'satin-alma.yaz')) throw new LogoOkumaHatasi(SATIN_ALMA_SIPARISI_ILETILERI.yetkisiz);
  return kullanici;
};
const kaynakAdi = async (db: Db, kisiId: number): Promise<string> =>
  `${OTOMATIK_ALMA_KAYNAGI} (${(await kisiAdlari(db, [kisiId])).get(kisiId) ?? `#${String(kisiId)}`})`;

// Anahtarı son açan kişi adına, onaysız (Madde 3 a); kişinin satın alma yazma yetkisi yoksa alınmaz (satır nedeni yazar).
async function ac(db: Db, a: AynaKaydi, kisiId: number): Promise<{ coreId: number; coreNo: string }> {
  const kullanici = await yetkiliKullanici(db, kisiId);
  const { icerik, terminler } = icerigi(a);
  const b = await baglam(db, icerik);
  const d = logodanSatinAlmaDegerlendir(icerik, b, terminler);
  if (d.govde === null || d.govde.tarih === null) throw new LogoOkumaHatasi(SATIN_ALMA_SIPARISI_ILETILERI.icerikYok);
  const proje = d.govde.projeKodu === null ? null : await projeKoduIleBul(db, d.govde.projeKodu);
  const g = d.govde;
  const r = await logodanSiparisAc(db, kullanici, {
    firmaId: g.firmaId, logoKayitNo: g.logoKayitNo, logoNo: g.logoNo, tarih: g.tarih!, paraBirimi: g.paraBirimi as 'TRY' | 'USD' | 'EUR', kur: g.kur,
    projeId: proje !== null && proje.durum === 'aktif' ? proje.id : null,
    satirlar: g.satirlar, notlar: g.notlar, ...(a.ayrilanNo === null ? {} : { ayrilanNo: a.ayrilanNo }),
    yer: { firma: a.firma, donem: a.donem },
    kaynak: await kaynakAdi(db, kisiId),
  }, () => undefined);
  // Ortada uç yok: denetim kaydı kaynağı ve kimin adına açıldığını taşır (aynı transaction; açma geri alınırsa kayıt da geri alınır).
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'satin-alma.yaz',
    parametre: { tur: 'satin-alma-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, talepId: r.talepId, talepNo: r.talepNo, siparisId: r.siparisId, siparisNo: r.siparisNo, onay: 'yok (Logo\'da verildi)' },
  });
  return { coreId: r.siparisId, coreNo: r.siparisNo };
}

// 4763: açılmış siparişin aynada bekleyen satırları. Satın almada CORE onayı yoktur: eksiği giderilen satır kendiliğinden eklenir; Logo'da
// iptal edilen, teslim alınmış ya da faturası bağlı siparişe satır eklenmez.
async function satirTamamla(db: Db, a: AynaKaydi & { coreId: number }, kisi: number | Kullanici): Promise<SatirTamamlama> {
  const { icerik, terminler } = icerigi(a);
  const kullanici = typeof kisi === 'number' ? await yetkiliKullanici(db, kisi) : kisi;
  const satirlar = satinAlmaSatirlari(icerik, (await baglam(db, icerik)).kartlar, terminler);
  // Terminleri okunamayan fişte satır terminsiz girmesin: içerik yeniden okununca eklenir.
  const ret = icerik.iptal ? LOGODAN_SATIN_ALMA_ILETILERI.iptal : terminler === null ? SATIN_ALMA_SIPARISI_ILETILERI.terminOkunamadi : null;
  const adaylar = satirlar.flatMap((x) => (x.kalem === null ? [] : [x.kalem]));
  const r = await logodanSiparisSatiriEkle(db, kullanici, a.coreId, {
    satirlar: ret === null ? adaylar : [], paraBirimi: satinAlmaParaBirimi(icerik.dovizTuru), kaynak: await kaynakAdi(db, kullanici.id),
  });
  // Senkronun eklemesinde ortada uç yok; açılıştaki gibi denetim kaydı kaynağı ve satırları taşır.
  if (typeof kisi === 'number' && r.eklenen.length > 0) await denetimYaz(db, {
    kisiId: kisi, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'satin-alma.yaz',
    parametre: { tur: 'satin-alma-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo },
    govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, islem: 'satir-ekle', siparisId: r.siparisId, siparisNo: r.siparisNo, logoSatirlari: r.eklenen },
  });
  const siparisRet = ret ?? (r.ret === 'para' ? SATIS_SIPARISI_ILETILERI.paraDegismis : r.ret);
  const acikMi = (x: SatinAlmaSatiri): boolean => !r.bagli.has(x.logoKayitNo) && (eksikSatirMi(x) || x.kalem !== null);
  const acik = satirlar.filter(acikMi);
  await s.icerikYaz(db, a.id, {
    satirlar: eksikleriyle(a.satirlar, satirlar).map((k, i) => {
      const x = satirlar[i];
      return x === undefined ? k : { ...k, eksik: r.bagli.has(x.logoKayitNo) ? null : x.kalem !== null ? SATIR_BEKLIYOR : k.eksik };
    }),
  });
  return {
    siparisId: r.siparisId, siparisNo: r.siparisNo, eklenen: r.eklenen.length, eksikSatir: acik.length,
    nedenler: acik.length === 0 ? [] : [...new Set([...(siparisRet === null ? [] : [siparisRet]), ...acik.flatMap((x) => x.neden ?? [])])],
  };
}

// 4763 S5: sipariş olmuş belgenin Logo'daki değişikliğe ve iptale eşlenmesi; senkronu açan kişi adına, denetim kaydıyla.
const eslemeDenetimi = (db: Db, a: AynaKaydi & { coreId: number }, kisiId: number, govde: Record<string, unknown>): Promise<void> => denetimYaz(db, {
  kisiId, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'satin-alma.yaz',
  parametre: { tur: 'satin-alma-siparisi', logoKayitNo: a.logoKayitNo, logoNo: a.logoNo }, govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, siparisId: a.coreId, ...govde },
});
async function terminDoldur(db: Db, a: AynaKaydi & { coreId: number }, terminler: ReadonlyMap<number, string>, kisiId: number): Promise<ReadonlySet<number>> {
  const dolan = await logodanSiparisTerminDoldur(db, await yetkiliKullanici(db, kisiId), a.coreId, terminler, await kaynakAdi(db, kisiId));
  if (dolan.size > 0) await eslemeDenetimi(db, a, kisiId, { islem: 'termin-doldur', logoSatirlari: [...dolan] });
  return dolan;
}
async function iptalEt(db: Db, a: AynaKaydi & { coreId: number }, kisiId: number, neden: string): Promise<{ engel: string | null }> {
  const r = await logodanSiparisIptal(db, await yetkiliKullanici(db, kisiId), a.coreId, neden, await kaynakAdi(db, kisiId));
  if (r.engel === null) await eslemeDenetimi(db, a, kisiId, { islem: 'iptal', neden });
  return r;
}
async function varOlanaBagla(db: Db, kullanici: Kullanici, a: AynaKaydi, siparisId: number, firmaId: number | null, simdi: Date): Promise<{ siparisNo: string }> {
  if (firmaId === null) throw cakisma(CIFT_SAYIM_ILETILERI.firmaYok);
  const yer = { firma: a.firma, donem: a.donem };
  const r = await logoKaydinaBagla(db, kullanici, siparisId, { firmaId, logoKayitNo: String(a.logoKayitNo), logoNo: a.logoNo, yer });
  if (!(await ls.suphedenBagYaz(db, 'siparis', siparisId, String(a.logoKayitNo), kullanici.id, simdi, yer))) throw cakisma(CIFT_SAYIM_ILETILERI.gonderiliyor);
  return r;
}

export const SATIN_ALMA_SIPARISI_TURU: OtomatikAlmaTurKaydi = {
  tur: 'satin-alma-siparisi',
  yeniOku: listeOku,
  icerikOku,
  // Logo'da öneri durumundaki sipariş sevk edilebilir yapılınca, terminsiz ya da sipariş tarihinden önce terminli satır Logo'da düzeltilince
  // alınsın diye içerik yeniden okunur.
  yenidenOkunur: (a) => a.logoDurumu !== LOGO_SIPARIS_SEVK_EDILEBILIR || terminYenidenOkunur(a),
  // 4429: bağ yalnız aynı firma ve dönemde sayılır (yeni dönemde aynı kayıt numarası başka fiştir).
  coreBagi: async (db, b) => {
    const [p] = await donemdekiBaglar(db, 'satin-alma-siparisi', await logoKaydinaBagliSiparisler(db, [b.logoKayitNo]), { firma: b.firma, donem: b.donem });
    return p === undefined ? null : { coreId: p.coreId, coreNo: p.coreNo };
  },
  degerlendir,
  ac,
  numaraAyir: siparisNoAyir,
  satirTamamla,
  // 4540 (sipariş eki): senkrondan önceki sipariş de aynaya başlıkla girer, "CORE'a al" ile taslak açılır. Yalnız Logo'da kalan (sevk
  // edilmemiş) miktar alınır, tamamı sevkli sipariş alınmaz; çift sayım koruması devir bağı ve numara denetimidir (bagli/bekliyor).
  gecmisAlinir: true,
  degisenleriOku,
  kalemEksikleri,
  farkBelgesi: (ek) => {
    const i = ek['icerik'];
    const terminler = ek['terminler'];
    if (i === null || typeof i !== 'object') return null;
    return satinAlmaFarkBelgesi(i as SatinAlmaIcerigi, terminler !== null && typeof terminler === 'object' ? terminler as Record<string, string | null> : null);
  },
  siparisSatirlari: logodanAlinanSatirlar,
  terminDoldur,
  iptalEt,
  bagAdaylari: async (db, firmaId) => (firmaId === null ? [] : logoBagsizSiparisler(db, firmaId)),
  varOlanaBagla,
};
