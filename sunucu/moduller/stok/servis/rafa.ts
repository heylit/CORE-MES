import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { HareketCevabi, IsSatiri, KaliteDurumu, KonumTuru, RafaYerlestirCevabi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonlar } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  RAFA_HEDEF_GECERSIZ, RAFA_KABULDE_DEGIL, binde, bindenMetin, emirlereBol, malKabulGozOnerisi, rafaHedefOlurMu, rafaKaynakEngeli, rafaMiktarEngeli, rafaYerlestirIsi,
  teslimAdimiBul, uretimeVerilirMi,
  type KabuldekiLot, type RafaGkkOzeti,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { paylaraBol } from './kol-emri.ts';
import { hataliyiKoru } from './hatali-koruma.ts';
import { bakiyeDegistir, elleHedefKonumu, hareket, korumali, siraliKilitle } from './ortak.ts';
import { sartliPaylari } from './sartli-pay.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import { lotunPaylariniAyir } from './bolunen-lot.ts';
import { hazirlikIstekleriniKapat, hazirlikIstekleriniKilitle, lotuKilitle } from './uretim-lotu.ts';

// ---- Rafa yerleştir (4592, kart a madde 5) ------------------------------------------------------------------------------
// GKK özeti Kalite Merkezi'nindir; stok onu ithal edemez (kalite-merkezi stok'u ithal eder), bağı sunucu/kablolama/stok.ts kurar.
// Bağsız süreçte satırların GKK açıklaması "kaydı yok" olur; satır yine gelir (iş GKK'ya değil kabul alanındaki bakiyeye bağlıdır).
export type RafaGkkOzetiCozucusu = (db: Db, malKabulSatirIdleri: readonly number[]) => Promise<ReadonlyMap<number, RafaGkkOzeti>>;
let rafaGkkCozucu: RafaGkkOzetiCozucusu | null = null;
export function rafaGkkOzetiCozucusuKaydet(c: RafaGkkOzetiCozucusu | null): void { rafaGkkCozucu = c; }

// Depo işleri tablosu kaynak başına en çok bu kadar satır gösterir; sayı çipi de bu kadarı sayar (OKUMA_SINIRI ile aynı).
const RAFA_OKUMA_SINIRI = 200;

async function gozOnerileri(db: Db, malzemeIdler: readonly number[]): Promise<Map<number, { konumId: number; kod: string } | null>> {
  const m = new Map<number, { konumId: number; kod: string } | null>();
  // Sorgular sırayla gider (aynı bağlantıda eşzamanlı sorgu verilmez); malzeme başına tek öneri.
  for (const id of new Set(malzemeIdler)) {
    const o = malKabulGozOnerisi(await sorgular.gozAdaylari(db, id));
    m.set(id, o ? { konumId: o.konumId, kod: o.kod } : null);
  }
  return m;
}

// 4685: deponun kendi istasyonları (tipi "depo"); pasif istasyon da sayılır ki orada kalan parça rafa çıkabilsin.
export const depoIstasyonlari = async (db: Db): Promise<number[]> =>
  (await istasyonlar(db, { pasiflerDahil: true })).filter((i) => i.tip === 'depo').map((i) => i.id);
async function kaynakEngeli(db: Db, b: { konumId: number; konumTur: string; kaliteDurumu: KaliteDurumu }): Promise<string | null> {
  const istasyonId = b.konumTur === 'istasyon' ? await sorgular.konumIstasyonu(db, b.konumId) : null;
  return rafaKaynakEngeli(b.konumTur as KonumTuru, b.kaliteDurumu, istasyonId !== null && (await depoIstasyonlari(db)).includes(istasyonId));
}
// Depo istasyonunda da adım işlenebilir (ör. paketleme): teslimle gelen parçanın sıradaki adımı oradaysa parça o adımı bekler, rafa
// kaldırma işi olmaz. Adım kayıttan değil kuraldan okunur; 4666'dan önceki teslimler ileri adıma bağlı kalmış olabilir.
async function adiminiBekleyenler(db: Db, lotlar: readonly sorgular.KabuldekiLotHam[]): Promise<Set<number>> {
  const rotalar = new Map<number, Awaited<ReturnType<typeof teslimRotasi>>>();
  const bekleyen = new Set<number>();
  for (const l of lotlar) {
    if (l.depoIstasyonId === null || l.teslimEmriId === null) continue;
    const rota = rotalar.get(l.teslimEmriId) ?? await teslimRotasi(db, l.teslimEmriId);
    rotalar.set(l.teslimEmriId, rota);
    if (teslimAdimiBul(rota, l.statuId, l.depoIstasyonId) !== null) bekleyen.add(l.bakiyeId);
  }
  return bekleyen;
}
// 4682 b: mal kabulde seçilen hedef raf. Yalnız kabul alanındaki lotta okunur: depoya teslimle ya da depo istasyonuna gelen lotun eski hedefi geçersizdir.
async function hedefRaflar(db: Db, partiIdler: readonly number[]): Promise<Map<number, NonNullable<RafaYerlestirCevabi['hedef']>>> {
  return new Map((await sorgular.lotHedefleri(db, partiIdler)).map((h) => [h.partiId, {
    konumId: h.konumId, kod: h.kod, uygun: h.aktif && rafaHedefOlurMu(h.tur), baskaMalzemeVar: h.baskaMalzemeVar, farkliHedefVar: h.farkliHedefVar,
  }]));
}

