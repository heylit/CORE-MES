import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { IkinciMenuMaddesi } from '#paylasilan/sayfa-tanimi.ts';
import { ARKON_SEKME_KAPILARI, ARKON_SEKMELI_SAYFALAR, IKINCI_MENULER, maddeGorunurMu, type ArkonSekmesi } from '#paylasilan/sayfalar.ts';
import type { ArkonRolu } from '#paylasilan/sozlesme/arkon.ts';
import { menuIslemleri } from '../../../ortak/rota/ikinci-menu.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';

// Yeni Arkon ekranının sayfaları. Anahtar adres parçasıdır (/arkon/<anahtar>) ve eski Arkon'un adres işaretiyle aynıdır
// (operatör ekranınınki boştu, burada `operator`). Başlık, simge ve TMI işlemi ikinci menüden (paylasilan/sayfalar/arkon.ts) okunur;
// menüde olmayan sayfalar (Operatör, Kuyruk, Önizleme) kendi tanımını taşır. Her sayfanın ekranı bir parçanın klasöründedir.
// Operatör (Üretim Terminali) ve Kuyruk eskisi gibi ayrı sayfadır (soru 497/5 a): Arkon sekmelerinde yoktur, sekme şeridi çizilmez.

export { KOK, SEKMEDEKI_SAYFA, sayfaAdresi } from './adresler.ts';
import { KOK } from './adresler.ts';
import { KUYRUK_ISLEMI, planKuyruguSaltMi } from './cekirdek/yetki.ts';

export type ArkonSayfasi =
  | 'operator' | 'onizle' | 'pano' | 'planlama' | 'kuyruk' | 'hazirlik' | 'anomali' | 'cizim' | 'bakim' | 'raporlar' | 'ayarlar' | 'uretim';

export interface ArkonEkranOzellikleri {
  sayfa: ArkonSayfasi;
  // Adresin ikinci parçası: önizlemede istasyon kodu, ayrıntı sayfalarında kayıt.
  kimlik: string | null;
}

type Ekran = LazyExoticComponent<ComponentType<ArkonEkranOzellikleri>>;
const parca = <M extends Record<string, unknown>>(yukle: () => Promise<M>, ad: keyof M & string): Ekran =>
  lazy(async () => ({ default: (await yukle())[ad] as ComponentType<ArkonEkranOzellikleri> }));

const operator = () => import('./operator/index.tsx');
const pano = () => import('./pano/index.tsx');
const cizim = () => import('./cizim/index.tsx');
const ayarlar = () => import('./ayarlar/index.tsx');
const hazirlik = () => import('./hazirlik/Hazirlik.tsx');
const merkez = () => import('./merkez/Merkezler.tsx');

export interface SayfaTanimi {
  // Sekmedeki sayfanın (SEKMEDEKI_SAYFA) ekranı yoktur: adresi sekmesine yönlenir, ekranı sekmeli sayfa çizer; kayıt yetki için kalır.
  ekran?: Ekran;
  // Sekmede görünmeyen sayfa (önizleme): seçili sekme bu olur.
  ust?: ArkonSayfasi;
  // Menüde olmayan ama kendi kapısı olan sayfa (iş paketi, önizleme): `ust` yalnız seçili sekmedir, açılışı bu kapı belirler.
  kapi?: ArkonSekmesi;
  // Menüde olmayan sayfanın başlığı, simgesi ve TMI işlemi.
  baslik?: string;
  simge?: SimgeAdi;
  islem?: string;
  // TMI'de kendi ana menü satırı olan ayrı sayfa: sekme şeridi yoktur, görünürlük TMI işlemi ve Arkon sayfa yetkisiyle.
  ayri?: true;
}

