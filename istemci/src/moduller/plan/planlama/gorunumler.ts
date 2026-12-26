import { createContext, lazy, useContext, type ComponentType, type LazyExoticComponent } from 'react';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import type { CalismaKomutu } from './kayit.ts';
import type { PlanlamaCalismasi } from './tipler.ts';
import type { PlanlamaDeposu } from './veri.ts';
import type { PlanlamaYetkisi } from './yetki.ts';

// Görünüm kaydı: sıra, başlık ve simge Planlama'nın ikinci menüsünden (planlama-menusu.ts), adres parçası eski ekranın anahtarıdır.
// Bileşenler parçalara iner (PARCA-SOZLESMESI.md); parçalar bu dosyaya dokunmaz, bileşen adları sözleşmededir.
export const KOK = '/plan';

type MenuMaddesi = (typeof ONERILEN_IKINCI_MENU.gruplar)[number]['maddeler'][number];
// Menüde olmayan görünüm: Motor okunur tahtadır, Kokpit'in Diğer menüsünden açılır (4246 a). Adresi `/plan/plan` kalır; ikinci menüde
// Kokpit etkin görünür (en uzun önek `/plan`).
const MENU_DISI = [{ anahtar: 'plan', baslik: 'Motor tahtası', simge: 'gantt' }] as const satisfies readonly { anahtar: string; baslik: string; simge: SimgeAdi }[];
type MenuGorunumu = MenuMaddesi['anahtar'] | (typeof MENU_DISI)[number]['anahtar'];
const MADDELER: readonly MenuMaddesi[] = ONERILEN_IKINCI_MENU.gruplar.flatMap((g): readonly MenuMaddesi[] => g.maddeler);
// Yeni düzenin sayfaları (5121): menüdeki alt maddeleri tek sayfanın görünümleridir (`?bakis=takvim`, `?liste=fason`, `?yer=motor`).
const YENI_SAYFALAR = ['siparisler', 'malzeme', 'kapasite', 'ayarlar'] as const satisfies readonly MenuMaddesi['anahtar'][];
export type YeniSayfa = (typeof YENI_SAYFALAR)[number];
export const yeniSayfaMi = (x: string): x is YeniSayfa => (YENI_SAYFALAR as readonly string[]).includes(x);
type AyarBolumu = Extract<MenuMaddesi, { anahtar: 'ayarlar' }>['bolumler'][number]['yol'];
export type AyarYeri = AyarBolumu extends `${string}?yer=${infer Y}` ? Y : never;
export const ayarYolu = (y: AyarYeri): string => `${KOK}/ayarlar?yer=${y}`;
// Yeni düzenin (5121) yerine geçtiği eski ekranlar ve yeni yerleri. Adresleri kalıcı olarak yeni sayfaya gider; ekranlar o sayfada `?eski=<ad>` ile açık kalır.
const ESKI_EKRANLAR = {
  ysiparis: `${KOK}/siparisler`, sevkiyat: `${KOK}/siparisler?bakis=takvim`, denge: `${KOK}/siparisler?bakis=maliyet`,
  malzplan: `${KOK}/malzeme`, terminler: `${KOK}/malzeme?liste=hepsi`, fasonplan: `${KOK}/malzeme?liste=fason`,
  mesaiplan: `${KOK}/kapasite`, ufuk: `${KOK}/kapasite?sure=hafta`, yillik: `${KOK}/kapasite?sure=yil`,
} as const;
export type EskiEkran = keyof typeof ESKI_EKRANLAR;
export type EskiEkranOf<S extends YeniSayfa> = { [E in EskiEkran]: (typeof ESKI_EKRANLAR)[E] extends `${typeof KOK}/${S}${string}` ? E : never }[EskiEkran];
export const eskiEkranMi = (x: string | undefined | null): x is EskiEkran => x != null && Object.hasOwn(ESKI_EKRANLAR, x);
const eskiEkranSayfasi = (e: EskiEkran): YeniSayfa => YENI_SAYFALAR.find((s) => ESKI_EKRANLAR[e].split('?')[0] === `${KOK}/${s}`) ?? 'siparisler';
export const eskiEkranYolu = (e: EskiEkran): string => `${KOK}/${eskiEkranSayfasi(e)}?eski=${e}`;
// Kalkan Maliyet, Raporlar ve Plan verisi sayfalarının (5121) ve Ayarlar'ın eski bölümlerinin yeni yerleri; '' bölümsüz ya da bölümü bilinmeyen adrestir.
type EskiBolumler = Readonly<Record<string, string>>;
const SIPARIS_VERISI = `${KOK}/siparisler?liste=hepsi`;
const ESKI_BOLUMLER = {
  maliyetler: { '': ESKI_EKRANLAR.denge, giderler: ayarYolu('gider') },
  maliyet: { '': ayarYolu('maliyet') }, giderler: { '': ayarYolu('gider') },
  raporlar: { '': ayarYolu('eksik'), 'plan-sagligi': ayarYolu('saglik'), analiz: ayarYolu('analiz') },
  veri: {
    '': SIPARIS_VERISI, tezgahlar: ayarYolu('tezgahlar'), rotalar: ayarYolu('rotalar'), takvim: ayarYolu('takvim'), personel: ayarYolu('personel'), malzeme: ayarYolu('malzeme'),
    fason: ayarYolu('aparat'), ayar: ayarYolu('matris'), kisitlar: ayarYolu('katalog'), denetim: ayarYolu('denetim'), defter: ayarYolu('defter'), iz: ayarYolu('iz'),
  },
} as const satisfies Record<string, EskiBolumler>;
type EskiSayfa = keyof typeof ESKI_BOLUMLER;
const eskiSayfaMi = (x: string | undefined): x is EskiSayfa => x !== undefined && Object.hasOwn(ESKI_BOLUMLER, x);
const eskiBolumYolu = (s: EskiSayfa, bolum: string | null): string => { const t: EskiBolumler = ESKI_BOLUMLER[s]; return t[bolum ?? ''] ?? ESKI_BOLUMLER[s]['']; };
const AYAR_BOLUMLERI: EskiBolumler = Object.fromEntries((['zaman', 'tampon', 'oncelik', 'motor', 'sistem', 'kontrol'] as const).map((b) => [b, ayarYolu(b)]).concat([['kisitlar', ayarYolu('kisit')]]));
// Eski bölüm adresleri (`/plan/siparisler?bolum=sevkiyat`, `/plan/kapasite?bolum=fasonplan`) bu sayfaların sorgusundadır.
const ESKI_BOLUMLU: readonly string[] = ['siparisler', 'maliyetler', 'malzeme', 'kapasite'];
// Eski adresin yeni yeri; adresin öteki sorguları korunur. Eski adres değilse null.
export function eskiEkranYonlendirmesi(parca: string | undefined, q: URLSearchParams): string | null {
  const bolum = q.get('bolum'); const eski = parca !== undefined && ESKI_BOLUMLU.includes(parca) ? bolum : parca;
  const yeni = eskiEkranMi(eski) ? ESKI_EKRANLAR[eski] : eskiSayfaMi(parca) ? eskiBolumYolu(parca, bolum) : parca === 'ayarlar' && bolum !== null ? AYAR_BOLUMLERI[bolum] : undefined;
  if (yeni === undefined) return null;
  const [yol = '', hedef = ''] = yeni.split('?'); const s = new URLSearchParams(q);
  s.delete('bolum');
  for (const [k, v] of new URLSearchParams(hedef)) s.set(k, v);
  return s.size > 0 ? `${yol}?${s.toString()}` : yol;
}
export type PlanlamaGorunumu = MenuGorunumu | EskiEkran | EskiSayfa;
// Kök adres Kokpit'tir (ikinci menünün ilk maddesi, adresi `/plan`; 3282). Motor menü dışıdır, `/plan/plan`'dadır.
export const ACILIS: PlanlamaGorunumu = 'kokpit';

