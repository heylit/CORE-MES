import type { SmartesSayilarCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { ANLIK_SURESI_MS } from '../istemci.ts';

// 5099: emrin SmartES üretim sayıları ve bunların CORE'a alınması.
type Adim = SmartesSayilarCevabi['adimlar'][number];
const GUN_MS = 86_400_000;

// WorkordersList iş emrini planlanan başlangıcıyla süzer: aralık gönderilmiş en erken ve en geç başlangıcı kapsar, emir açıldığından bugüne uzanır.
export function uretilenAraligi(ozetler: readonly (string | null)[], acilma: Date, simdi: Date, tarihler: readonly (Date | null)[] = []): { bas: Date; son: Date } {
  const anlar = [acilma.getTime(), simdi.getTime(), ...tarihler.flatMap((t) => t?.getTime() ?? [])];
  for (const o of ozetler) {
    const an = Date.parse(/"WorkOrdersDate","([^"]+)"/.exec(o ?? '')?.[1] ?? '');
    if (!Number.isNaN(an)) anlar.push(an);
  }
  return { bas: new Date(Math.min(...anlar) - GUN_MS), son: new Date(Math.max(...anlar) + GUN_MS) };
}

export interface UretilenAdet { saglam: number | null; hatali: number | null }
export const AYNI_NUMARA = 'SmartES’te bu numarayla birden çok iş emri var; hangisi olduğu bilinmiyor';
export const SMARTESTE_YOK = 'İş emri SmartES listesinde bulunamadı';
interface UretilenSatiri { smartesId: number; no: string; uretilen: number | null }

// Hatalı, iki okumanın farkıdır; arada üretim sürdüyse eksiye düşebilir, sıfırdan az gösterilmez. Biri bilinmiyorsa hatalı da bilinmez.
export function uretilenler(saglamlar: readonly UretilenSatiri[], toplamlar: readonly UretilenSatiri[]): (no: string, smartesId?: number | null) => { adet: UretilenAdet | null; neden: string | null } {
  const toplam = new Map(toplamlar.map((x) => [x.smartesId, x.uretilen]));
  // Elle eşlenen kayıt SmartES kimliğiyle bulunur: numarası orada operasyonlar arasında yinelenebilir.
  return (no, smartesId = null) => {
    const kendi = saglamlar.filter((x) => (smartesId === null ? x.no === no : x.smartesId === smartesId));
    if (kendi.length > 1) return { adet: null, neden: AYNI_NUMARA };
    const x = kendi[0];
    if (x === undefined) return { adet: null, neden: SMARTESTE_YOK };
    const t = toplam.get(x.smartesId) ?? null;
    return { adet: { saglam: x.uretilen, hatali: x.uretilen === null || t === null ? null : Math.max(0, t - x.uretilen) }, neden: null };
  };
}

// Emrin tamamında Al'ın kapalı olma nedeni; adım nedenleri adımın yanındadır.
export function alinmazNedeni(e: { emirAcik: boolean; baglantiAcik: boolean; aktarimAcik: boolean; adimlar: readonly Pick<Adim, 'alinir'>[] }): string | null {
  if (!e.emirAcik) return 'Emir kapalı; kapalı emre sayım yazılmaz';
  if (!e.baglantiAcik) return 'SmartES bağlantısı kapalı';
  if (!e.aktarimAcik) return 'SmartES sayım aktarımı kapalı; Sistem Ayarları’ndan açılır';
  return e.adimlar.some((a) => a.alinir) ? null : 'Sayısı SmartES’ten alınan adım yok';
}

// İstek başına en çok bu kadar pencere ve süre: kalanı istemci kaldığı yerden sürdürür. Yeni pencereye yalnız iki okuması (durum ve hatalı) en uzun
// sürelerinde de sığıyorsa girilir.
export const AL_PENCERE_SINIRI = 6;
const AL_ISTEK_SURESI_MS = 30_000;
export const pencereSigar = (gecenMs: number): boolean => gecenMs + 2 * ANLIK_SURESI_MS <= AL_ISTEK_SURESI_MS;
// İstemcinin verdiği an emrin ilk gönderiminden eski ya da gelecekte olamaz.
// Emrin kayıtlarını SmartES'te bulan süzgeç: CORE'un gönderdiği iş emirleri emir numarasıyla (takip no) gelir, elle eşlenenler kendi numarasıyla.
export type SayimSuzgeci = { ad: 'TrackingNo' | 'WorkorderNo' | null; deger: string };
export function sayimSuzgeci(emirNo: string, elleNolar: readonly string[], coreVar: boolean): SayimSuzgeci {
  const nolar = [...new Set(elleNolar)];
  if (nolar.length === 0) return { ad: 'TrackingNo', deger: emirNo };
  return nolar.length === 1 && !coreVar ? { ad: 'WorkorderNo', deger: nolar[0]! } : { ad: null, deger: '' };
}
export const alBaslangici = (ilk: Date, devam: Date | null, simdi: Date): Date =>
  new Date(Math.min(simdi.getTime(), Math.max(ilk.getTime(), devam?.getTime() ?? 0)));

interface AcikSatir { adet: number; karar: boolean; hata: string | null }
export function acikToplamlari(satirlar: readonly AcikSatir[], onayla: boolean): { onayda: number; bekleyen: number; yazilamayan: number } {
  const t = { onayda: 0, bekleyen: 0, yazilamayan: 0 };
  for (const s of satirlar) t[s.hata !== null ? 'yazilamayan' : onayla || s.karar ? 'onayda' : 'bekleyen'] += Math.abs(s.adet);
  return t;
}
