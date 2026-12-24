import { type Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirlerinIsEmriIdleri, stogaYansiyanlari } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, aileYuvarlamaFazlasi, ailedenKisilan, binde, birimiKesirli, type PlanBirimi, type UretimAdimPlani } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { birimi, elleHavuzuKilidi, elleyleEksik, sayilanlar } from './elle-payi.ts';
import { adimBilgileri, adimPlaniKur, adimStatusu } from './uretim.ts';

// 5038: birimi kesirli malzemede (0,3333 kg) bölünmüş işler kendi toplamını ayrı ayrı yukarı yuvarlar; 5 ve 4 parça birlikte 3,000 değil 3,001 kg
// ister ve sonuncu iş durur. Kural adım ve malzeme başınadır, hesap elde tutulana bağlıdır:
// - artışta ailenin (bölünme ağacının) çektiği hammadde yuvarlanmış aile toplamını aşacaksa bu işin isteği o kadar kısılır;
// - önceden kısılan iş, ailenin fazlası ortadan kalkınca eksiğini sonraki sayımında tamamlar;
// - azalışta iş, eksik çektiğini geri vermez: elinde kalan sayısının yuvarlanmışından az, geri verdiği elindekinden çok olmaz;
// - önceki adımdan gelen parçada aile başına en çok iş sayısı eksi bir küsurat bulunamazsa sayım durmaz (hosgoru); fazlası durdurur.
// Yalnız sağlam sayım: hurda kendi çıkışını (fire) yazar, iki tarafa da girmez.
type Kalem = { malzemeId: number; kaynak: number | null; hedef: number | null; miktar: bigint };
interface Uye { emirId: number; isEmriIdler: number[]; plan: UretimAdimPlani; hedef: number | null; saglam: bigint }
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);

const kalemleri = (plan: UretimAdimPlani): Kalem[] => [
  ...plan.sarflar.map((s) => ({ malzemeId: s.malzemeId, kaynak: s.statuId, hedef: null, miktar: s.miktar })),
  ...(plan.cevirme === null ? [] : [{ malzemeId: plan.cevirme.malzemeId, kaynak: plan.cevirme.kaynakStatuId, hedef: plan.cevirme.hedefStatuId, miktar: plan.cevirme.miktar }]),
];
const birimBul = (plan: UretimAdimPlani, malzemeId: number, kaynak: number | null): PlanBirimi | undefined =>
  plan.birimler?.find((b) => b.malzemeId === malzemeId && b.statuId === kaynak);

async function uyeOku(db: Db, urunNo: number, emirId: number, opNo: number): Promise<Uye | null> {
  const idler = (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? [];
  const bilgiler = await adimBilgileri(db, idler);
  const adim = [...bilgiler].filter(([, b]) => b.opNo === opNo && !b.zincirDisi);
  const bilgi = adim[0]?.[1];
  if (bilgi === undefined) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: urunNo, opNo, uretimEmriId: emirId });
  const plan = await adimPlaniKur(db, emirId, urunNo, statuId, bilgi, 1000n);
  if (plan === null) return null;
  // Kabul edilen parçanın ve tekrar adımının sayımı hatalı adımındır (5058).
  const isEmriIdler = [...bilgiler].filter(([, b]) => b.opNo === opNo || b.yerineOpNo === opNo).map(([id]) => id);
  return { emirId, isEmriIdler, plan, hedef: statuId, saglam: (await sayilanlar(db, [emirId], bilgiler)).get(opNo)?.saglam ?? 0n };
}
const cekilen = async (db: Db, u: Uye, k: Pick<Kalem, 'malzemeId' | 'kaynak'>): Promise<bigint> => binde(await sorgular.adiminSaglamCekisi(db, {
  uretimEmriId: u.emirId, isEmriIdler: u.isEmriIdler, malzemeId: k.malzemeId, kaynakStatuId: k.kaynak,
  hedefStatuId: u.plan.cevirme?.malzemeId === k.malzemeId && u.plan.cevirme.kaynakStatuId === k.kaynak ? u.plan.cevirme.hedefStatuId : undefined,
}));

// Bu sayımdan önce ailede eksik kalan (elle verilen düşülmüş). Katılmış kol, katıldığı işin içinde sayılır.
async function elleyleAcik(
  db: Db, g: { uretimEmriId: number; urunNo: number; sayildi: boolean }, aile: readonly number[], k: Kalem, stoktan: readonly { emirId: number; eksik: bigint }[],
): Promise<bigint> {
  const birimler = new Map<number, number[]>();
  for (const id of aile) birimler.set(id, await birimi(db, id));
  let acik = 0n;
  for (const [id, birim] of birimler) {
    if ([...birimler].some(([b, l]) => b !== id && l.includes(id))) continue;
    const eksik = await elleyleEksik(db, id, g.urunNo, k.malzemeId, k.kaynak);
    // Elle verileni olmayan işte eksik, çektiğinden bellidir (bu sayım orada yoktur).
    if (eksik === null) { for (const s of stoktan) if (birim.includes(s.emirId)) acik += sifirdan(s.eksik); continue; }
    acik += sifirdan(eksik - (g.sayildi && birim.includes(g.uretimEmriId) ? k.miktar : 0n));
  }
  return acik;
}

