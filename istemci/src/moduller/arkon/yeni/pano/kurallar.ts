import { kalanAdet } from '../../../../../../arkon/web/src/data/sayac-halkasi.ts';
import { planOnce, tmiPlani, type PlanliPaket } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { parcaNumarasi } from '../../../../../../arkon/web/src/data/parca.ts';
import type { LogCall, Pkg, Plant, PlannedDown, Result } from '../../../../../../arkon/shared/model.ts';
import { formulKoru } from '../../../../ortak/veri/csv.ts';
import { planliNedenMi, type ArkonAyarlari } from '../cekirdek/ayarlar.ts';
import { gunAySaat, saat } from '../cekirdek/bicim.ts';
import { aktif, isMerkeziBul, istasyonBul, istasyonListesi } from '../cekirdek/tesis.ts';
import { durusGerceklesmeleri, durusPencereleri, vardiyaPencereleri } from '../cekirdek/vardiya.ts';

// Sıra ve planlı duruş hesapları (pano-planlama.ts). Ekran yalnız bunları çağırır; eski işlevlerle eşitliği
// esitlik.test.ts sınar. Eski ekranda ayarlar modül değişkenindeydi, burada girdi olarak verilir.

export type TakvimAyarlari = Pick<ArkonAyarlari, 'vardiyalar' | 'tatiller' | 'planliDuruslar' | 'tesis'>;
export type Renk = 'run' | 'stop' | 'hold' | 'done' | 'idle' | 'hazard' | 'cmm';

const GUN = 864e5;

// ---- Çağrılar ----------------------------------------------------------------------------------------------------------
export interface Cagri {
  id: string; team: string; machine: string; wc?: string | null;
  open?: number; ack?: number; esc?: number; done?: number; cancel?: number;
  by?: string | null; note?: string | null; ackBy?: string | null;
}
type CagriSatiri = Pick<LogCall, 'callId' | 'team' | 'phase' | 'at' | 'note' | 'userName'> & { machine?: string | null; wc?: string | null };

// Çağrı kayıtları çağrı başına toplanır; açılışı görülmeyen çağrı listeye girmez (callsFrom).
export function cagrilariTopla(satirlar: readonly CagriSatiri[] | null | undefined): Cagri[] {
  const by = new Map<string, Cagri>();
  for (const r of satirlar ?? []) {
    let c = by.get(r.callId);
    if (!c) { c = { id: r.callId, team: r.team, machine: r.machine ?? '', wc: r.wc ?? null }; by.set(r.callId, c); }
    c[r.phase] = Math.min(c[r.phase] || Infinity, r.at);
    if (r.phase === 'open') { c.by = r.userName ?? null; c.note = r.note ?? null; }
    if (r.phase === 'ack') c.ackBy = r.userName ?? null;
  }
  return [...by.values()].filter((c) => c.open);
}

export const oeeOrtami = (a: TakvimAyarlari & Pick<ArkonAyarlari, 'durusNedenleri'>, istasyon: string) => ({
  planliMi: (k: string | null | undefined) => planliNedenMi(a, k),
  durusPencereleri: (f: number, t: number) => durusPencereleri(istasyon, f, t, a.planliDuruslar, a.tesis),
});

// ---- Sıra ----------------------------------------------------------------------------------------------------
/** Termin metnini zamana çevirir: "14:30", "05.10", "05.10.2026", "Yarın 16:00", "2026-10-05 14:00" (parseDue). */
export function terminCoz(metin: unknown, taban?: number): number | null {
  const s0 = String(metin || '').trim();
  if (!s0) return null;
  const b = new Date(taban || Date.now());
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s0);
  if (m) return new Date(+m[1]!, +m[2]! - 1, +m[3]!, m[4] ? +m[4] : 23, m[5] ? +m[5] : 59).getTime();
  m = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?:\s+(\d{1,2}):(\d{2}))?$/.exec(s0);
  if (m) {
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : b.getFullYear();
    return new Date(y, +m[2]! - 1, +m[1]!, m[4] ? +m[4] : 23, m[5] ? +m[5] : 59).getTime();
  }
  m = /^(yarın|yarin)?\s*(\d{1,2}):(\d{2})$/i.exec(s0);
  if (m) {
    const d = new Date(b);
    d.setHours(+m[2]!, +m[3]!, 0, 0);
    if (m[1]) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  return null;
}

