import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu, UretimLotlariCevabi, UretimLotuBolmeCevabi } from '#paylasilan/sozlesme/stok.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { revizyonKunyeleri } from '../../rota/disari.ts';
import { uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { IstekHam, RefakatPartisiHam } from '../sorgular.ts';
import {
  HURDA_LOTU, hurdaLotuMu, KALITE_KARARI_ADI, kaliteLotu, kaliteLotuEngeli, karantinaLotuMu, LOT_AKISI_ESKI_YOL, lotBolmeSatiri, lotDagilimi, lotGonderimi, lotNoEkli, sonrakiEk, uretimLotuTeslimEngeli, type LotAdimi, type LotBakiyesi, type LotIstegi,
} from '../uretim-lotu-kurallar.ts';
import { dusumDenetle } from './hareket.ts';
import { adlar, bakiyeDegistir, emirNoDe, emirNoHaritasi, hareket, partiRevizyonu, siraliKilitle } from './ortak.ts';
import { kartAdedi } from './refakat.ts';
import { serbestDenetle } from './teslim.ts';
import { rezerveDegistir } from './uretim.ts';

// 4620 D1: Stok Merkezi > Üretim lotları listesi. Sayfalama D6'da (birleştirme ve süzgeçle); şimdilik en yeni lotlar sınırla.
export const URETIM_LOTLARI_SINIRI = 500;

export async function uretimLotlari(db: Db): Promise<UretimLotlariCevabi> {
  const satirlar = await sorgular.uretimLotlariListe(db, URETIM_LOTLARI_SINIRI + 1);
  const lotlar = satirlar.slice(0, URETIM_LOTLARI_SINIRI);
  const ad = await adlar(db, lotlar.map((l) => l.malzemeId));
  const nolar = await emirNoHaritasi(db, lotlar.map((l) => l.uretimEmriId));
  const akisAcik = await sistemAyariOku(db, 'stok.uretim-lotu-akisi');
  return {
    akisAcik,
    lotlar: lotlar.map((l) => ({ ...l, emirNo: emirNoDe(nolar, l.uretimEmriId), malzemeAd: ad.get(l.malzemeId) ?? null, kaliteKarariBekliyor: kaliteLotu(l.lotNo, l.kaliteKarari) === 'kalitede', kaliteLotu: kaliteLotu(l.lotNo, l.kaliteKarari) })),
    sinirda: satirlar.length > URETIM_LOTLARI_SINIRI,
  };
}

// ---- D2: emir akışı (T7) ve hazırlıkta doğum (madde 11a) ---------------------------------------------------------------------
// Emir ilk hazırlığında akışa girer: ayar açıksa ve emrin eski akışta açık kartı yoksa işaret yazılır. İşaretli emir lotlu kalır, ayar
// kapansa da; işaretsiz emir eski akışta kalır. Döner: emir lot akışında mı.
export async function emirAkisiniBaslat(db: Db, kisiId: number, uretimEmriId: number): Promise<boolean> {
  if (await sorgular.emirLotAkisinda(db, uretimEmriId)) return true;
  if (!(await sistemAyariOku(db, 'stok.uretim-lotu-akisi'))) return false;
  if (await sorgular.emrinEskiKartiVar(db, uretimEmriId)) return false;
  await sorgular.emirAkisiYaz(db, uretimEmriId, kisiId);
  return true;
}
// Lotlu istek: emre bağlı ve malzemesi hammadde ya da yarı mamul (madde 10: HM, YM). baslat: hazırlık açılırken emir akışa girer;
// kapanışta yalnız işaret okunur (ayar arada kapansa da hazırlık başladığı akışla biter).
export async function lotluIstekMi(db: Db, kisiId: number, x: { uretimEmriId: number | null; malzemeId: number }, baslat: boolean): Promise<boolean> {
  if (x.uretimEmriId === null) return false;
  const tur = (await malzemeOzeti(db, x.malzemeId))?.tur;
  if (tur !== 'hammadde' && tur !== 'yarimamul') return false;
  return baslat ? emirAkisiniBaslat(db, kisiId, x.uretimEmriId) : sorgular.emirLotAkisinda(db, x.uretimEmriId);
}
// Eski yollar (Okut emre ayır, doğrudan teslimde kart açma) lotlu emirde numarasız kart açmaz (Risk D1 notu 2). Durdur: kart açılmadan
// emre giden hammadde lotsuz kalır, sayım lotu bulamaz (kimliksiz kayıt).
export async function eskiYolLotluEmirdeDurur(db: Db, uretimEmriId: number | null, alan: string): Promise<void> {
  if (uretimEmriId !== null && await sorgular.emirLotAkisinda(db, uretimEmriId)) throw dogrulama(LOT_AKISI_ESKI_YOL, alan);
}

// Biten hazırlıkta doğum: her (adım, emir) parçası bir üretim lotu; HM aynı konumda kaynak lottan lotun kendi partisine devredilir (T2,
// Risk A yolu) ve emrin rezervesi o kadar azalır (hazırlanmış lot ihtiyacı bir kez karşılar). Lotsuz adımda lot kaynak lotsuz doğar,
// devir yazılmaz (lotsuz kaynak devredilmez; lot bekleyen kart gibi sonra bağlanır). Aynı adım + emirle ikinci doğum yok (T3).
export interface DoganLot { id: number; lotNo: string; uretimEmriId: number; malzemeId: number; miktar: string }
export async function hazirliktaDogur(db: Db, kisiId: number, g: { konumId: number; adimlar: LotAdimi[]; istekler: LotIstegi[] }): Promise<DoganLot[]> {
  const dogan: DoganLot[] = [];
  for (const p of lotDagilimi(g.adimlar, g.istekler)) {
    if (await sorgular.adimdanDoganLot(db, p.adimId, p.uretimEmriId) !== null) throw cakisma('Bu hazırlık adımı bu emre zaten lot doğurdu.');
    const e = await uretimEmriOzeti(db, p.uretimEmriId);
    if (e === null) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
    const miktar = bindenMetin(p.miktar);
    const lotNo = await numaraAl(db, 'stok.uretim-lotu-no', { varMi: (no) => sorgular.uretimLotuNoVarMi(db, no) });
    const mamulRevizyonu = e.parcaRevizyonKodu ?? (e.malzemeNo === null ? null : await partiRevizyonu(db, e.malzemeNo));
    const id = await sorgular.uretimLotuAc(db, {
      lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId, partiId: p.partiId, kisiId, adet: await kartAdedi(db, p.uretimEmriId, p.malzemeId, miktar),
      rotaRevizyonuId: e.kaynakRotaRevizyonId, mamulRevizyonu, toplamaAdimiId: p.adimId,
    });
    if (id === null) throw cakisma('Bu hazırlık adımı bu emre zaten lot doğurdu.');
    if (p.partiId !== null) {
      const lotParti = await sorgular.lotPartisiAc(db, { malzemeId: p.malzemeId, uretimEmriId: p.uretimEmriId, refakatPartisiId: id, kisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, p.malzemeId) });
      await lotaDevret(db, kisiId, { malzemeId: p.malzemeId, konumId: g.konumId, kaynakParti: p.partiId, hedefParti: lotParti, miktar, uretimEmriId: p.uretimEmriId, lotNo });
    }
    await rezerveDegistir(db, { malzemeId: p.malzemeId, statuId: null, uretimEmriId: p.uretimEmriId, fark: -p.miktar });
    dogan.push({ id, lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId, miktar });
  }
  return dogan;
}
// Aynı konumda parti değişimi: tek transfer, parti_id kaynak, hedef_parti_id lotun partisi. Eksi onayı yok: hazırlıkta toplanan miktar
// o konumdadır; araya giren düşüm varsa komut 409 ile döner.
// D5: bölmede statü ve kalite korunur (verilmezse hazırlıktaki gibi statüsüz, serbest).
async function lotaDevret(db: Db, kisiId: number, d: {
  malzemeId: number; konumId: number; kaynakParti: number; hedefParti: number; miktar: string; uretimEmriId: number; lotNo: string; statuId?: number | null; kalite?: KaliteDurumu;
}): Promise<number> {
  const statuId = d.statuId ?? null;
  const kalite = d.kalite ?? 'serbest';
  await siraliKilitle(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti, statuId, kaliteDurumu: kalite },
    { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.hedefParti, statuId, kaliteDurumu: kalite });
  const b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.kaynakParti, statuId, kalite);
  dusumDenetle(b?.miktar ?? '0', d.miktar, false);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: d.miktar, kisiId, partiId: d.kaynakParti, partiSecimi: 'kisi', hedefPartiId: d.hedefParti,
    kaynakKonumId: d.konumId, hedefKonumId: d.konumId, uretimEmriId: d.uretimEmriId, aciklama: `Üretim lotu ${d.lotNo}`,
    ...(d.kalite === undefined ? {} : { kaynakStatuId: statuId, hedefStatuId: statuId, kaynakKaliteDurumu: kalite, hedefKaliteDurumu: kalite }),
  }));
  const fark = binde(d.miktar);
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti, statuId, kaliteDurumu: kalite, fark: -fark });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.hedefParti, statuId, kaliteDurumu: kalite, fark, ilkGiris: b?.ilkGiris ?? null });
  return id;
}

