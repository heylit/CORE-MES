import type { RetGirdisi } from '#cekirdek/uc.ts';

// 4218 madde 2 a: ret izi yalnız üretim akışını oluşturan modüllerin komutlarından tutulur.
export const RET_KAYDI_MODULLERI: readonly string[] = ['uretim-emirleri', 'arkon', 'smartes', 'stok', 'kalite-merkezi'];

export type RetKaynagi = 'terminal' | 'elle' | 'smartes';

export interface RetKaydiSatiri {
  kisiId: number | null;
  modul: string;
  yontem: RetGirdisi['yontem'];
  yol: string;
  kod: RetGirdisi['kod'];
  neden: string;
  alan: string | null;
  kaynak: RetKaynagi;
  emirId: number | null;
  isEmriId: number | null;
  istasyonId: number | null;
  makineId: number | null;
  girilen: RetGirilen | null;
}

// 4274: reddedilen elle girişin satırda görünen değerleri. Yalnız bu alanlar, yalnız sütuna sığan biçimde alınır; serbest metin
// (not, neden) ve öteki gövde alanları saklanmaz.
export interface RetGirilen {
  baslangic?: string;
  bitis?: string;
  saglam?: number;
  hurda?: number;
}

const NEDEN_EN_COK = 500;
const ALAN_EN_COK = 200;
const YOL_EN_COK = 200;
const INT_EN_COK = 2147483647;
const EMIR_YOLU = '/adimli-emirler/:id';
const ELLE_GIRIS_YOLU = '/adimli-emirler/:id/elle-hareket';
const ZAMAN_EN_COK = 40;

const nesne = (deger: unknown): Record<string, unknown> =>
  typeof deger === 'object' && deger !== null && !Array.isArray(deger) ? deger as Record<string, unknown> : {};

// Reddedilen istekteki kimlik var olmayan kaydı da gösterebilir; yalnız sütuna sığan pozitif tam sayı alınır, gerisi boş kalır.
function kimlik(...degerler: unknown[]): number | null {
  for (const deger of degerler) {
    const sayi = typeof deger === 'number' ? deger : typeof deger === 'string' && /^\d{1,10}$/.test(deger) ? Number(deger) : NaN;
    if (Number.isInteger(sayi) && sayi > 0 && sayi <= INT_EN_COK) return sayi;
  }
  return null;
}

function adet(deger: unknown): number | undefined {
  return typeof deger === 'number' && Number.isInteger(deger) && deger >= 0 && deger <= INT_EN_COK ? deger : undefined;
}

// 4275: yalnız tarihli girdi (GGGG-AA-GG) metin olarak kalır; saatli girdi ISO'ya çevrilir.
function zaman(deger: unknown): string | undefined {
  if (typeof deger !== 'string' || deger.length > ZAMAN_EN_COK) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(deger)) return Number.isFinite(Date.parse(deger)) && new Date(Date.parse(deger)).toISOString().startsWith(deger) ? deger : undefined;
  const t = Date.parse(deger);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

export function retGirilen(yol: string, govde: Record<string, unknown>): RetGirilen | null {
  if (yol !== ELLE_GIRIS_YOLU) return null;
  const g = { baslangic: zaman(govde['baslangic']), bitis: zaman(govde['bitis']), saglam: adet(govde['saglam']), hurda: adet(govde['hurda']) };
  const dolu = Object.fromEntries(Object.entries(g).filter(([, v]) => v !== undefined)) as RetGirilen;
  return Object.keys(dolu).length === 0 ? null : dolu;
}

// Terminal komutları Arkon'dan ya da yolu `/terminal` ile biten uçtan gelir; SmartES kendi modülündendir; gerisi web'den elle.
export function retKaynagi(modul: string, yol: string): RetKaynagi {
  if (modul === 'smartes') return 'smartes';
  if (modul === 'arkon' || yol.endsWith('/terminal')) return 'terminal';
  return 'elle';
}

// Reddedilen değer saklanmaz: gövdeden yalnız kayıt kimlikleri ve elle girişin zaman/adet alanları (retGirilen) alınır. Arkon toplu kayıtta reddedilen satır `alan`dadır.
export function retKaydiSatiri(girdi: RetGirdisi): RetKaydiSatiri | null {
  const modul = girdi.modul;
  if (modul === undefined || !RET_KAYDI_MODULLERI.includes(modul)) return null;
  const parametre = nesne(girdi.parametre);
  const govde = nesne(girdi.govde);
  const emirYolu = girdi.yol === EMIR_YOLU || girdi.yol.startsWith(`${EMIR_YOLU}/`);
  const neden = girdi.ileti.trim() === '' ? girdi.kod : girdi.ileti.trim().slice(0, NEDEN_EN_COK);
  return {
    kisiId: girdi.kisiId,
    modul,
    yontem: girdi.yontem,
    yol: girdi.yol.slice(0, YOL_EN_COK),
    kod: girdi.kod,
    neden,
    alan: girdi.alan === null ? null : girdi.alan.slice(0, ALAN_EN_COK),
    kaynak: retKaynagi(modul, girdi.yol),
    emirId: kimlik(emirYolu ? parametre['id'] : undefined, parametre['uretimEmriId'], govde['uretimEmriId'], govde['emirId']),
    isEmriId: kimlik(parametre['isEmriId'], govde['isEmriId']),
    istasyonId: kimlik(parametre['istasyonId'], govde['istasyonId']),
    makineId: kimlik(parametre['makineId'], govde['makineId']),
    girilen: retGirilen(girdi.yol, govde),
  };
}
