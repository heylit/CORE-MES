import type { Db } from '#cekirdek/db.ts';
import type { MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { gkkGerekenKartlar, malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  binde, duzeltmeYalnizDuzeltir, GKK_ISTEYEN_GIRIS_TURLERI, sonradanKararAlan, yenidenGirecekVarMi, yenidenGirisAdayi, yenidenGirisBul, yenidenGirisMetni, type GirilenSatir, type KalkanSatir, type YenidenGiris,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

interface Kalkanlar { kalkanlar: KalkanSatir[]; kararAlan: Map<number, bigint> }
// Verilen satırların eşleşebileceği, kabulü kalkmış satırlar; karar yalnız eşleşenin lotunda okunur.
async function kalkanlariOku(db: Db, girilenler: readonly GirilenSatir[]): Promise<Kalkanlar> {
  const kararAlan = new Map<number, bigint>();
  const enEski = girilenler.map((g) => g.gun).sort()[0];
  if (enEski === undefined) return { kalkanlar: [], kararAlan };
  const kalkanlar = await sorgular.kalkanKabulSatirlari(db, girilenler.map((g) => g.malzemeId), enEski);
  const lotlar = new Map<string, sorgular.KalkanKabulHam[]>();
  for (const k of kalkanlar.filter((x) => girilenler.some((g) => yenidenGirisAdayi(g, x)))) {
    const no = `${String(k.belgeId)}:${String(k.partiId)}`;
    lotlar.set(no, [...(lotlar.get(no) ?? []), k]);
  }
  for (const satirlar of lotlar.values()) {
    const { malzemeId, partiId, konumId, ilk } = satirlar[0]!;
    const giris = await sorgular.ilkHareket(db, satirlar.map((k) => k.hareketId));
    const karar = sonradanKararAlan((await sorgular.kaliteHareketleri(db, { malzemeId, partiId, konumId }, giris)).filter((h) => h.id < ilk), giris);
    for (const k of satirlar) kararAlan.set(k.satirId, karar);
  }
  return { kalkanlar, kararAlan };
}
// Yeniden girilip giriş kontrolüne gitmiş belge düzeltilince doğru satırın bilgisi önceki belgeden gelir: sipariş ya da numara değişmiş, süre
// geçmiş olabilir. Yalnız giriş kontrolü satırı olan malzemede zincir geriye izlenir.
async function oncekiBelgeden(db: Db, belgeId: number | null, malzemeIdler: readonly number[]): Promise<Map<number, YenidenGiris>> {
  const sonuc = new Map<number, YenidenGiris>();
  let id = belgeId, aranan = new Set(malzemeIdler);
  while (id !== null && aranan.size > 0) {
    const satirlar = (await sorgular.kontroldekiGirisler(db, { belgeIdler: [id] })).filter((s) => aranan.has(s.malzemeId));
    const { kalkanlar, kararAlan } = await kalkanlariOku(db, satirlar);
    for (const s of satirlar) {
      const y = yenidenGirisBul(s, kalkanlar, kararAlan);
      if (y !== null && !sonuc.has(s.malzemeId)) sonuc.set(s.malzemeId, y);
    }
    aranan = new Set(satirlar.map((s) => s.malzemeId).filter((m) => !sonuc.has(m)));
    id = satirlar[0]?.duzeltilenId ?? null;
  }
  return sonuc;
}
async function metinleriYaz<T extends { malzemeId: number; y: YenidenGiris; kendisi: { partiId: number; miktar: string } | null }>(db: Db, l: readonly T[]): Promise<{ x: T; metin: string; neden: string }[]> {
  if (l.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeId))]);
  const lotta = new Map((await sorgular.lotlardaSerbestOlmayan(db, l.flatMap((x) => x.y.lotlar.map((k) => k.partiId)))).map((x) => [x.partiId, binde(x.miktar)]));
  return l.map((x) => {
    const kendi = x.y.lotlar.some((k) => k.partiId === x.kendisi?.partiId) ? binde(x.kendisi!.miktar) : 0n;
    const birim = kartlar.get(x.malzemeId)?.birim ?? null;
    return { x, metin: yenidenGirisMetni(x.y, birim, x.y.lotlar.reduce((t, k) => t + (lotta.get(k.partiId) ?? 0n), -kendi)), neden: yenidenGirisMetni(x.y, birim, 0n) };
  });
}

