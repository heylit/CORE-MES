import { ayarTaslagi, farklar, kisitYaz, panelKisitAdi } from '../ayarlar/alanlar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { ayarKomutu } from './taslak.ts';

// 4302: yeni çalışma bütün kısıtlar kapalı başlar (3414-4 b); personel ya da yetkinlik kısıtı kapalıyken motor kişiyi saymaz, aynı kişi aynı
// saatte hem makinede hem el işinde görünebilir. Kokpit bunu planın üstünde söyler. Saf.
export const PERSONEL_KISITLARI = ['personel', 'yetkin'] as const;
export const PERSONEL_UYARISI = 'Personel kısıtı kapalı: aynı kişi aynı saatte birden çok işe düşebilir.';

export interface PersonelUyarisi { kapali: string[]; adlar: string[] }

export function personelUyarisi(c: Pick<PlanlamaCalismasi, 'kapali'>): PersonelUyarisi | null {
  const kapali = PERSONEL_KISITLARI.filter((k) => c.kapali.includes(k));
  return kapali.length === 0 ? null : { kapali, adlar: kapali.map(panelKisitAdi) };
}

// Kısayolun komutu: yalnız kapalı olan personel kısıtları açılır; öteki ayar ve kısıtlar olduğu gibi kalır.
export function personelAcKomutu(c: PlanlamaCalismasi): TaslakKomutu | null {
  const u = personelUyarisi(c);
  if (u === null) return null;
  const t = u.kapali.reduce((x, k) => kisitYaz(x, k, true), ayarTaslagi(c));
  return ayarKomutu(c, t, farklar(c, t).join('; '));
}
