import { muayeneNumunePlani, type MuayenePlani } from '../../../../../../arkon/web/src/data/muayene-lotu.ts';
import { ISTASYONSUZ_GONDERIM, gonderimUyarisi, istasyonsuzMu, rotaEksigi, type PlanliPaket } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { kmBagsizPlan } from '../../../../../../arkon/web/src/data/numune.ts';
import { tmiBekletme } from '../../../../../../arkon/web/src/data/bekleyen-emir.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { Plant, Policy } from '../cekirdek/tipler.ts';
import {
  GONDERME_KURULUM, GONDERME_MADDE_ADI, type GondermeMaddesi, gondermeDurumu, gondermeGerekliMi, gondermeIsTuru, gondermeSablonuOku,
} from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import type { TerminalEtkisi } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import { cizimBekliyor } from './malzeme-cizimi.ts';
import type {
  IsKurallari, KaliteKurallari, KuralSablonu, NumuneKurali, NumuneZamani, Olcen, OpType, Pkg, PlanItem, Result, Takim, Ton, Uyari,
  UyariSeviyesi, UyariZamani, UretimKurallari,
} from './tipler.ts';

// Hazırlığın saf hesapları (eski kurallar.ts, istasyonlar.ts, hazirlik.ts ve operator-parcalar.ts'deki numune planı). Ekran ve
// operatör ekranı aynı işlevleri kullanır; eski işlevlerle eşitliği kurallar.test.ts sınar.

// Kayıt kimliği yalnız aynı paketin içinde ayırt eder (uyarı, takım, adım); güvenlik değeri taşımaz.
export const yeniKimlik = (): string => Math.random().toString(36).slice(2, 9);

/* ── iş kuralları ── */
export const UYARI_ZAMANLARI: readonly (readonly [UyariZamani, string])[] = [
  ['start', 'İş başında'], ['every', 'Her N parçada'], ['interval', 'Her N dakikada'], ['tool', 'Takım değişiminde'], ['shift', 'Vardiya başında'],
];
export const SEVIYELER: Readonly<Record<UyariSeviyesi, { l: string; ton: Ton; simge: SimgeAdi }>> = {
  info: { l: 'Bilgi', ton: 'done', simge: 'bell' }, warn: { l: 'Dikkat', ton: 'hazard', simge: 'alert' }, crit: { l: 'Kritik', ton: 'stop', simge: 'alert' },
};
export const HAZIR_UYARILAR: readonly Omit<Uyari, 'id'>[] = [
  { t: 'Ayna sıkma basıncı 32 bar olmalı · kontrol et', lvl: 'warn', when: 'start', ack: true },
  { t: 'Çapakları al, keskin kenarları kır', lvl: 'info', when: 'every', n: 50, ack: false },
  { t: 'Bor yağı konsantrasyonu %6–8 · refraktometre ile ölç', lvl: 'info', when: 'shift', ack: true },
  { t: 'Kritik ölçü Ø40 H7 · her parçada tampon mastar', lvl: 'crit', when: 'start', ack: true },
  { t: 'Yeni takımın ofsetini ilk parçada doğrula', lvl: 'warn', when: 'tool', ack: true },
  { t: 'Koruyucu gözlük ve eldiven zorunlu', lvl: 'warn', when: 'shift', ack: true },
  { t: 'Talaş konveyörünü boşalt', lvl: 'info', when: 'interval', n: 120, ack: false },
];
// 2124-1 b: numune isteğini yalnız operatör açar. İstek stokta bir parçayı kalite numune kutusuna taşıdığı için kendiliğinden açılan
// istek, ayrılmamış parçayı kalitede gösteriyordu. Kayıtlı eski `autoSend` değeri okunmaz.
// 3689-2: ilk parça kapısı yalnız Kalite Merkezi planından (geçişte rotadan) açılır; kuralı yazılmamış pakette kapalıdır.
export const VARSAYILAN_KALITE: KaliteKurallari = { who: 'quality', firstPiece: false, nok: 'warn', band: 80, critTwice: false, autoSend: false };
export const VARSAYILAN_URETIM: UretimKurallari = { scrapPct: 3, scrapMin: 20, maxPauseMin: 15, tools: [] };

type KuralKaydi = { warns?: Uyari[]; q?: Partial<KaliteKurallari>; prod?: Partial<UretimKurallari> } | null | undefined;

export function isKurallari(p: { rules?: unknown } | null | undefined): IsKurallari {
  const r: NonNullable<KuralKaydi> = ((p && p.rules) as KuralKaydi) || {};
  return {
    warns: r.warns || [],
    q: { ...VARSAYILAN_KALITE, ...r.q, autoSend: false },
    prod: { ...VARSAYILAN_URETIM, ...r.prod, tools: (r.prod && r.prod.tools) || [] },
  };
}

// Ölçü toleransın kenarına yakın mı: band 80 ise orta noktadan uzaklık yarı aralığın %80'ini geçince yüzde döner, değilse 0.
export function sinirYakin(b: Pick<PlanItem, 'min' | 'max' | 'gauge'> | null | undefined, v: unknown, band: number): number {
  // Tek taraflı sınırda (4207 3b) orta nokta yoktur; kenar uyarısı yalnız iki taraflıda.
  if (!band || !b || b.gauge || typeof v !== 'number' || b.min === null || b.max === null || !(b.max > b.min) || b.max > b.min + 500) return 0;
  const orta = (b.min + b.max) / 2, yari = (b.max - b.min) / 2, r = Math.abs(v - orta) / yari;
  return r >= band / 100 && r <= 1 + 1e-9 ? Math.round(r * 100) : 0;
}

export const parcaAilesi = (p: Pick<Pkg, 'partNo' | 'part'>): string => ((p.partNo || p.part || '').match(/^[A-Za-zÇĞİÖŞÜçğıöşü]+/) || [''])[0]!.toUpperCase();
export const kuralOzeti = (R: IsKurallari): string => [
  R.warns.length + ' uyarı', R.prod.tools.length + ' takım', R.q.who === 'operator' ? 'operatör ölçer' : 'kalite ölçer',
  R.q.nok === 'call' ? 'redde kalite çağır' : 'redde uyar',
].join(' · ');
export const kurallariKopyala = (R: IsKurallari, kimlik: () => string = yeniKimlik): IsKurallari => ({
  warns: R.warns.map((w) => ({ ...w, id: kimlik() })), q: { ...R.q },
  prod: { ...R.prod, tools: R.prod.tools.map((t): Takim => ({ ...t, id: kimlik() })) },
});
// Yeni paket: istasyon > parça ailesi > genel sırasıyla "otomatik uygula" işaretli şablon.
export function varsayilanSablon(sablonlar: readonly KuralSablonu[], p: Pick<Pkg, 'machine' | 'partNo' | 'part'>): KuralSablonu | null {
  const d = sablonlar.filter((t) => t.def);
  return d.find((t) => t.scope === 'machine' && t.key === p.machine) || d.find((t) => t.scope === 'family' && t.key && t.key === parcaAilesi(p))
    || d.find((t) => t.scope === 'all') || null;
}