async function istasyondanGelisler(db: Db, bakiyeIdler: readonly number[]): Promise<Map<number, NonNullable<KabuldekiLot['gelis']>>> {
  const l = await sorgular.bakiyelerinIstasyonu(db, bakiyeIdler);
  if (l.length === 0) return new Map();
  const adlar = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.ad]));
  return new Map(l.flatMap((x) => { const ad = adlar.get(x.istasyonId); return ad === undefined ? [] : [[x.id, { istasyonAd: ad, birakildi: x.birakildi }] as const]; }));
}

// sinirAsildi: okunandan çok lot varsa çağrılır (en eskiler gelmez).
// kabulSatirId: lotun mal kabul satırı (4615: depo işinin projesi sipariş satırından okunur); istemciye gitmez.
export async function rafaIsleri(db: Db, sinirAsildi?: () => void): Promise<(IsSatiri & { kabulSatirId: number | null; malzemeId: number })[]> {
  const okunan = await sorgular.kabuldekiLotlar(db, RAFA_OKUMA_SINIRI + 1, await depoIstasyonlari(db));
  if (okunan.length > RAFA_OKUMA_SINIRI) { okunan.length = RAFA_OKUMA_SINIRI; sinirAsildi?.(); }
  const bekleyen = await adiminiBekleyenler(db, okunan);
  const lotlar = okunan.filter((l) => !bekleyen.has(l.bakiyeId));
  if (lotlar.length === 0) return [];
  const ozet = await malzemeOzetleri(db, [...new Set(lotlar.map((l) => l.malzemeId))]);
  const satirIdleri = [...new Set(lotlar.flatMap((l) => (l.malKabulSatirId === null ? [] : [l.malKabulSatirId])))];
  const gkk = rafaGkkCozucu === null || satirIdleri.length === 0 ? new Map<number, RafaGkkOzeti>() : await rafaGkkCozucu(db, satirIdleri);
  const oneriler = await gozOnerileri(db, lotlar.map((l) => l.malzemeId));
  const kabuldekiParti = (l: sorgular.KabuldekiLotHam): number | null => (l.teslimNo === null && l.depoIstasyonId === null ? l.partiId : null);
  const hedefler = await hedefRaflar(db, lotlar.flatMap((l) => kabuldekiParti(l) ?? []));
  const gelisler = await istasyondanGelisler(db, lotlar.flatMap((l) => (l.konumTur === 'kabul' && l.malKabulSatirId === null ? [l.bakiyeId] : [])));
  return lotlar.map((l) => {
    const o = ozet.get(l.malzemeId);
    const hedef = hedefler.get(kabuldekiParti(l) ?? 0);
    return { ...rafaYerlestirIsi(
      { ...l, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, miktar: bindenMetin(binde(l.miktar)), depoIstasyonunda: l.depoIstasyonId !== null, gelis: gelisler.get(l.bakiyeId) ?? null,
        uretimeVerilir: uretimeVerilirMi(l.konumTur, l.kaliteDurumu, l.statuId) },
      l.malKabulSatirId === null ? null : gkk.get(l.malKabulSatirId) ?? null,
      oneriler.get(l.malzemeId)?.kod ?? null,
      hedef?.uygun === true ? hedef.kod : null,
    // 4643 b: lotun kalite durumu yalnız lotu belli satırda (ortak satır biçimi kurallarda değişmez).
    ), kabulSatirId: l.malKabulSatirId, malzemeId: l.malzemeId, lotKalite: l.kaliteDurumu };
  });
}

// Yoldaki teslime ayrılan pay taşınmaz (Denetim #35): kullanılabilir = bakiye − yolda.
export async function rafKullanilabilir(db: Db, b: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }): Promise<bigint> {
  return binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, b.malzemeId, b.konumId, b.partiId, b.statuId, b.kaliteDurumu));
}

export async function rafaYerlestirBilgisi(db: Db, bakiyeId: number): Promise<RafaYerlestirCevabi> {
  const b = await sorgular.bakiyeKimlikle(db, bakiyeId);
  if (!b) throw cakisma(RAFA_KABULDE_DEGIL);
  const o = (await malzemeOzetleri(db, [b.malzemeId])).get(b.malzemeId);
  const kalan = await rafKullanilabilir(db, b);
  const gelis = b.konumTur === 'kabul' ? (await istasyondanGelisler(db, [b.id])).get(b.id) : undefined;
  const engel = await kaynakEngeli(db, b) ?? (kalan <= 0n ? RAFA_KABULDE_DEGIL : null);
  return {
    bakiyeId: b.id, malzemeId: b.malzemeId, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, lotNo: b.lotNo, konumId: b.konumId, konumKod: b.konumKod, ...(gelis?.birakildi === true ? { birakanIstasyon: gelis.istasyonAd } : {}),
    kaliteDurumu: b.kaliteDurumu, miktar: bindenMetin(kalan > 0n ? kalan : 0n), oneri: engel === null ? (await gozOnerileri(db, [b.malzemeId])).get(b.malzemeId) ?? null : null,
    hedef: engel === null && b.konumTur === 'kabul' && b.partiId !== null ? (await hedefRaflar(db, [b.partiId])).get(b.partiId) ?? null : null, engel,
    uretimeVerilir: engel === null && uretimeVerilirMi(b.konumTur as KonumTuru, b.kaliteDurumu, b.statuId),
  };
}

