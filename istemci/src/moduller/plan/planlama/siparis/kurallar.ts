import { disKontrolIsi } from '../maliyet/kurallar.ts';
import type { ExtraAlanlar, Fasoncu, PlanVerisi, PlanlamaCalismasi, RotaAdimi, Siparis } from '../tipler.ts';
import { adimAdi, fasonAdimGunu, guncelGecikme, planDisi, siparisRotasi, sureAdedi } from '../tipler.ts';

// Saf hesaplar (205 a): Satış siparişleri, Malzeme ve fason, değerlendirme kartları ve Fason süreleri ekranlarının kayıtlı plandan ve çalışmanın verisinden çıkan değerleri.
// Kaynak bugünkü çerçevedir: zv-termin, zw-denge, zz25-sade-takvim, zz29-gorsel, zz30-isi, zr-agirlik ve motor/durum.betik, engine.betik
// (zaman). Plan motorunu yeniden koşturan hesaplar (plan seçenekleri) burada yoktur (357 b). Satın alma listesi motor istemez; Malzeme satın
// alma planının (P4) hesabı kullanılır (518 a). Sipariş maliyeti motor istemez; Maliyetler (P3) hesabı kullanılır (486/1 a).

// ---- kayıtlı plan (c-masa.betik planKaydi) ----
export interface PlanIsi { id: string; job: string; m: string; S: number; C: number; su?: number; run?: number; fas?: number; done?: number }
export interface PlanSiparisSonucu { C: number | null; T: number | null }
export interface PlanUyarisi { t?: string; j?: string; gelis?: number; kod?: string; txt?: string }
export interface KayitliPlan { ops: Record<string, PlanIsi>; J: Record<string, PlanSiparisSonucu>; warn: PlanUyarisi[] }

const nesne = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sonlu = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// Çalışmanın planı; işi ya da sipariş sonucu okunamayan plan yok sayılır (çözülmüş plan bu iki alanı hep taşır).
export function kayitliPlan(c: PlanlamaCalismasi | null): KayitliPlan | null {
  const p = c?.plan;
  if (!p || !nesne(p.ops) || !nesne(p.J)) return null;
  const ops: Record<string, PlanIsi> = {};
  for (const [id, r] of Object.entries(p.ops)) {
    if (nesne(r) && typeof r.job === 'string' && typeof r.m === 'string' && sonlu(r.S) && sonlu(r.C)) ops[id] = { ...(r as unknown as PlanIsi), id };
  }
  const J: Record<string, PlanSiparisSonucu> = {}, termin = new Map(c.D.siparisler.map((s) => [s.id, saatOku(c.D, s.termin)]));
  for (const [id, x] of Object.entries(p.J)) if (nesne(x)) J[id] = { C: sonlu(x.C) ? x.C : null, T: guncelGecikme(termin.get(id) ?? null, sonlu(x.C) ? x.C : null, sonlu(x.T) ? x.T : null) };
  const warn = Array.isArray(p.warn) ? (p.warn.filter(nesne) as PlanUyarisi[]) : [];
  return { ops, J, warn };
}

// ---- zaman (engine.betik): saat ekseni planın başlangıç günü 00:00'dan saattir ----
const GUN_AD = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const iki = (n: number) => String(n).padStart(2, '0');

export function baslangicMs(D: PlanVerisi): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof D.meta?.baslangic === 'string' ? D.meta.baslangic : '');
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) : null;
}

export function saatOku(D: PlanVerisi, s: unknown): number | null {
  if (s == null || s === '') return null;
  if (sonlu(s)) return s;
  const b = baslangicMs(D);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(String(s).trim());
  if (!m || b === null) return null;
  return (Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, m[4] ? +m[4] : 0, m[5] ? +m[5] : 0) - b) / 3600000;
}

