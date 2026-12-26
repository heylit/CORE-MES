import type { MalzemeDurumu } from '../malzeme/plan-kancasi.ts';
import { sayiYaz, tedarikciAdi } from '../malzeme/kurallar.ts';
import { gerekenGun, talepEdilebilir, talepEksigi, type MalzemeListeSatiri } from '../malzeme/liste.ts';
import type { Ton } from '../ortak/sayfa/Sayfa.tsx';
import { etkinFason, type FasonGunu } from '../satis/nedenler.ts';
import { fasonDurumu, gunYaz } from '../siparis/kurallar.ts';
import type { PlanVerisi } from '../tipler.ts';

// Malzeme ve fason: planın dışarıdan beklediği her şey tek listede. Miktar ve gün hesabı malzeme ve fason kurallarındadır; burada satırın
// ne söylediği ve kimin iş yapması gerektiği seçilir.
export type TedarikTuru = 'malzeme' | 'fason';
export interface TedarikKaydi {
  id: string; tur: TedarikTuru; ad: string; alt: string; ayrinti: string;
  gerekli: number | null; ton: Ton; durum: string; isler: string[];
  // Satırın düğmesi: talep açılabilir ya da fasondan geliş günü girilecek.
  eylem: 'talep' | 'gun' | null;
  yapilacak: boolean; yolda: boolean;
  m?: MalzemeListeSatiri; f?: FasonGunu;
}
export const LISTELER = ['yapilacak', 'malzeme', 'fason', 'yolda', 'hepsi'] as const;
export type Liste = (typeof LISTELER)[number];
const ESIK = 1e-9;
const GUN = 24;
// Girilen geliş günü saat 16:00 sayılır (fasonTerminiYaz): "en geç" gün, o saatin yetiştiği son gündür.
export const sonGelisGunu = (t: number | null): number | null => (t === null ? null : Math.floor((t - 16) / GUN) * GUN);

export const miktarYaz = (d: Pick<MalzemeDurumu, 'birim'>, q: number, no: string): string => `${sayiYaz(q, q < 10 ? 1 : 0)} ${d.birim(no)}`.trim();

// Eksiğin yalnız başlamamış işlere düşen kısmı: toplu talep penceresi bunu sayar, listedeki eksik başlamış işleri de sayar.
export const baslamamisEksik = (d: Pick<MalzemeDurumu, 'plan'>, no: string): number => d.plan.satirlar.reduce((a, s) => (s.kod === no && s.j !== null && s.tur === 'yeni' ? a + s.q : a), 0);
export const eksigiFarkli = (d: Pick<MalzemeDurumu, 'plan' | 'liste'>): MalzemeListeSatiri[] => d.liste.filter((m) => m.eksik - baslamamisEksik(d, m.kod) > ESIK);

function malzemeKaydi(D: PlanVerisi, d: MalzemeDurumu, talep: number, m: MalzemeListeSatiri): TedarikKaydi {
  const kalan = talepEksigi(m, talep);
  const ortak = {
    id: `m:${m.kod}`, tur: 'malzeme' as const, ad: d.kod(m.kod), alt: d.ad(m.kod), isler: m.isler, m,
    // Eksikte gün, stoğun yetmediği ilk işin günüdür; stoktan karşılanan daha erken iş satırı öne çekmez.
    gerekli: m.eksik > ESIK ? gerekenGun(m) : m.ilkIhtiyac,
  };
  const yaz = (q: number): string => miktarYaz(d, q, m.kod);
  if (m.eksik > ESIK && kalan <= 0) return { ...ortak, ton: 'uyari', durum: 'Talep açıldı', ayrinti: `${yaz(Math.ceil(m.eksik))} satın almada`, eylem: null, yapilacak: false, yolda: true };
  if (m.eksik > ESIK) {
    return {
      ...ortak, ton: m.durum === 'verilmeli' ? 'uyari' : 'hata', durum: m.durum === 'gecti' ? 'Satın alma günü geçti' : m.durum === 'verilmeli' ? 'Satın alınmalı' : 'Eksik',
      ayrinti: `${yaz(kalan)} alınmalı${talep > ESIK ? `, ${yaz(talep)} için talep açık` : ''}`, eylem: talepEdilebilir(m.kod) ? 'talep' : null, yapilacak: true, yolda: m.gelen > ESIK,
    };
  }
  if (m.gelen > ESIK) {
    const [ton, durum]: [Ton, string] = m.durum === 'eksik' ? ['hata', 'Geç geliyor'] : m.durum === 'terminsiz' ? ['uyari', 'Geliş günü yok'] : ['tamam', m.ilkGelis === null ? 'Geliyor' : `Geliyor ${gunYaz(D, m.ilkGelis)}`];
    const kim = m.tedarikci === null ? '' : `, ${tedarikciAdi(D, m.tedarikci)}`;
    return { ...ortak, ton, durum, ayrinti: `${yaz(m.gelen)} geliyor${kim}`, eylem: null, yapilacak: ton !== 'tamam', yolda: true };
  }
  return { ...ortak, ton: 'tamam', durum: 'Yeterli', ayrinti: 'Stokta var', eylem: null, yapilacak: false, yolda: false };
}

