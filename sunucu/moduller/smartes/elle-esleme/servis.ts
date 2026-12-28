import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { ozetliKilitAl } from '#cekirdek/kilit.ts';
import {
  SMARTES_ADAY_AZAMI, type SmartesAdayi, type SmartesAdaylariCevabi, type SmartesBagCevabi, type SmartesBagKoparCevabi, type SmartesBagKoparGovdesi, type SmartesEsleCevabi, type SmartesEsleGovdesi,
} from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { type EmirAdimi, emirAdimlari, isEmriOzeti, isEmriOzetleri, smartesAdimlari, smartesKaynakliEmirler } from '../../uretim-emirleri/disari.ts';
import { acikIstekler, istekKapat } from '../elle-gonderim/sorgular.ts';
import { gitmezNedeni } from '../elle-gonderim/servis.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import {
  type AynaSatiri, aynaParametreleri, aynaSatiriOku, eskiBicimOzetMi, ESLESMEMIS_ILETISI, gecmisSayimParametreleri, ILERLEME_METODU, isEmriDurumuOku, OKUMA_METOTLARI, stokListesiEksigi,
} from '../kurallar.ts';
import { SURUYOR } from '../kapatma/kurallar.ts';
import { acikKapatmalar, numaraninKapatmasi } from '../kapatma/sorgular.ts';
import { baglantiDurumu, gidecekIsEmirleri, type GidecekAday, gonderimDegeri, hataMetni, istenenSayimlariAl, okumaCagrisi, smartesStoklari } from '../servis.ts';
import { smartesTarihi, type TabloSatiri } from '../soap.ts';
import { aktarimSirasiAl, alimGrubuKilidi, eksikKarariYaz, sonEksikKararlari } from '../sorgular.ts';
import { bekleyenIstegiBirak } from '../bekletme/servis.ts';
import { adayEngeli, adaySirasi, adayUyarilari, arananiTasir, ayniIs, bagOzeti, type EslenecekAdim } from './kurallar.ts';
import {
  acikKuyruk, aynadakiTekKayit, aynayiBagla, aynayiCoz, bagiSil, bagYaz, emirOlanNolar, gideniKilitle, kapananSayimlariAc, kayitSahipleri, kuyruguKapat, olayYaz, oncekiSayimlariBeklet,
} from './sorgular.ts';

const GUN = 86_400_000;
// Adaylar iki yıl önceden bir yıl sonraya planlanmış iş emirleridir; WorkordersList iş emrini planlanan başlangıcıyla süzer.
const ADAY_GERI_MS = 730 * GUN;
const ADAY_ILERI_MS = 365 * GUN;
const KAPALI = 'SmartES bağlantısı kapalı';

interface Eslenecek { adim: EmirAdimi; aday: GidecekAday; emirNo: string; is: EslenecekAdim }

async function eslenecegiBul(db: Db, isEmriId: number, simdi: Date): Promise<Eslenecek> {
  const o = await isEmriOzeti(db, isEmriId);
  if (o === null) throw bulunamadi('İş emri bulunamadı.');
  if ((await smartesKaynakliEmirler(db, [o.uretimEmriId])).has(o.uretimEmriId)) throw cakisma('SmartES\'ten alınan emir zaten SmartES kaydına bağlıdır.');
  const adim = (await emirAdimlari(db, [o.uretimEmriId])).find((a) => a.isEmriId === isEmriId)!;
  const aday = (await gidecekIsEmirleri(db, smartesTarihi(simdi).slice(0, 10), false, false, new Set([o.uretimEmriId]))).find((i) => i.isEmriId === isEmriId);
  if (aday === undefined) throw cakisma(`Adım eşlenemez: ${gitmezNedeni(adim)}.`);
  const kod = gonderimDegeri(aday, null, smartesTarihi(simdi).slice(0, 10), false, true).kod;
  return { adim, aday, emirNo: o.emirNo, is: { stokNo: aday.stokNo, operasyonKodu: kod, adet: aday.adet } };
}

async function kapatmaSurmuyorMu(db: Db, isEmriId: number): Promise<void> {
  const [k] = await acikKapatmalar(db, [isEmriId]);
  if (k !== undefined) throw cakisma(`Adım ${SURUYOR[k.islem]}; sonucunu bekleyin.`);
}

