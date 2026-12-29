import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { EmirDurumu } from './kurallar.ts';

// Kokpit sayfasının sabitleri ve saf yardımcıları.
export type Goz = 'T' | 'S' | 'M' | 'B';
export const GOZLER: readonly (readonly [Goz, string])[] = [['T', 'Tezgâh'], ['S', 'Sipariş'], ['M', 'Matris'], ['B', '3B']];
export const BOLUM_ADI: Record<Goz, string> = { T: 'Tezgâhlar', S: 'Emirlere göre plan', M: 'Matris', B: '3B' };
// Matris ve 3B'de tahta yoktur: iş ok tuşuyla kaymaz; emrin neden geciktiği emrin satırında yazar.
export const tahtasiz = (g: Goz): boolean => g === 'M' || g === 'B';
export const DURUM_ADI: Record<Exclude<EmirDurumu, 'iyi'>, string> = { gec: 'Geç', risk: 'Riskli', plansiz: 'Plansız' };
// 3493 b: liste düzeninin görünümleri; ilk açılış Emirler (emir satırlı Gantt).
export type LdGorunum = 'emir' | 'tezgah' | 'siparis';
export const LD_GORUNUMLER: readonly (readonly [LdGorunum, string, SimgeAdi])[] = [['emir', 'Emirler', 'gantt'], ['tezgah', 'Tezgâhlar', 'cpu'], ['siparis', 'Siparişler', 'list']];
// 4395 tur 3 a: Tezgâhlar ve Siparişler üç modda çizilir; Emirler'de mod yok (Plan sırası tablosu zaten orada).
// [kimlik, ad, simge, telefonda kısa ad]
export type LdModu = 'gantt' | 'zaman' | 'karma';
export type ModluGorunum = Exclude<LdGorunum, 'emir'>;
export const LD_MODLARI: readonly (readonly [LdModu, string, SimgeAdi, string])[] = [
  ['gantt', 'Gantt', 'gantt', 'Gantt'], ['zaman', 'Tablo · Gantt', 'calendar', 'Zaman'], ['karma', 'Tablo · Kanban', 'kanban', 'Kanban'],
];
export const DURUMLAR = ['gec', 'risk', 'plansiz'] as const;
export const IS_SUZGECLERI = [['bugun', 'Bugün', 'Bugün yapılacak işi olan emirler'], ['uretimde', 'Üretimde', 'Sahada başlamış işi olan emirler']] as const;
export const yazimda = (): boolean => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
// Tahtada iş tutulurken ya da tutma menüsü açıkken ok tuşları iş kaydırmaz.
export const tutuluyor = (): boolean => document.querySelector('.tc-pyq [data-tasinan], .tc-pyq-menu') !== null;
export const YON_ADI = { ileri: 'İleriye', geri: 'Teslimden geriye' } as const;
// Sorun turu şimdilik kapalıdır (3304 a: üst şeritte benzer düğmeler azaltıldı); girişi bu değerle geri gelir.
export const TUR_ACIK = false as boolean;
// Ctrl + tekerleğin bir adımı saat enini bu oranda büyütür ya da küçültür; sığdırmada tahta ölçülemezse (ilk çizim) bu genişlik alınır.
// Telefonda tezgâh adı sütunu dar alanı yer; önizleme aralığı en az bu enle sığdırılır (yatay kaydırılır) ki paylar hücre kipine düşmesin.
export const TEKER_ORANI = 1.25, SIGDIRMA_ENI = 1000, ONIZLEME_EN_AZ = 40, ONIZLEME_PAYI = 44;
export const YON_ACIKLAMASI = { ileri: 'Bütün planı ileriye diz: iş ilk boş saatte başlar', geri: 'Bütün planı teslimden geriye diz: iş termine yetişecek en geç saatte başlar' } as const;
