import type { SmartesGonderimHali } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';

// 5099: iş emri SmartES'e kişi isteyince gider. Gönderilmiş iş emrinin özeti ile bugünkü değeri arasındaki fark ve adımın hali.
export const GONDERIM_KIPI_AYARI = 'smartes.gonderim-kipi';
export const elleMi = (deger: unknown): boolean => deger !== 'otomatik';

export const adimGidebilirMi = (hal: SmartesGonderimHali): boolean => hal !== 'gitmez' && hal !== 'guncel';

export interface GonderimFarki { alan: string; eski: string | null; yeni: string | null; ana: boolean }

// Yalnız ana alanlar tezgâhtaki işi değiştirir ve "Değişti" uyarısı verir. Ötekiler (tarih, aday makine, öncelik) her plan turunda
// oynayabilir: uyarıya çevrilse uyarı okunmaz olurdu.
const ALANLAR: Readonly<Record<string, { ad: string; ana: boolean }>> = {
  Quantity: { ad: 'Adet', ana: true }, StockNo: { ad: 'Stok', ana: true }, OperationCode: { ad: 'Operasyon', ana: true }, WorkstationCode: { ad: 'İstasyon', ana: true },
  MachineCode: { ad: 'Makine', ana: false }, WorkOrdersDate: { ad: 'Başlangıç', ana: false }, DeliveryDatetime: { ad: 'Termin', ana: false }, Priority: { ad: 'Öncelik', ana: false },
  ProjectCode: { ad: 'Proje', ana: false }, Description: { ad: 'Açıklama', ana: false }, StockDescription: { ad: 'Stok adı', ana: false },
  EstimatedPreparationTime: { ad: 'Hazırlık süresi', ana: false }, EstimatedRunTime: { ad: 'Üretim süresi', ana: false }, EstimatedResetTime: { ad: 'Değişim süresi', ana: false },
};
const SURELER = new Set(['EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime']);
const TARIHLER = new Set(['WorkOrdersDate', 'DeliveryDatetime']);

function alanlar(ozet: string): Map<string, string | null> {
  const m = new Map<string, string | null>();
  let dizi: unknown;
  try { dizi = JSON.parse(ozet); } catch { return m; }
  if (!Array.isArray(dizi)) return m;
  for (const o of dizi as unknown[]) {
    if (Array.isArray(o) && typeof o[0] === 'string') m.set(o[0], o[1] === null || o[1] === undefined || o[1] === '' ? null : String(o[1]));
  }
  return m;
}

// `gun`: gönderilen günün tesis tarihi metni (yyyy-aa-gg). `baslangicPlanli` değilse iş emrinin tarihi yalnız "bugün"dür; gün dönmesi fark sayılmaz.
export function gonderimFarklari(eski: string, yeni: string, baslangicPlanli: boolean, gun: (iso: string) => string): GonderimFarki[] {
  const e = alanlar(eski);
  const y = alanlar(yeni);
  return Object.entries(ALANLAR).flatMap(([ad, t]) => {
    if (ad === 'WorkOrdersDate' && !baslangicPlanli) return [];
    // Süre gönderimi açılıp kapanınca süre alanı özetten bütünüyle girer ya da çıkar; bu bir iş değişikliği değildir.
    if (SURELER.has(ad) && e.has(ad) !== y.has(ad)) return [];
    const metin = (d: string | null): string | null => (d !== null && TARIHLER.has(ad) ? gun(d) : d);
    const [a, b] = [metin(e.get(ad) ?? null), metin(y.get(ad) ?? null)];
    return a === b ? [] : [{ alan: t.ad, eski: a, yeni: b, ana: t.ana }];
  });
}

export const anaFarkVar = (f: readonly GonderimFarki[] | null): boolean => f !== null && f.some((x) => x.ana);
export const farkMetni = (f: readonly GonderimFarki[]): string => f.map((x) => `${x.alan} ${x.eski ?? 'boş'} → ${x.yeni ?? 'boş'}`).join(', ');

// Elle kipinde kendiliğinden kapanış yalnız işi bitmiş ya da iptal edilmiş adımdadır: taslağa dönen, fasona çevrilen ya da eşlemesi kalkan
// adım SmartES'te olduğu gibi kalır. Silinmiş adım (undefined) kapanır.
export function kendiligindenKapanirMi(a: { durum: string; emirDurumu: string } | undefined): boolean {
  return a === undefined || a.durum === 'tamam' || a.durum === 'iptal' || a.emirDurumu === 'bitti' || a.emirDurumu === 'iptal';
}
