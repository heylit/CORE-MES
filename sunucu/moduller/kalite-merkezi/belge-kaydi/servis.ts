import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { olcumRaporuKagidi } from '#paylasilan/olcum-raporu.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KmBelgeCikarCevabi, KmBelgeKipi, KmCikanBelge, KmOlcumRaporu, KmOlcumRaporuCevabi, KmRaporSatiri } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { modulDeposuTutamagi } from '../../dosya/disari.ts';
import { aletKimlikleri } from '../../kalibrasyon/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimKararSayaclari, hataliKayitlari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { formBandi, formLogosu } from '../gkk-formu-pdf.ts';
import { olcumSonucu } from '../kurallar.ts';
import { kapanisNcrDurumu, kapanisOlcumDurumu } from '../servis.ts';
import { resimBalonlari } from '../sorgular.ts';
import { gosterilenRevizyonlar } from '../studyo.ts';
import { BELGE_ILETILERI, cikarmaEngeli, raporResimleri, raporSayilari } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const depo = modulDeposuTutamagi('kalite-merkezi');
const PDF_SINIRI = { turler: ['pdf'] as const, azamiBayt: 20 * 1024 * 1024 };
const dosyaKaydi = (belgeId: number): string => `cikan-belge/${String(belgeId)}`;

async function raporuKur(db: Db, uretimEmriId: number): Promise<KmOlcumRaporu> {
  const emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (emir === undefined) throw bulunamadi(BELGE_ILETILERI.emirYok);
  const parca = emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const resimler = emir.malzemeNo === null ? [] : raporResimleri(await sorgular.emrinResimleri(db, uretimEmriId, emir.malzemeNo));
  const revizyonlar = await gosterilenRevizyonlar(db, resimler);
  const resim = new Map(resimler.map((r) => [r.id, r]));
  const olcumler = new Map((await sorgular.raporOlcumleri(db, uretimEmriId)).map((o) => [o.balonId, o]));
  const kisiler = await kisiAdlari(db, [...new Set([...olcumler.values()].map((o) => o.kisiId))]);
  const aletler = new Map((await aletKimlikleri(db)).map((a) => [a.id, a.no]));
  const satirlar = (await resimBalonlari(db, resimler.map((r) => r.id))).map((b): KmRaporSatiri => {
    const o = olcumler.get(b.id);
    const sonuc = o === undefined || o.dustu ? null : olcumSonucu(b, { deger: o.deger ?? undefined, nitel: o.nitel ?? undefined });
    return {
      balonId: b.id, no: b.no, resim: resim.get(b.resimId)!.ad, revizyon: revizyonlar.get(b.resimId) ?? null, nominal: b.nominal, alt: b.alt, ust: b.ust, kritik: b.kritik,
      son: o === undefined || sonuc === null || 'ret' in sonuc ? null : {
        deger: o.deger, nitel: o.nitel, uygun: sonuc.uygun, kisi: kisiler.get(o.kisiId) ?? null, zaman: o.zaman, alet: o.aletId === null ? null : aletler.get(o.aletId) ?? null,
      },
      adet: o?.adet ?? 0, enAz: o?.enAz ?? null, enCok: o?.enCok ?? null,
    };
  });
  return {
    emirNo: emir.emirNo, emirAdedi: emir.adet, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '', satirlar, ...raporSayilari(satirlar),
    yanlisYazim: [...olcumler.values()].reduce((t, o) => t + o.yanlis, 0),
  };
}

// Yalnız bu emrin bekleyeni; başka emrin kaydı belgeyi etkilemez.
async function bekleyenler(db: Db, uretimEmriId: number): Promise<string[]> {
  const parca = ((await adimKararSayaclari(db, [uretimEmriId])).get(uretimEmriId) ?? []).filter((a) => a.kararBekliyor > 0);
  const hatali = await hataliKayitlari(db, { acik: true, emirId: uretimEmriId });
  const maddeler = [await kapanisOlcumDurumu(db, uretimEmriId), await kapanisNcrDurumu(db, uretimEmriId)];
  return [
    ...parca.map((a) => `${a.opNo === null ? '' : `Op ${String(a.opNo)}: `}${String(a.kararBekliyor)} parça kalite kararı bekliyor`),
    ...hatali.map((h) => `Op ${String(h.isEmri.opNo)}: ${String(h.adet)} hatalı parça karar bekliyor`),
    ...maddeler.flatMap((m) => (m?.durum === 'eksik' ? m.ayrinti ?? [] : [])),
  ];
}

