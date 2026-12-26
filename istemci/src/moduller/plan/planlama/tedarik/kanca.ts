import { useMemo } from 'react';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kaynakAdlariKur } from '../kaynak-kodu.tsx';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { useMalzemeOkumasi, type MalzemeDurumu } from '../malzeme/plan-kancasi.ts';
import { simdiSaati } from '../motor/kurallar.ts';
import { useAn } from '../motor/saat.ts';
import { useEmirNo, type EmirNo } from '../ortak/emir-no.ts';
import { fasonGunleri, type FasonGunu } from '../satis/nedenler.ts';
import { kayitliPlan } from '../siparis/kurallar.ts';
import type { PlanVerisi, PlanlamaCalismasi } from '../tipler.ts';
import { tedarikKayitlari, type TedarikKaydi } from './kurallar.ts';

export interface TedarikVerisi {
  c: PlanlamaCalismasi; D: PlanVerisi; simdi: number; bugun: string; emirNo: EmirNo; yer: (m: string) => string;
  kayitlar: TedarikKaydi[]; fason: FasonGunu[]; d: MalzemeDurumu | null;
  talepler: ReadonlyMap<string, number> | null | undefined;
  dusulemeyen: ReadonlyMap<string, string>;
  okunuyor: boolean; planVar: boolean;
}

export function useTedarikVerisi(o: PlanlamaEkranOzellikleri): TedarikVerisi | null {
  const { calisma: c, depo } = o; const an = useAn(); const simdi = c === null ? 0 : simdiSaati(c, an); const bugun = tesisGunu(an);
  const emirNo = useEmirNo(depo.receteRotaKaydi, depo.durum?.emirler); const { d, talepler, dusulemeyen, okunuyor } = useMalzemeOkumasi(o, simdi);
  return useMemo((): TedarikVerisi | null => {
    if (c === null) return null;
    const p = kayitliPlan(c); const fason = fasonGunleri(c, p, depo.durum?.emirler ?? null, depo.durum?.routes ?? null); const yer = kaynakAdlariKur(c.D, emirNo).kaynak;
    return { c, D: c.D, simdi, bugun, emirNo, yer, fason, d, talepler, dusulemeyen, okunuyor, planVar: p !== null, kayitlar: tedarikKayitlari({ D: c.D, bugun, d, talepler, fason, emirNo, yer }) };
  }, [c, depo, emirNo, simdi, bugun, d, talepler, dusulemeyen, okunuyor]);
}