/** İstasyonun çalışılabilir dilimleri (vardiya − mola − planlı duruş), şimdiden 21 gün (availSlots). */
export function uygunDilimler(istasyon: string, from: number, a: TakvimAyarlari): [number, number][] {
  const to = from + 21 * GUN;
  const out: [number, number][] = [];
  for (const w of vardiyaPencereleri(from, to, a.vardiyalar, a.tatiller)) {
    const kes = [...(w.breaks ?? []), ...durusPencereleri(istasyon, w.s, w.e, a.planliDuruslar, a.tesis)].map((x): [number, number] => [x.s, x.e]).sort((x, y) => x[0] - y[0]);
    let t = Math.max(w.s, from);
    for (const [x, y] of kes) {
      if (y <= t) continue;
      if (x > t) out.push([t, Math.min(x, w.e)]);
      t = Math.max(t, y);
      if (t >= w.e) break;
    }
    if (t < w.e) out.push([t, w.e]);
  }
  return out.filter((x) => x[1] > x[0]);
}

export interface Tahmin { start: number; end: number | null }
/** Sıradaki işlerin tahmini başlangıç ve bitişi; takvime sığmayanın bitişi null (schedule). */
export function takvimle(istasyon: string, isler: readonly { ms: number }[], from: number, a: TakvimAyarlari): Tahmin[] {
  const dilimler = uygunDilimler(istasyon, from, a);
  let si = 0;
  let t = dilimler[0] ? dilimler[0][0] : from;
  return isler.map((x) => {
    let gerek = x.ms;
    let bas: number | null = null;
    while (gerek > 0 && si < dilimler.length) {
      const [p, q] = dilimler[si]!;
      if (t < p) t = p;
      if (bas == null) bas = t;
      const al = Math.min(gerek, q - t);
      gerek -= al;
      t += al;
      if (t >= q) si++;
    }
    return { start: bas == null ? t : bas, end: gerek > 0 ? null : t };
  });
}

// Şerit sırası: canlı plandaki TMI işi önce, sonra Planlama sırası, termin ve oluşturma (sortL).
export const planSirasi = (x: Pkg, y: Pkg): number =>
  planOnce(x, y) || (x.seq ?? 1e9) - (y.seq ?? 1e9) || (terminCoz(x.due) || 9e15) - (terminCoz(y.due) || 9e15) || (x.createdAt || 0) - (y.createdAt || 0);
export const seritSirala = (l: readonly Pkg[]): Pkg[] => [...l].sort(planSirasi);

export const kalanMs = (p: Pick<Pkg, 'target' | 'cycle'>, r: Pick<Result, 'good' | 'scrap'> | null | undefined): number =>
  kalanAdet(p.target, r?.good || 0, r?.scrap || 0) * (p.cycle || 0) * 1000;

// İstasyon tiplerinin adı (istasyonlar.ts OPTYPES l): taşıma onayının metni.
export const OPTYPE_ADLARI: Readonly<Record<string, string>> = {
  cnc: 'Talaşlı imalat', kalite: 'Kalite kontrol', depo: 'Depo · toplama', mark: 'Markalama', boya: 'Boya · kaplama', montaj: 'Montaj',
};

export const tmiIsi = (p: Pick<Pkg, 'id'>): boolean => String(p.id).startsWith('tmi-');

export type KartDurumu = 'draft' | 'published' | 'production' | 'done';
// Bu iş paketinin durumudur, üretim emrinin değil: ad "Paket:" ile başlar ki emir durumuyla karışmasın (1417 a).
export const KART_DURUMLARI: Readonly<Record<KartDurumu, { etiket: string; renk: Renk }>> = {
  draft: { etiket: 'Paket: Taslak', renk: 'idle' }, published: { etiket: 'Paket: Terminalde', renk: 'run' },
  production: { etiket: 'Paket: Üretimde', renk: 'hazard' }, done: { etiket: 'Paket: Tamamlandı', renk: 'done' },
};
// Kart rozeti (PSTAT seçimi): bitmiş, üretimde, yoksa paketin kendi durumu.
export function kartDurumu(p: Pkg, r: Result | null | undefined): KartDurumu {
  if (r && r.state === 'done') return 'done';
  if (r && r.state && r.state !== 'queued' && p.status !== 'draft') return 'production';
  return Object.hasOwn(KART_DURUMLARI, p.status) ? p.status as KartDurumu : 'draft';
}

