import type { Db } from '#cekirdek/db.ts';
import { adimKararSayaclari, aralikAdetleri, bolunmeAileleri, elleKanalindaMi, emirlerinIsEmriIdleri, stogaYansiyanlari } from '../../uretim-emirleri/disari.ts';
import { binde, birikimliMiktar, havuzAkisi, havuzGeriPayi, havuzPayi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ayrilanlarinCektigi, birimi, elleSarfi, reddedilenPay, sayimIhtiyaci } from './elle-payi.ts';
import { acikRezerveler, type AdimBilgisi, adimaGelenParcalar, adimBilgileri, adimPlaniKur, adimStatusu, reworktekiParcaninAdimi } from './uretim.ts';

// 5029: zincir hesabının (elle-payi.ts, yalnız doğrusal rotanın taşınanı) dışında kalan sayımda elle verilenin mahsubu: dallı rota ve taşınan
// olmayan girdi. Kural aynıdır (havuzPayi): sayım önce gerçek stoktan, sonra elle verilenden, biterse yine stoktan karşılanır. Fark yalnız
// havuzların çıkarılışındadır: her adımın bugüne kadarki sayılanı kendi planından geçirilir, plan hangi malzemeyi hangi hâlden çekip hangi
// hâle soktuğunu söyler.
// Hesabı isteyen adımın sayılanı satırdan değil çağırandan gelir: sayım satırı stoğa yansıyandan büyük olabilir (sınırlı yansıma).
export interface BuSayim { uretimEmriId: number; opNo: number; saglam?: bigint; hurda?: bigint }
interface Havuz { malzemeId: number; statuId: number | null; cikan: bigint; giren: bigint; besleyen: number | null | undefined }
type Havuzlar = Map<string, Havuz>;
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const anahtar = (malzemeId: number, statuId: number | null): string => `${String(malzemeId)}:${String(statuId)}`;

async function havuzlariCikar(db: Db, uretimEmriId: number, urunNo: number, bu: BuSayim | null): Promise<Havuzlar> {
  const havuzlar: Havuzlar = new Map();
  const havuz = (malzemeId: number, statuId: number | null): Havuz => {
    const a = anahtar(malzemeId, statuId);
    const h = havuzlar.get(a) ?? { malzemeId, statuId, cikan: 0n, giren: 0n, besleyen: undefined };
    havuzlar.set(a, h);
    return h;
  };
  const birim = await birimi(db, uretimEmriId);
  const idler = [...(await emirlerinIsEmriIdleri(db, birim)).values()].flat();
  const bilgiler = await adimBilgileri(db, idler);
  const adetler = await aralikAdetleri(db, 'is_emri', idler, '-infinity', 'infinity');
  const kararlar = new Map([...(await adimKararSayaclari(db, birim)).values()].flat().map((k) => [k.isEmriId, k]));
  const yansiyan = await stogaYansiyanlari(db, idler);
  // Kabul edilen hatalı parça stoğa hatalı adımdan yazılır: kalite adımının sağlamı o adımın planından geçer. Kararın kendi yazımında
  // çağıran o adımın sayılanını verir, kalite adımınınki ikinci kez eklenmez.
  const parcaninAdimi = (b: AdimBilgisi): AdimBilgisi | null => {
    if (!b.zincirDisi) return b;
    if (b.yerineOpNo === null || (bu !== null && bu.uretimEmriId === b.uretimEmriId && bu.opNo === b.yerineOpNo)) return null;
    const adaylar = [...bilgiler.values()].filter((x) => !x.zincirDisi && x.opNo === b.yerineOpNo);
    return adaylar.find((x) => x.uretimEmriId === b.uretimEmriId) ?? adaylar[0] ?? null;
  };
  for (const [id, bilgi] of bilgiler) {
    const kendi = bu !== null && bilgi.uretimEmriId === bu.uretimEmriId && bilgi.opNo === bu.opNo ? bu : null;
    const a = adetler.get(id), k = kararlar.get(id);
    const saglam = kendi?.saglam ?? BigInt(yansiyan.get(id) ?? (a?.saglam ?? 0) + (k?.kararBekliyor ?? 0) + (k?.red ?? 0)) * 1000n;
    const hurda = kendi?.hurda ?? BigInt(a?.hurda ?? 0) * 1000n;
    if (saglam <= 0n && hurda <= 0n) continue;
    const statusu = async (x: AdimBilgisi): Promise<number | null> => (adimStatusu === null ? null : adimStatusu(db, { malzemeNo: urunNo, opNo: x.opNo, uretimEmriId: x.uretimEmriId }));
    // Hatalı parçanın kalite ve rework adımının sağlamı kabul dışında stok yazmaz, yalnız hurdası çeker.
    const adim = saglam > 0n ? parcaninAdimi(bilgi) : null;
    const plan = adim === null ? null : await adimPlaniKur(db, adim.uretimEmriId, urunNo, await statusu(adim), adim, saglam);
    for (const s of plan?.sarflar ?? []) havuz(s.malzemeId, s.statuId).cikan += s.miktar;
    if (plan?.cevirme != null) {
      havuz(plan.cevirme.malzemeId, plan.cevirme.kaynakStatuId).cikan += plan.cevirme.miktar;
      const h = havuz(plan.cevirme.malzemeId, plan.cevirme.hedefStatuId);
      h.giren += plan.cevirme.miktar;
      h.besleyen = plan.cevirme.kaynakStatuId;
    }
    if (hurda <= 0n) continue;
    const hurdanin = await reworktekiParcaninAdimi(db, id, bilgi);
    for (const p of (await adimaGelenParcalar(db, urunNo, hurdanin, hurdanin.uretimEmriId, await statusu(hurdanin))).parcalar) {
      havuz(p.malzemeId, p.statuler[0] ?? null).cikan += birikimliMiktar(hurda, 0n, p.miktar, p.bolen, p.oran);
    }
  }
  return havuzlar;
}