// Dönem ölçeği eski ekranda bütün görünümlerin ortak düğmesiydi (zs-olcek-ortak: varsayılan Hafta, ölçek değişince kayma sıfırlanır).
export const DONEM_OLCEKLERI = [['gun', 'Gün'], ['hafta', 'Hafta'], ['ay', 'Ay'], ['yil', 'Yıl']] as const;
export type DonemOlcegi = (typeof DONEM_OLCEKLERI)[number][0];
export interface PlanlamaOlcegi {
  olcek: DonemOlcegi;
  // Bugünden kaç dönem ileri (eksi: geri).
  kayma: number;
}
export const ACILIS_OLCEGI: PlanlamaOlcegi = { olcek: 'hafta', kayma: 0 };

// Görünümler arası taşınan seçim (eski ekranın secJob, gySec, rsTez, rsT'si). `zaman` plan saatidir (calisma.D ekseni); null şu andır.
export interface PlanlamaSecimi {
  siparis: string | null;
  adim: string | null;
  tezgah: string | null;
  zaman: number | null;
}
export const BOS_SECIM: PlanlamaSecimi = { siparis: null, adim: null, tezgah: null, zaman: null };

// Motor sayfasının tek ekranı tahtadır; plan verisi ve geçmiş Ayarlar ve raporlar'ın yerleridir (5121). `altSec` onları eski Veri
// sayfasının bölüm adıyla açar. Eski adresler (`plan?ekran=veri&bolum=kisitlar`) yeni yerine yönlenir.
export const MOTOR_EKRANLARI = ['tahta', 'veri'] as const;
export type MotorEkrani = (typeof MOTOR_EKRANLARI)[number];
export interface PlanlamaAltEkrani { ekran: MotorEkrani; bolum: string | null }
export function altEkranAdresi(a: PlanlamaAltEkrani): string {
  return a.ekran === 'tahta' ? gorunumAdresi('plan') : eskiBolumYolu('veri', a.bolum);
}
export function eskiEkranAdresi(q: URLSearchParams): string | null {
  const e = q.get('ekran'); const b = q.get('bolum');
  if (e === 'veri') return altEkranAdresi({ ekran: 'veri', bolum: b });
  if (e === 'gecmis') return altEkranAdresi({ ekran: 'veri', bolum: b === 'iz' ? 'iz' : 'defter' });
  return e === 'bugun' || e === 'hesap' ? gorunumAdresi('plan') : null;
}
// Olay formu her planlama sayfasının üstündeki şeritten açılır (3308-1 a); tür formda ön seçili gelir. Yazamayana null, düğme pasif kalır.
export const PLAN_OLAY_TURLERI = ['ariza', 'acil', 'malzeme', 'eksik', 'fason'] as const;
export type PlanOlayTuru = (typeof PLAN_OLAY_TURLERI)[number];
export const OLAY_YOK = 'Olay eklemek plan yazma yetkisi ister.';
export const OlayAcBaglami = createContext<((t: PlanOlayTuru) => void) | null>(null);
export const useOlayAc = (): ((t: PlanOlayTuru) => void) | null => useContext(OlayAcBaglami);
export const TAHTA: PlanlamaAltEkrani = { ekran: 'tahta', bolum: null };
// Her görünüme verilen ortak özellikler. `git` başka görünüme geçer; `yenile` açılış okumalarını yeniden yapar. `calisma` çalışmanın güncel
// halidir (değişiklikten sonra yenisi gelir; `depo.calisma` açılıştakidir). `komut` yazma yetkisi yoksa ya da çalışma kaydı yoksa null'dır.
// `olcek` ve `secim` görünüm değişince korunur, sayfa yenilenince açılış haline döner (eski ekranda da kaydedilmezdi); çalışmaya yazılmaz.
// `olcekSec` ölçeği değiştirir ve kaymayı sıfırlar; `kaydir(0)` bugüne döner, başka sayı kaymaya eklenir. `sec` verilen alanları değiştirir.
export interface PlanlamaEkranOzellikleri {
  depo: PlanlamaDeposu;
  calisma: PlanlamaCalismasi | null;
  komut: CalismaKomutu | null;
  yetki: PlanlamaYetkisi;
  git: (g: PlanlamaGorunumu) => void;
  yenile: () => void;
  olcek: PlanlamaOlcegi;
  olcekSec: (o: DonemOlcegi) => void;
  kaydir: (n: number) => void;
  secim: PlanlamaSecimi;
  sec: (s: Partial<PlanlamaSecimi>) => void;
  // Motor'un ekranı (hep tahta) ve Veri sayfasına bölümüyle geçiş. Verilmezse Veri bağlantıları pasif kalır (iskeletsiz çizim, testler).
  alt?: PlanlamaAltEkrani;
  altSec?: (a: PlanlamaAltEkrani) => void;
}

