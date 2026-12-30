import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { ArtanOnayiIsteGovdesi, IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { emirlerinBaskiRevizyonlari, emirlerinParcaRevizyonlari, uretimEmriOzetleri, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { artanDevirEngeli, artanYeriEngeli, CIZIMSIZ, type DevirIsi, type VerilecekHal } from '../artan-kurallar.ts';
import { bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { beklenenHaller, type BeklenenHaller, haldeAyniNumara } from './beklenen-hal.ts';
import { dokumunEksileri, type ArtanDokumleri } from './artan-defteri.ts';
import { verilecekArtanlariOku } from './artan-kapisi.ts';
import { istasyonEksileri } from './lotsuz-eksi.ts';
import { komuttaIsMalzemeleri } from './uretim.ts';

const TUR = 'stok.artan-onayi-istendi';

// İşin kendi adına açılmış numarasız kartı başka işe geçemez: lot bağlama yalnız numaralı lotu taşır.
export const satirEngeli = (x: { konumTuru: string; partiEmriId: number | null; uretimLotuId: number | null; hatalili?: true }): string | null =>
  artanYeriEngeli(x.konumTuru) ?? (x.hatalili ? 'Lotta hatalı parça var; önce kaliteye teslim edilsin.' : null) ?? (x.partiEmriId !== null && x.uretimLotuId === null ? 'Parça, eski işin numarasız malzeme kartında; başka işe verilemez.' : null);

export async function devirIsleri(db: Db, emirler: readonly number[]): Promise<Map<number, DevirIsi>> {
  const ozetler = await uretimEmriOzetleri(db, emirler);
  const secilen = await emirlerinParcaRevizyonlari(db, emirler);
  const baskidaki = await emirlerinBaskiRevizyonlari(db, emirler);
  return new Map([...ozetler].map(([id, e]) => [id, {
    emirNo: e.emirNo, acik: (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum), ustKayit: e.ustKayit, malzemeNo: e.malzemeNo, rotaRevizyonuId: e.kaynakRotaRevizyonId,
    revizyon: secilen.get(id)?.kod ?? (secilen.get(id) == null && baskidaki.get(id) == null ? CIZIMSIZ : null),
  }]));
}

// İşlerin beklediği parçayı bitmiş işlerden artanın ne kadarı karşılayabilir: yalnız Planlama'nın o işe verebileceği satırlar sayılır.
export interface ArtanBeklentisi { uretimEmriId: number; malzemeId: number; statuId: number }
// Numaralı üretim lotunun satırında lotun kendi revizyonu ve operasyonun numarası da aranır.
export const lotHali = (s: { partiEmriId: number | null; lotRevizyonu: number | null } | null, ayni: () => boolean): Pick<VerilecekHal, 'lot'> =>
  (s === null || s.partiEmriId === null ? {} : { lot: { revizyon: s.lotRevizyonu, ayniNumara: ayni() } });
async function verilebilenler(db: Db, istenen: readonly ArtanBeklentisi[], bekliyor: (x: ArtanBeklentisi) => boolean, okunan?: ArtanDokumleri): Promise<{ adetler: bigint[]; dokum: ArtanDokumleri }> {
  if (istenen.length === 0) return { adetler: [], dokum: new Map() };
  const { satirlar: hepsi, dokum } = await verilecekArtanlariOku(db, [...new Set(istenen.map((x) => x.malzemeId))], okunan);
  const satirlar = hepsi.filter((s) => s.artanlar.length > 0 && satirEngeli(s) === null);
  if (satirlar.length === 0) return { adetler: istenen.map(() => 0n), dokum };
  const isler = await devirIsleri(db, [...new Set([...satirlar.flatMap((s) => s.artanlar.map((a) => a.emirId)), ...istenen.map((x) => x.uretimEmriId)])]);
  const lotlular = satirlar.filter((s) => s.partiEmriId !== null && s.lotRevizyonu !== null);
  const lotAlan = istenen.filter((x) => lotlular.some((s) => s.malzemeId === x.malzemeId && s.statuId === x.statuId));
  const haller: ReadonlyMap<number, BeklenenHaller> = lotAlan.length === 0 ? new Map() : await beklenenHaller(db, [...new Set([...lotAlan.map((x) => x.uretimEmriId), ...lotlular.flatMap((s) => s.artanlar.map((a) => a.emirId))])]);
  const adetler = istenen.map((x) => satirlar.filter((s) => s.malzemeId === x.malzemeId && s.statuId === x.statuId)
    .flatMap((s) => s.artanlar.filter((a) => {
      const [eski, yeni] = [isler.get(a.emirId), isler.get(x.uretimEmriId)];
      return a.emirId !== x.uretimEmriId && eski !== undefined && yeni !== undefined && artanDevirEngeli(eski, yeni, { bekliyor: bekliyor(x), ...lotHali(s, () => haldeAyniNumara(haller, a.emirId, x.uretimEmriId, x.statuId)) }) === null;
    })).reduce((t, a) => t + a.miktar, 0n));
  return { adetler, dokum };
}
type ArtanBilgisi = NonNullable<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['artan']>;
// bekleniyor: işin istasyondaki parçası bütün adedine yetmiyor. Hepsini saymış ama eksiye düşmüş iş de parça bekler. dokum: istenen malzemelerinki.
export async function bekleyenArtanlar(db: Db, istenen: readonly (ArtanBeklentisi & { bekleniyor: boolean })[], dokum: ArtanDokumleri): Promise<(ArtanBilgisi | null)[]> {
  // İstenen hâl, işin bugün beklediği parçanınkidir.
  const { adetler: verilebilen } = await verilebilenler(db, istenen, () => true, dokum);
  if (verilebilen.every((m) => m === 0n)) return istenen.map(() => null);
  const sayanlar = istenen.filter((x, n) => !x.bekleniyor && verilebilen[n] !== 0n);
  const eksiler = await istasyonEksileri(db, [...new Set(sayanlar.map((x) => x.uretimEmriId))]);
  const defterde = dokumunEksileri(dokum);
  const olan = istenen.map((x, n) => (x.bekleniyor || defterde(x) > 0n || eksiler.some((e) => e.uretimEmriId === x.uretimEmriId && e.malzemeId === x.malzemeId && e.statuId === x.statuId) ? verilebilen[n]! : 0n));
  const istekler = await sorgular.emirlerinAcikArtanIstekleri(db, [...new Set(istenen.map((x) => x.uretimEmriId))]);
  return istenen.map((x, n) => (olan[n]! === 0n ? null : {
    miktar: bindenMetin(olan[n]!), statuId: x.statuId,
    bildirildi: istekler.find((i) => i.uretimEmriId === x.uretimEmriId && i.malzemeId === x.malzemeId && i.statuId === x.statuId)?.zaman ?? null,
  }));
}

// Operatör, eksik parçası için Planlama'dan onay ister. Açık istek varken ikincisi yeni bildirim göndermez.
export async function artanOnayiIste(db: Db, k: Kullanici, g: ArtanOnayiIsteGovdesi): Promise<IsMalzemeleriCevabi> {
  const istasyonId = Number(g.istasyonId), uretimEmriId = Number(g.uretimEmriId), malzemeId = Number(g.malzemeId);
  await ustleriyleStoktanOnceKilitle(db, [uretimEmriId]);
  await sorgular.rezerveKilidi(db, malzemeId);
  const liste = await komuttaIsMalzemeleri(db, k, istasyonId);
  const is = liste.isler.find((x) => x.uretimEmriId === uretimEmriId && x.opNo === g.opNo);
  const m = is?.malzemeler.find((x) => x.malzemeId === malzemeId && x.tasinan);
  if (is === undefined || m === undefined) throw dogrulama('Bu istasyonda bu işin beklediği böyle bir parça yok.', 'malzemeId');
  if (m.artan === undefined) throw cakisma('Bitmiş işten artan parça kalmamış ya da işin parçası tamamlanmış; listeyi yenileyin.');
  const id = await sorgular.artanIstegiAc(db, { uretimEmriId, malzemeId, statuId: m.artan.statuId, kisiId: k.id });
  if (id === null) return liste;
  await bildirimGonder(db, {
    tur: TUR, kayitNo: is.emirNo, baslik: `${is.emirNo}: artan parça için onay istendi`, metin: `OP ${String(is.opNo)} parça bekliyor; bitmiş işten artan ${m.artan.miktar} parça var`,
    yol: '/stok/malzemeler?gorunum=sahipsiz', kaynakKimlik: String(id), haric: k.id,
  });
  return komuttaIsMalzemeleri(db, k, istasyonId);
}

async function kapat(db: Db, istekler: readonly sorgular.ArtanIstegiHam[]): Promise<void> {
  if (istekler.length === 0) return;
  await sorgular.artanIstegiKapat(db, istekler.map((x) => x.id));
  for (const x of istekler) await bildirimKapat(db, { tur: TUR, kaynakKimlik: String(x.id) });
}
// Parça bir işe verilince: o işin isteği ve artık verilecek parçası kalmayan öteki işlerin isteği kapanır.
export const artanIstekleriniUzlastir = async (db: Db, malzemeler: readonly number[], verilenIs: number): Promise<void> =>
  karsiliksizlariKapat(db, await sorgular.malzemelerinAcikArtanIstekleri(db, malzemeler), verilenIs);
// Rotası uygulanan işin beklediği hâl değişmiş olabilir; karşılığı duran istek açık kalır.
export const rotasiUygulananIsinIstekleri = async (db: Db, uretimEmriId: number): Promise<void> =>
  karsiliksizlariKapat(db, await sorgular.emirlerinAcikArtanIstekleri(db, [uretimEmriId]), null);
async function karsiliksizlariKapat(db: Db, acik: readonly sorgular.ArtanIstegiHam[], verilenIs: number | null): Promise<void> {
  if (acik.length === 0) return;
  const haller = await beklenenHaller(db, acik.map((x) => x.uretimEmriId));
  const { adetler: kalan } = await verilebilenler(db, acik, (x) => haller.get(x.uretimEmriId)!.has(x.statuId));
  await kapat(db, acik.filter((x, n) => x.uretimEmriId === verilenIs || kalan[n] === 0n));
}
export const isinArtanIstekleriniKapat = async (db: Db, uretimEmriId: number): Promise<void> => kapat(db, await sorgular.emirlerinAcikArtanIstekleri(db, [uretimEmriId]));