async function belgeKipi(db: Db): Promise<KmBelgeKipi> {
  const kip = await sistemAyariOku(db, 'kalite-merkezi.belge-bekleyen-karar');
  return kip === 'durdur' || kip === 'gec' ? kip : 'sor';
}

const damgala = (rapor: KmOlcumRaporu, bekleyen: readonly string[]): string => createHash('sha256').update(JSON.stringify([rapor, bekleyen])).digest('hex');

async function belgeleriAdlandir(db: Db, satirlar: readonly sorgular.CikanBelgeSatiri[]): Promise<KmCikanBelge[]> {
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((b) => b.kisiId))]);
  return satirlar.map(({ kisiId, ...b }) => ({ ...b, kisi: adlar.get(kisiId) ?? null }));
}

export async function olcumRaporu(db: Db, uretimEmriId: number): Promise<KmOlcumRaporuCevabi> {
  const rapor = await raporuKur(db, uretimEmriId);
  const bekleyen = await bekleyenler(db, uretimEmriId);
  return {
    rapor, bekleyen, kip: await belgeKipi(db), damga: damgala(rapor, bekleyen),
    belgeler: await belgeleriAdlandir(db, await sorgular.emrinBelgeleri(db, uretimEmriId, 'olcum-raporu')),
  };
}

export async function olcumRaporuCikar(db: Db, kullanici: Kullanici, uretimEmriId: number, g: { damga: string; neden: string | null }): Promise<KmBelgeCikarCevabi> {
  const rapor = await raporuKur(db, uretimEmriId);
  if (rapor.satirlar.length === 0) throw cakisma(BELGE_ILETILERI.olcuYok);
  if (rapor.satirlar.every((s) => s.son === null)) throw cakisma(BELGE_ILETILERI.olcumYok);
  const bekleyen = await bekleyenler(db, uretimEmriId);
  if (damgala(rapor, bekleyen) !== g.damga) throw cakisma(BELGE_ILETILERI.degisti);
  const engel = cikarmaEngeli(bekleyen, await belgeKipi(db), g.neden);
  if (engel === 'durdur') throw cakisma(BELGE_ILETILERI.durdur);
  if (engel === 'neden') throw dogrulama(BELGE_ILETILERI.neden, 'neden');
  const no = await numaraAl(db, 'kalite-merkezi.olcum-raporu-no', { varMi: (n) => sorgular.belgeNoVarMi(db, n) });
  const kisi = (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? '';
  const kagit = olcumRaporuKagidi(rapor, { no, tarih: new Date().toISOString(), kisi }, await formBandi(db, 'olcum-raporu'), await formLogosu(db));
  const pdf = Buffer.from(await satinAlmaFormPdf(kagit, await formYaziTipleri()));
  const ozet = createHash('sha256').update(pdf).digest('hex');
  const belge = await sorgular.belgeEkle(db, {
    tur: 'olcum-raporu', no, uretimEmriId, icerik: rapor, pdfOzeti: ozet, bekleyen, neden: bekleyen.length === 0 ? null : g.neden, kisiId: kullanici.id,
  });
  await depo.icerikYaz(db, kullanici.id, ozet, pdf);
  await depo.dosyaBagla(db, kullanici, { ozet, kayit: dosyaKaydi(belge.id), ad: `${no}.pdf`, belgeTuru: null }, PDF_SINIRI);
  return { belge: (await belgeleriAdlandir(db, [belge]))[0]! };
}

// Saklanan dosya açılır, yeniden üretilmez.
export async function belgePdf(db: Db, belgeId: number): Promise<IkiliCevap> {
  const b = await sorgular.belgeOzeti(db, belgeId);
  const akis = b === null ? null : await depo.dosyaAkisi(db, dosyaKaydi(belgeId), b.pdfOzeti);
  if (akis === null) throw bulunamadi(BELGE_ILETILERI.belgeYok);
  return akis;
}
