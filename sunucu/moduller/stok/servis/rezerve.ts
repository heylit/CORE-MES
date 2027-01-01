// Ayırma, kaldırma, statü taşıma ve çevirme, çıkışı geri alma.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  KaliteDurumu,
  RezerveEtKomutu,
  RezerveKaldirKomutu,
  RezervelerCevabi,
  SahipsizStatuluCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { numaraAl } from '../../ayarlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  UST_KAYIT_ISLEM,
  adimliEmirAyrintisi,
  besleyenIsler,
  bolunmeAileleri,
  bolunmeAilesi,
  emirDurumlari,
  emirleriStoktanOnceKilitle,
  emirNolari,
  emirlerinMusterileri,
  emrinBirlesmisKollari,
  uretimEmriOzeti,
  uretimEmriOzetleri,
  ustleriyleStoktanOnceKilitle,
} from '../../uretim-emirleri/disari.ts';
import {
  FIRMADAKI_AYRILAN,
  type MusteriKaplari,
  type RezerveSecimi,
  ayirmadanDus,
  binde,
  bindenMetin,
  depoyaDonerMi,
  eksiOnceGeriAlimi,
  eksiYeri,
  fazlaCikislar,
  kapaliIsIletisi,
  ayrilanAcigi,
  bizdenKarsilanan,
  musteriPaylari,
  rezerveSecimi,
  rezerveSiniri,
  sahipsizStatuluHesapla,
  teslimAdimiBul,
} from '../kurallar.ts';
import { alinaninEki, DONEN_PARCA_ONAYI, DONEN_PARCA_RETI, type DonenCikis, donenMiktari, donenPaylari } from '../gecen-karar-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sahibininEmirleri, sahibininIsineVer } from './musteri-mali.ts';
import { biraktigiPay } from './birakilan-parca.ts';
import { bostakiPayiAyir, isPayiniDevret } from './pay.ts';
import { islerinAilesi, verilenIsLotu, kendiHamLotuMu, korunanHam, type KorunanHam } from './kendi-lotu.ts';
import { lotsuzAcik } from './eksi-kapat.ts';
import { firmadakiHamlar } from './firmadaki-ham.ts';
import { depoIstasyonlari } from './rafa.ts';
import { hamBekleyenler } from './verilen.ts';
import { hamKullanilir } from './ham-payi.ts';
import { bakiyeDegistir, hareket, icAkista, kilitliEksik, korumali, siraliKilitle } from './ortak.ts';
import { type KaynakSatiri, kapaliIsSiniri } from './kapali-is.ts';
import { artandanAyrilmasin, artaniAsmasin } from './artan-kapisi.ts';
import {
  emrinOrtuluPayi,
  emrinSatirPayi,
  kullanilabilirRezervler,
  yerdekiPayiniAsmasin,
} from './rezerv-emri.ts';
import { adimStatusu } from './adim-plani.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import { type UretimYazimi, cikisToplami } from './yazim-tipleri.ts';

