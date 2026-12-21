import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LogodanTalepAlCevabi, LogodanTalepAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { projeKoduIleBul } from '../projeler/disari.ts';
import { LOGODAN_TALEP_ILETILERI, type LogoBagliAcikKayit, logoBagliAcikTalepler, logodanTalepAc, logoKaydinaBagliTalepler, logoTalepKartReddleri } from '../satin-alma/disari.ts';
import { type LogodanAlmaOkuyucusu, logodanAlmaOkuyucusu } from './isler.ts';
import { devirOlabilir, donemdekiBaglar, kartlar } from './logodan-alma.ts';
import type { LogoDonemi } from './logodan-alma-kurallari.ts';
import { kalanMiktar, logodanTalepDegerlendir, type TalepAlmaBaglami, type TalepAlmaSonucu } from './logodan-talep-alma-kurallari.ts';
import { aynaLogoNolari } from './otomatik-alma/sorgular.ts';
import type { TxAcan } from './servis.ts';

// 4268 (karar a): Logo'da açılmış satın alma talep fişini CORE'a alma. Logo'ya hiçbir şey yazılmaz: Logo'dan yalnız okunur (belge araması ve
// 4172-6 içerik okuması); CORE talebi taslak açılır ve Logo kaydına bağlanır (satin_alma_talep.logo_kayit_no), CORE onu Logo'ya göndermez.

type Okunan = { tur: 'tamam'; icerik: LogoBelgeIcerigi } | { tur: 'yok' } | { tur: 'kapali' | 'ortam-degiskeni-yok' | 'hata'; ileti: string };

async function oku(okuyucu: LogodanAlmaOkuyucusu, vt: TxAcan, ref: number): Promise<Okunan> {
  const r = await okuyucu.talepIcerigi(vt, ref);
  if (r.durum === 'yok') return { tur: 'yok' };
  if (r.durum !== 'tamam' || r.belge === null) return { tur: r.durum === 'tamam' ? 'hata' : r.durum, ileti: r.ileti ?? 'Logo talep fişi okunamadı.' };
  return { tur: 'tamam', icerik: r.belge };
}

// 4419 S3: otomatik alma (tür kaydı) aynı bağlamı kullanır.
// 4429: yer fişlerin Logo firma ve dönemidir; bağ yalnız aynı dönemdeyse "CORE'da" sayılır (null: dönem bilinmiyor, kayıt numarası yeter).
// 4430: an fişin ilk görüldüğü andır (otomatik alma) ya da şimdi (elle alma); devir kalkanının penceresi ona göre.
// 4430/4431: Logo'ya bağlı açık talepler; Logo numarası talepte tutulmaz, aynanın CORE kaydına yazdığı numara kullanılır.
export async function talepDevirAdaylari(db: Db): Promise<LogoBagliAcikKayit[]> {
  const acik = await logoBagliAcikTalepler(db);
  const aynadaki = await aynaLogoNolari(db, 'satin-alma-talebi', acik.map((x) => x.coreId));
  return acik.map((x) => ({ ...x, logoNo: x.logoNo ?? aynadaki.get(x.coreId) ?? null }));
}
export const talepDevirSatirlari = (x: LogoBelgeIcerigi, kartHaritasi: ReadonlyMap<string, { no: number }>) => x.satirlar.map((r) => ({
  anahtar: String(r.logoKayitNo), malzemeNo: r.kod === null ? null : kartHaritasi.get(r.kod)?.no ?? null, miktar: r.miktar, kalan: kalanMiktar(r.miktar, r.karsilanan),
}));