// Refakat kartı (D2b, KURGU 4620 madde 8): kart lotun doğarken donan bilgisini basar; rota revizyonunun harfi rotadan okunur
// (silinmiş ya da okunamayan revizyonda null, uydurulmaz). Eski (numarasız) kartta null.
export interface UretimLotuKunyesi { no: string; mamulRevizyonu: string | null; rotaRevizyonu: string | null }
export async function uretimLotuKunyesi(db: Db, refakatPartisiId: number): Promise<UretimLotuKunyesi | null> {
  const k = await sorgular.uretimLotuKunyesi(db, refakatPartisiId);
  if (k === null) return null;
  const harf = k.rotaRevizyonuId === null ? null : (await revizyonKunyeleri(db, [k.rotaRevizyonuId])).revizyonlar[0]?.harf ?? null;
  return { no: k.lotNo, mamulRevizyonu: k.mamulRevizyonu, rotaRevizyonu: harf };
}

// ---- D4: lot bazlı teslim et / teslim al (KURGU 4620 madde 9-12, T1, T4) ------------------------------------------------------------
// Kilit sırası bütün lot yollarında (Risk D4 koşul B, D5 koşul 3): teslim satırı -> kök lot satırı -> lot satırı -> hazırlanan istek
// satırları -> bakiye. Kök, bölmenin harf sayacını taşır; hiçbir yolda bir lot satırından sonra alınmaz. Kök her zaman çocuğundan önce
// doğar (kimlik artan).
export async function lotKilitle(db: Db, lotId: number): Promise<RefakatPartisiHam | null> {
  const kok = await sorgular.lotunKoku(db, lotId);
  if (kok !== null) await sorgular.refakatPartisiBul(db, kok, true);
  return sorgular.refakatPartisiBul(db, lotId, true);
}
// Kartla teslimde parti lotun o malzemedeki kendi partisidir (kaynak LT değil). Döner: gönderilecek parti.
export async function lotTeslimPartisi(
  db: Db, refakatId: number, g: { malzemeId: number; partiId: number | null | undefined; uretimEmriId: number | null | undefined },
): Promise<number> {
  const r = await lotKilitle(db, refakatId);
  if (r === null) throw dogrulama('Refakat kartı bulunamadı.', 'refakatPartisiId');
  const lotPartisi = await sorgular.uretimLotuHmPartisi(db, r.id, g.malzemeId);
  const engel = uretimLotuTeslimEngeli({ ...r, lotPartisi, yoldaki: await sorgular.uretimLotuYoldakiTeslimi(db, r.id) }, g);
  if (engel) throw engel.cakisma ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'refakatPartisiId');
  return lotPartisi!;
}
// T1: lotun bütünü gider ya da (D5) tek satırın bir kısmı bölünerek gider; gönderilen satır kilitliyken (serbestDenetle sonrası) lotun
// bütün bakiyesiyle karşılaştırılır.
const lotBakiyeleri = async (db: Db, partiId: number): Promise<LotBakiyesi[]> =>
  (await sorgular.lotBakiyeleri(db, partiId)).map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) }));
