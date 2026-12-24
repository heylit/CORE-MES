// Revizyon anahtarın son parçasıdır: yazma sonrası ['proses','parca',no] önekiyle bütün revizyonlar birlikte tazelenir.
export const anahtarlar = {
  pano: () => ['proses', 'pano'] as const,
  panoHalkalari: () => ['proses', 'pano', 'halkalar'] as const,
  parca: (malzemeNo: number, rev?: string | null) => (rev === undefined ? ['proses', 'parca', malzemeNo] as const : ['proses', 'parca', malzemeNo, rev] as const),
  ncKutuphanesi: () => ['proses', 'nc-kutuphanesi'] as const,
  ncProgram: (id: number) => ['proses', 'nc-program', id] as const,
  // Ön rota (3958): liste ve ayrıntı aynı önekle tazelenir.
  onRotalar: () => ['proses', 'on-rota'] as const,
  onRota: (id: number) => ['proses', 'on-rota', id] as const,
  onRotaMaddeleri: (id: number) => ['proses', 'on-rota', id, 'maddeler'] as const,
  onRotaSecenekleri: () => ['proses', 'on-rota-secenekleri'] as const,
  // Benzer parçalar (4405): kartın modeline göre; analiz ve rota değiştikçe sunucu yeniden hesaplar.
  benzerParcalar: (malzemeNo: number) => ['proses', 'benzer-parcalar', malzemeNo] as const,
  // Operasyon kuralları (4406): kural yazılınca öneriler de bu önekle tazelenir.
  // Öneri kural anahtarının altında: kural yazılınca öneriler de tazelenir (4406).
  operasyonKurallari: () => ['proses', 'operasyon-kurallari'] as const,
  kesmeDegerleri: () => ['proses', 'kesme-degerleri'] as const,
  operasyonOnerileri: (sorgu: string) => ['proses', 'operasyon-kurallari', 'oneri', sorgu] as const,
  // Süre önerisi (4407): ölçüm defteri başka modülde yazılır; pencere her açılışta yeniden sorar (önbellek anahtarı sorgu metni).
  sureOnerileri: (sorgu: string) => ['proses', 'sure-onerileri', sorgu] as const,
  // Takım önerisi (4409): kesme değerleri anahtarının altında, değer yazılınca öneri de tazelenir.
  takimOnerileri: (malzemeNo: number, malzemeGrubu: string) => ['proses', 'kesme-degerleri', 'takim-onerisi', malzemeNo, malzemeGrubu] as const,
  sop: (malzemeNo: number) => ['proses', 'sop', malzemeNo] as const,
  pfmea: (malzemeNo: number) => ['proses', 'pfmea', malzemeNo] as const,
  // Yayınlanmış revizyon değişmez: yazmalar bu anahtarı tazelemez.
  pfmeaYayin: (malzemeNo: number, revizyon: number) => ['proses', 'pfmea-yayin', malzemeNo, revizyon] as const,
};
