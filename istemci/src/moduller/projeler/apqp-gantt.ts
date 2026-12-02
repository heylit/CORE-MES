import type { ApqpCevabi, KapiKarari } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { FAZ_ADLARI, gecerliKapi, sartGorunumu, type SartGorunumu } from './apqp-gorunum.ts';
import { gunFarki } from './gosterim.ts';

type Gorev = ProjeYonetimiCevabi['gorevler'][number];
type Tas = ProjeYonetimiCevabi['kilometreTaslari'][number];

// 3976 a: APQP Gantt'ı salt okunur; veri proje görevleri (aşama = faz), "Kapı N" görevi ya da kilometre taşı ve kapı kararlarıdır.
// Faz, görevin aşama adının başındaki "Faz N"den okunur (APQP şablonu böyle yazar); faz okunamayan görev "Diğer görevler"e düşer.
export interface GanttCubugu { bas: string; bit: string }
// 4025: şart noktası son gününde, durumuyla (açık, tamam, gecikti) çizilir.
export interface GanttSarti { gun: string; durum: SartGorunumu; metin: string }
export interface GanttKapisi { gun: string; karar: KapiKarari | null; sartlar: GanttSarti[] }
export interface GanttGorevi {
  id: number; ad: string; sorumlu: string | null; cubuk: GanttCubugu; ilerleme: number; bitti: boolean;
  gecikmeGun: number | null; kapi: GanttKapisi | null;
  // 4131: plan çubuğu gerçekleşenden ayrı çizilir (geç başlayan görev planını kaybetmez); onceki bağ oku, kritik gecikme zinciridir.
  plan: GanttCubugu; baslamadi: boolean; onceki: number | null; kritik: boolean;
}
export interface GanttFazi {
  faz: number | null; ad: string; cubuk: GanttCubugu | null; ilerleme: number | null; bitti: boolean; geciken: number;
  kapi: GanttKapisi | null; gorevler: GanttGorevi[];
}
export interface GanttVerisi {
  fazlar: GanttFazi[]; aralik: GanttCubugu | null; planBitis: string | null; tahminiBitis: string | null; enBuyukGecikme: number;
  geciken: number; siradakiFaz: number; kritikSayisi: number;
  // 4025 B3: çizelge boşken iletinin nedeni (görev hiç yok ya da hepsi iptal).
  gorevSayisi: number; iptalSayisi: number;
}

const FAZ_DESENI = /^\s*Faz\s*(\d+)/i;
const KAPI_DESENI = /^\s*Kap[ıi]\s*(\d+)/i;
const sayiOku = (d: RegExp, m: string | null): number | null => {
  const s = m === null ? null : d.exec(m);
  if (!s) return null;
  const n = Number(s[1]);
  return n >= 1 && n <= FAZ_ADLARI.length ? n : null;
};
export const gorevFazi = (g: Pick<Gorev, 'asama' | 'ad'>): number | null => sayiOku(FAZ_DESENI, g.asama) ?? sayiOku(KAPI_DESENI, g.ad);
const enKucuk = (t: string[]): string | null => (t.length === 0 ? null : t.reduce((a, b) => (b < a ? b : a)));
const enBuyuk = (t: string[]): string | null => (t.length === 0 ? null : t.reduce((a, b) => (b > a ? b : a)));

// Çubuk gerçekleşenden çizilir; başlamış ama bitmemiş görev bugüne (plan bitişi ilerideyse ona) uzar, başlamamış görev plandadır.
export function gorevCubugu(g: Gorev, bugun: string): GanttCubugu {
  const bas = g.gercekBaslangic ?? g.planBaslangic;
  if (g.gercekBitis !== null) return { bas, bit: g.gercekBitis < bas ? bas : g.gercekBitis };
  if (g.gercekBaslangic !== null) return { bas, bit: enBuyuk([g.planBitis, bugun, bas]) ?? bas };
  return { bas, bit: g.planBitis };
}

