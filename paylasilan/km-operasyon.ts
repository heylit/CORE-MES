// Terminal paketinin operasyonu ile Kalite Merkezi'nin planı ve balon grupları arasındaki eşleme (sunucu ve istemci aynısını kullanır).
// Paket açık emrindir ve açıldığı günkü OP numarasını korur; rota sonradan yeniden dizilmiş olabilir. Operasyonun kimliği varsa eşleme
// yalnız onunladır; kimliği olmayan paket (rotasız emir, eski paket) numarayla eşleşir.
export interface PaketOperasyonu { opNo: number; operasyonId?: number }

export function paketOperasyonu(tmi: unknown): PaketOperasyonu | null {
  if (tmi === null || typeof tmi !== 'object') return null;
  const { opNo, operasyonId } = tmi as { opNo?: unknown; operasyonId?: unknown };
  return typeof opNo !== 'number' ? null : { opNo, ...(typeof operasyonId === 'number' ? { operasyonId } : {}) };
}

export const ayniOperasyon = (kayit: { operasyonId?: number | null | undefined; opNo: number | null }, op: PaketOperasyonu): boolean =>
  (op.operasyonId === undefined ? kayit.opNo === op.opNo : kayit.operasyonId === op.operasyonId);

// Operasyonu rotadan kalkan açık emrin planı `bagsizNumunePlanlari`ndadır; yalnız kimlikle bulunur, numarayla eşlenmez.
export function paketinNumunePlani<P extends { operasyonId?: number | null | undefined; opNo: number }>(
  parca: { numunePlanlari: readonly P[]; bagsizNumunePlanlari?: readonly P[] | undefined }, op: PaketOperasyonu,
): P | null {
  const adaylar = op.operasyonId === undefined ? parca.numunePlanlari : [...parca.numunePlanlari, ...(parca.bagsizNumunePlanlari ?? [])];
  return adaylar.find((p) => ayniOperasyon(p, op)) ?? null;
}

// 5682: iş emrine yazılmış özel numune planı pakete sunucunun yazdığı `tmi.emirNumune`de gelir ve parçanın planının yerine geçer. Paketin bağı
// (`kmNumune`) hangi planın kaçıncı sürümü olduğunu söyler; iki planın sürümleri ayrı sayılır.
export function emreOzelPlanli(paket: unknown): boolean {
  const b = paket !== null && typeof paket === 'object' ? (paket as Record<string, unknown>)['kmNumune'] : undefined;
  return b !== null && typeof b === 'object' && (b as Record<string, unknown>)['emir'] === true;
}
