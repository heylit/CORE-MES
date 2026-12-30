// Sevk formu (5681): seçilen giden kalemlerin PDF'i. Kayıttan okunur, hiçbir şey yazılmaz; içerik `sevk-formu-kagidi.ts`tedir.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { pdfDosyaAdi } from '#paylasilan/pdf/belge-pdf.ts';
import { pdfArkasinaEkle } from '#paylasilan/pdf/pdf-ekle.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf, type FormBandi } from '#paylasilan/satin-alma-form-pdf.ts';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { kurumLogosuOku, sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzetleri, revizyonBilgileri } from '../malzemeler/disari.ts';
import { firmaOzetleri } from '../musteri-tedarikci/disari.ts';
import { fasonSiparisTedarikcileri } from '../satin-alma/disari.ts';
import { siparisSatiriOzetleri, teklifFormuKurumBilgisi } from '../siparisler/disari.ts';
import { isEmriOzetleri, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { isAyrintilariyla } from './isler-tablosu.ts';
import { firmaAdresMetni, sevkFormuEngeli, sevkFormuGruplari, type SevkFormuKalemi } from './kurallar.ts';
import { sevkFormuKagidi, type SevkFormuGirdisi } from './sevk-formu-kagidi.ts';
import { kalemdenCikanAdet } from './servis.ts';
import * as sorgu from './sorgular.ts';
import { kalemSatirlari } from './tum-isler.ts';
import { emirSiparisleri } from './urun-musterisi.ts';

const dolu = <T>(x: readonly (T | null | undefined)[]): T[] => x.filter((y): y is T => y != null);

// Ürün sevkinin lotları ve emirsiz gönderimin seçilen lotu stoktadır (kablolama.ts). Emirli fason gidişinin lotu forma yazılmaz.
export type SevkLotuCozucusu = (db: Db, kalemler: readonly { kalemId: number; isId: number | null; uretimEmriId: number; adet: string | null }[]) => Promise<ReadonlyMap<number, readonly string[]>>;
export type PartiLotuCozucusu = (db: Db, partiIdler: number[]) => Promise<ReadonlyMap<number, { lotNo: string }>>;
let sevkLotlari: SevkLotuCozucusu | null = null;
let partiLotlari: PartiLotuCozucusu | null = null;
export function sevkLotuCozucusuKaydet(cozucu: SevkLotuCozucusu | null): void { sevkLotlari = cozucu; }
export function partiLotuCozucusuKaydet(cozucu: PartiLotuCozucusu | null): void { partiLotlari = cozucu; }

const LOGO = /^data:image\/(png|jpeg);base64,(.+)$/;
async function formLogosu(db: Db): Promise<BelgeLogosu | null> {
  const m = LOGO.exec((await kurumLogosuOku(db)).logo ?? '');
  return m ? { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Buffer.from(m[2] ?? '', 'base64') } : null;
}
async function formBandi(db: Db): Promise<FormBandi> {
  const oku = async (a: 'dok-no' | 'rev-no' | 'rev-tarihi' | 'gizlilik' | 'uyari') => {
    const v = await sistemAyariOku(db, `sevkiyat.sevk-formu-${a}`);
    return typeof v === 'string' ? v : '';
  };
  return { dokNo: await oku('dok-no'), revNo: await oku('rev-no'), revTarihi: await oku('rev-tarihi'), gizlilik: await oku('gizlilik'), uyari: await oku('uyari') };
}

const tekMetin = (l: readonly (string | null | undefined)[]): string | null => [...new Set(dolu(l))].join(', ') || null;
// Yük işindir: aynı işin ikinci kaleminde yeniden sayılmaz, biri bilinmiyorsa toplam yazılmaz.
function yuk(satirlar: readonly SevkiyatIsi[]): string | null {
  const isler = [...new Map(satirlar.map((r) => [r.is?.id ?? r.anahtar, r])).values()];
  const kg = isler.every((r) => r.kilogram !== null) ? isler.reduce((t, r) => t + Number(r.kilogram), 0) : null;
  const palet = isler.every((r) => r.palet !== null && !r.paletOrtak) ? isler.reduce((t, r) => t + r.palet!, 0) : null;
  return [kg === null ? null : `${kg.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} kg`, palet === null ? null : `${String(palet)} palet`].filter((x) => x !== null).join(' · ') || null;
}

export async function sevkFormuGirdileri(db: Db, idler: readonly number[]): Promise<SevkFormuGirdisi[]> {
  const kalemler = await sorgu.gecerliKalemler(db, idler);
  if (kalemler.length < idler.length) throw bulunamadi('Seçilen sevkin kaydı yok: listeden kaldırılmış ya da işi iptal edilmiş. Listeyi yenileyin.');
  const kayit = new Map(kalemler.map((k) => [k.id, k]));
  const satirlar = await isAyrintilariyla(db, await kalemSatirlari(db, kalemler));
  const formlular: SevkFormuKalemi[] = [];
  for (const r of satirlar) {
    const k = kayit.get(r.kalemId!)!;
    // Çıkmış kalemde o çıkışın adedi: emir bitmeden çıkan ürününki stok hareketinden okunur.
    const adet = k.depoZamani === null ? r.adet : k.adet ?? (k.uretimEmriId === null ? null : await kalemdenCikanAdet(db, k.uretimEmriId, k.id));
    const engel = sevkFormuEngeli(r, adet);
    if (engel !== null) throw cakisma(engel);
    formlular.push({ r, adet: adet! });
  }

  const emirler = await uretimEmriOzetleri(db, dolu(satirlar.map((r) => r.uretimEmriId)));
  const kartlar = await malzemeOzetleri(db, dolu(satirlar.map((r) => r.malzemeNo)));
  const revizyonlar = await revizyonBilgileri(db, dolu(satirlar.map((r) => r.malzemeNo)));
  const firmalar = await firmaOzetleri(db, dolu(satirlar.map((r) => r.firmaId)));
  const adimlar = await isEmriOzetleri(db, dolu(kalemler.map((k) => (k.kaynak === 'fason' ? k.isEmriId : null))));
  const fasonSiparisleri = await fasonSiparisTedarikcileri(db, dolu(kalemler.map((k) => (k.kaynak === 'fason' ? k.isEmriId : null))));
  const emirSiparisi = await emirSiparisleri(db, dolu(kalemler.map((k) => (k.kaynak === 'urun' ? k.uretimEmriId : null))));
  const satislar = await siparisSatiriOzetleri(db, dolu(kalemler.map((k) => k.satisSiparisSatiriId)));
  const lotlar = await sevkLotlari?.(db, kalemler.flatMap((k) => (k.kaynak === 'urun' && k.uretimEmriId !== null ? [{ kalemId: k.id, isId: k.isId, uretimEmriId: k.uretimEmriId, adet: k.adet }] : [])));
  const partiler = await partiLotlari?.(db, dolu(kalemler.map((k) => k.partiId)));
  const { unvan, adres, telefon, eposta } = await teklifFormuKurumBilgisi(db);

  return sevkFormuGruplari(formlular).map(({ fason, cikti, tarih, kalemler: grup }): SevkFormuGirdisi => {
    const ilk = grup[0]!.r;
    const firma = ilk.firmaId === null ? undefined : firmalar.get(ilk.firmaId);
    const aliciAdresi = firma === undefined ? null : firmaAdresMetni(firma);
    const yer = ilk.yer === null ? null : dolu([ilk.yer.ad === ilk.firmaAd ? null : ilk.yer.ad, ilk.yer.adres]).join(', ') || null;
    return {
      fason, cikti, tarih, kurum: { unvan, adres, telefon, eposta },
      alici: { ad: firma?.ad ?? ilk.firmaAd ?? 'Firma seçilmedi', adres: aliciAdresi, telefon: firma?.telefon ?? null },
      teslimYeri: yer === null || yer === aliciAdresi?.replaceAll('\n', ', ') ? null : yer,
      irsaliyeNo: tekMetin(grup.map((x) => x.r.belgeNo)),
      tasima: {
        sekil: ilk.tasima === null ? null : ilk.tasima === 'firma' ? 'Firma alır' : 'Bizim araç',
        arac: ilk.arac?.ad ?? ilk.depo?.arac ?? null, plaka: ilk.arac?.plaka ?? null, sofor: ilk.arac?.sofor ?? ilk.depo?.sofor ?? null, yuk: yuk(grup.map((x) => x.r)),
      },
      teslimEden: cikti ? tekMetin(grup.map((x) => x.r.depo?.kisiAd)) : null,
      satirlar: grup.map(({ r, adet }) => {
        const k = kayit.get(r.kalemId!)!;
        const kart = r.malzemeNo === null ? undefined : kartlar.get(r.malzemeNo);
        const adim = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
        const siparis = k.uretimEmriId !== null && k.kaynak === 'urun' ? emirSiparisi.get(k.uretimEmriId) : k.satisSiparisSatiriId === null ? undefined : satislar.get(k.satisSiparisSatiriId);
        const partiLotu = k.partiId === null ? undefined : partiler?.get(k.partiId)?.lotNo;
        return {
          kalemId: k.id, malzemeKodu: kart?.kod ?? null, malzemeAd: r.malzemeAd ?? r.aciklama ?? 'Malzeme seçilmedi',
          revizyon: emirler.get(k.uretimEmriId ?? 0)?.parcaRevizyonKodu ?? revizyonlar.get(r.malzemeNo ?? 0)?.etiket ?? null,
          lotlar: lotlar?.get(k.id) ?? (partiLotu === undefined ? [] : [partiLotu]), adet, birim: r.birim, emirNo: r.emirNo,
          siparisNo: fason ? null : siparis?.siparisNo ?? null, musteriSiparisNo: fason ? null : siparis?.musteriSiparisNo ?? null,
          islem: !fason ? null : adim === undefined ? r.aciklama : dolu([`OP ${String(adim.opNo)}`, adim.ad]).join(' · '),
          fasonSiparisNo: fason && k.isEmriId !== null ? fasonSiparisleri.get(k.isEmriId)?.siparisNo ?? null : null,
        };
      }),
    };
  });
}

export async function sevkFormuDosyasi(db: Db, idler: readonly number[]): Promise<IkiliCevap> {
  const girdiler = await sevkFormuGirdileri(db, idler);
  const bant = await formBandi(db);
  const logo = await formLogosu(db);
  const yaziTipleri = await formYaziTipleri();
  const kagitlar = girdiler.map((g) => sevkFormuKagidi(g, bant, logo));
  let pdf = await satinAlmaFormPdf(kagitlar[0]!, yaziTipleri);
  for (const k of kagitlar.slice(1)) pdf = await pdfArkasinaEkle(pdf, await satinAlmaFormPdf(k, yaziTipleri));
  const veri = Buffer.from(pdf);
  const ad = pdfDosyaAdi(kagitlar.length === 1 ? kagitlar[0]!.belgeAdi : `Sevk formları ${String(kagitlar.length)} adet`);
  return { tur: 'application/pdf', ad, boyut: veri.length, akis: async function* () { yield veri; } };
}
