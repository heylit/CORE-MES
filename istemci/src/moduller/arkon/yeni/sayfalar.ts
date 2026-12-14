import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { IkinciMenuMaddesi } from '#paylasilan/sayfa-tanimi.ts';
import { ARKON_SEKME_KAPILARI, ARKON_SEKMELI_SAYFALAR, IKINCI_MENULER, maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { ArkonRolu } from '#paylasilan/sozlesme/arkon.ts';
import { menuIslemleri } from '../../../ortak/rota/ikinci-menu.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';

// Yeni Arkon ekranının sayfaları. Anahtar adres parçasıdır (/arkon/<anahtar>) ve eski Arkon'un adres işaretiyle aynıdır
// (operatör ekranınınki boştu, burada `operator`). Başlık, simge ve TMI işlemi ikinci menüden (paylasilan/sayfalar/arkon.ts) okunur;
// menüde olmayan sayfalar (Operatör, Kuyruk, Önizleme) kendi tanımını taşır. Her sayfanın ekranı bir parçanın klasöründedir.
// Operatör (Üretim Terminali) ve Kuyruk eskisi gibi ayrı sayfadır (soru 497/5 a): Arkon sekmelerinde yoktur, sekme şeridi çizilmez.

export const KOK = '/arkon';

export type ArkonSayfasi =
  | 'operator' | 'onizle' | 'pano' | 'planlama' | 'kuyruk' | 'hazirlik' | 'anomali' | 'kalite' | 'cizim' | 'bakim' | 'raporlar' | 'ayarlar' | 'uretim';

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
const kalite = () => import('./kalite/index.tsx');
const cizim = () => import('./cizim/index.tsx');
const ayarlar = () => import('./ayarlar/index.tsx');
const merkez = () => import('./merkez/Merkezler.tsx');

export interface SayfaTanimi {
  ekran: Ekran;
  // Sekmede görünmeyen sayfa (önizleme): seçili sekme bu olur.
  ust?: ArkonSayfasi;
  // Menüde olmayan sayfanın başlığı, simgesi ve TMI işlemi.
  baslik?: string;
  simge?: SimgeAdi;
  islem?: string;
  // TMI'de kendi ana menü satırı olan ayrı sayfa: sekme şeridi yoktur, görünürlük TMI işlemi ve Arkon sayfa yetkisiyle.
  ayri?: true;
}

export const SAYFALAR = {
  operator: { ekran: parca(operator, 'Operator'), baslik: 'Üretim Terminali', simge: 'gauge', islem: 'sayfa.uretim-terminali', ayri: true },
  onizle: { ekran: parca(operator, 'Onizleme'), ust: 'hazirlik' },
  // 4487: Pano, Plan Kuyruğu, Anomali ve Bakım Üretim'in, Kalite onayları Hazırlık'ın sekmesidir (SEKMEDEKI_SAYFA). Kayıt kalır:
  // sayfa yetkisi ve açılabilirlik bu anahtarlarla sorulur.
  pano: { ekran: parca(pano, 'Pano'), ust: 'uretim' },
  planlama: { ekran: parca(pano, 'PlanKuyrugu'), ust: 'uretim' },
  kuyruk: { ekran: parca(pano, 'Kuyruk'), baslik: 'Kuyruk', simge: 'layers', islem: 'sayfa.kuyruk', ayri: true },
  hazirlik: { ekran: parca(merkez, 'HazirlikMerkezi') },
  anomali: { ekran: parca(pano, 'Anomali'), ust: 'uretim' },
  kalite: { ekran: parca(kalite, 'Kalite'), ust: 'hazirlik' },
  // Menüde yoktur; Ayarlar'daki "PDF ve 3B okuma" kartından açılır, sekmesi Ayarlar'dır.
  cizim: { ekran: parca(cizim, 'Cizim'), ust: 'ayarlar' },
  bakim: { ekran: parca(kalite, 'Bakim'), ust: 'uretim' },
  raporlar: { ekran: parca(merkez, 'Raporlar') },
  uretim: { ekran: parca(merkez, 'Uretim') },
  ayarlar: { ekran: parca(ayarlar, 'Ayarlar') },
} as const satisfies Record<ArkonSayfasi, SayfaTanimi>;
export const sayfaMi = (s: string | undefined): s is ArkonSayfasi => s !== undefined && Object.hasOwn(SAYFALAR, s);

// TMI'nin kendi ekranı olan madde: sekmesi o adrese gider (çerçevede de açılmıyordu).
export const SAYFA_DISI: Readonly<Record<string, string>> = { 'tmi-yansimalari': '/arkon/tmi-yansimalari' };

export interface SekmeMaddesi { anahtar: string; baslik: string; simge: SimgeAdi; islem: string; veya?: readonly string[] }

// Sekmeler ikinci menünün sırasıyladır.
export function sekmeMaddeleri(): SekmeMaddesi[] {
  const menu = IKINCI_MENULER.find((m) => m.kok === '/arkon');
  return (menu?.gruplar.flatMap((g): readonly IkinciMenuMaddesi[] => g.maddeler) ?? [])
    .map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, simge: m.simge as SimgeAdi, islem: m.islem, ...(m.veya ? { veya: m.veya } : {}) }));
}

