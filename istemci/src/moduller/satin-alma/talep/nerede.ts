// Talep eden "istediğim şey nerede, ne zaman gelir" diye kalem kalem okur. Nokta talebin durumundan, beklenen geliş kalemin
// sipariş termininden gelir; veri yoksa boş kalır, uydurulmaz.
import { KAPANIS_ADLARI } from '#paylasilan/siparis-kapanisi.ts';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';

export type Kalem = Talebim['kalemler'][number];
export const NEREDE_ADIMLARI = ['Talep', 'Teklif', 'Onay', 'Sipariş', 'Geldi'] as const;
export type NeredeGrubu = 'sizde' | 'satin' | 'yolda' | 'geldi' | 'kapandi' | 'iptal';
export interface Nerede {
  // Yanık nokta sayısı; iptalde ve kalanı kapatılan kalemde nokta yok (null).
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
  // 5692: kalanı kapatılan kalem gelmez; termini ve gecikmesi de kalmaz.
  if (k.kapanis) return { beklenen: null, gecGun: null, pay: 0, sira: null, metin: KAPANIS_ADLARI[k.kapanis], grup: 'kapandi' };
  // Talep bütün siparişleri tamamlanınca "teslim alındı" olur; bütünü gelen kalem o güne kadar beklemez, gelmiştir.
  if (t.durum === 'teslim_alindi' || (Number(k.miktar) > 0 && Number(k.gelenMiktar ?? 0) >= Number(k.miktar))) return { ...temel, sira: 5, metin: 'Geldi', grup: 'geldi' };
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
  // Bütün kalemler geldi: termin ve gecikme geçmiş bilgisidir.
  geldi: boolean;
  // En geç kalan kalemin gecikmesi: her kalem kendi ihtiyaç gününe göre; hiçbiri geç değilse null.
  gecGun: number | null;
  gecKalem: number;
  // Siparişi verilmiş ya da gelmiş kalem; `terminsiz`: siparişte olup teslim günü yazılmamış olanı.
  siparisli: number;
  terminsiz: number;
  kalem: number;
}
// Satırdaki iki tarihin farkı gecikmeyle aynı değilse (geç kalan, en son gelecek kalem değildir) rozet gecikmenin kalemde olduğunu söyler.
export function gecikmeMetni(t: Talebim, n: TalepTermini): string | null {
  if (n.gecGun === null) return null;
  if (t.ihtiyacTarihi !== null && gun(n.gun) - gun(t.ihtiyacTarihi) === n.gecGun) return `+${String(n.gecGun)} gün`;
  return n.gecKalem === 1 ? `1 kalem ${String(n.gecGun)} gün geç` : `En çok ${String(n.gecGun)} gün geç`;
}
// Talebin tek terminde özeti: beklenen kalemlerin en geç teslim günü; beklenen yoksa gelenlerinki. Siparişsiz ya da iptal talebin termini yoktur; kalanı kapatılan kalem sayılmaz.
export function talepTermini(t: Talebim): TalepTermini | null {
  if (t.durum === 'iptal') return null;
  const nerede = t.kalemler.map((k) => kalemNerede(t, k)).filter((n) => n.grup !== 'kapandi');
  const siparisli = nerede.filter((n) => n.grup === 'geldi' || n.metin === 'Siparişte');
  const bekleyen = siparisli.filter((n) => n.grup !== 'geldi');
  const gunluler = bekleyen.some((n) => n.beklenen !== null) ? bekleyen : siparisli;
  const son = gunluler.flatMap((n) => n.beklenen ?? []).sort().at(-1);
  if (son === undefined) return null;
  const geldi = nerede.every((n) => n.grup === 'geldi');
  const gecler = (geldi ? siparisli : bekleyen).flatMap((n) => n.gecGun ?? []);
  return {
    gun: son, geldi, gecGun: gecler.length > 0 ? Math.max(...gecler) : null, gecKalem: gecler.length,
    siparisli: siparisli.length, terminsiz: bekleyen.filter((n) => n.beklenen === null).length, kalem: nerede.length,
  };
}
