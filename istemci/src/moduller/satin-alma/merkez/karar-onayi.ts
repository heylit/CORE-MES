import type { PurchaseRequest } from './tipler.ts';
import { clone, uid } from './util.ts';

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
