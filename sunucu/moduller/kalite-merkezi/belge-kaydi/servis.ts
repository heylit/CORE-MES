import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { olcumRaporuKagidi } from '#paylasilan/olcum-raporu.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { pdfArkasinaEkle } from '#paylasilan/pdf/pdf-ekle.ts';
import { satinAlmaFormPdf, type FormBandi, type FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KmBelgeCikarCevabi, KmBelgeKipi, KmCikanBelge, KmOlcumRaporu, KmOlcumRaporuCevabi, KmRaporSatiri } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { modulDeposuTutamagi } from '../../dosya/disari.ts';
import { aletKimlikleri } from '../../kalibrasyon/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimKararSayaclari, bolunmeAileleri, emirNolari, emrinBirlesmisKollari, hataliKayitlari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { emirlerinAletEtkisi } from '../alet-etkisi/servis.ts';
import { formBandi, formLogosu } from '../gkk-formu-pdf.ts';
import { olcumKapanisMaddesi, olcumSonucu } from '../kurallar.ts';
import { cevapBekleyenSayisi } from '../olcum-cevabi/servis.ts';
import { kapanisNcrDurumlari, kapanisOlcumDurumu } from '../servis.ts';
import { emirOlcumSayaclari, resimBalonlari } from '../sorgular.ts';
import { gosterilenRevizyonlar } from '../studyo.ts';
import { BELGE_ILETILERI, ayriRaporlananKollar, cikarmaEngeli, raporResimleri, raporSayilari } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const depo = modulDeposuTutamagi('kalite-merkezi');
const PDF_SINIRI = { turler: ['pdf'] as const, azamiBayt: 20 * 1024 * 1024 };
const dosyaKaydi = (belgeId: number): string => `cikan-belge/${String(belgeId)}`;

// Birleşen kolun parçası ana işte sürer; ölçümü ve bekleyeni de ana işin sayılır.
export const raporEmirleri = async (db: Db, uretimEmriId: number): Promise<number[]> => [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];

type OlcumKaynagi = (db: Db, emirIdler: readonly number[]) => Promise<ReadonlyMap<number, sorgular.RaporOlcumu>>;
const butunOlcumler: OlcumKaynagi = async (db, idler) => new Map((await sorgular.raporOlcumleri(db, idler)).map((o) => [o.balonId, o]));

export async function raporuKur(db: Db, uretimEmriId: number, emirIdler: readonly number[], olcumleriOku: OlcumKaynagi): Promise<KmOlcumRaporu> {
  const emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (emir === undefined) throw bulunamadi(BELGE_ILETILERI.emirYok);
  const parca = emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const resimler = emir.malzemeNo === null ? [] : raporResimleri(await sorgular.emrinResimleri(db, emirIdler, emir.malzemeNo));
  const revizyonlar = await gosterilenRevizyonlar(db, resimler);
  const resim = new Map(resimler.map((r) => [r.id, r]));
  const olcumler = await olcumleriOku(db, emirIdler);
  const kisiler = await kisiAdlari(db, [...new Set([...olcumler.values()].map((o) => o.kisiId))]);
  const aletler = new Map((await aletKimlikleri(db)).map((a) => [a.id, a.no]));
  const olculenler = [...olcumler.values()].filter((o) => o.adet > 0).map((o) => o.balonId);
  const satirlar = (await resimBalonlari(db, resimler.map((r) => r.id), olculenler)).map((b): KmRaporSatiri => {
    const o = olcumler.get(b.id);
    const sonuc = o === undefined || o.dustu ? null : olcumSonucu(b, { deger: o.deger ?? undefined, nitel: o.nitel ?? undefined });
    return {
      balonId: b.id, no: b.no, resim: resim.get(b.resimId)!.ad, revizyon: revizyonlar.get(b.resimId) ?? null, nominal: b.nominal, alt: b.alt, ust: b.ust, kritik: b.kritik, kaldirildi: o?.kaldirildi ?? false,
      son: o === undefined || sonuc === null || 'ret' in sonuc ? null : {
        deger: o.deger, nitel: o.nitel, uygun: sonuc.uygun, kisi: kisiler.get(o.kisiId) ?? null, zaman: o.zaman, alet: o.aletId === null ? null : aletler.get(o.aletId) ?? null,
      },
      adet: o?.adet ?? 0, enAz: o?.enAz ?? null, enCok: o?.enCok ?? null,
      oncekiDisi: Math.max(0, (o?.disi ?? 0) - (sonuc !== null && !('ret' in sonuc) && !sonuc.uygun ? 1 : 0)),
    };
  });
  return {
    emirNo: emir.emirNo, emirAdedi: emir.adet, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '', satirlar, ...raporSayilari(satirlar),
    yanlisYazim: [...olcumler.values()].reduce((t, o) => t + o.yanlis, 0),
  };
}

