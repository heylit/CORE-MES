import type { PurchaseRequest } from './tipler.ts';
import { clone, uid } from './util.ts';
import { supName } from './calc.ts';

// Karar onayı talebin onay defterine eklenen kayıttır; ret talebi değerlendirmeye döndürür. Ayrıntıdaki Onayla/Reddet ve
// Onaylar tablosundaki satır kararı (4436) aynı kaydı yazar; sunucu limit, dört göz ve vekaleti kendisi denetler.
export function kararOnayiKaydi(r: PurchaseRequest, sonuc: 'onay' | 'ret', not: string, ben: { id: string; name: string }): PurchaseRequest {
  const n = clone(r);
  const aw = n.award!;
  aw.approvals = aw.approvals || [];
  aw.approvals.push({ id: uid(), at: Date.now(), by: ben.id, name: ben.name, decision: sonuc === 'onay' ? 'approved' : 'rejected', note: not });
  if (sonuc === 'ret') n.status = 'eval';
  return n;
}

// 4661 D2: kararı veren (ya da bu oturumda onaya gönderen) kişi kendi kararını onaylarken ayrı onay penceresi görür; "Onaya gönder"e
// çift basış onaya dönüşmez. Dört göz açıkken kararı verene Onayla hiç çıkmaz (sunucu da reddeder).
const buOturumdaGonderilen = new Set<string>();
// İşaret kişiye bağlıdır: aynı sekmede başka kişi oturum açarsa onun için kendi kararı sayılmaz.
export const onayaGonderildiIsaretle = (talepId: string, benId: string | null | undefined): void => { if (benId) buOturumdaGonderilen.add(`${benId}:${talepId}`); };
// Testler arasında işaret silinir.
export const onayaGonderilenleriUnut = (): void => { buOturumdaGonderilen.clear(); };
export function kendiKarariMi(r: Pick<PurchaseRequest, 'id' | 'award'>, benId: string | null | undefined): boolean {
  if (benId === null || benId === undefined || benId === '') return false;
  return buOturumdaGonderilen.has(`${benId}:${r.id}`) || (r.award?.kararVerenId ?? null) === benId;
}
export const KENDI_ONAYI_METNI = 'Bu kararı siz verdiniz. Onaylayınca sipariş verilebilir.';
export const kendiTalebiMetni = (planlama: boolean): string => `Bu talebi siz açtınız. Onaylayınca talep ${planlama ? '2. onaya gider' : 'satın almaya düşer'}.`;
export const BASKA_ONAY_BEKLENIYOR = 'Başka bir yetkilinin onayı bekleniyor.';
/** Kararın seçtiği tedarikçiler (tek ya da bölünmüş), onay penceresinde. */
export function kararFirmalari(r: Pick<PurchaseRequest, 'award' | 'quotes'>): string {
  const a = r.award;
  const idler = !a ? [] : a.mode === 'split' ? [...new Set(Object.values(a.splits ?? {}))] : a.quoteId ? [a.quoteId] : [];
  return idler.map((id) => r.quotes.find((q) => q.id === id)).filter((q) => q !== undefined).map((q) => supName(q)).join(', ');
}
