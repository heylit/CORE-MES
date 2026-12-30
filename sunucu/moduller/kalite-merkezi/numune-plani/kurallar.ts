// Numune planı operasyona bağlıdır; OP numarası rotanın o günkü sırasıdır ve rota yeniden dizilince başka operasyona geçer. Eşleme bu yüzden
// kimlikledir. İki taraftan birinin kimliği yoksa (rotasız emir, numarası rotada hiç verilmemiş eski plan) yalnız numara kalır.
export interface OperasyonBagi { operasyonId: number | null; opNo: number }
export interface RotaOperasyonu { operasyonId: number; opNo: number }

// Kaydın bugünkü OP numarası. Operasyonu rotada olmayan ya da bilinmeyen kaydın yazıldığı numara bugün başka operasyondaysa null'dır: kayıt o
// operasyona geçmez, "operasyonu rotada yok" diye ayrı durur.
export function bugunkuOpNo(kayit: OperasyonBagi, rota: readonly RotaOperasyonu[]): number | null {
  const o = rota.find((x) => x.operasyonId === kayit.operasyonId);
  if (o !== undefined) return o.opNo;
  return rota.some((x) => x.opNo === kayit.opNo) ? null : kayit.opNo;
}

export function adiminPlani<T extends OperasyonBagi>(planlar: readonly T[], rota: readonly RotaOperasyonu[], adim: OperasyonBagi): T | undefined {
  if (adim.operasyonId !== null) return planlar.find((p) => p.operasyonId === adim.operasyonId);
  return planlar.find((p) => bugunkuOpNo(p, rota) === adim.opNo);
}

// Adımı silinmiş planın yeni adımı aynı operasyondur; numara yalnız iki taraf da operasyonsuzsa (rotasız emir) eşler.
export const sahipsizPlan = <T extends OperasyonBagi>(planlar: readonly T[], adim: OperasyonBagi): T | undefined =>
  planlar.find((p) => (adim.operasyonId === null && p.operasyonId === null ? p.opNo === adim.opNo : p.operasyonId !== null && p.operasyonId === adim.operasyonId));