// 'GG.AA Gün SS:DD'
export function saatYaz(D: PlanVerisi, t: number | null | undefined): string {
  const b = baslangicMs(D);
  if (t == null || !Number.isFinite(t) || b === null) return '—';
  const d = new Date(b + t * 3600000);
  return `${iki(d.getUTCDate())}.${iki(d.getUTCMonth() + 1)} ${GUN_AD[(d.getUTCDay() + 6) % 7]!} ${iki(d.getUTCHours())}:${iki(d.getUTCMinutes())}`;
}

// 'GG.AA Gün' (zz25-sade-takvim stkGun)
export const gunYaz = (D: PlanVerisi, t: number | null | undefined): string => (t == null || !Number.isFinite(t) ? '—' : saatYaz(D, t).slice(0, 9));

// Duvar saati 'GGGG-AA-GG SS:DD' (durum.betik tmTarihYaz)
export function duvarSaati(D: PlanVerisi, t: number): string | null {
  const b = baslangicMs(D);
  return b === null ? null : new Date(b + t * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}

// Tarih girdisinin değeri 'GGGG-AA-GG' (zt-malzeme-plan mpTarihGir)
export function tarihGirdisi(D: PlanVerisi, t: number | null | undefined): string {
  const b = baslangicMs(D);
  return t == null || !Number.isFinite(t) || b === null ? '' : new Date(b + t * 3600000).toISOString().slice(0, 10);
}

// Sayfanın şimdisi (girdi.betik stKur now: 7, simdiUygula): çalışmanın kaydettiği şimdi varsa o (741 a: 07:00'den önce de olur).
export function simdi(c: PlanlamaCalismasi): number {
  const s = c.simdi;
  return sonlu(s) && s >= 0 ? s : 7;
}

// ---- sayı (00-baslangic.betik sayi, saat; zr-agirlik agTL) ----
const BICIM = new Map<number, Intl.NumberFormat>();
export function sayi(x: number | null | undefined, k = 1): string {
  if (x == null || !Number.isFinite(x)) return '—';
  let b = BICIM.get(k);
  if (!b) { b = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: k, minimumFractionDigits: 0 }); BICIM.set(k, b); }
  return b.format(x);
}
export const saat = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? '—' : `${sayi(x, 1)} sa`);
export const tl = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? '—' : `${sayi(Math.round(x), 0)} TL`);

// ---- ısı haritası hücresi (zz30-isi) ----
export type Kademe = 0 | 1 | 2 | 3 | 4;
export interface IsiHucresi { kd?: Kademe | null; sm?: 'clock' | 'check' | 'alert' | 'box' | 'truck'; v?: string; iyi?: boolean; is?: boolean; bayrak?: boolean; tahmin?: string; etiket?: string; kapali?: boolean }
export interface IsiSutunu { k: string; ad: string; alt?: string; uzun?: string; bugun?: boolean }
export type IsiTonu = 'hata' | 'uyari' | 'tamam' | '';
export interface IsiSatiri { k: string; ad: string; alt: string; simge: 'flag' | 'box' | 'truck'; ton: IsiTonu; gizli: boolean; h: Record<string, IsiHucresi> }

// Bekleme ya da gecikme saatinden kademe: sekiz saatlik bir vardiya, bir gün, üç gün.
export const kademe = (h: number | null): Kademe | null => (h == null ? null : h <= 0.05 ? 0 : h < 8 ? 1 : h < 24 ? 2 : h < 72 ? 3 : 4);
export const kisaSure = (h: number | null): string => (h == null ? '' : h < 48 ? `${Math.round(h)} sa` : `${Math.round(h / 24)} gün`);
const gunNo = (t: number) => Math.floor(t / 24);

// Hücre birleştirme: sonraki işaret öncekinin kademesini düşürmez, etiketler eklenir.
export function hucreKoy(h: Record<string, IsiHucresi>, k: string, o: IsiHucresi): void {
  const c = (h[k] ??= {});
  for (const [a, v] of Object.entries(o) as [keyof IsiHucresi, unknown][]) {
    if (v === undefined) continue;
    if (a === 'kd' && c.kd != null && v != null && c.kd > (v as number)) continue;
    if (a === 'etiket' && c.etiket) { c.etiket += `, ${String(v)}`; continue; }
    (c as Record<string, unknown>)[a] = v;
  }
}