export async function lotGonderimiCoz(db: Db, partiId: number, g: { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }): Promise<'tamami' | 'bolme'> {
  const c = lotGonderimi(await lotBakiyeleri(db, partiId), g);
  if (c.tur === 'red') throw dogrulama(c.ileti, 'miktar');
  return c.tur;
}
// Teslim alınan (ya da elle taşınan) lot partisinin satırı kilitlenir (kök önce); partisi lot değilse null.
export async function lotuKilitle(db: Db, partiId: number | null): Promise<{ id: number } | null> {
  const l = partiId === null ? null : await sorgular.partininUretimLotu(db, partiId);
  if (l !== null) await lotKilitle(db, l.id);
  return l;
}

// ---- D5: bölme (KURGU 4620 madde 5, T1-T5; Risk D5 koşul 1-5) -------------------------------------------------------------------
// Giden kısım yeni lottur: kökün harf sayacından ek, yeni kart, yeni parti, aynı konumda eski partiden yeni partiye tek transfer (statü ve
// kalite korunur), soy satırı. Kalan üst lotta ve üst kartta yerinde kalır. Çağıran lotu (lotKilitle) ve bölünen bakiye satırını
// kilitlemiş olmalıdır; bölme çağıranın işlemindedir (teslim açılamazsa bölme de geri döner, yetim çocuk kalmaz).
export interface BolunenLot { id: number; lotNo: string; partiId: number; miktar: string }
export async function lotuBol(db: Db, kisiId: number, ust: RefakatPartisiHam, s: { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: bigint }): Promise<BolunenLot> {
  if (ust.uretimLotNo === null) throw dogrulama('Yalnız numaralı üretim lotu bölünür.', 'refakatPartisiId');
  if (ust.durum === 'iptal') throw dogrulama('Refakat kartı iptal edilmiş; geçerli kartı okutun.', 'refakatPartisiId');
  const kokId = (await sorgular.lotunKoku(db, ust.id)) ?? ust.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, 'bolme');
  if (!ek.tamam) throw dogrulama(ek.neden, 'miktar');
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const miktar = bindenMetin(s.miktar);
  const id = await sorgular.cocukLotAc(db, { ustId: ust.id, kokId, ek: ek.ek, lotNo, kisiId, adet: await kartAdedi(db, ust.uretimEmriId, s.malzemeId, miktar), uretimEmriId: ust.uretimEmriId });
  const partiId = await sorgular.lotPartisiAc(db, { malzemeId: s.malzemeId, uretimEmriId: ust.uretimEmriId, refakatPartisiId: id, kisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, s.malzemeId) });
  await lotaDevret(db, kisiId, { malzemeId: s.malzemeId, konumId: s.konumId, kaynakParti: s.partiId, hedefParti: partiId, miktar, uretimEmriId: ust.uretimEmriId, lotNo, statuId: s.statuId, kalite: s.kalite });
  await sorgular.soyYaz(db, { ustId: ust.id, altId: id, tur: 'bolme', miktar, kisiId });
  return { id, lotNo, partiId, miktar };
}
// Bölme penceresi (GET, kilitsiz): sıradaki numara ve malzeme başına bölünebilir miktar ya da bölünmeme nedeni.
export async function bolmeOnizleme(db: Db, lotId: number): Promise<UretimLotuBolmeCevabi> {
  const l = await sorgular.refakatPartisiBul(db, lotId);
  if (l === null || l.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  const kok = await sorgular.kokSayaclariKilitle(db, (await sorgular.lotunKoku(db, l.id)) ?? l.id, false);
  const ek = kok === null ? null : sonrakiEk(kok, 'bolme');
  const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, l.id);
  const engel = l.durum === 'iptal' ? 'Refakat kartı iptal edilmiş.' : kaliteLotuEngeli(l.uretimLotNo, l.kaliteKarari)?.ileti ?? (yoldaki !== null ? `Lot yolda (${yoldaki.no}); önce alınsın ya da geri çekilsin.`
    : ek !== null && !ek.tamam ? ek.neden : null);
  const partiler = await sorgular.lotunStokluPartileri(db, l.id);
  const ad = await adlar(db, partiler.map((p) => p.malzemeId));
  const malzemeler = [];
  for (const p of partiler) {
    const bakiyeler = await sorgular.lotBakiyeleri(db, p.partiId);
    const dolu = bakiyeler.filter((b) => binde(b.miktar) > 0n);
    const toplam = dolu.reduce((t, b) => t + binde(b.miktar), 0n);
    const satir = lotBolmeSatiri(dolu.map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) })), 1n);
    malzemeler.push({
      malzemeId: p.malzemeId, malzemeAd: ad.get(p.malzemeId) ?? null, miktar: bindenMetin(toplam), konumKod: dolu.length === 1 ? dolu[0]!.konumKod : null,
      engel: 'ileti' in satir && toplam > 1n ? satir.ileti : null,
    });
  }
  return { lotNo: l.uretimLotNo, sonrakiNo: ek?.tamam === true ? lotNoEkli(kok!.lotNo, ek.ek) : null, engel: engel ?? (partiler.length === 0 ? 'Lotun stoğu yok; bölünecek miktar yok.' : null), malzemeler };
}
// Elle bölme (POST /stok/uretim-lotlari/:id/bol): lot yolda değil, o malzemede tek yerde ve tek durumda; miktar serbest stoktan.
export async function elleBol(db: Db, kisiId: number, lotId: number, g: { miktar: string; malzemeId?: number | undefined }): Promise<{ yeni: BolunenLot; ustKalan: string }> {
  const ust = await lotKilitle(db, lotId);
  if (ust === null || ust.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  const kaliteEngeli = kaliteLotuEngeli(ust.uretimLotNo, ust.kaliteKarari);
  if (kaliteEngeli !== null) throw dogrulama(kaliteEngeli.ileti, 'refakatPartisiId');
  const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, ust.id);
  if (yoldaki !== null) throw cakisma(`Lot yolda (${yoldaki.no}); önce alınsın ya da geri çekilsin.`);
  const partiler = await sorgular.lotunStokluPartileri(db, ust.id);
  const secilen = g.malzemeId === undefined ? (partiler.length === 1 ? partiler[0] : undefined) : partiler.find((p) => p.malzemeId === g.malzemeId);
  if (secilen === undefined) {
    throw dogrulama(partiler.length === 0 ? 'Lotun stoğu yok; bölünecek miktar yok.' : g.malzemeId === undefined
      ? 'Lotta birden çok malzeme var; bölünecek malzemeyi seçin.' : 'Lotta bu malzemenin stoğu yok.', 'malzemeId');
  }
  const miktar = binde(g.miktar);
  const b = lotBolmeSatiri(await lotBakiyeleri(db, secilen.partiId), miktar);
  if ('ileti' in b) throw dogrulama(b.ileti, 'miktar');
  const kalite = b.satir.kaliteDurumu as KaliteDurumu;
  await siraliKilitle(db, { malzemeId: secilen.malzemeId, konumId: b.satir.konumId, partiId: secilen.partiId, statuId: b.satir.statuId, kaliteDurumu: kalite });
  await serbestDenetle(db, secilen.malzemeId, b.satir.konumId, secilen.partiId, b.satir.statuId, bindenMetin(miktar), 'bölünemez', kalite);
  const yeni = await lotuBol(db, kisiId, ust, { malzemeId: secilen.malzemeId, partiId: secilen.partiId, konumId: b.satir.konumId, statuId: b.satir.statuId, kalite, miktar });
  return { yeni, ustKalan: bindenMetin(b.satir.miktar - miktar) };
}