// Statüdeki malzeme statüye geçiren emre ayrılır (rezerve). Ayrılan konumdan bağımsızdır; yalnız açık emrinki sayılır: emir kapanınca
// ya da iptal edilince ayrılanı kendiliğinden kalkar.
export async function acikRezerveler(db: Db, malzemeId: number, statuId: number | null): Promise<Map<number, bigint>> {
  const satirlar = (await sorgular.rezerveler(db, [malzemeId])).filter((r) => r.statuId === statuId);
  const durumlar = await emirDurumlari(db, satirlar.map((r) => r.uretimEmriId));
  const acik = satirlar.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  return new Map(acik.map((r) => [r.uretimEmriId, binde(r.miktar)]));
}
// Emrin statüdeki henüz sayılmamış parçası (yoldaki dahil): sayım ayrılandan düşer. Red ve karar bekleyen parça sayılmaz.
export async function kalanAyrilan(db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<bigint> {
  const m = (await acikRezerveler(db, malzemeId, statuId)).get(uretimEmriId);
  if (m === undefined) return 0n;
  return (await kullanilabilirRezervler(db, [{ malzemeId, statuId, uretimEmriId, miktar: bindenMetin(m) }])).reduce((t, r) => t + binde(r.miktar), 0n);
}
// Emrin bu statüden (null: serbest stoktan) kullanabileceği: toplamdan başka açık emirlere ayrılan düşülür. Emir verilmezse bütün ayrılan
// düşülür. İşlerin firmadaki ham maddesi ne kullanılabilir ne de raftaki hakları azaltır (5464).
// kim: miktarın kimin adına sorulduğu; verilmezse emrindir. icin: emrin kendi ayrılanı da düşülür (ona yeni ayırma). musteri: o müşterinin partisinden
// iş dışı çıkış (5459). korunan: öteki işlerin bu ayırmaya kapalı lotları (5594).
export type HakSahibi = { icin: number; korunan?: KorunanHam } | { musteri: number | null };
export async function kullanilabilirStatu(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, istenen: bigint, kim?: HakSahibi): Promise<bigint> {
  const h = await stokHakki(db, malzemeId, statuId, uretimEmriId, istenen, kim);
  return h.toplam < istenen ? h.toplam : istenen;
}
// bizden: bizim satırdan alınabilen; müşterinin partisi olmayan kartta toplamla aynıdır. musteri: yalnız o partiler varken, miktarı isteyen müşteri.
export interface StokHakki { toplam: bigint; bizden: bigint; musteri?: number | null }
export async function stokHakki(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, istenen: bigint, kim?: HakSahibi): Promise<StokHakki> {
  const firmada = await firmadakiHamlar(db, statuId === null ? [malzemeId] : []);
  const duran = await sorgular.sahipliStatuToplami(db, malzemeId, statuId);
  const korunan = kim !== undefined && 'icin' in kim ? kim.korunan : undefined;
  const toplam = binde(duran.toplam) - firmada.toplam(malzemeId) - (korunan?.toplam ?? 0n);
  const digerleri = [...await acikRezerveler(db, malzemeId, statuId)].filter(([emir]) => emir !== uretimEmriId)
    .map(([emir, m]): [number, bigint] => { const f = firmada.isin(malzemeId, emir); return [emir, m > f ? m - f : 0n]; });
  if (statuId === null && duran.sahipli.size > 0) {
    const sahipli = new Map([...duran.sahipli].map(([f, m]) => [f, binde(m) - firmada.sahibinin(malzemeId, f) - (korunan?.sahipli.get(f) ?? 0n)] as const));
    return musteriliHak(db, { malzemeId, uretimEmriId, istenen, toplam, sahipli, digerleri }, kim);
  }
  const tek = (m: bigint) => ({ toplam: m, bizden: m });
  const sinir = rezerveSiniri(toplam, digerleri.reduce((t, [, m]) => t + m, 0n), istenen);
  if (sinir >= istenen || digerleri.length === 0) return tek(sinir);
  if (statuId === null) return tek(rezerveSiniri(toplam, (await alandakiniDus(db, malzemeId, digerleri)).reduce((t, [, m]) => t + m, 0n), istenen));
  // Başka emirlerin kullanılamayan parçası yalnız sınır yetmediğinde okunur (4823).
  const kalan = await kullanilabilirRezervler(db, digerleri.map(([emir, m]) => ({ malzemeId, statuId, uretimEmriId: emir, miktar: bindenMetin(m) })));
  return tek(rezerveSiniri(toplam, kalan.reduce((t, r) => t + binde(r.miktar), 0n), istenen));
}
// 5812: işe depodan ham madde gönderilebilecek miktar; gönderimin rezerve denetimiyle aynı ölçü (rezerveyiAsmasin): başka işe ayrılan yoksa sınır yoktur.
export async function ayrilmamisHam(db: Db, g: { malzemeId: number; uretimEmriId: number; istenen: bigint; sahipli: boolean }): Promise<bigint> {
  if (![...(await acikRezerveler(db, g.malzemeId, null))].some(([emir, m]) => emir !== g.uretimEmriId && m > 0n)) return g.istenen;
  const h = await stokHakki(db, g.malzemeId, null, g.uretimEmriId, g.istenen);
  return g.sahipli ? h.toplam : h.bizden;
}
// 5031: sevkiyat alanı statüsüz toplama girmez; işin orada duran parçası ayrılanında kalırsa öteki işlerin hakkından düşerdi.
async function alandakiniDus(db: Db, malzemeId: number, ayrilanlar: readonly [number, bigint][]): Promise<[number, bigint][]> {
  const alanda = await sorgular.sevkiyatAlanindakiler(db, malzemeId, ayrilanlar.map(([emir]) => emir));
  return ayrilanlar.map(([emir, m]) => { const a = binde(alanda.get(emir) ?? '0'); return [emir, a < m ? m - a : 0n]; });
}
async function musteriliHak(
  db: Db, g: { malzemeId: number; uretimEmriId: number | null; istenen: bigint; toplam: bigint; sahipli: ReadonlyMap<number, bigint>; digerleri: readonly [number, bigint][] }, kim: HakSahibi | undefined,
): Promise<StokHakki> {
  const isteyen = kim !== undefined && 'icin' in kim ? kim.icin : g.uretimEmriId;
  const musteriler = await emirlerinMusterileri(db, [...g.digerleri.map(([emir]) => emir), ...(isteyen === null ? [] : [isteyen])]);
  const tekMusteri = (emir: number): number | null => { const l = musteriler.get(emir) ?? []; return l.length === 1 ? l[0]! : null; };
  const musteri = kim !== undefined && 'musteri' in kim ? kim.musteri : isteyen === null ? null : tekMusteri(isteyen);
  const hak = (ayrilan: readonly [number, bigint][]) => musteriPaylari({ toplam: g.toplam, sahipli: g.sahipli, ayrilanlar: ayrilan.map(([emir, miktar]) => ({ musteri: tekMusteri(emir), miktar })) }, musteri);
  const ilk = hak(g.digerleri);
  const p = ilk.bizden >= g.istenen || g.digerleri.length === 0 ? ilk : hak(await alandakiniDus(db, g.malzemeId, g.digerleri));
  return { toplam: p.kendi + p.bizden, bizden: p.bizden, musteri };
}
// İşlere ayrılanın, müşterilerin partisi ve bizim miktarla karşılanamayan kısmı.
export const kartinAyrilanAcigi = async (db: Db, malzemeId: number): Promise<bigint> => ayrilanAcigi(await kartinKaplari(db, malzemeId));
async function kartinKaplari(db: Db, malzemeId: number): Promise<Omit<MusteriKaplari, 'ayrilanlar'> & { ayrilanlar: readonly { uretimEmriId: number; musteri: number | null; miktar: bigint }[] }> {
  const firmada = await firmadakiHamlar(db, [malzemeId]);
  const duran = await sorgular.sahipliStatuToplami(db, malzemeId, null);
  const isler = [...await acikRezerveler(db, malzemeId, null)].map(([emir, m]): [number, bigint] => { const f = firmada.isin(malzemeId, emir); return [emir, m > f ? m - f : 0n]; });
  const ayrilanlar = await alandakiniDus(db, malzemeId, isler);
  const musteriler = await emirlerinMusterileri(db, isler.map(([emir]) => emir));
  return {
    toplam: binde(duran.toplam) - firmada.toplam(malzemeId), sahipli: new Map([...duran.sahipli].map(([f, m]) => [f, binde(m) - firmada.sahibinin(malzemeId, f)] as const)),
    ayrilanlar: ayrilanlar.map(([emir, miktar]) => { const l = musteriler.get(emir) ?? []; return { uretimEmriId: emir, musteri: l.length === 1 ? l[0]! : null, miktar }; }),
  };
}
// Statüsüz stokta duran, ayrılanla karşılaştırılacak miktar. Müşterinin partisi olan kartta toplam yetmez: birinin eksiğini ötekinin malı kapatmaz.
export async function farktanSonraKalan(db: Db, malzemeId: number, partiId: number | null, fark: bigint, ayrilan: bigint): Promise<bigint> {
  const duran = await sorgular.sahipliStatuToplami(db, malzemeId, null);
  if (duran.sahipli.size === 0) return binde(duran.toplam) + fark;
  const once = await kartinKaplari(db, malzemeId);
  const sahip = partiId === null ? undefined : (await sorgular.partiSahipleri(db, [partiId])).get(partiId);
  const sonra = { ...once, toplam: once.toplam + fark, sahipli: sahip === undefined ? once.sahipli : new Map([...once.sahipli, [sahip, (once.sahipli.get(sahip) ?? 0n) + fark] as const]) };
  const acik = ayrilanAcigi(sonra);
  return acik > ayrilanAcigi(once) ? ayrilan - acik : ayrilan;
}
// Ailenin statüsüz stoktan payı: başka işlere ayrılan düşülmüş toplam, müşterinin partisi olan kartta ailenin hakkıyla sınırlı.
export async function aileninStatusuzu(db: Db, malzemeId: number, aile: readonly number[], ayrilanlar: ReadonlyMap<number, bigint>): Promise<bigint> {
  const duran = await sorgular.sahipliStatuToplami(db, malzemeId, null);
  const toplam = binde(duran.toplam), digerleri = [...ayrilanlar].filter(([emir]) => !aile.includes(emir));
  const kalan = digerleri.reduce((t, [, m]) => t - m, toplam);
  if (duran.sahipli.size === 0) return kalan;
  const sahipli = new Map([...duran.sahipli].map(([f, m]) => [f, binde(m)] as const));
  const h = await musteriliHak(db, { malzemeId, uretimEmriId: aile[0] ?? null, istenen: 0n, toplam, sahipli, digerleri }, undefined);
  return h.toplam < kalan ? h.toplam : kalan;
}
// 5059: işin hakkı kendi payından (taban) az olmaz: hâlin toplamı başka işin eksisi kadar azdır, o eksi bu işe ayrılmış ve gerçekten duran parçayı
// elinden almaz. Taban yalnız sınır yetmediğinde okunur.
export async function emrinHakki(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, istenen: bigint, taban: () => Promise<bigint>): Promise<bigint> {
  const sinir = await kullanilabilirStatu(db, malzemeId, statuId, uretimEmriId, istenen);
  if (sinir >= istenen) return sinir;
  const pay = await taban();
  const hak = pay < istenen ? pay : istenen;
  return hak > sinir ? hak : sinir;
}
type TasinanSatir = KaynakSatiri & { hedefKonumId: number; kisiId: number };
// Depo istasyonunda adım da işlenebilir (4685): işin orada bitmemiş adımı varsa malzeme depoya dönmüyor, o işe veriliyordur.
async function depoyaDoner(db: Db, t: { konumId: number; hedefKonumId: number }, uretimEmriId: number | null): Promise<boolean> {
  const uclar = await sorgular.teslimUclari(db, [t.konumId, t.hedefKonumId]);
  const depolar = uclar.some((u) => u.istasyonId !== null) ? await depoIstasyonlari(db) : [];
  const [kaynak, hedef] = [t.konumId, t.hedefKonumId].map((id) => uclar.find((u) => u.konumId === id)).map((u) => u && { tur: u.tur, depoIstasyonu: u.istasyonId !== null && depolar.includes(u.istasyonId) });
  if (kaynak === undefined || hedef === undefined || !depoyaDonerMi(kaynak, hedef)) return false;
  const istasyonId = hedef.depoIstasyonu ? uclar.find((u) => u.konumId === t.hedefKonumId)!.istasyonId : null;
  return istasyonId === null || uretimEmriId === null || teslimAdimiBul(await teslimRotasi(db, uretimEmriId, false), null, istasyonId) === null;
}
// 5594: iş kendi lotunu alırken karşılığı kalmayan başka ayırmalar. Karşılıksız: bütün ayrılanlar ile açık işlerin korunan lotları serbest toplamı
// aşıyorsa aşan kısım, en çok taşınan kadar. Firmadaki ve sevkiyat alanındaki parça ne toplamda ne ayrılanda sayılır.
interface LotTasimasi { malzemeId: number; statuId: number | null; uretimEmriId: number | null; miktar: bigint; konumId: number; partiId: number | null; kalite: KaliteDurumu; sorulur?: boolean }
// Bir istasyondaki eksi toplamı düşürür ama başka işin ayrılanının karşılığını yok etmez (5059); eksik sayılmaz.
async function karsiliksizAyirmalar(db: Db, t: LotTasimasi & { uretimEmriId: number }): Promise<{ uretimEmriId: number; miktar: bigint }[]> {
  const rezerveler = await acikRezerveler(db, t.malzemeId, null);
  if (![...rezerveler].some(([emir, m]) => emir !== t.uretimEmriId && m > 0n) || !hamKullanilir(t.kalite) || !await sorgular.serbestToplamdaMi(db, t.konumId)) return [];
  const [kaplar, korunan, eksiler] = [await kartinKaplari(db, t.malzemeId), await korunanHam(db, t.malzemeId), await sorgular.serbestEksiler(db, t.malzemeId)];
  const sahipli = new Map([...kaplar.sahipli].map(([f, m]) => [f, m - (korunan.sahipli.get(f) ?? 0n)] as const));
  for (const e of eksiler) if (e.sahip !== null) sahipli.set(e.sahip, (sahipli.get(e.sahip) ?? 0n) + binde(e.miktar));
  const k = { ...kaplar, sahipli, toplam: eksiler.reduce((n, e) => n + binde(e.miktar), kaplar.toplam - korunan.toplam) };
  const eksik = ayrilanAcigi(k);
  if (eksik <= 0n) return [];
  // Bir işin kendi lotunun karşıladığı ayrılanı gerçektir: düşseydi lot korunana geçer, eksik kapanmaz, sonraki taşımada yeniden düşerdi.
  const lotlar = await sorgular.islerinHamLotlari(db, t.malzemeId);
  const { isi } = await islerinAilesi(db, [t.uretimEmriId, ...rezerveler.keys(), ...lotlar.map((l) => l.uretimEmriId)]);
  const lotta = new Map<number, bigint>();
  for (const l of lotlar) lotta.set(isi(l.uretimEmriId), (lotta.get(isi(l.uretimEmriId)) ?? 0n) + binde(l.miktar));
  const ozetler = await uretimEmriOzetleri(db, [...rezerveler.keys()]);
  const baskalari = kaplar.ayrilanlar.filter((a) => isi(a.uretimEmriId) !== isi(t.uretimEmriId)).map((a) => {
    const lot = lotta.get(isi(a.uretimEmriId)) ?? 0n;
    const karsilanan = lot < a.miktar ? lot : a.miktar;
    lotta.set(isi(a.uretimEmriId), lot - karsilanan);
    return { ...a, miktar: a.miktar - karsilanan, oncelik: ozetler.get(a.uretimEmriId)?.oncelik ?? 0, teslim: ozetler.get(a.uretimEmriId)?.teslim ?? null };
  });
  return ayirmadanDus(baskalari.sort(ayirmaSirasi), eksik < t.miktar ? eksik : t.miktar, bizdenKarsilanan(k)).map(({ uretimEmriId, miktar }) => ({ uretimEmriId, miktar }));
}
// Ayrılanı düşecek işler ya da lotu verilen iş, taşıyan işle birlikte, malzemenin ayırma kilidinden ve stok satırlarından önce kimlik sırasıyla kilitlenir; sayım da önce işi
// kilitler. Kilitten sonra rezerveyiAsmasin yeniden okur.
export async function lotTasimasiniKilitle(db: Db, t: LotTasimasi): Promise<void> {
  const { uretimEmriId } = t;
  if (uretimEmriId === null || t.statuId !== null || t.partiId === null) return;
  const verilen = await verilenIsLotu(db, t);
  if (verilen !== null) return emirleriStoktanOnceKilitle(db, [uretimEmriId, ...verilen.aile]);
  const dusecekler = await karsiliksizAyirmalar(db, { ...t, uretimEmriId });
  if (dusecekler.length > 0 && await kendiHamLotuMu(db, { ...t, uretimEmriId })) await emirleriStoktanOnceKilitle(db, [uretimEmriId, ...dusecekler.map((d) => d.uretimEmriId)]);
}
// Rezerve, kaldırılmadıkça o emrindir: başka emre kullanım, teslim ya da emirsiz çıkış yalnız ayrılmamış kısımdan olur. Yer değiştiren
// teslim (emirsiz) ayrılanı bozmaz; ayrılan konumdan bağımsızdır.
// 4822: yerDegistirir (gönderme, çekme): emrin teslim almadan saydığı parça hem toplamdan hem ayrılandan düşmüştür ama kaynakta durur. Emir,
// sepetin o satırda gösterdiği payı kadar onu taşıyabilir; satırdaki öteki emirlerin payı yine korunur. Kapanmış emrin sınırı gönderilen satırdadır (4979).
// Sarfta sınır değişmez. İki sınır ayrı iştir: emrinHakki başka işin eksisi yüzünden kesilen payı geri verir (5059), yerdekiPayiniAsmasin satırda
// başka işe ayrılmış parçayı korur (5051). payiOkundu: çağıran satırdaki payı kendisi sınırlar (5051).
// alinan: satırı kişinin değil işlemin seçtiği çıkış; o satırda başka işin artanı korunur (4985).
// İşlenmiş parçayı bir işin adıyla çıkaran çağrı kaynağını yazmadan derlenmez: kaynaksız çağrıda artan denetimi atlanırdı.
// parti: statüsüz çıkışın satırı; müşterinin partisi yalnız onun işine verilir, bizim satırdan da öteki işlerin payı alınmaz (5459).
export type CikisSatiri = { yerDegistirir: TasinanSatir; payiOkundu?: true } | { alinan: KaynakSatiri };
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: null, uretimEmriId: number | null, miktar: bigint, g: { parti: number | null }): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: null, miktar: bigint, g: { parti: number | null }): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, miktar: bigint, g: CikisSatiri): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, miktar: bigint, g: { yerDegistirir?: TasinanSatir; payiOkundu?: true; alinan?: KaynakSatiri; parti?: number | null }): Promise<void> {
  // Denetim #35: aynı malzemenin iki eşzamanlı düşümü ayrılmamış miktarı birlikte okuyup ayrılanı yiyemez; ikinci, ilk işlem bitince okur.
  await sorgular.rezerveKilidi(db, malzemeId);
  const kapali = g.yerDegistirir ? await kapaliIsSiniri(db, malzemeId, statuId, uretimEmriId, g.yerDegistirir) : null;
  if (kapali !== null) {
    if (miktar > kapali.pay) throw dogrulama(kapaliIsIletisi(kapali.durum, kapali.pay), 'miktar');
    return;
  }
  // 5593: depoya dönen ham madde işe verilmiyordur; başka işin ayrılanı da müşteri malı kuralı da onu yanlış yerde tutmaz.
  if (g.yerDegistirir && statuId === null && await depoyaDoner(db, g.yerDegistirir, uretimEmriId)) return;
  const satir = g.yerDegistirir ?? g.alinan;
  const partiId = satir === undefined ? g.parti ?? null : satir.partiId;
  if (g.yerDegistirir && statuId === null && uretimEmriId !== null) await sahibininIsineVer(db, malzemeId, uretimEmriId, partiId);
  if (satir && statuId !== null && uretimEmriId !== null) {
    const { konumId, partiId, kalite } = satir;
    await artaniAsmasin(db, { malzemeId, statuId, konumId, partiId, kaliteDurumu: kalite }, uretimEmriId, miktar);
  }
  // Başka emre ayrılan yoksa sınır stok yeterliliğidir (onaylı eksi düşüm dahil), rezerve değil.
  if (![...(await acikRezerveler(db, malzemeId, statuId))].some(([emir, m]) => emir !== uretimEmriId && m > 0n)) return;
  const yer = g.yerDegistirir;
  const kullanilabilir = yer && statuId !== null && uretimEmriId !== null
    ? await emrinHakki(db, malzemeId, statuId, uretimEmriId, miktar, async () => {
      const pay = await emrinSatirPayi(db, malzemeId, statuId, uretimEmriId, yer);
      if (pay >= miktar || yer.partiId !== null || yer.kalite !== 'serbest') return pay;
      const ortulu = await emrinOrtuluPayi(db, { malzemeId, konumId: yer.konumId, statuId }, uretimEmriId);
      return ortulu > pay ? ortulu : pay;
    }) : await satirHakki(db, { malzemeId, statuId, uretimEmriId, partiId, miktar });
  const kendiParcasiMi = async (): Promise<boolean> => yer?.kalite === 'serbest' && statuId !== null && uretimEmriId !== null
    && miktar <= await biraktigiPay(db, { malzemeId, statuId, konumId: yer.konumId, partiId: yer.partiId }, uretimEmriId);
  // 5415: sevkiyat alanı serbest stok toplamına girmez. İşin kendi lotundan orada duran statüsüz parça yer değiştirince kimsenin
  // ayrılanından yemez; satırda duran miktarı `serbestDenetle` sınırlar.
  const alandakiKendiLotuMu = async (): Promise<boolean> => {
    if (yer === undefined || statuId !== null || uretimEmriId === null || yer.partiId === null || (await sorgular.konumBul(db, yer.konumId))?.tur !== 'sevkiyat') return false;
    const sahibi = (await sorgular.partiBul(db, yer.partiId))?.uretimEmriId ?? null;
    return sahibi !== null && (sahibi === uretimEmriId || (await emrinBirlesmisKollari(db, uretimEmriId)).includes(sahibi));
  };
  // 5594: başka işin ayrılanı işi kendi ham maddesinden etmez; karşılığı kalmayan ayırma düşer, o iş yeniden bekler. Hurda, karantina ve sevkiyata
  // giden serbest toplamdan çıkar; orada bugünkü sınır durur.
  if (yer !== undefined && statuId === null && uretimEmriId !== null && !await alandakiKendiLotuMu()
    && await sorgular.serbestToplamdaMi(db, yer.hedefKonumId) && await kendiHamLotuMu(db, { malzemeId, partiId: yer.partiId, uretimEmriId })) {
    const neden = `Malzeme ${(await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? String(uretimEmriId)} için hazırlanmıştı`;
    for (const d of await karsiliksizAyirmalar(db, { malzemeId, statuId, uretimEmriId, miktar, konumId: yer.konumId, partiId: yer.partiId, kalite: yer.kalite })) {
      const kayit = { malzemeId, statuId, uretimEmriId: d.uretimEmriId, miktar: bindenMetin(d.miktar) };
      await sorgular.rezerveAzalt(db, kayit);
      await sorgular.rezerveKaydiYaz(db, { ...kayit, tur: 'kaldir', neden, kisiId: yer.kisiId });
    }
    return;
  }
  if (kullanilabilir < miktar && !await kendiParcasiMi() && !await alandakiKendiLotuMu()) {
    const hal = statuId === null ? 'Serbest stokta' : 'Bu statüde';
    throw dogrulama(`${hal} ${uretimEmriId === null ? 'emirlere' : 'başka emirlere'} ayrılmamış ${bindenMetin(kullanilabilir)} var; fazlası rezerveli; rezerveyi Stok Merkezi'nde depo ya da müdür kaldırır.`, 'miktar');
  }
  if (g.payiOkundu !== true && g.yerDegistirir?.kalite === 'serbest' && statuId !== null && uretimEmriId !== null) {
    await yerdekiPayiniAsmasin(db, { malzemeId, statuId, uretimEmriId, miktar, konumId: g.yerDegistirir.konumId, partiId: g.yerDegistirir.partiId }, kendiParcasiMi);
  }
}
// Bizim satırdan alınan, bizimkinden öteki işlere düşen payı aşamaz; müşterinin partisinden alınan onun ve bizim payımız kadar olabilir.
async function satirHakki(db: Db, g: { malzemeId: number; statuId: number | null; uretimEmriId: number | null; partiId: number | null; miktar: bigint }): Promise<bigint> {
  const sahip = g.statuId !== null || g.partiId === null ? null : (await sorgular.partiSahipleri(db, [g.partiId])).get(g.partiId) ?? null;
  const h = await stokHakki(db, g.malzemeId, g.statuId, g.uretimEmriId, g.miktar, sahip !== null && g.uretimEmriId === null ? { musteri: sahip } : undefined);
  return sahip === null ? h.bizden : h.toplam;
}
export async function rezerveDegistir(db: Db, d: { malzemeId: number; statuId: number | null; uretimEmriId: number | null | undefined; fark: bigint }): Promise<void> {
  if (d.uretimEmriId === undefined || d.uretimEmriId === null || d.fark === 0n) return;
  const r = { malzemeId: d.malzemeId, statuId: d.statuId, uretimEmriId: d.uretimEmriId, miktar: bindenMetin(d.fark < 0n ? -d.fark : d.fark) };
  if (d.fark <= 0n) { await sorgular.rezerveAzalt(db, r); return; }
  await sorgular.rezerveArtir(db, r);
  if (d.statuId === null) return;
  // 4275 D2c: elle girişin eksisi ayrılanı sıfırın altına indiremez (kısıt); statüye sonra giren (geç sayım, geri çevirme) önce eksiyi
  // kapatır. Emir o statüden onaylı eksiyle çektiyse ayrılan statünün toplamını aşan kadar (bu artıştan çok değil) ayrılmaz; yoksa eksi
  // kapandığında emrin zincirinde olmayan miktar kalırdı.
  const e = await sorgular.eksiliStatuAyrilani(db, d.malzemeId, d.statuId, d.uretimEmriId);
  if (e === null) return;
  const toplam = binde(e.toplam);
  const fazla = binde(e.ayrilan) - (toplam > 0n ? toplam : 0n);
  const kes = fazla < d.fark ? fazla : d.fark;
  if (kes > 0n) await sorgular.rezerveAzalt(db, { ...r, miktar: bindenMetin(kes) });
}

