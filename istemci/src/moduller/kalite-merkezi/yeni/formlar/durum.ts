import type { FormKaydi } from '../tipler.ts';

export const ONAYLANDI = 'Onaylandı';
export const ONAY_BEKLIYOR = 'Onay bekliyor';
export const TASLAK = 'Taslak';
export const durumOf = (r: Pick<FormKaydi, 'durum'>): string => r.durum || ONAYLANDI;