export function gunSutunlari(D: PlanVerisi, now: number, n: number) {
  const g0 = gunNo(now);
  const l: IsiSutunu[] = [];
  for (let g = g0; g < g0 + n; g++) { const s = saatYaz(D, g * 24); l.push({ k: `g${g}`, ad: s.slice(0, 5), alt: s.slice(6, 9), bugun: g === g0 }); }
  return { g0, n, l, kis: (g: number) => Math.min(Math.max(g, g0), g0 + n - 1), ic: (g: number) => g >= g0 && g < g0 + n };
}

// ---- siparişler ----
export const plandaki = (D: PlanVerisi): Siparis[] => D.siparisler.filter((s) => !planDisi(s));
export const urunAdi = (D: PlanVerisi, id: string): string => D.urunler.find((u) => u.id === id)?.ad ?? (id || '—');

// Planın geç bitirdiği siparişler, en çok geciken başta (zz24-sade sdGecikenler).
export function gecikenler(D: PlanVerisi, p: KayitliPlan | null) {
  if (!p) return [];
  return plandaki(D).filter((s) => p.J[s.id] && (p.J[s.id]!.T == null || p.J[s.id]!.T! > 0.01))
    .map((s) => ({ s, T: p.J[s.id]!.T, C: p.J[s.id]!.C }))
    .sort((a, b) => (b.T ?? 1e9) - (a.T ?? 1e9));
}

export interface SiparisSatiri extends IsiSatiri { s: Siparis; T: number | null; C: number | null; due: number | null }

// ---- malzeme ve fason terminleri (durum.betik TM0, tmAyar, tmKat; zv-termin tmSureFas, tmFason, tmFasonDurum) ----
export interface TerminAyari { katMal: number; katFas: number; ekMal: number; ekFas: number; esik: number }
export const TM0: TerminAyari = { katMal: 1, katFas: 1, ekMal: 0, ekFas: 0, esik: 7 };
export const terminAyari = (D: PlanVerisi): TerminAyari => ({ ...TM0, ...(nesne(D.terminAyar) ? (D.terminAyar as Partial<TerminAyari>) : {}) });
export const katsayi = (x: ExtraAlanlar | undefined, k: string, genel: number): number => (x && x[k] != null && Number.isFinite(+(x[k] as number)) ? +(x[k] as number) : genel);

// Ayar alanlarının sınırı (zv-termin sTerminler al): en az, en çok, adım. 554 a: malzemede katsayı yoktur, ayar yalnız fasonundur.
export type FasonTerminAyari = Pick<TerminAyari, 'katFas' | 'ekFas' | 'esik'>;
export const KAT_SINIRI = { terminKat: { min: 0.1, max: 10 }, terminEk: { min: 0, max: 100 } } as const;
export const AYAR_SINIRI: Record<keyof FasonTerminAyari, { ad: string; min: number; max: number; adim: number }> = {
  katFas: { ad: 'Fason katsayısı ×', min: 0.1, max: 10, adim: 0.1 },
  ekFas: { ad: 'Fason ek gün / 100 adet', min: 0, max: 100, adim: 0.1 },
  esik: { ad: 'Fason termini zorunlu (gün önce)', min: 1, max: 60, adim: 1 },
};

// Girilen değer sınırdaysa sayı; boş ve sınır dışı null.
export function sinirliSayi(deger: string, min: number, max: number): number | null {
  if (deger.trim() === '') return null;
  const x = Number(deger);
  return Number.isFinite(x) && x >= min && x <= max ? x : null;
}

// 4381 a: taban gün adımındır (fasonAdimGunu); katsayı ve ek gün firmanın kendisi, yoksa genel (kancalar.betik tmSureFas).
export const fasonSuresi = (f: Fasoncu | undefined, gun: number, adet: number, A: TerminAyari): number =>
  (gun * (f && f.terminKat != null ? +(f.terminKat as number) : A.katFas) + (f && f.terminEk != null ? +(f.terminEk as number) : A.ekFas) * adet / 100) * 24;

