import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { LogodanProjeAlmaCevabi, LogodanProjeCevabi, LogodanProjeKaydi } from '#paylasilan/sozlesme/logo.ts';
import { siparistenProjeGovdesi } from '#paylasilan/sozlesme/projeler.ts';
import { logoCarisiOlanFirmalar } from '../musteri-tedarikci/disari.ts';
import { projeAdlari, projeKoduIleBul, satisProjesiAc, siparistenProjeAc } from '../projeler/disari.ts';
import { siparisAyrintisi } from '../siparisler/disari.ts';
import { belgeBagla } from './elle-bag.ts';
import { type LogodanAlmaOkuyucusu, logodanAlmaOkuyucusu } from './isler.ts';
import { corelar } from './logodan-alma.ts';
import { LOGODAN_PROJE_ILETILERI, logodanProjeDegerlendir, projeKoduCoreBicimi } from './logodan-alma-kurallari.ts';
import type { LogoBelgeBulgusuHam } from './kurallar.ts';
import type { TxAcan } from './servis.ts';
import * as s from './sorgular.ts';

// 4174 dilim 2 (karar a): Logo projesini CORE'a alma. Logo'dan yalnız okunur: proje araması ve bu projenin satış siparişleri araması.
// Proje Logo koduyla açılır (4612 D4: siparişsiz de; seçilen onaylı siparişle de) ve Logo kaydına elle bağ gibi bağlanır;
// aynı kodlu CORE projesi varsa yalnız bağlanır (var olan elle bağ kuralıyla). Yetki ucundadır (projeler.yaz).

const GIDEN_TURU = 'proje';
type ProjeBulgusu = Pick<LogoBelgeBulgusuHam, 'logoKayitNo' | 'no' | 'projeKodu' | 'projeAdi' | 'cariKodu' | 'iptal'>;
const bulguKodu = (b: ProjeBulgusu): string => (b.projeKodu ?? b.no ?? '').trim();

// Bu Logo projesinin satış siparişlerinden CORE'a Logo'dan alınmış olanlar (aramada proje kodu tutanlar). Logo araması vt ile, CORE okuması
// db ile: önizlemede ikisi ayrı (Logo beklenirken bağlantı tutulmaz), almada ikisi aynı transaction'dır.
async function alinmisSiparisler(okuyucu: LogodanAlmaOkuyucusu, vt: TxAcan, kod: string): Promise<LogodanProjeKaydi['siparisler']> {
  const r = await okuyucu.ara(vt, kod);
  if (r.durum !== 'tamam') throw gecersiz(r.ileti ?? 'Logo\'da satış siparişi aranamadı.');
  const nolar = r.belgeler.filter((b) => b.projeKodu !== null && projeKoduCoreBicimi(b.projeKodu) === kod).map((b) => b.logoKayitNo);
  return vt.tx(async (db) => {
    // Belge aramasının sonucu dönem taşımaz: bağ yalnız kayıt numarasıyla (4428 öncesi gibi).
    const core = await corelar(db, nolar, null);
    const sonuc: LogodanProjeKaydi['siparisler'] = [];
    for (const { siparisId } of core.values()) {
      const a = await siparisAyrintisi(db, siparisId);
      if (a.durum === 'iptal') continue;
      sonuc.push({ siparisId, no: a.no, firmaAd: a.firmaAd, onayli: a.durum === 'onayli' });
    }
    return sonuc.sort((x, y) => x.no.localeCompare(y.no, 'tr'));
  });
}

async function degerlendir(okuyucu: LogodanAlmaOkuyucusu, vt: TxAcan, b: ProjeBulgusu): Promise<LogodanProjeKaydi & { cariFirmaId: number | null }> {
  const kod = projeKoduCoreBicimi(bulguKodu(b));
  const { core, ayni, cariFirmaId } = await vt.tx(async (db) => {
    const giden = await s.logoKaydinaGidenler(db, GIDEN_TURU, [String(b.logoKayitNo)]);
    const id = giden[0]?.belgeNo ?? null;
    const c = id === null ? null : { projeId: id, ad: (await projeAdlari(db, [id])).get(id) ?? null };
    const cari = b.cariKodu === null ? null : (await logoCarisiOlanFirmalar(db, [b.cariKodu])).get(b.cariKodu.trim().toUpperCase()) ?? null;
    return { core: c, ayni: c === null ? await projeKoduIleBul(db, kod) : null, cariFirmaId: cari?.aktif === true ? cari.id : null };
  });
  const siparisler = core === null && ayni === null && kod !== '' ? await alinmisSiparisler(okuyucu, vt, kod) : [];
  const kayit = logodanProjeDegerlendir(
    { logoKayitNo: b.logoKayitNo, kod, ad: b.projeAdi, cariKodu: b.cariKodu, iptal: b.iptal },
    { core, ayniKodlu: ayni === null ? null : { projeId: ayni.id, kod: ayni.kod, ad: ayni.ad }, siparisler, cariFirmaId },
  );
  return { ...kayit, cariFirmaId };
}