// İşe serbest stoktan kendiliğinden ayrılabilecek ham madde: öteki açık işlerin korunan lotları dışında kalan. Koruma toplamdan önce okunur: arada
// sayılan parça ayrılabileni fazla değil az gösterir.
export async function ayrilabilirHam(db: Db, malzemeId: number, uretimEmriId: number, istenen: bigint): Promise<bigint> {
  const korunan = await korunanHam(db, malzemeId, uretimEmriId);
  return kullanilabilirStatu(db, malzemeId, null, null, istenen, { icin: uretimEmriId, korunan });
}

// ---- Emir açılışında ve mal kabulde serbest stoktan ayırma (kullanıcı kararı 2026-10-15) ----------------------------------------
// Emrin bekleyeni verilen.ts hamBekleyenler'dedir. Yalnız açılışta "Stoktan rezerve et" denen açık emir bekler.
// Kabulde bekleyen, malzemenin ayırma kilidi alındıktan sonra okunur: aynı anda iki kabul aynı işe iki kez ayırmasın.
async function serbesttenAyir(db: Db, kisiId: number, uretimEmriId: number, malzemeId: number, istenen: bigint, neden: string, fis?: RezerveFisi): Promise<bigint> {
  if (!(await sahibininEmirleri(db, malzemeId, [uretimEmriId], true)).has(uretimEmriId)) return 0n;
  await sorgular.rezerveKilidi(db, malzemeId);
  const bos = await ayrilabilirHam(db, malzemeId, uretimEmriId, istenen);
  const miktar = bos < istenen ? bos : istenen;
  if (miktar <= 0n) return 0n;
  const belgeNo = fis === undefined ? null : await fis.no();
  await sorgular.rezerveArtir(db, { malzemeId, statuId: null, uretimEmriId, miktar: bindenMetin(miktar) });
  await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId: null, uretimEmriId, tur: 'ayir', miktar: bindenMetin(miktar), neden, kisiId, belgeNo });
  fis?.satirlar.push({ uretimEmriId, malzemeId, miktar: bindenMetin(miktar) });
  return miktar;
}
// 4638 (karar 4638 a, madde 6): mal kabulün emre ayırması Rezerve fişidir. Numara ilk ayırmada bir kez alınır; ayırma yoksa numara
// harcanmaz. Fiş stok miktarını değiştirmez, Logo'ya gitmez (3179 a'nın özü).
export interface RezerveFisi { no: () => Promise<string>; satirlar: { uretimEmriId: number; malzemeId: number; miktar: string }[] }
export function rezerveFisiAc(db: Db): RezerveFisi {
  let no: Promise<string> | null = null;
  return { satirlar: [], no: () => (no ??= numaraAl(db, 'stok.rezerve-fisi-no', { varMi: (x) => sorgular.rezerveFisNoVarMi(db, x) })) };
}
async function emreRezerveEt(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  // Kilitler malzeme sırasıyla alınır: iki işlem aynı malzemeleri ters sırada kilitleyip birbirini beklemez.
  // Emir bu işlemde açıldı, başkası henüz görmez: bekleyeni kilitten önce okunabilir.
  for (const [malzemeId, l] of [...await hamBekleyenler(db, [uretimEmriId])].sort(([a], [b]) => a - b)) {
    await serbesttenAyir(db, kisiId, uretimEmriId, malzemeId, l.get(uretimEmriId) ?? 0n, 'Emir açılışı');
  }
}
type Sirali = { uretimEmriId: number; oncelik: number; teslim: string | null };
const ayirmaSirasi = (a: Sirali, b: Sirali): number => a.oncelik - b.oncelik
  || (a.teslim ?? '9999-12-31').localeCompare(b.teslim ?? '9999-12-31') || a.uretimEmriId - b.uretimEmriId;
