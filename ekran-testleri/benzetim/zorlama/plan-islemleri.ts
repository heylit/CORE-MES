import type { Hesap } from '../../hesaplar.ts';
import type { Durum, PlanIsi, Taslak } from './durum.ts';
import type { Istek, Islem } from './islemler.ts';
import { eleman, kat } from './secim.ts';
import type { Secim } from './secim.ts';

// Atölye sayarken planlamacının yaptıkları: işi taşır, kilitler, sırasını değiştirir, taslağı canlıya alır. Ayrı listedir: yalnız plan
// dizilerinde çekilir (`plan-dunyasi.ts`), üretim tohumlarının dizileri değişmez.
const PLANLAMA: Hesap = 'ornek.planlama';
const MUDUR: Hesap = 'ornek.mudur';
const GEREKCE = 'ORN zorlama koşusu';
const SAAT = 3_600_000;

const istek = (yol: string, govde: unknown, hesap: Hesap = PLANLAMA): Istek => ({ hesap, yontem: 'POST', yol: `/api/plan/${yol}`, govde });
const acikTaslaklar = (d: Durum): Taslak[] => d.taslaklar.filter((t) => t.durum === 'acik');
// Açık taslak varken kişi çoğunlukla onda çalışır; beşte bir canlıdan yeni taslak açılır.
const taslagi = (d: Durum, n: number): { id: number; surum: number } | null => {
  const t = n % 5 === 0 ? undefined : acikTaslaklar(d).at(-1);
  return t === undefined ? null : { id: t.id, surum: t.surum };
};
// Çoğu öncülünün bitişinden sonraya düşen saatler, arada yakın ve geçmiş saat; saat başına yuvarlanır ki yineleme aynı güne düşsün.
const saatSonra = (saat: number): string => new Date(Math.floor(Date.now() / SAAT) * SAAT + saat * SAAT).toISOString();
const an = (n: number): string => saatSonra([24, 48, 8, 72, 24, 4, 96, -3][n % 8] ?? 24);
const isKomutu = (komut: string, suz: (x: PlanIsi) => boolean, ek: (x: PlanIsi, d: Durum, s: Secim) => Record<string, unknown> | null = () => ({})): Islem['istek'] => ({ d }, s) => {
  const x = kat(d.planIsleri.filter(suz), eleman(s, 0));
  const govde = x === null ? null : ek(x, d, s);
  return x === null || govde === null ? null : istek(`is-emirleri/${String(x.isEmriId)}/${komut}`, { taslak: taslagi(d, eleman(s, 3)), ...govde });
};
const taslakKomutu = (komut: string, durum: Taslak['durum'], govde: (n: number) => Record<string, unknown> = () => ({}), hesap?: Hesap): Islem['istek'] => ({ d }, s) => {
  const t = kat(d.taslaklar.filter((x) => x.durum === durum), eleman(s, 0));
  return t === null ? null : istek(`senaryolar/${String(t.id)}/${komut}`, { surum: t.surum, ...govde(eleman(s, 1)) }, hesap);
};

