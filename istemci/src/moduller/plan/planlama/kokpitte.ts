import type { PlanlamaEkranOzellikleri } from './gorunumler.ts';

// Plan Kokpit'te kurulur ve güncellenir; Motor salt okunur tahtadır (4246). Ekranlardaki "Planı kur", "Planı Kokpit'te güncelle" ve
// "<sipariş> Kokpit'te" seçenekleri yalnız Kokpit'i açar, planı kendileri kurmaz; ad ve not bunu söyler. Sipariş verilirse Kokpit onu
// seçili açar (Kokpit `secim.siparis` okur).
export const KOKPITTE_PLANLA = "Planı Kokpit'te güncelle";
export const KOKPITTE_PLANLA_NOTU = "Kokpit'i açar; plan oradaki Plan menüsünden güncellenir ya da baştan kurulur.";
export const KOKPITTE_KUR_NOTU = "Kokpit'i açar; plan oradaki Planı kur düğmesiyle kurulur.";
export const KOKPITTE_GOSTER_NOTU = 'Kokpit bu siparişi seçili açar.';
export function kokpitteGoster(o: Pick<PlanlamaEkranOzellikleri, 'git' | 'sec'>, siparis: string | null = null): void {
  if (siparis !== null) o.sec({ siparis, adim: null });
  o.git('kokpit');
}
