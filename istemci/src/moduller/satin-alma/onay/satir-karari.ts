import { onaylayabilir } from '../merkez/roles.ts';
import { S, backend, canWrite, saveRequest, yazimSonucu } from '../merkez/store.ts';
import { toast } from '../merkez/ui.ts';
import { clone, uid } from '../merkez/util.ts';
import type { OnayGecmisiSatiri } from './gecmis.ts';

// 4436: Onaylar tablosunda satırdan karar. Her tür kendi var olan yazma yolunu kullanır (yeni uç yok): karar onayı talebin
// onay defterine kayıt (ayrıntıdaki Onayla/Reddet ile aynı), sipariş ve değişiklik önerisi öneri kararı, talep onayı talep onayı kararı.
export type SatirSonucu = 'onay' | 'ret';

export function satirKarariVerilir(s: OnayGecmisiSatiri): boolean {
  return s.durum === 'bekliyor' && onaylayabilir();
}

export async function satirKarari(s: OnayGecmisiSatiri, sonuc: SatirSonucu, not: string): Promise<boolean> {
  const r = S.requests[s.talepId];
  if (!r || !onaylayabilir()) return false;
  if (sonuc === 'ret' && not.trim() === '') { toast('Ret nedenini yazın.'); return false; }
  if (s.tur === 'talep') {
    const ok = await backend.talepOnayiKarari(r.id, sonuc, not);
    if (ok) toast(sonuc === 'onay' ? 'Talep onaylandı, satın almaya düştü' : 'Talep reddedildi, sahibine döndü');
    return ok;
  }
  if (s.anahtar.startsWith('s:')) {
    const degisiklik = r.siparisOnerisi?.tur === 'siparis-degistir';
    const ok = await backend.siparisOnerisiKarari(r.id, sonuc, not);
    if (ok) toast(degisiklik ? (sonuc === 'onay' ? 'Değişiklik onaylandı, siparişe uygulandı' : 'Değişiklik reddedildi') : sonuc === 'onay' ? 'Onaylandı, sipariş verildi' : 'Sipariş önerisi reddedildi');
    return ok;
  }
  if (!r.award || !canWrite()) return false;
  const n = clone(r);
  const aw = n.award!;
  aw.approvals = aw.approvals || [];
  aw.approvals.push({ id: uid(), at: Date.now(), by: S.me?.id ?? '', name: S.me?.name ?? '', decision: sonuc === 'onay' ? 'approved' : 'rejected', note: not });
  if (sonuc === 'ret') n.status = 'eval';
  saveRequest(n, sonuc === 'onay' ? `Onaylandı${not ? `: ${not}` : ''}` : `Reddedildi: ${not}`);
  const ok = await yazimSonucu('requests', n.id);
  if (ok) toast(sonuc === 'onay' ? 'Onaylandı' : 'Reddedildi, değerlendirmeye döndü');
  return ok;
}
