import type { ComponentType } from 'react';
import { SIMGELER, type SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { Ayarlar } from './ayarlar/index.tsx';
import { BelgeDenetimleri } from './belge-denetimleri/index.tsx';
import { IcDenetimler } from './denetimler/index.tsx';
import { Eksikler } from './eksikler/index.tsx';
import { IcDenetim } from './ic-denetim/index.tsx';
import { Kys } from './kys/index.tsx';
import { Performans } from './performans/index.tsx';
import { Aksiyonlar, GenelBakis, HaftalikProgram, MulakatKartlari, OzDegerlendirme, Rehber, Simulasyon } from './program/index.tsx';
import { SoruListeleri } from './sorular/index.tsx';
import { Takvim } from './takvim/index.tsx';
import type { GorunumKodu } from './tipler.ts';

// Görünüm kaydı: prototip görünüm kodu (state.view), adres parçası, başlık, bölüm ve ekran. Parçalar bu dosyaya dokunmaz (PARCA-SOZLESMESI).

export type Bolum = 'eksik' | 'icd' | 'belge' | 'eski';
// Eski kayıtların sekmeleri: önceki ekranın bölümleri, salt okunur (4881).
export type EskiSekmesi = 'denetim' | 'kys' | 'icd' | 'takvim' | 'perf' | 'profil';
// Program görünümünün beş sekmesi (prototip PTABS).
export type ProgramSekmesi = 'dash' | 'deg' | 'haz' | 'rapor' | 'rehber';

export interface Gorunum {
  kod: GorunumKodu;
  yol: string;
  baslik: string;
  bolum: Bolum;
  eski?: EskiSekmesi;
  sekme?: ProgramSekmesi;
  ekran: ComponentType;
}

export const GORUNUMLER: readonly Gorunum[] = [
  { kod: 'eksik', yol: 'eksikler', baslik: 'Eksikler', bolum: 'eksik', ekran: Eksikler },
  { kod: 'dash', yol: 'genel-bakis', baslik: 'Genel bakış', bolum: 'eski', eski: 'denetim', sekme: 'dash', ekran: GenelBakis },
  { kod: 'sim', yol: 'simulasyon', baslik: 'Simülasyon', bolum: 'eski', eski: 'denetim', sekme: 'deg', ekran: Simulasyon },
  { kod: 'kontrol', yol: 'oz-degerlendirme', baslik: 'Periyodik öz değerlendirme', bolum: 'eski', eski: 'denetim', sekme: 'deg', ekran: OzDegerlendirme },
  { kod: 'hazirlik', yol: 'haftalik-program', baslik: 'Haftalık program', bolum: 'eski', eski: 'denetim', sekme: 'haz', ekran: HaftalikProgram },
  { kod: 'sorular', yol: 'mulakat-kartlari', baslik: 'Mülakat kartları', bolum: 'eski', eski: 'denetim', sekme: 'haz', ekran: MulakatKartlari },
  { kod: 'rapor', yol: 'aksiyonlar', baslik: 'Aksiyonlar ve rapor', bolum: 'eski', eski: 'denetim', sekme: 'rapor', ekran: Aksiyonlar },
  { kod: 'rehber', yol: 'rehber', baslik: 'Denetim rehberi', bolum: 'eski', eski: 'denetim', sekme: 'rehber', ekran: Rehber },
  { kod: 'kys', yol: 'kys', baslik: 'Kalite yönetim sistemi', bolum: 'eski', eski: 'kys', ekran: Kys },
  { kod: 'icy', yol: 'ic-denetimler', baslik: 'İç denetim', bolum: 'icd', ekran: IcDenetimler },
  { kod: 'icd', yol: 'ic-denetim', baslik: 'İç denetim, eski kayıt', bolum: 'eski', eski: 'icd', ekran: IcDenetim },
  { kod: 'soru', yol: 'soru-listeleri', baslik: 'Soru listeleri', bolum: 'icd', ekran: SoruListeleri },
  { kod: 'belge', yol: 'belge-denetimleri', baslik: 'Belge denetimleri', bolum: 'belge', ekran: BelgeDenetimleri },
  { kod: 'takvim', yol: 'takvim', baslik: 'Takvim', bolum: 'eski', eski: 'takvim', ekran: Takvim },
  { kod: 'perf', yol: 'performans', baslik: 'Performans', bolum: 'eski', eski: 'perf', ekran: Performans },
  { kod: 'profil', yol: 'ayarlar', baslik: 'Ayarlar ve veriler', bolum: 'eski', eski: 'profil', ekran: Ayarlar },
];

// Menünün kökünün açtığı görünüm (4881).
export const ACILIS_GORUNUMU: GorunumKodu = 'eksik';

export const gorunum = (kod: GorunumKodu): Gorunum => GORUNUMLER.find((g) => g.kod === kod) ?? (GORUNUMLER[0] as Gorunum);
export const yoldanGorunum = (yol: string | undefined): Gorunum | null => GORUNUMLER.find((g) => g.yol === yol) ?? null;

// Bölüm seçilince açılan görünüm.
export const BOLUMLER: readonly { anahtar: Bolum; baslik: string; simge: SimgeAdi; acilis: GorunumKodu }[] = [
  { anahtar: 'eksik', baslik: 'Eksikler', simge: 'alert', acilis: 'eksik' },
  { anahtar: 'icd', baslik: 'İç denetim', simge: 'clipboard-check', acilis: 'icy' },
  { anahtar: 'belge', baslik: 'Belge denetimleri', simge: 'target', acilis: 'belge' },
  { anahtar: 'eski', baslik: 'Eski kayıtlar', simge: 'layers', acilis: 'dash' },
];

export const IC_DENETIM_SEKMELERI: readonly { anahtar: GorunumKodu; baslik: string }[] = [{ anahtar: 'icy', baslik: 'Yürütme' }, { anahtar: 'soru', baslik: 'Soru listeleri' }];

export const ESKI_SEKMELERI: readonly { anahtar: EskiSekmesi; baslik: string; acilis: GorunumKodu }[] = [
  { anahtar: 'denetim', baslik: 'Hazırlık', acilis: 'dash' }, { anahtar: 'kys', baslik: 'KYS', acilis: 'kys' }, { anahtar: 'icd', baslik: 'İç denetim', acilis: 'icd' },
  { anahtar: 'takvim', baslik: 'Takvim', acilis: 'takvim' }, { anahtar: 'perf', baslik: 'Performans', acilis: 'perf' }, { anahtar: 'profil', baslik: 'Ayarlar', acilis: 'profil' },
];

// Program sekmeleri ve alt sekmeleri (prototip PTABS, SUBN). Sekmeye dönülünce son açılan alt görünüm açılır (prototip lastIn).
export const PROGRAM_SEKMELERI: readonly { anahtar: ProgramSekmesi; baslik: string; gorunumler: readonly GorunumKodu[] }[] = [
  { anahtar: 'dash', baslik: 'Genel bakış', gorunumler: ['dash'] },
  { anahtar: 'deg', baslik: 'Değerlendirme', gorunumler: ['sim', 'kontrol'] },
  { anahtar: 'haz', baslik: 'Hazırlık', gorunumler: ['hazirlik', 'sorular'] },
  { anahtar: 'rapor', baslik: 'Aksiyonlar', gorunumler: ['rapor'] },
  { anahtar: 'rehber', baslik: 'Rehber', gorunumler: ['rehber'] },
];
export const ALT_BASLIK: Partial<Record<GorunumKodu, string>> = { sim: 'Simülasyon', kontrol: 'Periyodik öz değerlendirme', hazirlik: 'Haftalık program', sorular: 'Mülakat kartları' };

// Prototip simge adları (içerik ve kurallardaki `ic`) ortak simge setine çevrilir; sette olmayan ad dosya simgesine düşer.
const KARSILIK: Readonly<Record<string, SimgeAdi>> = {
  award: 'target', clip: 'clipboard-check', calcheck: 'clipboard-check', cal: 'clock', repeat: 'rotate', info: 'help', print: 'printer',
  shield: 'lock', brief: 'id-card', bulb: 'help', factory: 'building', globe: 'route', grad: 'book', link: 'route', msg: 'bell', reset: 'rotate',
  zap: 'bolt', undo: 'rotate', flip: 'rotate', chev: 'chev-right', left: 'chev-left', right: 'chev-right', copy: 'file',
};
export const prototipSimgesi = (ad: string): SimgeAdi => KARSILIK[ad] ?? (ad in SIMGELER ? (ad as SimgeAdi) : 'file');
