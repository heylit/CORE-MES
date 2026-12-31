import type { DenetciVt } from '../denetci/kural.ts';
import { PARCA_BASI } from './dunya.ts';
import { durumOku } from './durum.ts';
import type { Bakiye, Durum, Emir, Is } from './durum.ts';
import { kardesiBekleyenEksi, sayilmadanBiten } from './islemler.ts';
import type { Istek } from './islemler.ts';

// "Durulunca" kuralları yarım işte meşru olarak tutmaz (Test E2). Dizi bitince yarım kalan iş insanın yapacağı gibi kapatılır: yoldaki teslim
// alınır, hatalı parçaya karar verilir, çıkan parça sonraki istasyona gönderilir. Kapatılamayan iş varsa sonuç ihlal değil "denenmedi"dir.
const TUR_SINIRI = 6;
const KAYNAK_BOS = /^Kaynakta yeterli stok yok/;

export interface Durulma {
  // Eksisi bu diziye göre açıklanabilen statüler; null statüsüz hammaddedir.
  aciklananStatuler: Set<number | null>;
  // Bir adımında kendisine gelenden fazla parça işlenmiş ailelerin ana emirleri; operasyon dengesi eksik parça üretilene dek tutmaz.
  erkenEmirler: Set<string>;
  // Sayılacak parçası dururken bitirilen ana emirler ve sayılmayan adet: parça istasyonda kimsenin olmadan kalır.
  sayilmayan: Map<string, number>;
  kalan: string[];
}

type Yap = (i: Istek) => Promise<{ kabul: boolean; ileti: string }>;

// Emir ailesi (bölünen kollar dahil) bir adımda, önceki adımın çıkardığından fazla parça saydıysa eksik parça henüz üretilmemiştir.
export async function uretilmedenSayilanlar(vt: DenetciVt): Promise<{ opNo: number; emir: string }[]> {
  return vt.sorgu<{ opNo: number; emir: string }>(`
    WITH RECURSIVE kok AS (
      SELECT id, id AS ana FROM uretim_emri WHERE ust_emir_id IS NULL AND birlestigi_emir_id IS NULL
      UNION SELECT e.id, k.ana FROM uretim_emri e JOIN kok k ON k.id = COALESCE(e.ust_emir_id, e.birlestigi_emir_id)
    ), parca AS (
      SELECT k.ana, i.op_no, s.adet, s.tur = 'saglam' AS cikan FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id JOIN kok k ON k.id = s.emir_id
      UNION ALL SELECT k.ana, i.op_no, h.adet, h.karar IN ('kabul', 'sartli_kabul') FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id JOIN kok k ON k.id = h.uretim_emri_id WHERE h.iptal_zamani IS NULL
      UNION ALL SELECT k.ana, i.op_no, f.adet, f.yon = 'donus' FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id JOIN kok k ON k.id = i.uretim_emri_id WHERE f.yon = 'donus'
    ), sayim AS (SELECT ana, op_no, sum(adet) AS harcanan, sum(adet) FILTER (WHERE cikan) AS cikan FROM parca GROUP BY 1, 2)
    SELECT DISTINCT o.op AS "opNo", e.emir_no AS emir FROM sayim s JOIN uretim_emri e ON e.id = s.ana
      CROSS JOIN LATERAL (SELECT max(i.op_no) AS op FROM uretim_emirleri_is_emri i JOIN kok k ON k.id = i.uretim_emri_id WHERE k.ana = s.ana AND i.op_no < s.op_no) o
      LEFT JOIN sayim p ON p.ana = s.ana AND p.op_no = o.op
    WHERE o.op IS NOT NULL AND s.harcanan > COALESCE(p.cikan, 0)`);
}

const gonder = (b: Bakiye, miktar: number, hedefId: number, emirId: number | null, kimlik: string): Istek => ({
  hesap: 'ornek.depo', yontem: 'POST', yol: '/api/stok/teslimler/gonder',
  govde: {
    malzemeId: b.malzemeId, miktar: String(miktar), partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kalite, kaynak: { konumId: b.konumId }, hedef: { konumId: hedefId },
    uretimEmriId: emirId, ...(emirId === null ? { emirsiz: true } : {}), kartOnayi: true, not: null, kaynakKimligi: kimlik,
  },
});

