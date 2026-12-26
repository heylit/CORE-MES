import type { OzetCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { SaglikTonu } from '../sistem/disari.ts';

export type Genel = 'iyi' | 'dikkat' | 'alarm';

// Yüksek ya da kritik açık alarm "alarm"dır; öbür açık ya da onaylanmış alarm, kilitli hesap ve duran tarama "dikkat".
export function genelDurum(o: OzetCevabi): Genel {
  if (o.acikAlarm.kritik + o.acikAlarm.yuksek > 0) return 'alarm';
  if (o.acikAlarm.orta + o.onaylanmisAlarm + o.kilitliHesap > 0 || o.taramaDurdu) return 'dikkat';
  return 'iyi';
}

export const GENEL_TONU: Record<Genel, SaglikTonu> = { alarm: 'hata', dikkat: 'uyari', iyi: 'tamam' };

export function guvenlikBasligi(o: OzetCevabi, durum: Genel): string {
  const acik = o.acikAlarm.kritik + o.acikAlarm.yuksek + o.acikAlarm.orta;
  if (durum === 'iyi') return 'Sorun yok';
  if (acik > 0) return `${acik} alarm bakılmalı`;
  return 'Dikkat edilecek bir şey var';
}

export function guvenlikAltMetni(o: OzetCevabi): string {
  const parcalar: string[] = [];
  const acik = o.acikAlarm.kritik + o.acikAlarm.yuksek + o.acikAlarm.orta;
  if (acik > 0) parcalar.push(`${o.acikAlarm.kritik + o.acikAlarm.yuksek} yüksek önemli, ${o.acikAlarm.orta} orta önemli açık alarm.`);
  if (o.onaylanmisAlarm > 0) parcalar.push(`${o.onaylanmisAlarm} onaylanmış alarm kapatılmayı bekliyor.`);
  if (o.kilitliHesap > 0) parcalar.push(`${o.kilitliHesap} hesap kilitli.`);
  if (o.taramaDurdu) parcalar.push('Güvenlik taraması son 5 dakikada koşmadı.');
  parcalar.push(o.girisler.hatali === 0 ? 'Hatalı giriş yok.' : `Son 24 saatte ${o.girisler.hatali} hatalı giriş.`);
  return acik + o.onaylanmisAlarm + o.kilitliHesap === 0 && !o.taramaDurdu ? `Açık alarm yok; tarama çalışıyor. ${parcalar.join(' ')}` : parcalar.join(' ');
}