// Bekleyen emirler sırası: önce talepte seçilen emir, sonra öncelik (1 acil), termin (boş en sonda), açılış (kimlik sırası). Hariç: talepte
// rezerve işareti kaldırılan emir bu sıraya girmez (4680); açılıştaki isteği durur, sonraki kabulde yine bekler.
export async function bekleyenEmirler(db: Db, malzemeId: number, onde: ReadonlySet<number> = new Set(), haric: ReadonlySet<number> = new Set()): Promise<{ uretimEmriId: number; emirNo: string; bekleyen: bigint }[]> {
  const adaylar: { uretimEmriId: number; emirNo: string; bekleyen: bigint; oncelik: number; teslim: string | null }[] = [];
  // Talepte seçilen emir, açılışta rezerve istemese de bu malzemeyi bekler: alım onun için yapıldı.
  const ozetler = await uretimEmriOzetleri(db, [...await sorgular.rezerveIsteyenEmirler(db), ...onde].filter((id) => !haric.has(id)));
  const acik = [...ozetler.values()].filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum));
  const bekleyenler = (await hamBekleyenler(db, acik.map((e) => e.id), malzemeId)).get(malzemeId);
  const verilebilir = await sahibininEmirleri(db, malzemeId, [...(bekleyenler?.keys() ?? [])]);
  for (const e of acik) {
    const bekleyen = bekleyenler?.get(e.id);
    if (bekleyen !== undefined && verilebilir.has(e.id)) adaylar.push({ uretimEmriId: e.id, emirNo: e.emirNo, bekleyen, oncelik: e.oncelik, teslim: e.teslim });
  }
  return adaylar.sort((a, b) => Number(onde.has(b.uretimEmriId)) - Number(onde.has(a.uretimEmriId)) || ayirmaSirasi(a, b));
}
export async function bekleyenlereDagit(db: Db, kisiId: number, malzemeIdler: readonly number[], secim: RezerveSecimi = rezerveSecimi([]), fis?: RezerveFisi): Promise<void> {
  const malzemeler = [...new Set(malzemeIdler)].sort((a, b) => a - b);
  // Sayım ve dağıtma önce emri, sonra malzemenin ayırma kilidini alır; ayırma satırı da emri yabancı anahtarla kilitler. Bekleyen emirler bütün
  // malzemeler için baştan kilitlenir, yoksa ikisi birbirini beklerdi. Bekleyenler kilitten sonra yeniden okunur.
  const bekleyenler: number[] = [];
  for (const malzemeId of malzemeler) bekleyenler.push(...(await bekleyenEmirler(db, malzemeId, secim.onde.get(malzemeId), secim.haric.get(malzemeId))).map((e) => e.uretimEmriId));
  await ustleriyleStoktanOnceKilitle(db, [...new Set(bekleyenler)]);
  for (const malzemeId of malzemeler) {
    await sorgular.rezerveKilidi(db, malzemeId);
    for (const e of await bekleyenEmirler(db, malzemeId, secim.onde.get(malzemeId), secim.haric.get(malzemeId))) {
      if ((await serbesttenAyir(db, kisiId, e.uretimEmriId, malzemeId, e.bekleyen, 'Mal kabul', fis)) >= e.bekleyen) continue;
      // Bizimki bitince müşterinin partisi yine kendi işine ayrılır (5459).
      if ((await sorgular.sahipliStatuToplami(db, malzemeId, null)).sahipli.size === 0) break;
    }
  }
}
// 4309 D2 (Risk r1): kesilen alt parça emrinin çıktısı önce beslediği emre ayrılır; o emir açılışta rezerve istemese de. Yalnız onun
// bekleyeni kadar ve yalnız bu girişin miktarı kadar ayrılır (3977 b: depodaki başka serbest parça kendiliğinden seçilmez); fazlası
// serbest kalır. Üretimden giriş öteki bekleyen emirlere dağıtılmaz (bugünkü gibi).
const ALT_PARCA = 'Alt parça emri';
export async function bolunmeAltlari(db: Db, emirId: number): Promise<Set<number>> {
  const aile = await bolunmeAileleri(db, [emirId], true);
  const altlar = new Set([emirId]);
  // Aile kimlik sırasıyla gelir ve bölünen her zaman bölündüğünden sonra açılmıştır.
  for (const u of aile) if (u.ustId !== null && altlar.has(u.ustId)) altlar.add(u.id);
  return altlar;
}
export async function besledigiEmreAyir(db: Db, kisiId: number, besledigiEmirId: number | null, malzemeId: number, giris: bigint): Promise<void> {
  if (besledigiEmirId === null || giris <= 0n) return;
  await sorgular.rezerveKilidi(db, malzemeId);
  // 5028: beslenen emir bölünmüşse ihtiyaç kolunda ya da partilerindedir; önce kendisine, sonra onlara eksiği kadar.
  const hedefler = await bolunmeAltlari(db, besledigiEmirId);
  let kalan = giris;
  for (const e of (await bekleyenEmirler(db, malzemeId, hedefler)).filter((x) => hedefler.has(x.uretimEmriId)).sort((x, y) => Number(y.uretimEmriId === besledigiEmirId) - Number(x.uretimEmriId === besledigiEmirId))) {
    if (kalan <= 0n) return;
    kalan -= await serbesttenAyir(db, kisiId, e.uretimEmriId, malzemeId, kalan < e.bekleyen ? kalan : e.bekleyen, ALT_PARCA);
  }
}
// 5629: üst işe ayrılmış ürün kırmızıya alınınca ya da sayımı azaltılınca, serbestte karşılığı kalmayan kadarı o işin ayırmasından düşer ki üst iş eksiğini göstersin; kabul
// edilince ya da yeni sağlam girince yeniden ayrılır. Karar bekleyen düşürmez: onaylanırsa yerine boşuna parça istenmiş olurdu. Üst işin yanına
// verilmiş ya da yola çıkmış olan ayrılı kalır. Yalnız beslenen işe ve partilerine dokunulur, önce partilerinkine.
export const KIRMIZIYA_ALINDI = 'Ayrılan ürün kırmızıya alındı', SAYIMI_AZALDI = 'Ayrılan ürünün sayımı azaltıldı';
interface Eksilen { malzemeId: number; konumId: number; miktar: bigint }
export async function karsiliksiziDus(db: Db, kisiId: number, besledigiEmirId: number | null, { malzemeId, konumId, miktar }: Eksilen, neden: string): Promise<void> {
  if (besledigiEmirId === null || miktar <= 0n) return;
  await sorgular.rezerveKilidi(db, malzemeId);
  const hedefler = await bolunmeAltlari(db, besledigiEmirId), ayrilanlar: { uretimEmriId: number; ayrilan: bigint; verilen: bigint }[] = [];
  let kalan = miktar;
  for (const [uretimEmriId, ayrilan] of await acikRezerveler(db, malzemeId, null)) {
    if (!hedefler.has(uretimEmriId)) continue;
    const { hepsi, burada } = await sorgular.iseVerilen(db, malzemeId, uretimEmriId, konumId);
    kalan -= binde(burada);
    ayrilanlar.push({ uretimEmriId, ayrilan, verilen: binde(hepsi) });
  }
  ayrilanlar.sort((a, b) => Number(a.uretimEmriId === besledigiEmirId) - Number(b.uretimEmriId === besledigiEmirId) || b.uretimEmriId - a.uretimEmriId);
  for (const { uretimEmriId, ayrilan, verilen } of ayrilanlar) {
    if (kalan <= 0n) return;
    const hak = await kullanilabilirStatu(db, malzemeId, null, uretimEmriId, ayrilan), enCok = ayrilan - (hak > verilen ? hak : verilen), dusen = enCok < kalan ? enCok : kalan;
    if (dusen <= 0n) continue;
    await sorgular.rezerveAzalt(db, { malzemeId, statuId: null, uretimEmriId, miktar: bindenMetin(dusen) });
    await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId: null, uretimEmriId, tur: 'kaldir', miktar: bindenMetin(dusen), neden, kisiId });
    kalan -= dusen;
  }
}
// Partideki ürünün beslediği iş. Üst işe verilen parça lot akışında onun partisine geçer (5551): orada partinin işi üreten değil, beslenendir.
async function partininBesledigi(db: Db, partiEmriId: number, malzemeId: number): Promise<number | null> {
  const isi = await uretimEmriOzeti(db, partiEmriId);
  if (isi === null || isi.malzemeNo === malzemeId) return isi?.besledigiEmirId ?? null;
  for (const b of await besleyenIsler(db, [partiEmriId])) {
    const besledigi = b.malzemeId === malzemeId ? (await uretimEmriOzeti(db, b.id))?.besledigiEmirId ?? null : null;
    if (besledigi !== null) return besledigi;
  }
  return null;
}
// Üst işi besleyen işlerin sağlam ürünü, üst işin partisine geçmiş olanla. Oradaki başka yoldan gelmiş parça sayılmaz.
async function besleyenlerinSaglami(db: Db, besledigi: number, malzemeId: number, hedefler: ReadonlySet<number>): Promise<bigint> {
  const saglamlar = await sorgular.isinSaglamUrunleri(db, malzemeId), besleyenler = (await besleyenIsler(db, [besledigi])).filter((b) => b.malzemeId === malzemeId).map((b) => b.id);
  const ozetler = await uretimEmriOzetleri(db, [...saglamlar.map((s) => s.uretimEmriId), ...besleyenler]);
  const besliyor = (e: number): boolean => ozetler.get(e)?.besledigiEmirId === besledigi, toplam = (l: readonly { miktar: string }[]): bigint => l.reduce((t, x) => t + binde(x.miktar), 0n);
  const ustte = toplam(saglamlar.filter((s) => hedefler.has(s.uretimEmriId)));
  let gecen = 0n;
  if (ustte > 0n) for (const e of besleyenler.filter(besliyor)) gecen += toplam((await sorgular.devredilenParcalar(db, { malzemeId, uretimEmriId: e })).filter((x) => hedefler.has(x.hedefEmirId)));
  return toplam(saglamlar.filter((s) => besliyor(s.uretimEmriId))) + (gecen < ustte ? gecen : ustte);
}
// Kabul edilen ürün üst işe, onu besleyen işlerin sağlam ürününden henüz ayrılmamış kadar ayrılır: kırmızıya alınırken ayırması düşmemiş
// olabilir (başka işin serbesti karşılıktı), yeniden ayrılsa o ürün de bağlanırdı.
export async function kabulEdileniAyir(db: Db, kisiId: number, besledigi: number, malzemeId: number, miktar: bigint): Promise<void> {
  await sorgular.rezerveKilidi(db, malzemeId);
  const hedefler = await bolunmeAltlari(db, besledigi), saglam = await besleyenlerinSaglami(db, besledigi, malzemeId, hedefler);
  const kendiliginden = binde(await sorgular.kendiligindenAyrilan(db, malzemeId, [...hedefler], ALT_PARCA, [KIRMIZIYA_ALINDI, SAYIMI_AZALDI]));
  let ayrilan = 0n;
  for (const [emirId, m] of await acikRezerveler(db, malzemeId, null)) if (hedefler.has(emirId)) ayrilan += m;
  const bos = saglam - (kendiliginden < ayrilan ? kendiliginden : ayrilan);
  await besledigiEmreAyir(db, kisiId, besledigi, malzemeId, miktar < bos ? miktar : bos);
}
// Üretilmiş lotun kalitesi değişti: ayırma, ürünün beslediği işte izler.
export async function besledigiIzlesin(db: Db, kisiId: number, d: Eksilen & { partiId: number | null; statuId: number | null; kaynak: KaliteDurumu; hedef: KaliteDurumu }): Promise<void> {
  if (d.miktar <= 0n || d.statuId !== null || d.partiId === null || d.kaynak === d.hedef || d.hedef === 'karar_bekliyor' || (d.hedef !== 'red' && d.kaynak !== 'red' && d.kaynak !== 'karar_bekliyor')) return;
  const partiEmriId = (await sorgular.partiBul(db, d.partiId))?.uretimEmriId ?? null;
  const besledigi = partiEmriId === null ? null : await partininBesledigi(db, partiEmriId, d.malzemeId);
  if (besledigi === null) return;
  if (d.hedef === 'red') await karsiliksiziDus(db, kisiId, besledigi, d, KIRMIZIYA_ALINDI);
  else await kabulEdileniAyir(db, kisiId, besledigi, d.malzemeId, d.miktar);
}
// Üst işin yanına verilmiş parça kırmızıya alınınca ayrılı kalır, eksik görünmez: bu işlemde alınanlar kişiye söylenir.
export async function ustIstekiKirmizilar(db: Db): Promise<string[]> {
  const iletiler: string[] = [];
  for (const { malzemeId, konumId, partiEmriId, miktar } of await sorgular.simdiKirmiziOlanUrunler(db)) {
    const besledigi = await partininBesledigi(db, partiEmriId, malzemeId);
    if (besledigi === null) continue;
    const hedefler = await bolunmeAltlari(db, besledigi);
    let kalan = binde(miktar);
    for (const uretimEmriId of (await acikRezerveler(db, malzemeId, null)).keys()) {
      if (!hedefler.has(uretimEmriId) || kalan <= 0n) continue;
      const burada = binde((await sorgular.iseVerilen(db, malzemeId, uretimEmriId, konumId)).burada), adet = burada < kalan ? burada : kalan;
      if (adet <= 0n) continue;
      kalan -= adet;
      iletiler.push(`${String(Number(adet) / 1000)} kırmızı ürün ${(await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? ''} işinin istasyonunda. O işte eksik görünmez; yerine sağlam ürün gönderin.`);
    }
  }
  return iletiler;
}
// Emir açıldı olayı (sunucu/kablolama.ts bağlar).
export async function emirAcildiYansit(db: Db, olay: { uretimEmriId: number; kisiId: number; stoktanRezerve: boolean }): Promise<void> {
  // Emrin sarf, üretimden giriş ve fire fişi emirle birlikte boş açılır (294 c).
  await sorgular.emirFisleriniAc(db, olay.uretimEmriId);
  if (!olay.stoktanRezerve) return;
  await sorgular.emirRezerveIstegiYaz(db, olay.uretimEmriId, olay.kisiId);
  await emreRezerveEt(db, olay.kisiId, olay.uretimEmriId);
}

