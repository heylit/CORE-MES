export const anahtarlar = {
  kisiler: ['kisiler'] as const,
  eksikBilgi: ['kisiler', 'eksik-bilgi'] as const,
  roller: ['kisiler', 'roller'] as const,
  rolIslemleri: ['kisiler', 'rol-islemleri'] as const,
  raci: (isMerkeziId: number | null, istasyonId: number | null) => ['kisiler', 'raci', isMerkeziId, istasyonId] as const,
  raciKapsamlari: ['kisiler', 'raci-kapsamlari'] as const,
};