// Yalnız bu emrin ve birleşmiş kollarının bekleyeni; başka emrin kaydı belgeyi etkilemez. Kolun satırı kolun numarasıyla başlar.
export async function bekleyenler(db: Db, uretimEmriId: number, emirIdler: readonly number[]): Promise<string[]> {
  const nolar = emirIdler.length === 1 ? new Map<number, string>() : await emirNolari(db, emirIdler);
  const on = (emirId: number, opNo: number | null): string => {
    const bas = [emirId === uretimEmriId ? '' : nolar.get(emirId) ?? '', opNo === null ? '' : `Op ${String(opNo)}`].filter(Boolean).join(' ');
    return bas === '' ? '' : `${bas}: `;
  };
  const kararlar = await adimKararSayaclari(db, emirIdler);
  const ncrler = await kapanisNcrDurumlari(db, emirIdler);
  const satirlar: string[] = [];
  for (const id of emirIdler) {
    for (const a of kararlar.get(id) ?? []) if (a.kararBekliyor > 0) satirlar.push(`${on(id, a.opNo)}${String(a.kararBekliyor)} parça kalite kararı bekliyor`);
    for (const h of await hataliKayitlari(db, { acik: true, emirId: id })) satirlar.push(`${on(id, h.isEmri.opNo)}${String(h.adet)} hatalı parça karar bekliyor`);
    const ncr = ncrler.get(id);
    if (ncr?.durum === 'eksik') satirlar.push(`${on(id, null)}${ncr.ayrinti ?? ''}`);
  }
  // Numune sayımı toplamdır: ölçüm kolda yapıldıysa ana işte "ölçüm yok" denmez.
  const sayac = (await emirOlcumSayaclari(db, [...emirIdler])).reduce((t, s) => ({
    numune: t.numune + s.numune, kararsiz: t.kararsiz + s.kararsiz, ret: t.ret + s.ret, olcum: t.olcum + s.olcum, uygunsuzOlcum: t.uygunsuzOlcum + s.uygunsuzOlcum,
  }), { numune: 0, kararsiz: 0, ret: 0, olcum: 0, uygunsuzOlcum: 0 });
  const olcum = sayac.numune + sayac.olcum === 0 ? await kapanisOlcumDurumu(db, uretimEmriId) : olcumKapanisMaddesi(sayac, false);
  if (olcum?.durum === 'eksik') satirlar.push(olcum.ayrinti ?? '');
  const cevapsiz = await cevapBekleyenSayisi(db, emirIdler);
  if (cevapsiz > 0) satirlar.push(`${String(cevapsiz)} sınır dışı ölçüm cevap bekliyor`);
  for (const e of await emirlerinAletEtkisi(db, emirIdler)) satirlar.push(`${String(e.olcum)} ölçüm, kalibrasyonu uygunsuz çıkan ${e.aletNo} ile alınmış; karar bekliyor`);
  return satirlar;
}

async function bolunme(db: Db, uretimEmriId: number, emirIdler: readonly number[]): Promise<Pick<KmOlcumRaporuCevabi, 'ayriKollar' | 'ustEmir'>> {
  const aile = await bolunmeAileleri(db, [uretimEmriId], true);
  const kollar = ayriRaporlananKollar(aile, uretimEmriId, emirIdler);
  const ustId = aile.find((u) => u.id === uretimEmriId)?.ustId ?? null;
  const nolar = await emirNolari(db, ustId === null ? kollar : [...kollar, ustId]);
  return { ayriKollar: kollar.flatMap((id) => nolar.get(id) ?? []), ustEmir: ustId === null ? null : nolar.get(ustId) ?? null };
}

export async function belgeKipi(db: Db): Promise<KmBelgeKipi> {
  const kip = await sistemAyariOku(db, 'kalite-merkezi.belge-bekleyen-karar');
  return kip === 'durdur' || kip === 'gec' ? kip : 'sor';
}

export const damgala = (icerik: object, bekleyen: readonly string[]): string => createHash('sha256').update(JSON.stringify([icerik, bekleyen])).digest('hex');

export async function belgeleriAdlandir(db: Db, satirlar: readonly sorgular.CikanBelgeSatiri[]): Promise<KmCikanBelge[]> {
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((b) => b.kisiId))]);
  return satirlar.map(({ kisiId, ...b }) => ({ ...b, kisi: adlar.get(kisiId) ?? null }));
}

