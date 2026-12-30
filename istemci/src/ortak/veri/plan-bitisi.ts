// 5657: planlanan bitişi bilinmeyen emrin nedeni; emir sayfasında, haftalık raporda ve siparişte aynı yazılır.
export interface PlanBitisiEksigi { planEksikAdim?: number | undefined; planDonusuBilinmiyor?: boolean | undefined }

// Sayılacak nedeni yoksa null: plana hiç girmeyen ya da rotasının girdisi eksik emir.
export function planBitisiNedeni({ planEksikAdim = 0, planDonusuBilinmiyor = false }: PlanBitisiEksigi): string | null {
  const l = [...(planEksikAdim > 0 ? [`${String(planEksikAdim)} adım planda değil`] : []), ...(planDonusuBilinmiyor ? ['fasondan dönüş tarihi belli değil'] : [])].join('; ');
  return l === '' ? null : l.charAt(0).toLocaleUpperCase('tr-TR') + l.slice(1);
}
