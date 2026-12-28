// Talep eden "istediğim şey nerede, ne zaman gelir" diye kalem kalem okur. Nokta talebin durumundan, beklenen geliş kalemin
// sipariş termininden gelir; veri yoksa boş kalır, uydurulmaz.
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';

export type Kalem = Talebim['kalemler'][number];
export const NEREDE_ADIMLARI = ['Talep', 'Teklif', 'Onay', 'Sipariş', 'Geldi'] as const;
export type NeredeGrubu = 'sizde' | 'satin' | 'yolda' | 'geldi' | 'iptal';
export interface Nerede {
  // Yanık nokta sayısı; iptalde nokta yok (null).
  sira: number | null;
  metin: string;
  grup: NeredeGrubu;
  beklenen: string | null;
  // Beklenen geliş istenen günden kaç gün sonra; geç değilse ya da biri yoksa null.
  gecGun: number | null;
  // Siparişin bölündüğü firma sayısı; sipariş yoksa 0.
  pay: number;
}

const gun = (t: string) => Math.round(Date.parse(`${t.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export const miktarMetni = (m: string): string => { const n = Number(m); return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 4 }) : m; };

export function kalemNerede(t: Talebim, k: Kalem): Nerede {
  const beklenen = k.siparisTermini?.slice(0, 10) ?? null;
  const istenen = k.ihtiyacTarihi ?? t.ihtiyacTarihi;
  const fark = beklenen !== null && istenen ? gun(beklenen) - gun(istenen) : 0;
  const gecGun = fark > 0 ? fark : null;
  const pay = k.siparisPayAdedi ?? (beklenen ? 1 : 0);
  const izinBekliyor = (k.sartliAlternatifler ?? []).some((a) => a.izin === null);
  const temel = { beklenen, gecGun, pay };
  if (t.durum === 'iptal') return { ...temel, sira: null, metin: 'İptal', grup: 'iptal' };
  if (t.durum === 'teslim_alindi') return { ...temel, sira: 5, metin: 'Geldi', grup: 'geldi' };
  // Kalemin siparişi varsa talep henüz "onayda" kalsa da kalem siparişte sayılır.
  if (beklenen !== null || t.durum === 'siparis_verildi') return { ...temel, sira: 3, metin: 'Siparişte', grup: izinBekliyor ? 'sizde' : 'yolda' };
  // 4665: onay bekleyen talepte teklif istenmez; kalem talep onayındadır.
  if (t.durum === 'talep_onayda') return { ...temel, sira: 0, metin: t.onayiKaldirildi ? 'Onayı kaldırıldı' : 'Talep onayında', grup: izinBekliyor ? 'sizde' : 'satin' };
  const sira = t.durum === 'taslak' ? 0 : t.durum === 'onayda' ? 2 : 1;
  const metin = sira === 0 ? 'Satın almada' : sira === 2 ? 'Onayda' : 'Teklif toplanıyor';
  return { ...temel, sira, metin, grup: izinBekliyor ? 'sizde' : 'satin' };
}

export interface TalepTermini {
  gun: string;
  // En geç kalan kalemin gecikmesi: her kalem kendi ihtiyaç gününe göre; hiçbiri geç değilse null.
  gecGun: number | null;
  gecKalem: number;
  siparisli: number;
  kalem: number;
}
// Satırdaki iki tarihin farkı gecikmeyle aynı değilse (geç kalan, en son gelecek kalem değildir) rozet gecikmenin kalemde olduğunu söyler.
export function gecikmeMetni(t: Talebim, n: TalepTermini): string | null {
  if (n.gecGun === null) return null;
  if (t.ihtiyacTarihi !== null && gun(n.gun) - gun(t.ihtiyacTarihi) === n.gecGun) return `+${String(n.gecGun)} gün`;
  return n.gecKalem === 1 ? `1 kalem ${String(n.gecGun)} gün geç` : `En çok ${String(n.gecGun)} gün geç`;
}
// Talebin tek terminde özeti: siparişi verilmiş kalemlerin en geç teslim günü. Siparişsiz ya da iptal talebin termini yoktur.
export function talepTermini(t: Talebim): TalepTermini | null {
  if (t.durum === 'iptal') return null;
  const siparisli = t.kalemler.map((k) => kalemNerede(t, k)).filter((n) => n.beklenen !== null);
  if (siparisli.length === 0) return null;
  const gecler = siparisli.flatMap((n) => n.gecGun ?? []);
  return {
    gun: siparisli.map((n) => n.beklenen!).sort().at(-1)!, gecGun: gecler.length > 0 ? Math.max(...gecler) : null, gecKalem: gecler.length,
    siparisli: siparisli.length, kalem: t.kalemler.length,
  };
}