// Çıkan parçanın gideceği yer: aynı statüde eksi varsa orası, yoksa sahibi olan emrin bir sonraki adımının istasyonu. Kolun kendi sonraki adımı
// yoksa üst emrinki alınır; başka emrin düzeltme adımına giden parça sayılacağı yerden uzaklaşır.
// Fasoncudaki ve yoldaki parça buradan çekilmez: o, fason dönüşüyle gelir. Dönüp kabulde bekleyen parça sayımdan önce sahibinin istasyonuna gider;
// eksi satır beklenseydi başka işin lotsuz parçası onu örter, parça kabulde kalırdı. Başka işe ayrılmışsa sahibinin adıyla gönderilemez, kalır.
const CEKILMEYEN: ReadonlySet<string> = new Set(['fason', 'yolda', 'karantina', 'hurda']);
function kabuldenGider(d: Durum, b: Bakiye, emirId: number | null): boolean {
  if (emirId === null) return false;
  const topla = (l: readonly { malzemeId: number; statuId: number | null; miktar: number }[]): number => l.reduce((t, x) => t + (x.malzemeId === b.malzemeId && x.statuId === b.statuId ? x.miktar : 0), 0);
  return topla(d.bakiyeler) > topla(d.rezerveler.filter((r) => r.emirId !== emirId));
}
export function hedefKonum(d: Durum, b: Bakiye, emirId: number | null = b.sahipler[0]?.emirId ?? null): number | null {
  if (CEKILMEYEN.has(b.konumTur)) return null;
  const eksi = d.bakiyeler.find((x) => x.miktar < 0 && x.malzemeId === b.malzemeId && x.statuId === b.statuId && x.kalite === b.kalite && x.konumTur === 'istasyon');
  if (eksi !== undefined) return eksi.konumId === b.konumId ? null : eksi.konumId;
  const op = d.statuler.find((s) => s.id === b.statuId)?.opNo;
  if (op === undefined || (b.konumTur !== 'istasyon' && !(b.konumTur === 'kabul' && kabuldenGider(d, b, emirId)))) return null;
  const adimi = (emirler: readonly Emir[]): Is | undefined => emirler.flatMap((e) => e.isler).filter((i) => i.opNo > op && i.istasyonId !== null).sort((x, y) => x.opNo - y.opNo)[0];
  const sahibi = d.emirler.find((e) => e.id === emirId);
  const sonraki = adimi(sahibi === undefined ? [] : [sahibi]) ?? adimi(d.emirler.filter((e) => e.id === sahibi?.ustId)) ?? adimi(d.emirler);
  const k = d.konumlar.find((x) => x.istasyonId === sonraki?.istasyonId);
  return k === undefined || k.id === b.konumId ? null : k.id;
}

const kokEmir = (d: Durum, id: number): number => { const ust = d.emirler.find((e) => e.id === id)?.ustId ?? null; return ust === null ? id : kokEmir(d, ust); };

// Satırın bu eksiyi kapatabilecek parçası: borçlu ailenin kendi parçası ve kimsenin olmayan. Başka emrin parçası eksiyi kapatmaz (4975); ailenin
// borçlu olmayan koluna ayrılmış parça da kapatmaz. Ayrılanın yeri yazılı değildir: ailenin başka satırlarında duran kadarı oradan sayılır.
export function kapatabilen(d: Durum, eksi: Bakiye, satir: Bakiye): number {
  const borclu = new Set(eksi.borclular.map((x) => kokEmir(d, x.emirId)));
  const topla = (l: readonly { emirId: number; miktar: number }[]): number => l.reduce((t, x) => t + x.miktar, 0);
  const ailenin = (x: { emirId: number }): boolean => borclu.has(kokEmir(d, x.emirId));
  const ayni = (x: { malzemeId: number; statuId: number | null }): boolean => x.malzemeId === satir.malzemeId && x.statuId === satir.statuId;
  const kolaAyrilan = topla(d.rezerveler.filter((x) => ayni(x) && ailenin(x) && !eksi.borclular.some((b) => b.emirId === x.emirId)));
  const baskaYerde = topla(d.bakiyeler.filter((x) => x !== satir && ayni(x) && x.kalite === satir.kalite && x.miktar > 0).flatMap((x) => x.sahipler).filter(ailenin));
  return satir.miktar - topla(satir.sahipler.filter((x) => !ailenin(x))) - Math.max(0, kolaAyrilan - baskaYerde);
}

