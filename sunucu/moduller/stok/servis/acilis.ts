import { type Db, kayitNoktasi } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, UygulamaHatasi } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  ACILIS_SATIR_SINIRI, type AcilisOturumu, type AcilisSatirCevabi, type AcilisSatiri, type AcilisSatirKomutu, type AcilisSayimiCevabi, type AcilisSayimlariCevabi,
  type AcilisBitirCevabi, type AcilisBitirOzetiCevabi, type AcilisBitirSatiri, type AcilisKartlariCevabi, type AcilisLogoFarkiCevabi, type MalzemeTuru,
  type AcilisAcGovdesi, type AcilisYerleriCevabi, type AraCevabi, ACILIS_GORUNTU_DISI_SINIRI, type AcilisIptalCevabi, type AcilisIptalEngeli, type AcilisIptalOzetiCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { gozler as haritaGozleri, raflar as haritaRaflari } from '../../atolye/disari.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeAra, malzemeOzellikleri, malzemeOzetleri, sktTakipliKartlar } from '../../malzemeler/disari.ts';
import { ACILIS_YERI_OLMAYAN_KONUMLAR, acilisAciklamasi, acilisLogoFarki, ACILIS_IPTAL_BITMIS, ACILIS_IPTAL_DEGISTI, ACILIS_IPTAL_DURDU, ACILIS_IPTAL_OTURUM_KAPALI, ACILIS_KART_ONAYI_BEKLIYOR, ACILIS_OTURUM_IPTAL, acilisIptalEngelNedeni, ACILIS_LOT_TURU_DEGISTI, ACILIS_OTURUM_KAPALI, acilisKesismeEngeli, acilisKonumEngeli, acilisYerAdi, acilisSifirlamasi, baslangicSatirDenetimi, binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { geriAlinandaYoldakiniKoru, tersCevir } from './hareket.ts';
import { STOKLANIR_TURLER } from './malzeme.ts';
import { bakiyeDegistir, belgeNo, hareket, korumali, partiyiNoylaAc } from './ortak.ts';
import { bekleyenlereDagit } from './uretim.ts';

// 4596 b: depo açılış sayımı. Oturum açılırken deponun bakiye görüntüsü alınır (bitirde eski stok bu kadar sıfırlanır, Risk R-1).
// Sayan palet başına satır yazar: satır o an kendi lot no'sunu alır (etiket ve QR kimliği palettir); aktif kartın satırı oturumun başlangıç
// belgesine giriş olarak yazılır. Taslak kartın satırı kart onayını bekler (D2). Sayanın cevabında Logo miktarı yoktur (M9).
const SAYIM_LISTESI_SINIRI = 50;
const MAL_KABUL_SIRA_SINIRI = 32767;

async function oturumCevabi(db: Db, s: sorgular.AcilisSayimiHam): Promise<AcilisOturumu> {
  const kisiler = await kisiAdlari(db, [...new Set([s.acanId, ...[s.bitirenId, s.iptalEdenId].filter((x): x is number => x !== null)])]);
  return {
    id: s.id, depoId: s.depoId, depoKod: s.depoKod, depoAd: s.depoAd, durum: s.durum, belgeId: s.malKabulId, belgeNo: s.belgeNo,
    kapsamTur: s.kapsamTur, rafId: s.rafId, haritaRafId: s.haritaRafId, rafKod: s.rafKod, konumId: s.konumId, konumKod: s.konumKod, yer: acilisYerAdi(s),
    acilis: s.acilis, acanAd: kisiler.get(s.acanId) ?? null, bitis: s.bitis, bitirenAd: s.bitirenId === null ? null : kisiler.get(s.bitirenId) ?? null,
    iptalZamani: s.iptalZamani, iptalEdenAd: s.iptalEdenId === null ? null : kisiler.get(s.iptalEdenId) ?? null,
    goruntuSatiri: await sorgular.acilisGoruntuSayisi(db, s.id), sayilar: await sorgular.acilisSayilari(db, s.id),
  };
}
// M8 kör tekrar sayım: gizle verilirse tekrar sayımı bekleyen paletin miktarı dönmez (sayım onaylamayan, ikinci sayan olabilir).
async function satirlariCevir(db: Db, l: readonly sorgular.AcilisSatiriHam[], gizle = false): Promise<AcilisSatiri[]> {
  const ozet = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeId))]);
  const basilan = await basilmisSatirlar(db, l.map((x) => x.id));
  const kisiler = await kisiAdlari(db, [...new Set(l.map((x) => x.kisiId))]);
  return l.map((x) => {
    const o = ozet.get(x.malzemeId);
    return {
      id: x.id, konumId: x.konumId, konumKod: x.konumKod, malzemeId: x.malzemeId, malzemeKod: o?.kod ?? null, malzemeAd: o?.ad ?? null, birim: o?.birim ?? null,
      lotNo: x.lotNo, paletNo: x.paletNo, miktar: gizle && x.tekrarDurumu === 'bekliyor' ? null : x.miktar, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo,
      sertifikaNo: x.sertifikaNo, sonKullanma: x.sonKullanma, durum: x.durum, beklemeNedeni: x.beklemeNedeni, kisiAd: kisiler.get(x.kisiId) ?? null, zaman: x.zaman,
      tekrar: x.tekrarDurumu, basildi: basilan.has(x.id),
    };
  });
}
// M10: palet etiketinin basılıp basılmadığı Etiket Merkezi defterindedir; kablolama bağlar (etiket-merkezi stoğu ithal eder, tersi döngü olur).
// Bağlanmamışsa hiçbiri basılmamış sayılır.
export type AcilisBasimCozucusu = (db: Db, satirIdler: readonly number[]) => Promise<ReadonlySet<number>>;
let basilmisSatirlar: AcilisBasimCozucusu = async () => new Set();
export function acilisBasimCozucusuKaydet(c: AcilisBasimCozucusu): void { basilmisSatirlar = c; }
const baskiKipi = async (db: Db): Promise<'hemen' | 'goz'> => ((await sistemAyariOku(db, 'stok.acilis-sayimi-baski')) === 'goz' ? 'goz' : 'hemen');

