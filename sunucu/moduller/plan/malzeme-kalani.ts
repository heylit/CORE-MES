import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { ihtiyacaVerilen } from '../stok/disari.ts';
import { acikEmirKimlikleri, emirlerinDugumleri, emirlerinMalzemeIhtiyaci } from '../uretim-emirleri/disari.ts';
import { kalanIhtiyac } from './malzeme-kalani-kurallar.ts';
import { musteriArziGirdisi, revizyonluStoklar, STOK_OKUR } from './mrp.ts';
import { musterinin, musteriPayiniDus, type MusteriArziGirdisi } from './musteri-arzi-kurallar.ts';
import { SATIN_ALINAN_TURLER } from './plan-ihtiyaci-kurallar.ts';

// 5195: satın almaya yazılan ihtiyaçla (plan-ihtiyaci.ts) aynı kaynaklar, plandan bağımsız: ekran taslaktaki işi de sayar, günü kendi planından alır.
// Yetki: işin brüt ihtiyacını Planlama ve Satın Alma okurları planlama çalışmasında zaten görür; stoktan gelen miktar stok okuma yetkisi ister.
export async function malzemeKalani(db: Db, kullanici: Kullanici): Promise<MalzemeKalaniCevabi> {
  if (!STOK_OKUR.some((i) => islemVarMi(kullanici, i))) return { emirler: null, stok: null };
  const idler = (await acikEmirKimlikleri(db)).map((e) => e.id);
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, idler);
  const nolar = [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((x) => x.malzemeNo)))];
  const kartlar = await malzemeOzetleri(db, nolar);
  const satinAlinan = nolar.filter((no) => SATIN_ALINAN_TURLER.has(kartlar.get(no)?.tur ?? ''));
  const { stoklar, disarida, bekleyen, musteriArzi: arzlar } = await revizyonluStoklar(db, satinAlinan, kartlar, true);
  const verilen = await ihtiyacaVerilen(db, idler);
  const dugumler = await emirlerinDugumleri(db, idler);
  const satinAlinanlar = new Set(satinAlinan);
  const kalanlar = [...ihtiyaclar].flatMap(([emirId, l]) => (l === null ? []
    : kalanIhtiyac(l.filter((x) => satinAlinanlar.has(x.malzemeNo)), new Map(verilen.filter((v) => v.emirId === emirId).map((v) => [v.malzemeId, Number(v.miktar)])))
      .map((x) => ({ ...x, emirId, miktar: x.kalan }))));
  // 5459: müşterinin malı ekranın ortak stoğuna girmez; kendi işinin kalanından düşülür.
  const { musteriArzi } = await musteriArziGirdisi(db, arzlar, idler);
  const dusulen = musteriArzi === undefined ? kalanlar : satinAlinan.flatMap((no) => musteriPayiniDus(no, kalanlar.filter((x) => x.malzemeNo === no), musteriArzi));
  return {
    emirler: Object.fromEntries([...ihtiyaclar].flatMap(([id, l]) => {
      if (l === null) return [];
      const d = dugumler.get(id);
      return [[String(id), dusulen.filter((x) => x.emirId === id).map(({ miktar: kalan, ...x }) => {
        const yol = d?.get(x.opNo)?.dugum ?? '0';
        return { kod: String(x.malzemeNo), dugum: yol === '0' ? null : yol, opNo: x.opNo, kalan };
      })]];
    })),
    stok: Object.fromEntries(satinAlinan.map((no) => {
      const serbest = Number(stoklar.get(no)?.serbest ?? 0), yolda = Number(disarida.get(no) ?? 0) + Number(bekleyen.get(no) ?? 0), onlarin = musterinin(musteriArzi, no);
      return [String(no), { serbest: serbest - Math.min(Math.max(0, serbest), onlarin), yolda: yolda - Math.max(0, onlarin - Math.max(0, serbest)) }];
    })),
  };
}

// Motorun gördüğü kalan: yalnız malzemesi verilmiş emirler ve verilen malzemeler; ötekilerin planı değişmez. Motor okuyucusu ekranın gördüğünden
// bağımsızdır: miktar cevaba girmez, plan yalnız işin ne kadar malzeme beklediğini bilir.
// 5459: müşterinin malı motorun ortak stoğunda değildir; o müşterinin işi onu verilmiş gibi beklemez.
export async function motorMalzemeKalani(
  db: Db, idler: readonly number[], musteriArzi?: MusteriArziGirdisi,
): Promise<Record<string, { kod: string; dugum: string | null; opNo: number; kalan: number }[]>> {
  const verilenler = new Map<number, Map<number, number>>();
  const verilenYaz = (emirId: number, malzemeNo: number, miktar: number): void => {
    const m = verilenler.get(emirId) ?? new Map<number, number>();
    verilenler.set(emirId, m.set(malzemeNo, (m.get(malzemeNo) ?? 0) + miktar));
  };
  for (const v of await ihtiyacaVerilen(db, idler)) if (Number(v.miktar) > 0) verilenYaz(v.emirId, v.malzemeId, Number(v.miktar));
  for (const id of idler) for (const x of musteriArzi?.arzlar ?? []) if (musteriArzi!.musteriler.get(id) === x.firmaId) verilenYaz(id, x.malzemeId, 0);
  if (verilenler.size === 0) return {};
  const verilmis = [...verilenler.keys()];
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, verilmis);
  const dugumler = await emirlerinDugumleri(db, verilmis);
  const kalanlar = verilmis.flatMap((emirId) => kalanIhtiyac((ihtiyaclar.get(emirId) ?? []).filter((x) => verilenler.get(emirId)!.has(x.malzemeNo)), verilenler.get(emirId)!)
    .map((x) => ({ ...x, emirId, miktar: x.kalan })));
  const dusulen = musteriArzi === undefined ? kalanlar : [...new Set(kalanlar.map((x) => x.malzemeNo))].flatMap((no) => musteriPayiniDus(no, kalanlar.filter((x) => x.malzemeNo === no), musteriArzi));
  return Object.fromEntries(verilmis.map((id) => [String(id), dusulen.filter((x) => x.emirId === id).map((x) => {
    const yol = dugumler.get(id)?.get(x.opNo)?.dugum ?? '0';
    return { kod: String(x.malzemeNo), dugum: yol === '0' ? null : yol, opNo: x.opNo, kalan: x.miktar };
  })]));
}
