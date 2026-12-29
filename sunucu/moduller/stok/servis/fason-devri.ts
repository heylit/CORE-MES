import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, onayGerekli } from '#cekirdek/hata.ts';
import { kapsamdaMi, kapsamDisiysaReddet, type Kapsam } from '#cekirdek/kapsam.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { FasonBirakGovdesi, FasonBirakmasi, FasonGeriCekGovdesi, FasonTasimaCevabi, FasonTasiCevabi, FasonTasiGovdesi, FasonTeslimAlGovdesi, GoturulenAyrintisi, IstasyonSepetiSatiri, KaliteDurumu, SayimKomutu, TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonlar as tumIstasyonlar } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirAdimlari, emriStoktanOnceKilitle, emrinBirlesmisKollari, fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import { acikMiktarlar, basilacakEtiket, devirlereDagit, goturuleneUzanirMi, sigdir } from '../fason-devri-kurallar.ts';
import { type AdimBirakmalari, adetMiktari, binde, bindenMetin, CIZILI_ALAN_DEGIL, FASON_ICIN_TASINDI, planaSayilirMi, tamAdetSayisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { FasonDevriHam, FasonDevriOlayiHam } from '../sorgular.ts';
import { sevkiyatAlanlari } from './depo.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { satirinAcikEtiketleri } from './etiket-payi.ts';
import { type Durus, type FasonIsi, fasonIsi, type Kaynak, kaynaklariOku } from './fason-tasima.ts';
import { belgeNo, korumali } from './ortak.ts';
import { adimRotaYerleri } from './rota-yeri.ts';
import { kapsamOku, teslimOku } from './teslim.ts';
import { teslimLotu } from './teslim-etiketi.ts';
import { URETIM_ETIKETI_LOTLU } from './uretim-etiketi.ts';
import { teslimGonder } from './uretim.ts';

// 5415: önceki adımı biten parçayı operatör çıkış alanına bırakır ya da sevkiyat alanına götürür; ikisi de aynı kaydı (devir) açar ve parça
// depo teslim alana kadar stokta istasyondadır. Depo yetkisi olanın götürdüğü parça aynı anda teslim alınır.
export type AcikDevir = FasonDevriHam & { acik: bigint; olaylar: FasonDevriOlayiHam[] };
const topla = (l: readonly { acik: bigint }[]): bigint => l.reduce((t, d) => t + d.acik, 0n);
const adedi = (miktar: bigint, birim: string): number => Number(tamAdetSayisi(miktar, birim, 1));

// Stok hareketleriyle daralmış devirler. Yerin fasona bugün gidebilecek adediyle sınır ayrıca uygulanır (yerdekiler).
export async function izlenenAcikDevirler(db: Db): Promise<AcikDevir[]> {
  const devirler = await sorgular.izlenenDevirler(db, (await fasonIsEmirleri(db)).map((f) => f.isEmriId));
  if (devirler.length === 0) return [];
  const olaylar = await sorgular.devirOlaylari(db, devirler.map((d) => d.id));
  const islemler = await sorgular.devirSatirIslemleri(db, devirler);
  const bakiyeler = await sorgular.devirSatirBakiyeleri(db, devirler);
  const acik = acikMiktarlar(
    devirler.map((d) => ({ ...d, miktar: binde(d.miktar), isinPayi: binde(d.isinPayi) })), olaylar.map((o) => ({ ...o, miktar: binde(o.miktar) })),
    islemler.map((i) => ({ ...i, net: binde(i.net) })), new Map(bakiyeler.map((b) => [b.satir, binde(b.miktar)])));
  return devirler.map((d) => ({ ...d, acik: acik.get(d.id) ?? 0n, olaylar: olaylar.filter((o) => o.devirId === d.id) }));
}
// Yerdeki açık devirler. Karantinaya düşen, iptal edilen ya da ortak lotta başka işe ait parça yerin kalanından düşmüştür; devir onu aşmaz.
function yerdekiler(kaynak: Kaynak, isEmriId: number, izlenen: readonly AcikDevir[]): AcikDevir[] {
  const buradaki = izlenen.filter((d) => d.isEmriId === isEmriId && d.konumId === kaynak.konumId && d.malzemeId === kaynak.malzemeId && d.statuId === kaynak.statuId);
  if (buradaki.length === 0) return [];
  const aciklar = new Map(buradaki.map((d) => [d.id, d.acik]));
  for (const partiId of new Set(buradaki.map((d) => d.partiId))) {
    sigdir(aciklar, buradaki.filter((d) => d.partiId === partiId).map((d) => d.id), kaynak.lotlar.filter((l) => l.partiId === partiId).reduce((t, l) => t + l.miktar, 0n));
  }
  sigdir(aciklar, buradaki.map((d) => d.id), kaynakMiktari(kaynak));
  return buradaki.map((d) => ({ ...d, acik: aciklar.get(d.id)! })).filter((d) => d.acik > 0n);
}
const lotToplami = (k: Kaynak): bigint => k.lotlar.reduce((t, l) => t + l.miktar, 0n);
const kaynakMiktari = (k: Kaynak): bigint => (k.hepsi ? lotToplami(k) : adetMiktari(BigInt(k.kalan) * 1000n, k.birim));
export interface FasonYeri extends Kaynak { devirler: AcikDevir[]; birakilabilir: number }
// Adımın parçasının durduğu yerler: bırakılmış, bırakılmamış ve alandaki.
export async function fasonYerleri(db: Db, f: FasonIsi, izlenen: readonly AcikDevir[]): Promise<{ yerler: FasonYeri[]; alanda: number; gidecek: number }> {
  const { kaynaklar, alanda, gidecek } = await kaynaklariOku(db, f);
  return {
    alanda, gidecek,
    yerler: kaynaklar.map((k) => { const devirler = yerdekiler(k, f.isEmriId, izlenen); return { ...k, devirler, birakilabilir: Math.max(0, k.kalan - adedi(topla(devirler), k.birim)) }; }),
  };
}
// Bir bırakmanın lotları ekranda ve teslim almada tek satırdır.
export function birakmalaraAyir(yer: Pick<FasonYeri, 'devirler' | 'birim'>): { devirler: AcikDevir[]; adet: number }[] {
  return [...new Set(yer.devirler.map((d) => d.birakmaKimligi))].map((k) => { const devirler = yer.devirler.filter((d) => d.birakmaKimligi === k); return { devirler, adet: adedi(topla(devirler), yer.birim) }; })
    .filter((b) => b.adet > 0);
}
const birakmaIdsi = async (db: Db, d: AcikDevir): Promise<{ id: number; no: string; miktar: bigint }> => {
  const hepsi = await sorgular.birakmaninDevirleri(db, d.birakmaKimligi);
  return { id: hepsi[0]!.id, no: hepsi[0]!.no, miktar: hepsi.reduce((t, x) => t + binde(x.miktar), 0n) };
};
export async function yerdekiBirakmalar(db: Db, k: Kullanici, yerler: readonly FasonYeri[], yerAdi: (konumId: number) => { ad: string; istasyonId: number | null }, istasyonKapsaminda: (istasyonId: number | null) => boolean): Promise<FasonBirakmasi[]> {
  const birakmalar = yerler.flatMap((y) => birakmalaraAyir(y).map((b) => ({ ...b, yer: y })));
  if (birakmalar.length === 0) return [];
  const alanlar = new Map((await sevkiyatAlanlari(db)).map((a) => [a.konumId, a]));
  const hedefler = new Map((await sorgular.teslimUclari(db, birakmalar.flatMap((b) => (b.devirler[0]!.hedefKonumId === null ? [] : [b.devirler[0]!.hedefKonumId])))).map((u) => [u.konumId, u]));
  const kisiler = await kisiAdlari(db, birakmalar.map((b) => b.devirler[0]!.kisiId));
  const etiketNolari = new Map((await sorgular.uretimEtiketleriBul(db, birakmalar.flatMap((b) => b.devirler.flatMap((d) => (d.etiketId === null ? [] : [d.etiketId]))))).map((e) => [e.id, e.no]));
  const sonuc: FasonBirakmasi[] = [];
  for (const b of birakmalar) {
    const d = b.devirler[0]!;
    const bas = await birakmaIdsi(db, d);
    const { ad, istasyonId } = yerAdi(d.konumId);
    const hedef = d.hedefKonumId === null ? null : hedefler.get(d.hedefKonumId);
    const eksikler = b.devirler.flatMap((x) => x.olaylar).filter((o) => o.eksikMiktar !== null).sort((x, y) => y.id - x.id);
    sonuc.push({
      id: bas.id, no: bas.no, konumId: d.konumId, istasyonId, yerAd: ad, malzemeId: d.malzemeId, statuId: d.statuId,
      hedef: hedef == null ? null : { konumId: hedef.konumId, ad: hedef.ad ?? hedef.kod, yer: alanlar.get(hedef.konumId)?.yer ?? null },
      ilkAdet: adedi(bas.miktar, b.yer.birim), adet: b.adet, alinan: adedi(b.devirler.flatMap((x) => x.olaylar).filter((o) => o.tur === 'alindi').reduce((t, o) => t + binde(o.miktar), 0n), b.yer.birim),
      eksikNedeni: eksikler[0]?.neden ?? null, kisiAd: kisiler.get(d.kisiId) ?? null, zaman: d.zaman,
      etiketler: [...new Set(b.devirler.flatMap((x) => (x.etiketId === null ? [] : [etiketNolari.get(x.etiketId)!])))],
      geriCekilir: d.kisiId === k.id || istasyonKapsaminda(istasyonId), alinir: islemVarMi(k, 'stok.transfer'),
    });
  }
  return sonuc;
}
const parcaAnahtari = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}:${String(x.statuId ?? 0)}`;
// Depo listesi için: teslim alınmayı bekleyen parçası olan adımlar.
export async function bekleyenBirakmalar(db: Db, k: Kullanici): Promise<Map<number, AdimBirakmalari>> {
  const izlenen = (await izlenenAcikDevirler(db)).filter((d) => d.acik > 0n);
  const sonuc = new Map<number, AdimBirakmalari>();
  if (izlenen.length === 0) return sonuc;
  const alinabilir = (await sevkiyatAlanlari(db)).length > 0;
  for (const isEmriId of new Set(izlenen.map((d) => d.isEmriId))) {
    const f = await fasonIsi(db, isEmriId);
    const { yerler } = await fasonYerleri(db, f, izlenen);
    const uclar = new Map((await sorgular.teslimUclari(db, yerler.map((y) => y.konumId))).map((u) => [u.konumId, u]));
    const l = await yerdekiBirakmalar(db, k, yerler, (konumId) => { const u = uclar.get(konumId)!; return { ad: u.ad ?? u.kod, istasyonId: u.istasyonId }; }, () => false);
    if (l.length === 0) continue;
    sonuc.set(isEmriId, {
      birakmalar: l.map((b) => ({ ...b, parca: parcaAnahtari(b), yer: b.yerAd, hedefYeri: b.hedef === null ? null : [b.hedef.ad, b.hedef.yer].filter(Boolean).join(', ') })).sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman)),
      bosta: yerler.map((y) => ({ parca: parcaAnahtari(y), adet: y.birakilabilir })), alinabilir, firmaVar: f.firmaId !== null,
    });
  }
  return sonuc;
}
// 5415 D8.8: teslim alınmayı bekleyen bırakmalar, kademeli uyarının kaydı olarak. Kimlik bırakmanınkidir: çok lotlu bırakma tek uyarıdır, eksik
// alınanın kalanı aynı kayıtta sürer. alinabilir: çizili sevkiyat alanı ya da firma var; ikisi de yoksa depo bir şey yapamaz.
export interface TeslimBekleyenBirakma {
  birakmaKimligi: string; no: string; uretimEmriId: number; emirNo: string; opNo: number; adim: string | null; yer: string; adet: number; zaman: string; isMerkeziId: number | null; alinabilir: boolean;
}
export async function teslimBekleyenBirakmalar(db: Db): Promise<TeslimBekleyenBirakma[]> {
  const izlenen = (await izlenenAcikDevirler(db)).filter((d) => d.acik > 0n);
  if (izlenen.length === 0) return [];
  const alanVar = (await sevkiyatAlanlari(db)).length > 0;
  const isMerkezi = new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const sonuc: TeslimBekleyenBirakma[] = [];
  for (const isEmriId of new Set(izlenen.map((d) => d.isEmriId))) {
    const f = await fasonIsi(db, isEmriId);
    const { yerler } = await fasonYerleri(db, f, izlenen);
    const uclar = new Map((await sorgular.teslimUclari(db, yerler.map((y) => y.konumId))).map((u) => [u.konumId, u]));
    for (const y of yerler) for (const b of birakmalaraAyir(y)) {
      const d = b.devirler[0]!, u = uclar.get(y.konumId)!;
      sonuc.push({
        birakmaKimligi: d.birakmaKimligi, no: (await birakmaIdsi(db, d)).no, uretimEmriId: f.uretimEmriId, emirNo: f.emirNo, opNo: f.opNo, adim: f.adim, yer: u.ad ?? u.kod, adet: b.adet, zaman: d.zaman,
        isMerkeziId: u.istasyonId === null ? null : isMerkezi.get(u.istasyonId) ?? null, alinabilir: alanVar || f.firmaId !== null,
      });
    }
  }
  return sonuc;
}
// İstasyon sepetinin satırlarına bırakılmış parçayı yazar. Bir bırakma birden çok lottan olabilir; ilk lotunun satırında durur, aynı parçanın
// öteki satırı yalnız bırakılabilir adedi söyler.
export async function sepeteBirakmaYaz(db: Db, k: Kullanici, istasyonId: number, satirlar: readonly IstasyonSepetiSatiri[]): Promise<IstasyonSepetiSatiri[]> {
  const isEmirleri = [...new Set(satirlar.flatMap((x) => (x.sonrakiAdim?.fason === undefined ? [] : [x.sonrakiAdim.fason.isEmriId])))];
  if (isEmirleri.length === 0 || (await sorgular.izlenenDevirler(db, isEmirleri)).length === 0) return [...satirlar];
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  const izlenen = (await izlenenAcikDevirler(db)).filter((d) => d.acik > 0n);
  const { kapsam, isMerkezi } = await kapsamOkuyucu(db, k);
  const sonuc = [...satirlar];
  for (const isEmriId of isEmirleri.filter((id) => izlenen.some((d) => d.isEmriId === id && d.konumId === konumId))) {
    const yerler = (await fasonYerleri(db, await fasonIsi(db, isEmriId), izlenen)).yerler.filter((y) => y.konumId === konumId && y.devirler.length > 0);
    for (const y of yerler) {
      const [u] = await sorgular.teslimUclari(db, [y.konumId]);
      const birakmalar = await yerdekiBirakmalar(db, k, [y], () => ({ ad: u!.ad ?? u!.kod, istasyonId }), () => kapsamdaMi(kapsam, isMerkezi.get(istasyonId) ?? null));
      const ilkLotlar = birakmalaraAyir(y).map((b) => b.devirler[0]!.partiId);
      const buradaki = (x: IstasyonSepetiSatiri): boolean => x.sonrakiAdim?.fason?.isEmriId === isEmriId && x.malzemeId === y.malzemeId && x.statuId === y.statuId && planaSayilirMi(x.kaliteDurumu ?? 'serbest');
      const kalan = birakmalar.map((b, i) => ({ b, partiId: ilkLotlar[i] ?? null }));
      const sira = sonuc.flatMap((x, i) => (buradaki(x) ? [i] : []));
      for (const [n, i] of sira.entries()) {
        const x = sonuc[i]!;
        // Lotunun satırı kalmamış bırakma son satırda görünür; hiçbir bırakma satırsız kalmaz.
        const benim = kalan.filter((z) => z.partiId === x.partiId || n === sira.length - 1);
        for (const z of benim) kalan.splice(kalan.indexOf(z), 1);
        sonuc[i] = { ...x, sonrakiAdim: { ...x.sonrakiAdim!, fason: { ...x.sonrakiAdim!.fason!, birakilabilir: y.birakilabilir, birakmalar: benim.map((z) => z.b) } } };
      }
    }
  }
  return sonuc;
}
const kapsamOkuyucu = async (db: Db, k: Kullanici): Promise<{ kapsam: Kapsam; isMerkezi: Map<number, number | null> }> =>
  ({ kapsam: await kapsamOku(db, k.id), isMerkezi: new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId])) });

export async function fasonTasimaOku(db: Db, k: Kullanici, isEmriId: number): Promise<FasonTasimaCevabi> {
  const f = await fasonIsi(db, isEmriId);
  const { yerler, alanda } = await fasonYerleri(db, f, await izlenenAcikDevirler(db));
  const uclar = new Map((await sorgular.teslimUclari(db, yerler.map((x) => x.konumId))).map((u) => [u.konumId, u]));
  const { kapsam, isMerkezi } = await kapsamOkuyucu(db, k);
  const kapsamda = (istasyonId: number | null): boolean => istasyonId !== null && kapsamdaMi(kapsam, isMerkezi.get(istasyonId) ?? null);
  const ad = (konumId: number): string => { const u = uclar.get(konumId)!; return `${u.ad ?? u.kod}${u.tur === 'sevkiyat' ? ' (haritada çizili değil)' : ''}`; };
  const birakmalar = await yerdekiBirakmalar(db, k, yerler, (konumId) => ({ ad: ad(konumId), istasyonId: uclar.get(konumId)!.istasyonId }), kapsamda);
  const lotlar: string[][] = [];
  for (const b of yerler.flatMap((y) => birakmalaraAyir(y))) {
    const nolar = new Set<string>();
    for (const d of b.devirler) { const no = await teslimLotu(db, { partiId: d.partiId, uretimEmriId: f.uretimEmriId }); if (no !== null) nolar.add(no); }
    lotlar.push([...nolar]);
  }
  return {
    isEmriId, uretimEmriId: f.uretimEmriId, emirNo: f.emirNo, opNo: f.opNo, adim: f.adim, firmaAd: f.firmaId === null ? null : (await firmaAdlari(db, [f.firmaId])).get(f.firmaId) ?? null, alanda,
    kaynaklar: yerler.map((x) => {
      const u = uclar.get(x.konumId)!;
      const alinir = u.istasyonId !== null ? kapsamda(u.istasyonId) : u.tur === 'ara_alan' || islemVarMi(k, 'stok.transfer');
      return { konumId: x.konumId, istasyonId: u.istasyonId, ad: ad(x.konumId), malzemeId: x.malzemeId, statuId: x.statuId, dallar: x.dallar, kalan: x.kalan, birakilabilir: x.birakilabilir, alinir };
    }),
    alanlar: await sevkiyatAlanlari(db),
    birakmalar: birakmalar.map((b, i) => ({ ...b, lotlar: lotlar[i]! })),
    teslimAlir: islemVarMi(k, 'stok.transfer'),
  };
}

// Bırakma, geri çekme ve teslim alma aynı kilitleri aynı sırayla alır: emir, parçanın satırları; belge numarası ve etiket satırı en sonda.
async function kilitle(db: Db, f: FasonIsi): Promise<void> {
  await emriStoktanOnceKilitle(db, f.uretimEmriId);
  await sorgular.parcaSatirlariniKilitle(db, (await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId)).map((p) => ({ malzemeId: p.malzemeId, statuId: p.statuId })), null);
}
const kisiKimligi = (k: Kullanici, kaynakKimligi: string): string => `kisi:${String(k.id)}:${kaynakKimligi}`;
const ayniParca = (g: { kaynakKonumId: string | number; malzemeId: string | number; statuId: string | number | null }) => (x: Kaynak): boolean =>
  x.konumId === Number(g.kaynakKonumId) && x.malzemeId === Number(g.malzemeId) && x.statuId === (g.statuId === null ? null : Number(g.statuId));
async function yeriBul(db: Db, isEmriId: number, g: FasonBirakGovdesi | FasonTasiGovdesi): Promise<FasonYeri> {
  const yer = (await fasonYerleri(db, await fasonIsi(db, isEmriId), await izlenenAcikDevirler(db))).yerler.find(ayniParca(g));
  if (yer === undefined) throw cakisma('Bu yerde fasona gidecek parça kalmadı; parça az önce taşınmış ya da gönderilmiş olabilir.');
  return yer;
}
// İki kişinin aynı parçayı ayrı ayrı yazması miktardan anlaşılmaz; ekranın gördüğü adetle karşılaştırılır.
function kalaniDenetle(kalan: number, g: { gorulenKalan: number; adet: number }): void {
  if (kalan !== g.gorulenKalan) throw cakisma(`Burada şimdi ${String(kalan)} adet var, ekranınızda ${String(g.gorulenKalan)} yazıyordu. Adedi yeniden bakıp yazın.`);
  if (g.adet > kalan) throw dogrulama(`Burada ${String(kalan)} adet var; fazlası taşınamaz.`, 'adet');
}
interface Pay { partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }
// Lotların bırakılmış ve bırakılmamış payları; aynı lotun serbest satırı önce dolar.
function paylaraAyir(yer: FasonYeri): { birakilmis: Pay[]; bosta: Pay[] } {
  const acik = new Map<number | null, bigint>();
  for (const d of yer.devirler) acik.set(d.partiId, (acik.get(d.partiId) ?? 0n) + d.acik);
  const [birakilmis, bosta]: [Pay[], Pay[]] = [[], []];
  for (const l of yer.lotlar) {
    const a = acik.get(l.partiId) ?? 0n;
    const m = a < l.miktar ? a : l.miktar;
    acik.set(l.partiId, a - m);
    if (m > 0n) birakilmis.push({ ...l, miktar: m });
    if (l.miktar > m) bosta.push({ ...l, miktar: l.miktar - m });
  }
  return { birakilmis, bosta };
}
function payAl(paylar: readonly Pay[], miktar: bigint): Pay[] {
  const sonuc: Pay[] = [];
  let kalan = miktar;
  for (const p of paylar) {
    const m = p.miktar < kalan ? p.miktar : kalan;
    if (m <= 0n) continue;
    sonuc.push({ ...p, miktar: m });
    kalan -= m;
  }
  return sonuc;
}
const paylarToplami = (l: readonly Pick<Pay, 'miktar'>[]): bigint => l.reduce((t, p) => t + p.miktar, 0n);
const adedinMiktari = (adet: number, birim: string): bigint => adetMiktari(BigInt(adet) * 1000n, birim);

// İşin satırdaki parçası, en çok: görülen payına, kararı bekleyen ya da reddedilen parça da eklenir; serbest kalınca yine işindir.
async function isinPayi(db: Db, yer: Pick<Durus, 'konumId' | 'malzemeId' | 'statuId' | 'lotlar'>, partiId: number | null): Promise<bigint> {
  const kararli = (await sorgular.konumBakiyeleri(db, yer.konumId)).filter((b) => b.malzemeId === yer.malzemeId && b.statuId === yer.statuId && b.partiId === partiId && !planaSayilirMi(b.kaliteDurumu));
  return yer.lotlar.filter((l) => l.partiId === partiId).reduce((t, l) => t + l.miktar, 0n) + kararli.reduce((t, b) => t + binde(b.miktar), 0n);
}
// Devir satırları lot başına yazılır. Her lotun etiketsiz kalan parçası için üretim etiketi açılır; şartlı parçanın etiketi teslim alınınca
// teslim kaydıyla basılır (üretim etiketi serbest satırındır). alinmis: bırakılmadan teslim alınmış parçanın kaydı; etiketi teslimindir.
async function devirYaz(db: Db, k: Kullanici, f: FasonIsi, yer: FasonYeri, paylar: readonly Pay[], g: { kimlik: string; hedefKonumId: number | null; alinmis: boolean }): Promise<{ devirler: { id: number; partiId: number | null; miktar: bigint }[]; etiketler: FasonTasiCevabi['etiketler'] }> {
  const devirler: { id: number; partiId: number | null; miktar: bigint }[] = [];
  const etiketler: FasonTasiCevabi['etiketler'] = [];
  const cikisOpNo = g.alinmis ? null : await cikisAdimi(db, f, yer);
  for (const partiId of new Set(paylar.map((p) => p.partiId))) {
    const lot = paylar.filter((p) => p.partiId === partiId);
    const sira = devirler.length + 1;
    let etiketId: number | null = null;
    const serbest = paylarToplami(lot.filter((p) => p.kaliteDurumu === 'serbest'));
    if (cikisOpNo !== null && serbest > 0n) {
      const e = await etiketAc(db, k, f, { konumId: yer.konumId, malzemeId: yer.malzemeId, partiId, statuId: yer.statuId, uretimEmriId: f.uretimEmriId }, {
        birakilan: serbest, bekleyen: topla(yer.devirler.filter((d) => d.partiId === partiId)), cikisOpNo, kimlik: `${g.kimlik}:e${String(sira)}`,
      });
      etiketId = e.etiketId;
      if (e.yeni !== null) etiketler.push(e.yeni);
    }
    const miktar = paylarToplami(lot);
    const pay = await isinPayi(db, yer, partiId) - (g.alinmis ? miktar : 0n);
    const id = await sorgular.fasonDevriYaz(db, {
      birakmaKimligi: g.kimlik, sira, konumId: yer.konumId, malzemeId: yer.malzemeId, partiId, statuId: yer.statuId, uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId, opNo: f.opNo,
      adimAd: f.adim === null || f.adim.trim() === '' ? null : f.adim.trim().slice(0, 120), hedefKonumId: g.hedefKonumId, miktar: bindenMetin(miktar), isinPayi: bindenMetin(pay > 0n ? pay : 0n), birimMiktar: yer.birim, etiketId, kisiId: k.id,
    });
    devirler.push({ id, partiId, miktar });
  }
  return { devirler, etiketler };
}
async function cikisAdimi(db: Db, f: FasonIsi, yer: FasonYeri): Promise<number> {
  if (yer.dallar[0] !== undefined) return yer.dallar[0];
  const oncekiler = (await adimRotaYerleri(db, [f])).get(f.isEmriId)?.oncekiAdimlar ?? [];
  const adimlar = await emirAdimlari(db, [...new Set(oncekiler.map((a) => a.uretimEmriId))]);
  return Math.max(0, ...adimlar.filter((a) => oncekiler.some((o) => o.isEmriId === a.isEmriId)).map((a) => a.opNo));
}
async function etiketAc(db: Db, k: Kullanici, f: FasonIsi, anahtar: sorgular.UretimEtiketiAnahtari, g: { birakilan: bigint; bekleyen: bigint; cikisOpNo: number; kimlik: string }): Promise<{ etiketId: number | null; yeni: FasonTasiCevabi['etiketler'][number] | null }> {
  const kollar = await emrinBirlesmisKollari(db, anahtar.uretimEmriId);
  await sorgular.uretimEtiketiSatiriniKilitle(db, anahtar);
  const acikEtiket = (await satirinAcikEtiketleri(db, anahtar, kollar)).reduce((t, e) => t + binde(e.acik), 0n);
  const basilacak = basilacakEtiket({ birakilan: g.birakilan, bekleyen: g.bekleyen, acikEtiket: acikEtiket > 0n ? acikEtiket : 0n });
  if (basilacak === 0n) return { etiketId: (await sorgular.sonUretimEtiketi(db, anahtar, kollar))?.id ?? null, yeni: null };
  const no = await belgeNo(db, 'stok.uretim-etiketi-no', 'stok_uretim_etiketi');
  const miktar = bindenMetin(basilacak);
  const id = await sorgular.uretimEtiketiYaz(db, {
    ...anahtar, no, kaynakKimligi: g.kimlik, cikisOpNo: g.cikisOpNo, hedefOpNo: f.opNo, hedefAd: f.adim === null || f.adim.trim() === '' ? null : f.adim.trim().slice(0, 120), fason: true, miktar, kisiId: k.id,
  });
  return { etiketId: id, yeni: { id, no, miktar } };
}
// Yazılmış bırakmanın cevabı; yinelenen istek de bunu alır.
async function birakmaCevabi(db: Db, kimlik: string): Promise<FasonTasiCevabi | null> {
  const devirler = await sorgular.birakmaninDevirleri(db, kimlik);
  if (devirler.length === 0) return null;
  const etiketler: FasonTasiCevabi['etiketler'] = [];
  for (const d of devirler) { const e = await sorgular.uretimEtiketiKaynaktan(db, `${kimlik}:e${String(etiketler.length + 1)}`); if (e !== null && e.id === d.etiketId) etiketler.push({ id: e.id, no: e.no, miktar: e.miktar }); }
  return { teslimler: [], birakmaId: devirler[0]!.id, etiketler, uyari: etiketler.length > 0 && await sorgular.emirLotAkisinda(db, devirler[0]!.uretimEmriId) ? URETIM_ETIKETI_LOTLU : null };
}
async function birak(db: Db, k: Kullanici, isEmriId: number, g: FasonBirakGovdesi, hedefKonumId: number | null): Promise<FasonTasiCevabi> {
  const kimlik = kisiKimligi(k, g.kaynakKimligi);
  return korumali(async () => {
    const onceki = await birakmaCevabi(db, kimlik);
    if (onceki !== null) return onceki;
    const f = await fasonIsi(db, isEmriId);
    await kilitle(db, f);
    const beklerken = await birakmaCevabi(db, kimlik);
    if (beklerken !== null) return beklerken;
    const yer = await yeriBul(db, isEmriId, g);
    const u = (await sorgular.teslimUclari(db, [yer.konumId]))[0]!;
    if (u.istasyonId === null) throw dogrulama('Bu parça istasyonda değil; bırakılmaz, depo olduğu yerden alır.', 'kaynakKonumId');
    const { kapsam, isMerkezi } = await kapsamOkuyucu(db, k);
    kapsamDisiysaReddet(kapsam, isMerkezi.get(u.istasyonId) ?? null);
    kalaniDenetle(yer.birakilabilir, g);
    const { bosta } = paylaraAyir(yer);
    const hepsi = paylarToplami(bosta);
    const istenen = yer.hepsi && g.adet === yer.birakilabilir ? hepsi : adedinMiktari(g.adet, yer.birim);
    await devirYaz(db, k, f, yer, payAl(bosta, istenen), { kimlik, hedefKonumId, alinmis: false });
    return (await birakmaCevabi(db, kimlik))!;
  });
}
export const fasonuBirak = (db: Db, k: Kullanici, isEmriId: number, g: FasonBirakGovdesi): Promise<FasonTasiCevabi> => birak(db, k, isEmriId, g, null);

async function ciziliAlan(db: Db, hedefKonumId: string | number): Promise<number> {
  const hedef = (await sorgular.sevkiyatKonumlari(db)).find((a) => a.id === Number(hedefKonumId));
  if (hedef === undefined) throw dogrulama('Sevkiyat alanı bulunamadı ya da kapalı.', 'hedefKonumId');
  if (hedef.alanId === null) throw dogrulama(CIZILI_ALAN_DEGIL, 'hedefKonumId');
  return hedef.id;
}
// Her lotun ve kalitenin teslimi ayrıdır; kimlik sırayla türetilir, yinelenen istek ilkinden tanınır.
const teslimKimligi = (kaynakKimligi: string, i: number): string => `${kaynakKimligi}:f${String(i + 1)}`;
async function yazilanTeslimler(db: Db, k: Kullanici, kaynakKimligi: string): Promise<FasonTasiCevabi | null> {
  const teslimler: FasonTasiCevabi['teslimler'] = [];
  for (;;) {
    const t = await sorgular.teslimKaynaktan(db, kisiKimligi(k, teslimKimligi(kaynakKimligi, teslimler.length)).slice(0, 120));
    if (!t) return teslimler.length === 0 ? null : { teslimler, birakmaId: null, etiketler: [], uyari: null };
    teslimler.push((await teslimOku(db, t.id)).teslim);
  }
}
async function alanaTeslimEt(db: Db, k: Kullanici, f: FasonIsi, yer: FasonYeri, paylar: readonly Pay[], hedefKonumId: number, kaynakKimligi: string): Promise<{ teslimler: FasonTasiCevabi['teslimler']; lotTeslimi: Map<number | null, number> }> {
  const teslimler: FasonTasiCevabi['teslimler'] = [];
  const lotTeslimi = new Map<number | null, number>();
  for (const l of paylar) {
    const c = await teslimGonder(db, k, {
      malzemeId: yer.malzemeId, miktar: bindenMetin(l.miktar), partiId: l.partiId, statuId: yer.statuId, kaliteDurumu: l.kaliteDurumu, kaynak: { konumId: yer.konumId },
      hedef: { konumId: hedefKonumId }, uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId, birak: true, kartOnayi: true, not: FASON_ICIN_TASINDI, kaynakKimligi: teslimKimligi(kaynakKimligi, teslimler.length),
    });
    if (!lotTeslimi.has(l.partiId)) lotTeslimi.set(l.partiId, c.teslim.id);
    teslimler.push(c.teslim, ...c.ekTeslimler ?? []);
  }
  return { teslimler, lotTeslimi };
}
// Aynı lot ve kalitenin iki payı tek teslimdir.
const birlestir = (paylar: readonly Pay[]): Pay[] => {
  const sonuc: Pay[] = [];
  for (const p of paylar) {
    const ayni = sonuc.find((x) => x.partiId === p.partiId && x.kaliteDurumu === p.kaliteDurumu);
    if (ayni === undefined) sonuc.push({ ...p }); else ayni.miktar += p.miktar;
  }
  return sonuc;
};
export async function alindiYaz(db: Db, k: Pick<Kullanici, 'id'>, devirler: readonly { id: number; partiId: number | null; acik: bigint }[], alinanlar: readonly Pick<Pay, 'partiId' | 'miktar'>[], lotTeslimi: ReadonlyMap<number | null, number>, g: { kimlik: string; elle: boolean; eksikNedeni: string | null }): Promise<void> {
  for (const partiId of new Set(devirler.map((d) => d.partiId))) {
    const buradaki = devirler.filter((d) => d.partiId === partiId);
    const dagilim = new Map(devirlereDagit(buradaki, paylarToplami(alinanlar.filter((p) => p.partiId === partiId))).map((x) => [x.devir.id, x.miktar]));
    for (const d of buradaki) {
      const miktar = dagilim.get(d.id) ?? 0n;
      const eksik = g.eksikNedeni === null ? 0n : d.acik - miktar;
      if (miktar === 0n && eksik === 0n) continue;
      await sorgular.fasonDevriOlayiYaz(db, {
        devirId: d.id, tur: 'alindi', miktar: bindenMetin(miktar), eksikMiktar: eksik > 0n ? bindenMetin(eksik) : null, neden: eksik > 0n ? g.eksikNedeni : null, elle: g.elle,
        teslimId: miktar > 0n ? lotTeslimi.get(partiId) ?? null : null, kaynakKimligi: g.kimlik, kisiId: k.id,
      });
    }
  }
}
export async function fasonuAlanaTasi(db: Db, k: Kullanici, isEmriId: number, g: FasonTasiGovdesi): Promise<FasonTasiCevabi> {
  const teslimAlir = islemVarMi(k, 'stok.transfer');
  const kimlik = kisiKimligi(k, g.kaynakKimligi);
  const yazilan = async (): Promise<FasonTasiCevabi | null> => await yazilanTeslimler(db, k, g.kaynakKimligi) ?? birakmaCevabi(db, kimlik);
  const onceki = await yazilan();
  if (onceki !== null) return onceki;
  const f = await fasonIsi(db, isEmriId);
  const hedefKonumId = await ciziliAlan(db, g.hedefKonumId);
  const istasyonda = (await sorgular.teslimUclari(db, [Number(g.kaynakKonumId)]))[0]?.istasyonId != null;
  if (!teslimAlir && istasyonda) return birak(db, k, isEmriId, g, hedefKonumId);
  await kilitle(db, f);
  const beklerken = await yazilan();
  if (beklerken !== null) return beklerken;
  const yer = await yeriBul(db, isEmriId, g);
  // İstasyondan götüren kişi yalnız bırakmadığını götürür; depo listesinden alan bırakılmışı da alır, önce bırakılan kapanır.
  const hepsinden = g.birakilmislar ?? !istasyonda;
  const kalan = hepsinden ? yer.kalan : yer.birakilabilir;
  kalaniDenetle(kalan, g);
  const { birakilmis, bosta } = paylaraAyir(yer);
  const sirali = hepsinden ? [...birakilmis, ...bosta] : bosta;
  const alinan = payAl(sirali, yer.hepsi && g.adet === kalan ? paylarToplami(sirali) : adedinMiktari(g.adet, yer.birim));
  const birakilandan = hepsinden ? payAl(birakilmis, paylarToplami(alinan)) : [];
  const dogrudan = payAl(bosta, paylarToplami(alinan) - paylarToplami(birakilandan));
  const { teslimler, lotTeslimi } = await alanaTeslimEt(db, k, f, yer, birlestir(alinan), hedefKonumId, g.kaynakKimligi);
  const olay = { kimlik, elle: true, eksikNedeni: null };
  if (birakilandan.length > 0) await alindiYaz(db, k, yer.devirler, birakilandan, lotTeslimi, olay);
  // Hiç bırakılmadan alınan parçanın kaydı da tutulur: geçmiş kimin aldığını tek yerden okur.
  if (istasyonda && dogrudan.length > 0) {
    const { devirler } = await devirYaz(db, k, f, yer, dogrudan, { kimlik, hedefKonumId, alinmis: true });
    await alindiYaz(db, k, devirler.map((d) => ({ ...d, acik: d.miktar })), dogrudan, lotTeslimi, olay);
  }
  return { teslimler, birakmaId: null, etiketler: [], uyari: null };
}

// Okutulan etiketlerin lotları, okutma sırasıyla. Etiket lotuyla ya da numarasıyla gelir; bırakmada olmayan kod sırayı değiştirmez.
async function okutulanLotlar(db: Db, uretimEmriId: number, devirler: readonly AcikDevir[], okutulanlar: readonly string[]): Promise<(number | null)[]> {
  if (okutulanlar.length === 0 || new Set(devirler.map((d) => d.partiId)).size < 2) return [];
  const nolar = new Map((await sorgular.uretimEtiketleriBul(db, devirler.flatMap((d) => (d.etiketId === null ? [] : [d.etiketId])))).map((e) => [e.id, e.no]));
  const lotlar = new Map<number | null, string | null>();
  for (const partiId of new Set(devirler.map((d) => d.partiId))) lotlar.set(partiId, await teslimLotu(db, { partiId, uretimEmriId }));
  return [...new Set(okutulanlar.flatMap((o) => devirler.filter((d) => lotlar.get(d.partiId) === o || (d.etiketId !== null && nolar.get(d.etiketId) === o)).map((d) => d.partiId)))];
}
async function birakmayiKilitle(db: Db, id: number): Promise<{ ilk: FasonDevriHam; f: FasonIsi }> {
  const ilk = await sorgular.devirBul(db, id);
  if (ilk === null) throw bulunamadi('Bırakma kaydı bulunamadı.');
  const f = await fasonIsi(db, ilk.isEmriId);
  await kilitle(db, f);
  return { ilk, f };
}
// Bırakmanın yeri ve açık kalanı; kilit alındıktan sonra okunur.
async function birakmayiBul(db: Db, { ilk, f }: { ilk: FasonDevriHam; f: FasonIsi }, gorulenKalan: number): Promise<{ yer: FasonYeri; devirler: AcikDevir[]; adet: number }> {
  const { yerler } = await fasonYerleri(db, f, await izlenenAcikDevirler(db));
  for (const yer of yerler) {
    const b = birakmalaraAyir(yer).find((x) => x.devirler[0]!.birakmaKimligi === ilk.birakmaKimligi);
    if (b === undefined) continue;
    if (b.adet !== gorulenKalan) throw cakisma(`Bu bırakmadan ${String(b.adet)} adet bekliyor, ekranınızda ${String(gorulenKalan)} yazıyordu. Adedi yeniden bakıp yazın.`);
    return { yer, ...b };
  }
  throw cakisma('Bu bırakmada bekleyen parça kalmadı; az önce teslim alınmış ya da geri çekilmiş olabilir.');
}
export async function fasonuGeriCek(db: Db, k: Kullanici, id: number, g: FasonGeriCekGovdesi): Promise<{ adet: number }> {
  const kimlik = kisiKimligi(k, g.kaynakKimligi);
  const yazildi = async (): Promise<boolean> => (await sorgular.kaynaktanDevirOlaylari(db, kimlik)).length > 0;
  if (await yazildi()) return { adet: g.gorulenKalan };
  const kilitli = await birakmayiKilitle(db, id);
  if (await yazildi()) return { adet: g.gorulenKalan };
  const { devirler, adet } = await birakmayiBul(db, kilitli, g.gorulenKalan);
  if (devirler[0]!.kisiId !== k.id) {
    const { kapsam, isMerkezi } = await kapsamOkuyucu(db, k);
    const u = (await sorgular.teslimUclari(db, [devirler[0]!.konumId]))[0];
    kapsamDisiysaReddet(kapsam, u?.istasyonId == null ? null : isMerkezi.get(u.istasyonId) ?? null);
  }
  for (const d of devirler) await sorgular.fasonDevriOlayiYaz(db, { devirId: d.id, tur: 'geri_cekildi', miktar: bindenMetin(d.acik), kaynakKimligi: kimlik, kisiId: k.id });
  return { adet };
}
export const FASON_EKSIK_NEDENSIZ = 'Bırakılandan az alıyorsunuz; nedenini yazın.';
export async function fasonuTeslimAl(db: Db, k: Kullanici, id: number, g: FasonTeslimAlGovdesi): Promise<FasonTasiCevabi> {
  const kimlik = kisiKimligi(k, g.kaynakKimligi);
  const yazilan = async (): Promise<FasonTasiCevabi | null> => await yazilanTeslimler(db, k, g.kaynakKimligi)
    ?? ((await sorgular.kaynaktanDevirOlaylari(db, kimlik)).length > 0 ? { teslimler: [], birakmaId: null, etiketler: [], uyari: null } : null);
  const onceki = await yazilan();
  if (onceki !== null) return onceki;
  if (g.alinan > g.gorulenKalan) throw dogrulama(`${String(g.gorulenKalan)} adet bırakılmış; fazlası alınamaz.`, 'alinan');
  if (g.alinan < g.gorulenKalan && g.neden === null) throw dogrulama(FASON_EKSIK_NEDENSIZ, 'neden');
  const hedefKonumId = await ciziliAlan(db, g.hedefKonumId);
  const kilitli = await birakmayiKilitle(db, id);
  const beklerken = await yazilan();
  if (beklerken !== null) return beklerken;
  const { f } = kilitli;
  const { yer, devirler } = await birakmayiBul(db, kilitli, g.gorulenKalan);
  const once = await okutulanLotlar(db, f.uretimEmriId, devirler, g.okutulanlar ?? []);
  const sirasi = (p: Pay): number => { const i = once.indexOf(p.partiId); return i < 0 ? once.length : i; };
  const buBirakma = paylaraAyir({ ...yer, devirler }).birakilmis.sort((a, b) => sirasi(a) - sirasi(b));
  const alinanlar = payAl(buBirakma, g.alinan === g.gorulenKalan ? paylarToplami(buBirakma) : adedinMiktari(g.alinan, yer.birim));
  const { teslimler, lotTeslimi } = await alanaTeslimEt(db, k, f, yer, alinanlar, hedefKonumId, g.kaynakKimligi);
  await alindiYaz(db, k, devirler, alinanlar, lotTeslimi, { kimlik, elle: !g.okutuldu, eksikNedeni: g.alinan < g.gorulenKalan ? g.neden : null });
  return { teslimler, birakmaId: null, etiketler: [], uyari: null };
}

// Yerden götürülmüş, teslim alınmamış miktar, satır (malzeme, statü, lot) başına.
export interface GoturulenSatir { malzemeId: number; statuId: number | null; partiId: number | null; miktar: bigint; birim: string }
export async function goturulenler(db: Db, konumId: number): Promise<GoturulenSatir[]> {
  if (!await sorgular.goturulenVarMi(db, konumId)) return [];
  const sonuc: GoturulenSatir[] = [];
  for (const d of (await izlenenAcikDevirler(db)).filter((x) => x.konumId === konumId && x.hedefKonumId !== null && x.acik > 0n)) {
    const ayni = sonuc.find((x) => x.malzemeId === d.malzemeId && x.statuId === d.statuId && x.partiId === d.partiId);
    if (ayni === undefined) sonuc.push({ malzemeId: d.malzemeId, statuId: d.statuId, partiId: d.partiId, miktar: d.acik, birim: d.birimMiktar }); else ayni.miktar += d.acik;
  }
  return sonuc;
}
// azalan: işlemin satırdan düşeceği miktar; lotu verilmeyen işlem hangi lottan alacağını sonra seçer, malzemenin bütün satırlarına bakılır.
export async function goturuleniSor(db: Db, konumId: number, onayli: boolean | undefined, azalanlar: (satirlar: readonly sorgular.BakiyeHam[]) => readonly { malzemeId: number; statuId: number | null; partiId?: number | null; azalan: bigint }[]): Promise<void> {
  if (onayli === true) return;
  const goturulen = await goturulenler(db, konumId);
  if (goturulen.length === 0) return;
  const bakiyeler = await sorgular.konumBakiyeleri(db, konumId);
  const azalan = azalanlar(bakiyeler);
  let adet = 0;
  for (const g of goturulen) {
    const satirda = (x: { malzemeId: number; statuId: number | null; partiId?: number | null }): boolean => x.malzemeId === g.malzemeId && x.statuId === g.statuId && (x.partiId === undefined || x.partiId === g.partiId);
    const dusecek = azalan.filter(satirda).reduce((t, x) => t + x.azalan, 0n);
    if (goturuleneUzanirMi({ bakiye: bakiyeler.filter(satirda).reduce((t, b) => t + binde(b.miktar), 0n), azalan: dusecek, goturulen: g.miktar })) adet += adedi(g.miktar, g.birim);
  }
  if (adet > 0) throw onayGerekli(goturulenIletisi(adet), { goturulen: { adet } } satisfies GoturulenAyrintisi);
}
const goturulenIletisi = (adet: number): string => `${String(adet)} adet sevkiyat alanına götürüldü, depo teslim almadı. Bu işlem o parçayı da azaltıyor; önce depo teslim alsın ya da götüren geri çeksin.`;
const kimlikYa = (x: string | number | null | undefined): number | null => (x === null || x === undefined ? null : Number(x));
export const sayimdaGoturuleniSor = (db: Db, g: SayimKomutu): Promise<void> => goturuleniSor(db, Number(g.konumId), g.goturulenOnayi, (bakiyeler) => g.satirlar.map((s) => {
  const satir = { malzemeId: Number(s.malzemeId), statuId: kimlikYa(s.statuId), partiId: kimlikYa(s.partiId) };
  const b = bakiyeler.find((x) => x.malzemeId === satir.malzemeId && x.statuId === satir.statuId && x.partiId === satir.partiId && x.kaliteDurumu === (s.kaliteDurumu ?? 'serbest'));
  return { ...satir, azalan: b === undefined ? 0n : binde(b.miktar) - binde(s.beklenenYolda ?? '0') - binde(s.sayilanMiktar) };
}));
export const cikistaGoturuleniSor = (db: Db, konumId: string | number, g: { malzemeId: string | number; partiId?: string | number | null | undefined; statuId?: string | number | null | undefined; miktar: string; goturulenOnayi?: boolean | undefined }): Promise<void> =>
  goturuleniSor(db, Number(konumId), g.goturulenOnayi, () => [{ malzemeId: Number(g.malzemeId), statuId: kimlikYa(g.statuId), ...(g.partiId === undefined ? {} : { partiId: kimlikYa(g.partiId) }), azalan: binde(g.miktar) }]);
export async function gonderimdeGoturuleniSor(db: Db, g: TeslimGonderGovdesi): Promise<void> {
  if (g.akis !== undefined || g.goturulenOnayi === true) return;
  const konumId = 'konumId' in g.kaynak ? Number(g.kaynak.konumId) : await sorgular.istasyonKonumu(db, Number(g.kaynak.istasyonId));
  if (konumId !== null) await cikistaGoturuleniSor(db, konumId, g);
}