async function bagsizMi(db: Db, isEmriId: number): Promise<void> {
  const g = await gideniKilitle(db, isEmriId);
  if (g !== null && eskiBicimOzetMi(g.eskiBicimOzeti)) throw cakisma(`${ESLESMEMIS_ILETISI}.`);
  if (g?.kabul === true) throw cakisma(`Adım zaten SmartES'teki ${g.no} kaydına bağlı; önce bağı koparın.`);
  await bekleyenIstegiBirak(db, isEmriId);
  if ((await acikIstekler(db, [isEmriId])).size > 0) throw cakisma('Adım SmartES\'e gönderilmek üzere sırada; sonucunu bekleyin.');
  await kapatmaSurmuyorMu(db, isEmriId);
}

async function kayitlariOku(istemci: SmartesIstemcisi, suzgec: 'StockInformation' | 'WorkOrderNo', deger: string, simdi: Date): Promise<AynaSatiri[]> {
  const stoklar = await smartesStoklari(istemci, simdi);
  if (typeof stoklar === 'string') throw cakisma(`SmartES okunamadı: ${stoklar}`);
  const p = aynaParametreleri(new Date(simdi.getTime() - ADAY_GERI_MS), new Date(simdi.getTime() + ADAY_ILERI_MS)).map(([ad, d]) => [ad, ad === suzgec ? deger : d] as const);
  const r = await okumaCagrisi(istemci, ILERLEME_METODU, p, simdi, istemci.anlik);
  if (r.tur !== 'basarili') throw cakisma(`SmartES okunamadı: ${hataMetni(r)}`);
  const eksik = stokListesiEksigi(stoklar, r.deger);
  if (eksik !== null) throw cakisma(`SmartES okunamadı: ${eksik}`);
  return r.deger.flatMap((x) => aynaSatiriOku(x, stoklar) ?? []);
}