/* ── istasyon tipleri ── */
export interface IsTuruTanimi { l: string; short: string; simge: SimgeAdi; cnt: string; unit: string; tab?: string; d: string }
export const IS_TURLERI: Readonly<Record<OpType, IsTuruTanimi>> = {
  cnc: { l: 'Talaşlı imalat', short: 'Talaşlı', simge: 'cpu', cnt: 'İyi parça', unit: 'adet', d: 'Torna, freze, pres · resim, ölçü, numune' },
  kalite: { l: 'Kalite kontrol', short: 'Muayene', simge: 'search', cnt: 'Muayene', unit: 'parça', tab: 'Muayene', d: 'Numune ölçümü, görsel kusur, lot kararı' },
  depo: { l: 'Depo · toplama', short: 'Toplama', simge: 'truck', cnt: 'Toplanan', unit: 'kalem', tab: 'Toplama listesi', d: 'Toplama / mal kabul listesi, raf yeri, kod okutma' },
  mark: { l: 'Markalama', short: 'Markala', simge: 'tag', cnt: 'Markalanan', unit: 'parça', tab: 'Markalama', d: 'Seri no, lazer / damga / etiket, QR doğrulama' },
  boya: { l: 'Boya · kaplama', short: 'Boya', simge: 'drop', cnt: 'Boyanan', unit: 'parça', tab: 'Boya', d: 'Renk, ortam, fırın süresi, kaplama kalınlığı' },
  montaj: { l: 'Montaj', short: 'Montaj', simge: 'box', cnt: 'Monte edilen', unit: 'ünite', tab: 'Montaj', d: 'Kit listesi, parça izlenebilirliği, tork' },
  tesviye: { l: 'Tesviye', short: 'Tesviye', simge: 'users', cnt: 'İyi parça', unit: 'adet', tab: 'Kontrol listesi', d: 'El işi: çapak, kenar, pah · kontrol listesi, kişi payı' },
};
export const isTuru = (p: { opType?: unknown } | null | undefined): OpType =>
  p && typeof p.opType === 'string' && Object.hasOwn(IS_TURLERI, p.opType) ? (p.opType as OpType) : 'cnc';

// 2011 a: kalite istasyonunda adımın operasyon tipi kodu (istasyonlar operasyon tipi kataloğu) alt görünümü seçer.
// Kodu tanınmayan, kodsuz ya da önce kaydedilmiş paket bugünkü muayene görünümüyle açılır.
export type KaliteAltGorunumu = 'gkk' | 'gorsel' | 'cmm';
const KALITE_ALT_GORUNUMLERI: Readonly<Record<string, KaliteAltGorunumu>> = { GKK: 'gkk', GM: 'gorsel', KMM: 'cmm' };
export function kaliteAltGorunumu(p: { opType?: unknown; tmi?: { opTipi?: string } } | null | undefined): KaliteAltGorunumu | null {
  const kod = p?.tmi?.opTipi;
  return isTuru(p) === 'kalite' && kod !== undefined && Object.hasOwn(KALITE_ALT_GORUNUMLERI, kod) ? KALITE_ALT_GORUNUMLERI[kod]! : null;
}

// RAL renk kartı: değer kayda yazılan renktir (operatöre örnek olarak gösterilir), tasarım rengi değildir.
export const RAL: Readonly<Record<string, readonly [string, string]>> = {
  '9005': ['Siyah', '#0a0a0a'], '9010': ['Saf beyaz', '#f1ece1'], '9016': ['Trafik beyazı', '#f1f0ea'], '7016': ['Antrasit gri', '#383e42'],
  '7021': ['Siyah gri', '#2f3234'], '7035': ['Açık gri', '#cbd0cc'], '7040': ['Pencere grisi', '#9da3a6'], '9006': ['Beyaz alüminyum', '#a5a8a6'],
  '3020': ['Trafik kırmızısı', '#c1121c'], '5010': ['Gentiyan mavisi', '#0e4c92'], '5015': ['Gök mavisi', '#2271b3'], '6005': ['Yosun yeşili', '#0f4336'],
  '1023': ['Trafik sarısı', '#f7b500'], '2004': ['Saf turuncu', '#f44611'],
};

export interface DepoKalemi { id: string; code: string; name: string; qty: number; unit: string; loc: string }
export interface MontajKalemi { id: string; code: string; name: string; qty: number; trace: boolean }
export interface TorkAdimi { id: string; name: string; nm: number; tol: number }
export interface IstasyonAyari {
  // kalite
  lot: number; n: number; ac: number; defects: string[];
  // depo
  mode: 'pick' | 'receive'; items: DepoKalemi[];
  // markalama ve montaj
  fmt: string; start: number; method: string; pos: string; verify: boolean; bom: MontajKalemi[]; torque: TorkAdimi[];
  // tesviye: işin kontrol listesi (2012 a); sayım ve kişi payı terminalin ortak sayacındadır (2003 c).
  checks: string[];
  // boya
  ral: string; name: string; hex: string; type: string; layers: number; dftMin: number; dftMax: number; cureT: number; cureMin: number;
  envTmin: number; envTmax: number; rhMax: number; rack: number;
}
export const VARSAYILAN_AYARLAR: Readonly<Record<OpType, () => Partial<IstasyonAyari>>> = {
  cnc: () => ({}),
  kalite: () => ({ lot: 200, n: 8, ac: 0, defects: ['Çizik', 'Ezik', 'Çapak', 'Eksik işlem', 'Pas / leke', 'Yanlış malzeme'] }),
  depo: () => ({ mode: 'pick', items: [] }),
  mark: () => ({ fmt: '{PARCA}-{YY}{WW}-{SEQ:5}', start: 1, method: 'lazer', pos: '', verify: true }),
  boya: () => ({
    ral: '7016', name: 'Antrasit gri', hex: '#383e42', type: 'Toz', layers: 1, dftMin: 60, dftMax: 90, cureT: 200, cureMin: 12, envTmin: 15, envTmax: 30,
    rhMax: 70, rack: 20,
  }),
  montaj: () => ({ bom: [], torque: [], fmt: '{PARCA}-{YY}{WW}-{SEQ:4}', start: 1 }),
  tesviye: () => ({ checks: ['Çapak yok', 'Keskin kenar yok', 'Diş temiz'] }),
};
// Depo paketinin rotadan dolması (3702). Sunucu rota önerisini `tmi.depoOnerisi`nde taşır; kaynak `otoKaynak.depo`dadır ('rota' | 'sablon' | 'el').
// Mal kabul modu şimdilik yalnız etiket ve ilerleme sözüdür; terminalde ayrı davranışı 3703'te tasarlanır.
export interface DepoOnerisi { kaynak: string; mode: 'pick' | 'receive'; items: DepoKalemi[]; etiket: string }
export interface OtoKaynakDepo { kaynak: 'rota' | 'sablon' | 'el'; etiket?: string; at?: number; by?: string }
type OtoKaynakluPaket = { otoKaynak?: unknown; tmi?: unknown };
const nesne = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
export function depoOtoKaynagi(p: OtoKaynakluPaket | null | undefined): OtoKaynakDepo | null {
  const d = nesne(nesne(p?.otoKaynak)?.['depo']);
  const k = d?.['kaynak'];
  return d !== null && (k === 'rota' || k === 'sablon' || k === 'el') ? d as unknown as OtoKaynakDepo : null;
}
export function depoOnerisiOku(p: OtoKaynakluPaket | null | undefined): DepoOnerisi | null {
  const o = nesne(nesne(p?.tmi)?.['depoOnerisi']);
  return o !== null && Array.isArray(o['items']) && (o['mode'] === 'pick' || o['mode'] === 'receive') && typeof o['etiket'] === 'string' ? o as unknown as DepoOnerisi : null;
}
const depoYamasi = (p: Pick<Pkg, 'st'> & OtoKaynakluPaket, o: DepoOnerisi, kaynak: 'rota' | 'el', etiket: string, an: number, by?: string): Partial<Pkg> => ({
  st: { ...p.st, mode: o.mode, items: o.items.map((i) => ({ ...i })) }, target: Math.max(1, o.items.length),
  otoKaynak: { ...(nesne(p.otoKaynak) ?? {}), depo: { kaynak, etiket, at: an, ...(by ? { by } : {}) } },
});
// Boş depo paketi açılınca öneriyle dolar: yalnız kaynak hiç yazılmamışsa ve liste boşsa. Eski pakette kaynak alanı yoktur; mod 'receive' ise
// bu elle seçilmiştir (varsayılan toplamadır) ve dokunulmaz. Dolu liste ve elle değişmiş paket olduğu gibi kalır.
// Yalnız taslak pakette: yayındaki paketin modu ve listesi açılışta değişmez (Risk R2); orada kaynak satırı ve "Rotaya göre yeniden uygula" kalır.
export function depoDoldurma(p: Pick<Pkg, 'opType' | 'st' | 'id' | 'target' | 'status'> & OtoKaynakluPaket, an: number = Date.now(), by?: string): Partial<Pkg> | null {
  if (p.status !== 'draft' || isTuru(p) !== 'depo' || depoOtoKaynagi(p) !== null) return null;
  const o = depoOnerisiOku(p);
  const c = istasyonAyari(p);
  if (o === null || o.items.length === 0 || (c.items || []).length > 0 || (p.st || {})['mode'] === 'receive') return null;
  return depoYamasi(p, o, 'rota', o.etiket, an, by);
}
// "Rotaya göre yeniden uygula": elle değişmiş listeyi öneriyle değiştirir (kullanıcı eylemi, geri alınır).
export function depoYenidenUygula(p: Pick<Pkg, 'st'> & OtoKaynakluPaket, an: number = Date.now()): Partial<Pkg> | null {
  const o = depoOnerisiOku(p);
  return o === null || o.items.length === 0 ? null : depoYamasi(p, o, 'rota', o.etiket, an);
}
// Kullanıcı mod ya da listeyi değiştirdi: kaynak 'el' olur, rota önerisinin etiketi "rota önerisi" satırı için saklanır.
export function depoElleYama(p: OtoKaynakluPaket, an: number = Date.now()): Partial<Pkg> {
  const o = depoOtoKaynagi(p);
  if (o?.kaynak === 'el') return {};
  return { otoKaynak: { ...(nesne(p.otoKaynak) ?? {}), depo: { kaynak: 'el', ...(o?.etiket === undefined ? {} : { etiket: o.etiket }), at: an } } };
}
// Kaynak satırının metni ve tonu. Kendiliğinden dolmamış (yayındaki) boş pakette öneri varsa "uygulanmadı" der ve yeniden uygulama sunulur;
// tmi önerisi olmayan, şablonsuz ve elle değişmemiş boş pakette "çıkarılamadı" der.
export function depoKaynakSatiri(p: OtoKaynakluPaket & Pick<Pkg, 'st' | 'opType' | 'id' | 'target'>): { metin: string; alt?: string; ton: 'rota' | 'el' | 'sablon' | 'oneri' | 'yok' } | null {
  const k = depoOtoKaynagi(p);
  if (k?.kaynak === 'rota') return { metin: k.etiket ?? 'Rotadan', ton: 'rota' };
  if (k?.kaynak === 'sablon') return { metin: 'Şablondan', ton: 'sablon' };
  if (k?.kaynak === 'el') return { metin: 'Elle değiştirildi', ...(k.etiket?.startsWith('Rotadan: ') ? { alt: 'rota önerisi: ' + k.etiket.slice(9) } : {}), ton: 'el' };
  if ((istasyonAyari(p).items || []).length > 0) return null;
  const o = depoOnerisiOku(p);
  if (o !== null && o.items.length > 0) return { metin: 'Rota önerisi uygulanmadı', alt: 'rota önerisi: ' + o.etiket.replace(/^Rotadan: /, ''), ton: 'oneri' };
  return { metin: 'Rotadan çıkarılamadı, elle girin', ton: 'yok' };
}
// Yayını durduran kalemler (`istasyonDenetimi` ile aynı ölçü): kodu ya da miktarı boş olanlar.
export const eksikDepoKalemleri = (kalemler: readonly DepoKalemi[]): string[] => kalemler.filter((i) => !i.code || !(i.qty > 0)).map((i) => i.id);