export async function olcumRaporu(db: Db, uretimEmriId: number): Promise<KmOlcumRaporuCevabi> {
  const emirIdler = await raporEmirleri(db, uretimEmriId);
  const rapor = await raporuKur(db, uretimEmriId, emirIdler, butunOlcumler);
  const bekleyen = await bekleyenler(db, uretimEmriId, emirIdler);
  return {
    rapor, bekleyen, kip: await belgeKipi(db), damga: damgala(rapor, bekleyen), ...await bolunme(db, uretimEmriId, emirIdler),
    belgeler: await belgeleriAdlandir(db, await sorgular.emrinBelgeleri(db, uretimEmriId, 'olcum-raporu')),
  };
}

// Bütün belge türlerinin tek çıkış yolu: görülen içerik değiştiyse durur, ayara göre neden ister, numara verir, içeriği ve PDF'i saklar.
export async function belgeCikar<T extends object>(db: Db, kullanici: Kullanici, uretimEmriId: number, g: { damga: string; neden: string | null }, b: {
  tur: sorgular.BelgeTuru; icerik: T; kayit: Parameters<typeof sorgular.belgeEkle>[1]['icerik'];
  kagitlar: (belge: { no: string; tarih: string; kisi: string }, bant: FormBandi, logo: BelgeLogosu | null) => readonly FormKagidi[];
}): Promise<KmBelgeCikarCevabi> {
  const bekleyen = await bekleyenler(db, uretimEmriId, await raporEmirleri(db, uretimEmriId));
  if (damgala(b.icerik, bekleyen) !== g.damga) throw cakisma(BELGE_ILETILERI.degisti);
  const engel = cikarmaEngeli(bekleyen, await belgeKipi(db), g.neden);
  if (engel === 'durdur') throw cakisma(BELGE_ILETILERI.durdur);
  if (engel === 'neden') throw dogrulama(BELGE_ILETILERI.neden, 'neden');
  const no = await numaraAl(db, `kalite-merkezi.${b.tur}-no`, { varMi: (n) => sorgular.belgeNoVarMi(db, n) });
  const kisi = (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? '';
  const yazi = await formYaziTipleri();
  let pdf: Uint8Array | null = null;
  for (const k of b.kagitlar({ no, tarih: new Date().toISOString(), kisi }, await formBandi(db, b.tur), await formLogosu(db))) {
    const form = await satinAlmaFormPdf(k, yazi);
    pdf = pdf === null ? form : await pdfArkasinaEkle(pdf, form);
  }
  const dosya = Buffer.from(pdf!);
  const ozet = createHash('sha256').update(dosya).digest('hex');
  const belge = await sorgular.belgeEkle(db, {
    tur: b.tur, no, uretimEmriId, icerik: b.kayit, pdfOzeti: ozet, bekleyen, neden: bekleyen.length === 0 ? null : g.neden, kisiId: kullanici.id,
  });
  await depo.icerikYaz(db, kullanici.id, ozet, dosya);
  await depo.dosyaBagla(db, kullanici, { ozet, kayit: dosyaKaydi(belge.id), ad: `${no}.pdf`, belgeTuru: null }, PDF_SINIRI);
  return { belge: (await belgeleriAdlandir(db, [belge]))[0]! };
}

export async function olcumRaporuCikar(db: Db, kullanici: Kullanici, uretimEmriId: number, g: { damga: string; neden: string | null }): Promise<KmBelgeCikarCevabi> {
  const rapor = await raporuKur(db, uretimEmriId, await raporEmirleri(db, uretimEmriId), butunOlcumler);
  if (rapor.satirlar.length === 0) throw cakisma(BELGE_ILETILERI.olcuYok);
  if (rapor.satirlar.every((s) => s.son === null)) throw cakisma(BELGE_ILETILERI.olcumYok);
  return belgeCikar(db, kullanici, uretimEmriId, g, { tur: 'olcum-raporu', icerik: rapor, kayit: rapor, kagitlar: (b, bant, logo) => [olcumRaporuKagidi(rapor, b, bant, logo)] });
}

// Saklanan dosya açılır, yeniden üretilmez.
export async function belgePdf(db: Db, belgeId: number): Promise<IkiliCevap> {
  const b = await sorgular.belgeOzeti(db, belgeId);
  const akis = b === null ? null : await depo.dosyaAkisi(db, dosyaKaydi(belgeId), b.pdfOzeti);
  if (akis === null) throw bulunamadi(BELGE_ILETILERI.belgeYok);
  return akis;
}
