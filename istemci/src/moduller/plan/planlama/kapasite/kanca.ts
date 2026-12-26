import { useMemo } from 'react';
import { kaynakAdlariKur, type KaynakAdlari } from '../kaynak-kodu.tsx';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { bitenler } from '../malzeme/kurallar.ts';
import { baslangicMs, takvimKur, type Takvim } from '../maliyet/kurallar.ts';
import { simdiSaati } from '../motor/kurallar.ts';
import { useAn } from '../motor/saat.ts';
import { useEmirNo } from '../ortak/emir-no.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { planDisiSiparis } from './kurallar.ts';

export interface KapasiteVerisi { c: PlanlamaCalismasi; T: Takvim; simdi: number; adlar: KaynakAdlari; planDisi: number }

export function useKapasiteVerisi(o: PlanlamaEkranOzellikleri): KapasiteVerisi | null {
  const { calisma: c, depo } = o; const an = useAn(); const simdi = c === null ? 0 : simdiSaati(c, an); const emirNo = useEmirNo(depo.receteRotaKaydi, depo.durum?.emirler);
  const T = useMemo(() => (c === null || c.plan === null || baslangicMs(c.D) === null ? null : takvimKur(c)), [c]);
  const planDisi = useMemo(() => (c === null ? 0 : planDisiSiparis(c, bitenler(depo.durum?.emirler ?? depo.receteRotaKaydi, c.D).siparis)), [c, depo]);
  return useMemo(() => (c === null || T === null ? null : { c, T, simdi, adlar: kaynakAdlariKur(c.D, emirNo), planDisi }), [c, T, simdi, emirNo, planDisi]);
}
