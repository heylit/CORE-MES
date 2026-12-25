import { useEffect, useMemo, useState } from 'react';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kaynakAdlariKur } from '../kaynak-kodu.tsx';
import { kaynakKur, stokOku, type StokKaynagi } from '../malzeme/kaynak.ts';
import { alimPlani, bitenler as malzemeBitenleri, malzemePlani, motorGirdisi, planIslemleri, tabanMs, tahsisEt } from '../malzeme/kurallar.ts';
import { malzemeListesi } from '../malzeme/liste.ts';
import { useAcikTalepler } from '../malzeme/TopluPlan.tsx';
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
  const { calisma: c, depo } = o; const talepler = useAcikTalepler(undefined);
  const [stok, stokYaz] = useState<StokKaynagi | null>(null);
  useEffect(() => {
    let bitti = false;
    void stokOku().then((s) => { if (!bitti) stokYaz(s); });
    return () => { bitti = true; };
  }, []);
  return useMemo(() => {
    const y = new Map<string, string>(); const baslangic = c?.D.meta?.baslangic;
    const islemler = c === null ? [] : planIslemleri(c.plan);
    if (c === null || stok === null || !baslangic || islemler.length === 0) return y;
    const taban = tabanMs(baslangic);
    if (taban === null) return y;
    const k = kaynakKur(c.D, taban, stok);
    const g = motorGirdisi({ D: c.D, malzemeler: k.malzemeler, alimlar: k.alimlar, islemler, biten: malzemeBitenleri(depo.durum?.emirler ?? depo.receteRotaKaydi, c.D), simdi, taban });
    const t = tahsisEt(g, taban);
    for (const m of malzemeListesi(alimPlani(g, taban, t), malzemePlani(g, taban, t).satirlar, simdi)) {
      const talepte = m.eksik > 0 && (talepler?.get(m.kod) ?? 0) >= m.eksik;
      if (talepte || (m.durum !== 'gecti' && m.durum !== 'eksik')) continue;
      for (const j of m.isler) if (!y.has(j)) y.set(j, stok.kartlar?.get(m.kod)?.kod ?? m.kod);
    }
    return y;
  }, [c, depo, stok, talepler, simdi]);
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
      yer, emirler, bag, biten, emirNo,
    });
    return { c, biten, emirNo, yer, D: c.D, simdi, kayitlar, fason, bagYok: bag === null, eskidi: !planGuncel(c) };
  }, [c, depo, emirNo, eksik, simdi, an]);
}
