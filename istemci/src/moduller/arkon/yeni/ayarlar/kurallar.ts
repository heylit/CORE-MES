import { cagriBanaMi, type CagriEkiplerim } from '../../../../../../arkon/web/src/data/cagri-ekiplerim.ts';
import { tesisListesi, tmiListesiSaltOkunur } from '../../../../../../arkon/web/src/data/tmi-listeleri.ts';
import { ROLLER } from '../cekirdek/sabitler.ts';
import type { Perm, Policy, Role, User } from '../cekirdek/tipler.ts';

// Ayarlar ve çağrı bandının saf kuralları (giris-ayarlar-spc.ts SettingsApp, callForMe; ayarlar-uretim.ts AuditView).
// Yeni ekran hep sunucuya bağlıdır: yerel kipin düzenleyicileri (tesis, nedenler, vardiya, sunucu adresi) burada yoktur.

export type AyarSekmesi = 'genel' | 'tesis' | 'kisi' | 'uretim' | 'sistem';
export const AYAR_SEKMELERI: readonly { anahtar: AyarSekmesi; baslik: string }[] = [
  { anahtar: 'genel', baslik: 'Genel' }, { anahtar: 'tesis', baslik: 'Tesis' }, { anahtar: 'kisi', baslik: 'Kişiler ve yetkiler' },
  { anahtar: 'uretim', baslik: 'Üretim' }, { anahtar: 'sistem', baslik: 'Sistem' },
];

export interface AyarGorunurlugu {
  sekmeler: AyarSekmesi[];
  tesisOkur: boolean;
  nedenOkur: boolean;
}

// Sekme ve salt okunur listelerin görünürlüğü; `yonetici` giriş yoksa da doğrudur (eski `!me || me.role === 'admin'`).
export function ayarGorunurlugu(can: (k: Perm) => boolean, yonetici: boolean): AyarGorunurlugu {
  const tesisOkur = tesisListesi(true, can('page.prep'), can('adm.plant'));
  const nedenOkur = tmiListesiSaltOkunur(true, can('page.prep'), false);
  const acik: Record<AyarSekmesi, boolean> = {
    genel: true,
    tesis: tesisOkur,
    kisi: can('adm.users') || yonetici,
    uretim: can('adm.shifts') || can('adm.reasons') || nedenOkur,
    sistem: can('adm.backup') || can('adm.audit') || can('adm.plant'),
  };
  return { sekmeler: AYAR_SEKMELERI.map((s) => s.anahtar).filter((k) => acik[k]), tesisOkur, nedenOkur };
}

// Cihazda kayıtlı sekme görünürse açılır, yoksa Genel.
export const ilkAyarSekmesi = (kayitli: unknown, sekmeler: readonly AyarSekmesi[]): AyarSekmesi =>
  sekmeler.find((s) => s === kayitli) ?? 'genel';

// Kişi listesi: rol sırası, sonra ad (UserEditor).
export function kisiSirasi<K extends Pick<User, 'role' | 'name'>>(liste: readonly K[]): K[] {
  const sira = new Map<string, number>(ROLLER.map(([k], i) => [k, i]));
  return [...liste].sort((a, b) => (sira.get(a.role) ?? 9) - (sira.get(b.role) ?? 9) || a.name.localeCompare(b.name, 'tr'));
}

export interface Cagri {
  type: 'call';
  t0: number;
  k: string;
  l?: string;
  machine?: string | null;
  mc?: string | null;
  wc?: string | null;
  by?: string;
  note?: string | null;
  esc?: boolean;
  orderNo?: string | null;
  // 4876: çağrıya sonradan gelen son ileti. ustlendim: çağrıyı bu kişi almıştı, satır yalnız iletiyi göstermek için geri geldi.
  ileti?: string;
  iletiAni?: number;
  ustlendim?: boolean;
  kapandi?: boolean;
  // Üstlenme kaydının kimliği: sunucu cevaplayana kadar satır bantta bekler.
  ustlenmeKaydi?: string | undefined;
  // Son üstlenmenin ret nedeni; yeniden denenince ekrandaki ret bildirimi bununla kaldırılır.
  ustlenmeReti?: string | undefined;
}

// Çağrı iletisini yalnız sunucu yayar. alici: üstlenenlerin kimlikleri; boşsa çağrı üstlenilmemiştir ve ekibe gider.
export interface CagriMesaji { type: 'call-msg'; t0: number; k: string; machine?: string | null; mc?: string | null; wc?: string | null; by?: string; text: string; at: number; alici: readonly string[]; kapandi?: boolean }
export const cagriMesajiMi = (m: { type: string }): m is CagriMesaji =>
  m.type === 'call-msg' && typeof (m as Partial<CagriMesaji>).t0 === 'number' && typeof (m as Partial<CagriMesaji>).text === 'string' && Array.isArray((m as Partial<CagriMesaji>).alici);
export function cagriMesajiIsle(liste: readonly Cagri[], m: CagriMesaji, benim: string | null, ekipAdi: string, banaGelir: boolean): Cagri[] {
  const eski = liste.find((x) => x.t0 === m.t0);
  const ustlendim = benim !== null && m.alici.includes(benim);
  if (!ustlendim && (m.alici.length > 0 || m.kapandi === true || (eski === undefined && !banaGelir))) return [...liste];
  const satir: Cagri = eski ?? { type: 'call', t0: m.t0, k: m.k, l: ekipAdi, machine: m.machine ?? null, mc: m.mc ?? null, wc: m.wc ?? null, ...(m.by === undefined ? {} : { by: m.by }) };
  return cagriEkle(liste, { ...satir, ileti: m.text, iletiAni: m.at, ...(ustlendim ? { ustlendim } : {}), ...(m.kapandi === true ? { kapandi: true } : {}) });
}