// Harita rafının kodu atölyededir (stok SQL'i atölye tablosunu okumaz): sayım okunurken doldurulur.
async function rafKodlari<T extends sorgular.AcilisSayimiHam>(db: Db, l: T[]): Promise<T[]> {
  if (!l.some((x) => x.haritaRafId !== null)) return l;
  const kod = new Map((await haritaRaflari(db)).map((r) => [r.id, r.kod]));
  return l.map((x) => (x.haritaRafId === null ? x : { ...x, rafKod: kod.get(x.haritaRafId) ?? null }));
}
async function oturumGetir(db: Db, id: number, kilit = false): Promise<sorgular.AcilisSayimiHam> {
  const s = await sorgular.acilisSayimiBul(db, id, kilit);
  if (!s) throw bulunamadi('Açılış sayımı bulunamadı.');
  return (await rafKodlari(db, [s]))[0]!;
}

export async function acilisSayimlari(db: Db): Promise<AcilisSayimlariCevabi> {
  const l = await rafKodlari(db, await sorgular.acilisSayimlari(db, SAYIM_LISTESI_SINIRI));
  const oturumlar: AcilisOturumu[] = [];
  for (const s of l) oturumlar.push(await oturumCevabi(db, s));
  return { oturumlar };
}

// 4614: sayım yeri depo, raf ya da tek göz. Aynı yerde açık sayım varsa o döner (iki kişi aynı anda açarsa tek sayım). Kesişen yer (depo
// sayımı ile içindeki raf, raf ile içindeki göz) yeni sayım açmaz: kesişme depo kilidi altında dondurulmuş kümelerle denetlenir (Risk tur 2).
export async function acilisSayimiAc(db: Db, k: Kullanici, g: AcilisAcGovdesi): Promise<AcilisSayimiCevabi> {
  let yer: { depoId: number; kapsamTur: sorgular.AcilisKapsamTuru; rafId: number | null; haritaRafId: number | null; konumId: number | null };
  let haritaGozIdleri: number[] = [];
  if (g.haritaRafId !== undefined) {
    const r = (await haritaRaflari(db)).find((x) => x.id === g.haritaRafId);
    if (!r?.aktif) throw dogrulama('Raf bulunamadı ya da pasif.', 'haritaRafId');
    const d = (await sorgular.bolumDepolari(db, [r.salonId]))[0];
    if (!d) throw dogrulama('Rafın bölümü depo değil; önce bölümü depo yapın.', 'haritaRafId');
    haritaGozIdleri = (await haritaGozleri(db, r.salonId)).filter((x) => x.rafId === r.id).map((x) => x.id);
    yer = { depoId: d.id, kapsamTur: 'raf', rafId: null, haritaRafId: r.id, konumId: null };
  } else if (g.rafId !== undefined) {
    const r = await sorgular.acilisRafi(db, g.rafId);
    if (!r?.aktif) throw dogrulama('Raf bulunamadı ya da pasif.', 'rafId');
    yer = { depoId: r.depoId, kapsamTur: 'raf', rafId: r.id, haritaRafId: null, konumId: null };
  } else if (g.konumId !== undefined) {
    const kn = await sorgular.konumBul(db, g.konumId);
    if (!kn?.aktif) throw dogrulama('Göz bulunamadı ya da pasif.', 'konumId');
    if (ACILIS_YERI_OLMAYAN_KONUMLAR.includes(kn.tur)) throw dogrulama('Akıştaki konum (istasyon, fason, yolda, kişi, sevkiyat, hurda) ve karantina sayım yeri olmaz.', 'konumId');
    yer = { depoId: kn.depoId, kapsamTur: 'goz', rafId: null, haritaRafId: null, konumId: kn.id };
  } else yer = { depoId: g.depoId!, kapsamTur: 'depo', rafId: null, haritaRafId: null, konumId: null };
  if (!(await sorgular.depoVarMi(db, yer.depoId))) throw dogrulama('Depo bulunamadı ya da pasif.', 'depoId');
  await sorgular.acilisDepoKilidi(db, yer.depoId);
  const acik = await rafKodlari(db, await sorgular.depodakiAcikSayimlar(db, yer.depoId));
  const ayni = acik.find((x) => x.kapsamTur === yer.kapsamTur && x.rafId === yer.rafId && x.haritaRafId === yer.haritaRafId && x.konumId === yer.konumId);
  if (ayni) return acilisSayimiOku(db, ayni.id, {});
  const konumlar = yer.haritaRafId !== null ? await sorgular.haritaGozKonumlari(db, yer.depoId, haritaGozIdleri)
    : yer.rafId !== null ? await sorgular.rafinKonumlari(db, yer.rafId) : yer.konumId !== null ? [yer.konumId] : null;
  if (konumlar?.length === 0) throw dogrulama('Bu rafta stok gözü yok; önce rafın gözlerini haritada açıp kaydedin.', yer.haritaRafId !== null ? 'haritaRafId' : 'rafId');
  const kesisenIdler = new Set(konumlar === null ? acik.map((x) => x.id) : await sorgular.kumeyleKesisenSayimlar(db, yer.depoId, konumlar));
  const engel = acilisKesismeEngeli(acik.filter((x) => x.kapsamTur === 'depo' || kesisenIdler.has(x.id)).map(acilisYerAdi));
  if (engel) throw cakisma(engel);
  const id = await sorgular.acilisSayimiAc(db, { ...yer, kisiId: k.id });
  if (konumlar !== null) await sorgular.acilisKapsamiYaz(db, id, konumlar);
  await sorgular.acilisGoruntusuAl(db, id);
  return acilisSayimiOku(db, id, {});
}