export const SAYFALAR = {
  operator: { ekran: parca(operator, 'Operator'), baslik: 'Üretim Terminali', simge: 'gauge', islem: 'sayfa.uretim-terminali', ayri: true },
  onizle: { ekran: parca(operator, 'Onizleme'), baslik: 'Önizleme', ust: 'uretim', kapi: 'hazirlik-isler' },
  // 4487, 4714: Tablo (pano), Sıra ve iş panosu (planlama) Üretim'in, Sapmalar (anomali) ve Makine güvenilirliği (bakim)
  // Raporlar'ın sekmesidir (SEKMEDEKI_SAYFA). Kayıt kalır:
  // sayfa yetkisi ve açılabilirlik bu anahtarlarla sorulur.
  pano: { ust: 'uretim' },
  planlama: { ust: 'uretim' },
  kuyruk: { ekran: parca(pano, 'Kuyruk'), baslik: 'Kuyruk', simge: 'layers', islem: 'sayfa.kuyruk', ayri: true },
  // İş paketinin sayfası ve gönderme pencereleri; kimliksiz ve penceresiz adres Tablo'ya gider (ArkonYeni).
  hazirlik: { ekran: parca(hazirlik, 'Hazirlik'), baslik: 'İş paketi', ust: 'uretim', kapi: 'hazirlik-isler' },
  anomali: { ust: 'raporlar' },
  // Menüde yoktur; Ayarlar'daki "PDF ve 3B okuma" kartından açılır, sekmesi Ayarlar'dır.
  cizim: { ekran: parca(cizim, 'Cizim'), ust: 'ayarlar' },
  bakim: { ust: 'raporlar' },
  raporlar: { ekran: parca(merkez, 'Raporlar') },
  uretim: { ekran: parca(merkez, 'Uretim') },
  ayarlar: { ekran: parca(ayarlar, 'Ayarlar') },
} as const satisfies Record<ArkonSayfasi, SayfaTanimi>;
export const sayfaMi = (s: string | undefined): s is ArkonSayfasi => s !== undefined && Object.hasOwn(SAYFALAR, s);

export interface SekmeMaddesi { anahtar: string; baslik: string; simge: SimgeAdi; islem: string; veya?: readonly string[] }

// Sekmeler ikinci menünün sırasıyladır.
export function sekmeMaddeleri(): SekmeMaddesi[] {
  const menu = IKINCI_MENULER.find((m) => m.kok === '/arkon');
  return (menu?.gruplar.flatMap((g): readonly IkinciMenuMaddesi[] => g.maddeler) ?? [])
    .map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, simge: m.simge as SimgeAdi, islem: m.islem, ...(m.veya ? { veya: m.veya } : {}) }));
}

// 4082: Üretim Hazırlık içinde geçerli işlemler. Kökü yalnız Kuyruk yetkisiyle (sayfa.kuyruk) gören (operatör; Telefon ya da İstasyon
// profilli cihazda sayfa.arkon'u düşen kişi) yalnız Kuyruk'u, operatörün iş panosunu görür (4705).
export { KUYRUK_ISLEMI };
export const arkonIslemleri = (islemler: readonly string[]): readonly string[] => menuIslemleri(KOK, islemler);

export { planKuyruguSaltMi };

// 4487: sekmeli sayfa (Üretim, Raporlar) -> sekmeleri. Sekme anahtarı Arkon sayfa yetkisi (cekirdek/yetki.ts SAYFA_YETKISI)
// ve TMI işlem kapısıyla sorulur; `aktarim` TMI ekranıdır, yalnız işlemiyle.
export const SEKMELI_SAYFALAR: Readonly<Partial<Record<string, readonly string[]>>> = ARKON_SEKMELI_SAYFALAR;

// 4487: sekme TMI işlem kapısı (eski menü maddesinin) ve kendi Arkon sayfa yetkisiyle açıktır. Sıra'yı Kuyruk yetkisiyle
// gören sayfa yetkisi olmadan da açar, iş panosunu görür (4082, 4705). `aktarim` TMI ekranıdır, yalnız işlemine bakar.
export function sekmeAcikMi(sekme: string, islemler: readonly string[], arkonGorur: (s: string) => boolean): boolean {
  const kapi = (ARKON_SEKME_KAPILARI as Readonly<Record<string, { islem: string; veya?: readonly string[] }>>)[sekme];
  if (kapi === undefined || !maddeGorunurMu(kapi, arkonIslemleri(islemler))) return false;
  if (sekme === 'aktarim') return true;
  return arkonGorur(sekme) || (sekme === 'planlama' && planKuyruguSaltMi(islemler, arkonGorur('planlama')));
}

// Rolün giriş sayfası kişinin Arkon rolündendir (sunucu rolü kişinin TMI rolünden çözer; ek Arkon işlemi değiştirmez, soru 38/49 A):
// operatör operatör ekranından, Pano'yu görebilen öteki roller Pano'dan girer.
// Üretim Hazırlık'ı yalnız Kuyruk yetkisiyle gören İş panosu'ndan girer (4082): operatör terminale yönlenmez.
export function arkonGirisSayfasi(rol: ArkonRolu, islemler: readonly string[]): ArkonSayfasi {
  if (!islemler.includes('sayfa.arkon') && islemler.includes(KUYRUK_ISLEMI)) return 'uretim';
  if (rol === 'operator') return 'operator';
  const uretim = sekmeMaddeleri().find((m) => m.anahtar === 'uretim');
  return uretim !== undefined && maddeGorunurMu(uretim, islemler) ? 'uretim' : 'operator';
}