// Bitmiş emrin parçası yalnız ailesinin hedefteki eksisi kadar gönderilir; fazlasını sunucu bütünüyle geri çevirir. Eksisi görünmeyende kararı
// sunucu verir.
export function gonderilecek(d: Durum, b: Bakiye, r: { emirId: number; miktar: number }, hedefId: number): number {
  if (d.emirler.find((e) => e.id === r.emirId)?.durum !== 'bitti') return r.miktar;
  const borc = d.bakiyeler.filter((x) => x.konumId === hedefId && x.malzemeId === b.malzemeId && x.statuId === b.statuId && x.miktar < 0)
    .flatMap((x) => x.borclular).filter((x) => kokEmir(d, x.emirId) === kokEmir(d, r.emirId)).reduce((t, x) => t + x.miktar, 0);
  return borc > 0 ? Math.min(r.miktar, borc) : r.miktar;
}

// Sayılmadan bitirilen adet kadar artı açıklanır; her artık payı düşürür, payı aşan söylenir.
export function artikPayi(sayilmayan: ReadonlyMap<string, number>): (emirNo: string, miktar: number) => boolean {
  const pay = new Map([...sayilmayan].map(([no, adet]) => [no, adet * PARCA_BASI]));
  return (emirNo, miktar) => {
    const kalan = pay.get(emirNo) ?? 0;
    if (miktar > kalan) return false;
    pay.set(emirNo, kalan - miktar);
    return true;
  };
}

// Öneri beklerken başka karar yazılmaz; önce geri çekilir, karar sonraki turda verilir.
const oneriyiGeriCek = (o: { id: number; surum: number }): Istek => ({ hesap: 'ornek.kalite', yontem: 'POST', yol: `/api/rework-onerileri/${String(o.id)}/geri-cek`, govde: { surum: o.surum, neden: 'BNZ durulma' } });

