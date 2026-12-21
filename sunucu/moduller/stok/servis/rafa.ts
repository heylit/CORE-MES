import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { HareketCevabi, IsSatiri, KaliteDurumu, KonumTuru, RafaYerlestirCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  RAFA_HEDEF_GECERSIZ, RAFA_HEDEF_TURLERI, RAFA_KABULDE_DEGIL, binde, bindenMetin, malKabulGozOnerisi, rafaKaynakEngeli, rafaMiktarEngeli, rafaYerlestirIsi,
  type RafaGkkOzeti,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { aktifKonum, bakiyeDegistir, hareket, korumali, siraliKilitle } from './ortak.ts';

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

// kabulSatirId: lotun mal kabul satırı (4615: depo işinin projesi sipariş satırından okunur); istemciye gitmez.
export async function rafaIsleri(db: Db): Promise<(IsSatiri & { kabulSatirId: number | null; malzemeId: number })[]> {
  const lotlar = await sorgular.kabuldekiLotlar(db, RAFA_OKUMA_SINIRI);
  if (lotlar.length === 0) return [];
  const ozet = await malzemeOzetleri(db, [...new Set(lotlar.map((l) => l.malzemeId))]);
  const satirIdleri = [...new Set(lotlar.flatMap((l) => (l.malKabulSatirId === null ? [] : [l.malKabulSatirId])))];
  const gkk = rafaGkkCozucu === null || satirIdleri.length === 0 ? new Map<number, RafaGkkOzeti>() : await rafaGkkCozucu(db, satirIdleri);
  const oneriler = await gozOnerileri(db, lotlar.map((l) => l.malzemeId));
  return lotlar.map((l) => {
    const o = ozet.get(l.malzemeId);
    return { ...rafaYerlestirIsi(
      { ...l, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, miktar: bindenMetin(binde(l.miktar)) },
      l.malKabulSatirId === null ? null : gkk.get(l.malKabulSatirId) ?? null,
      oneriler.get(l.malzemeId)?.kod ?? null,
    // 4643 b: lotun kalite durumu yalnız lotu belli satırda (ortak satır biçimi kurallarda değişmez).
    ), kabulSatirId: l.malKabulSatirId, malzemeId: l.malzemeId, lotKalite: l.kaliteDurumu };
  });
}

// Yoldaki teslime ayrılan pay taşınmaz (Denetim #35): kullanılabilir = bakiye − yolda.
async function kullanilabilir(db: Db, b: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }): Promise<bigint> {
  return binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, b.malzemeId, b.konumId, b.partiId, b.statuId, b.kaliteDurumu));
}

export async function rafaYerlestirBilgisi(db: Db, bakiyeId: number): Promise<RafaYerlestirCevabi> {
  const b = await sorgular.bakiyeKimlikle(db, bakiyeId);
  if (!b) throw cakisma(RAFA_KABULDE_DEGIL);
  const o = (await malzemeOzetleri(db, [b.malzemeId])).get(b.malzemeId);
  const kalan = await kullanilabilir(db, b);
  const engel = rafaKaynakEngeli(b.konumTur as KonumTuru, b.kaliteDurumu) ?? (kalan <= 0n ? RAFA_KABULDE_DEGIL : null);
  return {
    bakiyeId: b.id, malzemeId: b.malzemeId, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, lotNo: b.lotNo, konumId: b.konumId, konumKod: b.konumKod,
    kaliteDurumu: b.kaliteDurumu, miktar: bindenMetin(kalan > 0n ? kalan : 0n), oneri: engel === null ? (await gozOnerileri(db, [b.malzemeId])).get(b.malzemeId) ?? null : null, engel,
  };
}

// Taşıma kalite durumunu korur (şartlı lot rafta da şartlıdır) ve eksiye düşmez: eksi onayı yoktur. Satır kilitten sonra yeniden okunur;
// iki depocu aynı satırı aynı anda yerleştirirse ikincisi kalan kadarını yerleştirebilir, fazlası reddedilir (Risk 1-2).
export async function rafaYerlestir(db: Db, kisiId: number, g: { bakiyeId: number; hedefKonumId: number; miktar: string; aciklama?: string | null | undefined }): Promise<HareketCevabi> {
  const once = await sorgular.bakiyeKimlikle(db, Number(g.bakiyeId));
  if (!once) throw cakisma(RAFA_KABULDE_DEGIL);
  const kaynakEngeli = rafaKaynakEngeli(once.konumTur as KonumTuru, once.kaliteDurumu);
  if (kaynakEngeli) throw gecersiz(kaynakEngeli);
  const hedef = Number(g.hedefKonumId);
  const hedefKonum = await aktifKonum(db, hedef, 'hedefKonumId');
  if (!(RAFA_HEDEF_TURLERI as readonly string[]).includes(hedefKonum.tur)) throw dogrulama(RAFA_HEDEF_GECERSIZ, 'hedefKonumId');
  const anahtar = { malzemeId: once.malzemeId, partiId: once.partiId, statuId: once.statuId, kaliteDurumu: once.kaliteDurumu };
  const miktar = binde(g.miktar);
  return korumali(async () => {
    await siraliKilitle(db, { ...anahtar, konumId: once.konumId }, { ...anahtar, konumId: hedef });
    const b = await sorgular.bakiyeKilitle(db, once.malzemeId, once.konumId, once.partiId, once.statuId, once.kaliteDurumu);
    if (!b || b.id !== once.id) throw cakisma(RAFA_KABULDE_DEGIL);
    const engel = rafaMiktarEngeli(await kullanilabilir(db, b), miktar);
    if (engel) throw gecersiz(engel);
    const kalite = b.kaliteDurumu === 'serbest' ? {} : { kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu };
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: b.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi',
      kaynakKonumId: b.konumId, hedefKonumId: hedef, kaynakStatuId: b.statuId, hedefStatuId: b.statuId, ...kalite, aciklama: g.aciklama ?? null,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: b.konumId, fark: -miktar });
    const ambalaj = b.ambalajTur ? { tur: b.ambalajTur, olcu: b.ambalajOlcu ?? '', uzunluk: null, genislik: null, yukseklik: null, adet: null } : null;
    await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: miktar, ilkGiris: b.ilkGiris, ambalaj: ambalaj?.olcu === 'ozel' ? null : ambalaj });
    return { hareketIdler: [id], onayliEksi: false };
  });
}
