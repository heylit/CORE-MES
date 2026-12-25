import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { binde, kapaliIsFazlaIletisi, kapaliIsHamIletisi, kartPayliSatir } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { emirAilesi } from './kol-emri.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { depoIstasyonlari } from './rafa.ts';
import { eksiToplamlari, emirNetleri, emirsizSatirlariBol, konumdakiSerbest, ortulenleriyle, ucHane, type PaySatiri, type RezervPayi } from './rezerv-emri.ts';

// 4979: kapanmış (bitmiş, iptal) emir açık emirlerin paylaşımına girmez; yalnız statüde duran eksisini kapatacak kendi parçasını taşıyabilir. Sınır
// üç yerden gelir: eksisi, yola çıkardığı düşülmüş (hangi satırdan çıkmışsa); gönderilen satırdaki kendi parçası, oradan yola çıkardığı düşülmüş;
// açık emirlerin satırdaki kendi parçasından kalan (emirsiz giden parça emrin netinden düşmez, net tek başına yetmez). Kendi parçası, geldiği
// emirlerin adıyla duran ve onların eksisine gerekmeyen kısmı da kapsar (4980). Eksisini kapatan parça statünün toplamını değiştirmez; bu yüzden
// toplam ayrılanla yeniden karşılaştırılmaz, yoksa başka emrin eksisi bu parçayı da tutardı.
export type KapaliIs = 'bitti' | 'iptal';
type Bolunmus = BakiyeHam & RezervPayi & { yolda: string };
const art = (x: bigint): bigint => (x > 0n ? x : 0n);
const kucuk = (...l: bigint[]): bigint => l.reduce((a, b) => (b < a ? b : a));
const hal = (x: { malzemeId: number; statuId: number | null }): string => [x.malzemeId, x.statuId].join(':');
const topla = (m: Map<string, bigint>, k: string, x: bigint): unknown => m.set(k, (m.get(k) ?? 0n) + x);
interface KapaliPaylar {
  isler: (x: BakiyeHam) => { id: number; durum: KapaliIs }[];
  // Satırın payı; verilmiş paylar (ver) düşülmüş: aynı eksi iki satırda, aynı parça iki işte görünmez.
  pay: (emir: number, bolum: readonly Bolunmus[]) => bigint;
  ver: (emir: number, bolum: readonly Bolunmus[], miktar: bigint) => void;
  // Açık emrin payından bitmiş işe verilebilecek olan: ayrılanı kendi parçasını aşıyorsa payı kapanmış emrin parçasını da kapsar.
  asan: (x: Bolunmus) => bigint;
}
async function kapaliPaylari(db: Db, satirlar: readonly Bolunmus[]): Promise<KapaliPaylar | null> {
  const lotsuzlar = await lotsuzEksiler(db, [...new Set(satirlar.map((x) => x.malzemeId))]);
  const eksililer = [...new Set(lotsuzlar.flatMap((x) => [...x.eksiler.keys()]))].sort((a, b) => a - b);
  if (eksililer.length === 0) return null;
  const durumlar = await emirDurumlari(db, eksililer);
  const kapali = eksililer.flatMap((id) => { const durum = durumlar.get(id); return durum === 'bitti' || durum === 'iptal' ? [{ id, durum }] : []; });
  if (kapali.length === 0) return null;
  const paylilar = satirlar.flatMap((x) => (x.rezervPayi === true && x.uretimEmriId !== null ? [x.uretimEmriId] : []));
  const aile = await emirAilesi(db, [...new Set([...eksililer, ...paylilar])]);
  const eksiler = new Map<string, Map<number, bigint>>();
  for (const x of lotsuzlar) eksiler.set(hal(x), eksiToplamlari(lotsuzlar.filter((y) => hal(y) === hal(x))));
  const malzemeler = [...new Set(lotsuzlar.filter((x) => kapali.some((k) => x.eksiler.has(k.id))).map((x) => x.malzemeId))];
  const netler = await emirNetleri(db, malzemeler, [...new Set([...eksililer, ...paylilar, ...aile.uyeler])], aile.ustleri);
  const duranlar: PaySatiri[] = [];
  for (const m of malzemeler) duranlar.push(...ortulenleriyle((await sorgular.malzemeBakiyeleri(db, m)).filter((x) => x.statuId !== null && x.kaliteDurumu === 'serbest'), lotsuzlar.filter((y) => y.malzemeId === m)));
  const [verilenEksi, verilenParca, verilenArtan, verilenSatir] = [new Map<string, bigint>(), new Map<string, bigint>(), new Map<string, bigint>(), new Map<string, bigint>()];
  const satirdaki = (e: number, x: PaySatiri): bigint => { const { net, yolda } = netler(x, e); return art(net - yolda); };
  const acigi = (e: number, x: PaySatiri): bigint => {
    const yolda = duranlar.reduce((t, y) => (hal(y) === hal(x) ? t + netler(y, e).yolda : t), 0n);
    return art((eksiler.get(hal(x))?.get(e) ?? 0n) - yolda);
  };
  const artani = (e: number, x: PaySatiri): bigint => art(duranlar.reduce((t, y) => (hal(y) === hal(x) ? t + satirdaki(e, y) : t), 0n) - acigi(e, x));
  // Emrin satırdaki kendi parçası, sonra geldiği emirlerin adıyla duranlar: [kimin adıyla, ne kadar].
  const parcalari = (e: number, x: PaySatiri): [number, bigint][] => [e, ...aile.ustleri(e)].map((k) => {
    const duran = art(satirdaki(k, x) - (verilenParca.get(`${String(x.id)}:${String(k)}`) ?? 0n));
    return [k, k === e ? duran : kucuk(duran, art(artani(k, x) - (verilenArtan.get(`${hal(x)}:${String(k)}`) ?? 0n)))];
  });
  const asan = (x: Bolunmus): bigint =>
    art(binde(x.miktar) - [x.uretimEmriId!, ...aile.ustleri(x.uretimEmriId!)].reduce((t, e) => t + satirdaki(e, x), 0n));
  return {
    isler: (x) => kapali.filter((k) => eksiler.get(hal(x))?.has(k.id) === true),
    pay: (e, bolum) => {
      const x = bolum[0]!;
      const kalan = bolum.reduce((t, y) => t + (y.rezervPayi === true ? asan(y) : binde(y.miktar)), 0n) - (verilenSatir.get(String(x.id)) ?? 0n);
      return art(kucuk(acigi(e, x) - (verilenEksi.get(`${hal(x)}:${String(e)}`) ?? 0n), parcalari(e, x).reduce((t, [, m]) => t + m, 0n), kalan));
    },
    ver: (e, bolum, miktar) => {
      const x = bolum[0]!;
      let kalan = miktar;
      for (const [k, m] of parcalari(e, x)) {
        const al = kucuk(m, kalan);
        kalan -= al;
        topla(verilenParca, `${String(x.id)}:${String(k)}`, al);
        if (k !== e) topla(verilenArtan, `${hal(x)}:${String(k)}`, al);
      }
      topla(verilenEksi, `${hal(x)}:${String(e)}`, miktar);
      topla(verilenSatir, String(x.id), miktar);
    },
    asan,
  };
}
export interface KaynakSatiri { konumId: number; partiId: number | null; kalite: KaliteDurumu }
// null: işin bu hâlde açık eksisi yok. 0: eksisi var ama buradaki parça onu kapatmaz (yoldaki kapatacak, ya da parça onun değil).
export async function kapaliEmrinPayi(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, k: KaynakSatiri): Promise<bigint | null> {
  if (k.kalite !== 'serbest') return null;
  const kaynak = (await konumdakiSerbest(db, k.konumId)).filter((x) => x.malzemeId === malzemeId && x.partiId === k.partiId && x.statuId === statuId && x.kaliteDurumu === 'serbest');
  if (kaynak.length === 0) return null;
  const bolum = await emirsizSatirlariBol(db, kaynak);
  const paylar = await kapaliPaylari(db, bolum);
  return paylar !== null && paylar.isler(kaynak[0]!).some((x) => x.id === uretimEmriId) ? paylar.pay(uretimEmriId, bolum) : null;
}
// 5000: yer değiştiren gönderimde kapanmış emrin sınırı eksisidir; fazlası gittiği yerde sahipsiz kalırdı. null: sınır bugünkü rezerve denetimidir
// (emir açık ya da eksisi yok: biten işten artan parça depoya, başka yere işiyle gidebilir). Rezerve kilidi altında okunur.
export async function kapaliIsSiniri(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, k: KaynakSatiri): Promise<{ durum: KapaliIs; pay: bigint } | null> {
  if (statuId === null || uretimEmriId === null) return null;
  const durum = (await emirDurumlari(db, [uretimEmriId])).get(uretimEmriId);
  if (durum !== 'bitti' && durum !== 'iptal') return null;
  const pay = await kapaliEmrinPayi(db, malzemeId, statuId, uretimEmriId, k);
  return pay === null ? null : { durum, pay };
}
// 5000: yerde lotsuz eksisi duran kapanmış işler; parçaları önceki istasyonlarda bekliyor olabilir. Başka işin parçasıyla tam örtülmüş (satırı
// olmayan) eksi burada aranmaz: parça yine durduğu istasyondan gönderilir.
export async function eksisiDuranKapaliIsler(db: Db, konumId: number): Promise<number[]> {
  const malzemeler = await sorgular.lotsuzHalliMalzemeler(db, konumId);
  const emirler = [...new Set((await lotsuzEksiler(db, malzemeler)).filter((x) => x.konumId === konumId).flatMap((x) => [...x.eksiler.keys()]))];
  const durumlar = emirler.length === 0 ? new Map<number, string>() : await emirDurumlari(db, emirler);
  return emirler.filter((e) => ['bitti', 'iptal'].includes(durumlar.get(e) ?? ''));
}
// 5000: yerin satırlarında kapanmış işin eksisini kapatacak parçası kendi satırıyla görünür; yoksa kişi onu işsiz gönderir, eksi kapanmaz. Pay emirsiz
// kalandan, yetmezse açık işin kendi parçasını aşan payından ayrılır; satırın toplamı değişmez.
export async function kapaliIslerleBol<T extends Bolunmus>(db: Db, bolum: readonly T[]): Promise<(T & { kapaliIs?: KapaliIs })[]> {
  const uygun = (x: T): boolean => x.statuId !== null && x.kaliteDurumu === 'serbest' && (x.uretimEmriId === null || x.rezervPayi === true) && binde(x.miktar) > 0n;
  const adaylar = bolum.filter(uygun);
  const paylar = adaylar.length === 0 ? null : await kapaliPaylari(db, adaylar);
  if (paylar === null) return [...bolum];
  const gruplar = new Map<number, T[]>();
  for (const x of bolum) gruplar.set(x.id, [...(gruplar.get(x.id) ?? []), x]);
  return [...gruplar.values()].flatMap((l) => {
    const satirlar = l.filter(uygun);
    const isler: (T & { kapaliIs?: KapaliIs })[] = [];
    let kalan = 0n;
    for (const { id, durum } of satirlar.length === 0 ? [] : paylar.isler(satirlar[0]!)) {
      const pay = paylar.pay(id, satirlar);
      if (pay <= 0n) continue;
      paylar.ver(id, satirlar, pay);
      kalan += pay;
      isler.push({ ...satirlar[0]!, uretimEmriId: id, miktar: ucHane(pay), yolda: ucHane(0n), rezervPayi: true, baskaYerde: undefined, kapaliIs: durum });
    }
    if (isler.length === 0) return l;
    const azalan = new Map<T, bigint>();
    for (const x of [...satirlar].sort((a, b) => Number(a.uretimEmriId !== null) - Number(b.uretimEmriId !== null))) {
      const al = kucuk(kalan, x.uretimEmriId === null ? binde(x.miktar) : paylar.asan(x));
      azalan.set(x, al);
      kalan -= al;
    }
    const son = l.map((x) => ({ ...x, miktar: ucHane(binde(x.miktar) - (azalan.get(x) ?? 0n)) })).filter((x) => binde(x.miktar) > 0n || binde(x.yolda) > 0n);
    return [...son.filter((x) => x.uretimEmriId !== null), ...isler, ...son.filter((x) => x.uretimEmriId === null)];
  });
}