export interface TasimaPlani { yazilacaklar: Pkg[]; sira: number; tasindi: boolean }
// Rotasız işin şerit içi ya da şeritler arası taşınması (moveTo): şerit yeniden 10'ar adımla sıralanır; değişmeyen ve TMI planlı
// paket yazılmaz. Taşınan paketin makinesi boşalır.
export function tasimaPlani(seritteki: readonly Pkg[], p: Pkg, istasyon: string, onceki?: string | null): TasimaPlani {
  const serit = seritSirala(seritteki.filter((x) => x.machine === istasyon && x.id !== p.id));
  const bulunan = onceki ? Math.max(0, serit.findIndex((x) => x.id === onceki)) : serit.length;
  serit.splice(bulunan < 0 ? serit.length : bulunan, 0, p);
  const tasindi = p.machine !== istasyon;
  const yazilacaklar: Pkg[] = [];
  serit.forEach((x, i) => {
    const seq = (i + 1) * 10;
    if (tmiPlani(x as PlanliPaket)) return;
    if (x.seq === seq && !(x.id === p.id && tasindi)) return;
    yazilacaklar.push({ ...x, seq, ...(x.id === p.id ? { machine: istasyon, mc: tasindi ? '' : x.mc } : {}) } as Pkg);
  });
  return { yazilacaklar, sira: bulunan, tasindi };
}

// ---- Planlı duruşlar -------------------------------------------------------------------------------------------------
export const GUNLER = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const;
export interface DurusTaslagi extends PlannedDown { isNew?: boolean }

export function durusKapsami(d: Pick<PlannedDown, 'scope' | 'target'>, a: Pick<ArkonAyarlari, 'tesis'>): string {
  if (d.scope === 'all') return 'Bütün tesis';
  if (d.scope === 'wc') return `İş merkezi · ${isMerkeziBul(a.tesis, d.target)?.name || d.target}`;
  return `İstasyon · ${d.target}`;
}
// Kayıt öncesi denetim (DownsView save): hata iletisi ya da null.
export function durusHatasi(d: Pick<PlannedDown, 'reason' | 'from' | 'to' | 'scope' | 'target'>): string | null {
  if (!d.reason) return 'Neden seç';
  if (!(d.to > d.from)) return 'Bitiş başlangıçtan sonra olmalı';
  if (d.scope !== 'all' && !d.target) return `${d.scope === 'wc' ? 'İş merkezi' : 'İstasyon'} seç`;
  return null;
}
// Değişiklik günlüğündeki ayrıntı: "05.10 08:00–10:00 · her gün · İstasyon · T-01".
export const durusGunlukMetni = (d: PlannedDown, a: Pick<ArkonAyarlari, 'tesis'>): string =>
  `${gunAySaat(d.from)}–${saat(d.to)}${d.rep && d.rep !== 'none' ? ` · ${d.rep === 'daily' ? 'her gün' : 'haftalık'}` : ''} · ${durusKapsami(d, a)}`;

export const yeniKimlik = (): string => Math.random().toString(36).slice(2, 9);

// Yeni kayıt: yarın 08:00-10:00, ilk planlı neden, ilk istasyon, hafta içi günleri.
export function yeniDurus(simdi: number, a: Pick<ArkonAyarlari, 'durusNedenleri' | 'tesis'>, kimlik: string): DurusTaslagi {
  const s0 = new Date(simdi + GUN);
  s0.setHours(8, 0, 0, 0);
  return {
    id: `dn-${kimlik}`, isNew: true, title: '', reason: a.durusNedenleri.find((r) => r.cat === 'p' && r.active !== false)?.code ?? '', scope: 'st',
    target: istasyonListesi(a.tesis)[0]?.id ?? '', from: s0.getTime(), to: s0.getTime() + 2 * 3600e3, rep: 'none', days: [1, 2, 3, 4, 5], until: null, note: '',
  };
}

// Listede sıra: en yakın gerçekleşmesi önce gelir (geçmiş kayıtlar sona).
export function duruslariSirala(liste: readonly PlannedDown[], simdi: number): PlannedDown[] {
  const ilk = (d: PlannedDown) => durusGerceklesmeleri(d, simdi - GUN, simdi + 60 * GUN)[0]?.s ?? 9e15;
  return [...liste].sort((x, y) => ilk(x) - ilk(y));
}