// 4082: Üretim Hazırlık içinde geçerli işlemler. Kökü yalnız Kuyruk yetkisiyle (sayfa.kuyruk) gören (operatör; Telefon ya da İstasyon
// profilli cihazda sayfa.arkon'u düşen kişi) yalnız Plan Kuyruğu'nu görür.
export const KUYRUK_ISLEMI = 'sayfa.kuyruk';
export const arkonIslemleri = (islemler: readonly string[]): readonly string[] => menuIslemleri(KOK, islemler);

// 4082: Plan Kuyruğu'nu Kuyruk yetkisiyle gören, Üretim Hazırlık sayfası (sayfa.arkon) ya da Arkon'da Plan Kuyruğu sayfa yetkisi
// (page.plan) yoksa salt okunur görür. Sıra ve istasyon yazımını yine sunucu arkon.kuyruk-sirala ve arkon.kuyruk-ata ile denetler.
export function planKuyruguSaltMi(islemler: readonly string[], planSayfasiGorur: boolean): boolean {
  return islemler.includes(KUYRUK_ISLEMI) && (!planSayfasiGorur || !islemler.includes('sayfa.arkon'));
}

// 4487: sekmeli sayfa (Hazırlık, Üretim, Raporlar) -> sekmeleri. Sekme anahtarı Arkon sayfa yetkisi (cekirdek/yetki.ts SAYFA_YETKISI)
// ve TMI işlem kapısıyla sorulur; `aktarim` TMI ekranıdır, yalnız işlemiyle.
export const SEKMELI_SAYFALAR: Readonly<Partial<Record<string, readonly string[]>>> = ARKON_SEKMELI_SAYFALAR;

// 4487: sekme TMI işlem kapısı (eski menü maddesinin) ve kendi Arkon sayfa yetkisiyle açıktır. Plan Kuyruğu'nu Kuyruk yetkisiyle
// gören sayfa yetkisi olmadan da görür, salt okunur (4082). `aktarim` TMI ekranıdır, yalnız işlemine bakar.
export function sekmeAcikMi(sekme: string, islemler: readonly string[], arkonGorur: (s: string) => boolean): boolean {
  const kapi = (ARKON_SEKME_KAPILARI as Readonly<Record<string, { islem: string; veya?: readonly string[] }>>)[sekme];
  if (kapi === undefined || !maddeGorunurMu(kapi, arkonIslemleri(islemler))) return false;
  if (sekme === 'aktarim') return true;
  return arkonGorur(sekme) || (sekme === 'planlama' && planKuyruguSaltMi(islemler, arkonGorur('planlama')));
}

// Rolün giriş sayfası kişinin Arkon rolündendir (sunucu rolü kişinin TMI rolünden çözer; ek Arkon işlemi değiştirmez, soru 38/49 A):
// operatör operatör ekranından, Pano'yu görebilen öteki roller Pano'dan girer.
// Üretim Hazırlık'ı yalnız Kuyruk yetkisiyle gören Plan Kuyruğu'ndan girer (4082): operatör terminale yönlenmez.
export function arkonGirisSayfasi(rol: ArkonRolu, islemler: readonly string[]): ArkonSayfasi {
  if (!islemler.includes('sayfa.arkon') && islemler.includes(KUYRUK_ISLEMI)) return 'uretim';
  if (rol === 'operator') return 'operator';
  // 4487: hazırlık ve planlama Hazırlık'tan, öteki roller Üretim'den girer.
  if (rol === 'prep' || rol === 'plan' || rol === 'admin') return 'hazirlik';
  const uretim = sekmeMaddeleri().find((m) => m.anahtar === 'uretim');
  return uretim !== undefined && maddeGorunurMu(uretim, islemler) ? 'uretim' : 'operator';
}

// Ayrı sayfanın adresi TMI'deki kendi menü satırıdır (Üretim Terminali, Kuyruk).
const AYRI_ADRES: Readonly<Partial<Record<string, string>>> = { operator: '/uretim-terminali', kuyruk: '/kuyruk' };
// Sekmeye dönen eski sayfanın adresi: sekmeli sayfa ve `bolum` (merkez/Merkezler.tsx BOLUM). Eski adresler de buraya yönlenir
// (arkon/rotalar.tsx TASINAN_ADRESLER).
export const SEKMEDEKI_SAYFA: Readonly<Partial<Record<string, string>>> = {
  pano: `${KOK}/uretim?bolum=pano`, planlama: `${KOK}/uretim?bolum=kuyruk`, anomali: `${KOK}/uretim?bolum=sapmalar`,
  bakim: `${KOK}/uretim?bolum=bakim`, kalite: `${KOK}/hazirlik?bolum=kalite`,
};
export const sayfaAdresi = (sayfa: string, kimlik?: string | null): string =>
  (!kimlik && (AYRI_ADRES[sayfa] ?? SEKMEDEKI_SAYFA[sayfa])) || `${KOK}/${encodeURIComponent(sayfa)}${kimlik ? `/${encodeURIComponent(kimlik)}` : ''}`;
