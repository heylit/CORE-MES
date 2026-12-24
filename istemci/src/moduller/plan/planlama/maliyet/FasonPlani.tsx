import { useMemo } from 'react';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { FasonSayfasi } from './asil/FasonSayfasi.tsx';
import { gunSutunlari } from './EkMesaiPlani.tsx';
import { fasonTerminFormu } from './formlar.ts';
import {
  baslangicMs, fasoncular, fasonDurumu, fasonIsleri, gunYaz, isoSaat, isTanimlari, kucukHarf, takvimKur,
  type FasoncuBilgisi, type FasonIsi, type IsTanimi,
} from './kurallar.ts';
import { hucreKoy, IsiSayfasi, yazici, type Acilim, type FormTanimi, type Hucre, type IsiBos, type IsiSatiri, type IsiVerisi } from './ortak.tsx';
import { isAdi, useEmirNo, type EmirNo } from '../ortak/emir-no.ts';
import { KOKPITTE_GOSTER_NOTU, kokpitteGoster } from '../kokpitte.ts';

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

export function FasonPlani(o: PlanlamaEkranOzellikleri) {
  const emirNo = useEmirNo(o.depo.receteRotaKaydi, o.depo.durum?.emirler);
  return <FasonPlaniGorunumu c={o.calisma} komut={o.komut} planYaz={o.yetki.planYaz} maliyetOku={o.yetki.maliyetOku} kokpitte={(j) => { kokpitteGoster(o, j); }} emirNo={emirNo} />;
}

// Satın Alma'nın sayfası (546 a) aynı görünümü daraltılmış çalışmayla, yazmasız çizer: kokpitte null ise planlamaya geçiş seçeneği çıkmaz.
export function FasonPlaniGorunumu({ c, komut, planYaz, maliyetOku, kokpitte, emirNo = (j) => j }: {
  c: PlanlamaCalismasi | null; komut: CalismaKomutu | null; planYaz: boolean; maliyetOku: boolean; kokpitte: ((siparis: string) => void) | null; emirNo?: EmirNo;
}) {
  const H = useMemo(() => fasonHazirligi(c), [c]);
  const V = useMemo(() => (c && H ? fasonIsisi(c, H) : { bos: 'Plan kurulunca fasona giden işler burada gün gün görünür.' }), [c, H]);
  const yaz = yazici(komut);
  const yazabilir = komut !== null;
  const F = useMemo(() => {
    if (!c || !H || !yazabilir) return null;
    const gy = (t: number | null) => gunYaz(c.D, t);
    return { termin: fasonTerminFormu(c, H.L, yaz, gy, (t) => isoSaat(c.D, t)) };
  // yaz her çizimde yeniden kurulur; formlar çalışma ve yetkiyle değişir.
  }, [c, H, yazabilir]);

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
      formlar: F?.termin ? ak.slice(0, 3).map((z) => ({ tanim: { ...(F.termin as FormTanimi), ad: `${isAdi(emirNo, z.id, z.r.job)} dönüş tarihi` }, deg: { is: z.id }, etki: 'Girilen gün kesin süre sayılır; plan onu kullanır.' })) : [],
      secenekler: x && kokpitte ? [{ ad: `${emirNo(x.r.job)} Kokpit'te`, etki: KOKPITTE_GOSTER_NOTU, simge: 'target', yap: () => { kokpitte(x.r.job); } }] : [],
      kilitli: ak.length > 0 && !yazabilir,
    };
  };

  return (
    <IsiSayfasi
      ad="Fason planı" simge="truck" veri={V} acilim={acilim} planEski={c !== null && c.plan !== null && !planGuncel(c)} iyilestir={planYaz}
      tum={c ? <FasonSayfasi c={c} I={H?.I ?? null} L={H?.L ?? []} para={maliyetOku} yaz={yazabilir ? yaz : null} emirNo={emirNo} /> : null}
    />
  );
}