export const cagriMi = (m: { type: string }): m is Cagri =>
  m.type === 'call' && typeof (m as Partial<Cagri>).t0 === 'number' && typeof (m as Partial<Cagri>).k === 'string';

export interface CagriAlicisi {
  // prod.ack: yalnız ekip listesi okunamadığında bakılır.
  ustlenebilir: boolean;
  rol: Role | null;
  // Bu tabletin istasyonu ve açık sayfa: operatör ekranındaki istasyon kendi çağrısını bantta görmez.
  istasyon: string | null;
  sayfa: string;
  ekiplerim: CagriEkiplerim;
}

export function cagriBanaGelir(m: Pick<Cagri, 'k' | 'machine'>, a: CagriAlicisi): boolean {
  if (m.machine && m.machine === a.istasyon && a.sayfa === 'operator') return false;
  return cagriBanaMi(m.k, a.rol, a.ekiplerim, a.ustlenebilir);
}

// Bant en çok dört çağrı tutar; aynı çağrı yeniden gelirse sona alınır, yer yoksa önce iletisi olmayan düşer. Yarım saatten eski satır düşer;
// süre son iletiden sayılır, eski çağrıya gelen ileti hemen kaybolmasın.
export const CAGRI_SINIRI = 4;
export const CAGRI_OMRU_MS = 30 * 60e3;
export function cagriEkle<C extends Pick<Cagri, 't0' | 'ileti'>>(liste: readonly C[], m: C): C[] {
  const l = liste.filter((x) => x.t0 !== m.t0).concat([m]);
  if (l.length <= CAGRI_SINIRI) return l;
  const iletisiz = l.slice(0, -1).findIndex((x) => x.ileti === undefined);
  return l.filter((_, i) => i !== Math.max(0, iletisiz));
}
// Üstlenmenin sonucu: kabulde satır düşer, retle Üstlen düğmesi geri gelir.
export const cagriUstlenmeSonucu = <C extends Pick<Cagri, 'ustlenmeKaydi' | 'ustlenmeReti'>>(liste: readonly C[], cid: string, kabul: boolean, neden: string | null = null): C[] =>
  liste.flatMap((x) => (x.ustlenmeKaydi !== cid ? [x] : kabul ? [] : [{ ...x, ustlenmeKaydi: undefined, ustlenmeReti: neden ?? undefined }]));
export const cagriCikar = <C extends Pick<Cagri, 't0'>>(liste: readonly C[], t0: unknown): C[] => liste.filter((x) => x.t0 !== t0);
// Başkası üstlenince ya da çağrı kapanınca satır düşer; üstlenenin henüz görmediği ileti ("çözüldü") o kapatana kadar kalır.
export const cagriSonlandi = <C extends Pick<Cagri, 't0' | 'ustlendim' | 'kapandi'>>(liste: readonly C[], tur: 'call-ack' | 'call-done', t0: unknown): C[] =>
  liste.filter((x) => x.t0 !== t0 || (tur === 'call-done' ? x.kapandi === true : x.ustlendim === true));
export const tazeCagrilar = <C extends Pick<Cagri, 't0' | 'iletiAni'>>(liste: readonly C[], simdi: number): C[] => liste.filter((x) => simdi - Math.max(x.t0, x.iletiAni ?? 0) < CAGRI_OMRU_MS);
export const yanitsizDakika = (t0: number, simdi: number): number => Math.round((simdi - t0) / 60000);

// Değişiklik günlüğü (AuditView).
export const GUNLUK_ALANLARI = ['paket', 'plan', 'planlı duruş', 'bakım', 'kalibrasyon', 'tesis', 'kullanıcı', 'yetki', 'vardiya', 'neden', 'kural', 'sistem'] as const;
export const GUNLUK_GUNLERI = [[1, 'Bugün'], [7, '7 gün'], [30, '30 gün']] as const;
export const GUNLUK_GOSTERIM = 400;

export interface GunlukSatiri {
  at: number; cid?: string; userName?: string | null; area?: string; action?: string; target?: string; detail?: string | null; machine?: string | null;
}

const kucuk = (s: string): string => s.toLocaleLowerCase('tr-TR');
export function gunlukSuz<S extends GunlukSatiri>(satirlar: readonly S[], alan: string, ara: string): S[] {
  const q = kucuk(ara);
  return satirlar.filter((r) => (!alan || r.area === alan)
    && (!q || kucuk([r.action, r.target, r.detail, r.userName].join(' ')).includes(q)));
}

// Kayıtlı kurallardan farklı ayar sayısı (kayıt çubuğu). Ara onay kaydı yoksa açık sayılır (ekran da öyle gösterir).
export function kuralFarki(kayitli: Policy, yeni: Policy): number {
  const anahtarlar = new Set([...Object.keys(kayitli), ...Object.keys(yeni)] as (keyof Policy)[]);
  const deger = (p: Policy, k: keyof Policy) => (k === 'fpRestart' ? p.fpRestart !== false : p[k]);
  return [...anahtarlar].filter((k) => deger(kayitli, k) !== deger(yeni, k)).length;
}
