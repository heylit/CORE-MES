import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { emirSoylari, isEmriOzeti, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import {
  artanDevirleri, ayirmaDevirleri, isinPayiniDevret, kapanisDevirleri, kapanisGeriDevirleri, payDevirleri,
  type EskiPayDevri, type Pay, type PayAilesi, type PayDevri, type PayHareketi, type PayNedeni, type PayYeri,
} from '../pay-kurallar.ts';
// Bakiye sorguları hareketi yazınca bu dosyayı çağırır; modülün sorgu girişinden alınsaydı ikisi birbirini beklerdi.
import * as sorgular from '../sorgular/pay/sorgular.ts';
import { istasyonKonumu } from '../sorgular/teslim/sorgular.ts';

// 5247 (ADR 0036): duran parçanın hangi işin olduğu hareketle birlikte yazılır. Hiçbir sonuç ve sınır bu kaydı okumaz; kayıt sayımı durdurmaz: yazılamazsa
// yalnız o malzemenin kaydı kapanır, gece yeniden açılır.
interface PayaYazilanHareket {
  malzemeId: number; partiId: number | null; hedefPartiId?: number | null; kaynakKonumId: number | null; hedefKonumId: number | null; miktar: string; onayliEksi: boolean;
  uretimEmriId: number | null; geriAlinanId: number | null; kisiId: number; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKaliteDurumu: string | null; hedefKaliteDurumu: string | null; payKendi?: number; payBagla?: true;
}
const yer = (konumId: number | null, partiId: number | null, statuId: number | null, kaliteDurumu: string | null): PayYeri | null =>
  (konumId === null || statuId === null ? null : { konumId, partiId, statuId, kaliteDurumu: kaliteDurumu ?? 'serbest' });
const kaynagi = (h: PayaYazilanHareket): PayYeri | null => yer(h.kaynakKonumId, h.partiId, h.kaynakStatuId, h.kaynakKaliteDurumu);
const hedefi = (h: PayaYazilanHareket): PayYeri | null => yer(h.hedefKonumId, h.hedefPartiId ?? h.partiId, h.hedefStatuId, h.hedefKaliteDurumu);
const dolu = <T>(l: readonly (T | null)[]): T[] => l.filter((x): x is T => x !== null);
const ayniYer = (a: PayYeri, b: PayYeri): boolean => a.konumId === b.konumId && a.partiId === b.partiId && a.statuId === b.statuId && a.kaliteDurumu === b.kaliteDurumu;
const paylari = (l: readonly sorgular.PayHam[]): Pay[] => l.map((p) => ({ ...p, miktar: binde(p.miktar) }));

export async function payAilesi(db: Db, emirler: readonly (number | null)[]): Promise<PayAilesi> {
  const soylar = new Map((await emirSoylari(db, dolu(emirler))).map((x) => [x.id, x]));
  return {
    ana: (e) => soylar.get(e)?.ana ?? e,
    kok: (e) => soylar.get(e)?.ustleri.at(-1) ?? e,
    ustluk: (e, ust) => { const i = soylar.get(e)?.ustleri.indexOf(ust) ?? -1; return i < 0 ? null : i + 1; },
    ayrildigi: (e, oteki) => soylar.get(e)?.ayrildiklari.includes(oteki) ?? false,
    kapali: (e) => soylar.get(e)?.kapali ?? false,
    kapanis: (e) => soylar.get(e)?.kapanis ?? 0,
  };
}

class PayKuralHatasi extends Error {}
const kilitAlinamadi = (hata: unknown): boolean => (hata as { code?: unknown } | null)?.code === '55P03';

// Devirleri yazar; yazılamazsa malzemenin kaydını kapatır. kilitli: çağıranın kilitli tuttuğu yerler. Yutulan üç hata: başka yerin kilidi alınamadı, kural hesap
// yapamadı, kısıt ihlali. Kilitlenme, süre aşımı ve iptal olduğu gibi çıkar, istek yeniden denenir. emirler: paylarda adı geçmese de soyu gereken işler.
async function payDevret(
  db: Db, k: { acilisId: number; malzemeId: number; hareketId: number | null; kisiId: number | null; statuler: readonly number[] }, kilitli: readonly PayYeri[], ilkPaylar: readonly Pay[],
  emirler: readonly (number | null)[], kural: (paylar: readonly Pay[], aile: PayAilesi) => PayDevri[],
): Promise<void> {
  const hesap = async (paylar: readonly Pay[]): Promise<PayDevri[]> => {
    const aile = await payAilesi(db, [...emirler, ...paylar.map((p) => p.emirId)]);
    try { return kural(paylar, aile); } catch (hata) { throw new PayKuralHatasi('Parça sahibi hesaplanamadı', { cause: hata }); }
  };
  let beklemez = false;
  try {
    let devirler = await hesap(ilkPaylar);
    if (devirler.length === 0) return;
    const sonuc = await kayitNoktasi(db, async () => {
      const tutulan = [...kilitli];
      const acikta = (): PayYeri[] => devirler.map((d) => d.yer).filter((y, i, l) => !tutulan.some((t) => ayniYer(t, y)) && l.findIndex((x) => ayniYer(x, y)) === i);
      let eskiSinir: string | null = null;
      // Kilitten sonra pay yeniden okunur; sonuç yeni bir yere dokunuyorsa orası da kilitlenir.
      for (let yeni = acikta(); yeni.length > 0; yeni = acikta()) {
        beklemez = true;
        eskiSinir ??= await sorgular.beklemeyiKisalt(db);
        await sorgular.baskaYerleriKilitle(db, k.malzemeId, yeni);
        tutulan.push(...yeni);
        devirler = await hesap(paylari(await sorgular.malzemeninPaylari(db, k.malzemeId, k.statuler)));
      }
      if (devirler.length > 0) await sorgular.payDevirleriniYaz(db, k, devirler.map((d) => ({ ...d, miktar: bindenMetin(d.miktar) })));
      if (eskiSinir !== null) await sorgular.beklemeyiKoy(db, eskiSinir);
      beklemez = false;
    });
    if (!sonuc.tamam) await sorgular.payKapat(db, k.malzemeId, 'hata', sonuc.kisit?.kisit ?? sonuc.hata.message);
  } catch (hata) {
    if (hata instanceof PayKuralHatasi) await sorgular.payKapat(db, k.malzemeId, 'hata', String(hata.cause));
    else if (beklemez && kilitAlinamadi(hata)) await sorgular.payKapat(db, k.malzemeId, 'kilit');
    else throw hata;
  }
}

export async function hareketOncesiPay(db: Db, h: PayaYazilanHareket): Promise<void> {
  const yerler = dolu([kaynagi(h), hedefi(h)]);
  if (yerler.length > 0) await sorgular.payIcinBakiyeKilitle(db, h.malzemeId, yerler);
}

export async function hareketSonrasiPay(db: Db, hareketId: number, h: PayaYazilanHareket): Promise<void> {
  const [kaynak, hedef] = [kaynagi(h), hedefi(h)], yerler = dolu([kaynak, hedef]);
  if (yerler.length === 0) return;
  const { malzemeId, uretimEmriId, geriAlinanId } = h, statuler = [...new Set(yerler.map((y) => y.statuId))];
  const durum = await sorgular.payDurumu(db, { malzemeId, statuler, uretimEmriId, partiId: h.partiId, geriAlinanId, hedef });
  if (durum === null) return;
  const { acilisId, sahip, sonHareketId } = durum;
  // Açılıştan önceki hareketin parçayı kimden aldığı bilinmez.
  if (geriAlinanId !== null && sonHareketId !== null && geriAlinanId <= sonHareketId) { await sorgular.payKapat(db, malzemeId, 'eski-geri-alma'); return; }
  const ilk = paylari(durum.paylar);
  // Eksi pay, geri dönecek devir ya da ayrı sahip yoksa parça zaten hareketin işinindir.
  if (h.payKendi === undefined && !durum.devirVar && ilk.every((p) => p.miktar > 0n)) return;
  const eskiler: EskiPayDevri[] = !durum.devirVar || hedef === null ? []
    : (await sorgular.geriDonecekDevirler(db, { acilisId, hareketId, malzemeId, geriAlinanId, uretimEmriId, sahip, kaynakStatuId: h.kaynakStatuId, hedef })).map((d) => ({ ...d, kalan: binde(d.kalan) }));
  const hareket: PayHareketi = {
    sahip, miktar: binde(h.miktar), kaynak, hedef, onayliEksi: h.onayliEksi, ...(h.payBagla === true ? { bagla: true } : {}), ...(h.payKendi === undefined ? {} : { kendi: h.payKendi }),
  };
  await payDevret(db, { acilisId, malzemeId, hareketId, kisiId: h.kisiId, statuler }, yerler, ilk, [sahip, h.payKendi ?? null, ...eskiler.flatMap((e) => [e.eski, e.yeni])],
    (paylar, aile) => payDevirleri(hareket, paylar, aile, eskiler));
}

// Hareket yazmadan sahibi değiştiren komutlar. Kaydı kapalı malzemede ve hâli yazılmayan stokta iş yapmaz.
interface PayKomutu { malzemeId: number; statuId: number; kisiId: number }
type PayKurali = (paylar: readonly Pay[], aile: PayAilesi) => PayDevri[];
async function komuttanDevret(
  db: Db, k: PayKomutu, kilitli: readonly PayYeri[], emirler: readonly (number | null)[], kural: PayKurali,
): Promise<void> {
  const durum = await sorgular.payDurumu(db, { malzemeId: k.malzemeId, statuler: [k.statuId], uretimEmriId: null, partiId: null, geriAlinanId: null, hedef: null });
  if (durum !== null) await payDevret(db, { acilisId: durum.acilisId, malzemeId: k.malzemeId, hareketId: null, kisiId: k.kisiId, statuler: [k.statuId] }, kilitli, paylari(durum.paylar), emirler, kural);
}
// Hatalı parçanın kolu parçayı önce ayrıldığı yerden alır: reddedilmiş ya da karar bekleyen, sonra kolun ilk istasyonundaki.
async function kolunSirasi(db: Db, hedefId: number, hatali: boolean): Promise<{ kapaliKaliteOnce: boolean; onceKonum: number | null }> {
  const ilk = (await uretimEmriOzeti(db, hedefId))?.siradakiIsEmriId ?? null;
  const istasyonId = ilk === null ? null : (await isEmriOzeti(db, ilk))?.istasyonId ?? null;
  return {
    kapaliKaliteOnce: hatali || (await emirSoylari(db, [hedefId])).some((x) => x.ayrildiklari.length > 0),
    onceKonum: istasyonId === null ? null : await istasyonKonumu(db, istasyonId),
  };
}
export async function isPayiniDevret(
  db: Db, d: { malzemeId: number; statuId: number | null; kaynakId: number; hedefId: number | null; miktar: bigint; neden: PayNedeni; kisiId: number },
): Promise<void> {
  const { statuId, kaynakId, hedefId } = d;
  if (statuId === null || d.miktar <= 0n || kaynakId === hedefId) return;
  const duran = await sorgular.isinAcikPayYeri(db, d.malzemeId, statuId, kaynakId);
  if (duran === 0) return;
  // Tek yerde duran parçada sıra aranmaz.
  const sira = hedefId === null || duran === 1 ? { kapaliKaliteOnce: false, onceKonum: null } : await kolunSirasi(db, hedefId, d.neden === 'hatali');
  await komuttanDevret(db, { malzemeId: d.malzemeId, statuId, kisiId: d.kisiId }, [], [], (paylar) => isinPayiniDevret(paylar, { kaynak: kaynakId, hedef: hedefId, miktar: d.miktar, neden: d.neden, ...sira }));
}
export async function bostakiPayiAyir(db: Db, d: PayKomutu & { uretimEmriId: number; miktar: bigint }): Promise<void> {
  const yerler = await sorgular.ayrilabilenYerler(db, d.malzemeId, d.statuId);
  await komuttanDevret(db, d, [], [d.uretimEmriId], (paylar, aile) => ayirmaDevirleri(paylar, aile, yerler, d.uretimEmriId, d.miktar));
}
// Çağıran satırın bakiyesini kilitlemiştir.
export const artanPayiniDevret = (db: Db, d: { yer: PayYeri & { malzemeId: number }; eski: number; yeni: number; miktar: bigint; kisiId: number }): Promise<void> =>
  komuttanDevret(db, { malzemeId: d.yer.malzemeId, statuId: d.yer.statuId, kisiId: d.kisiId }, [d.yer], [d.eski, d.yeni], (paylar, aile) => artanDevirleri(paylar, aile, d));
// Kapanan işin artanı aynı satırdaki aile eksisini kapatır; işin durumu yazılmış olmalıdır. Bitiş geri alınınca o eksiler yeniden açılır.
export async function isKapanincaPay(db: Db, uretimEmriId: number, kisiId: number): Promise<void> {
  for (const h of await sorgular.isinPayHalleri(db, uretimEmriId)) {
    await komuttanDevret(db, { ...h, kisiId }, [], [uretimEmriId], (paylar, aile) => (aile.kapali(uretimEmriId) ? kapanisDevirleri(uretimEmriId, paylar, aile) : []));
  }
}
export async function bitisGeriAlinincaPay(db: Db, uretimEmriId: number, kisiId: number): Promise<void> {
  const eskiler = await sorgular.kapanistaKapananlar(db, uretimEmriId);
  for (const no of new Set(eskiler.map((d) => `${String(d.malzemeId)}:${String(d.yer.statuId)}`))) {
    const devirler = eskiler.filter((d) => `${String(d.malzemeId)}:${String(d.yer.statuId)}` === no);
    const { malzemeId, yer: { statuId } } = devirler[0]!;
    await komuttanDevret(db, { malzemeId, statuId, kisiId }, [], [], (paylar) => kapanisGeriDevirleri(paylar, devirler.map((d) => ({ ...d, kalan: binde(d.kalan) }))));
  }
}