// Operatör, düzenleyici ve doğrulama aynı lotu görsün diye türetme tek yerdedir. Türe ait olmayan alan kayıtta yoksa tanımsızdır.
export function istasyonAyari(p: Pick<Pkg, 'st' | 'opType' | 'id' | 'target'> | null | undefined): IstasyonAyari {
  const t = isTuru(p);
  const c = { ...VARSAYILAN_AYARLAR[t](), ...((p && p.st) || {}) } as IstasyonAyari;
  return t === 'kalite' ? (muayeneNumunePlani(p, c as unknown as MuayenePlani) as unknown as IstasyonAyari) : c;
}

export function isoHafta(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const gun = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - gun);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((+t - +y0) / 864e5 + 1) / 7);
}
// Seri numarası şablonu: {PARCA} {IE} {REV} {YY} {YYYY} {MM} {WW} {DD} {SEQ:n}.
export function seriNo(f: string | null | undefined, sira: number, p: Partial<Pick<Pkg, 'partNo' | 'part' | 'no' | 'rev'>> | null | undefined, d: Date = new Date()): string {
  const iki = (v: number) => String(v).padStart(2, '0');
  return String(f || '{PARCA}-{SEQ:5}').replace(/\{(\w+)(?::(\d+))?\}/g, (m: string, k0: string, n?: string) => {
    const k = k0.toUpperCase();
    if (k === 'SEQ') return String(sira).padStart(Number(n) || 4, '0');
    if (k === 'YY') return String(d.getFullYear()).slice(2);
    if (k === 'YYYY') return String(d.getFullYear());
    if (k === 'MM') return iki(d.getMonth() + 1);
    if (k === 'DD') return iki(d.getDate());
    if (k === 'WW') return iki(isoHafta(d));
    if (k === 'PARCA') return String((p && (p.partNo || p.part)) || 'PRC').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (k === 'IE') return String((p && p.no) || '').replace(/\D/g, '').slice(-5);
    if (k === 'REV') return (p && p.rev) || '';
    return m;
  });
}
// Çiğ noktası (Magnus): boya ortamı ölçümünde gösterilir.
export const cigNoktasi = (t: number, rh: number): number => {
  const a = 17.62, b = 243.12, g = Math.log(Math.max(1, rh) / 100) + a * t / (b + t);
  return b * g / (a - g);
};
// Ondalık virgülle de yazılır; sayı değilse NaN.
export const ondalik = (s: unknown): number => parseFloat(String(s ?? '').replace(',', '.'));

/* ── paket ── */
export const SIKLIKLAR = ['İlk parça', 'Her 10 parça', 'Her 50 parça', 'Saatlik', 'Vardiya başı', 'Son parça'] as const;
export type PaketDurumu = 'draft' | 'review' | 'published' | 'production' | 'done';
// Bu iş paketinin durumudur, üretim emrinin değil: ad "Paket:" ile başlar ki emir durumuyla karışmasın (1417 a).
export const PAKET_DURUMLARI: Readonly<Record<PaketDurumu, { l: string; ton: Ton }>> = {
  draft: { l: 'Paket: Taslak', ton: 'idle' }, review: { l: 'Paket: Onayda', ton: 'done' }, published: { l: 'Paket: Terminalde', ton: 'run' },
  production: { l: 'Paket: Üretimde', ton: 'hazard' }, done: { l: 'Paket: Tamamlandı', ton: 'done' },
};
// Paket kartındaki durum: üretimden sonuç geldiyse ona göre.
export function paketKartDurumu(p: Pick<Pkg, 'status'>, r: Pick<Result, 'state'> | null | undefined): PaketDurumu {
  if (r && r.state === 'done') return 'done';
  if (r && r.state && r.state !== 'queued' && p.status !== 'draft') return 'production';
  return (Object.hasOwn(PAKET_DURUMLARI, p.status) ? p.status : 'draft') as PaketDurumu;
}
export const ADIM_SABLONLARI: Readonly<Record<string, readonly { t: string; d: string; r: boolean }[]>> = {
  'CNC ilk parça': [
    { t: 'Ayna / pens ve sıkma basıncını kontrol et', d: 'Sıkma basıncı talimattaki değerde', r: true },
    { t: 'Takım ofsetlerini ve programı doğrula', d: 'Program no ve takım listesi iş paketindeki ile aynı', r: true },
    { t: 'İlk parçayı ölç ve kaliteye onaylat', d: 'Kontrol planındaki "İlk parça" noktaları', r: true },
    { t: 'Talaş konveyörünü boşalt', d: 'Her 250 parçada bir', r: false },
  ],
  'Pres kalıp': [
    { t: 'Kalıp bağlantı cıvatalarını kontrol et', d: 'Tork değerleri kalıp kartında', r: true },
    { t: 'Sac kalınlığını ölç', d: 'Malzeme sertifikası ile karşılaştır', r: true },
    { t: 'İlk 3 parçayı gözle ve mastarla kontrol et', d: 'Çapak, ezik, çatlak', r: true },
  ],
};
// Rotalı TMI emrinin iş emri paketi: emir, operasyon, istasyon, adet, süreler, termin ve öncelik TMI planından gelir, burada değişmez.
export const tmiIsEmri = (p: { id?: unknown } | null | undefined): boolean => String((p && p.id) || '').startsWith('tmi-ie-');
export const TMI_KILIT = 'CORE planından gelir';

