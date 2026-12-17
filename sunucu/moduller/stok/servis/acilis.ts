import { type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  ACILIS_SATIR_SINIRI, type AcilisOturumu, type AcilisSatirCevabi, type AcilisSatiri, type AcilisSatirKomutu, type AcilisSayimiCevabi, type AcilisSayimlariCevabi,
  type MalzemeTuru,
} from '#paylasilan/sozlesme/stok.ts';
import { numaraAl } from '../../ayarlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri, sktTakipliKartlar } from '../../malzemeler/disari.ts';
import { acilisAciklamasi, ACILIS_IPTAL_OTURUM_KAPALI, ACILIS_OTURUM_KAPALI, acilisKonumEngeli, baslangicSatirDenetimi, binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { tersCevir } from './hareket.ts';
import { bakiyeDegistir, belgeNo, hareket, korumali, partiyiNoylaAc } from './ortak.ts';
import { bekleyenlereDagit } from './uretim.ts';

// 4596 b: depo açılış sayımı. Oturum açılırken deponun bakiye görüntüsü alınır (bitirde eski stok bu kadar sıfırlanır, Risk R-1).
// Sayan palet başına satır yazar: satır o an kendi lot no'sunu alır (etiket ve QR kimliği palettir); aktif kartın satırı oturumun başlangıç
// belgesine giriş olarak yazılır. Taslak kartın satırı kart onayını bekler (D2). Sayanın cevabında Logo miktarı yoktur (M9).
const SAYIM_LISTESI_SINIRI = 50;
const MAL_KABUL_SIRA_SINIRI = 32767;

async function oturumCevabi(db: Db, s: sorgular.AcilisSayimiHam): Promise<AcilisOturumu> {
  const kisiler = await kisiAdlari(db, [...new Set([s.acanId, ...(s.bitirenId === null ? [] : [s.bitirenId])])]);
  return {
    id: s.id, depoId: s.depoId, depoKod: s.depoKod, depoAd: s.depoAd, durum: s.durum, belgeId: s.malKabulId, belgeNo: s.belgeNo,
    acilis: s.acilis, acanAd: kisiler.get(s.acanId) ?? null, bitis: s.bitis, bitirenAd: s.bitirenId === null ? null : kisiler.get(s.bitirenId) ?? null,
    goruntuSatiri: await sorgular.acilisGoruntuSayisi(db, s.id), sayilar: await sorgular.acilisSayilari(db, s.id),
  };
}
async function satirlariCevir(db: Db, l: readonly sorgular.AcilisSatiriHam[]): Promise<AcilisSatiri[]> {
  const ozet = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeId))]);
  const kisiler = await kisiAdlari(db, [...new Set(l.map((x) => x.kisiId))]);
  return l.map((x) => {
    const o = ozet.get(x.malzemeId);
    return {
      id: x.id, konumId: x.konumId, konumKod: x.konumKod, malzemeId: x.malzemeId, malzemeKod: o?.kod ?? null, malzemeAd: o?.ad ?? null, birim: o?.birim ?? null,
      lotNo: x.lotNo, paletNo: x.paletNo, miktar: x.miktar, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, sertifikaNo: x.sertifikaNo,
      sonKullanma: x.sonKullanma, durum: x.durum, beklemeNedeni: x.beklemeNedeni, kisiAd: kisiler.get(x.kisiId) ?? null, zaman: x.zaman,
    };
  });
}
async function oturumGetir(db: Db, id: number, kilit = false): Promise<sorgular.AcilisSayimiHam> {
  const s = await sorgular.acilisSayimiBul(db, id, kilit);
  if (!s) throw bulunamadi('Açılış sayımı bulunamadı.');
  return s;
}

export async function acilisSayimlari(db: Db): Promise<AcilisSayimlariCevabi> {
  const l = await sorgular.acilisSayimlari(db, SAYIM_LISTESI_SINIRI);
  const oturumlar: AcilisOturumu[] = [];
  for (const s of l) oturumlar.push(await oturumCevabi(db, s));
  return { oturumlar };
}