export interface YazilacakKabul {
  belgeId: number; tur: string; duzeltilenId: number | null; satirlar: MalKabulKomutu['satirlar'];
  // Düzeltmede aynı lota yazılan satırlar (sırası): karar lotta durur.
  yerinde?: ReadonlySet<number>;
}
export type YenidenGirenler = ReadonlyMap<number, { metin: string; neden: string }>;
// Satırlar yazılmadan bir kez ölçülür: aynı belgenin satırları birbirinin yerini doldurmaz. Dönen: satırın sırası → önceki kabulün bilgisi (metin Kalite'ye, neden kabulü yazana).
// Kartı giriş kontrolü isteyen malzeme zaten kontrole gider, aranmaz. Fason dönüşünün satırını çağıran ayırır.
export async function yenidenGirenler(db: Db, b: YazilacakKabul): Promise<YenidenGirenler> {
  if (!GKK_ISTEYEN_GIRIS_TURLERI.includes(b.tur)) return new Map();
  const adaylar = b.satirlar.flatMap((s, sira) => (binde(s.miktar) === 0n || b.yerinde?.has(sira) === true ? [] : [{ s, sira, malzemeId: Number(s.malzemeId) }]));
  const kontrollu = adaylar.length === 0 ? new Set<number>() : await gkkGerekenKartlar(db, adaylar.map((x) => x.malzemeId));
  const aranan = adaylar.filter((x) => !kontrollu.has(x.malzemeId));
  if (aranan.length === 0) return new Map();
  const belge = (await sorgular.malKabulBul(db, b.belgeId))!;
  const lotlar = new Map((await sorgular.partiKimlikleri(db, aranan.flatMap((x) => (x.s.partiId === undefined ? [] : [Number(x.s.partiId)])))).map((p) => [p.partiId, p]));
  const girilenler = aranan.map((x): GirilenSatir & { sira: number } => {
    const partiId = x.s.partiId === undefined ? null : Number(x.s.partiId), lot = partiId === null ? x.s.parti : lotlar.get(partiId);
    return {
      sira: x.sira, malzemeId: x.malzemeId, partiId, irsaliyeNo: belge.irsaliyeNo, siparisSatirId: x.s.siparisSatirId === undefined ? null : Number(x.s.siparisSatirId),
      tedarikciPartiNo: lot?.tedarikciPartiNo ?? null, dokumNo: lot?.dokumNo ?? null, gun: tesisGunu(new Date(belge.zaman)), hareketId: null,
    };
  });
  const { kalkanlar, kararAlan } = await kalkanlariOku(db, girilenler);
  const kararli = kalkanlar.filter((k) => (kararAlan.get(k.satirId) ?? 0n) > 0n);
  const girenler = kararli.length === 0 ? [] : await sorgular.yururluktekiKabulSatirlari(db, girilenler.map((g) => g.malzemeId), Math.min(...kararli.map((k) => k.duzeltenId)), b.belgeId);
  const oncekiler = await oncekiBelgeden(db, b.duzeltilenId, girilenler.map((g) => g.malzemeId));
  const eskiler = b.duzeltilenId === null ? null : (await sorgular.malKabulSatirlari(db, b.duzeltilenId)).map((x) => ({ malzemeId: x.malzemeId, miktar: x.sayilanMiktar }));
  const yeniler = b.satirlar.map((x) => ({ malzemeId: Number(x.malzemeId), miktar: x.miktar }));
  const bulunan = girilenler.flatMap((g) => {
    const kararliVar = oncekiler.has(g.malzemeId) || kararli.some((k) => k.belgeId === b.duzeltilenId && k.malzemeId === g.malzemeId);
    if (eskiler !== null && duzeltmeYalnizDuzeltir(g.malzemeId, { kararliVar, eskiler, yeniler })) return [];
    const y = (yenidenGirecekVarMi(g, kalkanlar, kararAlan, girenler) ? yenidenGirisBul(g, kalkanlar, kararAlan) : null) ?? oncekiler.get(g.malzemeId);
    return y === undefined ? [] : [{ sira: g.sira, malzemeId: g.malzemeId, y, kendisi: null }];
  });
  return new Map((await metinleriYaz(db, bulunan)).map(({ x, metin, neden }) => [x.sira, { metin, neden }]));
}

// Giriş kontrolündeki satırların (kimlikleri) önceki kabul bilgisi; bilgi saklanmaz, belgelerden yeniden okunur.
export async function yenidenGirisMetinleri(db: Db, satirIdler: readonly number[]): Promise<Map<number, string>> {
  const hepsi = await sorgular.kontroldekiGirisler(db, { satirIdler });
  const kontrollu = hepsi.length === 0 ? new Set<number>() : await gkkGerekenKartlar(db, hepsi.map((s) => s.malzemeId));
  const satirlar = hepsi.filter((s) => !kontrollu.has(s.malzemeId));
  const { kalkanlar, kararAlan } = await kalkanlariOku(db, satirlar);
  const bulunan = [];
  for (const s of satirlar) {
    const y = yenidenGirisBul(s, kalkanlar, kararAlan) ?? (await oncekiBelgeden(db, s.duzeltilenId, [s.malzemeId])).get(s.malzemeId);
    if (y !== undefined) bulunan.push({ satirId: s.satirId, malzemeId: s.malzemeId, y, kendisi: s });
  }
  return new Map((await metinleriYaz(db, bulunan)).map(({ x, metin }) => [x.satirId, metin]));
}