/* ── yayın onayı: kural açıksa paket son değişikliğinden sonra kalitece onaylanmadan yayınlanamaz ── */
type OnayAlanlari = Pick<Pkg, 'approval' | 'apReq' | 'updatedAt'>;
export const onayli = (p: OnayAlanlari | null | undefined): boolean => !!(p && p.approval && p.approval.ok && p.approval.at >= (p.updatedAt || 0));
export const onayReddedildi = (p: OnayAlanlari | null | undefined): boolean =>
  !!(p && p.approval && p.approval.ok === false && (!p.apReq || p.approval.at >= p.apReq.at));
export const onayBekliyor = (p: OnayAlanlari | null | undefined): boolean => !!(p && p.apReq && !(p.approval && p.approval.at >= p.apReq.at));
export const onayGerekir = (p: OnayAlanlari | null | undefined, kurallar: Pick<Policy, 'approval'>): boolean => kurallar.approval && !onayli(p);
// 4214: onay sayısı süreyle değil iletiyle yenilenir: onay istendi/verildi iletisi ya da bir paketin kaydı değişti (sunucu ya da çevrim dışı
// kuyruğun birleşmesi). Kaçırılan iletide sayfa zaten yeniden yüklenir ($reload).
export const onaySayisiIletisi = (m: { type: string; store?: unknown }): boolean =>
  /^pkg-approv/.test(m.type) || ((m.type === '$db' || m.type === '$merged') && m.store === 'pkgs');

/* ── numune planı: ne zaman, kim ölçer (sırayla döner), hangi ölçüler ── */
export const NUMUNE_ZAMANLARI: Readonly<Record<NumuneZamani, string>> = {
  first: 'İlk parça', every: 'Her N parça', time: 'Her N dakika', shift: 'Vardiya başı', last: 'Son parça',
};
export const OLCENLER: Readonly<Record<Olcen, { l: string; ton: Ton; simge: SimgeAdi }>> = {
  q: { l: 'Kalite', ton: 'done', simge: 'target' }, op: { l: 'Operatör', ton: 'run', simge: 'ruler' },
};
export const siklikAdedi = (f: string | null | undefined): number => { const m = /Her (\d+) parça/.exec(f || ''); return m ? Number(m[1]) : 0; };
export const numuneEtiketi = (r: Pick<NumuneKurali, 'when' | 'n'>): string =>
  r.when === 'every' ? 'Her ' + r.n + ' parça' : r.when === 'time' ? 'Her ' + r.n + ' dk' : NUMUNE_ZAMANLARI[r.when];
export const siradakiOlcen = (r: Pick<NumuneKurali, 'who'>, k: number): Olcen => {
  const w = r.who && r.who.length ? r.who : (['q'] as Olcen[]);
  return w[((k % w.length) + w.length) % w.length]!;
};
export const NUMUNE_PLANINDA_YOK = 'Numune planında yok';
// Paketin numune planı. Eski bağsız paketlerde ölçü başına sıklıktan ve "kim ölçer" kuralından türetilir.
// 4215 b: Kalite Merkezi'ne bağlı pakette balonun varsayılan sıklığı ("İlk parça") seçilmiş plan değildir; numune planı seçilmemişse
// terminal ilk parça dahil hiç numune istemez, ilk parça kararı Kalite Merkezi'nde beklenir. Boşaltılmış plandaki ölçü de kurala dönmez.
export function numunePlani(p: Pick<Pkg, 'samp' | 'plan' | 'rules' | 'malzemeNo'> | null | undefined): NumuneKurali[] {
  if (!p) return [];
  if (p.samp && p.samp.length) return p.samp as NumuneKurali[];
  if (typeof p.malzemeNo === 'number') return [];
  const R = isKurallari(p), who: Olcen[] = [R.q.who === 'operator' ? 'op' : 'q'], g: Record<string, number[]> = {};
  (p.plan || []).forEach((b) => { const f = b.freq || 'İlk parça'; if (f !== NUMUNE_PLANINDA_YOK) (g[f] = g[f] || []).push(b.id); });
  return Object.keys(g).map((f, i): NumuneKurali => {
    const n = siklikAdedi(f), r = { id: 'lg' + i, who, items: g[f]! };
    if (f === 'İlk parça') return { ...r, when: 'first', gate: R.q.firstPiece };
    if (n) return { ...r, when: 'every', n };
    if (f === 'Saatlik') return { ...r, when: 'time', n: 60 };
    if (f === 'Vardiya başı') return { ...r, when: 'shift' };
    return { ...r, when: 'last' };
  });
}
export const numuneOlculeri = <T extends Pick<PlanItem, 'id' | 'crit'>>(p: { plan?: T[] }, r: Pick<NumuneKurali, 'items'>): T[] =>
  (p.plan || []).filter((b) => (r.items === 'crit' ? b.crit : Array.isArray(r.items) ? r.items.includes(b.id) : true));