// Depoda açık oturum varsa o döner (iki kişi aynı anda açarsa tek oturum).
export async function acilisSayimiAc(db: Db, k: Kullanici, depoId: number): Promise<AcilisSayimiCevabi> {
  if (!(await sorgular.depoVarMi(db, depoId))) throw dogrulama('Depo bulunamadı ya da pasif.', 'depoId');
  await sorgular.acilisDepoKilidi(db, depoId);
  const varOlan = await sorgular.acikAcilisSayimi(db, depoId);
  if (varOlan) return acilisSayimiOku(db, varOlan.id, {});
  const id = await sorgular.acilisSayimiAc(db, { depoId, kisiId: k.id });
  await sorgular.acilisGoruntusuAl(db, id, depoId);
  return acilisSayimiOku(db, id, {});
}

export async function acilisSayimiOku(db: Db, id: number, s: { konumId?: number | undefined; malzemeId?: number | undefined }): Promise<AcilisSayimiCevabi> {
  const o = await oturumGetir(db, id);
  const satirlar = await sorgular.acilisSatirlari(db, id, { konumId: s.konumId ?? null, malzemeId: s.malzemeId ?? null, enCok: ACILIS_SATIR_SINIRI });
  return { oturum: await oturumCevabi(db, o), satirlar: await satirlariCevir(db, satirlar) };
}

async function satirCevabi(db: Db, sayimId: number, satirId: number): Promise<AcilisSatirCevabi> {
  const x = (await sorgular.acilisSatiriBul(db, satirId))!;
  return { oturum: await oturumCevabi(db, await oturumGetir(db, sayimId)), satir: (await satirlariCevir(db, [x]))[0]! };
}