const ACILIS_YER_SINIRI = 8;
// Harita rafları önce (asıl raf modeli, 4604), sonra haritaya geçmemiş eski raflar, gözler, depolar. Raf kodu başından eşleşir.
export async function acilisYerleri(db: Db, q: string): Promise<AcilisYerleriCevabi> {
  const metin = aramaSade(q.replace(/^(?:LOC|RAF)[:\s-]*/i, '').trim());
  const raflar = (await haritaRaflari(db)).filter((r) => r.aktif && aramaSade(r.kod).startsWith(metin));
  const depolar = new Map((await sorgular.bolumDepolari(db, [...new Set(raflar.map((r) => r.salonId))])).map((d) => [d.salonId, d]));
  const deposu = raflar.filter((r) => depolar.has(r.salonId)).sort((a, b) => a.kod.localeCompare(b.kod, 'tr') || a.id - b.id).slice(0, ACILIS_YER_SINIRI);
  const gozler = deposu.length === 0 ? [] : (await haritaGozleri(db)).filter((x) => deposu.some((r) => r.id === x.rafId));
  const konumlu = await sorgular.konumluHaritaGozleri(db, gozler.map((x) => x.id));
  const acik = await sorgular.haritaRafAcikSayimlari(db, deposu.map((r) => r.id));
  const harita = deposu.map((r) => {
    const d = depolar.get(r.salonId)!;
    return {
      tur: 'raf' as const, id: r.id, haritaRafi: true, kod: r.kod, ad: null, depoId: d.id, depoKod: d.kod,
      gozSayisi: gozler.filter((x) => x.rafId === r.id && konumlu.has(x.id)).length, acikSayimId: acik.get(r.id) ?? null,
    };
  }).filter((r) => r.gozSayisi > 0);
  return { yerler: [...harita, ...await sorgular.acilisYerAra(db, q, ACILIS_YER_SINIRI)] };
}
// Sayımın göz kutusu: yalnız sayım yerindeki konumlar (Stok içi arama ile aynı biçim, yalnız konum).
export async function acilisKonumlari(db: Db, sayimId: number, q: string): Promise<AraCevabi> {
  await oturumGetir(db, sayimId);
  return { sonuclar: (await sorgular.acilisKonumAra(db, sayimId, q, ACILIS_YER_SINIRI)).map((x) => ({ tur: 'konum' as const, ...x })) };
}

export async function acilisSayimiOku(db: Db, id: number, s: { konumId?: number | undefined; malzemeId?: number | undefined }, k?: Kullanici): Promise<AcilisSayimiCevabi> {
  const o = await oturumGetir(db, id);
  const satirlar = await sorgular.acilisSatirlari(db, id, { konumId: s.konumId ?? null, malzemeId: s.malzemeId ?? null, enCok: ACILIS_SATIR_SINIRI });
  return { oturum: await oturumCevabi(db, o), satirlar: await satirlariCevir(db, satirlar, k !== undefined && !islemVarMi(k, 'stok.sayim-onayla')), baskiKipi: await baskiKipi(db) };
}

async function satirCevabi(db: Db, sayimId: number, satirId: number): Promise<AcilisSatirCevabi> {
  const x = (await sorgular.acilisSatiriBul(db, satirId))!;
  return { oturum: await oturumCevabi(db, await oturumGetir(db, sayimId)), satir: (await satirlariCevir(db, [x]))[0]! };
}

// Satır denetimi Excel başlangıç stoğunun kuralıdır (kart stoklanır, konum serbest giriş alır, birim, SKT). Taslak ya da onaydaki kart
// denetimde onaylıymış gibi sınanır: satır kart onayını bekler (D2); pasif ya da iptal kart satır almaz.
const BEKLEYEN_KART_DURUMLARI: readonly string[] = ['taslak', 'onayda'];
interface SatirDenetimGirdisi {
  malzemeId: number; konum: { kod: string; tur: sorgular.KonumSatiri['tur']; aktif: boolean }; miktar: string; partiBilgisiVar: boolean; sonKullanma: string | null;
}
async function satirDenetle(db: Db, g: SatirDenetimGirdisi): Promise<{ hata: { ileti: string; alan: string } | null; kartBekliyor: boolean; demirbas: boolean }> {
  const ozet = (await malzemeOzetleri(db, [g.malzemeId])).get(g.malzemeId);
  const tur = (ozet?.tur as MalzemeTuru | undefined) ?? null;
  const kartBekliyor = ozet !== undefined && BEKLEYEN_KART_DURUMLARI.includes(ozet.onayDurumu);
  const r = baslangicSatirDenetimi({
    malzemeKodu: null, malzeme: ozet ? { kod: ozet.kod, ad: ozet.ad, birim: ozet.birim, tur: tur!, aktif: ozet.onayDurumu === 'aktif' || kartBekliyor } : null,
    konumKodu: g.konum.kod, konum: { tur: g.konum.tur, aktif: g.konum.aktif }, miktar: g.miktar, lotNo: null, lot: null, malzemeId: ozet ? g.malzemeId : null,
    dosyadaBaskaKart: null, partiBilgisiVar: g.partiBilgisiVar, sonKullanma: g.sonKullanma, sktTakipli: (await sktTakipliKartlar(db, [g.malzemeId])).has(g.malzemeId),
    gozdeki: null, oncekiSatir: null,
  });
  const h = r.hatalar[0];
  return {
    hata: h ? { ileti: h.ileti, alan: h.alan === 'malzeme' ? 'malzemeId' : h.alan === 'konum' ? 'konumId' : h.alan } : null,
    kartBekliyor, demirbas: tur === 'demirbas',
  };
}

