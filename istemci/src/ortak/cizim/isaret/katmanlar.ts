// Kök dosyanın üstündeki katmanların görünürlük modeli (4184). Kök dosya hiç değişmez; her bölümün işareti (kalite balonu,
// toplantı notu, satın almanın örtüsü) ayrı katmandır. Görünüm üç kipten biridir: yalnız kök, seçilenler, tümü. "Tümü"
// sonradan eklenen katmanı da açar; "seçilenler" yalnız adı geçenleri. Saf model: ekran ve dışa verme aynı seçimden okur.

export const KATMAN_KIPLERI = ['kok', 'secili', 'tumu'] as const;
export type KatmanKipi = (typeof KATMAN_KIPLERI)[number];
export const KATMAN_KIPI_ADI: Readonly<Record<KatmanKipi, string>> = { kok: 'Yalnız kök', secili: 'Seçtiklerim', tumu: 'Tümü' };

// Katmanın rengi tasarım değişkeninin adıdır; panel şeridi ve tuval aynı değişkenden okur.
export const KATMAN_RENKLERI = ['done', 'stop', 'hold', 'run', 'cmm', 'grafik'] as const;
export type KatmanRengi = (typeof KATMAN_RENKLERI)[number];

export type KatmanTuru = 'isaret' | 'ortu';

export interface KatmanOzeti {
  anahtar: string;
  ad: string;
  // Kim, ne zaman, kaç öğe: panelde ikinci satır.
  alt: string;
  renk: KatmanRengi;
  tur: KatmanTuru;
  // Kişi bu katmanı düzenleyebilir mi (4184 madde 3: katmanı açan bölüm; örtü satın alma ve yönetici). Görmek herkese açıktır.
  duzenler: boolean;
  // 4184-3: başka ekrandan gelen salt okunur katmanın kaynağı (ör. "Kalite Merkezi"); düzenleme orada yapılır.
  kaynak?: string;
}

export interface KatmanGorunumu { kip: KatmanKipi; secili: readonly string[] }

export const gorunumBaslat = (): KatmanGorunumu => ({ kip: 'tumu', secili: [] });

export function gorunenler(g: KatmanGorunumu, katmanlar: readonly Pick<KatmanOzeti, 'anahtar'>[]): string[] {
  if (g.kip === 'kok') return [];
  if (g.kip === 'tumu') return katmanlar.map((k) => k.anahtar);
  const s = new Set(g.secili);
  return katmanlar.filter((k) => s.has(k.anahtar)).map((k) => k.anahtar);
}

export const gorunurMu = (g: KatmanGorunumu, katmanlar: readonly Pick<KatmanOzeti, 'anahtar'>[], anahtar: string): boolean =>
  gorunenler(g, katmanlar).includes(anahtar);

// Bir katmanı aç/kapa: o an görünenlerden başlar, kip "seçilenler"e geçer. Böylece "Tümü"de bir katmanı kapatmak ötekileri açık bırakır.
export function degistir(g: KatmanGorunumu, katmanlar: readonly Pick<KatmanOzeti, 'anahtar'>[], anahtar: string): KatmanGorunumu {
  const simdi = gorunenler(g, katmanlar);
  const secili = simdi.includes(anahtar) ? simdi.filter((a) => a !== anahtar) : [...simdi, anahtar];
  return { kip: 'secili', secili };
}

export const yalnizBu = (anahtar: string): KatmanGorunumu => ({ kip: 'secili', secili: [anahtar] });

// Kip düğmesi: "Seçtiklerim"e dönünce son seçim korunur.
export const kipSec = (g: KatmanGorunumu, kip: KatmanKipi): KatmanGorunumu => ({ ...g, kip });