export const HAZIR_NUMUNE_PLANLARI: readonly { l: string; r: readonly Omit<NumuneKurali, 'id'>[] }[] = [
  { l: 'İlk parça kalite · her 50 operatör · son parça kalite', r: [{ when: 'first', who: ['q'], items: 'all', gate: true }, { when: 'every', n: 50, who: ['op'], items: 'all' }, { when: 'last', who: ['q'], items: 'all' }] },
  { l: 'İlk parça kalite · her 25 sırayla kalite → operatör', r: [{ when: 'first', who: ['q'], items: 'all', gate: true }, { when: 'every', n: 25, who: ['q', 'op'], items: 'all' }] },
  { l: 'İlk parça kalite · kritikler saatlik operatör · vardiya başı kalite', r: [{ when: 'first', who: ['q'], items: 'all', gate: true }, { when: 'time', n: 60, who: ['op'], items: 'crit' }, { when: 'shift', who: ['q'], items: 'all' }] },
];
// 700 a: sıklık işin adedine eşit ya da büyükse sayım ara numuneye hiç ulaşmaz (25 parçalık işte her 50). Kural değişmez; ara numune işin
// ortasında bir kez istenir. Adet bilinmiyorsa kural olduğu gibi işler. Terminal sayacı ve önizleme aynı hesabı kullanır.
export function araNumuneSikligi(n: number | undefined, adet: number): { n: number; tek: boolean } {
  const N = Math.max(1, n || 50);
  const T = Math.floor(adet);
  return T >= 1 && N >= T ? { n: Math.ceil(T / 2), tek: true } : { n: N, tek: false };
}
export interface NumuneOlayi { at: number; ri: number; who: Olcen; k: number }
// Numune olaylarının parça ekseninde dağılımı (önizleme); en çok 600 olay.
export function numuneOlaylari(kurallar: readonly NumuneKurali[], hedef: number, cevrim: number): NumuneOlayi[] {
  const ev: NumuneOlayi[] = [], T = Math.max(1, hedef || 1), cy = Math.max(1, cevrim || 30);
  kurallar.forEach((r, ri) => {
    const ekle = (at: number, k: number) => { if (at >= 1 && at <= T && ev.length < 600) ev.push({ at, ri, who: siradakiOlcen(r, k), k }); };
    if (r.when === 'first') ekle(1, 0);
    else if (r.when === 'last') ekle(T, 0);
    // Terminal sıklığın tam katında numune ister, son parça da olsa; önizleme de onu gösterir.
    else if (r.when === 'every') { const a = araNumuneSikligi(r.n, T); for (let k = 1; k * a.n <= T && (!a.tek || k === 1); k++) ekle(k * a.n, k - 1); }
    else if (r.when === 'time') { const N = Math.max(1, Math.round((r.n || 60) * 60 / cy)); for (let k = 1; k * N < T; k++) ekle(k * N, k - 1); }
    else if (r.when === 'shift') { const N = Math.max(1, Math.round(28800 / cy)); for (let k = 0; k * N < T; k++) ekle(Math.max(1, k * N), k); }
  });
  return ev;
}
// Numune planını yazar. Ölçülerin "sıklık" etiketi kurallardan yazılır: operatör ve kalite ekranları bunu gösterir.
export function numunePlaniYaz(p: Pick<Pkg, 'plan'>, rs: readonly NumuneKurali[]): { samp: NumuneKurali[]; plan: PlanItem[] } {
  const plan = p.plan.map((b) => {
    const ls = rs.filter((r) => numuneOlculeri({ plan: [b] }, r).length)
      .map((r) => numuneEtiketi(r) + ' · ' + (r.who || ['q']).map((w) => OLCENLER[w].l).join('→'));
    return { ...b, freq: ls.length ? ls.join(' + ') : NUMUNE_PLANINDA_YOK };
  });
  return { samp: rs.map((r) => ({ ...r })), plan };
}

/* ── yayın öncesi kontrol ── */
// 4212: `asilir` eksik, ayar açıkken gerekçeyle aşılabilir (işi tezgahta göstermeyen ya da stok/kalite kaydını bozan eksik aşılmaz).
// 4471: `madde` gönderirken eksik bilgi satırıdır; karar ortak kuraldan (gonderme-kurallari.ts) ve Üretim kuralları satırının etkisinden gelir:
// Durdurur aşılmaz, Gerekçeyle geç `asilir`, Uyarır `soft` (iş gider, sunucu eksikleri yayın geçmişine yazar).
export interface Denetim { k: string; ok: boolean; l: string; d: string; soft?: boolean; asilir?: boolean; madde?: GondermeMaddesi; etki?: TerminalEtkisi }
export type GondermeEtkileri = Readonly<Partial<Record<GondermeMaddesi, TerminalEtkisi>>>;
export function istasyonDenetimi(p: Pick<Pkg, 'st' | 'opType' | 'id' | 'target' | 'partNo' | 'part' | 'no' | 'rev'>): Denetim[] {
  const t = isTuru(p), c = istasyonAyari(p);
  if (t === 'depo') return [{ k: 'st', madde: 'gonderme-liste', ok: (c.items || []).length > 0 && c.items.every((i) => !!i.code && i.qty > 0), l: 'Toplama listesi', d: (c.items || []).length + ' kalem · her kalemde kod ve miktar' }];
  if (t === 'mark') return [{ k: 'st', madde: 'gonderme-seri', ok: /\{SEQ(:\d+)?\}/i.test(c.fmt || ''), l: 'Seri numarası şablonu', d: c.fmt ? seriNo(c.fmt, c.start, p) : 'Şablonda {SEQ} olmalı' }];
  if (t === 'boya') return [{ k: 'st', madde: 'gonderme-liste', ok: !!c.ral && c.dftMax > c.dftMin && c.cureMin > 0, l: 'Boya parametreleri', d: 'RAL ' + c.ral + ' · ' + c.dftMin + '–' + c.dftMax + ' µm · ' + c.cureT + '°C ' + c.cureMin + ' dk' }];
  if (t === 'montaj') return [{ k: 'st', madde: 'gonderme-liste', ok: (c.bom || []).length > 0, l: 'Montaj parça listesi', d: (c.bom || []).length + ' parça · ' + (c.torque || []).length + ' tork' }];
  if (t === 'tesviye') return [{ k: 'st', ok: (c.checks || []).length > 0, l: 'Kontrol listesi', d: (c.checks || []).length + ' kontrol', soft: true }];
  if (t === 'kalite') return [{ k: 'st', madde: 'gonderme-plan', ok: c.n > 0 && c.lot >= c.n, l: 'Numune planı', d: 'Lot ' + c.lot + ' · numune ' + c.n + ' · Ac ' + c.ac }];
  return [];
}
// 1307 b, 3701: kontrol planı eksikliği her iş türünde görevdir ve gönderimi durdurmaz; gönderen uyarıyı onaylar ve onay yayın geçmişine yazılır.
// Kalite muayenesinde plan ayrıca zorunlu denetim maddesidir (paketDenetimi).
export const KM_BAGSIZ_PLAN_KISA = 'Bağlı değil · numune Kalite Merkezi\'ne açılmaz, gönderirken uyarı onayı istenir';
export const PLAN_YOK_UYARISI = 'Eksik · gönderirken uyarı onayı istenir';
// Planda ölçü var ama hiçbiri Kalite Merkezi balonuna bağlı değil: numune Kalite Merkezi'ne açılmaz; yayınlarken uyarı onayı istenir.
export const kmBagsizUyarisiGerekir = (p: Pick<Pkg, 'plan'>): boolean => kmBagsizPlan(p.plan);
export const planYokUyarisiGerekir = (p: Pick<Pkg, 'plan'>): boolean => p.plan.length === 0;