export interface FasonSatiri {
  id: string; r: PlanIsi; s: Siparis; f: Fasoncu | undefined; adet: number;
  ger: number | null; enGec: number | null; T: number | null; ref: number | null; tahmini: number; yakin: boolean;
}

// Plandaki her fason çıkışı: gerekli dönüş (ardıl adımın başlangıcı, ardılı yoksa termin) ve siparişi geciktirmeden en geç dönüş (zv-termin tmFason).
// Ardıl adım rotadaki bağdan bulunur (engine.betik compile: pr = o.bag).
export function fasonSatirlari(c: PlanlamaCalismasi, p: KayitliPlan): FasonSatiri[] {
  const D = c.D; const now = simdi(c); const A = terminAyari(D);
  const k = nesne(D.fasonTermin) ? D.fasonTermin : {}; const ref = nesne(D.fasonRef) ? D.fasonRef : {};
  const opAdet = nesne(D.opAdet) ? D.opAdet : {};
  const out: FasonSatiri[] = [];
  for (const [id, r] of Object.entries(p.ops)) {
    // 4362: dış kontrol fason gibi gün beklemesidir ama fasona gitmez: dönüş tarihi sorulmaz.
    if (!r.fas || r.done || disKontrolIsi(D, r)) continue;
    const s = D.siparisler.find((x) => x.id === r.job); const u = s && D.urunler.find((x) => x.id === s.urun);
    const adim = id.slice(r.job.length + 1);
    if (!s || !u || !(u.rota ?? []).some((o) => o.k === adim)) continue;
    const ardillar = new Set((u.rota ?? []).filter((o) => (o.bag ?? []).some((b) => b[0] === adim)).map((o) => `${r.job}.${o.k}`));
    let ger: number | null = null;
    for (const x of Object.values(p.ops)) if (x.job === r.job && ardillar.has(x.id)) ger = ger == null ? x.S : Math.min(ger, x.S);
    const due = saatOku(D, s.termin);
    if (ger == null) ger = due;
    // Termini olmayan işte gecikecek sipariş yoktur: en geç dönüş boş kalır, geç dönüş yalnız plandan geçtir.
    const C = p.J[r.job]?.C ?? null; const bol = due != null && C != null ? Math.max(0, due - C) : 0;
    const f = (D.fasoncular ?? []).find((x) => x.id === r.m.slice(1));
    const adet = opAdet[id] != null && Number.isFinite(+(opAdet[id] as number)) ? +(opAdet[id] as number) : s.adet;
    out.push({
      id, r, s, f, adet, ger, enGec: ger == null || due == null ? null : ger + bol, T: k[id] ? saatOku(D, k[id]) : null, ref: saatOku(D, ref[id]),
      tahmini: r.S + fasonSuresi(f, fasonAdimGunu(siparisRotasi(s, u).find((o) => o.k === adim)?.fasonGun, f, c.w.fasonGun), adet, A), yakin: r.S <= now + A.esik * 24,
    });
  }
  return out.sort((a, b) => a.r.S - b.r.S);
}

export type DurumTonu = 'hata' | 'uyari' | 'tamam';
export function fasonDurumu(x: FasonSatiri): [string, DurumTonu] {
  const don = x.T ?? x.r.C;
  if (x.T == null) return x.yakin ? ['Termin yok, bir hafta içinde çıkıyor', 'hata'] : ['Termin bekleniyor', 'uyari'];
  if (x.enGec != null && don > x.enGec + 1e-6) return ['Siparişi geciktirir', 'hata'];
  if (x.ger != null && don > x.ger + 1e-6) return ['Plandan geç', 'uyari'];
  if (x.ref != null && x.T > x.ref + 1e-6) return ['Referanstan geç, plan güncellenmeli', 'uyari'];
  return ['Karşılıyor', 'tamam'];
}