// Stoğa yazım (aktif kart ya da kart onayı): oturum satırı kilitlidir. Belge ilk yazımda açılır; parti satırın ayrılmış lot no'suyla açılır.
async function stogaYaz(db: Db, kisiId: number, o: sorgular.AcilisSayimiHam, s: {
  konumId: number; malzemeId: number; lotNo: string | null; paletNo: number; miktar: string; tedarikciPartiNo: string | null; dokumNo: string | null;
  sertifikaNo: string | null; sonKullanma: string | null;
}): Promise<{ partiId: number | null; hareketId: number }> {
  let belgeId = o.malKabulId;
  let no = o.belgeNo;
  if (belgeId === null || no === null) {
    no = await belgeNo(db, 'stok.mal-kabul-no', 'stok_mal_kabul');
    belgeId = await sorgular.malKabulAc(db, { no, tur: 'baslangic', irsaliyeNo: null, duzeltilenId: null, kisiId: o.acanId });
    await sorgular.acilisBelgesiBagla(db, o.id, belgeId);
  }
  const sira = await sorgular.belgeninSonrakiSirasi(db, belgeId);
  if (sira > MAL_KABUL_SIRA_SINIRI) throw cakisma('Açılış belgesi satır sınırına ulaştı; oturumu bitirip yeni oturum açın.');
  let parti: number | null = null;
  if (s.lotNo !== null) {
    parti = await partiyiNoylaAc(db, { malzemeId: s.malzemeId, tedarikciPartiNo: s.tedarikciPartiNo, dokumNo: s.dokumNo, sertifikaNo: s.sertifikaNo, kisiId }, s.lotNo);
    if (s.sonKullanma !== null) await sorgular.partiSonKullanmaYaz(db, { partiId: parti, sonKullanma: s.sonKullanma, kisiId });
  }
  const hareketId = await sorgular.hareketYaz(db, hareket({
    tur: 'giris', malzemeId: s.malzemeId, miktar: s.miktar, kisiId, partiId: parti, partiSecimi: parti === null ? null : 'giris', hedefKonumId: s.konumId,
    girisKaynagi: 'mal_kabul', aciklama: acilisAciklamasi(no, s.paletNo, s.tedarikciPartiNo),
  }));
  await bakiyeDegistir(db, { malzemeId: s.malzemeId, konumId: s.konumId, partiId: parti, kaliteDurumu: 'serbest', fark: binde(s.miktar) });
  await sorgular.malKabulSatiriYaz(db, { malKabulId: belgeId, sira, malzemeId: s.malzemeId, miktar: s.miktar, partiId: parti, konumId: s.konumId, hareketId, siparisSatirId: null, fasonCikisHareketId: null });
  return { partiId: parti, hareketId };
}

// "Kaydet ve bas": oturum satırı kilitlenir (palet ve belge sırası yarışsız); aynı kaynak kimliği ikinci satır açmaz (Risk R-2). Lot no
// sunucuda verilir; kart onay bekliyorsa da ayrılır (etiket basılır), satır stoğa kart onayında girer.
export async function acilisSatiriYaz(db: Db, k: Kullanici, sayimId: number, g: AcilisSatirKomutu): Promise<AcilisSatirCevabi> {
  const kaynakKimligi = `kisi:${k.id}:${g.kaynakKimligi}`;
  const malzemeId = Number(g.malzemeId);
  // Kilit sırası her yolda kart -> oturum -> satır (Risk D1-D2 madde 1): kart onayıyla eşzamanlı yazım kilitlenmeye düşmez.
  await sorgular.acilisKartKilidi(db, malzemeId);
  const o = await oturumGetir(db, sayimId, true);
  const onceki = await sorgular.acilisSatiriKaynaktan(db, kaynakKimligi);
  if (onceki) {
    if (onceki.sayimId !== sayimId) throw cakisma('Bu kayıt başka bir açılış sayımına yazıldı.');
    return satirCevabi(db, sayimId, onceki.id);
  }
  if (o.durum !== 'acik') throw cakisma(o.durum === 'iptal' ? ACILIS_OTURUM_IPTAL : ACILIS_OTURUM_KAPALI);
  const konum = await sorgular.konumBul(db, Number(g.konumId));
  if (!konum) throw dogrulama('Konum bulunamadı.', 'konumId');
  const kapsamda = o.kapsamTur === 'depo' ? konum.depoId === o.depoId : await sorgular.acilisKapsamindaMi(db, o.id, konum.id);
  const konumEngeli = acilisKonumEngeli({ kapsamda, yer: acilisYerAdi(o) });
  if (konumEngeli) throw dogrulama(konumEngeli, 'konumId');
  const sonKullanma = g.sonKullanma ?? null;
  const tedarikciPartiNo = g.tedarikciPartiNo ?? null, dokumNo = g.dokumNo ?? null, sertifikaNo = g.sertifikaNo ?? null;
  const d = await satirDenetle(db, { malzemeId, konum, miktar: g.miktar, partiBilgisiVar: tedarikciPartiNo !== null || dokumNo !== null || sertifikaNo !== null, sonKullanma });
  if (d.hata) throw dogrulama(d.hata.ileti, d.hata.alan);
  const miktar = bindenMetin(binde(g.miktar));

  return korumali(async () => {
    const paletNo = await sorgular.sonrakiPaletNo(db, { sayimId, malzemeId, tedarikciPartiNo });
    const lotNo = d.demirbas ? null : await numaraAl(db, 'stok.lot-no', { varMi: (n) => sorgular.lotNoVarMi(db, n) });
    const satir = { konumId: konum.id, malzemeId, lotNo, paletNo, miktar, tedarikciPartiNo, dokumNo, sertifikaNo, sonKullanma: d.demirbas ? null : sonKullanma };
    const yazim = d.kartBekliyor ? null : await stogaYaz(db, k.id, o, satir);
    const id = await sorgular.acilisSatiriYaz(db, {
      sayimId, kaynakKimligi, ...satir, durum: yazim === null ? 'bekliyor' : 'yazildi', beklemeNedeni: yazim === null ? ACILIS_KART_ONAYI_BEKLIYOR : null,
      partiId: yazim?.partiId ?? null, hareketId: yazim?.hareketId ?? null, kisiId: k.id,
    });
    if (yazim !== null) await bekleyenlereDagit(db, k.id, [malzemeId]);
    return satirCevabi(db, sayimId, id);
  });
}