export function paketDenetimi(p: Pkg, tesis: Plant, etkiler: GondermeEtkileri = {}): Denetim[] {
  return gondermeUygula(p, hamDenetim(p, tesis), etkiler);
}
// Madde satırının "tam mı" sonucu ortak kuraldandır (sunucu yayın kapısıyla aynı); şablonda ya da tür kuralında gerekmeyen madde bugünkü
// gibi isteğe bağlı kalır. Etki okunamazsa kurulum (Uyarır) kullanılır: ekran gevşek kalırsa sunucu durdurur ve iletiyi gösterir.
function gondermeUygula(p: Pkg, v: Denetim[], etkiler: GondermeEtkileri): Denetim[] {
  const durum = gondermeDurumu(p), tur = gondermeIsTuru(p), sablon = gondermeSablonuOku(p);
  return v.map((x) => {
    if (x.madde === undefined) return x;
    if (!gondermeGerekliMi(x.madde, tur, sablon)) return { ...x, soft: true, asilir: false };
    const ok = durum[x.madde] !== false;
    const etki = etkiler[x.madde] ?? GONDERME_KURULUM;
    return { ...x, ok, etki, soft: !ok && etki === 'gec', asilir: !ok && etki === 'sor' };
  });
}
function hamDenetim(p: Pkg, tesis: Plant): Denetim[] {
  const pdf = p.files.find((f) => f.kind === 'pdf'), mdl = p.files.find((f) => f.kind === 'model'), ty = isTuru(p), turlu = ty !== 'cnc';
  const rota = rotaEksigi(p);
  const ek: Denetim[] = [
    { k: 'info', ok: !istasyonsuzMu(p), l: 'İstasyon seçildi', d: istasyonsuzMu(p) ? ISTASYONSUZ_GONDERIM : istasyonBul(tesis, p.machine).name || p.machine },
    ...(rota ? [{ k: 'info', ok: false, l: 'Rotada girdi seçildi', d: rota + ' · Reçete ve Rota\'da tamamlayın' }] : []),
    { k: 'info', madde: 'gonderme-bilgi', ok: !!(p.no && p.part && p.rev && p.op && p.target > 0), l: 'İş emri bilgileri tam', d: 'No, parça adı, revizyon, operasyon ve hedef adet' },
    {
      k: 'docs', madde: 'gonderme-resim', ok: !!p.primary, l: 'Ana teknik resim seçildi',
      d: pdf ? pdf.name : mdl ? mdl.name + ' (modelden resim)' : turlu ? 'İsteğe bağlı · bu iş türünde resim şart değil' : 'PDF veya 3B model ekle', soft: turlu,
    },
    { k: 'docs', ok: !!mdl, l: '3B model eklendi', d: mdl ? mdl.name : 'İsteğe bağlı · STEP önerilir', soft: true },
    {
      k: 'plan', madde: 'gonderme-plan', ok: p.plan.length > 0, l: 'Kontrol planı hazır',
      d: p.plan.length ? p.plan.length + ' nokta · ' + p.plan.filter((b) => b.crit).length + ' kritik'
        : ty === 'kalite' ? 'En az bir kontrol noktası' : PLAN_YOK_UYARISI,
      soft: ty !== 'kalite',
    },
    ...(kmBagsizPlan(p.plan) ? [{ k: 'plan', ok: false, l: 'Kontrol planı Kalite Merkezi\'ne bağlı', d: KM_BAGSIZ_PLAN_KISA, soft: true }] : []),
    { k: 'steps', madde: 'gonderme-adim', ok: p.steps.length > 0, l: 'Operasyon adımları', d: p.steps.length ? p.steps.length + ' adım · ' + p.steps.filter((s) => s.r).length + ' zorunlu' : 'En az bir adım' },
  ];
  return istasyonDenetimi(p).concat(ek);
}

// Durduran eksikler. Hepsi Gerekçeyle geç satırındaysa madde adları döner (sunucu eksikle satırında bu adları ister); biri bile aşılamazsa
// ya da eksik yoksa null.
export const durduranlar = (v: readonly Denetim[]): Denetim[] => v.filter((x) => !x.ok && !x.soft);
const maddeAdlari = (v: readonly Denetim[]): string[] => [...new Set(v.map((x) => (x.madde ? GONDERME_MADDE_ADI[x.madde] : x.l)))];
export function asilacakEksikler(v: readonly Denetim[]): string[] | null {
  const d = durduranlar(v);
  return d.length > 0 && d.every((x) => x.asilir === true) ? maddeAdlari(d) : null;
}
// 4471: Durdurur satırındaki eksik madde adları (Gönderilemez iletisi); madde dışı engel (istasyon, rota) varsa null.
export function durdurulanMaddeler(v: readonly Denetim[]): string[] | null {
  const d = durduranlar(v).filter((x) => !x.asilir);
  return d.length > 0 && d.every((x) => x.madde !== undefined) ? maddeAdlari(d) : null;
}
// 4471: sunucunun Durdurur iletisiyle aynı biçim (arkon gondermeDurdurIletisi).
export const gonderilemezMetni = (adlar: readonly string[]): string => `Gönderilemez, eksik: ${adlar.join(', ')}`;
// 4471: Uyarır satırıyla gidecek eksikler (gönderim penceresinde bilgi; sunucu aynı adları yayın geçmişine yazar).
export const uyarilacakMaddeler = (v: readonly Denetim[]): string[] => maddeAdlari(v.filter((x) => !x.ok && x.soft && x.etki === 'gec'));
// 4471: terminaldeki sürüm Uyarır satırıyla eksik gittiyse (son yayın satırında `uyari`) Takip süzgeci ve rozet; yeni tam sürüm düşürür.
export const uyariylaGonderildi = (p: Pick<Pkg, 'history'> | undefined): boolean => {
  const h = p?.history;
  return !!h && h.length > 0 && (h[h.length - 1]!.uyari?.m.length ?? 0) > 0;
};
// 4212: işin terminaldeki sürümü eksikle gönderildiyse (son yayın satırında `eksikle` var) rozet gösterilir; yeni tam sürüm rozeti kaldırır.
export const eksikleGonderildi = (p: Pick<Pkg, 'history'> | undefined): boolean => {
  const h = p?.history;
  return !!h && h.length > 0 && !!h[h.length - 1]!.eksikle;
};
export const GEREKCE_SINIRI = 500;
export const gerekceGecerli = (g: string): boolean => g.trim() !== '' && g.length <= GEREKCE_SINIRI;

/* ── istasyon panellerinin hesapları ── */
// Toplama: kalem tamam (toplanan >= miktar) ya da eksik bildirildi.
export const kalemBitti = (it: Pick<DepoKalemi, 'id' | 'qty'>, toplanan: Readonly<Record<string, number>>, eksik: Readonly<Record<string, unknown>>): boolean =>
  (toplanan[it.id] || 0) >= it.qty || !!eksik[it.id];
// Okutulan koda uyan kalem: önce tam eşleşme, sonra kodu içeren.
export function kodaUyanKalem<T extends Pick<DepoKalemi, 'code'>>(kalemler: readonly T[], kod: string): T | null {
  const sade = (s: string) => s.toUpperCase().replace(/\s+/g, '');
  const c = sade(kod.trim());
  return kalemler.find((i) => sade(String(i.code)) === c) || kalemler.find((i) => c.indexOf(sade(String(i.code))) >= 0) || null;
}
// Eksik kalemler önce değil sonra; aynı durumda raf sırası.
export const toplamaSirasi = <T extends DepoKalemi>(kalemler: readonly T[], bitti: (it: T) => boolean): T[] =>
  kalemler.slice().sort((a, b) => (Number(bitti(a)) - Number(bitti(b))) || String(a.loc).localeCompare(String(b.loc), 'tr'));
export const torkUygun = (t: Pick<TorkAdimi, 'nm' | 'tol'>, v: number | null | undefined): boolean => v != null && Math.abs(v - t.nm) <= t.tol + 1e-9;
// Boş taraf sınırsızdır (4207 3b).
export const sinirYazisi = (b: Pick<PlanItem, 'min' | 'max'>): string =>
  b.min !== null && b.max !== null ? `${String(b.min)} – ${String(b.max)}` : b.min !== null ? `≥ ${String(b.min)}` : b.max !== null ? `≤ ${String(b.max)}` : '';
export const olcuUygun = (b: Pick<PlanItem, 'min' | 'max'>, v: number): boolean => (b.min === null || v >= b.min - 1e-9) && (b.max === null || v <= b.max + 1e-9);
// Excel'den yapıştırılan toplama satırları: sekme ya da noktalı virgülle kod, ad, miktar, birim, raf.
export function yapistirilanKalemler(metin: string, kimlik: () => string = yeniKimlik): DepoKalemi[] {
  return metin.split(/\r?\n/).map((l) => l.split(/\t|;/).map((s) => s.trim())).filter((r) => r[0])
    .map((r) => ({ id: kimlik(), code: r[0]!, name: r[1] || '', qty: Number(String(r[2] || '1').replace(',', '.')) || 1, unit: r[3] || 'adet', loc: r[4] || '' }));
}
// Ölçüm yöntemi (teknik-resim.ts methOf): satırda yazılı değilse aleti CMM olan ölçü CMM'dir.
export const olcumYontemi = (b: Pick<PlanItem, 'm' | 'tool'>): 'cmm' | 'man' => b.m || (b.tool === 'CMM' ? 'cmm' : 'man');

