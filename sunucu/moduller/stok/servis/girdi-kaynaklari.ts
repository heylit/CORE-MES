import type { Db } from '#cekirdek/db.ts';
import { besleyenIsler } from '../../uretim-emirleri/disari.ts';
import { kullanilabilirMi } from '../alis-sirasi-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi } from './kol-emri.ts';

// 5551: girdi adayı okumalarının tek yeri. İşi besleyen alt işin serbest ürünü de adaydır; başka işin partisi değildir.
type Besleyen = Awaited<ReturnType<typeof besleyenIsler>>[number];
const urunuOlanlar = (l: readonly Besleyen[], emirler: readonly number[], malzemeId: number): number[] =>
  [...new Set(l.filter((x) => x.malzemeId === malzemeId && emirler.includes(x.emirId)).map((x) => x.id))];

// İşi (ve ailesini) bu malzemeyle besleyen alt işler.
export const altIsleri = async (db: Db, emirler: readonly number[], malzemeId: number): Promise<number[]> => urunuOlanlar(await besleyenIsler(db, emirler), emirler, malzemeId);
export async function uretimGirdiKaynaklari(
  db: Db, malzemeId: number, statuId: number | null, istasyonKonumId: number, uretimEmriId: number | null, digerIstasyonlar = false, tumKalite = false, kollar: readonly number[] = [],
): ReturnType<typeof sorgular.uretimGirdiKaynaklari> {
  const emirler = uretimEmriId === null ? [] : [uretimEmriId, ...kollar];
  const satirlar = await reddedilensiz(db, malzemeId, statuId, await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, istasyonKonumId, uretimEmriId, digerIstasyonlar, tumKalite, kollar, urunuOlanlar(await besleyenIsler(db, emirler), emirler, malzemeId)));
  return uretimEmriId === null || statuId === null ? satirlar : ustununLotundakiler(db, satirlar, { malzemeId, statuId, konumId: istasyonKonumId, uretimEmriId, kollar, tumKalite });
}
type Kaynak = Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>[number];
const anahtar = (x: { partiId: number | null; kaliteDurumu: string }): string => `${String(x.partiId)}|${x.kaliteDurumu}`;
type Yer = { malzemeId: number; statuId: number | null; konumId: number };
type Gecis = { sahip: number; eski: string; yeni: string; miktar: bigint };
interface IzlenenNet { emirler: readonly number[]; netler: Map<string, bigint>; gecisler: Gecis[] }
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const ekle = (m: Map<string, bigint>, k: string, x: bigint): unknown => m.set(k, (m.get(k) ?? 0n) + x);
// İşin saydığı parça üst işin lotunda dururken üst işin adıyla satır değiştirir: hatalı ayırmada yeni partiye, lotun kararıyla öteki kaliteye (5795).
// Eski satırda yeri kalmayan, geçen kadarıyla yeni satırda aranır. Sağlamken sayılan parça yeni partide aranmaz: onun eksisini ilerleyen parça
// kapatır ve kolun lotuna geçirir; kararla kullanılabilir olan aranır.
async function gecenleriIzle(db: Db, y: Yer, emirler: readonly number[], ustler: readonly number[]): Promise<IzlenenNet> {
  // Geçen parçadan alınan, yeni satırda eksi net olarak durur.
  const netler = new Map((await sorgular.emrinKonumdakiNeti(db, emirler, [], y.konumId, y.malzemeId, y.statuId, true)).map((n) => [anahtar(n), binde(n.miktar)]));
  const izlenen = new Map<string, bigint>(), gecisler: Gecis[] = [];
  const gecir = (d: Gecis): void => { ekle(netler, d.eski, -d.miktar); ekle(netler, d.yeni, d.miktar); gecisler.push(d); };
  const satirlar = (ustler.length === 0 ? [] : await sorgular.lotunaGecenler(db, { ...y, emirler, ustler }))
    .map((d) => ({ ...d, eski: anahtar({ partiId: d.eskiPartiId, kaliteDurumu: d.eskiKalite }), yeni: anahtar(d), artan: binde(d.miktar) }));
  const siniri = (d: (typeof satirlar)[number]): bigint => (d.partiId === d.eskiPartiId || !kullanilabilirMi(d.kaliteDurumu) ? d.artan : enAz(izlenen.get(d.eski) ?? 0n, d.artan));
  for (const d of satirlar) {
    const miktar = enAz(binde(d.onceki) + (izlenen.get(d.eski) ?? 0n) - binde(d.kalan), siniri(d));
    if (miktar <= 0n) continue;
    ekle(izlenen, d.eski, -miktar); ekle(izlenen, d.yeni, miktar);
    d.artan -= miktar;
    gecir({ ...d, miktar });
  }
  // Geçişte üst işinki sanılan pay: üst iş sonra eski satırdakini aldıysa geçen kolundur.
  for (const d of satirlar) {
    const miktar = enAz((netler.get(d.eski) ?? 0n) - binde(d.duran), siniri(d));
    if (miktar > 0n) gecir({ ...d, miktar });
  }
  return { emirler, netler, gecisler };
}
// Emirlerin konumdaki neti, parti ve kalite başına. aile: emrinKonumdakiNeti'ndeki gibi, aynı bölünmenin öteki işleri.
export async function kolunKonumdakiNeti(
  db: Db, g: Yer & { emirler: readonly number[]; aile: readonly { emirId: number; birimId: number }[]; ustler: readonly number[] },
): Promise<Map<string, bigint>> {
  const otekiler = g.aile.filter((a) => !g.emirler.includes(a.emirId)), lotlari = [...g.ustler, ...(otekiler.length === 0 ? [] : g.emirler)];
  if (lotlari.length === 0 || (await sorgular.lotunaGecenler(db, { ...g, emirler: [], ustler: lotlari })).length === 0) {
    return new Map((await sorgular.emrinKonumdakiNeti(db, g.emirler, g.aile, g.konumId, g.malzemeId, g.statuId)).map((n) => [anahtar(n), binde(n.miktar)]));
  }
  const isler = [await gecenleriIzle(db, g, g.emirler, g.ustler)], soy = await emirAilesi(db, otekiler.map((a) => a.emirId));
  for (const birim of new Set(otekiler.map((a) => a.birimId))) {
    const emirler = otekiler.filter((a) => a.birimId === birim).map((a) => a.emirId);
    isler.push(await gecenleriIzle(db, g, emirler, [...new Set(emirler.flatMap((e) => soy.ustleri(e)))].filter((e) => !emirler.includes(e))));
  }
  // Başkasının parçasının geçişi adı yazılan işin netinden çıkar; öteki işin kendi bıraktığından fazla aldığı düşülür.
  const duzgun = isler.map((is) => {
    const netler = new Map(is.netler);
    for (const x of isler) for (const d of x === is ? [] : x.gecisler.filter((k) => is.emirler.includes(k.sahip))) { ekle(netler, d.eski, d.miktar); ekle(netler, d.yeni, -d.miktar); }
    return netler;
  });
  const [sonuc, ...kalanlar] = duzgun as [Map<string, bigint>, ...Map<string, bigint>[]];
  for (const n of kalanlar) for (const [k, m] of n) if (m < 0n) ekle(sonuc, k, m);
  return new Map([...sonuc].filter(([, m]) => m > 0n));
}
// 5795: üst işin lotunda farklı kalitede parça duruyorsa, kolların saydığı üst işe açılmaz; yoksa üst iş kolun sağlam parçasını, kol da onun kırmızısını sayar.
// Hepsi aynı kalitedeyse kimin aldığı fark etmez, bakılmaz.
async function altlarinkiniDus(db: Db, satirlar: Kaynak[], g: Yer & { uretimEmriId: number }, kendi: readonly number[], soy: Awaited<ReturnType<typeof emirAilesi>>): Promise<Kaynak[]> {
  const kendininki = (x: Kaynak): boolean => x.konumId === g.konumId && x.partiEmriId !== null && kendi.includes(x.partiEmriId);
  if (new Set(satirlar.filter(kendininki).map((x) => x.kaliteDurumu)).size < 2) return satirlar;
  const altlarinki = new Map<string, bigint>();
  const altlar = soy.uyeler.filter((e) => !kendi.includes(e) && soy.ustleri(e).includes(g.uretimEmriId));
  // İşe katılmış kol, başka kolda ayrılan hatalı parçadan gelmiş olabilir: aldığı o kolun bıraktığındandır.
  for (const alt of [...altlar, ...kendi.filter((e) => soy.ustleri(e).some((u) => altlar.includes(u)))]) {
    for (const [k, m] of (await gecenleriIzle(db, g, [alt], soy.ustleri(alt))).netler) if (m < 0n || altlar.includes(alt)) ekle(altlarinki, k, m);
  }
  return satirlar.flatMap((x) => {
    const onlarin = kendininki(x) ? altlarinki.get(anahtar(x)) ?? 0n : 0n, kalan = binde(x.serbest) - onlarin;
    return onlarin <= 0n ? [x] : kalan > 0n ? [{ ...x, serbest: bindenMetin(kalan) }] : [];
  });
}
// 5772: bölünen işin parçası üst işin lotunda kalmış olabilir. Kol onu saydıysa parça o istasyonda kolundur, saydığı kadar; lotu üstün diye görülmezse sonraki
// operasyon eksiden sayar ve kırmızı parça serbest ilerler. Kolun kendi lotu üstünkünden öncedir.
async function ustununLotundakiler(
  db: Db, satirlar: Kaynak[], g: { malzemeId: number; statuId: number; konumId: number; uretimEmriId: number; kollar: readonly number[]; tumKalite: boolean },
): Promise<Kaynak[]> {
  const soy = await emirAilesi(db, [g.uretimEmriId]), ustler = soy.ustleri(g.uretimEmriId);
  const kendi = [g.uretimEmriId, ...g.kollar].filter((e) => !ustler.includes(e));
  satirlar = await altlarinkiniDus(db, satirlar, g, kendi, soy);
  if (ustler.length === 0) return satirlar;
  const netler = await kolunKonumdakiNeti(db, { ...g, emirler: kendi, aile: [], ustler });
  const gorulen = new Set(satirlar.flatMap((x) => (x.konumId === g.konumId ? [anahtar(x)] : [])));
  const ustunSatirlari = await sorgular.kartPartiKaynaklari(db, g.malzemeId, g.statuId, g.konumId, [...netler.keys()].flatMap((a) => (a.startsWith('null|') ? [] : [Number(a.split('|')[0])])));
  const eklenen = (await reddedilensiz(db, g.malzemeId, g.statuId, ustunSatirlari))
    .flatMap((x): Kaynak[] => {
      const net = netler.get(anahtar(x)), duran = binde(x.serbest);
      if (net === undefined || duran <= 0n || gorulen.has(anahtar(x)) || x.partiEmriId === null || !ustler.includes(x.partiEmriId) || (!g.tumKalite && x.kaliteDurumu !== 'serbest')) return [];
      return [{ ...x, serbest: bindenMetin(net < duran ? net : duran) }];
    });
  const ustun = (x: Kaynak): boolean => x.konumId === g.konumId && x.partiEmriId !== null && ustler.includes(x.partiEmriId);
  return [...satirlar.filter((x) => !ustun(x)), ...eklenen, ...satirlar.filter(ustun)];
}
// 5717: hatalı ayrılıp reddedilen parça hiçbir işin sayımının ve hurdasının girdisi olmaz; aynı satırda uygunsuzluktan kırmızı duran olur.
export async function reddedilensiz<T extends { konumId: number; partiId: number | null; kaliteDurumu: string; serbest: string }>(db: Db, malzemeId: number, statuId: number | null, satirlar: T[]): Promise<T[]> {
  const konumlar = [...new Set(satirlar.filter((k) => k.kaliteDurumu === 'red').map((k) => k.konumId))];
  if (konumlar.length === 0) return satirlar;
  const duran = await sorgular.ayrilanReddiDuran(db, malzemeId, statuId, konumlar);
  return satirlar.flatMap((k) => {
    const red = k.kaliteDurumu === 'red' ? binde(duran.find((d) => d.konumId === k.konumId && d.partiId === k.partiId)?.miktar ?? '0') : 0n;
    if (red <= 0n) return [k];
    const kalan = binde(k.serbest) - red;
    return kalan > 0n ? [{ ...k, serbest: bindenMetin(kalan) }] : [];
  });
}
export async function uretimGirdiKaynaklariToplu(
  db: Db, anahtarlar: readonly sorgular.GirdiKaynagiAnahtari[], istasyonKonumId: number, digerIstasyonlar = false, yalnizIstasyon = false,
): ReturnType<typeof sorgular.uretimGirdiKaynaklariToplu> {
  const emirleri = (a: sorgular.GirdiKaynagiAnahtari): number[] => (a.uretimEmriId === null ? [] : [a.uretimEmriId, ...(a.kollar ?? [])]);
  const besleyen = await besleyenIsler(db, [...new Set(anahtarlar.flatMap(emirleri))]);
  return sorgular.uretimGirdiKaynaklariToplu(db, anahtarlar.map((a) => ({ ...a, besleyenler: urunuOlanlar(besleyen, emirleri(a), a.malzemeId) })), istasyonKonumId, digerIstasyonlar, yalnizIstasyon);
}
// Parti, işi besleyen alt işin ürünü mü?
export async function besleyeninPartisiMi(db: Db, partiId: number, uretimEmriId: number): Promise<boolean> {
  const p = await sorgular.partiBul(db, partiId);
  if (p === null || p.uretimEmriId === null) return false;
  return urunuOlanlar(await besleyenIsler(db, [uretimEmriId]), [uretimEmriId], p.malzemeId).includes(p.uretimEmriId);
}