// 4596 D2 (Risk R-3): kart onaylanınca (onayla aynı işlem) bekleyen satırlar oturum oturum stoğa girer. Her satır onaylı kartla yeniden
// denetlenir; tutmayan satır nedeniyle bekler, kart onayı düşmez. Satır başına ara nokta: birinin kısıt reddi ötekileri geri almaz.
// Bitirilmiş oturumun satırı da yazılır (bitir yalnız açılış görüntüsünü sıfırlar, sonradan yazılanı değil).
export async function acilisBekleyenleriYaz(db: Db, k: Kullanici, malzemeId: number): Promise<void> {
  await sorgular.acilisKartKilidi(db, malzemeId);
  const oturumIdleri = await sorgular.kartinBekleyenOturumlari(db, malzemeId);
  if (oturumIdleri.length === 0) return;
  for (const id of oturumIdleri) await oturumGetir(db, id, true);
  const satirlar = await sorgular.kartinBekleyenAcilisSatirlari(db, malzemeId);
  let yazildi = false;
  for (const x of satirlar) {
    const konum = await sorgular.konumBul(db, x.konumId);
    const d = konum === null ? { hata: { ileti: 'Konum bulunamadı.', alan: 'konumId' }, kartBekliyor: false, demirbas: false }
      : await satirDenetle(db, { malzemeId, konum, miktar: x.miktar, partiBilgisiVar: x.tedarikciPartiNo !== null || x.dokumNo !== null || x.sertifikaNo !== null, sonKullanma: x.sonKullanma });
    const neden = d.hata?.ileti ?? (d.kartBekliyor ? ACILIS_KART_ONAYI_BEKLIYOR : d.demirbas !== (x.lotNo === null) ? ACILIS_LOT_TURU_DEGISTI : null);
    if (neden !== null) { await sorgular.acilisSatiriNedeni(db, x.id, neden); continue; }
    // Oturum her satırda yeniden okunur: geri alınan ara noktanın açtığı belge sonraki satıra taşınmaz.
    const r = await kayitNoktasi(db, () => korumali(async () => {
      const y = await stogaYaz(db, k.id, await oturumGetir(db, x.sayimId, true), x);
      if (!(await sorgular.acilisSatiriYazildi(db, { id: x.id, partiId: y.partiId, hareketId: y.hareketId }))) throw cakisma('Satır bu sırada değişti.');
    }));
    if (r.tamam) yazildi = true;
    else await sorgular.acilisSatiriNedeni(db, x.id, r.hata.message);
  }
  if (yazildi) await bekleyenlereDagit(db, k.id, [malzemeId]);
}

// Yanlış satır iptal edilir: stoğa girdiyse ters hareketle (lot sonradan tüketildiyse eksiye düşmez, iptal durur). Lot no yeniden verilmez;
// basılmış etiket okutulunca "iptal edildi" der. Yalnız açık oturumda.
export async function acilisSatiriIptal(db: Db, k: Kullanici, satirId: number): Promise<AcilisSatirCevabi> {
  const x0 = await sorgular.acilisSatiriBul(db, satirId);
  if (!x0) throw bulunamadi('Açılış sayımı satırı bulunamadı.');
  await sorgular.acilisKartKilidi(db, x0.malzemeId);
  const o = await oturumGetir(db, x0.sayimId, true);
  const x = (await sorgular.acilisSatiriBul(db, satirId, true))!;
  if (x.durum === 'iptal') return satirCevabi(db, o.id, x.id);
  if (o.durum !== 'acik') throw cakisma(o.durum === 'iptal' ? ACILIS_OTURUM_IPTAL : ACILIS_IPTAL_OTURUM_KAPALI);
  await paletiGeriAl(db, k.id, x, `Açılış sayımı satırı iptal: ${x.lotNo ?? x.konumKod}`);
  return satirCevabi(db, o.id, x.id);
}

// Paletin stoktaki izi geri alınır: önce tekrar sayım fark hareketleri (yeniden eskiye), sonra giriş; ters hareket eksiye düşerse durur.
// Bekleyen palet stoğa girmediği için yalnız iptal olur. Paletin açık tekrar sayım görevi de kapanır (sayılacak palet kalmadı).
async function paletiGeriAl(db: Db, kisiId: number, x: sorgular.AcilisSatiriHam, aciklama: string): Promise<void> {
  let iptalHareketId: number | null = null;
  if (x.durum === 'yazildi' && x.hareketId !== null) {
    const farklar = await sorgular.acilisFarkHareketleri(db, x.id);
    await geriAlinandaYoldakiniKoru(db, await sorgular.hareketleriBul(db, [...farklar, x.hareketId]), 'kendi');
    for (const farkId of farklar) await tersCevir(db, kisiId, farkId, false, aciklama, true);
    iptalHareketId = await tersCevir(db, kisiId, x.hareketId, false, aciklama, true);
  }
  if (!(await sorgular.acilisSatiriIptal(db, { id: x.id, kisiId, iptalHareketId }))) throw cakisma('Satır bu sırada değişti; yeniden deneyin.');
  await sorgular.acilisTekrarIptal(db, { satirId: x.id, kisiId });
}