// Fason dönüş termini yazımı (zv-termin tm-fason): tarih 16:00 olarak girer; ilk girişte planın dönüşü referans olarak saklanır.
export function fasonTerminiYaz(t: PlanlamaCalismasi, id: string, tarih: string): void {
  const k = { ...(nesne(t.D.fasonTermin) ? t.D.fasonTermin : {}) } as Record<string, unknown>;
  if (tarih) k[id] = `${tarih} 16:00`; else delete k[id];
  (t.D as Record<string, unknown>).fasonTermin = k;
  const p = kayitliPlan(t); const r = p?.ops[id];
  const ref = nesne(t.D.fasonRef) ? t.D.fasonRef : {};
  if (tarih && r && !ref[id]) {
    const y = duvarSaati(t.D, r.C);
    if (y !== null) (t.D as Record<string, unknown>).fasonRef = { ...ref, [id]: y };
  }
}

// ---- termin ve kâr dengesi (durum.betik pdDenge, pdKat, karar1650Goc; zw-denge pdAd, pdKatYaz) ----
// Kayıtta denge yoksa 50'dir; 1650 kararları taşınmamış çalışmada sayfa açılışta 25 yazardı (karar1650Goc), ekran o değeri gösterir.
export function planDengesi(c: PlanlamaCalismasi): number {
  const v = c.D.planDenge;
  if (v == null) return c.karar1650 ? 50 : 25;
  return Number.isFinite(+(v as number)) ? Math.max(0, Math.min(100, +(v as number))) : 50;
}
export const dengeKatsayisi = (d: number): number => (d <= 50 ? 100 ** ((50 - d) / 50) : 10 ** ((50 - d) / 50));
export const dengeAdi = (d: number): string => (d <= 10 ? 'Termin önce' : d < 40 ? 'Termine yakın' : d <= 60 ? 'Dengeli' : d < 90 ? 'Kâra yakın' : 'Kâr önce');
export const dengeKatYazi = (d: number): string => `×${sayi(dengeKatsayisi(d), dengeKatsayisi(d) >= 10 ? 0 : 2)}`;