// ---- D5c: hatalı parça -K lotu (KURGU 4620 madde 5, karar madde 3 a; Risk D5c koşul 1-4) -----------------------------------------------
// Hatalı kaydıyla aynı işlemde: hatalı parçanın lotundan kökün K sayacıyla -K<n> doğar, soy 'karantina'. Stok taşımaz: hatalı parça
// bugün stokta değildir, kalite kararında sağlam sayımla girer (D5d); toplam (T1) değişmez. Lot kartı verildiyse denetlenir (aynı emir
// ya da kolda üst emir, numaralı, açık, -K değil; değilse 400). Verilmediyse adımın sayımlarındaki tek açık lot kartı alınır; birden çoksa
// -K doğmaz ve neden döner (yanlış üst lot kalıcı yanlış soy olurdu). Eski kart ya da kartsız iş: -K yok. Kilit sırası: emir (çağıran)
// -> kök -> lot -> emir işlem kilidi (cocukLotAc).
const KARANTINA_KART_SEC = '-K ayrılmadı: adımda birden çok üretim lotu var; hatalı parçanın lotu bilinmiyor.';
export interface KarantinaIstegi {
  uretimEmriId: number; ustEmirId: number | null; isEmriId: number; istasyonId: number; kisiId: number; adet: number; refakatPartisiId: number | null; adimKartlari: number[];
  // D5d: -K doğduğu hatalı kaydına bağlanır (kalite kararı onu bu bağla bulur). Üretim emirleri her zaman verir.
  hataliKaydiId?: number;
}
export async function karantinaAyir(db: Db, g: KarantinaIstegi): Promise<{ lot: { id: number; lotNo: string } | null; uyari: string | null }> {
  const yok = { lot: null, uyari: null };
  const emirdenMi = (r: RefakatPartisiHam): boolean => r.uretimEmriId === g.uretimEmriId || (g.ustEmirId !== null && r.uretimEmriId === g.ustEmirId);
  let lotId: number;
  if (g.refakatPartisiId !== null) {
    const r = await sorgular.refakatPartisiBul(db, g.refakatPartisiId);
    if (r === null) throw dogrulama('Refakat kartı bulunamadı.', 'refakatPartisiId');
    if (r.uretimLotNo === null) return yok;
    if (!emirdenMi(r)) throw dogrulama('Bu üretim lotu başka bir emrin; işin lot kartını okutun.', 'refakatPartisiId');
    if (r.durum === 'iptal') throw dogrulama('Refakat kartı iptal edilmiş; geçerli kartı okutun.', 'refakatPartisiId');
    if (karantinaLotuMu(r.uretimLotNo)) throw dogrulama('Bu lot zaten kalite kararı bekliyor; hatalı parça çalışılan lotun kartıyla girilir.', 'refakatPartisiId');
    if (hurdaLotuMu(r.uretimLotNo)) throw dogrulama(HURDA_LOTU, 'refakatPartisiId');
    lotId = r.id;
  } else {
    // Aday: adımın sayımlarındaki kartlar ve adımın istasyonunda stoğu olan emir lotları (terminal kartı sayıma yazmayabilir).
    // Salt okunur: hatalı kaydı konum açmaz, pasif istasyonu reddetmez (Risk D5c kod bakışı); konumsuz istasyonda stoklu lot yoktur.
    const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
    const emirler = g.ustEmirId === null ? [g.uretimEmriId] : [g.uretimEmriId, g.ustEmirId];
    const konumdakiler = konumId === null ? [] : await sorgular.konumdakiEmirLotlari(db, emirler, konumId);
    const adaylar: number[] = [];
    for (const id of new Set([...g.adimKartlari, ...konumdakiler])) {
      const r = await sorgular.refakatPartisiBul(db, id);
      if (r !== null && r.uretimLotNo !== null && r.durum === 'acik' && emirdenMi(r) && !karantinaLotuMu(r.uretimLotNo) && !hurdaLotuMu(r.uretimLotNo)) adaylar.push(r.id);
    }
    if (adaylar.length === 0) return yok;
    if (adaylar.length > 1) return { lot: null, uyari: KARANTINA_KART_SEC };
    lotId = adaylar[0]!;
  }
  const ust = await lotKilitle(db, lotId);
  if (ust === null || ust.uretimLotNo === null) throw dogrulama('Refakat kartı bulunamadı.', 'refakatPartisiId');
  if (ust.durum === 'iptal') throw dogrulama('Refakat kartı iptal edilmiş; geçerli kartı okutun.', 'refakatPartisiId');
  const kokId = (await sorgular.lotunKoku(db, ust.id)) ?? ust.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, 'karantina');
  if (!ek.tamam) throw dogrulama(ek.neden, 'adet');
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const id = await sorgular.cocukLotAc(db, { ustId: ust.id, kokId, ek: ek.ek, lotNo, kisiId: g.kisiId, adet: g.adet, uretimEmriId: ust.uretimEmriId });
  await sorgular.soyYaz(db, { ustId: ust.id, altId: id, tur: 'karantina', miktar: String(g.adet), kisiId: g.kisiId });
  if (g.hataliKaydiId !== undefined) await sorgular.karantinaBagla(db, id, g.hataliKaydiId);
  return { lot: { id, lotNo }, uyari: null };
}