// ---- 4614 madde 6: sayımı iptal et ----------------------------------------------------------------------------------------------
// Durdur (Risk 4614 madde 2): stoğa yazılmış paletin lotu gözde palet kadar serbest değilse ya da kartta üretim ayırması varsa iptal hiçbir
// şey yazmadan durur ve paletleri listeler. Özet ve iptal aynı engel listesini kullanır.
async function iptalEngelleri(db: Db, sayimId: number): Promise<AcilisIptalEngeli[]> {
  const gozde = await sorgular.acilisIptalEngelleri(db, sayimId);
  const yazilan = await sorgular.acilisYazilmisPaletleri(db, sayimId);
  const ayrilmis = await ayrilmisKartlar(db, [...new Set(yazilan.map((x) => x.malzemeId))]);
  const gozdeIdler = new Set(gozde.map((x) => x.satirId));
  const ham = [
    ...gozde.map((x) => ({ ...x, neden: acilisIptalEngelNedeni({ gozdeYetmez: true, ayrilmis: false })! })),
    ...yazilan.filter((x) => !gozdeIdler.has(x.satirId) && ayrilmis.has(x.malzemeId))
      .map((x) => ({ ...x, simdiki: null, neden: acilisIptalEngelNedeni({ gozdeYetmez: false, ayrilmis: true })! })),
  ];
  const kartlar = await malzemeOzetleri(db, [...new Set(ham.map((x) => x.malzemeId))]);
  return ham.map((x) => {
    const m = kartlar.get(x.malzemeId);
    return {
      satirId: x.satirId, malzemeId: x.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null, lotNo: x.lotNo,
      paletNo: x.paletNo, konumKod: x.konumKod, miktar: x.miktar, simdiki: x.simdiki, neden: x.neden,
    };
  });
}

export async function acilisIptalOzeti(db: Db, sayimId: number): Promise<AcilisIptalOzetiCevabi> {
  const o = await oturumGetir(db, sayimId);
  const n = await sorgular.acilisIptalSayilari(db, sayimId);
  return {
    oturum: await oturumCevabi(db, o), geriAlinacak: o.durum === 'acik' ? n.yazildi : 0, kapanacak: o.durum === 'acik' ? n.bekliyor : 0,
    tekrar: o.durum === 'acik' ? n.tekrar : 0, engeller: o.durum === 'acik' ? await iptalEngelleri(db, sayimId) : [], lotsuzPalet: o.durum === 'acik' ? n.lotsuz : 0,
  };
}

// Kilit sırası kart -> oturum -> satır -> görev -> bakiye (Risk 4614 madde 1). Kartlar kilitsiz okunur, artan sırada kilitlenir; oturum
// kilidinden sonra kart kümesi değiştiyse (bu arada yeni kartın paleti yazıldı) 409. İkinci "İptal" iptal edilmiş oturumu bulur.
export async function acilisSayimiIptal(db: Db, k: Kullanici, sayimId: number): Promise<AcilisIptalCevabi> {
  let geriAlinan = 0, kapanan = 0, tekrar = 0;
  await korumali(async () => {
    if (!(await sorgular.acilisSayimiBul(db, sayimId))) throw bulunamadi('Açılış sayımı bulunamadı.');
    const kartlar = await sorgular.acilisOturumKartlari(db, sayimId);
    for (const m of kartlar) await sorgular.acilisKartKilidi(db, m);
    const o = await oturumGetir(db, sayimId, true);
    if (o.durum === 'iptal') return;
    if (o.durum !== 'acik') throw cakisma(ACILIS_IPTAL_BITMIS);
    const simdi = await sorgular.acilisOturumKartlari(db, sayimId);
    if (simdi.length !== kartlar.length || simdi.some((m, i) => m !== kartlar[i])) throw cakisma(ACILIS_IPTAL_DEGISTI);
    const satirlar = await sorgular.acilisOturumSatirlariKilitle(db, sayimId);
    // Ayırma kartın rezerve kilidiyle okunur (bitir ile aynı): iptal sürerken yeni ayırma bu kartlara düşmez.
    for (const m of [...new Set(satirlar.filter((x) => x.durum === 'yazildi').map((x) => x.malzemeId))].sort((a, b) => a - b)) await sorgular.rezerveKilidi(db, m);
    const engeller = await iptalEngelleri(db, sayimId);
    if (engeller.length > 0) throw cakisma(ACILIS_IPTAL_DURDU, { engeller });
    tekrar = (await sorgular.acilisIptalSayilari(db, sayimId)).tekrar;
    const aciklama = `Açılış sayımı iptal: ${acilisYerAdi(o)}`.slice(0, 200);
    for (const x of [...satirlar].reverse()) {
      if (x.durum === 'yazildi') geriAlinan += 1; else kapanan += 1;
      // Engel denetiminden sonra kart kilidi almayan bir taşıma ya da çıkış lotu düşürdüyse ters hareket eksiye iner: iptal bütünüyle geri
      // döner ve "yeniden deneyin" der (eksi onayı sorusu iptalde anlamsızdır; Risk D2 not 2).
      try { await paletiGeriAl(db, k.id, x, aciklama); } catch (h) {
        if (h instanceof UygulamaHatasi && h.kod === 'ONAY_GEREKLI') throw cakisma(ACILIS_IPTAL_DEGISTI);
        throw h;
      }
    }
    if (!(await sorgular.acilisSayimiIptalEt(db, { id: o.id, kisiId: k.id }))) throw cakisma('Açılış sayımı bu sırada değişti; yeniden deneyin.');
  });
  return { oturum: await oturumCevabi(db, await oturumGetir(db, sayimId)), geriAlinan, kapanan, tekrar };
}