export const PLAN_ISLEMLERI: readonly Islem[] = [
  {
    ad: 'plan-tasi', uc: 'POST /plan/is-emirleri/:id/tasi', agirlik: 14,
    // Adımın istasyonundaki tezgâhlardan biri; çoğu seferde kendisininki değil ki iki iş aynı tezgâhta buluşsun.
    istek: isKomutu('tasi', () => true, (x, d, s) => {
      const m = kat(d.tezgahlar.filter((y) => y.istasyonId === x.istasyonId), eleman(s, 1));
      if (m === null) return null;
      // Yarısında o tezgâhtaki bir işin tam üstüne: çakışma reddi ancak böyle sınanır.
      const n = eleman(s, 2);
      const ustune = n % 2 === 0 ? null : kat(d.planIsleri.filter((y) => y.makineId === m.id && y.isEmriId !== x.isEmriId && Date.parse(y.baslangic) > Date.now()), Math.floor(n / 2));
      return { kaynak: { tur: 'makine', id: m.id }, baslangic: ustune?.baslangic ?? an(Math.floor(n / 2)) };
    }),
  },
  { ad: 'plan-kilitle', uc: 'POST /plan/is-emirleri/:id/kilitle', agirlik: 4, istek: isKomutu('kilitle', (x) => !x.kilitli) },
  { ad: 'plan-kilidi-ac', uc: 'POST /plan/is-emirleri/:id/kilidi-ac', agirlik: 2, istek: isKomutu('kilidi-ac', (x) => x.kilitli) },
  { ad: 'plandan-kaldir', uc: 'POST /plan/is-emirleri/:id/kaldir', agirlik: 2, istek: isKomutu('kaldir', () => true) },
  {
    ad: 'plan-sirala', uc: 'POST /plan/kuyruk/sirala', agirlik: 4,
    istek({ d }, s) {
      const x = kat(d.planIsleri, eleman(s, 0));
      if (x === null) return null;
      const ayni = d.planIsleri.filter((y) => y.makineId === x.makineId).map((y) => y.isEmriId);
      return ayni.length < 2 ? null : istek('kuyruk/sirala', { taslak: taslagi(d, eleman(s, 3)), kaynak: { tur: 'makine', id: x.makineId }, isEmriIdleri: ayni.toReversed() });
    },
  },
  {
    ad: 'plan-kuyruk-yaz', uc: 'POST /plan/kuyruklari-yaz', agirlik: 10,
    // Kokpit'in yazdığı gibi: iş, istasyonunun bir tezgâhında o tezgâhın kuyruğuyla birlikte yazılır; dörtte birinde kuyruktakiler
    // anılmaz ve sunucu çakışmayı kendisi görmelidir. Kuyruk çoğunlukla hemen başlar ki tezgâhta çalışan işe rastlasın.
    istek({ d }, s) {
      const x = kat(d.planIsleri, eleman(s, 0));
      const m = kat(d.tezgahlar.filter((y) => y.istasyonId === x?.istasyonId), eleman(s, 1));
      if (x === null || m === null) return null;
      const n = eleman(s, 2);
      const oteki = Math.floor(n / 4) % 4 === 0 ? [] : d.planIsleri.filter((y) => y.makineId === m.id && y.isEmriId !== x.isEmriId);
      const isler = (Math.floor(n / 16) % 2 === 0 ? [x, ...oteki] : [...oteki, x]).map((y) => ({ emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false }));
      const t = taslagi(d, eleman(s, 3));
      return istek('kuyruklari-yaz', { ...(t === null ? {} : { taslak: t }), kuyruklar: [{ kaynak: { tur: 'makine', id: m.id }, baslangic: saatSonra([1, 1, 4, 24][n % 4] ?? 1), isler }] });
    },
  },
  {
    ad: 'plan-yerlestir', uc: 'POST /plan/yerlestir', agirlik: 5,
    istek({ d }, s) {
      const x = kat(d.plansizIsler, eleman(s, 0));
      const m = kat(d.tezgahlar.filter((y) => y.istasyonId === x?.istasyonId), eleman(s, 1));
      return x === null || m === null ? null : istek('yerlestir', { taslak: taslagi(d, eleman(s, 3)), isEmriId: x.isEmriId, kaynak: { tur: 'makine', id: m.id }, baslangic: an(eleman(s, 2)) });
    },
  },
  { ad: 'plan-canlidan-al', uc: 'POST /plan/senaryolar/:id/canliyi-al', agirlik: 2, istek: taslakKomutu('canliyi-al', 'acik') },
  { ad: 'plan-vazgec', uc: 'POST /plan/senaryolar/:id/vazgec', agirlik: 1, istek: taslakKomutu('vazgec', 'acik') },
  { ad: 'plan-onaya-gonder', uc: 'POST /plan/senaryolar/:id/onaya-gonder', agirlik: 10, istek: taslakKomutu('onaya-gonder', 'acik') },
  { ad: 'plan-onaydan-cek', uc: 'POST /plan/senaryolar/:id/onaydan-cek', agirlik: 1, istek: taslakKomutu('onaydan-cek', 'onayda') },
  { ad: 'plan-geri-gonder', uc: 'POST /plan/senaryolar/:id/geri-gonder', agirlik: 1, istek: taslakKomutu('geri-gonder', 'onayda', () => ({ neden: GEREKCE }), MUDUR) },
  {
    ad: 'plani-canliya-al', uc: 'POST /plan/senaryolar/:id/canliya-al', agirlik: 16,
    // Taslak açıldıktan sonra başlayan iş ve değişen canlı plan sorulur; kişi çoğunlukla kabul eder.
    istek: taslakKomutu('canliya-al', 'onayda', (n) => ({ cakismalariKabul: n % 4 !== 0, dortSaatGerekcesi: GEREKCE, ...(n % 3 === 0 ? {} : { baslayanlar: 'sabitle' }) }), MUDUR),
  },
];
