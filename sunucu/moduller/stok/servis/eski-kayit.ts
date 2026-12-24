import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ESKI_KAYIT_SINIRI, type EskiKayitDegisenleri, type EskiKayitDuzeltGovdesi, type EskiKayitlarCevabi, type EskiKayitSatiri } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { kalemlerinSevkFaturalari } from '../../finans/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { siparisSatirlari, siparisTeslimleriniKilitle, teslimKayitlari, teslimleriDuzelt } from '../../satin-alma/disari.ts';
import { cikmisKalemleriDuzelt, cikmisUrunKalemleri, kalanSevk, urunKalemleriniKilitle } from '../../sevkiyat/disari.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { fasonDonusIslemleri, fasonHareketleriGetir, sevkIcinEmriKilitle, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { cikanKalemKarari, degisenKayitlar, donusunAdediZamanla, ESKI_KAYIT_DEGISTI, fasonTeslimiKarari, sadeMiktar } from '../eski-kayit-kurallar.ts';
import { binde, bindenMetin, fasonTeslimMiktari, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kalemlerdenCikanAdetler } from './dis-akis.ts';
import { fasonDonusBelgeleri } from './fason-gidis.ts';
import { kartDonusumBilgileri } from './giris.ts';

const anahtar = (k: { tur: string; kimlik: number }): string => `${k.tur}:${String(k.kimlik)}`;
const gruplaHaritada = <T>(l: readonly T[], ad: (x: T) => number): Map<number, T[]> => {
  const m = new Map<number, T[]>();
  for (const x of l) m.set(ad(x), [...(m.get(ad(x)) ?? []), x]);
  return m;
};

// 4839: siparişe adet yerine stok miktarı yazılmış fason teslimleri. Dönen adet, belgeyle aynı işlemde yazılan dönüş kaydındadır.
async function fasonKayitlari(db: Db, satirIdler: readonly number[] | null): Promise<EskiKayitSatiri[]> {
  if (satirIdler?.length === 0) return [];
  const l = await sorgular.fasonTeslimSatirlari(db, satirIdler);
  if (l.length === 0) return [];
  const teslimler = new Map((await teslimKayitlari(db, l.map((x) => x.satirId))).map((t) => [`${String(t.malKabulSatirId)}:${String(t.siparisSatirId)}`, t]));
  const siparisler = new Map((await siparisSatirlari(db, l.map((x) => x.siparisSatirId))).map((x) => [x.id, x]));
  const malzemeNolar = [...new Set(l.map((x) => x.malzemeId))];
  const kartlar = await malzemeOzetleri(db, malzemeNolar);
  const donusum = await kartDonusumBilgileri(db, malzemeNolar);
  const isler = [...new Set(l.map((x) => x.isEmriId))];
  const belgeler = await fasonDonusBelgeleri(db, isler);
  const donusler = gruplaHaritada(await fasonDonusIslemleri(db, isler), (d) => d.isEmriId);
  const zamanli = gruplaHaritada((await fasonHareketleriGetir(db, isler)).filter((h) => h.kaynak === 'hareket' && h.yon === 'donus'), (d) => d.isEmriId);
  const kabuller = gruplaHaritada(await sorgular.fasonIsiKabulZamanlari(db, isler), (x) => x.isEmriId);
  return l.flatMap((x): EskiKayitSatiri[] => {
    const t = teslimler.get(`${String(x.satirId)}:${String(x.siparisSatirId)}`);
    const ss = siparisler.get(x.siparisSatirId);
    if (t === undefined || ss === undefined) return [];
    const adet = (donusler.get(x.isEmriId) ?? []).filter((d) => belgeler.get(d.id) === x.malKabulNo)[x.isSirasi]?.adet
      ?? donusunAdediZamanla(x, (kabuller.get(x.isEmriId) ?? []).map((k) => k.zaman), zamanli.get(x.isEmriId) ?? []);
    const kart = donusum.get(x.malzemeId);
    const dogru = adet === null ? null : fasonTeslimMiktari({ adet: String(adet), stokMiktari: bindenMetin(binde(x.miktar)), siparisBirimi: ss.birim, kart });
    const karar = fasonTeslimiKarari({ ...t, siparisBirimi: ss.birim, stokBirimi: kart?.stokBirimi ?? null, stokMiktari: x.miktar, adetBiliniyor: adet !== null, dogru });
    if (karar === null) return [];
    return [{
      tur: 'fason', kimlik: x.satirId, no: x.malKabulNo, zaman: x.zaman, siparisNo: ss.siparisNo, firma: ss.tedarikciAdi, malzeme: kartlar.get(x.malzemeId)?.ad ?? null, birim: ss.birim,
      simdi: sadeMiktar(t.net), ...karar, siparis: { satirId: ss.id, miktar: sadeMiktar(ss.miktar), teslim: sadeMiktar(t.siparisTeslimi) }, kalan: null, faturali: t.faturali, kapali: t.kapali,
    }];
  });
}