// Taşıma kalite durumunu korur (şartlı lot rafta da şartlıdır) ve eksiye düşmez: eksi onayı yoktur. Satır kilitten sonra yeniden okunur;
// iki depocu aynı satırı aynı anda yerleştirirse ikincisi kalan kadarını yerleştirebilir, fazlası reddedilir (Risk 1-2).
export async function rafaYerlestir(db: Db, kisiId: number, g: { bakiyeId: number; hedefKonumId: number; miktar: string; aciklama?: string | null | undefined }): Promise<HareketCevabi> {
  const once = await sorgular.bakiyeKimlikle(db, Number(g.bakiyeId));
  if (!once) throw cakisma(RAFA_KABULDE_DEGIL);
  const yerEngeli = await kaynakEngeli(db, once);
  if (yerEngeli) throw gecersiz(yerEngeli);
  const hedef = Number(g.hedefKonumId);
  const hedefKonum = await elleHedefKonumu(db, hedef, 'hedefKonumId');
  if (!rafaHedefOlurMu(hedefKonum.tur)) throw dogrulama(RAFA_HEDEF_GECERSIZ, 'hedefKonumId');
  const anahtar = { malzemeId: once.malzemeId, partiId: once.partiId, statuId: once.statuId, kaliteDurumu: once.kaliteDurumu };
  const miktar = binde(g.miktar);
  return korumali(async () => {
    // Taşı ile aynı sıra: lot satırı ve hazırlık isteği bakiyeden önce kilitlenir; hazırlık konumundan çıkan son lot isteği kapatır.
    const lot = await lotuKilitle(db, once.partiId);
    const hazirlik = lot === null ? null : await hazirlikIstekleriniKilitle(db, once.partiId, once.konumId);
    await siraliKilitle(db, { ...anahtar, konumId: once.konumId }, { ...anahtar, konumId: hedef });
    const b = await sorgular.bakiyeKilitle(db, once.malzemeId, once.konumId, once.partiId, once.statuId, once.kaliteDurumu);
    if (!b || b.id !== once.id) throw cakisma(RAFA_KABULDE_DEGIL);
    const engel = rafaMiktarEngeli(await rafKullanilabilir(db, b), miktar);
    if (engel) throw gecersiz(engel);
    await hataliyiKoru(db, b, miktar, 'taşınamaz', hedef);
    const kalite = b.kaliteDurumu === 'serbest' ? {} : { kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu };
    // Netler bakiye kilidinden sonra okunur (Risk K1): aynı satırı aynı anda yerleştiren ikinci depocu kalan payı görür.
    // Emirsiz lottaki statülü şartlı parçada kimin olduğu bilinmeyen pay emirsiz taşınır (4835).
    const netler = b.kaliteDurumu === 'sartli' && b.statuId !== null && b.uretimEmriId === null
      ? ((await sartliPaylari(db, [b.malzemeId])).satirda(b) ?? []).map((p) => ({ uretimEmriId: p.uretimEmriId, net: p.pay }))
      : [...await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, { ...anahtar, konumId: b.konumId }))].map(([uretimEmriId, net]) => ({ uretimEmriId, net }));
    const hareketIdler: number[] = [];
    for (const p of emirlereBol(miktar, netler)) {
      hareketIdler.push(await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: b.malzemeId, miktar: bindenMetin(p.miktar), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi',
        kaynakKonumId: b.konumId, hedefKonumId: hedef, kaynakStatuId: b.statuId, hedefStatuId: b.statuId, ...kalite, uretimEmriId: p.uretimEmriId, aciklama: g.aciklama ?? null,
      })));
    }
    await bakiyeDegistir(db, { ...anahtar, konumId: b.konumId, fark: -miktar });
    const ambalaj = b.ambalajTur ? { tur: b.ambalajTur, olcu: b.ambalajOlcu ?? '', uzunluk: null, genislik: null, yukseklik: null, adet: null } : null;
    await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: miktar, ilkGiris: b.ilkGiris, ambalaj: ambalaj?.olcu === 'ozel' ? null : ambalaj });
    await hazirlikIstekleriniKapat(db, kisiId, hazirlik);
    if (lot !== null) await lotunPaylariniAyir(db, kisiId, [once.partiId]);
    return { hareketIdler, onayliEksi: false };
  });
}