export const rezerveListesi = async (db: Db, malzemeId: number): Promise<RezervelerCevabi> =>
  ({ rezerveler: (await acikRezerveSatirlari(db, [malzemeId])).map((r) => ({ statuId: r.statuId, uretimEmriId: r.uretimEmriId, emirNo: r.emirNo, miktar: r.miktar })) });
export async function acikRezerveSatirlari(db: Db, malzemeIdler: readonly number[]): Promise<(RezervelerCevabi['rezerveler'][number] & { malzemeId: number })[]> {
  const satirlar = await sorgular.rezerveler(db, [...new Set(malzemeIdler)]);
  const durumlar = await emirDurumlari(db, satirlar.map((r) => r.uretimEmriId));
  const acik = satirlar.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  const nolar = await emirNolari(db, acik.map((r) => r.uretimEmriId));
  return acik.map((r) => ({ malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: r.uretimEmriId, emirNo: nolar.get(r.uretimEmriId) ?? null, miktar: r.miktar }));
}

// 2547 a (B-2482-12): statüde durup açık hiçbir emre ayrılmamış stok. Rezervesi kaldırılan ya da emri kapanan statülü malzeme buradadır;
// sahipsizini aynı ürün ve OP'nin herhangi bir emri kullanır, bitmiş işten artanı başka iş yalnız onayla alır (4985). Plan bunu emir zincirinde görmez; sahte eksik olmasın diye ayrı okunur.
export async function sahipsizStatuluStoklar(db: Db): Promise<SahipsizStatuluCevabi> {
  const stoklar = await sorgular.statuluStoklar(db);
  if (stoklar.length === 0) return { satirlar: [] };
  const rezerveler = (await sorgular.rezerveler(db, [...new Set(stoklar.map((s) => s.malzemeId))])).flatMap((r) => (r.statuId === null ? [] : [{ ...r, statuId: r.statuId }]));
  const durumlar = await emirDurumlari(db, [...new Set(rezerveler.map((r) => r.uretimEmriId))]);
  const sahipsizler = sahipsizStatuluHesapla(
    stoklar.map((s) => ({ ...s, miktar: binde(s.miktar) })),
    rezerveler.map((r) => ({ malzemeId: r.malzemeId, statuId: r.statuId, miktar: binde(r.miktar), emirDurumu: durumlar.get(r.uretimEmriId) ?? null })),
  );
  const malzemeler = [...new Set(sahipsizler.map((s) => s.malzemeId))];
  const kartlar = await malzemeOzetleri(db, malzemeler);
  const izler = new Map((await sorgular.statuSonHareketleri(db, malzemeler)).map((h) => [`${String(h.malzemeId)}:${String(h.statuId)}`, h]));
  const nolar = await emirNolari(db, [...new Set([...izler.values()].flatMap((h) => (h.kaynakEmirId === null ? [] : [h.kaynakEmirId])))]);
  return {
    satirlar: sahipsizler.map((s) => {
      const iz = izler.get(`${String(s.malzemeId)}:${String(s.statuId)}`);
      const kaynakEmirId = iz?.kaynakEmirId ?? null;
      return {
        malzemeId: s.malzemeId, malzemeKod: kartlar.get(s.malzemeId)?.kod ?? null, malzemeAd: kartlar.get(s.malzemeId)?.ad ?? null, statuId: s.statuId,
        kaliteDurumu: s.kaliteDurumu, miktar: bindenMetin(s.miktar), ayrilan: bindenMetin(s.ayrilan), sahipsiz: bindenMetin(s.sahipsiz), konumlar: s.konumlar,
        kaynakEmirId, kaynakEmirNo: kaynakEmirId === null ? null : nolar.get(kaynakEmirId) ?? null, sonHareket: iz?.sonHareket ?? null,
      };
    }),
  };
}

