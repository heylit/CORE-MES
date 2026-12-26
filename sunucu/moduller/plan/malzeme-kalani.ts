import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { ihtiyacaVerilen } from '../stok/disari.ts';
import { acikEmirKimlikleri, emirlerinDugumleri, emirlerinMalzemeIhtiyaci } from '../uretim-emirleri/disari.ts';
import { kalanIhtiyac } from './malzeme-kalani-kurallar.ts';
import { revizyonluStoklar, STOK_OKUR } from './mrp.ts';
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
  const { stoklar, disarida, bekleyen } = await revizyonluStoklar(db, satinAlinan, kartlar, true);
  const verilen = await ihtiyacaVerilen(db, idler);
  const dugumler = await emirlerinDugumleri(db, idler);
  const satinAlinanlar = new Set(satinAlinan);
  return {
    emirler: Object.fromEntries([...ihtiyaclar].flatMap(([id, l]) => {
      if (l === null) return [];
      const d = dugumler.get(id);
      const kalan = kalanIhtiyac(l.filter((x) => satinAlinanlar.has(x.malzemeNo)), new Map(verilen.filter((v) => v.emirId === id).map((v) => [v.malzemeId, Number(v.miktar)])));
      return [[String(id), kalan.map((x) => {
        const yol = d?.get(x.opNo)?.dugum ?? '0';
        return { kod: String(x.malzemeNo), dugum: yol === '0' ? null : yol, opNo: x.opNo, kalan: x.kalan };
      })]];
    })),
    stok: Object.fromEntries(satinAlinan.map((no) => [String(no), {
      serbest: Number(stoklar.get(no)?.serbest ?? 0), yolda: Number(disarida.get(no) ?? 0) + Number(bekleyen.get(no) ?? 0),
    }])),
  };
}
