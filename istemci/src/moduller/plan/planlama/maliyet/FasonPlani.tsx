import { useMemo } from 'react';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { FasonSayfasi } from './asil/FasonSayfasi.tsx';
import {
  baslangicMs, fasoncular, fasonDurumu, fasonIsleri, gunYaz, isTanimlari, kucukHarf, simdiSaati, takvimKur, zamanYaz,
  type FasoncuBilgisi, type FasonIsi, type IsTanimi,
} from './kurallar.ts';
import { hucreKoy, IsiSayfasi, type Acilim, type Hucre, type IsiBos, type IsiSatiri, type IsiSutunu, type IsiVerisi } from './ortak.tsx';
import { isAdi, type EmirNo } from '../ortak/emir-no.ts';

// Şimdiki günden başlayan n günlük sütunlar (isGunSut).
function gunSutunlari(c: PlanlamaCalismasi, n: number): { g0: number; l: (IsiSutunu & { g: number })[] } {
  const g0 = Math.floor(simdiSaati(c, Date.now()) / 24);
  const l: (IsiSutunu & { g: number })[] = [];
  for (let g = g0; g < g0 + n; g++) { const s = zamanYaz(c.D, g * 24); l.push({ k: `g${String(g)}`, g, ad: s.slice(0, 5), alt: s.slice(6, 9).trim(), bugun: g === g0 }); }
  return { g0, l };
}

interface Satir { f: FasoncuBilgisi; L: FasonIsi[]; kotu: number; ak: Record<string, FasonIsi[]> }
interface Hazirlik { I: Map<string, IsTanimi>; L: FasonIsi[] }
const tonKd = (x: FasonIsi): number => { const t = fasonDurumu(x)[1]; return t === 'hata' ? 4 : t === 'uyari' ? 2 : 1; };
const oncelik = (x: FasonIsi): number => (fasonDurumu(x)[1] === 'hata' ? 0 : x.T === null ? 1 : 2);

export function fasonHazirligi(c: PlanlamaCalismasi | null): Hazirlik | null {
  if (!c || !c.plan || baslangicMs(c.D) === null) return null;
  const I = isTanimlari(c, takvimKur(c));
  return { I, L: fasonIsleri(c, I) };
}

// Fasoncu × gün; hücredeki sayı o gün fasoncuda olan iş sayısı, kademe en kötü dönüş durumu (zz30-isi ISI.fasonplan).
export function fasonIsisi(c: PlanlamaCalismasi, h: Hazirlik): IsiVerisi<Satir> | IsiBos {
  const FS = fasoncular(c.D);
  if (!FS.length) return { bos: 'Fasoncu tanımlı değil; fason firmaları tanımlanınca işler burada gün gün görünür.' };
  const G = gunSutunlari(c, 21);
  const satirlar: IsiSatiri<Satir>[] = FS.map((fs) => {
    const L = h.L.filter((x) => x.f?.id === fs.id);
    const hc: Record<string, Hucre> = {};
    const akm: Record<string, FasonIsi[]> = {};
    let kotu = 0;
    for (const col of G.l) {
      const a = col.g * 24, b = a + 24;
      const ak = L.filter((x) => x.r.S < b && (x.T ?? x.r.C) > a);
      if (!ak.length) continue;
      const fazla = fs.kapasite !== null && ak.length > fs.kapasite;
      const kd = Math.max(...ak.map(tonKd), fazla ? 3 : 0);
      kotu = Math.max(kotu, kd);
      akm[col.k] = ak;
      hucreKoy(hc, col.k, {
        v: String(ak.length), kd, sm: fazla ? 'alert' : undefined, tahmin: ak.some((x) => x.T === null) ? 'fasoncu dönüş tarihi vermedi' : undefined,
        etiket: `${String(ak.length)} iş fasoncuda${fs.kapasite !== null ? ` (kapasite ${String(fs.kapasite)})` : ''}`,
      });
    }
    return {
      k: fs.id, ad: fs.ad, alt: `${String(L.length)} iş`, simge: 'truck' as const,
      ton: kotu >= 4 ? 'hata' as const : kotu >= 2 ? 'uyari' as const : '' as const, h: hc, veri: { f: fs, L, kotu, ak: akm },
    };
  }).sort((a, b) => b.veri.kotu - a.veri.kotu);
  const tah = h.L.filter((x) => x.T === null).length;
  const acil = h.L.some((x) => fasonDurumu(x)[1] === 'hata');
  const gec = h.L.filter((x) => x.T !== null && fasonDurumu(x)[1] === 'hata').length;
  const en = satirlar[0];
  const blok = en ? G.l.filter((col) => (en.h[col.k]?.kd ?? 0) >= Math.max(en.veri.kotu, 1)) : [];
  const ilk = blok[0], son = blok[blok.length - 1];
  const metin = `${en && en.veri.kotu >= 2 && ilk && son ? `En sıcak blok ${en.ad}, ${ilk.ad}${blok.length > 1 ? `–${son.ad}` : ''}: ${en.h[ilk.k]?.etiket ?? ''}. ` : ''}${String(h.L.length)} fason işinden ${String(gec)} tanesi siparişi geciktiriyor, ${String(tah)} tanesinin dönüş tarihi girilmedi.`;
  return {
    genis: 'gun', baslik: 'Fasoncu × gün, kapasite ve gecikme', satirAd: 'Fasoncu', sutunlar: G.l, satirlar,
    ust: { ton: acil ? 'hata' : tah ? 'uyari' : 'tamam', simge: 'truck', metin },
    lejant: { kdAd: { 1: 'Zamanında', 2: 'Plandan geç', 3: 'Kapasite aşılıyor', 4: 'Siparişi geciktirir ya da yakında çıkıyor, tarihi yok' }, tahmin: 'Dönüş tarihi yok', simge: [['alert', 'Kapasite aşımı']] },
    not: 'Hücredeki sayı o gün fasoncuda olan iş sayısıdır.',
  };
}