export interface GorunumKaydi {
  anahtar: MenuGorunumu;
  baslik: string;
  simge: SimgeAdi;
  parca: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8';
  bilesen: LazyExoticComponent<ComponentType<PlanlamaEkranOzellikleri>>;
}

const parca = <M extends Record<string, unknown>>(yukle: () => Promise<M>, ad: keyof M & string) =>
  lazy(async () => ({ default: (await yukle())[ad] as ComponentType<PlanlamaEkranOzellikleri> }));

// Her sayfanın üstündeki plan çubuğu (Soru 497/10 a) P1'indir; motor sayfası kendi çubuğunu çizer, iskelet ötekilerin üstüne koyar.
// Olay formu da P1'indir; iskelet onu plan yazabilen kişide yükler, pencere tür seçilince açılır.
export const OlayPenceresi = lazy(async () => ({ default: (await import('./motor/olay/OlayFormu.tsx')).OlayPenceresi }));
export const PlanSeridi = lazy(async () => ({ default: (await import('./motor/ust/PlanSeridi.tsx')).PlanSeridi }));

const BILESENLER: Record<MenuGorunumu, Pick<GorunumKaydi, 'parca' | 'bilesen'>> = {
  plan: { parca: 'P1', bilesen: parca(() => import('./motor/index.tsx'), 'PlanlamaMotoru') },
  kokpit: { parca: 'P7', bilesen: parca(() => import('./kokpit/index.tsx'), 'Kokpit') },
  siparisler: { parca: 'P2', bilesen: parca(() => import('./satis/index.tsx'), 'SatisSiparisleriSayfasi') },
  malzeme: { parca: 'P4', bilesen: parca(() => import('./tedarik/index.tsx'), 'MalzemeVeFasonSayfasi') },
  kapasite: { parca: 'P5', bilesen: parca(() => import('./kapasite/index.tsx'), 'KapasiteSayfasi') },
  ayarlar: { parca: 'P8', bilesen: parca(() => import('./ayarlar/index.tsx'), 'AyarlarVeRaporlar') },
};

export const GORUNUM_KAYITLARI: readonly GorunumKaydi[] = [...MADDELER, ...MENU_DISI].map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, simge: m.simge, ...BILESENLER[m.anahtar] }));

export function gorunumOku(parca: string | undefined): PlanlamaGorunumu | null {
  if (eskiEkranMi(parca) || eskiSayfaMi(parca)) return parca;
  return GORUNUM_KAYITLARI.find((k) => k.anahtar === parca)?.anahtar ?? null;
}
// Eski adın menüdeki sayfası (sayfa adı, iz satırı, yetki).
export function menuGorunumu(g: PlanlamaGorunumu): MenuGorunumu {
  if (eskiEkranMi(g)) return eskiEkranSayfasi(g);
  return eskiSayfaMi(g) ? 'ayarlar' : g;
}

// Açılış görünümü menüdeki gibi kök adrestedir; `/plan/plan` eski bağlantılar için yine açılır.
export function gorunumAdresi(g: PlanlamaGorunumu): string {
  if (eskiEkranMi(g)) return ESKI_EKRANLAR[g];
  if (eskiSayfaMi(g)) return eskiBolumYolu(g, null);
  return g === ACILIS ? KOK : `${KOK}/${g}`;
}