// Elle ayırma: emir açık olmalı ve statü o emrin rotasındaki bir adımın statüsü olmalı; ayrılan, statüde kimseye ayrılmamış kadar olabilir.
export async function rezerveEt(db: Db, kisiId: number, g: RezerveEtKomutu): Promise<RezervelerCevabi> {
  const malzemeId = Number(g.malzemeId), statuId = Number(g.statuId), uretimEmriId = Number(g.uretimEmriId);
  const miktar = binde(g.miktar);
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  if (!emir || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) throw dogrulama('Açık üretim emri bulunamadı.', 'uretimEmriId');
  // 4391 (Durdur): üst kayıtta ayrılan malzeme hiçbir iş tarafından tüketilmez; görünmeyen ya da partilerle çift ayrılmış rezerv kalırdı.
  if (emir.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const urun = emir.malzemeNo;
  const oplar = urun === null || adimStatusu === null ? [] : (await adimliEmirAyrintisi(db, uretimEmriId)).isEmirleri.map((i) => i.opNo);
  let rotada = false;
  for (const opNo of oplar) if ((await adimStatusu!(db, { malzemeNo: urun!, opNo, uretimEmriId })) === statuId) { rotada = true; break; }
  if (!rotada) throw dogrulama('Bu statü bu emrin rotasında yok; statü ürün ve OP\'ye aittir.', 'statuId');
  await korumali(async () => {
    await sahibininIsineVer(db, malzemeId, uretimEmriId);
    await sorgular.rezerveKilidi(db, malzemeId);
    const bos = await kullanilabilirStatu(db, malzemeId, statuId, null, miktar);
    if (bos < miktar) throw dogrulama(`Statüde ayrılmamış ${bindenMetin(bos)} var; daha fazlası ayrılamaz.`, 'miktar');
    await artandanAyrilmasin(db, malzemeId, statuId, miktar, (istenen) => kullanilabilirStatu(db, malzemeId, statuId, null, istenen));
    await sorgular.rezerveArtir(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(miktar) });
    await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId, uretimEmriId, tur: 'ayir', miktar: bindenMetin(miktar), neden: null, kisiId });
    await bostakiPayiAyir(db, { malzemeId, statuId, uretimEmriId, miktar, kisiId });
  });
  return rezerveListesi(db, malzemeId);
}

