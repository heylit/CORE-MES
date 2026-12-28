import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kapananAileler } from '../../uretim-emirleri/disari.ts';
import { durandanArtan, type ArtanPayi } from '../artan-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { artanDokumuOku, dokumunDefteri, type ArtanDokumleri } from './artan-defteri.ts';
import { hatalisiDusulmus } from './hatali-koruma.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { kaynakPaylari, gizliSatirlarinAcikPayi } from './rezerv-emri.ts';

// 4985: bitmiş işten artan parçalar, durdukları satırla: miktarları yolda olmayan ve hiçbir açık işe ayrılmamış kadardır.
// hatalili: bütün verilen üretim lotunda kaliteye teslim edilecek parça var; artanı onsuz sayılır.
export interface ArtanSatiri extends sorgular.ArtanSatirHam { artanlar: ArtanPayi[]; hatalili?: true }
export async function artanSatirlari(db: Db, malzemeler: readonly number[] | null): Promise<PayliArtanSatiri[]> {
  const satirlar = await sorgular.halliSatirlar(db, malzemeler);
  return satirlar.length === 0 ? [] : artanlariyla(db, satirlar, await artanDokumuOku(db, satirlar.map((x) => x.malzemeId)));
}
// acikPaylar: satırda açık işlerin payı; artanla birlikte korunur (5077).
interface PayliArtanSatiri extends ArtanSatiri { acikPaylar: ArtanPayi[] }
async function artanlariyla(db: Db, satirlar: readonly sorgular.ArtanSatirHam[], dokum: ArtanDokumleri): Promise<PayliArtanSatiri[]> {
  if (satirlar.length === 0) return [];
  const defter = dokumunDefteri(dokum);
  const lotlular = [...new Set(satirlar.flatMap((x) => x.partiEmriId ?? []))];
  const kapali = new Set(await kapananAileler(db, lotlular));
  const pay = await kaynakPaylari(db, satirlar.filter((x) => x.partiEmriId === null), defter);
  return satirlar.map((x) => {
    if (x.partiEmriId !== null) return { ...x, artanlar: kapali.has(x.partiEmriId) ? [{ emirId: x.partiEmriId, miktar: binde(x.serbest) }] : [], acikPaylar: [] };
    const bitenler = new Set(defter(x).map((a) => a.emirId));
    const paylar = pay(x);
    const ayrilmamis = paylar.filter((p) => p.uretimEmriId === null || bitenler.has(p.uretimEmriId)).reduce((t, p) => t + p.miktar, 0n);
    const acikPaylar = paylar.flatMap((p) => (p.uretimEmriId === null || bitenler.has(p.uretimEmriId) ? [] : [{ emirId: p.uretimEmriId, miktar: p.miktar }]));
    return { ...x, artanlar: durandanArtan(ayrilmamis, defter(x)), acikPaylar };
  });
}