function fazKapisi(apqp: ApqpCevabi, faz: number, gorev: Gorev | undefined, taslar: Tas[], bugun: string): GanttKapisi | null {
  const karar = gecerliKapi(apqp, faz);
  const tas = taslar.find((t) => t.etkin && sayiOku(KAPI_DESENI, t.ad) === faz);
  const gun = karar?.kararAn.slice(0, 10) ?? gorev?.gercekBitis ?? gorev?.planBitis ?? tas?.gercekTarih ?? tas?.tabanTarih ?? null;
  if (gun === null) return null;
  const sartlar = karar?.karar === 'sartli' ? karar.sartlar.map((s) => ({ gun: s.sonGun, durum: sartGorunumu(s, bugun), metin: s.metin })) : [];
  return { gun, karar: karar?.karar ?? null, sartlar };
}

export function ganttVerisi(apqp: ApqpCevabi, gorevler: Gorev[], taslar: Tas[], bugun: string): GanttVerisi {
  const etkin = gorevler.filter((g) => g.durum !== 'iptal');
  const satir = (g: Gorev, kapi: GanttKapisi | null): GanttGorevi => {
    // Kapı görevi kararla kapanır: "geç" ya da "şartlı" verilmiş kapı, görev işaretlenmemiş olsa da gecikmiş sayılmaz.
    const bitti = g.durum === 'bitti' || kapi?.karar === 'gec' || kapi?.karar === 'sartli';
    const gec = !bitti && bugun > g.planBitis ? gunFarki(g.planBitis, bugun) : null;
    return {
      id: g.id, ad: g.ad, sorumlu: g.sorumluAd ?? g.yapanRolAd, cubuk: gorevCubugu(g, bugun), ilerleme: bitti ? 100 : g.ilerleme, bitti,
      gecikmeGun: gec, kapi, plan: { bas: g.planBaslangic, bit: g.planBitis }, baslamadi: !bitti && g.gercekBaslangic === null,
      onceki: g.oncekiGorevId, kritik: false,
    };
  };
  const ozet = (gs: GanttGorevi[], hamlar: Gorev[]): Pick<GanttFazi, 'cubuk' | 'ilerleme' | 'bitti' | 'geciken'> => {
    const bas = enKucuk(gs.map((g) => g.cubuk.bas));
    const bit = enBuyuk(gs.map((g) => g.cubuk.bit));
    const gun = hamlar.map((g) => (gunFarki(g.planBaslangic, g.planBitis) ?? 0) + 1);
    const toplam = gun.reduce((a, b) => a + b, 0);
    return {
      cubuk: bas === null || bit === null ? null : { bas, bit },
      ilerleme: toplam === 0 ? null : Math.round(gs.reduce((a, g, i) => a + g.ilerleme * (gun[i] ?? 0), 0) / toplam),
      bitti: gs.length > 0 && gs.every((g) => g.bitti),
      geciken: gs.filter((g) => g.gecikmeGun !== null).length,
    };
  };
  const fazlar: GanttFazi[] = FAZ_ADLARI.map((ad, i) => {
    const faz = i + 1;
    const hamlar = etkin.filter((g) => gorevFazi(g) === faz);
    const kapiGorevi = hamlar.find((g) => sayiOku(KAPI_DESENI, g.ad) === faz);
    const kapi = fazKapisi(apqp, faz, kapiGorevi, taslar, bugun);
    const gs = hamlar.map((g) => satir(g, g === kapiGorevi ? kapi : null));
    return { faz, ad: `Faz ${String(faz)} · ${ad}`, ...ozet(gs, hamlar), kapi, gorevler: gs };
  });
  const digerHam = etkin.filter((g) => gorevFazi(g) === null);
  if (digerHam.length > 0) {
    const gs = digerHam.map((g) => satir(g, null));
    fazlar.push({ faz: null, ad: 'Diğer görevler', ...ozet(gs, digerHam), kapi: null, gorevler: gs });
  }
  const tumGorevler = fazlar.flatMap((f) => f.gorevler);
  const kritik = kritikZincir(tumGorevler);
  for (const g of tumGorevler) g.kritik = kritik.has(g.id);
  const kapiGunleri = fazlar.flatMap((f) => (f.kapi === null ? [] : [f.kapi.gun, ...f.kapi.sartlar.map((s) => s.gun)]));
  const bas = enKucuk([...tumGorevler.flatMap((g) => [g.cubuk.bas, g.plan.bas]), ...kapiGunleri]);
  const bit = enBuyuk([...tumGorevler.flatMap((g) => [g.cubuk.bit, g.plan.bit]), ...kapiGunleri]);
  const planBitis = enBuyuk(etkin.map((g) => g.planBitis));
  const enBuyukGecikme = tumGorevler.reduce((m, g) => Math.max(m, g.gecikmeGun ?? 0), 0);
  // Tahmin: açık en büyük gecikme kalan işi aynı gün kadar kaydırır (bağımlılık zinciri hesaplanmaz).
  const tahminiBitis = planBitis === null ? null : gunEkle(planBitis, enBuyukGecikme);
  return {
    fazlar,
    // 4025 B1: etkin görev yoksa da kapı ve şart günleri ekseni kurar (bugünle birlikte); hiç tarih yoksa çizelge yok.
    aralik: bas === null || bit === null ? null : { bas: enKucuk([bas, bugun]) ?? bas, bit: enBuyuk([bit, bugun]) ?? bit },
    planBitis, tahminiBitis, enBuyukGecikme,
    geciken: tumGorevler.filter((g) => g.gecikmeGun !== null).length,
    siradakiFaz: Math.min((apqp.apqp?.gecilenFaz ?? 0) + 1, FAZ_ADLARI.length), kritikSayisi: kritik.size,
    gorevSayisi: gorevler.length, iptalSayisi: gorevler.length - etkin.length,
  };
}

