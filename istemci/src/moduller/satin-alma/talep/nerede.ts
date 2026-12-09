// Talep eden "istediğim şey nerede, ne zaman gelir" diye kalem kalem okur. Nokta talebin durumundan, beklenen geliş kalemin
// sipariş termininden gelir; veri yoksa boş kalır, uydurulmaz.
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';

export type Kalem = Talebim['kalemler'][number];
export const NEREDE_ADIMLARI = ['Talep', 'Teklif', 'Onay', 'Sipariş', 'Geldi'] as const;
export type NeredeGrubu = 'sizde' | 'satin' | 'yolda' | 'geldi' | 'iptal';
export const GRUP_ADI: Record<NeredeGrubu, string> = {
  sizde: 'Sizi bekliyor', satin: 'Satın almada', yolda: 'Sipariş verildi (yolda)', geldi: 'Geldi', iptal: 'İptal',
};
export const GRUP_SIRASI: readonly NeredeGrubu[] = ['sizde', 'satin', 'yolda', 'geldi', 'iptal'];
// Süzgeç: "acik" varsayılandır (iptal ve gelmiş kalem dışında), "hepsi" kapalıları da getirir.
export type KalemSuzgeci = NeredeGrubu | 'acik' | 'hepsi';
export const kalemSuzgeceUyar = (n: Pick<Nerede, 'grup'>, s: KalemSuzgeci): boolean =>
  (s === 'hepsi' ? true : s === 'acik' ? n.grup === 'sizde' || n.grup === 'satin' || n.grup === 'yolda' : n.grup === s);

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
  const sira = t.durum === 'taslak' ? 0 : t.durum === 'onayda' ? 2 : 1;
  const metin = sira === 0 ? 'Satın almada' : sira === 2 ? 'Onayda' : 'Teklif toplanıyor';
  return { ...temel, sira, metin, grup: izinBekliyor ? 'sizde' : 'satin' };
}

export interface KalemSatiri { anahtar: string; t: Talebim; k: Kalem; n: Nerede }
export const kalemSatirlari = (talepler: readonly Talebim[]): KalemSatiri[] =>
  talepler.flatMap((t) => t.kalemler.map((k, i) => ({ anahtar: `${t.id}:${k.id ?? i}`, t, k, n: kalemNerede(t, k) })));