async function boluneniVar(db: Db, uretimEmriId: number): Promise<boolean> {
  const birim = await birimi(db, uretimEmriId);
  return (await bolunmeAileleri(db, birim, true)).some((u) => u.ustId !== null && birim.includes(u.ustId) && !birim.includes(u.id) && !u.iptal);
}

// Bir sayımın mahsupları. Döner: malzemenin o hâldeki istenen miktarının elle verilenden karşılanan (ileri) ya da geri verilmeyecek (geri)
// kısmı. Hareket her satırda yeniden okunur; aynı malzeme sayımda iki kez geçerse ikincisi birincinin çektiğini görür.
// bu null: sayılan emrin kendi adımı değildir (üstün parçasının kolda verilen kararı); sayılanı hesaba girmemiştir.
export type ElleMahsubu = (malzemeId: number, statuId: number | null, q: bigint) => Promise<bigint>;
interface HavuzHali { kota: bigint; cekilen: bigint; elleGecen: bigint; cikan: bigint }
// Havuzun şu anki hâli; elle verilen ya da emrin ihtiyacı yoksa null.
function havuzHaliOku(db: Db, uretimEmriId: number, urunNo: number, bu: BuSayim | null): (malzemeId: number, statuId: number | null) => Promise<HavuzHali | null> {
  let havuzlar: Havuzlar | null = null;
  let ihtiyaclar: Map<number, bigint> | null = null;
  return async (malzemeId, statuId) => {
    const { elle } = await elleSarfi(db, uretimEmriId, malzemeId);
    if (elle <= 0n) return null;
    ihtiyaclar ??= await sayimIhtiyaci(db, uretimEmriId);
    const ihtiyac = ihtiyaclar.get(malzemeId);
    if (ihtiyac === undefined) return null;
    havuzlar ??= await havuzlariCikar(db, uretimEmriId, urunNo, bu);
    const h = havuzlar.get(anahtar(malzemeId, statuId)) ?? { cikan: 0n, giren: 0n, besleyen: undefined };
    const birim = await birimi(db, uretimEmriId), red = await reddedilenPay(db, birim, malzemeId, statuId), cikmis = red.ayrilan + red.kirmizi;
    const akis = (await sorgular.emrinHavuzAkisi(db, birim, malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) }));
    const havuzda = havuzAkisi(akis, statuId, statuId === null ? undefined : h.besleyen), { giren } = havuzda, cekilen = havuzda.cekilen + cikmis;
    // Hâle girenin bölünen işe ayrılanını emir kullanmaz: stoktan alacağı, çektiği ve kendisine ayrılı kalandır (havuzDurumu'ndaki gibi).
    const kota = statuId === null ? sifirdan(ihtiyac - elle) : await boluneniVar(db, uretimEmriId)
      ? enAzi(enAzi(giren, cekilen + ((await acikRezerveler(db, malzemeId, statuId)).get(uretimEmriId) ?? 0n)), sifirdan(giren - await ayrilanlarinCektigi(db, birim, malzemeId, statuId))) : giren;
    // Elle giriş önceki adım sayılmadan gelebilir (4275 D2c): elle verilenin hepsi bu hâle geçmiş sayılır.
    const elleGecen = statuId === null || elleKanalindaMi(db) ? elle : enAzi(elle, sifirdan(h.giren - giren));
    return { kota, cekilen, elleGecen, cikan: h.cikan + cikmis };
  };
}
export function elleMahsubu(db: Db, uretimEmriId: number, urunNo: number, bu: BuSayim | null, yon: 'ileri' | 'geri'): ElleMahsubu {
  const oku = havuzHaliOku(db, uretimEmriId, urunNo, bu);
  return async (malzemeId, statuId, q) => {
    const h = q <= 0n ? null : await oku(malzemeId, statuId);
    if (h === null) return 0n;
    if (yon === 'geri') return havuzGeriPayi({ ...h, q, sayilanOnce: h.cikan + q });
    return havuzPayi({ ...h, q, sayilanOnce: bu === null ? h.cikan : h.cikan - q });
  };
}
// Havuzdan gerçek stoktan çekilenin, kalan sayımların elle verilenden sonra isteyebileceğini aşan kısmı. bu: düzeltmeden sonra kalan sayım.
// ek: aynı havuzdan çeken, işe katılmamış kolların sayılanı ve çektiği.
export async function havuzdaAsan(
  db: Db, uretimEmriId: number, urunNo: number, bu: BuSayim, malzemeId: number, statuId: number | null, ek: { cikan: bigint; cekilen: bigint } = { cikan: 0n, cekilen: 0n },
): Promise<bigint | null> {
  const h = await havuzHaliOku(db, uretimEmriId, urunNo, bu)(malzemeId, statuId);
  if (h === null) return null;
  const cikan = h.cikan + ek.cikan;
  return h.cekilen + ek.cekilen - enAzi(cikan, h.kota) - sifirdan(cikan - h.kota - h.elleGecen);
}

// 5024: malzemenin sayımlarda elle verilenden karşılanan kısmı, çekildiği hâl başına (statuId null: hammadde). Emrin ihtiyacında olmayan
// malzeme sayımda düşmez, kullanılanı yoktur.
export async function elleKullanimlari(db: Db, uretimEmriId: number, urunNo: number, malzemeId: number): Promise<bigint[]> {
  if (!(await sayimIhtiyaci(db, uretimEmriId)).has(malzemeId)) return [];
  const havuzlar = await havuzlariCikar(db, uretimEmriId, urunNo, null);
  const akis = (await sorgular.emrinHavuzAkisi(db, await birimi(db, uretimEmriId), malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) }));
  return [...havuzlar].filter(([, h]) => h.malzemeId === malzemeId).map(([, h]) => sifirdan(h.cikan - sifirdan(havuzAkisi(akis, h.statuId, h.statuId === null ? undefined : h.besleyen).cekilen)));
}
