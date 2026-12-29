import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { esdegerGruplari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { planIhtiyaclariniYaz } from '../satin-alma/disari.ts';
import { ihtiyacaVerilen } from '../stok/disari.ts';
import { acikEmirKimlikleri, emirDurumlari, emirlerinMalzemeIhtiyaci, emirNolari, isEmriPlanBilgileri } from '../uretim-emirleri/disari.ts';
import { agacLotAdaylari } from './mrp-kurallar.ts';
import { hazirLotlariOku, lotluAgaclar, musteriArziGirdisi, revizyonluStoklar, sahipsizLotlariOku, uretimArzlariOku } from './mrp.ts';
import { acilacakUrunler, planIhtiyaclari, type PlanIhtiyaci } from './plan-ihtiyaci-kurallar.ts';
import type { MusteriArziGirdisi } from './musteri-arzi-kurallar.ts';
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
  // 4889: işin adıyla fasona giden malzeme serbest değildir ama alınmıştır, yeniden istenmez.
  const arzlar: MusteriArziGirdisi['arzlar'][number][] = [];
  const serbestOku = async (nolar: number[], turler: ReadonlyMap<number, { tur: string | null }> = new Map()) => {
    const { stoklar, disarida, bekleyen, musteriArzi } = await revizyonluStoklar(db, nolar, turler, true);
    arzlar.push(...musteriArzi);
    return nolar.flatMap((no) => {
      const s = stoklar.get(no)?.serbest, ek = [bekleyen.get(no), disarida.get(no)].filter((x) => x !== undefined);
      return s === undefined && ek.length === 0 ? [] : [[no, ek.length === 0 ? s! : String(ek.reduce((t, x) => t + Number(x), Number(s ?? '0')))] as const];
    });
  };
  const kartlar = await malzemeOzetleri(db, malzemeler);
  // 5151 (4620 madde 9 a, 4985): bitmiş işten kalan hazır lot ve artan parça MRP'deki gibi düşer. Atama bütün açık emirlere yapılır: canlı
  // planda olmayan emre düşen lot canlıdakinden de ağaçtan da ikinci kez düşmez.
  const sahipsiz = await sahipsizLotlariOku(db, true);
  const hazirLotlar = await hazirLotlariOku(db, sahipsiz.length === 0 ? [] : (await acikEmirKimlikleri(db)).map((e) => e.id), sahipsiz);
  const temel = {
    emirler: acik.map((id) => ({ id, no: nolar.get(id) ?? String(id) })),
    ihtiyaclar,
    sarflar: await ihtiyacaVerilen(db, acik),
    baslangiclar,
    kartlar,
    serbest: new Map(await serbestOku(malzemeler, kartlar)),
    hazirLotlar,
    uretimArzlari: await uretimArzlariOku(db, malzemeler, yerler),
  };
  // 1542 a: stokla karşılanamayan yarı mamul ve mamul ürün ağacıyla açılır (ağaç bu miktarla okunur, birim başına çevrilir).
  const { agaclar, agacLotlari } = await lotluAgaclar(db, acilacakUrunler({ ...temel, ...await musteriArziGirdisi(db, arzlar, acik) }), new Set(malzemeler), yerler, agacLotAdaylari(sahipsiz, hazirLotlar));
  const alt = [...new Set([...agaclar.values()].flatMap((m) => [...m.keys()]))].filter((no) => !temel.kartlar.has(no));
  const altKartlar = await malzemeOzetleri(db, alt);
  const serbest = new Map([...temel.serbest, ...(await serbestOku(alt, altKartlar))]);
  // 3463-1b: eşdeğer grubun stoğu birlikte sayılır; ihtiyacı olmayan üyenin stoğu da okunur.
  const esdegerler = await esdegerGruplari(db, [...malzemeler, ...alt]);
  const uyeler = [...new Set([...esdegerler.values()].flat())].filter((no) => !serbest.has(no));
  for (const [no, m] of await serbestOku(uyeler)) serbest.set(no, m);
  return planIhtiyaclari({
    ...temel,
    kartlar: new Map([...temel.kartlar, ...altKartlar]),
    serbest,
    agaclar,
    agacLotlari,
    esdegerler,
    ...await musteriArziGirdisi(db, arzlar, acik),
  });
}
// Canlıya almanın sonunda, aynı işlemde: liste her seferinde tamdır, plan artık istemiyorsa satın almadaki satır silinir.
export async function planIhtiyaclariniBildir(db: Db): Promise<void> {
  await planIhtiyaclariniYaz(db, await canliPlanIhtiyaclari(db));
}
export type { PlanIhtiyaci };