// ---- parti bölme (zz10 ebAdaylar, t-tekyer basladiMi) ----
// Bölünebilecek iş emirleri: planda, havuzda değil, en az iki adet, başlamamış; en çok geciken başta.
export function partiAdaylari(D: PlanVerisi, p: KayitliPlan): Siparis[] {
  const isler = Object.values(p.ops);
  const basladi = (j: string) => isler.some((r) => r.job === j && (Boolean(r.done) || Boolean((r as unknown as Record<string, unknown>).act)));
  return D.siparisler.filter((s) => !planDisi(s) && s.adet >= 2 && isler.some((r) => r.job === s.id) && !basladi(s.id))
    .sort((a, b) => (p.J[b.id]?.T ?? 0) - (p.J[a.id]?.T ?? 0) || a.id.localeCompare(b.id, 'tr'));
}
export const PARTI_EN_COK = 20;
// Parti bölme ölçümünün ilk partide bıraktıkları (motor degerlendir.js partiBol): kişinin elle bölmesi (çalışmanın elleBol'u: işlem ->
// paylar; en az iki pay bölmedir), adıma bildirilen ek süre (w.adimEk) ve adımın adedindeki fazlalık (opAdet emrin adedinden büyükse:
// üst emir o adımı ayrılan partinin adediyle birlikte işler). Öteki partiler bunları taşımaz; kart kişiye bölünce ne olacağını bununla
// söyler. Adım başına tek kayıt, rotadaki sırayla.
export interface IlkPartideKalan { k: string; ad: string; tezgahlar: string[]; ekSaat: number | null; fazla: number | null; eksik: number | null }
export function ilkPartideKalanlar(c: PlanlamaCalismasi, jid: string, ilkAdet: number): IlkPartideKalan[] {
  const s = c.D.siparisler.find((x) => x.id === jid);
  if (!s) return [];
  const elle = (c as unknown as { elleBol?: unknown }).elleBol, ek = (c.w as Record<string, unknown>)['adimEk'], opAdet = c.D.opAdet;
  const rota = c.D.urunler.find((u) => u.id === s.urun)?.rota ?? [];
  return rota.flatMap((a, i): IlkPartideKalan[] => {
    const id = `${jid}.${a.k}`;
    const p = nesne(elle) ? elle[id] : null, e = nesne(ek) ? ek[id] : null, n = nesne(opAdet) ? opAdet[id] : null;
    const tezgahlar = Array.isArray(p) && p.length >= 2 ? (p as unknown[]).map((x) => (nesne(x) && typeof x.m === 'string' ? x.m : '')).filter((m) => m !== '') : [];
    const ekSaat = nesne(e) && sonlu(e.ekSaat) && e.ekSaat > 0 ? e.ekSaat : null;
    const fark = n != null && Number.isFinite(+(n as number)) ? +(n as number) - s.adet : 0;
    const fazla = fark > 0 ? fark : null;
    // Eksik, ilk partiye en az bir adet bırakıyorsa düşülür; bırakmıyorsa motor farkı taşımaz, partiler kendi adediyle dizilir (partiBol).
    const eksik = fark < 0 && ilkAdet + fark >= 1 ? -fark : null;
    return tezgahlar.length >= 2 || ekSaat !== null || fazla !== null || eksik !== null ? [{ k: a.k, ad: adimAdi(rota, i), tezgahlar: tezgahlar.length >= 2 ? tezgahlar : [], ekSaat, fazla, eksik }] : [];
  });
}
// 3520: "Partiyi böl" ölçümünün plana göre süren adımı nasıl aldığı (motor partiBol, ölçüm planının partiBilgi alanı). erken: ilk partinin
// payı ölçüm anından önce biterdi, kaydı olmadığı için şimdiden sonraya dizildi (bölme olduğundan geç görünür); yenilendi: ilk parti
// adımı aynı saatte sürdürür, süresi kendi adedinden yenilendi.
export interface PartiBilgisi { id: string; k: string; tur: 'erken' | 'yenilendi'; adet: number }
export function partiBilgileri(plan: unknown): PartiBilgisi[] {
  const l = nesne(plan) && Array.isArray(plan.partiBilgi) ? (plan.partiBilgi as unknown[]) : [];
  return l.flatMap((x): PartiBilgisi[] => (nesne(x) && typeof x.id === 'string' && typeof x.k === 'string' && (x.tur === 'erken' || x.tur === 'yenilendi') && sonlu(x.adet)
    ? [{ id: x.id, k: x.k, tur: x.tur, adet: x.adet }] : []));
}
export function partiBilgiYazisi(x: PartiBilgisi, ad: string): string {
  return x.tur === 'erken'
    ? `${ad} adımı: kaydı girilmediği için şimdiden sonra başlıyor sayıldı; bu yüzden gecikme gerçekte olandan fazla görünüyor olabilir. Başlangıç kaydı girilirse bölme daha erken biter.`
    : `${ad} adımı: 1. parti tezgâhtaki adımı sürdürür; süre yeni adede (${sayi(x.adet, 2)} adet) göre yenilendi.`;
}