// Kaldırılan malzeme statüsünü korur; aynı ürün + OP'nin başka emri kullanabilir.
export async function rezerveKaldir(db: Db, kisiId: number, g: RezerveKaldirKomutu): Promise<RezervelerCevabi> {
  const malzemeId = Number(g.malzemeId), statuId = g.statuId === null ? null : Number(g.statuId), uretimEmriId = Number(g.uretimEmriId);
  await korumali(async () => {
    await sorgular.rezerveKilidi(db, malzemeId);
    const mevcut = (await acikRezerveler(db, malzemeId, statuId)).get(uretimEmriId) ?? 0n;
    if (mevcut <= 0n) throw bulunamadi('Bu emre ayrılmış malzeme yok.');
    const miktar = g.miktar === undefined ? mevcut : binde(g.miktar);
    if (miktar > mevcut) throw dogrulama(`Bu emre ayrılan ${bindenMetin(mevcut)}; daha fazlası kaldırılamaz.`, 'miktar');
    const firmada = (await firmadakiHamlar(db, statuId === null ? [malzemeId] : [])).isin(malzemeId, uretimEmriId);
    if (mevcut - miktar < firmada) throw cakisma(FIRMADAKI_AYRILAN(bindenMetin(firmada < mevcut ? firmada : mevcut)));
    await sorgular.rezerveAzalt(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(miktar) });
    await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId, uretimEmriId, tur: 'kaldir', miktar: bindenMetin(miktar), neden: g.neden, kisiId });
    await isPayiniDevret(db, { malzemeId, statuId, kaynakId: uretimEmriId, hedefId: null, miktar, neden: 'kaldir', kisiId });
  });
  return rezerveListesi(db, malzemeId);
}

// Statü değişimi, istenirse konum değişimiyle birlikte (önceki adımın çıktısı başka istasyondan alınır). Emir kimliği hareketi emre
// bağlar: Akış Süresi statüde kalışı emrin hareketlerinden okur (tedarikçi partisi emre ait değildir).
export async function statuTasi(db: Db, kisiId: number, d: {
  malzemeId: number; partiId: number | null; kaynakKonumId: number; hedefKonumId: number; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKalite?: KaliteDurumu; hedefKalite?: KaliteDurumu; miktar: bigint; aciklama: string; uretimEmriId?: number;
  // Çevrilen parça emrin orada olmayan parçasıdır: satırda başka işin parçası durduğu için bakiye yetse de eksidir.
  // false: kendi parçasıdır, satır başka işin eksisi yüzünden eksiye inse de eksi sayılmaz. Verilmezse satırın bakiyesi söyler.
  eksiden?: boolean;
}): Promise<number> {
  const kq = d.kaynakKalite ?? 'serbest', hq = d.hedefKalite ?? 'serbest';
  const kaynak = { malzemeId: d.malzemeId, konumId: d.kaynakKonumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq };
  await siraliKilitle(db, kaynak, { malzemeId: d.malzemeId, konumId: d.hedefKonumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq });
  const eksik = await kilitliEksik(db, kaynak, d.miktar);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId: d.partiId, partiSecimi: d.partiId === null ? null : 'kisi',
    kaynakKonumId: d.kaynakKonumId, hedefKonumId: d.hedefKonumId, kaynakStatuId: d.kaynakStatuId, hedefStatuId: d.hedefStatuId,
    kaynakKaliteDurumu: kq, hedefKaliteDurumu: hq, onayliEksi: d.eksiden ?? eksik > 0n, uretimEmriId: d.uretimEmriId ?? null, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.kaynakKonumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq, fark: -d.miktar });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.hedefKonumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq, fark: d.miktar, ilkGiris: new Date().toISOString() });
  if (d.kaynakStatuId !== d.hedefStatuId) {
    await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.kaynakStatuId, uretimEmriId: d.uretimEmriId, fark: -d.miktar });
    await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.hedefStatuId, uretimEmriId: d.uretimEmriId, fark: d.miktar });
  }
  return id;
}

