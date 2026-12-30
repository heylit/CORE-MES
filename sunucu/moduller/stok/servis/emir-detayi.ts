import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { EmirDetayiCevabi, EmirYoluSatiri } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirSiparisSatirlari, emirTedarikDurumlari } from '../../satin-alma/disari.ts';
import { siparisinSevkleri } from '../../sevkiyat/disari.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { acikEmirKimlikleri, emirYoluEmirleri, siparisSatirlarininEmirleri, ustKayitAtalari, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import { adimEngelleri, adimMalzemesiIsi, binde, bindenMetin, emirSiparisiDurumu, onBinde, sevkEngeli } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirMalzemeAdimlari, type IlkAdim } from './emir-isleri.ts';
import { uretimEmriIsleri } from './emir-yolu.ts';
import { emirYerleri } from './parca-yeri.ts';
import { emirlerinParcaBirimleri } from './uretim.ts';

type Okunamayan = EmirDetayiCevabi['okunamayanlar'][number];
type Malzeme = EmirDetayiCevabi['malzemeler'][number];
type Siparis = EmirDetayiCevabi['siparisler'][number];
// Eksik malzemenin depodaki lotlarından, giriş sırasıyla yazılan; kalanı tek satırda toplanır.
const DEPO_LOTU_SINIRI = 5;
// Satın alma miktarı dört ondalıktır, depo üç.
const binlige = (m: string): bigint => (onBinde(m) + 5n) / 10n;

// 4746: Üretim emri işlerinde açılan satır. İşler listedeki satırın kendisidir (aynı okuma, aynı yetki süzgeci); burada yalnız adımların
// malzemesi, yapılamayan işin nedeni, malzemenin yeri ve siparişler eklenir. Okunamayan kaynak bildirilir, sıfır uydurulmaz.
export async function emirDetayi(db: Db, k: Kullanici, emirId: number, gunluk?: Gunluk, okuyucular?: Parameters<typeof uretimEmriIsleri>[4]): Promise<EmirDetayiCevabi> {
  const l = await uretimEmriIsleri(db, k, gunluk, undefined, okuyucular, emirId);
  const satir = l.satirlar.find((s) => s.emirId === emirId);
  const [emir] = await emirYoluEmirleri(db, [emirId]);
  if (satir === undefined || emir === undefined) throw bulunamadi('Emir açık değil ya da depo işi kalmadı.');
  const okunamayanlar: Okunamayan[] = [...l.okunamayanlar];
  const oku = async <T>(tur: Okunamayan, is: () => Promise<T>, bos: T): Promise<T> => {
    try { return await is(); } catch (hata) {
      gunluk?.uyar(`üretim emri ayrıntısı: ${tur} okunamadı`, hata);
      if (!okunamayanlar.includes(tur)) okunamayanlar.push(tur);
      return bos;
    }
  };
  const tedarik: typeof emirTedarikDurumlari = (d, u, i) => oku('siparis', () => emirTedarikDurumlari(d, u, i), []);
  const malzemeAdimlari = await oku('malzeme', async () => emirMalzemeAdimlari(db, await acikEmirKimlikleri(db, emirId), tedarik), []);
  const malzemeler = await oku('konum', () => malzemeYerleri(db, emir, malzemeAdimlari), []);
  const siparisler = await oku('siparis', () => emirSiparisleri(db, emir, satir), []);
  const sevkTamam = satir.sevk?.durum === 'Tamamlandı';
  // İşler okunamadıysa olmayan işin nedeni de bilinmez; sevk okunamadıysa bekliyor denmez.
  const islerOkunamadi = okunamayanlar.includes('depo');
  const sevkOkunamadi = satir.sevk === null && okunamayanlar.includes('sevk');
  return {
    emirId, okunamayanlar, malzemeler, siparisler,
    adimlar: satir.operasyonlar.map((a, i) => {
      const onceki = satir.operasyonlar[i - 1];
      const adim = emir.adimlar.find((x) => x.isEmriId === a.isEmriId)!;
      return {
        isEmriId: a.isEmriId, isler: a.isler, malzemeler: adimMalzemeleri(malzemeAdimlari.find((x) => x.girdi.opNo === a.opNo), k.islemler),
        yapilamayan: islerOkunamadi ? [] : adimEngelleri({
          fason: a.fason, tamam: adim.durum === 'tamam', firmaVar: adim.fasonFirmaId !== null, onceki: onceki === undefined ? null : { opNo: onceki.opNo, hazir: onceki.hazir },
          fasonda: adim.gonderilen - adim.donenSaglam - adim.donenHurda, eylemler: new Set(a.isler.flatMap((s) => [...s.eylemler, ...s.pasifEylemler ?? []].map((e) => e.anahtar))),
          dugmesizIs: a.isler.some((s) => s.eylemler.length === 0), islemler: k.islemler,
        }),
      };
    }),
    sevk: {
      durum: satir.sevk?.durum ?? (sevkOkunamadi ? 'Okunamadı' : 'Bekliyor'), ton: satir.sevk?.ton ?? 'pasif', isler: satir.isler,
      yapilamayan: islerOkunamadi || sevkOkunamadi ? [] : sevkEngeli({ isVar: satir.isler.length > 0, tamamlandi: sevkTamam, uretilen: satir.uretilen, emirBitti: emir.durum === 'bitti', islemler: k.islemler }),
    },
  };
}

