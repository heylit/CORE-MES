import { useMemo } from 'react';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kaynakAdlariKur } from '../kaynak-kodu.tsx';
import { useMalzemeOkumasi } from '../malzeme/plan-kancasi.ts';
import { bitenler, derle, girdiKur, plandanBitenler, planOku, simdiSaati, type Bitenler } from '../motor/kurallar.ts';
import { useAn } from '../motor/saat.ts';
import { useEmirNo, type EmirNo } from '../ortak/emir-no.ts';
import { kayitliPlan } from '../siparis/kurallar.ts';
import type { PlanVerisi, PlanlamaCalismasi } from '../tipler.ts';
import { satisKayitlari, type SatisKaydi } from './kurallar.ts';
import { fasonGunleri, type FasonGunu } from './nedenler.ts';

export interface SatisVerisi {
  c: PlanlamaCalismasi; biten: Bitenler; emirNo: EmirNo;
  // Tezgâh ya da fasoncu kimliği -> ekrandaki adı.
  yer: (m: string) => string;
  D: PlanVerisi; simdi: number; kayitlar: SatisKaydi[]; fason: FasonGunu[];
  // Sipariş bağı okunamadı (yetki yok ya da kaynak gelmedi): hiçbir emre "siparişe bağlı değil" denmez.
  bagYok: boolean;
  // Veri plandan sonra değişti: gün hesapları son planındır.
  eskidi: boolean;
}

// Eksik malzemesi olan sipariş -> malzemenin ekrandaki kodu. Stok okunurken ya da okunamazken eksik söylenmez; talebi açılan eksik sayılmaz.
function useEksikler(o: PlanlamaEkranOzellikleri, simdi: number): ReadonlyMap<string, string> {
  const { d, talepler } = useMalzemeOkumasi(o, simdi);
  return useMemo(() => {
    const y = new Map<string, string>();
    if (d === null || d.k.nereden === 'belge') return y;
    for (const m of d.liste) {
      const talepte = m.eksik > 0 && (talepler?.get(m.kod) ?? 0) >= m.eksik;
      if (talepte || (m.durum !== 'gecti' && m.durum !== 'eksik')) continue;
      for (const j of m.isler) if (!y.has(j)) y.set(j, d.kod(m.kod));
    }
    return y;
  }, [d, talepler]);
}

export function useSatisVerisi(o: PlanlamaEkranOzellikleri): SatisVerisi | null {
  const { calisma: c, depo } = o; const an = useAn();
  const emirNo = useEmirNo(depo.receteRotaKaydi, depo.durum?.emirler);
  const simdi = c === null ? 0 : simdiSaati(c, an); const eksik = useEksikler(o, simdi);
  return useMemo((): SatisVerisi | null => {
    if (c === null) return null;
    const emirler = depo.durum?.emirler ?? null; const plan = planOku(c); const kayitli = kayitliPlan(c);
    const biten = emirler === null ? plandanBitenler(c, plan) : bitenler(emirler, c.D);
    const fason = fasonGunleri(c, kayitli, emirler, depo.durum?.routes ?? null); const bag = depo.durum?.siparisBaglari ?? null;
    const yer = kaynakAdlariKur(c.D, emirNo).kaynak;
    const kayitlar = satisKayitlari({
      c, kayitli, plan, cx: plan === null ? null : derle(girdiKur(c, biten, an)), simdi, bugun: tesisGunu(an), fason, eksik,
      yer, emirler, bag, isaret: depo.durum?.emirIsaretleri ?? null, biten, emirNo,
    });
    return { c, biten, emirNo, yer, D: c.D, simdi, kayitlar, fason, bagYok: bag === null, eskidi: !planGuncel(c) };
  }, [c, depo, emirNo, eksik, simdi, an]);
}