// 5060: bitmiş ya da iptal edilmiş işin istasyondaki hammadde eksisi; iş adına yola çıkmış olan düşülür. Eksisi hiçbir yerde yoksa null.
async function kapaliIsinHamEksisi(db: Db, malzemeId: number, uretimEmriId: number, konumId: number): Promise<bigint | null> {
  const eksiler = (await lotsuzEksiler(db, [malzemeId], { halsiz: true })).filter((x) => x.statuId === null && x.eksiler.has(uretimEmriId));
  if (eksiler.length === 0) return null;
  const eksi = eksiler.find((x) => x.konumId === konumId)?.eksiler.get(uretimEmriId) ?? 0n;
  return art(eksi - binde((await sorgular.emrinGelecekHammaddesi(db, { malzemeId, konumId, uretimEmriId })).yolda));
}
// Sınır yalnız depodan üretime giden hammaddededir: depoya iade ve istasyonlar arası taşıma eksi kapatmak için olmayabilir, orada bugünkü kural kalır.
async function depodanUretime(db: Db, t: { kaynakKonumId: number; hedefKonumId: number }): Promise<boolean> {
  const depolar = await depoIstasyonlari(db);
  const uretimde = async (id: number): Promise<boolean> => {
    const istasyon = await sorgular.konumIstasyonu(db, id);
    return kartPayliSatir((await sorgular.konumBul(db, id))!.tur, null) && (istasyon === null || !depolar.includes(istasyon));
  };
  return !await uretimde(t.kaynakKonumId) && await uretimde(t.hedefKonumId);
}
// Depo kapanmış işe hammaddeyi yalnız istasyondaki eksisi kadar gönderir. kapatir: gönderim kapanmış işin eksisini kapatır; kapatmaz: iş kapalı, bugünkü
// kural geçerli; acik: iş açık. Rezerve kilidi altında yeniden çağrılır: aynı anda gönderen iki kişi aynı eksiye iki kez göndermez.
export async function kapaliIseHamGider(db: Db, t: { malzemeId: number; uretimEmriId: number; kaynakKonumId: number; hedefKonumId: number; miktar: bigint }): Promise<'kapatir' | 'kapatmaz' | 'acik'> {
  const durum = (await emirDurumlari(db, [t.uretimEmriId])).get(t.uretimEmriId);
  if (durum !== 'bitti' && durum !== 'iptal') return 'acik';
  const eksik = await kapaliIsinHamEksisi(db, t.malzemeId, t.uretimEmriId, t.hedefKonumId);
  if (eksik === null) return 'kapatmaz';
  if (t.miktar <= eksik) return 'kapatir';
  if (await depodanUretime(db, t)) throw dogrulama(kapaliIsHamIletisi(durum, eksik), 'miktar');
  return 'kapatmaz';
}
// Teslim alırken onaylanan fazla da eksiyi aşmaz; aşarsa istasyonda sahipsiz hammadde kalırdı. Teslimin kendisi yoldakilerin içindedir.
export async function kapaliIsFazlaAlmaz(db: Db, t: { malzemeId: number; uretimEmriId: number | null; kaynakKonumId: number; hedefKonumId: number; miktar: string }, alinan: bigint): Promise<void> {
  const durum = t.uretimEmriId === null ? undefined : (await emirDurumlari(db, [t.uretimEmriId])).get(t.uretimEmriId);
  if (t.uretimEmriId === null || (durum !== 'bitti' && durum !== 'iptal') || !await depodanUretime(db, t)) return;
  const kalan = await kapaliIsinHamEksisi(db, t.malzemeId, t.uretimEmriId, t.hedefKonumId) ?? 0n;
  if (alinan > binde(t.miktar) + kalan) throw dogrulama(kapaliIsFazlaIletisi(durum, binde(t.miktar) + kalan), 'miktar');
}
// Deponun hammadde satırında, o hammaddeden eksisi duran kapanmış işler kendi satırıyla görünür (5000 ile aynı). Lotu kişi seçer: her satır, tek başına
// verebileceği kadarını gösterir; aynı eksi iki satırda görünse de sunucu bir kez kabul eder.
export async function kapaliIslerinHammaddesiyle<T extends Bolunmus>(db: Db, bolum: readonly T[]): Promise<(T & { kapaliIs?: KapaliIs })[]> {
  const uygun = (x: T): boolean => x.statuId === null && x.partiId !== null && x.kaliteDurumu === 'serbest' && x.uretimEmriId === null && binde(x.miktar) > 0n;
  const malzemeler = [...new Set(bolum.filter(uygun).map((x) => x.malzemeId))];
  const eksiler = (await lotsuzEksiler(db, malzemeler, { halsiz: true })).filter((x) => x.statuId === null);
  if (eksiler.length === 0) return [...bolum];
  const durumlar = await emirDurumlari(db, [...new Set(eksiler.flatMap((x) => [...x.eksiler.keys()]))]);
  const acik = new Map<string, { malzemeId: number; id: number; durum: KapaliIs; eksik: bigint }>();
  for (const x of eksiler) for (const id of x.eksiler.keys()) {
    const durum = durumlar.get(id);
    if (durum !== 'bitti' && durum !== 'iptal') continue;
    const anahtar = `${String(x.malzemeId)}:${String(id)}`;
    acik.set(anahtar, { malzemeId: x.malzemeId, id, durum, eksik: (acik.get(anahtar)?.eksik ?? 0n) + (await kapaliIsinHamEksisi(db, x.malzemeId, id, x.konumId) ?? 0n) });
  }
  return bolum.flatMap((x) => {
    if (!uygun(x)) return [x];
    const isler = [...acik.values()].filter((y) => y.malzemeId === x.malzemeId && y.eksik > 0n).sort((a, b) => a.id - b.id);
    return [x, ...isler.map(({ id, durum, eksik }) => ({ ...x, uretimEmriId: id, miktar: ucHane(kucuk(eksik, binde(x.miktar))), yolda: ucHane(0n), rezervPayi: true, kapaliIs: durum }))];
  });
}