// "Kaydet ve bas": oturum satırı kilitlenir (palet ve belge sırası yarışsız); aynı kaynak kimliği ikinci satır açmaz (Risk R-2).
// Satır denetimi Excel başlangıç stoğunun kuralıdır (kart aktif, stoklanır, konum serbest giriş alır, birim, SKT); lot no sunucuda verilir.
export async function acilisSatiriYaz(db: Db, k: Kullanici, sayimId: number, g: AcilisSatirKomutu): Promise<AcilisSatirCevabi> {
  const kaynakKimligi = `kisi:${k.id}:${g.kaynakKimligi}`;
  const o = await oturumGetir(db, sayimId, true);
  const onceki = await sorgular.acilisSatiriKaynaktan(db, kaynakKimligi);
  if (onceki) {
    if (onceki.sayimId !== sayimId) throw cakisma('Bu kayıt başka bir açılış sayımına yazıldı.');
    return satirCevabi(db, sayimId, onceki.id);
  }
  if (o.durum !== 'acik') throw cakisma(ACILIS_OTURUM_KAPALI);
  const malzemeId = Number(g.malzemeId);
  const konum = await sorgular.konumBul(db, Number(g.konumId));
  if (!konum) throw dogrulama('Konum bulunamadı.', 'konumId');
  const konumEngeli = acilisKonumEngeli({ konumDeposu: konum.depoId, oturumDeposu: o.depoId, depoKod: o.depoKod });
  if (konumEngeli) throw dogrulama(konumEngeli, 'konumId');
  const ozet = (await malzemeOzetleri(db, [malzemeId])).get(malzemeId);
  const tur = (ozet?.tur as MalzemeTuru | undefined) ?? null;
  const demirbas = tur === 'demirbas';
  const sonKullanma = g.sonKullanma ?? null;
  const r = baslangicSatirDenetimi({
    malzemeKodu: null, malzeme: ozet ? { kod: ozet.kod, ad: ozet.ad, birim: ozet.birim, tur: tur!, aktif: ozet.onayDurumu === 'aktif' } : null,
    konumKodu: konum.kod, konum: { tur: konum.tur, aktif: konum.aktif }, miktar: g.miktar, lotNo: null, lot: null, malzemeId: ozet ? malzemeId : null,
    dosyadaBaskaKart: null, partiBilgisiVar: g.tedarikciPartiNo != null || g.dokumNo != null || g.sertifikaNo != null,
    sonKullanma, sktTakipli: (await sktTakipliKartlar(db, [malzemeId])).has(malzemeId), gozdeki: null, oncekiSatir: null,
  });
  const hata = r.hatalar[0];
  if (hata) throw dogrulama(hata.ileti, hata.alan === 'malzeme' ? 'malzemeId' : hata.alan === 'konum' ? 'konumId' : hata.alan);
  const miktar = bindenMetin(binde(g.miktar));
  const tedarikciPartiNo = g.tedarikciPartiNo ?? null, dokumNo = g.dokumNo ?? null, sertifikaNo = g.sertifikaNo ?? null;

  return korumali(async () => {
    let belgeId = o.malKabulId;
    let no = o.belgeNo;
    if (belgeId === null) {
      no = await belgeNo(db, 'stok.mal-kabul-no', 'stok_mal_kabul');
      belgeId = await sorgular.malKabulAc(db, { no, tur: 'baslangic', irsaliyeNo: null, duzeltilenId: null, kisiId: o.acanId });
      await sorgular.acilisBelgesiBagla(db, sayimId, belgeId);
    }
    const sira = await sorgular.belgeninSonrakiSirasi(db, belgeId);
    if (sira > MAL_KABUL_SIRA_SINIRI) throw cakisma('Açılış belgesi satır sınırına ulaştı; oturumu bitirip yeni oturum açın.');
    const paletNo = await sorgular.sonrakiPaletNo(db, { sayimId, malzemeId, tedarikciPartiNo });
    let lotNo: string | null = null;
    let parti: number | null = null;
    if (!demirbas) {
      lotNo = await numaraAl(db, 'stok.lot-no', { varMi: (n) => sorgular.lotNoVarMi(db, n) });
      parti = await partiyiNoylaAc(db, { malzemeId, tedarikciPartiNo, dokumNo, sertifikaNo, kisiId: k.id }, lotNo);
      if (sonKullanma !== null) await sorgular.partiSonKullanmaYaz(db, { partiId: parti, sonKullanma, kisiId: k.id });
    }
    const hareketId = await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId, miktar, kisiId: k.id, partiId: parti, partiSecimi: parti === null ? null : 'giris', hedefKonumId: konum.id, girisKaynagi: 'mal_kabul',
      aciklama: acilisAciklamasi(no!, paletNo, tedarikciPartiNo),
    }));
    await bakiyeDegistir(db, { malzemeId, konumId: konum.id, partiId: parti, kaliteDurumu: 'serbest', fark: binde(miktar) });
    await sorgular.malKabulSatiriYaz(db, { malKabulId: belgeId, sira, malzemeId, miktar, partiId: parti, konumId: konum.id, hareketId, siparisSatirId: null, fasonCikisHareketId: null });
    const id = await sorgular.acilisSatiriYaz(db, {
      sayimId, kaynakKimligi, konumId: konum.id, malzemeId, lotNo, paletNo, miktar, tedarikciPartiNo, dokumNo, sertifikaNo, sonKullanma: demirbas ? null : sonKullanma,
      durum: 'yazildi', beklemeNedeni: null, partiId: parti, hareketId, kisiId: k.id,
    });
    await bekleyenlereDagit(db, k.id, [malzemeId]);
    return satirCevabi(db, sayimId, id);
  });
}

// Yanlış satır iptal edilir: stoğa girdiyse ters hareketle (lot sonradan tüketildiyse eksiye düşmez, iptal durur). Lot no yeniden verilmez;
// basılmış etiket okutulunca "iptal edildi" der. Yalnız açık oturumda.
export async function acilisSatiriIptal(db: Db, k: Kullanici, satirId: number): Promise<AcilisSatirCevabi> {
  const x0 = await sorgular.acilisSatiriBul(db, satirId);
  if (!x0) throw bulunamadi('Açılış sayımı satırı bulunamadı.');
  const o = await oturumGetir(db, x0.sayimId, true);
  const x = (await sorgular.acilisSatiriBul(db, satirId, true))!;
  if (x.durum === 'iptal') return satirCevabi(db, o.id, x.id);
  if (o.durum !== 'acik') throw cakisma(ACILIS_IPTAL_OTURUM_KAPALI);
  const iptalHareketId = x.durum === 'yazildi' && x.hareketId !== null
    ? await tersCevir(db, k.id, x.hareketId, false, `Açılış sayımı satırı iptal: ${x.lotNo ?? x.konumKod}`, true)
    : null;
  if (!(await sorgular.acilisSatiriIptal(db, { id: x.id, kisiId: k.id, iptalHareketId }))) throw cakisma('Satır bu sırada değişti; yeniden deneyin.');
  return satirCevabi(db, o.id, x.id);
}
