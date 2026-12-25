import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { esdegerGruplari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { planIhtiyaclariniYaz } from '../satin-alma/disari.ts';
import { girisKontroluBekleyenleri, ihtiyacaVerilen, islerinDisaridakiMalzemesi, malzemeStokDurumlari } from '../stok/disari.ts';
import { emirDurumlari, emirlerinMalzemeIhtiyaci, emirNolari, isEmriPlanBilgileri } from '../uretim-emirleri/disari.ts';
import { arzliAgaclar, uretimArzlariOku } from './mrp.ts';
import { acilacakUrunler, planIhtiyaclari, type PlanIhtiyaci } from './plan-ihtiyaci-kurallar.ts';
import { yerlesimler } from './sorgular.ts';

// 898 a, 902 a: canlı planın malzeme eksiği. Okumalar sunucunun içindendir (eksik-stok.ts gibi): canlıya alanın stok ya da malzeme okuma
// yetkisi olmasa da hesap aynıdır. Deneme işleri (eksi kimlik) canlıda yoktur.
export async function canliPlanIhtiyaclari(db: Db): Promise<PlanIhtiyaci[]> {
  const yerler = (await yerlesimler(db, null)).filter((y) => y.isEmriId >= 0);
  const bilgi = await isEmriPlanBilgileri(db, yerler.map((y) => y.isEmriId));
  const baslangiclar = new Map<string, number>();
  for (const y of yerler) {
    const b = bilgi.get(y.isEmriId);
    if (!b) continue;
    const k = `${b.uretimEmriId}:${b.opNo}`;
    baslangiclar.set(k, Math.min(baslangiclar.get(k) ?? Infinity, y.baslangic.getTime()));
  }
  const durumlar = await emirDurumlari(db, [...new Set([...bilgi.values()].map((b) => b.uretimEmriId))]);
  const acik = [...durumlar].filter(([, d]) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(d)).map(([id]) => id);
  if (acik.length === 0) return [];
  const nolar = await emirNolari(db, acik);
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, acik);
  const malzemeler = [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((m) => m.malzemeNo)))];
  // 4890: gelip girişte kalite kararı bekleyen miktar yeniden satın alınmaz (siparişi kapanmıştır); reddedilince buradan düşer, ihtiyaç döner.
  const bekleyen = await girisKontroluBekleyenleri(db);
  const serbestOku = async (nolar: number[]) => {
    const stok = await malzemeStokDurumlari(db, nolar);
    // 4889: işin adıyla fasona giden malzeme serbest değildir ama alınmıştır, yeniden istenmez.
    const disarida = await islerinDisaridakiMalzemesi(db, nolar, { kabuldeBekleyenHaric: true });
    return nolar.flatMap((no) => {
      const s = stok.get(no)?.serbest, ek = [bekleyen.get(no), disarida.get(no)].filter((x) => x !== undefined);
      return s === undefined && ek.length === 0 ? [] : [[no, ek.length === 0 ? s! : String(ek.reduce((t, x) => t + Number(x), Number(s ?? '0')))] as const];
    });
  };
  const temel = {
    emirler: acik.map((id) => ({ id, no: nolar.get(id) ?? String(id) })),
    ihtiyaclar,
    sarflar: await ihtiyacaVerilen(db, acik),
    baslangiclar,
    kartlar: await malzemeOzetleri(db, malzemeler),
    serbest: new Map(await serbestOku(malzemeler)),
    uretimArzlari: await uretimArzlariOku(db, malzemeler, yerler),
  };
  // 1542 a: stokla karşılanamayan yarı mamul ve mamul ürün ağacıyla açılır (ağaç bu miktarla okunur, birim başına çevrilir).
  const agaclar = await arzliAgaclar(db, acilacakUrunler(temel), new Set(malzemeler), yerler);
  const alt = [...new Set([...agaclar.values()].flatMap((m) => [...m.keys()]))].filter((no) => !temel.kartlar.has(no));
  const serbest = new Map([...temel.serbest, ...(await serbestOku(alt))]);
  // 3463-1b: eşdeğer grubun stoğu birlikte sayılır; ihtiyacı olmayan üyenin stoğu da okunur.
  const esdegerler = await esdegerGruplari(db, [...malzemeler, ...alt]);
  const uyeler = [...new Set([...esdegerler.values()].flat())].filter((no) => !serbest.has(no));
  for (const [no, m] of await serbestOku(uyeler)) serbest.set(no, m);
  return planIhtiyaclari({
    ...temel,
    kartlar: new Map([...temel.kartlar, ...(await malzemeOzetleri(db, alt))]),
    serbest,
    agaclar,
    esdegerler,
  });
}
// Canlıya almanın sonunda, aynı işlemde: liste her seferinde tamdır, plan artık istemiyorsa satın almadaki satır silinir.
export async function planIhtiyaclariniBildir(db: Db): Promise<void> {
  await planIhtiyaclariniYaz(db, await canliPlanIhtiyaclari(db));
}
export type { PlanIhtiyaci };
