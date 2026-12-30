// 5695: Depo işlerinde fason ve ürün sevki satırının adetleri, yapılamayan düğmesi ve nedeni.
import { adetBirimiMi } from '#paylasilan/fazla-miktari.ts';
import type { IsEylemiAnahtari, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { FIRMASIZ_DONECEK, FIRMASIZ_GITMEZ, ONCE_GONDERILIR, ONCEKI_ADIM_BITINCE } from './depo-isleri.ts';

export type IsAdetleri = NonNullable<IsSatiri['adetler']>;
type PasifEylem = NonNullable<IsSatiri['pasifEylemler']>[number];

export const IPTAL_GITMEDI = 'Emir iptal, parça gönderilmedi; siparişi satın alma kapatır.';
export const IPTAL_DONDU = 'Emir iptal, firmada parça yok; siparişi satın alma kapatır.';
export const IPTAL_GITMEZ = 'Emir iptal; parça gönderilmez.';
export const IPTAL_KAPANISSIZ = 'Emir iptal ve kapanışı açılmamış; dönüşünü üretim açar.';
export const HAZIR_KALMADI = 'Hazır parça kalmadı.';
export const SAGLAM_YOK = 'Gönderilebilecek sağlam parça yok.';
export const FIRMADA_KALMADI = 'Firmada parça kalmadı.';
export const OTEKI_SATIRDAN_GIDER = 'Gönderimi işin öteki satırından.';
export const OTEKI_SATIRDAN_DONER = 'Kabulü işin öteki satırından.';
export const BASKA_EMIRDE = 'İş başka emirde sürüyor; gönderimi onun satırından.';

// 'devredildi': emir iptal ama işini başka emir sürdürüyor (birleşen emir); siparişinin kabulü kapatılmaz.
export type IsinEmri = 'acik' | 'iptal' | 'iptal-kapanissiz' | 'devredildi';
export interface FasonDugmeleri {
  donusSatiri: boolean; emir: IsinEmri; giden: number | null; firmada: number | null;
  // Satırın göndereceği adet; dönüş satırında işin öteki satırlarının göndereceği.
  hazir: number | null;
  // hazir 0 iken parça var ama hatalı ya da kalite kararı bekliyor.
  saglamYok: boolean;
  firmasiz: boolean; gonderVar: boolean; kabulVar: boolean;
}
// İki düğmenin yapılamama nedeni; null: yapılır.
export function fasonDugmeNedenleri(d: FasonDugmeleri): { gonder: string | null; kabul: string | null } {
  return { gonder: gonderNedeni(d), kabul: kabulNedeni(d) };
}
function gonderNedeni(d: FasonDugmeleri): string | null {
  if (d.emir === 'devredildi') return BASKA_EMIRDE;
  if (d.emir !== 'acik') return d.giden === 0 ? IPTAL_GITMEDI : d.firmada === 0 ? IPTAL_DONDU : IPTAL_GITMEZ;
  if (d.donusSatiri && d.hazir !== 0) return OTEKI_SATIRDAN_GIDER;
  if (d.firmasiz) return FIRMASIZ_GITMEZ;
  if (d.hazir === 0) return d.saglamYok ? SAGLAM_YOK : d.giden === 0 ? ONCEKI_ADIM_BITINCE : HAZIR_KALMADI;
  return d.gonderVar ? null : ONCEKI_ADIM_BITINCE;
}
function kabulNedeni(d: FasonDugmeleri): string | null {
  if (d.emir === 'devredildi') return d.kabulVar ? null : OTEKI_SATIRDAN_DONER;
  const iptal = d.emir !== 'acik';
  if (d.firmada === 0) return d.giden === 0 ? (iptal ? IPTAL_GITMEDI : ONCE_GONDERILIR) : iptal ? IPTAL_DONDU : FIRMADA_KALMADI;
  if (d.emir === 'iptal-kapanissiz') return IPTAL_KAPANISSIZ;
  if (d.kabulVar) return null;
  return d.firmasiz ? FIRMASIZ_DONECEK : OTEKI_SATIRDAN_DONER;
}

const GONDERENLER: readonly IsEylemiAnahtari[] = ['fasona-gonder', 'sevk-et', 'sevkiyata-birak'];
export const gonderenEylem = (s: Pick<IsSatiri, 'eylemler'>): IsEylemiAnahtari | null => s.eylemler.find((e) => GONDERENLER.includes(e.anahtar))?.anahtar ?? null;
// Yapılamayan eylem satırdan silinmez, nedeniyle pasife geçer. kabul: birleşmede düşmüş kabul düğmesi.
export function eylemleriPasifYap(s: IsSatiri, pasifler: readonly PasifEylem[], kabul: IsSatiri['eylemler'][number] | null = null): Pick<IsSatiri, 'eylemler' | 'pasifEylemler'> {
  const eylemler = [...s.eylemler, ...(kabul === null || s.eylemler.some((e) => e.anahtar === 'kabul-et') ? [] : [kabul])].filter((e) => !pasifler.some((p) => p.anahtar === e.anahtar));
  return { eylemler, ...(pasifler.length === 0 ? {} : { pasifEylemler: [...pasifler] }) };
}

// Siparişte kalan, firmadakinden çoksa depocu olmayan parçayı beklemesin. Hiç gitmemiş işte ve adet olmayan birimde yazılmaz.
export function sipariseGoreNot(s: Pick<IsSatiri, 'miktar' | 'birim'>, a: Pick<IsAdetleri, 'giden' | 'firmada'>): string | null {
  if (s.miktar === null || (s.birim !== null && !adetBirimiMi(s.birim)) || a.giden === null || a.giden === 0 || a.firmada === null || Number(s.miktar) <= a.firmada) return null;
  return `Siparişte ${String(Number(s.miktar)).replace('.', ',')} kalan, firmada ${String(a.firmada)}.`;
}

// Biten ürünün seçiminden (sevkKaynaklariSec) gönderilebilen sağlam adet. Kararı bekleyen, uygunsuzluktaki ya da fasona ayrılan parça varken eksik
// sevk reddedilir; yalnız stok eksikse çıkış geçer, eksik eksiye düşer (1059 a). Çıkış eksiye düşmeden kırmızıyı da alır: o varken yalnız sağlam sayılır.
export function urunHazirAdedi(istenen: bigint, r: { secim: readonly { kaliteDurumu: string; alinan: bigint }[]; eksik: bigint; engelli: bigint; ncrEngelli: bigint; fasonaAyrilan: bigint }): number {
  const saglam = r.secim.reduce((t, b) => t + (b.kaliteDurumu === 'red' ? 0n : b.alinan), 0n);
  const saglamKadar = saglam === 0n || r.eksik === 0n || r.engelli > 0n || r.ncrEngelli > 0n || r.fasonaAyrilan > 0n || r.secim.some((b) => b.kaliteDurumu === 'red');
  return Number((saglamKadar ? saglam : istenen) / 1000n);
}