export async function baglamlar(db: Db, fisler: readonly LogoBelgeIcerigi[], yer: LogoDonemi | null, an: Date): Promise<TalepAlmaBaglami[]> {
  const kartHaritasi = await kartlar(db, fisler.flatMap((x) => x.satirlar.flatMap((r) => (r.kod === null ? [] : [r.kod]))));
  const kartNolari = [...kartHaritasi.values()].map((k) => k.no);
  const kartReddi = await logoTalepKartReddleri(db, kartNolari);
  const hizmetKartReddi = await logoTalepKartReddleri(db, kartNolari, 'hizmet');
  const core = await logoKaydinaBagliTalepler(db, fisler.map((x) => x.logoKayitNo));
  const projeler = new Map<string, TalepAlmaBaglami['proje']>();
  for (const kod of new Set(fisler.flatMap((x) => (x.projeKodu === null ? [] : [x.projeKodu])))) {
    const p = await projeKoduIleBul(db, kod);
    projeler.set(kod, p === null || p.durum !== 'aktif' ? null : { id: p.id, kod: p.kod });
  }
  const donemde = new Map<number, { talepId: string; no: string }>();
  for (const [kayitNo, baglar] of core) {
    const [ilk] = await donemdekiBaglar(db, 'satin-alma-talebi', baglar, yer);
    if (ilk !== undefined) donemde.set(kayitNo, { talepId: ilk.talepId, no: ilk.no });
  }
  const adaylar = yer === null ? [] : await talepDevirAdaylari(db);
  const devirler = new Map<number, string | null>();
  for (const x of fisler) {
    devirler.set(x.logoKayitNo, await devirOlabilir(db, 'satin-alma-talebi', { no: x.no, satirlar: talepDevirSatirlari(x, kartHaritasi), ilkGorulme: an }, yer, adaylar));
  }
  return fisler.map((x) => ({
    kartlar: kartHaritasi, kartReddi, hizmetKartReddi, core: donemde.get(x.logoKayitNo) ?? null, proje: x.projeKodu === null ? null : projeler.get(x.projeKodu) ?? null,
    devir: devirler.get(x.logoKayitNo) ?? null,
  }));
}

// Önizleme (yalnız okur): Logo'da talep fişi arar, bulunan her fişin içeriğini okur ve eşleşmeyi, eksikleri gösterir. Transaction dışında koşar.
export async function logodanTalepOnizle(vt: TxAcan, q: string, okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu()): Promise<LogodanTalepAlmaCevabi> {
  const arama = await okuyucu.araTalep(vt, q);
  if (arama.durum !== 'tamam') return { durum: arama.durum, ileti: arama.ileti, kayitlar: [] };
  const fisler: LogoBelgeIcerigi[] = [];
  for (const b of arama.belgeler) {
    const r = await oku(okuyucu, vt, b.logoKayitNo);
    if (r.tur === 'yok') continue;
    if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, kayitlar: [] };
    fisler.push(r.icerik);
  }
  const yer = fisler.length === 0 ? null : await okuyucu.yer();
  const b = await vt.tx((db) => baglamlar(db, fisler, yer, new Date()));
  return { durum: 'tamam', ileti: null, kayitlar: fisler.map((x, i) => logodanTalepDegerlendir(x, b[i]!).kayit) };
}

// Alma (tek fiş, komutun transaction'ında): fiş Logo'dan yeniden okunur, aynı kural yeniden uygulanır; istemcinin gördüğüne güvenilmez.
export async function logodanTalepAl(
  db: Db, kullanici: Kullanici, logoKayitNo: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
  okuyucu: LogodanAlmaOkuyucusu = logodanAlmaOkuyucusu(),
): Promise<LogodanTalepAlCevabi> {
  const r = await oku(okuyucu, { tx: (f) => f(db) }, logoKayitNo);
  if (r.tur === 'yok') throw gecersiz('Logo\'da bu kayıtla talep fişi yok.');
  if (r.tur !== 'tamam') throw gecersiz(r.ileti);
  const yer = await okuyucu.yer();
  const [b] = await baglamlar(db, [r.icerik], yer, new Date());
  const d: TalepAlmaSonucu = logodanTalepDegerlendir(r.icerik, b!);
  if (d.kayit.durum === 'core') throw cakisma(`${LOGODAN_TALEP_ILETILERI.alinmis} CORE'daki talep: ${d.kayit.core?.no ?? '-'}.`);
  if (d.kalemler === null) throw cakisma(d.kayit.eksikler.join(' ') || 'Fiş alınamaz.');
  const acilan = await logodanTalepAc(db, kullanici, {
    logoKayitNo: r.icerik.logoKayitNo, logoNo: d.kayit.no, logoTarihi: r.icerik.tarih, projeId: d.projeId, kalemler: d.kalemler, yer,
  }, denetimEki);
  denetimEki([{ olay: 'Logo\'dan alındı', logoKayitNo: r.icerik.logoKayitNo, logoNo: d.kayit.no, talepId: acilan.id, talepNo: acilan.no }]);
  return { talepId: acilan.id, talepNo: acilan.no, kalemSayisi: acilan.kalemSayisi };
}
