import type { Dispatch, SetStateAction } from 'react';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { NumuneGonderimi } from '../../../../../../arkon/web/src/data/numune.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import type { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import type { Ileti } from '../veri/depo.ts';
import type { gosterilecekDevir} from './kurallar.ts';
import { tmiIsEmriId, type EkranSekmesi } from './kurallar.ts';
import type { HataliGirdisi } from './Pencereler.tsx';
import type { Cagri, Is, Ton } from './tipler.ts';

// Üretim Terminali ekranının ve ondan ayrılan kancaların ortak tipleri ve sabitleri.
// 4703: teslim etiketiyle açılan işin kartı bilinmiyorsa id boştur; işin kartı o zaman değişmez.
export interface OkutulanKart { id: number | null; etiket: string }
export type Pencereler = 'hazirlik' | 'isimyok' | 'station' | 'numune' | 'scrap' | 'reason' | 'num' | 'call' | 'calltrack' | 'prepnext' | 'shift' | 'ozetim' | 'done' | 'gecis' | 'toplu' | 'isler' | 'bitir' | 'kartsec' | 'yer' | 'yerbagla' | 'kartbaslat' | 'kartiste' | 'makinesor' | 'basla' | 'kabul' | 'talimattam' | 'ayrinti' | 'hedefasimi' | 'sayilmayan' | 'eksiksayim';
// 'bild': telefonda Bildirimler sekmesi (4294); geniş ekranda iş ayrıntısının içindedir. 'malz' ve 'gonder': çalışan işin malzemesi ve biten parçası.
export type Gorunum = EkranSekmesi['id'] | 'bild' | 'malz' | 'gonder';
export interface Okutma { baslik: string; ipucu?: string; okundu: (kod: string) => void }
export type Devir = NonNullable<ReturnType<typeof gosterilecekDevir>>;
// islem: iletinin sözü yeni bir işlemdir; önceki işlemin Geri al'ı bundan sonra geçmez. Tamam (run) ve Geri al'lı ileti zaten işlemdir.
export interface Ek { undo?: () => void; action?: { l: string; fn: () => void }; sure?: number; islem?: true; kisa?: string; telefonda?: string }
// Hedefi aşan ve gerekçe bekleyen sağlam girişi.
// `kimlik`: lot kararının adedi (4718); gerekçeden sonra yazılınca da karar kaydının kimliğiyle gider.
export type TopluGirdi = { saglam: number; hurda: number; neden: string | null; kimlik?: string };
export type AsimGirisi = { tur: 'arti' } | { tur: 'toplu'; g: TopluGirdi } | { tur: 'sayi'; v: number } | { tur: 'hatali'; g: HataliGirdisi };
export const SAGLAM_BEKLIYOR = new Error('Sağlam gönderilmeyi bekliyor, hatalı yazılmadı · sayım gidince Hatalı ile ayırın');
export const kartCagrisi = (p: Parameters<typeof tmiEmirId>[0]): { emirId: number; isEmriId: number | null } | null => {
  const emirId = tmiEmirId(p);
  return emirId === null ? null : { emirId, isEmriId: tmiIsEmriId(p) };
};

export interface SonBaslatma { is: string; no: string; durdurulan: readonly { anahtar: string; no: string }[] }
export type Yaz<T> = Dispatch<SetStateAction<T>>;
export type Say = (m: string, simge?: SimgeAdi, ton?: Ton, ek?: Ek) => number;
// Abonelikler ekran ömrünce bir kez kurulur; son çizimin değerlerini buradan okurlar.
export interface CanliEkran {
  o?: Is; isler?: readonly Is[]; cagrilar?: readonly Cagri[]; sendSample?: (g: NumuneGonderimi) => Promise<void>;
  startCall?: (c: (typeof CAGRI_EKIPLERI)[number], note?: string) => void; mcData?: (m: Ileti) => void;
}