// opNo: sayımın yazıldığı adım (kabulde hatalı adım). fark: artışta artı, azalışta eksi. sayildi: sayım kaydı okunan toplamda (kabulde henüz değil).
export async function aileyeYuvarla(
  db: Db, g: { uretimEmriId: number; urunNo: number; opNo: number; fark: bigint; sayildi: boolean }, plan: UretimAdimPlani,
): Promise<UretimAdimPlani> {
  const kesirli = kalemleri(plan).filter((k) => { const b = birimBul(plan, k.malzemeId, k.kaynak); return b !== undefined && birimiKesirli(b); });
  if (kesirli.length === 0) return plan;
  const agac = await bolunmeAileleri(db, [g.uretimEmriId], true);
  const aile = agac.map((u) => u.id);
  if (aile.length < 2) return plan;
  // Aynı ailenin iki sayımı birbirinin çektiğini görsün: kilit aile başınadır, sayılanlar kilitten sonra okunur.
  await elleHavuzuKilidi(db, aile);
  const uyeler: Uye[] = [];
  for (const emirId of aile) { const u = await uyeOku(db, g.urunNo, emirId, g.opNo); if (u !== null) uyeler.push(u); }
  const bu = uyeler.find((u) => u.emirId === g.uretimEmriId);
  // 4514 b: sınıra girmiş adımda stoğa yansıyan sayılandan ayrıdır; o işte her iş kendi toplamıyla kalır.
  if (bu === undefined || (await stogaYansiyanlari(db, uyeler.flatMap((u) => u.isEmriIdler))).size > 0) return plan;
  const sonra = g.sayildi ? bu.saglam : bu.saglam + g.fark;
  const once = (u: Uye): bigint => (u === bu ? sifirdan(sonra - g.fark) : u.saglam);
  const elleler = new Set((await sorgular.elleMalzemeleri(db, aile)).map((x) => x.malzemeId));
  // Bütünüyle dağıtılmış üst iş sayılmaz, küsuratı da olmaz.
  const sinir = BigInt(Math.max(0, agac.filter((u) => !u.ustKayit).length - 1));
  const pay = new Map<string, { kis: bigint; hosgoru: bigint }>();
  for (const k of kesirli) {
    const anahtar = `${String(k.malzemeId)}:${String(k.kaynak)}`;
    const ortak: { u: Uye; b: PlanBirimi; kisik: bigint }[] = [];
    for (const u of uyeler) {
      const b = birimBul(u.plan, k.malzemeId, k.kaynak);
      if (b !== undefined) ortak.push({ u, b, kisik: adetMiktari(once(u), b.miktar, b.bolen) - await cekilen(db, u, k) });
    }
    if (elleler.has(k.malzemeId)) {
      // Elle verilenle istek kısılmaz, küsurat hoş görülür. Ailede daha önce hoş görülen sınırdan düşer; yoksa her sayım sınırı yeniden kullanır.
      const acik = g.fark > 0n ? await elleyleAcik(db, g, aile, k, ortak.map((x) => ({ emirId: x.u.emirId, eksik: x.kisik }))) : sinir;
      pay.set(anahtar, { kis: 0n, hosgoru: sifirdan(sinir - acik) });
      continue;
    }
    const kendi = sifirdan(ortak.find((x) => x.u === bu)?.kisik ?? 0n);
    if (g.fark < 0n) { pay.set(anahtar, { kis: kendi < k.miktar ? kendi : k.miktar, hosgoru: 0n }); continue; }
    const fazla = aileYuvarlamaFazlasi(ortak.map(({ u, b }) => ({ adet: u === bu ? sonra : u.saglam, miktar: b.miktar, ...(b.bolen === undefined ? {} : { bolen: b.bolen }) })));
    // Küsurattan büyük eksik yuvarlamadan değildir, burada tamamlanmaz.
    const tamamlanan = kendi <= sinir ? kendi : 0n;
    const kisiklar = ortak.map((x) => sifirdan(x.kisik) - (x.u === bu ? tamamlanan : 0n));
    // İstek yalnız hammaddede kısılır. Önceki adımın parçasında küsurat, hammaddede hangi işte kısıldıysa ondadır; burada başka iş kısılırsa
    // sınırı o doldurur, parçası gerçekten eksik olan durur.
    const kis = k.kaynak === null ? ailedenKisilan({ istenen: k.miktar + tamamlanan, fazla, kisiklar }) : 0n;
    // Hammaddede eksik gerçektir. Önceki adımın parçasında küsurat, önceki adımın kısılmışından ya da bölmede kola geçen paydan eksik olabilir.
    const kisilmis = kisiklar.reduce((n, x) => n + x, kis);
    pay.set(anahtar, { kis: kis - tamamlanan, hosgoru: k.kaynak === null ? 0n : sifirdan(sinir - kisilmis) });
  }
  const uygula = <T extends { malzemeId: number; miktar: bigint }>(x: T, kaynak: number | null): T => {
    const p = pay.get(`${String(x.malzemeId)}:${String(kaynak)}`);
    return p === undefined ? x : { ...x, miktar: x.miktar - p.kis, ...(p.hosgoru > 0n ? { hosgoru: p.hosgoru } : {}) };
  };
  return { ...plan, sarflar: plan.sarflar.map((s) => uygula(s, s.statuId)), cevirme: plan.cevirme === null ? null : uygula(plan.cevirme, plan.cevirme.kaynakStatuId) };
}