// Onaysız sayan işin eksisi lotsuz satırda artanla toplanır ve onu bakiyeden siler; parça yine oradadır. Listeleme, verme, geri alma ve operatöre
// yazılan not onu da görür. Malzeme ihtiyacı, ayırma ve taşıma sınırı artanSatirlari'nı okur: gizli parça eksisi olan işin sayımını karşılar,
// orada da sayılsa aynı parça iki kez arz olurdu.
export const verilecekArtanlar = async (db: Db, malzemeler: readonly number[] | null): Promise<ArtanSatiri[]> => (await verilecekArtanlariOku(db, malzemeler)).satirlar;
export async function verilecekArtanlariOku(db: Db, malzemeler: readonly number[] | null, okunan?: ArtanDokumleri): Promise<{ satirlar: ArtanSatiri[]; dokum: ArtanDokumleri }> {
  const ham = await sorgular.halliSatirlar(db, malzemeler);
  const dokum = okunan ?? await artanDokumuOku(db, malzemeler ?? [...ham.map((x) => x.malzemeId), ...await sorgular.halliEksiliMalzemeler(db)]);
  const satirlar = await lotHatalisiz(db, await artanlariyla(db, ham, dokum));
  const gizliler = [...dokum.values()].map((d) => ({ ...d, eksi: d.eksiler.reduce((t, e) => t + e.miktar, 0n) })).filter((d) => d.eksi > 0n && d.yer.partiId === null && d.yer.kaliteDurumu === 'serbest');
  if (gizliler.length === 0) return { satirlar, dokum };
  const yerNo = (y: { malzemeId: number; konumId: number; statuId: number }): string => [y.malzemeId, y.konumId, y.statuId].join(':');
  const gizli = new Set(gizliler.map((d) => yerNo(d.yer)));
  const gizliMi = (s: sorgular.ArtanSatirHam): boolean => s.partiId === null && s.kaliteDurumu === 'serbest' && gizli.has(yerNo(s));
  const ilgili = [...new Set(gizliler.map((d) => d.yer.malzemeId))];
  const acilan = (await sorgular.halliSatirlar(db, ilgili, gizliler.map((d) => ({ ...d.yer, miktar: bindenMetin(d.eksi) })))).filter(gizliMi);
  // Pay yalnız artanı olan satırda sınırdır; malzeme başına okunur.
  const artanlilar = gizliler.filter((d) => d.paylar.length > 0);
  const defter = dokumunDefteri(dokum);
  const acikPay = await gizliSatirlarinAcikPayi(db, [...new Set(artanlilar.map((d) => d.yer.malzemeId))], artanlilar.map((d) => ({ ...d.yer, ortulen: d.eksi })), defter);
  return { satirlar: [...satirlar.filter((s) => !gizliMi(s)), ...acilan.map((s): ArtanSatiri => ({ ...s, artanlar: durandanArtan(binde(s.serbest) - acikPay(s), defter(s)) }))], dokum };
}
// Yalnız üretim lotunun satırında hatalı payı olabilir; lotun artanı tek paydır.
async function lotHatalisiz(db: Db, satirlar: readonly ArtanSatiri[]): Promise<ArtanSatiri[]> {
  const lotlu = (x: ArtanSatiri): boolean => x.uretimLotuId !== null && x.partiEmriId !== null && x.artanlar.length > 0;
  const dusulmus = await hatalisiDusulmus(db, satirlar.map((x) => ({ ...x, kaliteDurumu: x.kaliteDurumu as KaliteDurumu, miktar: lotlu(x) ? x.serbest : '0', uretimEmriId: x.partiEmriId })));
  return satirlar.map((x, n) => {
    const d = dusulmus[n]!;
    return d.hatali.length === 0 ? x : { ...x, artanlar: binde(d.miktar) > 0n ? x.artanlar.map((a) => ({ ...a, miktar: binde(d.miktar) })) : [], hatalili: true };
  });
}