// Önizleme (yalnız okur). Transaction dışında koşar; CORE okumaları kısa işlemlerde.
export async function logodanProjeOnizle(
  vt: TxAcan, q: string, kisiId: number, okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanProjeAlmaCevabi> {
  const r = await okuyucu.araProje(vt, q, { kisiId });
  if (r.durum !== 'tamam') return { durum: r.durum, ileti: r.ileti, kayitlar: [] };
  const kayitlar: LogodanProjeKaydi[] = [];
  for (const b of r.belgeler) {
    const { cariFirmaId: _firma, ...kayit } = await degerlendir(okuyucu, vt, b);
    kayitlar.push(kayit);
  }
  return { durum: 'tamam', ileti: null, kayitlar };
}

// Logo'dan bu kod ve kayıtla projeyi yeniden okur; istemcinin gördüğüne güvenilmez.
async function yenidenOku(okuyucu: LogodanAlmaOkuyucusu, db: Db, g: { logoKayitNo: number; kod: string }, a: { kisiId?: number; belge?: number } = {}) {
  const vt: TxAcan = { tx: (f) => f(db) };
  const r = await okuyucu.araProje(vt, g.kod, a);
  if (r.durum !== 'tamam') throw gecersiz(r.ileti ?? 'Logo\'da proje aranamadı.');
  const b = r.belgeler.find((x) => x.logoKayitNo === g.logoKayitNo && projeKoduCoreBicimi(bulguKodu(x)) === projeKoduCoreBicimi(g.kod));
  if (b === undefined) throw gecersiz('Logo\'da bu kod ve kayıtla proje yok.');
  return { d: await degerlendir(okuyucu, vt, b) };
}

// Alma (komutun transaction'ında): CORE projesi Logo koduyla açılır ve Logo kaydına bağlanır. Sipariş seçilirse (onaylı) proje o siparişle
// açılır; seçilmezse siparişsiz, Logo carisinin firmasıyla (yoksa alınmış ilk siparişin firmasıyla) açılır.
export async function logodanProjeAl(
  db: Db, kullanici: Kullanici, g: { logoKayitNo: number; kod: string; siparisId?: number | undefined }, simdi: Date,
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void, okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanProjeCevabi> {
  const { d } = await yenidenOku(okuyucu, db, g);
  if (d.durum === 'core') throw cakisma('Bu Logo projesi CORE\'a daha önce alınmış.');
  if (d.durum === 'bagla') throw cakisma(`Aynı kodlu proje CORE'da var (${d.kod}); açılmaz, bağlanır.`);
  if (d.durum !== 'alinabilir') throw cakisma(d.eksikler.join(' ') || 'Proje alınamaz.');
  let projeId: number;
  if (g.siparisId !== undefined) {
    const sip = d.siparisler.find((x) => x.siparisId === g.siparisId);
    if (sip === undefined) throw gecersiz('Seçilen sipariş bu Logo projesinin CORE\'a alınmış siparişi değil.');
    if (!sip.onayli) throw gecersiz('Proje siparişle yalnız onaylı siparişle açılır; siparişsiz alın ya da siparişi onaylayın.');
    const govde = siparistenProjeGovdesi.parse({ kod: d.kod, ad: d.ad.slice(0, 200), aciklama: `Logo'dan alındı: ${d.kod}.` });
    projeId = (await siparistenProjeAc(db, kullanici, sip.siparisId, govde)).projeId;
  } else {
    const ilk = d.siparisler[0];
    const firmaId = d.cariFirmaId ?? (ilk === undefined ? null : (await siparisAyrintisi(db, ilk.siparisId)).firmaId);
    if (firmaId === null) throw cakisma(LOGODAN_PROJE_ILETILERI.firmaYok);
    projeId = await satisProjesiAc(db, { firmaId, ad: d.ad, kisiId: kullanici.id, kod: d.kod });
  }
  await s.elleBagYaz(db, GIDEN_TURU, projeId, String(d.logoKayitNo), kullanici.id, simdi);
  denetimEki([{ olay: 'Logo\'dan alındı', logoKayitNo: d.logoKayitNo, projeKodu: d.kod, projeId, siparisId: g.siparisId ?? null }]);
  return { projeId, kod: d.kod };
}

// Bağlama: aynı kodlu CORE projesi bu Logo kaydına var olan elle bağ kuralıyla bağlanır (kişinin aramasını sunucu yeniden yapar).
export async function logodanProjeBagla(
  db: Db, kullanici: Kullanici, g: { logoKayitNo: number; kod: string }, simdi: Date,
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void, okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanProjeCevabi> {
  const { d } = await yenidenOku(okuyucu, db, g);
  if (d.durum === 'core') throw cakisma('Bu Logo projesi CORE\'a daha önce bağlanmış.');
  if (d.bagla === null) throw cakisma('CORE\'da aynı kodlu proje yok; proje siparişiyle alınır.');
  await yenidenOku(okuyucu, db, g, { kisiId: kullanici.id, belge: d.bagla.projeId });
  await belgeBagla(db, kullanici.id, { tur: 'proje', belgeId: d.bagla.projeId, logoKayitNo: d.logoKayitNo }, simdi);
  denetimEki([{ olay: 'Logo projesine bağlandı', logoKayitNo: d.logoKayitNo, projeKodu: d.kod, projeId: d.bagla.projeId }]);
  return { projeId: d.bagla.projeId, kod: d.kod };
}
