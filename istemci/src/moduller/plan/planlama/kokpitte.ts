import type { PlanlamaEkranOzellikleri } from './gorunumler.ts';

// Plan Kokpit'te kurulur ve güncellenir; Motor salt okunur tahtadır (4246). Ekranlardaki "Planı kur", "Kokpit'te planla" ve
// "<sipariş> Kokpit'te" seçenekleri Kokpit'i açar; sipariş verilirse Kokpit onu seçili açar (Kokpit `secim.siparis` okur).
export const KOKPITTE_PLANLA = "Kokpit'te planla";
export const KOKPITTE_PLANLA_NOTU = 'Plan Kokpit\'te güncellenir ya da baştan kurulur.';
export const KOKPITTE_GOSTER_NOTU = 'Kokpit bu siparişi seçili açar; adımları tahtada görünür.';
export function kokpitteGoster(o: Pick<PlanlamaEkranOzellikleri, 'git' | 'sec'>, siparis: string | null = null): void {
  if (siparis !== null) o.sec({ siparis, adim: null });
  o.git('kokpit');
}