// 4726: emir bitmeden çıkıp bütün sağlamla yazılmış ürün kalemleri; kalan parça sevke bırakılamıyor.
async function urunKayitlari(db: Db, emirIdleri: readonly number[] | null): Promise<EskiKayitSatiri[]> {
  if (emirIdleri?.length === 0) return [];
  const hepsi = await cikmisUrunKalemleri(db, emirIdleri);
  const cikmis = hepsi.filter((k) => k.cikti && k.adet !== null);
  if (cikmis.length === 0) return [];
  const emirler = await uretimEmriOzetleri(db, cikmis.map((k) => k.uretimEmriId));
  const cikan = await kalemlerdenCikanAdetler(db, cikmis.flatMap((k) => { const e = emirler.get(k.uretimEmriId); return e === undefined ? [] : [{ kalemId: k.id, uretimEmriId: e.id, emirNo: e.emirNo }]; }));
  const kartlar = await malzemeOzetleri(db, [...new Set([...emirler.values()].flatMap((e) => (e.malzemeNo === null ? [] : [e.malzemeNo])))]);
  const faturalar = await kalemlerinSevkFaturalari(db, cikmis.map((k) => ({ kalemId: k.id, isId: k.isId })));
  const siparisler = await siparisSatiriOzetleri(db, [...new Set([...emirler.values()].flatMap((e) => (e.siparisSatiriId === null ? [] : [e.siparisSatiriId])))]);
  const firmalar = await firmaAdlari(db, [...new Set([...siparisler.values()].map((x) => x.firmaId))]);
  return cikmis.flatMap((k): EskiKayitSatiri[] => {
    const e = emirler.get(k.uretimEmriId);
    if (e === undefined) return [];
    const kart = e.malzemeNo === null ? undefined : kartlar.get(e.malzemeNo);
    const karar = cikanKalemKarari({
      adet: k.adet!, cikan: cikan.get(k.id) ?? null, erken: k.erken, stokIzlenir: kart !== undefined && stoklanirMi(kart.tur), emirBitti: e.durum === 'bitti', saglam: e.saglamAdet, faturaNolari: faturalar.get(k.id) ?? [],
    });
    if (karar === null) return [];
    const ss = e.siparisSatiriId === null ? undefined : siparisler.get(e.siparisSatiriId);
    const kalan = karar.elleNedeni !== null || e.saglamAdet === null ? null
      : kalanSevk(String(e.saglamAdet), hepsi.filter((x) => x.uretimEmriId === e.id).map((x) => (x.id === k.id ? { adet: karar.dogru } : x)));
    return [{
      tur: 'urun', kimlik: k.id, no: e.emirNo, zaman: k.zaman!, siparisNo: ss?.siparisNo ?? null, firma: ss === undefined ? null : firmalar.get(ss.firmaId) ?? null, malzeme: kart?.ad ?? null, birim: 'adet',
      simdi: sadeMiktar(k.adet!), ...karar, siparis: null, kalan: kalan === null ? null : sadeMiktar(kalan), faturali: faturalar.has(k.id), kapali: false,
    }];
  });
}