export const artanIletisi = (emirNo: string | null): string => `Bu parça bitmiş ${emirNo ?? ''} işinden arttı; Planlama onayı gerekir.`.replace('  ', ' ');
const topla = (l: readonly ArtanPayi[], uretimEmriId: number): bigint => l.reduce((t, a) => (a.emirId === uretimEmriId ? t : t + a.miktar), 0n);
// Artanın durduğu satırda öteki açık işlerin payı da başkasınındır: yalnız artan düşülseydi iş, onların payı kadar artanı onaysız alırdı (5077).
const baskasinin = (s: PayliArtanSatiri, uretimEmriId: number): bigint => {
  const artan = topla(s.artanlar, uretimEmriId);
  return artan === 0n ? 0n : artan + topla(s.acikPaylar, uretimEmriId);
};
// Başka işin adıyla yola çıkan ya da taşınan parça, satırda bitmiş işten artanın ve öteki açık işlerin payının dışında kalanı aşamaz. Malzeme
// ayrılan kilidi altında çağrılır.
export async function artaniAsmasin(
  db: Db, x: { malzemeId: number; statuId: number; konumId: number; partiId: number | null; kaliteDurumu: string }, uretimEmriId: number, miktar: bigint,
): Promise<void> {
  const burada = (s: sorgular.ArtanSatirHam): boolean => s.statuId === x.statuId && s.konumId === x.konumId && s.partiId === x.partiId && s.kaliteDurumu === x.kaliteDurumu;
  const satirlar = await sorgular.halliSatirlar(db, [x.malzemeId]);
  const ham = satirlar.find(burada);
  if (ham === undefined) return;
  const dokum = await artanDokumuOku(db, [x.malzemeId]);
  if (ham.partiEmriId === null) {
    // Gerçek artan defterdekinden, öteki işlerin serbest satırdaki payı ayrılanlarıyla eksilerinden çok olamaz: çoğu gönderim payları kurmadan burada geçer.
    const defterde = topla(dokumunDefteri(dokum)(ham), uretimEmriId);
    if (defterde === 0n) return;
    if (x.kaliteDurumu === 'serbest' && binde(ham.serbest) - defterde >= miktar) {
      const ayrilan = (await sorgular.rezerveler(db, [x.malzemeId])).reduce((t, r) => (r.statuId === x.statuId && r.uretimEmriId !== uretimEmriId ? t + binde(r.miktar) : t), 0n);
      // Defter yalnız onaylı eksiyi bilir; pay, işin satırdaki netinden gelen eskisini de sayar.
      const eksi = (await lotsuzEksiler(db, [x.malzemeId])).filter((s) => s.statuId === x.statuId)
        .reduce((t, s) => t + topla([...s.eksiler].map(([emirId, m]) => ({ emirId, miktar: m })), uretimEmriId), 0n);
      if (binde(ham.serbest) - defterde - ayrilan - eksi >= miktar) return;
    }
  }
  const satir = (await artanlariyla(db, satirlar, dokum)).find(burada);
  const artan = satir?.artanlar.find((a) => a.emirId !== uretimEmriId);
  if (satir === undefined || artan === undefined || binde(satir.serbest) - baskasinin(satir, uretimEmriId) >= miktar) return;
  throw dogrulama(artanIletisi(emirNoDe(await emirNoHaritasi(db, [artan.emirId]), artan.emirId)), 'miktar');
}
// Satırda başka bitmiş işlerin artanı, varsa öteki açık işlerin payıyla. Hâlsiz malzemenin artanı yoktur.
export async function baskasininArtani(
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number,
): Promise<(x: { konumId: number; partiId: number | null; kaliteDurumu: string }) => bigint> {
  const satirlar = statuId === null ? [] : (await artanSatirlari(db, [malzemeId])).filter((s) => s.statuId === statuId);
  return (x) => satirlar.filter((s) => s.konumId === x.konumId && s.partiId === x.partiId && s.kaliteDurumu === x.kaliteDurumu)
    .reduce((t, s) => t + baskasinin(s, uretimEmriId), 0n);
}
// "Emre ayır" yer seçmez: artan parça ayrılmaz, Sahipsiz statülü listesinden verilir.
// ayrilabilen: hiçbir açık işe ayrılmamış miktar, istenene kadar.
export async function artandanAyrilmasin(db: Db, malzemeId: number, statuId: number, miktar: bigint, ayrilabilen: (istenen: bigint) => Promise<bigint>): Promise<void> {
  const artan = (await artanSatirlari(db, [malzemeId])).filter((s) => s.statuId === statuId).flatMap((s) => s.artanlar).reduce((t, a) => t + a.miktar, 0n);
  if (artan === 0n) return;
  const bos = await ayrilabilen(miktar + artan);
  if (bos - artan >= miktar) return;
  const kalan = bos > artan ? bos - artan : 0n;
  throw dogrulama(`Bu operasyonda bitmiş işten artan ${bindenMetin(artan)} parça var; Planlama "Başka işe ver" ile verir. Ayrılabilen: ${bindenMetin(kalan)}.`, 'miktar');
}
// Parçası eksik kalan işin operatörüne: istasyonda bitmiş işten artan parça duruyorsa onu söyler; durmuyorsa boş metin.
export async function buradakiArtanNotu(db: Db, y: { malzemeId: number; statuId: number | null; konumId: number }, uretimEmriId: number): Promise<string> {
  if (y.statuId === null) return '';
  const artan = (await verilecekArtanlar(db, [y.malzemeId])).filter((s) => s.statuId === y.statuId && s.konumId === y.konumId)
    .flatMap((s) => s.artanlar).filter((a) => a.emirId !== uretimEmriId).reduce((t, a) => t + a.miktar, 0n);
  return artan === 0n ? '' : ` Burada bitmiş işten artan ${bindenMetin(artan)} parça var; kullanmak için Planlama onayı gerekir.`;
}