export async function durul(a: { vt: DenetciVt; yap: Yap; kimlik: (ad: string) => string }): Promise<Durulma> {
  const kalan = new Set<string>();
  for (let tur = 0; tur < TUR_SINIRI; tur += 1) {
    const d = await durumOku(a.vt);
    const isler: Istek[] = [
      ...d.yoldakiler.map((t): Istek => ({ hesap: 'ornek.mudur', yontem: 'POST', yol: `/api/stok/teslimler/${String(t.id)}/teslim-al`, govde: { surum: t.surum, alinan: String(t.miktar) } })),
      ...d.hatalilar.map((h): Istek => (h.oneri !== null ? oneriyiGeriCek(h.oneri) : { hesap: 'ornek.kalite', yontem: 'POST', yol: `/api/kalite-merkezi/hatali/${String(h.id)}/karar`, govde: { karar: 'hurda', ncrKimlik: a.kimlik('ncr'), ciddiyet: 'Minör', not: null } })),
      ...d.fasonKontrolleri.map((g): Istek => ({ hesap: 'ornek.kalite', yontem: 'POST', yol: `/api/kalite-merkezi/giris/fason/${String(g.isEmriId)}/karar`, govde: { serbest: g.adet, sartli: 0, red: 0, not: null } })),
      ...d.sayimFarklari.map((f): Istek => ({ hesap: 'ornek.mudur', yontem: 'POST', yol: `/api/stok/sayim-farklari/${String(f.id)}/reddet`, govde: { surum: f.surum, neden: 'BNZ durulma' } })),
    ];
    if (isler.length === 0) {
      // Önce eksik kalan yere gönderilir: eksiden sayılan ürün ilerlemeden kapanırsa lotuna kavuşur.
      const eksiler = d.bakiyeler.filter((b) => b.miktar < 0).map((b) => b.konumId);
      const hedefli = d.bakiyeler.filter((b) => eksiler.includes(hedefKonum(d, b) ?? -1));
      for (const b of hedefli.length > 0 && tur < TUR_SINIRI / 2 ? hedefli : d.bakiyeler) {
        if (b.miktar <= 0 || b.kalite !== 'serbest') continue;
        let duran = b.miktar;
        const ilkHedef = hedefKonum(d, b);
        // Emre bağlı olmayan hammadde, eksiyi yazan emir adına gönderilir; kimin için geldiği bilinmeyen parça hiçbir eksiyi kapatmaz.
        const borclular = d.bakiyeler.filter((x) => x.konumId === ilkHedef && x.malzemeId === b.malzemeId && x.statuId === b.statuId && x.miktar < 0).flatMap((x) => x.borclular);
        for (const r of b.sahipler.length > 0 ? b.sahipler : borclular) {
          const m = Math.min(duran, r.miktar);
          const hedef = b.sahipler.length > 0 ? hedefKonum(d, b, r.emirId) : ilkHedef;
          if (m > 0 && hedef !== null) isler.push(gonder(b, b.sahipler.length > 0 ? gonderilecek(d, b, { emirId: r.emirId, miktar: m }, hedef) : m, hedef, r.emirId, a.kimlik('durul')));
          duran -= m;
        }
        if (duran > 0 && ilkHedef !== null) isler.push(gonder(b, duran, ilkHedef, null, a.kimlik('durul')));
      }
    }
    if (isler.length === 0) break;
    let ilerledi = false;
    for (const i of isler) {
      const c = await a.yap(i);
      if (c.kabul) { ilerledi = true; continue; }
      // Kaynağında parçası kalmayan teslim alınamaz; ürün kapatılmasını ister. Açık kalsa arkasındaki hiçbir parça yerine gitmezdi. Başka
      // nedenle alınamayan teslim kapatılmaz: ürünün yanlış reddi görünür kalır.
      const no = /^\/api\/stok\/teslimler\/(\d+)\/teslim-al$/.exec(i.yol)?.[1];
      const surum = (i.govde as { surum?: number } | undefined)?.surum;
      if (no !== undefined && KAYNAK_BOS.test(c.ileti) && (await a.yap({ ...i, yol: `/api/stok/teslimler/${no}/reddet`, govde: { surum, neden: 'BNZ durulma' } })).kabul) ilerledi = true;
      else kalan.add(`${i.yol.replace(/\d+/g, ':id')}: ${c.ileti}`);
    }
    if (!ilerledi) break;
  }
  const d = await durumOku(a.vt);
  const aciklanan = new Set<number | null>();
  const erken = await uretilmedenSayilanlar(a.vt);
  for (const x of erken) for (const s of d.statuler) if (s.opNo === x.opNo) aciklanan.add(s.id);
  // Toplamı eksi olan satırın parçası fabrikada hiç yoktur; başka yerde duran parça da eksinin istasyonuna taşınamamıştır. Aynı istasyonda
  // eksiyi kapatabilecek parça duruyorsa ürün onu kapatmalıydı.
  for (const b of d.bakiyeler) {
    if (b.miktar >= 0) continue;
    if (b.borclular.length > 0 && b.borclular.every((x) => kardesiBekleyenEksi(d, x.emirId, b.statuId))) { aciklanan.add(b.statuId); continue; }
    const ayni = d.bakiyeler.filter((x) => x.malzemeId === b.malzemeId && x.statuId === b.statuId);
    if (ayni.reduce((t, x) => t + x.miktar, 0) < -PARCA_BASI / 1000 || !ayni.some((x) => x.miktar > 0 && x.konumId === b.konumId && kapatabilen(d, b, x) > 0)) aciklanan.add(b.statuId);
  }
  if (d.yoldakiler.length + d.hatalilar.length + d.sayimFarklari.length > 0) kalan.add('kapanmayan teslim, karar ya da sayım farkı kaldı');
  return { aciklananStatuler: aciklanan, erkenEmirler: new Set(erken.map((x) => x.emir)), sayilmayan: sayilmadanBiten(d), kalan: [...kalan] };
}