// Gönderim kartının plan dışı eki, "Operatöre gönder" penceresiyle aynı kuraldan: "yalnız canlı plandaki iş düşer" ayarı kapalıysa
// plan dışı iş de operatöre düşer.
// 3131: beklemedeki emrin paketi yayınlanabilir; operatöre emir devam edince düşer (gönderim kartının eki).
export function beklemeEki(p: Parameters<typeof tmiBekletme>[0]): string {
  return tmiBekletme(p) === null ? '' : ' · emir beklemede: devam ettirilince operatöre düşer';
}
export function planDisiEki(p: PlanliPaket | null | undefined): string {
  const uyari = gonderimUyarisi(p);
  if (uyari === null) return '';
  return uyari.gorunmez ? ' · operatöre plan canlıya alınınca düşer' : ' · plan dışı: operatöre düşer, plansız başlatılabilir';
}

/* ── takip tablosu (3111) ── */
// Emir başına adımlar operasyon sırasıyla. Payda emrin bütün iş emirleridir (hazırlık cevabı); paketi olmayan adım da satırdır.
// Hazırlık okunmamışsa (bitmiş emir, okuma hatası) emir paketlerden kurulur. "Biten" yalnız tamamlanan adımdır.
export type AdimDilimi = 'bitti' | 'calisiyor' | 'durdu' | 'sirada' | 'taslak' | 'yok';
export interface TakipSatiri {
  anahtar: string;
  paket: Pkg | null;
  sonuc: Result | null;
  durum: PaketDurumu;
  opNo: number | null;
  sira: number;
  ad: string;
  bitti: boolean;
}
// bekletme: emir beklemedeyse nedenin adı (3131); paketlerden okunur.
export interface TakipEmri { anahtar: string; no: string; urun: string; rev: string; acil: boolean; termin: string; dilimler: AdimDilimi[]; biten: number; satirlar: TakipSatiri[]; bekletme: string | null }
// 4487: işin durumu tek ve kesindir (bir satır tek çipte sayılır): Hazırlanacak (paket yok ya da hazırlığı okunamadı), Eksik (durduran
// madde eksik; terminalde başlamamış iş dahil), Uyarılı (yalnız uyaran madde eksik), Kalite onayı, Gönderilmeye hazır, Terminalde (yayında ya da üretimde), Biten.
// "Terminale gönderildi" maddesi gönderimin kendisidir: taslak işin durumunu belirlemez. Tümü bitmemiş işlerdir; Plan bağsız ve Uyarıyla gönderildi ek süzgeçtir.
export type IsDurumu = 'hazirlanacak' | 'eksik' | 'uyarili' | 'kalite' | 'hazir' | 'terminalde' | 'biten';
export type TakipSuzgeci = 'tumu' | IsDurumu | 'kmBagsiz' | 'uyariyla';
export const IS_DURUMLARI_SIRASI: readonly IsDurumu[] = ['hazirlanacak', 'eksik', 'uyarili', 'kalite', 'hazir', 'terminalde', 'biten'];
export const IS_DURUMU_ADI: Readonly<Record<IsDurumu, string>> = {
  hazirlanacak: 'Hazırlanacak', eksik: 'Eksik', uyarili: 'Uyarılı', kalite: 'Kalite onayı', hazir: 'Gönderilmeye hazır', terminalde: 'Terminalde', biten: 'Biten',
};
export const TAKIP_SUZGECLERI: readonly (readonly [TakipSuzgeci, string])[] = [
  ['tumu', 'Tümü'], ...IS_DURUMLARI_SIRASI.map((d) => [d, IS_DURUMU_ADI[d]] as const), ['kmBagsiz', 'Plan bağsız'], ['uyariyla', 'Uyarıyla gönderildi'],
];
// Saklı süzgeç (oturum, kayıtlı görünüm) eski adlarla gelebilir: aynı anlamdaki yeni çipe çevrilir.
const ESKI_SUZGEC: Readonly<Record<string, TakipSuzgeci>> = { acik: 'tumu', durur: 'eksik', uyari: 'uyarili', yayinda: 'terminalde', paketsiz: 'hazirlanacak', bitti: 'biten' };
export const takipSuzgeciOku = (d: unknown): TakipSuzgeci => (TAKIP_SUZGECLERI.some(([k]) => k === d) ? d as TakipSuzgeci
  : typeof d === 'string' && Object.hasOwn(ESKI_SUZGEC, d) ? ESKI_SUZGEC[d]! : 'tumu');
// 4471: Uyarıyla gönderildi terminaldeki işin son sürümüdür (Uyarır satırıyla eksik gitti); biten iş düşer.
export const suzgeceUyar = (suz: TakipSuzgeci, d: IsDurumu): boolean => (suz === 'tumu' || suz === 'kmBagsiz' || suz === 'uyariyla' ? d !== 'biten' : d === suz);

export interface IsHali { durum: IsDurumu; aciklama: string | null; hazir: number | null; toplam: number | null }
type IsSatiri = Pick<TakipSatiri, 'sonuc' | 'durum' | 'bitti'> & { paket: (OnayAlanlari & Pick<Pkg, 'dirty'> & Partial<Pick<Pkg, 'from' | 'files' | 'malzemeCizimleri'>>) | null };
interface MaddeHali { madde: string; hal: string; uyarir: boolean }
const DURUM_SIRASI = (a: MaddeHali, b: MaddeHali) => Number(a.uyarir) - Number(b.uyarir);
// Açıklama neden beklediğini tek cümleyle söyler; bilinmeyen neden yazılmaz (null). Hazırlık sayısı gereken maddelerdir: gerekmez,
// muaf ve okunamayan madde paydada yoktur.
export const CIZIMSIZ_GITTI = 'Teknik resim ve 3B model olmadan gitti; Gönder malzemenin çizimini ekler.';
export function isHali(s: IsSatiri, h: readonly MaddeHali[] | null, ad: (madde: string) => string): IsHali {
  const p = s.paket;
  if (s.bitti) return { durum: 'biten', aciklama: null, hazir: null, toplam: null };
  if (!p) return { durum: 'hazirlanacak', aciklama: 'İş paketi açılmadı.', hazir: null, toplam: null };
  const gereken = h ? h.filter((x) => (x.hal === 'tamam' || x.hal === 'eksik') && x.madde !== 'yayin') : null;
  const sayim = gereken ? { hazir: gereken.filter((x) => x.hal === 'tamam').length, toplam: gereken.length } : { hazir: null, toplam: null };
  const eksik = gereken ? gereken.filter((x) => x.hal === 'eksik').sort(DURUM_SIRASI) : [];
  const adlar = eksik.slice(0, 2).map((x) => ad(x.madde)).join(', ') + (eksik.length > 2 ? ` ve ${String(eksik.length - 2)} madde daha` : '');
  const durdurur = eksik.some((x) => !x.uyarir);
  // Terminalde bekleyen ama durduran maddesi eksik iş operatörde başlatılamaz: iş bekleyen yer Eksik'tir. Başlamış işte eksik iş durdurmaz.
  if (s.durum === 'published' && durdurur) return { durum: 'eksik', aciklama: `Eksik: ${adlar}; operatör başlatamaz.`, ...sayim };
  if (s.durum === 'published' || s.durum === 'production') {
    const aciklama = p.dirty ? 'Değişiklik var; terminale gönderilmedi.' : cizimBekliyor(p) ? CIZIMSIZ_GITTI : calisiyorMu(s.sonuc) ? 'Operatör çalışıyor.' : 'Terminalde; operatör başlatmadı.';
    return { durum: 'terminalde', aciklama, ...sayim };
  }
  if (onayBekliyor(p)) return { durum: 'kalite', aciklama: 'Kalite onayı bekliyor; onaylanınca gönderilir.', ...sayim };
  if (!gereken) return { durum: 'hazirlanacak', aciklama: null, ...sayim };
  if (durdurur) return { durum: 'eksik', aciklama: `Eksik: ${adlar}.`, ...sayim };
  if (eksik.length) return { durum: 'uyarili', aciklama: `Uyarı: ${adlar}; iş başlar.`, ...sayim };
  return { durum: 'hazir', aciklama: 'Hazırlık tamam; terminale gönderilebilir.', ...sayim };
}
// Hazırlığı bilmeden (yalnız paket durumundan) iş durumu: taslak iş hazırlığı okunana dek Hazırlanacak sayılır.
export const paketIsDurumu = (s: IsSatiri): IsDurumu => isHali(s, null, String).durum;

