import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { UretimGirisiKaydetCevabi, UretimGirisiKaydetGirdisi, UretimGirisiKontrolCevabi, UretimGirisiKontrolGirdisi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import type { DefterEki } from '../../musteri-tedarikci/disari.ts';
import { telafiYaz } from '../../smartes/disari.ts';
import { toplamEmirleriniKilitle, toplamlariYaz, uretimGirisiEmirleri, YENI_ENGEL, yeniEngeller, type DusulenKayit, type GirisEmri, type ToplamSonucu } from '../../uretim-emirleri/disari.ts';
import { refakatEtiketi } from '../kurallar.ts';
import { emirlerinNetDegisimi, ertelenenKisitlariKos, refakatPartileriBul, sonHareketNo } from '../sorgular.ts';
import { kalan } from '../uretim-girisi-kurallar.ts';
import { donulenYer, donusBelgeleri, donusYaz, type DonusBelgesi } from './uretim-girisi-fason.ts';

// 4770 D2: kontrol ile kayıt aynı yazmayı koşar; kontrol sonucu okuyup ara noktaya döner, hiçbir satır kalmaz (yalnız kimlik sayaçları ilerler).
// Stoğun fiş ve bakiye denetimleri işlem sonuna ertelenmiştir: sonuç okunmadan önce koşturulur, yoksa kontrol "olur" der, kayıt reddedilirdi.
const GERI_AL = cakisma('Üretim girişi kontrolü geri alındı.');

async function yaz(db: Db, kullanici: Kullanici, g: UretimGirisiKontrolGirdisi, belgeler: ReadonlyMap<number, DonusBelgesi>, denetimEki: DefterEki): Promise<ToplamSonucu> {
  const kayitAdi = async (k: DusulenKayit): Promise<string> => {
    const [kisi, lot] = [await kisiAdlari(db, [k.kisiId]), await lotAdlari(db, [k])];
    const lotAdi = k.refakatPartisiId === null ? null : lot.get(k.refakatPartisiId) ?? null;
    const [gun, saat] = tesisSaati(Date.parse(k.zaman)).split(' ') as [string, string];
    return `${gun.split('-').reverse().join('.')} ${saat} ${kisi.get(k.kisiId) ?? `#${String(k.kisiId)}`} kaydı (${String(k.eski)} adet${lotAdi === null ? '' : `, lot ${lotAdi}`})`;
  };
  const sonuc = await toplamlariYaz(db, kullanici, g, {
    kayitAdi, donusYaz: (d) => donusYaz(db, kullanici, belgeler.get(d.isEmriId), d), donulenYer: (d) => donulenYer(db, d),
    telafiYaz: (d) => telafiYaz(db, d), denetimEki,
  });
  await ertelenenKisitlariKos(db);
  return sonuc;
}
async function lotAdlari(db: Db, kayitlar: readonly DusulenKayit[]): Promise<Map<number, string>> {
  const idler = [...new Set(kayitlar.flatMap((k) => (k.refakatPartisiId === null ? [] : [k.refakatPartisiId])))];
  if (idler.length === 0) return new Map();
  const partiler = await refakatPartileriBul(db, idler);
  const emirNo = new Map((await uretimGirisiEmirleri(db, [...new Set(partiler.map((p) => p.uretimEmriId))])).map((e) => [e.id, e.emirNo]));
  return new Map(partiler.map((p) => [p.id, p.uretimLotNo ?? refakatEtiketi(emirNo.get(p.uretimEmriId) ?? null, p.uretimEmriId, p.sira)]));
}

type Hal = UretimGirisiKontrolCevabi['operasyonlar'][number]['once'];
const halleri = (emirler: readonly GirisEmri[]): Map<number, Hal> => new Map(emirler.flatMap((e) => e.adimlar).map((a) =>
  [a.isEmriId, { gelen: a.gelen, saglam: a.saglam, hurda: a.hurda, kalan: kalan(a), bitti: a.durum === 'tamam' }]));

export async function uretimGirisiniKontrolEt(db: Db, kullanici: Kullanici, g: UretimGirisiKontrolGirdisi): Promise<UretimGirisiKontrolCevabi> {
  let cevap: UretimGirisiKontrolCevabi | null = null;
  const r = await kayitNoktasi(db, async () => {
    const belgeler = await donusBelgeleri(db, g);
    // Eski sayılar kilitten sonra okunur: araya giren başka kayıt bu kaydın etkisi gibi görünmesin.
    const { emirIdleri } = await toplamEmirleriniKilitle(db, g.operasyonlar.map((o) => o.isEmriId));
    const hareket = await sonHareketNo(db);
    const once = halleri(await uretimGirisiEmirleri(db, emirIdleri));
    const x = await yaz(db, kullanici, g, belgeler, () => undefined);
    const sonra = await uretimGirisiEmirleri(db, x.emirIdleri);
    const son = halleri(sonra);
    const stok = await emirlerinNetDegisimi(db, x.emirIdleri, hareket);
    const malzeme = await malzemeOzetleri(db, stok.map((m) => m.malzemeId));
    const kisi = await kisiAdlari(db, x.dusulen.map((k) => k.kisiId));
    const lot = await lotAdlari(db, x.dusulen);
    cevap = {
      engeller: x.engeller, uyarilar: [...new Set(x.uyarilar)], yenidenAcilan: x.yenidenAcilan, bekleyen: x.bekleyen,
      dusulen: x.dusulen.map((k) => ({
        isEmriId: k.isEmriId, tur: k.tur, kisi: kisi.get(k.kisiId) ?? `#${String(k.kisiId)}`, zaman: k.zaman,
        lot: k.refakatPartisiId === null ? null : lot.get(k.refakatPartisiId) ?? null, eski: k.eski, yeni: k.yeni,
      })),
      operasyonlar: sonra.flatMap((e) => e.adimlar.flatMap((a) => {
        const [o, s] = [once.get(a.isEmriId), son.get(a.isEmriId)!];
        return o === undefined || JSON.stringify(o) === JSON.stringify(s) ? []
          : [{ emirId: e.id, emirNo: e.emirNo, parca: e.parcaAd || null, isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, once: o, sonra: s }];
      })),
      stok: stok.map((m) => ({ ...m, malzeme: malzeme.get(m.malzemeId)?.ad ?? `#${String(m.malzemeId)}`, birim: malzeme.get(m.malzemeId)?.birim ?? '' })),
    };
    throw GERI_AL;
  });
  if (!r.tamam && r.hata !== GERI_AL) throw r.hata;
  return cevap!;
}

export async function uretimGirisiniKaydet(db: Db, kullanici: Kullanici, { onaylanan, ...g }: UretimGirisiKaydetGirdisi, denetimEki: DefterEki = () => undefined): Promise<UretimGirisiKaydetCevabi> {
  // Uç, denetim ekini bir kez alır; bir kayıtta birkaç firma fason işaretlenebilir.
  const iz: Parameters<DefterEki>[0][number][] = [];
  const x = await yaz(db, kullanici, g, await donusBelgeleri(db, g), (satirlar) => { iz.push(...satirlar); });
  if (iz.length > 0) denetimEki(iz);
  const yeni = yeniEngeller(onaylanan, x.engeller);
  if (yeni.length > 0) throw cakisma(YENI_ENGEL, { yeniEngeller: yeni });
  return { yazilan: x.yazilan, bitirilen: x.bitirilen.length, uyarilar: [...new Set(x.uyarilar)] };
}