// ---- D5d: -K lotunda kalite kararı (KURGU 4620 madde 5, T5; Risk D5d koşul 4-5) ------------------------------------------------------
// Kalite Merkezi kararıyla aynı işlemde, kalite sayımından önce. -K hatalı kaydı bağıyla bulunur; D5c'de bağsız doğmuş -K aynı anda doğan
// tek adayla eşlenir. Karar -K'ye bir kez yazılır; hurda -H<n>, rework -W<n> doğurur (kökün H/W sayacı, soy -K -> alt). Kabul, şartlı kabul
// ve red alt lot doğurmaz. Stok yazılmaz (kalite sayımı bugünkü gibi kartsız; -H/-W'nin stoğu çıktı lot partisine yazılınca, D7).
// Kilit sırası: emir (çağıran) -> kök -> -K (lotKilitle) -> kök sayacı -> emir işlem kilidi (cocukLotAc).
export const KARANTINA_BAGSIZ = '-K lotu bulunamadı (hatalı kaydına bağlı değil); karar lotsuz yazıldı, -K Üretim lotları\'nda açık kalır.';
export interface KarantinaKarariIstegi {
  hataliKaydiId: number; uretimEmriId: number; ustEmirId: number | null; adet: number; zaman: string; karar: sorgular.KaliteKarariLotu; kisiId: number;
}
export async function karantinaKarari(db: Db, g: KarantinaKarariIstegi): Promise<{ karantina: { id: number; lotNo: string } | null; lot: { id: number; lotNo: string } | null; uyari: string | null }> {
  const yok = { karantina: null, lot: null, uyari: null };
  let kId = await sorgular.karantinaLotuBul(db, g.hataliKaydiId);
  if (kId === null) {
    const emirler = g.ustEmirId === null ? [g.uretimEmriId] : [g.uretimEmriId, g.ustEmirId];
    const ayni = await sorgular.bagsizKarantinaLotlari(db, emirler, g.adet, g.zaman);
    if (ayni.length === 1) kId = ayni[0]!;
    else return (await sorgular.bagsizKarantinaLotlari(db, emirler, g.adet, null)).length === 0 ? yok : { ...yok, uyari: KARANTINA_BAGSIZ };
  }
  const k = await lotKilitle(db, kId);
  if (k === null || k.uretimLotNo === null || !karantinaLotuMu(k.uretimLotNo)) return yok;
  if (k.kaliteKarari !== null) throw cakisma(`${k.uretimLotNo} lotunun kalite kararı verilmiş (${KALITE_KARARI_ADI[k.kaliteKarari] ?? k.kaliteKarari}).`);
  if (k.durum === 'iptal') return { ...yok, uyari: `${k.uretimLotNo} iptal edilmiş; karar lotsuz yazıldı.` };
  if (k.adet !== g.adet) throw cakisma(`${k.uretimLotNo} adedi (${String(k.adet)}) hatalı kaydının adediyle (${String(g.adet)}) aynı değil; lot yazılmadı.`);
  if (await sorgular.karantinaLotuBul(db, g.hataliKaydiId) === null) await sorgular.karantinaBagla(db, k.id, g.hataliKaydiId);
  if (!(await sorgular.kaliteKarariYaz(db, k.id, g.karar))) throw cakisma(`${k.uretimLotNo} lotunun kalite kararı verilmiş.`);
  const karantina = { id: k.id, lotNo: k.uretimLotNo };
  if (g.karar !== 'hurda' && g.karar !== 'rework') return { ...yok, karantina };
  const kokId = (await sorgular.lotunKoku(db, k.id)) ?? k.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, g.karar);
  if (!ek.tamam) throw dogrulama(ek.neden, 'adet');
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const id = await sorgular.cocukLotAc(db, { ustId: k.id, kokId, ek: ek.ek, lotNo, kisiId: g.kisiId, adet: g.adet, uretimEmriId: k.uretimEmriId });
  await sorgular.soyYaz(db, { ustId: k.id, altId: id, tur: g.karar, miktar: String(g.adet), kisiId: g.kisiId });
  return { karantina, lot: { id, lotNo }, uyari: null };
}