// 4131: kritik zincir en çok geciken açık görevden (eşitlikte küçük kimlik) başlar ve "önceki görev" bağıyla ardılları izler: o gecikme
// bunların hepsini iter. Gecikme yoksa zincir yoktur. Döngülü bağ (veride olmamalı) ikinci kez ziyaret edilmez.
export function kritikZincir(gorevler: readonly Pick<GanttGorevi, 'id' | 'gecikmeGun' | 'onceki' | 'bitti'>[]): ReadonlySet<number> {
  const bas = gorevler.filter((g) => g.gecikmeGun !== null && !g.bitti).sort((a, b) => (b.gecikmeGun ?? 0) - (a.gecikmeGun ?? 0) || a.id - b.id)[0];
  const zincir = new Set<number>();
  if (bas === undefined) return zincir;
  const sira = [bas.id];
  while (sira.length > 0) {
    const id = sira.pop() as number;
    if (zincir.has(id)) continue;
    zincir.add(id);
    for (const g of gorevler) if (g.onceki === id && !g.bitti) sira.push(g.id);
  }
  return zincir;
}

export function gunEkle(tarih: string, gun: number): string {
  const t = new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * 864e5);
  return t.toISOString().slice(0, 10);
}

// Aralıkta konum ve en, yüzde olarak; gün hücresinin tamamını kaplar (bitiş günü dahil).
export function konum(aralik: GanttCubugu, bas: string, bit: string = bas): { sol: number; en: number } {
  const toplam = (gunFarki(aralik.bas, aralik.bit) ?? 0) + 1;
  const sol = gunFarki(aralik.bas, bas) ?? 0;
  const en = (gunFarki(bas, bit) ?? 0) + 1;
  return { sol: (sol / toplam) * 100, en: (en / toplam) * 100 };
}

// Hafta başları (pazartesi) eksen etiketi için.
export function haftaBaslari(aralik: GanttCubugu): string[] {
  const ilk = new Date(Date.parse(`${aralik.bas}T00:00:00Z`));
  const geri = (ilk.getUTCDay() + 6) % 7;
  let gun = gunEkle(aralik.bas, geri === 0 ? 0 : 7 - geri);
  const sonuc: string[] = [];
  while (gun <= aralik.bit) { sonuc.push(gun); gun = gunEkle(gun, 7); }
  return sonuc;
}