// "Torna adımı: elle bölme (M1, M2), ek süre (9 sa) ve 3 adet fazlalık 1. partide kalır; öteki partilerin tezgâhını plan seçer."
// Yalnız var olan parçalar yazılır; tezgâh cümlesi yalnız elle bölme varken. Adımın adedi emrinkinden azsa (önceki adımın hurdası düşülmüş)
// fazlalık yerine eksik yazılır: "... 2 adet eksik (önceki adımın hurdası) 1. partiden düşülür".
export function ilkPartiYazisi(x: IlkPartideKalan): string {
  const l = [
    ...(x.tezgahlar.length ? [`elle bölme (${x.tezgahlar.join(', ')})`] : []),
    ...(x.ekSaat !== null ? [`ek süre (${sayi(x.ekSaat, 2)} sa)`] : []),
    ...(x.fazla !== null ? [`${sayi(x.fazla, 2)} adet fazlalık`] : []),
  ];
  const cumleler = [
    ...(l.length ? [`${l.length > 1 ? `${l.slice(0, -1).join(', ')} ve ${l.at(-1) ?? ''}` : l[0] ?? ''} 1. partide kalır`] : []),
    ...(x.eksik !== null ? [`${sayi(x.eksik, 2)} adet eksik (önceki adımın hurdası) 1. partiden düşülür`] : []),
    ...(x.tezgahlar.length ? ['öteki partilerin tezgâhını plan seçer'] : []),
  ];
  return `${x.ad} adımı: ${cumleler.join('; ')}.`;
}

// ---- örtüşme (zz16-ortusme orAdaylar, ze-rota rtTur, engine isAgirligi) ----
// Adımın önceki adıma bağ türü: ilk adım ve "bitince" bağı b, örtüşen o, bağsız x.
export function bagTuru(r: readonly RotaAdimi[], i: number): string {
  const o = r[i]; if (!o || i === 0) return 'b';
  if (typeof o.gecis === 'string' && o.gecis) return o.gecis;
  if (!(o.bag ?? []).length) return 'x';
  return (o.bag ?? []).some((b) => b[1] === 'o') ? 'o' : 'b';
}

// Darboğaz adımı (zz4-oto-bolme darbogazAdimi): işin plandaki adımlarından, hazır olduğu andan başlamasına en uzun bekleyen. Hazır olma, adım
// tezgâh, kişi, yetkinlik, ayarcı ya da aparat beklediyse önceki adımların (rota bağı) en geç bitişidir; değilse planlanan başlangıç.
// Seçenek tezgâhlar adımın rotadaki öteki tezgâhlarıdır, iş süresi kısa olan önce (motor derlemesi gibi adet × çevrim / verim + ayar).
const BEKLEME_NEDENI = new Set(['tezgah', 'kisi', 'personel', 'yetkin', 'ayarci', 'aparat']);
export interface Darbogaz { k: string; m: string; alt: string[] }
export function darbogaz(D: PlanVerisi, p: KayitliPlan, jid: string, simdiSaat: number): Darbogaz | null {
  const s = D.siparisler.find((x) => x.id === jid); const u = s && D.urunler.find((x) => x.id === s.urun);
  if (!s || !u) return null;
  let en: { o: RotaAdimi; r: PlanIsi } | null = null; let enW = -1;
  for (const o of siparisRotasi(s, u)) {
    const r = p.ops[`${jid}.${o.k}`] as (PlanIsi & { act?: unknown; why?: { t?: string } | null }) | undefined;
    if (!r || r.fas || r.done || r.act) continue;
    let hazir = r.S;
    if (r.why?.t && BEKLEME_NEDENI.has(r.why.t)) {
      const once = (o.bag ?? []).map((b) => p.ops[`${jid}.${String(b[0])}`]?.C).filter(sonlu);
      hazir = once.length ? Math.max(...once) : simdiSaat;
    }
    const w = r.S - hazir + (r.run ?? 0) * 0.01;
    if (w > enW) { enW = w; en = { o, r }; }
  }
  if (!en) return null;
  const verim = (m: string) => { const t = D.tezgahlar.find((x) => x.id === m); return t && sonlu(t.verim) && t.verim > 0 ? t.verim : 1; };
  const m = en.r.m;
  const alt = (en.o.fason ? [] : en.o.tezgahlar ?? [])
    .filter((t) => t.id !== m && D.tezgahlar.some((x) => x.id === t.id))
    .map((t) => ({ id: t.id, sure: (sureAdedi(en.o.cevrimde, s.adet) * (+(t.cevrim ?? 0) || 0)) / 60 / verim(t.id) + (+(t.ayar ?? 0) || 0) / 60 }))
    .sort((a, b) => a.sure - b.sure).map((t) => t.id);
  return { k: en.o.k, m, alt };
}

