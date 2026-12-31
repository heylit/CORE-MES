import { DOF_TURLERI, ETKINLIKLER, KOK_NEDEN_YONTEMLERI } from '../dof/dof-kurallari.ts';
import { ayEkle } from '../kurallar.ts';
import { dofOnDegerleri } from '../ncr/ncr-kurallari.ts';
import { KAPALI, MRB, MRB_KARAR_BEKLIYOR } from '../sabitler.ts';
import type { Dof, Ncr, Vir } from '../tipler.ts';
import { siradakiNo, type KmVerisi } from '../veri.ts';
import { musteriMrb, VIR_KARARLARI, VIR_TALEPLERI, VIR_TASLAK, virOnDegerleri } from '../vir/vir-kurallari.ts';
import { kapandiMi, kararsizMi, sonCevap, type Olay } from './asama.ts';

// Kayıt penceresinin adımlarının yazdığı kayıtlar. `durum` elle seçilmez, adımla birlikte yazılır: raporlar ve göstergeler onu okuyor.
export const KARARLAR: readonly string[] = MRB.filter((k) => k !== MRB_KARAR_BEKLIYOR);
export const kisaKarar = (k: string | undefined): string => (k ?? '').split(' (')[0]!;
export const musteriGerekir = (karar: string): boolean => karar.includes('müşteri onaylı');

export const DOF_ACILDI = 'DÖF açıldı';
const DEGERLENDIRMEDE = 'MRB değerlendirmesinde';

export const kararYaz = (n: Ncr, mrb: string, gerekce: string): Ncr => ({ ...n, mrb, mrbGerekce: gerekce.trim(), durum: !n.durum || n.durum === 'Açık' ? DEGERLENDIRMEDE : n.durum });

// Sorumlusu yazılmamış uygunsuzluğun DÖF'ü, kararı verene açılır: DÖF sorumlusuz kaydedilemez.
export function yeniDof(n: Ncr, veri: Pick<KmVerisi, 'capa' | 'kisi'>, kimlik: string, bugun: string): Dof {
  return {
    _id: kimlik, no: siradakiNo(veri.capa, 'DOF'), ...dofOnDegerleri(n), sorumlu: n.sorumlu || veri.kisi, acilis: bugun, termin: ayEkle(bugun, 1),
    tur: DOF_TURLERI[0], yontem: KOK_NEDEN_YONTEMLERI[0], adim: 0, durum: 'Açık', kokNeden: '', aksiyon: '', etkinlik: ETKINLIKLER[0], etkinlikKanit: '',
  };
}

export const talepOf = (karar: string): string => VIR_TALEPLERI.find((t) => t === kisaKarar(karar)) ?? VIR_TALEPLERI[0];
export function yeniTalep(n: Ncr, veri: Pick<KmVerisi, 'capa' | 'vir' | 'kisi'>, kimlik: string, bugun: string, karar: string, gerekce: string): Vir {
  return { _id: kimlik, no: siradakiNo(veri.vir, 'VIR'), tarih: bugun, ...virOnDegerleri(n, veri.capa, veri.kisi), birim: 'mm', talep: talepOf(karar), gerekce: gerekce.trim(), durum: VIR_TASLAK };
}

export const cevapKarari = (v: Vir, kabul: boolean): string => VIR_KARARLARI[kabul ? (v.talep === 'Tamir' ? 1 : 0) : 2]!;

export const ADET_KURALI = /^\d{1,11}([.,]\d{1,3})?$/;
export const adetOku = (m: string): number | null => (ADET_KURALI.test(m.trim()) && Number(m.trim().replace(',', '.')) > 0 ? Number(m.trim().replace(',', '.')) : null);

// Müşterinin onayladığı karar uygunsuzlukta yazılı olandan farklıysa sessizce ezilmez, sorulur. Ret sorulmaz: verilmiş karar durur.
export function sorulacakOnay(o: Olay): { v: Vir; mrb: string } | null {
  if (o.ncr === null || kapandiMi(o.ncr) || kararsizMi(o.ncr)) return null;
  const v = sonCevap(o.virler), mrb = v === null ? null : musteriMrb(v);
  return v !== null && mrb !== null && musteriGerekir(mrb) && mrb !== o.ncr.mrb ? { v, mrb } : null;
}

// Uygunsuzluk kapanırken süren işler; kapatmayı durdurmaz, kişiye adıyla söylenir.
export const surenIsler = (o: Olay): string[] => [
  ...o.virler.filter((v) => v.durum === 'Müşteride').map((v) => `${v.no ?? 'Talep'} müşteride`),
  ...o.dofler.filter((d) => d.durum !== KAPALI).map((d) => `${d.no ?? 'DÖF'} sürüyor`),
];