const acikIstemci = async (db: Db, istemci: SmartesIstemcisi | null): Promise<SmartesIstemcisi> => {
  if (istemci === null || baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma(`${KAPALI}; kayıtlar okunamaz.`);
  return istemci;
};

// Kayıtların CORE'daki yeri: bağlı olduğu adım ya da alındığı emir.
async function engeller(db: Db, satirlar: readonly AynaSatiri[], isEmriId: number, hepsi: readonly AynaSatiri[]): Promise<Map<number, string | null>> {
  const nolar = [...new Set(satirlar.map((x) => x.no))];
  const sahipler = (await kayitSahipleri(db, satirlar.map((x) => x.smartesId), nolar)).filter((g) => g.isEmriId !== isEmriId);
  const adlar = await isEmriOzetleri(db, sahipler.map((g) => g.isEmriId));
  const alinan = await emirOlanNolar(db, nolar);
  const bagli = await smartesAdimlari(db, satirlar.map((x) => x.smartesId));
  return new Map(satirlar.map((x) => {
    // CORE'un kendi numarasıyla açtığı (ya da açmayı denediği) kaydın operasyonu tutulmaz: numara tek başına o adımındır.
    const s = sahipler.find((g) => g.smartesId === x.smartesId || (g.no === x.no && (g.smartesId === null || ayniIs({ no: g.no, operasyon: g.operasyon }, x))));
    const o = s === undefined ? undefined : adlar.get(s.isEmriId);
    return [x.smartesId, adayEngeli({
      satir: x, ayni: hepsi.filter((y) => ayniIs(x, y)).length, emirOldu: alinan.has(x.no) || bagli.has(x.smartesId),
      bagliAdim: s === undefined ? null : o === undefined ? 'Silinmiş bir CORE' : `${o.emirNo} OP ${String(o.opNo)}`,
    })];
  }));
}

// SmartES'ten o anda okur, hiçbir şey yazmaz. Arama önce stokta, yoksa iş emri numarasında aranır.
export async function eslemeAdaylari(db: Db, isEmriId: number, ara: string | undefined, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesAdaylariCevabi> {
  const e = await eslenecegiBul(db, isEmriId, simdi);
  const c = await acikIstemci(db, istemci);
  const metin = ara === undefined || ara === '' ? e.is.stokNo : ara;
  let okunan = await kayitlariOku(c, 'StockInformation', metin, simdi);
  if (!okunan.some((x) => arananiTasir(x, metin))) okunan = await kayitlariOku(c, 'WorkOrderNo', metin, simdi);
  const satirlar = [...new Map(okunan.filter((x) => arananiTasir(x, metin)).map((x) => [x.smartesId, x])).values()];
  const engel = await engeller(db, satirlar, isEmriId, okunan);
  const adaylar = satirlar.map((x): SmartesAdayi => ({
    smartesId: x.smartesId, no: x.no, stok: x.stok, operasyon: x.operasyon, istasyon: x.istasyon, adet: x.adet, uretilen: x.uretilen, tarih: x.isEmriTarihi?.toISOString() ?? null,
    engel: engel.get(x.smartesId) ?? null, uyarilar: adayUyarilari(e.is, x),
  })).sort(adaySirasi);
  return {
    isEmriId, emirNo: e.emirNo, opNo: e.adim.opNo, ad: e.adim.ad, stokNo: e.is.stokNo, adet: e.is.adet, ara: metin, fazlasiVar: adaylar.length > SMARTES_ADAY_AZAMI,
    adaylar: adaylar.slice(0, SMARTES_ADAY_AZAMI),
  };
}

// SmartES'e hiçbir şey yazmaz. Kayıt ve çalışmaları o anda okunur: o ana kadarki adet eşlemeden öncedir ve kişi "Al" diyene dek yazılmaz, sonraki
// artış kendiliğinden yazılır. SmartES okunurken satır kilitlenmez; kayıt hâlâ boşta mı diye kilit altında yeniden bakılır.
export async function esle(db: Db, kisiId: number, g: SmartesEsleGovdesi, istemci: SmartesIstemcisi | null, saat: () => Date = () => new Date()): Promise<SmartesEsleCevabi> {
  const okumaBasi = saat();
  const e = await eslenecegiBul(db, g.isEmriId, okumaBasi);
  const c = await acikIstemci(db, istemci);
  const okunan = await kayitlariOku(c, 'WorkOrderNo', g.no, okumaBasi);
  const satir = okunan.find((x) => x.smartesId === g.smartesId && x.no === g.no);
  if (satir === undefined) throw cakisma(`${g.no} kaydı SmartES'te bulunamadı ya da değişti; listeyi yenileyin.`);
  const d = await okumaCagrisi(c, OKUMA_METOTLARI['is-emri-durumu'], gecmisSayimParametreleri(g.no, { bas: new Date(okumaBasi.getTime() - GUN), son: okumaBasi }), okumaBasi, c.anlik);
  if (d.tur !== 'basarili') throw cakisma(`SmartES'teki sayımlar okunamadı: ${hataMetni(d)}`);
  const durum = d.deger.filter((x: TabloSatiri) => { const k = isEmriDurumuOku(x); return k?.isEmriNo === g.no && ayniIs({ no: g.no, operasyon: k.operasyonKodu }, satir); });

  await ozetliKilitAl(db, alimGrubuKilidi(g.no));
  await aktarimSirasiAl(db);
  await bagsizMi(db, g.isEmriId);
  const kapanan = await numaraninKapatmasi(db, g.no);
  if (kapanan !== null) throw cakisma(`${g.no} kaydı ${SURUYOR[kapanan.islem]}; sonucunu bekleyin.`);
  const engel = (await engeller(db, [satir], g.isEmriId, okunan)).get(satir.smartesId) ?? null;
  if (engel !== null) throw cakisma(`${g.no} eşlenemez: ${engel}.`);
  const zaman = saat();
  const operasyon = satir.operasyon!;
  // Kaydın adedi bilinmiyorsa CORE'un adedi temel alınır: fark görünmez, sonraki değişiklik gider.
  const adet = satir.adet !== null && Number.isInteger(satir.adet) ? satir.adet : e.is.adet;
  await bagYaz(db, { isEmriId: g.isEmriId, no: g.no, smartesId: g.smartesId, operasyon, ozet: bagOzeti(adet), tarih: satir.isEmriTarihi, bagZamani: okumaBasi, zaman });
  await aynayiBagla(db, g.no, g.smartesId, g.isEmriId);
  await olayYaz(db, { isEmriId: g.isEmriId, tur: 'eslendi', no: g.no, smartesId: g.smartesId, operasyon, gerekce: null, kisiId, zaman });
  await kapananSayimlariAc(db, g.isEmriId);
  await istenenSayimlariAl(db, { durum, red: [], okumaBasi, zaman });
  await oncekiSayimlariBeklet(db, g.isEmriId);
  return { emirNo: e.emirNo, opNo: e.adim.opNo, smartesNo: g.no, bekleyen: (await acikKuyruk(db, g.isEmriId)).adet };
}

async function baglisiniBul(db: Db, isEmriId: number) {
  const o = await isEmriOzeti(db, isEmriId);
  if (o === null) throw bulunamadi('İş emri bulunamadı.');
  const g = await gideniKilitle(db, isEmriId);
  if (g === null || !g.kabul) throw cakisma('Adımın SmartES bağı yok.');
  if (eskiBicimOzetMi(g.eskiBicimOzeti)) throw cakisma(`${ESLESMEMIS_ILETISI}.`);
  return { o, g };
}

export async function bagOku(db: Db, isEmriId: number): Promise<SmartesBagCevabi> {
  const { o, g } = await baglisiniBul(db, isEmriId);
  const k = await acikKuyruk(db, isEmriId);
  const ad = (await emirAdimlari(db, [o.uretimEmriId])).find((a) => a.isEmriId === isEmriId)?.ad ?? '';
  return { isEmriId, emirNo: o.emirNo, opNo: o.opNo, ad, smartesNo: g.no, elle: g.smartesId !== null, bekleyen: k.adet, hareket: k.hareket };
}

// SmartES'e hiçbir şey yazmaz. Yazılmış sayım CORE'da kalır, yazılmamışı nedeniyle kapanır. İz ve yok sayma kararı bağla aynı işlemdedir: arada
// koşan ayna ve alım turu aynı işi ikinci emir olarak açamaz.
export async function bagiKopar(db: Db, kisiId: number, g: SmartesBagKoparGovdesi, saat: () => Date = () => new Date()): Promise<SmartesBagKoparCevabi> {
  await ozetliKilitAl(db, alimGrubuKilidi(g.no));
  await aktarimSirasiAl(db);
  const { o, g: bag } = await baglisiniBul(db, g.isEmriId);
  if (bag.no !== g.no) throw cakisma(`Adım artık SmartES'teki ${bag.no} kaydına bağlı; sayfayı yenileyin.`);
  await kapatmaSurmuyorMu(db, g.isEmriId);
  const zaman = saat();
  const kayit = bag.smartesId === null ? await aynadakiTekKayit(db, bag.no) : { smartesId: bag.smartesId, operasyon: bag.operasyon };
  const kapanan = await acikKuyruk(db, g.isEmriId);
  await kuyruguKapat(db, g.isEmriId, zaman);
  await istekKapat(db, [g.isEmriId], { durum: 'dustu', ileti: 'SmartES bağı koparıldı' }, zaman);
  await bagiSil(db, g.isEmriId);
  await aynayiCoz(db, g.isEmriId);
  await olayYaz(db, { isEmriId: g.isEmriId, tur: 'koparildi', no: bag.no, smartesId: kayit?.smartesId ?? null, operasyon: kayit?.operasyon ?? null, gerekce: g.gerekce, kisiId, zaman });
  if ((await sonEksikKararlari(db, [bag.no])).get(bag.no)?.tur !== 'yok-say') {
    await eksikKarariYaz(db, { grup: bag.no, tur: 'yok-say', gerekce: `SmartES bağı koparıldı (${o.emirNo} OP ${String(o.opNo)}): ${g.gerekce}`.slice(0, 500), kisiId });
  }
  return { emirNo: o.emirNo, opNo: o.opNo, smartesNo: bag.no, kapananSayim: kapanan.adet, kapananHareket: kapanan.hareket };
}
