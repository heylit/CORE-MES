import type { GorevEylemi } from './tipler.ts';
import { DEVAM_ET, tekTusDuzeni, type DurumDugmesi, type TekTusOgesi } from './kurallar.ts';
import { sayi } from '../cekirdek/bicim.ts';

// 5148: iş ekranının tuş düzeni, bilgisayar, tablet ve telefonda aynı. Hangi durumda hangi düğmenin çalıştığını tekTusDuzeni söyler;
// burada yalnız yerleri dağıtılır: bir büyük tuş, yanında en çok iki sık düğme, altında seyrek olanlar.
export interface IsEkraniDuzeni {
  buyuk: TekTusOgesi | null;
  sik: TekTusOgesi[];
  bitir: DurumDugmesi | null;
  siradaki: DurumDugmesi | null;
  toplu: boolean;
  duzelt: boolean;
  // Hedef dolduktan sonraki fazla sayım Düzelt'in içindedir; "Durdurur" kuralında hiç yoktur.
  fazla: boolean;
}
// Başlamamış, duran ve biten işte sayım kapalıdır; hazırlıkta yalnız hatalı sayılır ve düzeltilir (sayimKapaliNedeni).
const SAYIM_DUZELTILIR: ReadonlySet<string> = new Set(['running', 'paused', 'setup']);
const DEVAM: ReadonlySet<GorevEylemi> = new Set<GorevEylemi>(['resume', 'restart']);
const BOS = { sik: [], bitir: null, siradaki: null, toplu: false, duzelt: false, fazla: false };
// Büyük tuşun yazısı yapılacak işi söyler; hazırlıktaki iş de aynı tuşla başlar.
const YAZI: Partial<Record<GorevEylemi, string>> = { start: 'İşi Başlat', resume: DEVAM_ET, restart: DEVAM_ET, next: 'Sıradaki işi aç' };

// gelen: bitmiş operasyona sonradan gelen parçanın işi; çalışan için yeni iş değil, süren işin devamıdır (5439).
export function isEkraniDuzeni(durum: string, s: Parameters<typeof tekTusDuzeni>[1] & { eksikAdet: number; smartesIs?: boolean; gelen?: boolean }): IsEkraniDuzeni {
  // Üretimi SmartES'ten gelen işte terminalden kayıt yazılmaz; büyük tuşun yerinde nedeni durur.
  if (s.smartesIs) return { buyuk: { tur: 'bilgi' }, ...BOS };
  const yazili = (d: DurumDugmesi): DurumDugmesi => ({
    ...d, ...(DEVAM.has(d.eylem) ? { simge: 'play' as const } : {}), etiket: s.gelen && d.eylem === 'start' ? DEVAM_ET : YAZI[d.eylem] ?? d.etiket });
  const t = tekTusDuzeni(durum, { ...s, cagri: true });
  const durumlar = t.alt.flatMap((x) => (x.tur === 'durum' ? [x.d] : []));
  const bul = (e: GorevEylemi): DurumDugmesi | null => durumlar.find((d) => d.eylem === e) ?? null;
  const ogesi = (d: DurumDugmesi | null): TekTusOgesi[] => (d === null ? [] : [{ tur: 'durum', d }]);
  const turden = (tur: 'hurda' | 'cagri'): TekTusOgesi[] => t.alt.filter((x) => x.tur === tur);
  const yenidenAc = bul('yeniden-ac');
  const genis = t.genis;
  const siradaki = yenidenAc !== null && genis?.tur === 'durum' ? yazili(genis.d) : null;
  const buyuk: TekTusOgesi | null = yenidenAc !== null ? { tur: 'durum', d: { ...yenidenAc, etiket: `${DEVAM_ET} · ${sayi(s.eksikAdet)} adet eksik` } }
    : genis?.tur === 'durum' ? { tur: 'durum', d: yazili(genis.d) } : genis;
  const durdur = bul('stop');
  const ilk = [...turden('hurda'), ...ogesi(bul('setup')), ...ogesi(bul('start')).map((x) => (x.tur === 'durum' ? { ...x, d: yazili(x.d) } : x))];
  return {
    buyuk,
    sik: [...ilk, ...(durdur === null ? turden('cagri') : ogesi(durdur))],
    bitir: t.diger ?? bul('finish'),
    siradaki,
    toplu: SAYIM_DUZELTILIR.has(durum),
    duzelt: SAYIM_DUZELTILIR.has(durum),
    fazla: t.alt.some((x) => x.tur === 'iyi'),
  };
}

// Biter saati: son parçaların ortalaması. Planın çok altındaki aralıklar art arda basılan sayımdır, parçanın süresi değildir; sayılmaz.
export const TEMPO_PARCA = 5;
const TEMPO_ENAZ = 3;
const TEMPO_ALT_SINIR = 0.25;
const OLCULEN_ENAZ_MS = 500;
// Yalnız tek parçanın süresi ölçüdür: toplu girişte ve hızlı basışta geçen zaman parçanın süresi değildir.
export const sureEkle = (l: readonly number[], artis: number, ms: number): readonly number[] => (artis === 1 && ms > OLCULEN_ENAZ_MS ? [...l, ms / 1000].slice(-TEMPO_PARCA) : l);
export interface Tempo { sn: number; parca: number | null }
export function tempo(sureler: readonly number[], planSn: number): Tempo | null {
  const l = sureler.filter((x) => x > 0 && (planSn <= 0 || x >= planSn * TEMPO_ALT_SINIR)).slice(-TEMPO_PARCA);
  if (l.length >= TEMPO_ENAZ) return { sn: l.reduce((a, b) => a + b, 0) / l.length, parca: l.length };
  return planSn > 0 ? { sn: planSn, parca: null } : null;
}
export function biterAni(simdi: number, kalan: number | null, t: Tempo | null, calisiyor: boolean): number | null {
  return !calisiyor || kalan === null || kalan <= 0 || t === null ? null : simdi + kalan * t.sn * 1000;
}
// Parça süresi dakika:saniye; bir saati geçerse saat de yazılır.
export function parcaSuresi(sn: number): string {
  const s = Math.max(0, Math.round(sn)), iki = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${String(Math.floor(s / 3600))}:${iki(Math.floor(s / 60) % 60)}:${iki(s % 60)}` : `${String(Math.floor(s / 60))}:${iki(s % 60)}`;
}

// Üç ve daha çok haneli adetler büyük sayının yanında birbirine değer: alt satıra iner. Yer yoksa yazı hane sayısına göre küçülür (5: on bin ve üstü).
export const uzunSayi = (degerler: readonly string[]): 3 | 4 | 5 | undefined => { const n = Math.max(0, ...degerler.map((d) => d.replace(/\D/g, '').length)); return n > 4 ? 5 : n > 3 ? 4 : n > 2 ? 3 : undefined; };