// Haftalık şeritte konum (yüzde, 0-100) ve en az görünür genişlik.
export const seritKonumu = (t: number, gun0: number): number => Math.max(0, Math.min(100, ((t - gun0) / (7 * GUN)) * 100));

// ---- CSV -------------------------------------------------------------------------------------------------------------
// Eski ekranın biçimi (csvDownload): BOM, noktalı virgül, sayı en çok iki ondalık ve virgülle, gerekirse tırnak.
export type CsvHucresi = string | number | null | undefined;
export function csvMetni(satirlar: readonly (readonly CsvHucresi[])[]): string {
  const kac = (v: CsvHucresi) => {
    // Formül gibi başlayan metin ' ile başlar (Excel onu komut olarak çalıştırmasın); düz sayı metni olduğu gibi kalır.
    const s0 = v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : formulKoru(v, { sayiSerbest: true });
    return /[;"\n]/.test(s0) ? `"${s0.replace(/"/g, '""')}"` : s0;
  };
  return String.fromCharCode(0xfeff) + satirlar.map((r) => r.map(kac).join(';')).join('\r\n');
}
export const csvDosyaAdi = (ad: string): string => `${ad.replace(/[^\wİıŞşĞğÜüÖöÇç.-]+/g, '_')}.csv`;

export const aktifIsMerkezleri = (a: Pick<ArkonAyarlari, 'tesis'>) => a.tesis.wcs.filter(aktif);

// Saha ataması (kart 3784): Hazırlık işi planı ezerek başka makineye ya da kişiye verir. Sunucu aynı kuralları yeniden
// denetler; ekran yalnız boşuna istek atmamak ve nedeni kartın yanında söylemek için sorar. Kaynak türü kilitlidir: makine işi makineye,
// kişi işi kişiye (pay sayımı plandaki kaynağa bağlı, 3749). Bölünmüş işin yeri Planlama'dan değişir.
export interface SahaHedefi { tur: 'makine' | 'kisi'; kod: string; ad: string; st?: string }
export interface SahaKaynagi { tur: 'makine' | 'kisi'; id: number }
export const SAHA_REDLERI = {
  tmi: 'Yalnız CORE iş emri başka yere verilir',
  bolunmus: 'Bölünmüş iş: parçaları ayrı ayrı verilir',
  parcaIstasyon: 'Parça yalnız aynı istasyonun makinesine verilir',
  kaynaksiz: 'İşin planlı kaynağı yok (fason ya da kaynaksız)',
  makineye: 'Kişi işi makineye verilmez',
  kisiye: 'Makine işi kişiye verilmez',
  ayni: 'İş zaten burada',
} as const;
export function sahaHedefReddi(
  p: Pick<Pkg, 'id' | 'machine' | 'mc' | 'tmi'>, h: SahaHedefi, yer: SahaKaynagi | null, bolunmus: boolean,
): string | null {
  if (!tmiIsi(p)) return SAHA_REDLERI.tmi;
  if (bolunmus) return SAHA_REDLERI.bolunmus;
  if (yer === null) return SAHA_REDLERI.kaynaksiz;
  if (yer.tur !== h.tur) return h.tur === 'makine' ? SAHA_REDLERI.makineye : SAHA_REDLERI.kisiye;
  if (h.tur === 'makine' && parcaNumarasi(p) !== null && h.st !== p.machine) return SAHA_REDLERI.parcaIstasyon;
  if (h.tur === 'makine' ? p.mc === h.kod : String(yer.id) === h.kod) return SAHA_REDLERI.ayni;
  return null;
}
// Planın istasyonundan başka istasyona (başka tipte istasyona da) verme onayla (kullanıcı 27.11 07:13); sunucu onaysız isteği reddeder.
// Metin pencerede görünür; null ise onay gerekmez.
export function baskaIstasyonUyarisi(tesis: Plant, planIstasyonu: string, h: SahaHedefi): string | null {
  if (h.tur !== 'makine' || !h.st || h.st === planIstasyonu) return null;
  const pt = istasyonBul(tesis, planIstasyonu).t;
  const ht = istasyonBul(tesis, h.st).t;
  const tip = pt === ht ? '' : ` İstasyon tipi farklı: ${OPTYPE_ADLARI[pt] ?? pt} yerine ${OPTYPE_ADLARI[ht] ?? ht}.`;
  return `Hedef makine başka istasyonda (${h.st}; plan ${planIstasyonu}).${tip} Onaylarsanız iş orada başlatılır, plan değişmez.`;
}