// En küçük parti ve kasa (zz14-qmin-kasa): bölünen adımda en küçük parti, adımın elle girilen en küçüğü ile "çalışma süresi ayarın en az iki
// katı" kuralının büyüğü (adımın tezgâhlarının en büyüğü). Kasa adımın, yoksa ürünün, yoksa 1. Bölünen adım darboğaz, yoksa ilk adım.
export interface PartiKurali { k: string | null; qmin: number; kasa: number }
export function partiKurali(D: PlanVerisi, jid: string, dar: Darbogaz | null): PartiKurali {
  const s = D.siparisler.find((x) => x.id === jid); const u = s && D.urunler.find((x) => x.id === s.urun);
  const rota = siparisRotasi(s, u), o = rota.find((x) => x.k === dar?.k) ?? rota[0];
  if (!o) return { k: null, qmin: 1, kasa: 1 };
  let oran = 1;
  if (!o.fason) for (const t of o.tezgahlar ?? []) { const c = +(t.cevrim ?? 0), a = +(t.ayar ?? 0); if (c > 0 && a > 0) oran = Math.max(oran, Math.ceil((2 * a) / c)); }
  const kasa = Math.max(1, Math.round(+(o.kasa as number) || +(u?.kasa as number) || 1));
  return { k: o.k, qmin: Math.max(+(o.minParti ?? 0) || 1, oran), kasa };
}

// Eşit partileri kasaya yuvarlar, son partiyi en küçüğe tamamlar (önceki partilerden sondan başa birer kasa); olmuyorsa null (pqYuvarla).
export function kasayaBol(adetler: readonly number[], kasa: number, qmin: number): number[] | null {
  const n = adetler.length; if (n < 2) return adetler.slice();
  const top = adetler.reduce((a, x) => a + x, 0);
  const on = adetler.slice(0, -1).map((x) => (kasa > 1 ? Math.max(kasa, Math.round(x / kasa) * kasa) : Math.max(1, Math.round(x))));
  let son = top - on.reduce((a, x) => a + x, 0);
  const alt = Math.max(qmin, kasa);
  for (let tur = 0; son < qmin && tur < 1000; tur++) {
    let oldu = false;
    for (let i = on.length - 1; i >= 0 && son < qmin; i--) if (on[i]! - kasa >= alt) { on[i] = on[i]! - kasa; son += kasa; oldu = true; }
    if (!oldu) break;
  }
  const l = [...on, son];
  return l.every((x) => x >= qmin && x >= 1) && son >= 1 ? l : null;
}

// Kurala uymayan ilk parti (pqDenetle): en küçük partiden az ya da son parti dışında kasanın katı değil.
export function partiKuraliDenetle(adetler: readonly number[], kasa: number, qmin: number): string | null {
  for (let i = 0; i < adetler.length; i++) {
    const x = adetler[i]!;
    if (x < qmin) return `${String(i + 1)}. parti ${String(x)} adet; bu adımda en küçük parti ${String(qmin)}.`;
    if (kasa > 1 && i < adetler.length - 1 && x % kasa) return `${String(i + 1)}. parti ${String(x)} adet; kasa ${String(kasa)} adedin katı olmalı (son parti hariç).`;
  }
  return null;
}
export function hedefKarOrani(D: PlanVerisi, s: Siparis): number {
  if (s.karOran != null && Number.isFinite(+(s.karOran as number))) return +(s.karOran as number);
  const k = nesne(D.planTL) ? D.planTL.karHedef : null;
  return sonlu(k) ? k : 25;
}
// Önerilen fiyat = maliyet × (1 + hedef kâr oranı); eksik maliyette yok. Uygulanırken 10 TL'ye yuvarlanır (sSiparisKar ym-fiyat-toplu).
export const onerilenFiyat = (toplam: number | null, oran: number): number | null => (toplam == null ? null : toplam * (1 + oran / 100));