// Satın Alma'nın sayfası (546 a) daraltılmış çalışmayla çizer: yalnız okunur, tutar ve planlamaya geçiş yoktur. Geliş günü Malzeme ve fason'da girilir.
export function FasonPlaniGorunumu({ c, emirNo = (j) => j }: { c: PlanlamaCalismasi | null; emirNo?: EmirNo }) {
  const H = useMemo(() => fasonHazirligi(c), [c]);
  const V = useMemo(() => (c && H ? fasonIsisi(c, H) : { bos: 'Plan kurulunca fasona giden işler burada gün gün görünür.' }), [c, H]);

  const acilim = (r: IsiSatiri<Satir>, ck: string): Acilim | null => {
    if (!c) return null;
    const D = c.D;
    const cel = r.h[ck];
    const ak = [...(r.veri.ak[ck] ?? [])].sort((a, b) => oncelik(a) - oncelik(b));
    const gAd = gunYaz(D, Number(ck.slice(1)) * 24);
    const x = ak[0];
    const kd = cel?.kd ?? 0;
    return {
      baslik: `${r.ad} · ${gAd}`, simge: 'truck', ton: kd >= 4 ? 'hata' : kd >= 2 ? 'uyari' : '',
      neden: x
        ? `${r.ad} ${gAd}: ${cel?.etiket ?? ''}. ${isAdi(emirNo, x.id, x.r.job)} ${kucukHarf(fasonDurumu(x)[0])}; dönüş ${gunYaz(D, x.T ?? x.r.C)}${x.T === null ? ' (tahmini)' : ''}, sonraki adım ${gunYaz(D, x.ger)}.`
        : `${r.ad} ${gAd}: iş yok.`,
      bilgi: ak.slice(0, 4).map((z) => [isAdi(emirNo, z.id, z.r.job), `${fasonDurumu(z)[0]} · dönüş ${gunYaz(D, z.T ?? z.r.C)}`]),
      formlar: [],
    };
  };

  return (
    <IsiSayfasi
      ad="Fason planı" simge="truck" veri={V} acilim={acilim}
      tum={c ? <FasonSayfasi c={c} I={H?.I ?? null} L={H?.L ?? []} emirNo={emirNo} /> : null}
    />
  );
}