function dilim(durum: PaketDurumu, r: Pick<Result, 'state'> | null): AdimDilimi {
  if (durum === 'done') return 'bitti';
  if (r && (r.state === 'paused' || r.state === 'stopped')) return 'durdu';
  if (durum === 'production') return 'calisiyor';
  return durum === 'published' ? 'sirada' : 'taslak';
}
interface HazirlikAdimlari { isEmirleri: readonly { isEmriId: number; opNo: number; ad: string; bitti: boolean }[] }

export function takipEmirleri(
  gruplar: readonly { anahtar: string; baslik: string; alt: string; paketler: readonly Pkg[] }[], sonuclar: Readonly<Record<string, Result>>,
  hazirlik: ReadonlyMap<number, HazirlikAdimlari>, suz: TakipSuzgeci,
  // ek: paketli satırın ek koşulu (Durur, Uyarılı, eksik madde). Verilirse paketsiz adımlar bağlam olarak gösterilmez.
  // emirGrubu: gruplar iş emriyse emrin paketsiz adımları hazırlık cevabından eklenir; istasyon, makine ya da parça grubunda eklenmez.
  ek: ((s: TakipSatiri) => boolean) | null = null, emirGrubu = true,
  // İşin durumu (hazırlık okunmuşsa ondan); verilmezse yalnız paket durumundan.
  durumu: (s: TakipSatiri) => IsDurumu = paketIsDurumu,
): TakipEmri[] {
  const l: TakipEmri[] = [];
  for (const g of gruplar) {
    const ilk = g.paketler[0];
    if (!ilk) continue;
    const emirId = ilk.tmi && Number.isSafeInteger(ilk.tmi.emirId) ? ilk.tmi.emirId : null;
    const adimlar = !emirGrubu || emirId === null ? undefined : hazirlik.get(emirId)?.isEmirleri;
    const paketSatiri = (p: Pkg, sira: number): TakipSatiri => {
      const r = sonuclar[p.id] ?? null;
      const durum = paketKartDurumu(p, r);
      return { anahtar: p.id, paket: p, sonuc: r, durum, opNo: p.tmi?.opNo ?? null, sira, ad: p.op, bitti: durum === 'done' };
    };
    let satirlar: TakipSatiri[];
    if (adimlar && adimlar.length) {
      const kullanilan = new Set<string>();
      satirlar = [...adimlar].sort((a, b) => a.opNo - b.opNo).flatMap((a, i): TakipSatiri[] => {
        const ps = g.paketler.filter((p) => p.tmi?.isEmriId === a.isEmriId);
        ps.forEach((p) => kullanilan.add(p.id));
        if (!ps.length) return [{ anahtar: 'ie-' + String(a.isEmriId), paket: null, sonuc: null, durum: a.bitti ? 'done' : 'draft', opNo: a.opNo, sira: i + 1, ad: a.ad, bitti: a.bitti }];
        return ps.map((p) => { const s = paketSatiri(p, i + 1); return a.bitti ? { ...s, bitti: true } : s; });
      });
      // Hazırlık cevabında olmayan paket (kol adımı, eski bağ) kaybolmasın: sona eklenir.
      for (const p of g.paketler) if (!kullanilan.has(p.id)) satirlar.push(paketSatiri(p, satirlar.length + 1));
    } else {
      satirlar = g.paketler.map((p, i) => paketSatiri(p, i + 1));
    }
    const dilimler = satirlar.map((s) => (s.bitti ? 'bitti' : s.paket ? dilim(s.durum, s.sonuc) : 'yok'));
    // Paketsiz adım emrin bağlamıdır: Tümü'nde ve Hazırlanacak'ta görünür; yalnız paketsiz kalan emir Hazırlanacak dışında listelenmez.
    const bekletme = g.paketler.map((p) => tmiBekletme(p)).find((b) => b !== null) ?? null;
    const satir = satirlar.filter((s) => suzgeceUyar(suz, durumu(s)) && (s.paket ? ek === null || ek(s) : ek === null));
    if (suz === 'hazirlanacak' ? satir.length === 0 : !satir.some((s) => s.paket)) continue;
    l.push({
      anahtar: g.anahtar, no: emirGrubu ? ilk.no : g.baslik, urun: emirGrubu ? [ilk.part || 'Adsız parça', ilk.partNo].filter(Boolean).join(' · ') : g.alt,
      rev: emirGrubu ? ilk.rev : '', acil: g.paketler.some((p) => p.priority === 'urgent'), termin: emirGrubu ? ilk.due : '',
      dilimler, biten: dilimler.filter((d) => d === 'bitti').length, satirlar: satir, bekletme,
    });
  }
  return l;
}
// Geri çekmek bugünkü "Operatörden geri çek"tir: paket taslağa döner, kayıt ve operatör sonucu (sayım, ölçüm) durur.
export const geriCekilebilir = (p: Pick<Pkg, 'status'>): boolean => p.status !== 'draft';
// Başlamış iş: operatör başlatmış, bitirmemiş (ayar dahil). Pencere bunu ayrıca söyler.
export const calisiyorMu = (r: Pick<Result, 'state'> | null | undefined): boolean => !!r && r.state !== 'queued' && r.state !== 'done';
// Toplu geri çekme yalnız yayındaki ve başlamamış işte: başlamış iş fark edilmeden operatörün elinden alınmasın, tek tek çekilir.
export const topluGeriCekilebilir = (p: Pick<Pkg, 'status'>, r: Pick<Result, 'state'> | null | undefined): boolean => p.status === 'published' && !calisiyorMu(r) && r?.state !== 'done';
// 4214 ortak çizim: başka paketin yayınında hazırlanmış kayıt yeniden işlenmeden kullanılır; ana modelin resmi (D) gerekiyorsa resimsiz
// kayıt (o pakette model ikincildi) kullanılmaz. Anahtar yalnız dosya ve ayardan türer; işleyici (modelIsle, pdfHazirla) çıktısı değişince
// bu sürüm artırılır ki eski işleyicinin kaydı aynı dosya için yeniden kullanılmasın (Risk 4214-oc 1).
export const HAZIR_ISLEYICI_SURUMU = 1;
// Sunucu ucu tek çağrıda en çok bu kadar anahtar alır (paylasilan/sozlesme/arkon.ts AZAMI_HAZIR_ANAHTARI; istemci zod'suz ithal edemez).
export const HAZIR_ANAHTAR_PARCASI = 20;
const nesneMi = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
export const isleyiciDamgala = (kayit: unknown): unknown => (nesneMi(kayit) ? { ...kayit, iv: HAZIR_ISLEYICI_SURUMU } : kayit);
export const ortakKaydiKullanilir = (kayit: unknown, resimGerekli: boolean): boolean =>
  nesneMi(kayit) && kayit['iv'] === HAZIR_ISLEYICI_SURUMU && (!resimGerekli || kayit['D'] != null);
