// Revizyon anahtarın son parçasıdır: yazma sonrası ['proses','parca',no] önekiyle bütün revizyonlar birlikte tazelenir.
export const anahtarlar = {
  pano: () => ['proses', 'pano'] as const,
  panoHalkalari: () => ['proses', 'pano', 'halkalar'] as const,
  parca: (malzemeNo: number, rev?: string | null) => (rev === undefined ? ['proses', 'parca', malzemeNo] as const : ['proses', 'parca', malzemeNo, rev] as const),
  ncKutuphanesi: () => ['proses', 'nc-kutuphanesi'] as const,
  pfmea: (malzemeNo: number) => ['proses', 'pfmea', malzemeNo] as const,
  // Yayınlanmış revizyon değişmez: yazmalar bu anahtarı tazelemez.
  pfmeaYayin: (malzemeNo: number, revizyon: number) => ['proses', 'pfmea-yayin', malzemeNo, revizyon] as const,
};
