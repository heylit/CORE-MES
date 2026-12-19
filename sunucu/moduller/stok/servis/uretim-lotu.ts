import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu, UretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { revizyonKunyeleri } from '../../rota/disari.ts';
import { uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { IstekHam } from '../sorgular.ts';
import { LOT_AKISI_ESKI_YOL, lotDagilimi, lotTamamiEngeli, uretimLotuTeslimEngeli, type LotAdimi, type LotIstegi } from '../uretim-lotu-kurallar.ts';
import { dusumDenetle } from './hareket.ts';
import { adlar, bakiyeDegistir, emirNoDe, emirNoHaritasi, hareket, partiRevizyonu, siraliKilitle } from './ortak.ts';
import { kartAdedi } from './refakat.ts';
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
    lotlar: lotlar.map((l) => ({ ...l, emirNo: emirNoDe(nolar, l.uretimEmriId), malzemeAd: ad.get(l.malzemeId) ?? null })),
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
async function lotaDevret(db: Db, kisiId: number, d: { malzemeId: number; konumId: number; kaynakParti: number; hedefParti: number; miktar: string; uretimEmriId: number; lotNo: string }): Promise<number> {
  await siraliKilitle(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti }, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.hedefParti });
  const b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.kaynakParti);
  dusumDenetle(b?.miktar ?? '0', d.miktar, false);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: d.miktar, kisiId, partiId: d.kaynakParti, partiSecimi: 'kisi', hedefPartiId: d.hedefParti,
    kaynakKonumId: d.konumId, hedefKonumId: d.konumId, uretimEmriId: d.uretimEmriId, aciklama: `Üretim lotu ${d.lotNo}`,
  }));
  const fark = binde(d.miktar);
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti, fark: -fark });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.hedefParti, fark, ilkGiris: b?.ilkGiris ?? null });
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
// Kartla teslimde parti lotun o malzemedeki kendi partisidir (kaynak LT değil). Lot satırı kilitlenir (T4); kilit sırası bütün D4
// yollarında teslim satırı -> lot satırı -> bakiye (Risk D4 koşul B). Döner: gönderilecek parti.
export async function lotTeslimPartisi(
  db: Db, refakatId: number, g: { malzemeId: number; partiId: number | null | undefined; uretimEmriId: number | null | undefined },
): Promise<number> {
  const r = await sorgular.refakatPartisiBul(db, refakatId, true);
  if (r === null) throw dogrulama('Refakat kartı bulunamadı.', 'refakatPartisiId');
  const lotPartisi = await sorgular.uretimLotuHmPartisi(db, r.id, g.malzemeId);
  const engel = uretimLotuTeslimEngeli({ ...r, lotPartisi, yoldaki: await sorgular.uretimLotuYoldakiTeslimi(db, r.id) }, g);
  if (engel) throw engel.cakisma ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'refakatPartisiId');
  return lotPartisi!;
}
// T1: lotun bütünü gider; gönderilen satır kilitliyken (serbestDenetle sonrası) lotun bütün bakiyesiyle karşılaştırılır.
export async function lotTamamiDenetle(db: Db, partiId: number, g: { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }): Promise<void> {
  const bakiyeler = (await sorgular.lotBakiyeleri(db, partiId)).map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) }));
  const engel = lotTamamiEngeli(bakiyeler, g);
  if (engel) throw dogrulama(engel, 'miktar');
}
// Teslim alınan (ya da elle taşınan) lot partisinin satırı kilitlenir; partisi lot değilse null.
export async function lotuKilitle(db: Db, partiId: number | null): Promise<{ id: number } | null> {
  const l = partiId === null ? null : await sorgular.partininUretimLotu(db, partiId);
  if (l !== null) await sorgular.refakatPartisiBul(db, l.id, true);
  return l;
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