// Emrin sarfı en yenisinden bütün hareket olarak geri alınır; fazlası aynı yerden yeniden sarf edilir. Geri alınacak sarf yoksa bulunan kadarı.
// 5434: aynı kart işin başka adımında ya da aynı adımda başka hâliyle de sarf edilebilir. Önce adımın o hâldeki sarfı, sonra adımın öteki sarfı (hâli
// sonradan değişmiş olabilir), en son işin kalan sarfı alınır (sarfı başka adıma yazılmış iş malzemesiz kalmasın).
export async function sarfiGeriAl(db: Db, y: UretimYazimi, { malzemeId, statuId }: { malzemeId: number; statuId: number | null }, miktar: bigint): Promise<bigint> {
  let kalan = miktar;
  const adimin = (h: sorgular.GeriAlinacakCikis): boolean => h.isEmriId === y.isEmriId;
  for (const uyan of [(h: sorgular.GeriAlinacakCikis) => adimin(h) && h.statuId === statuId, adimin, () => true]) {
    if (kalan === 0n) break;
    const sarflar = (await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, malzemeId)).filter(uyan);
    const toplam = cikisToplami(sarflar), al = toplam < kalan ? toplam : kalan;
    if (al <= 0n) continue;
    await eksiOnceCikislariGeriAl(db, y, malzemeId, sarflar, al, 'uretime_sarf');
    kalan -= al;
  }
  return miktar - kalan;
}
// 5055: dalların parçası aynı karttan olabilir; her kalem önce kendi hâlindeki çıkıştan geri alınır. Kendi hâlinde yetmeyen miktar, aynı adımın
// öteki hâldeki çıkışından yalnız kalan sayımın gerektirdiğini aşan kadar tamamlanır: hâli sonradan değişen ya da karışmış yazılmış çıkış
// bütünüyle geri alınabilir, eksik düşülmüş dal ise ötekinin parçasını almaz (5019).
export interface DalGeriIstegi { malzemeId: number; statuId: number | null; miktar: bigint; gereken: bigint; enCok?: bigint }
export async function dalParcalariniGeriAl(
  db: Db, y: UretimYazimi, istekler: readonly DalGeriIstegi[], oku: (malzemeId: number) => Promise<sorgular.GeriAlinacakCikis[]>, neden: 'uretime_sarf' | 'fire',
): Promise<Map<number, bigint>> {
  const gelenler = new Map<number, bigint>();
  for (const malzemeId of new Set(istekler.map((i) => i.malzemeId))) {
    const kalemler = istekler.filter((i) => i.malzemeId === malzemeId);
    let eksik = 0n, gelen = 0n;
    for (const i of kalemler) {
      if (i.miktar <= 0n) continue;
      const kendi = (await oku(malzemeId)).filter((h) => h.statuId === i.statuId);
      const duran = kendi.reduce((t, h) => t + binde(h.miktar), 0n);
      const istenen = i.enCok ?? i.miktar;
      const geri = istenen < duran ? istenen : duran;
      eksik += i.miktar - geri;
      gelen += geri;
      if (geri > 0n) await eksiOnceCikislariGeriAl(db, y, malzemeId, kendi, geri, neden);
    }
    if (gelen > 0n) gelenler.set(malzemeId, gelen);
    if (eksik === 0n) continue;
    const adimin = (await oku(malzemeId)).filter((h) => h.isEmriId === y.isEmriId);
    for (const f of fazlaCikislar(adimin, kalemler, eksik)) await eksiOnceCikislariGeriAl(db, y, malzemeId, adimin.filter((h) => h.statuId === f.statuId), f.miktar, neden);
  }
  return gelenler;
}
// 4492: emrin onaylı eksi çıkışı, yerinde emrin eksisi hâlâ açıkken önce geri alınır (açık eksi kadar; satırdaki başka işin parçası
// onu örtmez); kalan bugünkü sırayla. Yerin partisiz satırı okumadan önce kilitlenir (Risk U3).
export async function eksiOnceCikislariGeriAl(
  db: Db, y: UretimYazimi, malzemeId: number, okunan: sorgular.GeriAlinacakCikis[], miktar: bigint, cikisNedeni: 'uretime_sarf' | 'fire',
): Promise<void> {
  // İşin birden çok lotu aynı adımda sayılmış olabilir (katılan parti): azalan kartın lotundan çıkan parça önce döner.
  const lotunda = new Set(y.kart?.once ?? []);
  const cikislar = [...okunan].sort((a, b) => Number(lotunda.has(b.partiId ?? 0)) - Number(lotunda.has(a.partiId ?? 0)));
  const acik = new Map<string, bigint>();
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  for (const h of cikislar) {
    const yer = eksiYeri(h.konumId, h.statuId);
    if (!h.onayliEksi || h.partiId !== null || acik.has(yer)) continue;
    acik.set(yer, await lotsuzAcik(db, malzemeId, { konumId: h.konumId, statuId: h.statuId, kaliteDurumu: 'serbest' }, aile ??= await bolunmeAilesi(db, y.uretimEmriId)));
  }
  const cikan = cikislar.find((h) => h.kaliteDurumu === 'karar_bekliyor') ?? cikislar[0];
  const haller = cikan === undefined ? null : y.donenHali?.({ malzemeId, statuId: cikan.statuId }) ?? null, hedef = haller === null ? null : donenMiktari(miktar, haller);
  // 5401: açık eksi, serbest sayılmış parçanındır. Dönenin bekleyen ya da reddedilmiş payı onu kapatırsa yerinde duran serbest parça onların yerine dönmüş olur.
  // Risk U4: eksi adımında bölünen çıkışın yeniden yazılan kalanı son adımda (bugünkü sıranın arkasında) geri alınabilir kalır.
  const adimlar = eksiOnceGeriAlimi(cikislar, acik, miktar, hedef?.serbest ?? miktar);
  const yeniler: sorgular.GeriAlinacakCikis[] = [], gelen = { bekleyen: 0n, red: 0n };
  // 5533: dönen parça, üründen düşenin kalitesiyle dönsün diye şartlı ve şartsız çıkıştan ayrı ayrı alınır.
  const sartli = cikislar.some((h) => h.kaliteDurumu === 'sartli' || h.kaliteDurumu === 'karar_bekliyor') ? await y.sartliDonen?.(malzemeId, cikislar, miktar) ?? null : null;
  for (const [i, a] of adimlar.entries()) {
    const son = i === adimlar.length - 1, satirlar = son ? [...a.cikislar, ...yeniler] : a.cikislar;
    if (haller === null || !son) {
      const sartlilar = satirlar.filter((h) => h.kaliteDurumu === 'sartli');
      const sartlidan = son && sartli !== null ? [sartli.miktar, a.miktar, cikisToplami(sartlilar)].reduce((x, z) => (z < x ? z : x)) : 0n;
      if (sartlidan > 0n) await cikislariGeriAl(db, y, malzemeId, sartlilar, sartlidan, cikisNedeni);
      yeniler.push(...await cikislariGeriAl(db, y, malzemeId, son && sartli !== null ? satirlar.filter((h) => h.kaliteDurumu !== 'sartli') : satirlar, a.miktar - sartlidan, cikisNedeni));
      continue;
    }
    const donenler = donenPaylari(satirlar, miktar, haller, miktar - a.miktar, sartli);
    await bugunkuHaliyleGeriAl(db, y, malzemeId, donenler, cikisNedeni);
    for (const p of donenler.flatMap((x) => x.paylar)) if (p.kalite === 'red') gelen.red += p.miktar; else if (p.kalite === 'karar_bekliyor') gelen.bekleyen += p.miktar;
  }
  if (haller !== null && hedef !== null) await haller.tamamla(y, gelen, { bekleyen: hedef.bekleyen - gelen.bekleyen, red: hedef.red - gelen.red });
}
// 5401: çıkış yazıldığı kaliteyle geri alınır; parça o çıktıktan sonra kararını almışsa bugünkü kalitesine çevrilir.
async function bugunkuHaliyleGeriAl(
  db: Db, y: UretimYazimi, malzemeId: number, donenler: readonly DonenCikis<sorgular.GeriAlinacakCikis>[], cikisNedeni: 'uretime_sarf' | 'fire',
): Promise<void> {
  for (const { cikis, miktar, paylar } of donenler) {
    await cikislariGeriAl(db, y, malzemeId, [cikis], miktar, cikisNedeni);
    for (const p of paylar) {
      if (p.kalite === cikis.kaliteDurumu) continue;
      await donenKarariniYaz(db, y, { malzemeId, partiId: cikis.partiId, konumId: cikis.konumId, statuId: cikis.statuId, kaynak: cikis.kaliteDurumu, hedef: p.kalite, miktar: p.miktar });
    }
  }
}
// 5401: parçanın, sayıldığı adımdayken verilmiş kararı; döndüğü yerde, kalitenin hareketiyle yazılır.
export async function donenKarariniYaz(
  db: Db, y: UretimYazimi, d: { malzemeId: number; partiId: number | null; konumId: number; statuId: number | null; kaynak: KaliteDurumu; hedef: KaliteDurumu; miktar: bigint },
): Promise<void> {
  await icAkista(db, 'kalite', () => statuTasi(db, y.kisiId, {
    malzemeId: d.malzemeId, partiId: d.partiId, kaynakKonumId: d.konumId, hedefKonumId: d.konumId, kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKalite: d.kaynak, hedefKalite: d.hedef,
    miktar: d.miktar, uretimEmriId: y.uretimEmriId, eksiden: false, aciklama: `${d.hedef === 'red' ? DONEN_PARCA_RETI : DONEN_PARCA_ONAYI} · ${y.aciklama}`.slice(0, 200),
  }));
}
export async function cikislariGeriAl(
  db: Db, y: UretimYazimi, malzemeId: number, cikislar: sorgular.GeriAlinacakCikis[], miktar: bigint, cikisNedeni: 'uretime_sarf' | 'fire',
): Promise<sorgular.GeriAlinacakCikis[]> {
  const yeniler: sorgular.GeriAlinacakCikis[] = [];
  let kalan = miktar;
  for (const h of cikislar) {
    if (kalan <= 0n) break;
    const m = binde(h.miktar);
    const q = h.kaliteDurumu;
    await siraliKilitle(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q });
    const geriAlmaId = await sorgular.hareketYaz(db, hareket({
      tur: 'geri_alma', malzemeId, miktar: h.miktar, kisiId: y.kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'kisi',
      hedefKonumId: h.konumId, hedefStatuId: h.statuId, hedefKaliteDurumu: q, uretimEmriId: y.uretimEmriId, geriAlinanId: h.id, aciklama: y.aciklama,
    }));
    const soy = await sorgular.tuketimSoyuGeriAl(db, { sarfId: h.id, geriAlmaId, kisiId: y.kisiId });
    await bakiyeDegistir(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q, fark: m });
    await rezerveDegistir(db, { malzemeId, statuId: h.statuId, uretimEmriId: y.uretimEmriId, fark: m });
    let kalanCikis: number | null = null;
    const istisna = h.partiId === null && await sorgular.istisnaDusumuMu(db, h.id);
    if (m > kalan) {
      kalanCikis = await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId, miktar: bindenMetin(m - kalan), kisiId: y.kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'en_eski',
        kaynakKonumId: h.konumId, kaynakStatuId: h.statuId, kaynakKaliteDurumu: q, cikisNedeni, uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: `${y.aciklama}${h.partiId === null ? alinaninEki(h.aciklama ?? null) : ''}`,
        // 4492: onaylı eksi çıkışın kalanı da onaylı eksidir; işaret düşerse sonraki düzeltme açık eksiyi göremez.
        onayliEksi: istisna || h.onayliEksi,
      }));
      await bakiyeDegistir(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q, fark: -(m - kalan) });
      await rezerveDegistir(db, { malzemeId, statuId: h.statuId, uretimEmriId: y.uretimEmriId, fark: -(m - kalan) });
      // D7b: yeniden yazılan kalan aynı tüketim bağını sürdürür.
      if (soy !== null) await sorgular.tuketimSoyuYaz(db, { ...soy, miktar: bindenMetin(m - kalan), kisiId: y.kisiId, hareketId: kalanCikis });
    }
    // Lotsuz düşümün istisna kartı bağı kalan çıkışa geçer; tamamı geri alındıysa bağ düşer.
    if (istisna) await sorgular.istisnaDusumuTasi(db, h.id, kalanCikis);
    if (kalanCikis !== null) yeniler.push({ ...h, id: kalanCikis, miktar: bindenMetin(m - kalan), onayliEksi: istisna || h.onayliEksi });
    kalan -= m;
  }
  return yeniler;
}