// 4596 D3: açılış sayımı etiketi (Etiket Merkezi "acilis-satiri"); iptal ve lotsuz (demirbaş) satır dönmez, basılmaz. Yetki denetlemez.
export interface AcilisEtiketi {
  id: number; lotNo: string; paletNo: number; bekliyor: boolean; belgeNo: string | null; konumKod: string; miktar: string; zaman: string;
  malzemeId: number; malzemeAd: string | null; malzemeKod: string | null; malzemeTuru: MalzemeTuru | null; birim: string | null;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  ozellik: { kalite: string | null; durum: string | null; islem: string | null; olcu: string | null } | null;
}
export async function acilisEtiketleri(db: Db, idler: readonly number[]): Promise<AcilisEtiketi[]> {
  const l = (await sorgular.acilisSatirlariIdlerle(db, idler)).filter((x) => x.durum !== 'iptal' && x.lotNo !== null);
  const kartlar = [...new Set(l.map((x) => x.malzemeId))];
  const ozet = await malzemeOzetleri(db, kartlar);
  const ozellik = await malzemeOzellikleri(db, kartlar);
  return l.map((x) => {
    const o = ozet.get(x.malzemeId);
    const oz = ozellik.get(x.malzemeId);
    return {
      id: x.id, lotNo: x.lotNo!, paletNo: x.paletNo, bekliyor: x.durum === 'bekliyor', belgeNo: x.belgeNo, konumKod: x.konumKod, miktar: x.miktar, zaman: x.zaman,
      malzemeId: x.malzemeId, malzemeAd: o?.ad ?? null, malzemeKod: o?.kod ?? null, malzemeTuru: (o?.tur as MalzemeTuru | undefined) ?? null, birim: o?.birim ?? null,
      tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, sertifikaNo: x.sertifikaNo,
      ozellik: oz ? { kalite: oz.kalite ?? null, durum: oz.durum ?? null, islem: oz.islem ?? null, olcu: oz.olcu ?? null } : null,
    };
  });
}

// Sayımda kart araması: stoklanan türlerde aktif ve onay bekleyen (taslak, onayda) kartlar; pasif ve iptal kart sayılmaz (satır denetimi de reddeder).
const ACILIS_KART_ARAMA_SINIRI = 12;
export async function acilisKartlari(db: Db, q: string): Promise<AcilisKartlariCevabi> {
  const r = await malzemeAra(db, { metin: q, turler: STOKLANIR_TURLER, yalnizAktif: false, sayfa: 1, sayfaBoyu: ACILIS_KART_ARAMA_SINIRI * 2 });
  const kartlar = r.satirlar.filter((m) => m.onayDurumu === 'aktif' || m.onayDurumu === 'taslak' || m.onayDurumu === 'onayda').slice(0, ACILIS_KART_ARAMA_SINIRI);
  return { kartlar: kartlar.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, birim: m.birim, tur: m.tur, onayBekliyor: m.onayDurumu !== 'aktif' })) };
}

// Logo üst kattadır (ADR 0006): ambar aynası kablolamada bağlanır; bağlı değilse (Logo kurulu değil) okuma kapalı sayılır.
export interface AcilisLogoAynasi { acik: boolean; sonOkuma: string | null; satirlar: { logoKodu: string; ad: string | null; stokKodu: string | null; miktar: string }[] }
export type AcilisLogoAynaCozucusu = (db: Db, ambarNo: number) => Promise<AcilisLogoAynasi>;
let logoAynasi: AcilisLogoAynaCozucusu = async () => ({ acik: false, sonOkuma: null, satirlar: [] });
export function acilisLogoAynaCozucusuKaydet(c: AcilisLogoAynaCozucusu): void { logoAynasi = c; }

// D4 Logo farkı (M9 kör sayım: uç stok.sayim-onayla ister). Logo'ya yazılmaz; kaynak saatlik okunan ayna, son okuma saati döner.
export async function acilisLogoFarkiOku(db: Db, sayimId: number): Promise<AcilisLogoFarkiCevabi> {
  const o = await oturumGetir(db, sayimId);
  const depo = (await sorgular.depolar(db)).find((d) => d.id === o.depoId);
  const toplamlar = await sorgular.acilisSayilanToplamlari(db, sayimId);
  const ozetler = await malzemeOzetleri(db, toplamlar.map((x) => x.malzemeId));
  const sayilanlar = toplamlar.map((x) => {
    const m = ozetler.get(x.malzemeId);
    return { malzemeId: x.malzemeId, kod: m?.kod ?? `#${x.malzemeId}`, ad: m?.ad ?? null, birim: m?.birim ?? null, miktar: x.miktar };
  });
  const ambarNo = depo ? await sorgular.etkinAmbarNo(db, depo.id) : null;
  const yer = { kapsamTur: o.kapsamTur, yer: acilisYerAdi(o) };
  if (ambarNo === null) return { durum: 'eslesme-yok', ambarNo: null, okumaAcik: false, sonOkuma: null, ...yer, gizlenenSayilmadi: 0, ambarMiras: false, satirlar: [] };
  const ambarMiras = depo?.logoAmbarNo == null;
  const ayna = await logoAynasi(db, ambarNo);
  const satirlar = acilisLogoFarki(sayilanlar, ayna.satirlar);
  const gizle = o.kapsamTur !== 'depo' || ambarMiras;
  return {
    durum: 'hazir', ambarNo, okumaAcik: ayna.acik, sonOkuma: ayna.sonOkuma, ...yer, ambarMiras,
    gizlenenSayilmadi: gizle ? satirlar.filter((x) => x.durum === 'sayilmadi').length : 0, satirlar: gizle ? satirlar.filter((x) => x.durum !== 'sayilmadi') : satirlar,
  };
}

// ---- 4596 D5 Bitir (Risk R-1) ----------------------------------------------------------------------------------------------------
// Özet ve bitir aynı planı kullanır: açılış görüntüsünün her anahtarı için min(şimdiki, açılıştaki) "sayım eksiği" ile sıfırlanır; engelli
// satır sıfırlanmaz, özette nedeniyle görünür. Kart onayı bekleyen paletler oturum bitince de kart onayıyla stoğa girer (D2).
const BITIR_OZET_SINIRI = 1000;
async function ayrilmisKartlar(db: Db, malzemeIdler: readonly number[]): Promise<Set<number>> {
  return new Set(await sorgular.acilisAyrilmisKartlar(db, malzemeIdler));
}
async function bitirPlani(db: Db, sayimId: number) {
  const anahtarlar = await sorgular.acilisBitirAnahtarlari(db, sayimId);
  const kartlar = [...new Set(anahtarlar.map((a) => a.malzemeId))];
  const ayrilmis = await ayrilmisKartlar(db, kartlar);
  return anahtarlar
    .map((a) => ({ ...a, ...acilisSifirlamasi(a, ayrilmis.has(a.malzemeId)) }))
    .filter((a) => binde(a.sifirlanacak) > 0n);
}