// ---- D5c2: sayım üretim lotunda mı (KURGU T8; Risk D5c2 koşul 2) -------------------------------------------------------------------
// Salt okunur: kart verildiyse numaralı lot mu; kartsızda emir (ya da kolun üst emri) lot akışında mı.
export async function lotluSayimMi(db: Db, g: { uretimEmriId: number; ustEmirId: number | null; refakatPartisiId: number | null }): Promise<boolean> {
  if (g.refakatPartisiId !== null) return (await sorgular.refakatPartisiBul(db, g.refakatPartisiId))?.uretimLotNo != null;
  if (await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return true;
  return g.ustEmirId !== null && sorgular.emirLotAkisinda(db, g.ustEmirId);
}

// Hazırlanan istek (D2 'hazirlandi'), listenin o emre o malzemede doğurduğu lotların hiçbiri hazırlık konumunda kalmayınca 'teslim' olur
// (Risk D4 koşul A: olaydan değil bakiyeden). Lot hazırlık konumundan çıkan her yolda (teslim alma, elle taşıma) çağrılır. İstek satırları
// lot kilidinin hemen arkasında, bakiyeden önce kilitlenir (Test D4a, Risk D4 notu 1): aynı isteğin iki lotu aynı anda çıkarsa ikinci
// işlem birincinin bitmesini bekler ve kalan lotu güncel bakiyeden görür; yoksa ikisi de ötekinin lotunu hazırlıkta sayar, istek asılı kalır.
export interface HazirlikIstekleri { toplamaId: number; konumId: number; uretimEmriId: number; malzemeId: number; istekler: IstekHam[] }
export async function hazirlikIstekleriniKilitle(db: Db, partiId: number | null, kaynakKonumId: number): Promise<HazirlikIstekleri | null> {
  const l = partiId === null ? null : await sorgular.partininUretimLotu(db, partiId);
  if (l === null || l.toplamaId === null) return null;
  const hedef = await sorgular.toplamaHedefi(db, l.toplamaId);
  if (hedef === null || hedef.konumId !== kaynakKonumId) return null;
  const istekler = (await sorgular.toplamaIstekleri(db, l.toplamaId, true))
    .filter((i) => i.durum === 'hazirlandi' && i.uretimEmriId === l.uretimEmriId && i.malzemeId === l.malzemeId);
  return istekler.length === 0 ? null : { toplamaId: l.toplamaId, konumId: kaynakKonumId, uretimEmriId: l.uretimEmriId, malzemeId: l.malzemeId, istekler };
}
export async function hazirlikIstekleriniKapat(db: Db, kisiId: number, h: HazirlikIstekleri | null): Promise<void> {
  if (h === null || await sorgular.hazirliktaLotKaldiMi(db, h)) return;
  for (const i of h.istekler) {
    const gecti = await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar: ['hazirlandi'], durum: 'teslim', karsilanan: i.karsilanan, kapatanKisiId: kisiId });
    if (!gecti) throw cakisma(`${i.no} değişti; yeniden deneyin.`);
  }
}