export function fasonHali(D: PlanVerisi, x: FasonGunu, bugun: string): { ton: Ton; durum: string } {
  if (x.gun === null) return { ton: x.gitti || x.f.yakin ? 'hata' : 'uyari', durum: 'Geliş günü yok' };
  if (x.gun < bugun) return { ton: 'hata', durum: 'Geliş günü geçti' };
  const f = etkinFason(D, x); const [ad, ton] = fasonDurumu(f);
  if (ton === 'tamam') return { ton, durum: `Geliyor ${gunYaz(D, f.T)}` };
  return ton === 'hata' ? { ton, durum: 'Siparişi geciktirir' } : { ton, durum: ad === 'Plandan geç' ? ad : 'Plan güncellenmeli' };
}

export interface TedarikGirdisi {
  D: PlanVerisi; bugun: string;
  d: MalzemeDurumu | null; talepler: ReadonlyMap<string, number> | null | undefined; fason: readonly FasonGunu[];
  emirNo: (j: string) => string; yer: (m: string) => string;
}
const TON_SIRASI: Readonly<Record<Ton, number>> = { hata: 0, uyari: 1, tamam: 2, yok: 3 };

export function tedarikKayitlari(g: TedarikGirdisi): TedarikKaydi[] {
  const { D, d } = g;
  const malzeme = d === null ? [] : d.liste.map((m) => malzemeKaydi(D, d, g.talepler?.get(m.kod) ?? 0, m));
  const fason = g.fason.map((x): TedarikKaydi => {
    const h = fasonHali(D, x, g.bugun);
    return {
      id: `f:${x.f.id}`, tur: 'fason', ad: x.f.f?.ad ?? g.yer(x.f.r.m), alt: `${g.emirNo(x.f.r.job)}, ${x.f.adet.toLocaleString('tr-TR')} adet`, ayrinti: x.gitti ? 'Parça fasonda' : `Gidiş ${gunYaz(D, x.f.r.S)}`,
      gerekli: sonGelisGunu(x.f.ger), ...h, isler: [x.f.r.job], eylem: x.gun === null ? 'gun' : null, yapilacak: h.ton !== 'tamam', yolda: x.gitti, f: x,
    };
  });
  return [...malzeme, ...fason].sort((a, b) => TON_SIRASI[a.ton] - TON_SIRASI[b.ton] || (a.gerekli ?? 1e12) - (b.gerekli ?? 1e12) || a.ad.localeCompare(b.ad, 'tr'));
}

export const listeyeUyar = (x: TedarikKaydi, l: Liste): boolean => l === 'hepsi' || (l === 'yapilacak' ? x.yapilacak : l === 'yolda' ? x.yolda : x.tur === l);
export const listeSayisi = (l: readonly TedarikKaydi[], k: Liste): number => l.filter((x) => listeyeUyar(x, k)).length;
export const listeOku = (x: string | null): Liste | null => LISTELER.find((y) => y === x) ?? null;
// Bugün yapılacak iş yoksa boş liste yerine hepsi açılır.
export const acilisListesi = (l: readonly TedarikKaydi[]): Liste => (l.some((x) => x.yapilacak) ? 'yapilacak' : 'hepsi');

const kucuk = (s: string): string => s.toLocaleLowerCase('tr-TR');
export function tedarikAra(l: readonly TedarikKaydi[], q: string, emirNo: (j: string) => string, D: PlanVerisi): TedarikKaydi[] {
  const a = kucuk(q.trim());
  return l.filter((x) => [x.ad, x.alt, x.m?.kod ?? '', x.m?.tedarikci == null ? '' : tedarikciAdi(D, x.m.tedarikci), ...x.isler.map(emirNo)].some((s) => kucuk(s).includes(a)));
}

// Fasoncuda o gün kaç iş var. Geliş günü geçmiş ama dönmemiş parça bugün de oradadır.
export interface FasonGunHucresi { isler: FasonGunu[]; gunsuz: boolean; sinirAsildi: boolean }
export interface FasoncuSatiri { id: string; ad: string; sinir: number | null; gunler: Map<number, FasonGunHucresi> }
export function fasoncuGunleri(D: PlanVerisi, fason: readonly FasonGunu[], gunler: readonly number[], bugun: string, yer: (m: string) => string): FasoncuSatiri[] {
  const grup = new Map<string, FasonGunu[]>();
  for (const x of fason) { const l = grup.get(x.f.r.m); if (l) l.push(x); else grup.set(x.f.r.m, [x]); }
  return [...grup].map(([m, l]): FasoncuSatiri => {
    const f = l[0]?.f.f; const k = Number(f?.['kapasite']); const sinir = f?.['kapasite'] == null || !Number.isFinite(k) ? null : k; const y = new Map<number, FasonGunHucresi>();
    for (const g of gunler) {
      const isler = l.filter((x) => {
        const T = etkinFason(D, x).T ?? x.f.r.C; const gecti = x.gun !== null && x.gun < bugun;
        return x.f.r.S < g + GUN && (T > g || (gecti && g === gunler[0]));
      });
      if (isler.length > 0) y.set(g, { isler, gunsuz: isler.some((x) => x.gun === null), sinirAsildi: sinir !== null && isler.length > sinir });
    }
    return { id: m, ad: f?.ad ?? yer(m), sinir, gunler: y };
  }).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

export interface FasonKarari { id: string; disarida: boolean; kim: string }
export function fasonKararlari(D: PlanVerisi): FasonKarari[] {
  const k = D.fasonKarar;
  if (typeof k !== 'object' || k === null) return [];
  return Object.entries(k as Record<string, unknown>).map(([id, x]) => { const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>; return { id, disarida: o['karar'] === 'kabul', kim: typeof o['kim'] === 'string' ? o['kim'] : '' }; });
}
