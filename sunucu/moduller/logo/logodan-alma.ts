import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { type LogodanSiparisAlCevabi, type LogodanSiparisAlmaCevabi, type LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { logodanSiparisGovdesi, type LogodanSiparisVerisi } from '#paylasilan/sozlesme/siparisler.ts';
import { logoTaslakKartDurumlari, malzemeNoKoddan, malzemeOzetleri } from '../malzemeler/disari.ts';
import { logoCarisiOlanFirmalar } from '../musteri-tedarikci/disari.ts';
import { projeKoduIleBul, satisProjesiAc } from '../projeler/disari.ts';
import { LOGODAN_ALINMIS, logoBaglamaSirasi, logodanSiparisAc, logoSiraBelgeleri, musteriNoluSiparisler, siparisRetleri } from '../siparisler/disari.ts';
import { type LogodanAlmaOkuyucusu, logodanAlmaOkuyucusu } from './isler.ts';
import { type AlmaBaglami, type AlmaKarti, type AlmaSonucu, ayniLogoKaydi, BILINMEYEN_ZAMAN, devirAdayi, type DevirKalemi, type LogoDonemi, eksikliAlmaDegerlendir, logodanAlmaDegerlendir } from './logodan-alma-kurallari.ts';
import { kalanMiktar } from './logodan-talep-alma-kurallari.ts';
import { donemBaslangici } from './otomatik-alma/sorgular.ts';
import type { SatisSiparisiIcerigi } from './satis-siparisi-sozlesmesi.ts';
import type { TxAcan } from './servis.ts';
import * as s from './sorgular.ts';

// 4174: Logo'da açılmış satış siparişini CORE'a alma. Logo'ya hiçbir şey yazılmaz: Logo'dan yalnız okunur (belge araması ve 4172-1 içerik
// okuması), CORE siparişi açılır ve Logo kaydına elle bağ gibi bağlanır (giden kutusunda "zaten-vardi", Siparişler'in sırasında "gönderildi,
// Logo'dan alındı"); CORE onu Logo'ya hiç göndermez. Yetki ucundadır (sipariş açma ve fiyat görme; onaylama yetkisi açılış durumunu seçer).

export const GIDEN_TURU = 'siparisler-siparisi';
type Okunan = { tur: 'tamam'; icerik: SatisSiparisiIcerigi } | { tur: 'yok' } | { tur: 'kapali' | 'ortam-degiskeni-yok' | 'hata'; ileti: string };

async function oku(okuyucu: LogodanAlmaOkuyucusu, vt: TxAcan, no: string): Promise<Okunan> {
  const r = await okuyucu.icerik(vt, no);
  if (r.tur === 'kapali' || r.tur === 'ortam-degiskeni-yok') return r;
  if (r.tur !== 'basarili') return { tur: 'hata', ileti: r.ileti };
  return r.veri === null ? { tur: 'yok' } : { tur: 'tamam', icerik: r.veri };
}

// Kartlar: Logo kodu eşlemeyle CORE stok koduna çevrilir (eşlemesi yoksa aynı kod), stok kodundan CORE kartı bulunur.
export async function kartlar(db: Db, logoKodlari: readonly string[]): Promise<Map<string, AlmaKarti>> {
  const tekil = [...new Set(logoKodlari)];
  const esleme = await s.tmiKodHaritasi(db, tekil);
  const nolar = new Map<string, number>();
  for (const kod of tekil) {
    const no = await malzemeNoKoddan(db, esleme.get(kod) ?? kod);
    if (no !== null) nolar.set(kod, no);
  }
  const ozet = await malzemeOzetleri(db, [...nolar.values()]);
  const taslaklar = await logoTaslakKartDurumlari(db, [...nolar.values()]);
  const sonuc = new Map<string, AlmaKarti>();
  for (const [kod, no] of nolar) {
    const k = ozet.get(no);
    if (k !== undefined) sonuc.set(kod, { no, kod: k.kod, ad: k.ad, birim: k.birim, aktif: k.onayDurumu === 'aktif', onayBekliyor: taslaklar.get(no) === 'bekliyor' });
  }
  return sonuc;
}

// 4428: kayıt numarasına bağlı giden satırlarından bu Logo fişine ait olanlar (aynı firma ve dönem; dönemi bilinmeyen eski bağda otomatik
// almanın dönemi ilk gördüğü an sınırdır). Fişin yeri bilinmiyorsa kayıt numarası yeter.
async function fiseBaglilar(db: Db, gidenTuru: string, imlecTuru: LogoOtomatikAlmaTuru, kayitNolari: readonly number[], yer: LogoDonemi | null) {
  const giden = await s.logoKaydinaGidenler(db, gidenTuru, kayitNolari.map(String));
  const sinir = yer === null || giden.length === 0 ? null : await donemBaslangici(db, imlecTuru, yer);
  return giden.filter((g) => ayniLogoKaydi({ firma: g.logoFirma, donem: g.logoDonem, zaman: g.zaman }, yer, sinir));
}

// 4429: satın alma bağları (sipariş, grup, talep) kendi tablosunda damgalıdır; aynı süzme. Zamanı bilinmeyen dönemsiz bağ bu döneme sayılır
// (bağlı görünür, ikinci kayıt açılmaz).
export async function donemdekiBaglar<T extends { firma: number | null; donem: number | null; zaman: Date | null }>(
  db: Db, imlecTuru: LogoOtomatikAlmaTuru, baglar: readonly T[], yer: LogoDonemi | null,
): Promise<T[]> {
  const sinir = yer === null || baglar.length === 0 ? null : await donemBaslangici(db, imlecTuru, yer);
  return baglar.filter((b) => ayniLogoKaydi({ firma: b.firma, donem: b.donem, zaman: b.zaman ?? BILINMEYEN_ZAMAN }, yer, sinir));
}

// 4430: fiş önceki dönemden devredilmiş olabilir mi (logodan-alma-kurallari devirAdayi); döner: eşleşen açık CORE kaydının numarası.
export async function devirOlabilir(
  db: Db, imlecTuru: LogoOtomatikAlmaTuru, fis: { no: string | null; satirlar: readonly DevirKalemi[]; ilkGorulme: Date }, yer: LogoDonemi | null,
  adaylar: readonly { no: string; logoNo: string | null; firma: number | null; donem: number | null; zaman: Date | null; satirlar: readonly DevirKalemi[] }[],
): Promise<string | null> {
  if (yer === null || adaylar.length === 0) return null;
  const a = devirAdayi(fis, yer, await donemBaslangici(db, imlecTuru, yer),
    adaylar.map((x) => ({ no: x.no, logoNo: x.logoNo, bag: { firma: x.firma, donem: x.donem, zaman: x.zaman ?? BILINMEYEN_ZAMAN }, satirlar: x.satirlar })));
  return a?.no ?? null;
}

// Logo kaydına bağlı CORE siparişi (alınmış, elle bağlanmış ya da CORE'dan gönderilmiş): giden kutusu sıra kimliğini tutar.
// 4422 D4: Logo satış teklifi kayıt numarasından CORE'daki teklife bağ (CORE'un gönderdiği ya da Logo'dan alınan). Teklif firma tablosundadır.
export async function teklifCorelari(db: Db, kayitNolari: readonly number[], firma: number | null): Promise<Map<number, { teklifId: number; no: string }>> {
  const giden = await fiseBaglilar(db, 'siparisler-teklifi', 'satis-teklifi', kayitNolari, firma === null ? null : { firma, donem: null });
  const belgeler = new Map((await logoSiraBelgeleri(db, 'teklif', giden.map((g) => g.belgeNo))).map((b) => [b.siraId, b.belgeId]));
  const sonuc = new Map<number, { teklifId: number; no: string }>();
  for (const g of giden) {
    const teklifId = belgeler.get(g.belgeNo);
    if (teklifId === undefined || sonuc.has(Number(g.logoKayitNo))) continue;
    const sira = await logoBaglamaSirasi(db, 'teklif', teklifId);
    sonuc.set(Number(g.logoKayitNo), { teklifId, no: sira?.no ?? String(teklifId) });
  }
  return sonuc;
}

export async function corelar(db: Db, kayitNolari: readonly number[], yer: LogoDonemi | null): Promise<Map<number, { siparisId: number; no: string }>> {
  const giden = await fiseBaglilar(db, GIDEN_TURU, 'satis-siparisi', kayitNolari, yer);
  const belgeler = new Map((await logoSiraBelgeleri(db, 'siparis', giden.map((g) => g.belgeNo))).map((b) => [b.siraId, b.belgeId]));
  const sonuc = new Map<number, { siparisId: number; no: string }>();
  for (const g of giden) {
    const siparisId = belgeler.get(g.belgeNo);
    if (siparisId === undefined || sonuc.has(Number(g.logoKayitNo))) continue;
    const sira = await logoBaglamaSirasi(db, 'siparis', siparisId);
    sonuc.set(Number(g.logoKayitNo), { siparisId, no: sira?.no ?? String(siparisId) });
  }
  return sonuc;
}

export async function baglamlar(db: Db, icerikler: readonly SatisSiparisiIcerigi[], yer: LogoDonemi | null): Promise<AlmaBaglami[]> {
  const firmalar = await logoCarisiOlanFirmalar(db, icerikler.flatMap((x) => (x.cariKodu === null ? [] : [x.cariKodu])));
  const kartHaritasi = await kartlar(db, icerikler.flatMap((x) => x.satirlar.flatMap((r) => (r.kod === null ? [] : [r.kod]))));
  const core = await corelar(db, icerikler.map((x) => x.logoKayitNo), yer);
  const firmaOf = (x: SatisSiparisiIcerigi) => (x.cariKodu === null ? null : firmalar.get(x.cariKodu.trim().toUpperCase()) ?? null);
  const ciftler = icerikler.flatMap((x) => {
    const f = firmaOf(x);
    return f === null || x.musteriSiparisNo === null ? [] : [{ firmaId: f.id, musteriSiparisNo: x.musteriSiparisNo }];
  });
  const kullanan = await musteriNoluSiparisler(db, ciftler);
  const projeler = new Map<string, Awaited<ReturnType<typeof projeKoduIleBul>>>();
  for (const kod of new Set(icerikler.flatMap((x) => (x.proje === null ? [] : [x.proje])))) projeler.set(kod, await projeKoduIleBul(db, kod));
  return icerikler.map((x) => {
    const firma = firmaOf(x);
    const p = x.proje === null ? null : projeler.get(x.proje) ?? null;
    const k = firma === null || x.musteriSiparisNo === null ? undefined : kullanan.find((c) => c.firmaId === firma.id && c.musteriSiparisNo === x.musteriSiparisNo);
    return {
      firma, kartlar: kartHaritasi, core: core.get(x.logoKayitNo) ?? null,
      proje: p === null ? null : { id: p.id, kod: p.kod, aktif: p.durum === 'aktif', firmaId: p.firmaId },
      musteriNoKullanan: k?.no ?? null,
    };
  });
}

// 4612 D4: siparişin projesi gövdeye girer (sipariş kaydı projesiz açılmaz). CORE'da olmayan CORE biçimli Logo kodu bu kodla açılır; proje
// yoksa sipariş kaydı müşterinin projesini otomatik kodla açar.
async function projeliGovde(db: Db, kisiId: number, d: Pick<AlmaSonucu, 'govde' | 'projeId' | 'projeKodu'>, adi: string): Promise<LogodanSiparisVerisi> {
  const govde = d.govde!;
  const projeId = d.projeId ?? (d.projeKodu === null ? null : await satisProjesiAc(db, { firmaId: govde.firmaId, ad: adi, kisiId, kod: d.projeKodu }));
  return logodanSiparisGovdesi.parse({ ...govde, ...(projeId === null ? {} : { projeId }) });
}

// Önizleme (yalnız okur): Logo'da arar, bulunan her siparişin içeriğini okur ve eşleşmeyi, eksikleri gösterir. Transaction dışında koşar.
export async function logodanSiparisOnizle(
  vt: TxAcan, q: string, onayliAcilir: boolean, okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanSiparisAlmaCevabi> {
  const bos = { onayliAcilir, kayitlar: [] };
  const arama = await okuyucu.ara(vt, q);
  if (arama.durum !== 'tamam') return { durum: arama.durum, ileti: arama.ileti, ...bos };
  const icerikler: SatisSiparisiIcerigi[] = [];
  for (const b of arama.belgeler) {
    if (b.no === null) continue;
    const r = await oku(okuyucu, vt, b.no);
    if (r.tur === 'yok') continue;
    if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, ...bos };
    icerikler.push(r.icerik);
  }
  const yer = icerikler.length === 0 ? null : await okuyucu.yer();
  const b = await vt.tx((db) => baglamlar(db, icerikler, yer));
  return { durum: 'tamam', ileti: null, onayliAcilir, kayitlar: icerikler.map((x, i) => logodanAlmaDegerlendir(x, b[i]!, onayliAcilir).kayit) };
}

// 4763: eksikli almanın bağlamı; siparişin kendi kuralları kaydı açmadan önce firma ve satır satır sorulur (bir satır bütün siparişi düşürmesin).
export async function eksikliBaglam(db: Db, icerik: SatisSiparisiIcerigi, yer: LogoDonemi): Promise<AlmaBaglami> {
  const [b] = await baglamlar(db, [icerik], yer);
  const kalemler = icerik.satirlar.flatMap((r) => {
    const kart = r.kod === null ? undefined : b!.kartlar.get(r.kod);
    return kart === undefined ? [] : [{ ref: r.logoKayitNo, malzemeNo: kart.no, miktar: kalanMiktar(r.miktar, r.sevkEdilen) }];
  });
  const retler = await siparisRetleri(db, b!.firma?.id ?? null, kalemler);
  return { ...b!, retler: { firma: retler.firma, satirlar: new Map(kalemler.flatMap((k, i) => { const r = retler.kalemler[i]; return r == null ? [] : [[k.ref, r]]; })) } };
}

// 4422 D2 (Logo senkronu): okunmuş içerikten CORE siparişi açar; bağı elle almayla aynıdır (giden kutusunda Logo kaydı), hep taslak (4422
// Madde 1 b). 4763: yalnız tam satırlarla, belgeye ayrılmış numarayla açılır. Alınamazsa nedenle düşer; çağıran transaction'ı geri alır.
export async function logodanSiparisAcOkunmus(
  db: Db, kullanici: Kullanici, icerik: SatisSiparisiIcerigi, simdi: Date, yer: LogoDonemi, ayrilanNo: string | null = null, ekNot: string | null = null,
): Promise<{ siparisId: number; siparisNo: string }> {
  const b = await eksikliBaglam(db, icerik, yer);
  if (b.core !== null) throw cakisma(`${LOGODAN_ALINMIS} CORE'daki sipariş: ${b.core.no}.`);
  const d = eksikliAlmaDegerlendir(icerik, b);
  if (d.govde === null) throw cakisma(d.nedenler.join(' ') || 'Kayıt alınamaz.');
  const kayitNo = String(icerik.logoKayitNo);
  const acilan = await logodanSiparisAc(db, kullanici, {
    siparis: await projeliGovde(db, kullanici.id, ekNot === null ? d : { ...d, govde: { ...d.govde, aciklama: `${d.govde.aciklama} ${ekNot}` } }, icerik.musteriSiparisNo ?? icerik.siparisNo),
    logoKayitNo: kayitNo, logoYeri: yer,
    satirKayitNolari: d.satirKayitNolari, onayla: false, ayrilanNo: ayrilanNo ?? undefined,
  });
  await s.elleBagYaz(db, GIDEN_TURU, acilan.siraId, kayitNo, kullanici.id, simdi, yer);
  return { siparisId: acilan.siparis.id, siparisNo: acilan.siparis.no };
}

// Alma (tek kayıt, komutun transaction'ında): Logo'dan yeniden okunur, aynı kural yeniden uygulanır; istemcinin gördüğüne güvenilmez.
export async function logodanSiparisAl(
  db: Db, kullanici: Kullanici, no: string, onayla: boolean, simdi: Date, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
  okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanSiparisAlCevabi> {
  const r = await oku(okuyucu, { tx: (f) => f(db) }, no);
  if (r.tur === 'yok') throw gecersiz('Logo\'da bu numarayla satış siparişi yok.');
  if (r.tur !== 'tamam') throw gecersiz(r.ileti);
  const yer = await okuyucu.yer();
  const [b] = await baglamlar(db, [r.icerik], yer);
  const d: AlmaSonucu = logodanAlmaDegerlendir(r.icerik, b!, onayla);
  if (d.kayit.durum === 'core') throw cakisma(`${LOGODAN_ALINMIS} CORE'daki sipariş: ${d.kayit.core?.no ?? '-'}.`);
  if (d.govde === null) throw cakisma(d.kayit.eksikler.join(' ') || 'Kayıt alınamaz.');
  const siparis = await projeliGovde(db, kullanici.id, d, r.icerik.musteriSiparisNo ?? r.icerik.siparisNo);
  const kayitNo = String(r.icerik.logoKayitNo);
  const acilan = await logodanSiparisAc(db, kullanici, { siparis, logoKayitNo: kayitNo, logoYeri: yer, satirKayitNolari: d.satirKayitNolari, onayla });
  await s.elleBagYaz(db, GIDEN_TURU, acilan.siraId, kayitNo, kullanici.id, simdi, yer);
  denetimEki([{ olay: 'Logo\'dan alındı', logoKayitNo: r.icerik.logoKayitNo, logoNo: r.icerik.siparisNo, siparisId: acilan.siparis.id, siparisNo: acilan.siparis.no, onayli: onayla }]);
  return { siparisId: acilan.siparis.id, siparisNo: acilan.siparis.no, onayli: onayla };
}