export async function eskiKayitlar(db: Db): Promise<EskiKayitlarCevabi> {
  const l = [...await fasonKayitlari(db, null), ...await urunKayitlari(db, null)];
  // Düzeltilebilir satır elle bakılacakların arkasında kalıp sınıra takılmaz.
  const sirali = [...l.filter((k) => k.elleNedeni === null), ...l.filter((k) => k.elleNedeni !== null)];
  return { kayitlar: sirali.slice(0, ESKI_KAYIT_SINIRI), toplam: l.length };
}

// Liste, teslim yazan (talep) ve kalem yazan (emir, sonra kalem) yolların kilitleri alındıktan sonra yeniden kurulur: kişinin gördüğü miktar
// değişmişse hiçbir satır yazılmaz. Stok hareketi yazılmaz; stok miktarı zaten doğrudur.
export async function eskiKayitlariDuzelt(db: Db, k: Kullanici, g: EskiKayitDuzeltGovdesi, denetimEki: (x: readonly DenetimSecimi[]) => void): Promise<{ duzelen: number }> {
  const fasonIdler = g.satirlar.flatMap((x) => (x.tur === 'fason' ? [Number(x.kimlik)] : []));
  const kalemIdler = new Set(g.satirlar.flatMap((x) => (x.tur === 'urun' ? [Number(x.kimlik)] : [])));
  const fasonSatirlari = fasonIdler.length === 0 ? [] : await sorgular.fasonTeslimSatirlari(db, fasonIdler);
  await siparisTeslimleriniKilitle(db, fasonSatirlari.map((x) => x.siparisSatirId));
  const emirIdleri = kalemIdler.size === 0 ? [] : [...new Set((await cikmisUrunKalemleri(db)).filter((x) => kalemIdler.has(x.id)).map((x) => x.uretimEmriId))].sort((a, b) => a - b);
  for (const id of emirIdleri) { await sevkIcinEmriKilitle(db, id); await urunKalemleriniKilitle(db, id); }
  const simdiki = new Map([...await fasonKayitlari(db, fasonIdler), ...await urunKayitlari(db, emirIdleri)].map((x) => [anahtar(x), x]));
  const degisen = degisenKayitlar(g.satirlar, simdiki);
  if (degisen.length > 0) {
    throw cakisma(ESKI_KAYIT_DEGISTI, { degisen: degisen.map((x) => {
      const y = simdiki.get(anahtar({ tur: x.tur, kimlik: Number(x.kimlik) }));
      return { tur: x.tur, kimlik: Number(x.kimlik), no: y?.no ?? null, dogru: y?.dogru ?? null };
    }) } satisfies EskiKayitDegisenleri);
  }
  const secilen = g.satirlar.map((x) => simdiki.get(anahtar({ tur: x.tur, kimlik: Number(x.kimlik) }))!);
  const stokMiktari = new Map(fasonSatirlari.map((x) => [x.satirId, bindenMetin(binde(x.miktar))]));
  await teslimleriDuzelt(db, k, secilen.flatMap((x) => (x.siparis === null ? [] : [{ malKabulSatirId: x.kimlik, siparisSatirId: x.siparis.satirId, miktar: x.dogru!, stokMiktar: stokMiktari.get(x.kimlik)! }])));
  const kalemler = emirIdleri.length === 0 ? [] : await cikmisUrunKalemleri(db, emirIdleri);
  const emirler = await uretimEmriOzetleri(db, emirIdleri);
  for (const emirId of emirIdleri) {
    const cikan = new Map(kalemler.flatMap((x) => (x.uretimEmriId === emirId && kalemIdler.has(x.id) ? [[x.id, simdiki.get(`urun:${String(x.id)}`)!.dogru!] as const] : [])));
    await cikmisKalemleriDuzelt(db, emirId, String(emirler.get(emirId)!.saglamAdet), cikan);
  }
  denetimEki(secilen.map((x) => ({ tur: x.tur, kimlik: x.kimlik, no: x.no, eskiMiktar: x.simdi, yeniMiktar: x.dogru })));
  return { duzelen: secilen.length };
}