// Düğme yalnız yetkisi olana (listedeki süzgeçle aynı); yetkisi olmayana neden yazılmaz, iş onun değildir.
function adimMalzemeleri(a: IlkAdim | undefined, islemler: readonly string[]): EmirDetayiCevabi['adimlar'][number]['malzemeler'] {
  if (a === undefined) return [];
  return a.girdi.malzemeler.flatMap((m) => {
    const acik = a.acikIstekler.filter((i) => i.malzemeId === m.malzemeId);
    const siradaki = acik.find((i) => i.kalan > 0n) ?? acik[0];
    const is = adimMalzemesiIsi({ ...a.girdi, istek: siradaki === undefined ? null : { id: siradaki.id, durum: siradaki.durum, yolda: siradaki.yolda, kalan: siradaki.kalan } }, m, islemler);
    if (is === null) return [];
    return [{
      malzemeId: m.malzemeId, ad: m.ad, birim: m.birim, ihtiyac: bindenMetin(m.ihtiyac), verilen: bindenMetin(m.verilen - (m.kapanan ?? 0n)), rezerve: bindenMetin(m.rezerve),
      durum: is.durum, ton: is.ton, istek: siradaki === undefined ? null : { id: siradaki.id, no: siradaki.no }, eylem: is.eylem, neden: is.neden,
    }];
  });
}

async function malzemeYerleri(db: Db, emir: EmirYoluEmri, adimlar: readonly IlkAdim[]): Promise<Malzeme[]> {
  const yerler = (await emirYerleri(db, [emir.id])).get(emir.id) ?? [];
  const birimler = (await emirlerinParcaBirimleri(db, [emir.id])).get(emir.id) ?? [];
  const eksik = [...new Set(adimlar.flatMap((a) => a.girdi.malzemeler.filter((m) => m.ihtiyac > m.verilen).map((m) => m.malzemeId)))];
  const kartlar = await malzemeOzetleri(db, [...new Set([...yerler.map((y) => y.malzemeId), ...eksik])]);
  const ad = (m: number): string | null => kartlar.get(m)?.ad ?? kartlar.get(m)?.kod ?? null;
  const hal = (m: number, statuId: number | null): string => {
    const p = birimler.find((x) => x.malzemeId === m && x.statuId === statuId);
    if (p !== undefined && p.opNo !== null) return `OP ${String(p.opNo)} bitti`;
    return m === emir.malzemeNo ? 'Ürün' : kartlar.get(m)?.tur === 'hammadde' ? 'Hammadde' : 'Malzeme';
  };
  const verilen = yerler.map((y): Malzeme => ({
    anahtar: `emir:${String(y.bakiyeId)}`, ad: ad(y.malzemeId), hal: hal(y.malzemeId, y.statuId), yer: y.yer, lotNo: y.lotNo, miktar: bindenMetin(binde(y.miktar)),
    birim: kartlar.get(y.malzemeId)?.birim ?? null, kalite: y.kalite, yolda: binde(y.yolda) > 0n ? bindenMetin(binde(y.yolda)) : null, verildi: true,
  }));
  const depoda: Malzeme[] = [];
  for (const m of eksik) {
    // İstasyondaki ve firmadaki lot başka işindir; depodan verilecek olan depodadır.
    const lotlar = (await sorgular.malzemeBakiyeleri(db, m)).filter((b) => binde(b.miktar) > 0n && ['raf_gozu', 'kabul', 'depo_zemini', 'karantina'].includes(b.konumTur) && !yerler.some((y) => y.bakiyeId === b.id));
    const satir = (b: (typeof lotlar)[number]): Malzeme => ({
      anahtar: `depo:${String(b.id)}`, ad: ad(m), hal: hal(m, b.statuId), yer: b.konumKod, lotNo: b.lotNo, miktar: bindenMetin(binde(b.miktar)), birim: kartlar.get(m)?.birim ?? null,
      kalite: b.kaliteDurumu, yolda: null, verildi: false,
    });
    depoda.push(...lotlar.slice(0, DEPO_LOTU_SINIRI).map(satir));
    for (const kalite of new Set(lotlar.slice(DEPO_LOTU_SINIRI).map((b) => b.kaliteDurumu))) {
      const kalan = lotlar.slice(DEPO_LOTU_SINIRI).filter((b) => b.kaliteDurumu === kalite);
      depoda.push({ ...satir(kalan[0]!), anahtar: `depo:${String(m)}:${kalite}`, yer: `Diğer ${String(kalan.length)} yer`, lotNo: null, miktar: bindenMetin(kalan.reduce((t, b) => t + binde(b.miktar), 0n)) });
    }
  }
  return [...verilen, ...depoda];
}