async function basilmamisEtiket(db: Db, sayimId: number): Promise<number> {
  const idler = await sorgular.acilisEtiketliSatirIdleri(db, sayimId);
  const basilan = await basilmisSatirlar(db, idler);
  return idler.filter((id) => !basilan.has(id)).length;
}

async function goruntuDisi(db: Db, sayimId: number): Promise<AcilisBitirOzetiCevabi['goruntuDisi']> {
  const l = await sorgular.acilisGoruntuDisi(db, sayimId, ACILIS_GORUNTU_DISI_SINIRI);
  const kartlar = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeId))]);
  return l.map((x) => {
    const m = kartlar.get(x.malzemeId);
    return { malzemeId: x.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null, konumKod: x.konumKod, lotNo: x.lotNo, miktar: x.miktar };
  });
}

export async function acilisBitirOzeti(db: Db, sayimId: number): Promise<AcilisBitirOzetiCevabi> {
  const o = await oturumGetir(db, sayimId);
  const plan = o.durum === 'acik' ? await bitirPlani(db, sayimId) : [];
  const gosterilen = plan.slice(0, BITIR_OZET_SINIRI);
  const kartlar = await malzemeOzetleri(db, [...new Set(gosterilen.map((a) => a.malzemeId))]);
  const satirlar: AcilisBitirSatiri[] = gosterilen.map((a) => {
    const m = kartlar.get(a.malzemeId);
    return {
      malzemeId: a.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null, konumKod: a.konumKod, lotNo: a.lotNo,
      acilis: a.acilis, simdiki: a.simdiki, sifirlanacak: a.sifirlanacak, engel: a.engel,
    };
  });
  return {
    oturum: await oturumCevabi(db, o), satirlar, sifirlanacakSatir: plan.filter((a) => a.engel === null).length, engelliSatir: plan.filter((a) => a.engel !== null).length,
    kesildi: plan.length > BITIR_OZET_SINIRI, basilmamisEtiket: await basilmamisEtiket(db, sayimId), goruntuDisi: o.durum === 'acik' ? await goruntuDisi(db, sayimId) : [],
  };
}

// Kilit sırası oturum -> kartın rezerve kilidi -> bakiye (satır yazımı kart -> oturum -> satır; bitir kart kilidi almaz, oturumda sıraya girer).
// İkinci "Bitir" (yineleme ya da iki kişi) bitmiş oturumu bulur, yeniden sıfırlamaz.
export async function acilisSayimiBitir(db: Db, k: Kullanici, sayimId: number): Promise<AcilisBitirCevabi> {
  let sifirlanan = 0;
  let atlanan = 0;
  await korumali(async () => {
    const o = await oturumGetir(db, sayimId, true);
    if (o.durum === 'iptal') throw cakisma(ACILIS_OTURUM_IPTAL);
    if (o.durum !== 'acik') return;
    // Yalnız sıfırlanacak engelsiz anahtarı olan kartlar kilitlenir (Risk D5 not 2: binlerce kartlı depoda kilit tablosu dolmasın).
    // Kilitten sonra ayırma ve bakiye yeniden okunur; kilitsiz kartın anahtarı bu turda sıfırlanmaz, atlanan sayılır.
    const anahtarlar = await sorgular.acilisBitirAnahtarlari(db, sayimId);
    const onAyrilmis = await ayrilmisKartlar(db, [...new Set(anahtarlar.map((a) => a.malzemeId))]);
    const kartlar = [...new Set(anahtarlar.filter((a) => {
      const p = acilisSifirlamasi(a, onAyrilmis.has(a.malzemeId));
      return p.engel === null && binde(p.sifirlanacak) > 0n;
    }).map((a) => a.malzemeId))].sort((x, y) => x - y);
    for (const m of kartlar) await sorgular.rezerveKilidi(db, m);
    const kilitli = new Set(kartlar);
    const ayrilmis = await ayrilmisKartlar(db, kartlar);
    for (const a of anahtarlar) {
      const b = await sorgular.bakiyeKilitle(db, a.malzemeId, a.konumId, a.partiId, a.statuId, a.kaliteDurumu);
      const p = acilisSifirlamasi({ ...a, simdiki: b?.miktar ?? '0' }, ayrilmis.has(a.malzemeId) || !kilitli.has(a.malzemeId));
      const miktar = binde(p.sifirlanacak);
      if (miktar === 0n) continue;
      if (p.engel !== null) { atlanan += 1; continue; }
      await sorgular.hareketYaz(db, hareket({
        tur: 'sayim_eksik', kaynakKonumId: a.konumId, malzemeId: a.malzemeId, miktar: p.sifirlanacak, kisiId: k.id, partiId: a.partiId,
        partiSecimi: a.partiId === null ? null : 'kisi', aciklama: `Açılış sayımı ${acilisYerAdi(o)}: sayılmayan eski stok`.slice(0, 200),
      }));
      await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, fark: -miktar });
      sifirlanan += 1;
    }
    if (!(await sorgular.acilisSayimiBitir(db, { id: o.id, kisiId: k.id }))) throw cakisma('Açılış sayımı bu sırada değişti; yeniden deneyin.');
  });
  return { oturum: await oturumCevabi(db, await oturumGetir(db, sayimId)), sifirlanan, atlanan };
}