// Emrin bağlı olduğu satış satırı, emre alınan malzeme (partide ana emrin siparişi de) ve fason adımlarının siparişleri.
async function emirSiparisleri(db: Db, emir: EmirYoluEmri, satir: EmirYoluSatiri): Promise<Siparis[]> {
  const bugun = tesisGunu(Date.now());
  const satis = emir.siparisSatiriId === null ? undefined : (await siparisSatiriOzetleri(db, [emir.siparisSatiriId])).get(emir.siparisSatiriId);
  const atalar = (await ustKayitAtalari(db, [emir.id])).get(emir.id) ?? [];
  const fasonlar = satir.operasyonlar.filter((o) => o.fason);
  const alimlar = await emirSiparisSatirlari(db, [emir.id, ...atalar], fasonlar.map((o) => o.isEmriId));
  const firmalar = await firmaAdlari(db, [...(satis === undefined ? [] : [satis.firmaId]), ...alimlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId]))]);
  const kartlar = await malzemeOzetleri(db, [...new Set([...(satis === undefined ? [] : [satis.malzemeNo]), ...alimlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo]))])]);
  const ad = (m: number | null): string | null => (m === null ? null : kartlar.get(m)?.ad ?? kartlar.get(m)?.kod ?? null);
  const kur = (g: Pick<Siparis, 'anahtar' | 'tur' | 'no' | 'firma' | 'kalem' | 'birim' | 'termin'> & { miktar: bigint; gelen: bigint | null; kapali: boolean }): Siparis => {
    const { miktar, gelen, kapali, ...x } = g;
    const d = emirSiparisiDurumu({ tur: x.tur, miktar, gelen, kapali, termin: x.termin }, bugun);
    return { ...x, miktar: bindenMetin(miktar), gelen: gelen === null ? null : bindenMetin(gelen), kalan: d.kalan === null ? null : bindenMetin(d.kalan), durum: d.durum, ton: d.ton };
  };
  return [
    ...(satis === undefined ? [] : [kur({
      anahtar: `satis:${String(satis.id)}`, tur: 'satis', no: satis.siparisNo, firma: firmalar.get(satis.firmaId) ?? null, kalem: ad(satis.malzemeNo), birim: kartlar.get(satis.malzemeNo)?.birim ?? null,
      termin: satis.termin, miktar: binde(satis.miktar), gelen: await satirinGideni(db, satis), kapali: satis.siparisDurumu === 'kapandi' || satis.siparisDurumu === 'iptal',
    })]),
    ...alimlar.map((s) => {
      const fason = fasonlar.find((o) => o.isEmriId === s.isEmriId);
      return kur({
        anahtar: `alim:${String(s.satirId)}`, tur: fason === undefined ? 'malzeme' : 'fason', no: s.siparisNo, firma: s.firmaId === null ? s.tedarikciAdi : firmalar.get(s.firmaId) ?? s.tedarikciAdi,
        kalem: fason === undefined ? ad(s.malzemeNo) ?? s.kalemAdi : `OP ${String(fason.opNo)} · ${fason.ad}`, birim: s.birim, termin: s.termin,
        miktar: binlige(s.miktar), gelen: binlige(s.teslim), kapali: s.kapali,
      });
    }),
  ];
}
// Satış satırının müşteriye çıkmış adedi, satırın bütün emirleri ve stoktan sevki birlikte. Yola çıkmış bir sevkin adedi yazılmamışsa bilinmez.
async function satirinGideni(db: Db, satis: { id: number; siparisId: number }): Promise<bigint | null> {
  const emirler = new Set((await siparisSatirlarininEmirleri(db, [satis.id])).get(satis.id) ?? []);
  const gidenler = (await siparisinSevkleri(db, satis.siparisId)).filter((s) => !s.iptal && (s.durum === 'yolda' || s.durum === 'tamamlandi')
    && (s.uretimEmriId === null ? s.satisSiparisSatiriId === satis.id : emirler.has(s.uretimEmriId)));
  return gidenler.some((s) => s.adet === null) ? null : gidenler.reduce((t, s) => t + binlige(s.adet!), 0n);
}
