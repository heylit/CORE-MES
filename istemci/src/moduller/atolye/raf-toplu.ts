import type { Raf, YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import { hucreAnahtari, sayiMetni, type GozMalzemeleri } from './kurallar.ts';
import { gozKodu } from './raf-kodlama.ts';

// Bütün rafların tek bakışta görünümü (5454): her raf önden, her göz bir kutu. Burada yalnız saf hesap durur.

export type Bolum = Pick<YerlesimCevabi, 'salon' | 'raflar'>;
export interface GozYeri { bolme: number; kat: number; goz: number }
export interface IcerikSatiri { anahtar: string; ad: string; kod: string | null; miktar: string; goz: number }

const MIKTAR = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
const miktarMetni = (miktar: number, birim: string | null): string => `${MIKTAR.format(miktar)}${birim ? ` ${birim.toLocaleLowerCase('tr')}` : ''}`;

// Rafın çizim ölçüsü (px). Bütün raflarda göz aynı boydadır: raflar birbiriyle gözle karşılaştırılır.
export interface HucreBoyu { en: number; boy: number }
export const HUCRE_BOYLARI: readonly HucreBoyu[] = [{ en: 40, boy: 26 }, { en: 32, boy: 22 }, { en: 26, boy: 18 }, { en: 20, boy: 15 }, { en: 16, boy: 12 }];
export const BOLME_ARASI = 4;
export const RAF_KENARI = 20;
export const RAF_BASI = 46;
export const RAF_ARASI = 12;
export const BOLUM_BASI = 48;
export const EN_DAR_RAF = 128;
// Bölmeler tek satıra sığmayınca alt satıra iner; satırlar arasındaki boşluk.
export const BOLME_SATIR_ARASI = 10;
const DAR_EKRAN = 600;
// Parmakla seçilen göz en az bu ende çizilir.
const PARMAK_EN = 24;

type Boy = Pick<Raf, 'bolmeSayisi' | 'katSayisi' | 'gozSayisi'>;
const bolmeEni = (r: Boy, h: HucreBoyu): number => r.gozSayisi * h.en;

// Rafın yere sığan dizilimi: göz küçülmez, sığmayan bölme alt satıra iner.
export interface Dizilim { satirda: number; satir: number; en: number; boy: number }
export function dizilim(r: Boy, h: HucreBoyu, enCok: number): Dizilim {
  const satirda = Math.min(r.bolmeSayisi, Math.max(1, Math.floor((enCok + BOLME_ARASI) / (bolmeEni(r, h) + BOLME_ARASI))));
  const satir = Math.ceil(r.bolmeSayisi / satirda);
  return { satirda, satir, en: satirda * (bolmeEni(r, h) + BOLME_ARASI) - BOLME_ARASI, boy: satir * (r.katSayisi * h.boy + BOLME_SATIR_ARASI) - BOLME_SATIR_ARASI };
}

export interface KutuYeri extends GozYeri { x: number; y: number }
// Rafın bütün gözleri: 1. kat altta, bölmeler soldan sağa.
export function gozKutulari(r: Boy, h: HucreBoyu, d: Dizilim): KutuYeri[] {
  const satirBoyu = r.katSayisi * h.boy + BOLME_SATIR_ARASI;
  return Array.from({ length: gozSayisi(r) }, (_, i) => {
    const goz = i % r.gozSayisi, kat = Math.floor(i / r.gozSayisi) % r.katSayisi, bolme = Math.floor(i / (r.gozSayisi * r.katSayisi));
    return {
      bolme: bolme + 1, kat: kat + 1, goz: goz + 1,
      x: (bolme % d.satirda) * (bolmeEni(r, h) + BOLME_ARASI) + goz * h.en,
      y: Math.floor(bolme / d.satirda) * satirBoyu + (r.katSayisi - 1 - kat) * h.boy,
    };
  });
}

// Bölümlerin satırlara dizilince tuttuğu yükseklik (tarayıcının sarma düzeniyle aynı hesap).
export function toplamBoy(bolumler: readonly (readonly Boy[])[], h: HucreBoyu, en: number): number {
  let toplam = 0;
  for (const raflar of bolumler) {
    let satirEni = 0, satirBoyu = 0;
    toplam += BOLUM_BASI;
    for (const r of raflar) {
      const d = dizilim(r, h, en - RAF_KENARI), re = Math.min(en, Math.max(EN_DAR_RAF, d.en + RAF_KENARI)), rb = d.boy + RAF_BASI + RAF_KENARI;
      if (satirEni > 0 && satirEni + RAF_ARASI + re > en) { toplam += satirBoyu + RAF_ARASI; satirEni = 0; satirBoyu = 0; }
      satirEni += (satirEni > 0 ? RAF_ARASI : 0) + re;
      satirBoyu = Math.max(satirBoyu, rb);
    }
    toplam += satirBoyu;
  }
  return toplam;
}

// Rafların hepsini açılışta (sayfanın kalan yerine), olmazsa bir ekran boyuna sığdıran en büyük göz; ona da sığmıyorsa en küçüğü ve
// sayfa kayar. Dokunmatikte ve dar ekranda göz parmakla seçilecek boyun altına inmez.
export function sigacakHucre(bolumler: readonly (readonly Boy[])[], yer: { en: number; kalan: number; ekran: number; parmak: boolean }): HucreBoyu {
  const adaylar = yer.parmak || yer.en < DAR_EKRAN ? HUCRE_BOYLARI.filter((h) => h.en >= PARMAK_EN) : HUCRE_BOYLARI;
  const sigan = (boy: number): HucreBoyu | undefined => adaylar.find((h) => toplamBoy(bolumler, h, yer.en) <= boy);
  return sigan(yer.kalan) ?? sigan(yer.ekran) ?? adaylar[adaylar.length - 1] ?? { en: 16, boy: 12 };
}

export const gozSayisi = (r: Boy): number => r.bolmeSayisi * r.katSayisi * r.gozSayisi;

export const gozIcerigi = (malzemeler: GozMalzemeleri): IcerikSatiri[] => malzemeler.map((m) => ({
  anahtar: `${String(m.malzemeId)}${Number(m.miktar) < 0 ? '-eksi' : ''}`, ad: m.ad ?? m.stokKodu ?? `Malzeme ${String(m.malzemeId)}`, kod: m.ad === null ? null : m.stokKodu, miktar: miktarMetni(Number(m.miktar), m.birim), goz: 1,
}));

// Rafın içi: malzeme başına toplam miktar ve kaç gözde durduğu; en çok gözde duran önce. Eksi bakiye artıdan düşülmez: iki gözden
// biri eksideyse toplam bunu gizler, eksi kendi satırında yazar.
export function rafIcerigi(gozler: ReadonlyMap<string, GozMalzemeleri>): IcerikSatiri[] {
  const t = new Map<string, { m: GozMalzemeleri[number]; miktar: number; goz: number }>();
  for (const malzemeler of gozler.values()) for (const m of malzemeler) {
    const a = `${String(m.malzemeId)}:${String(Number(m.miktar) < 0)}`, v = t.get(a);
    if (v) { v.miktar += Number(m.miktar); v.goz += 1; } else t.set(a, { m, miktar: Number(m.miktar), goz: 1 });
  }
  return [...t.values()].sort((a, b) => b.goz - a.goz || (a.m.ad ?? '').localeCompare(b.m.ad ?? '', 'tr'))
    .flatMap(({ m, miktar, goz }) => gozIcerigi([{ ...m, miktar: String(miktar) }]).map((s) => ({ ...s, goz })));
}

export const gozAdi = (r: Raf, y: GozYeri): string => gozKodu(r, y.bolme, y.kat, y.goz);
export const gozAnahtari = (y: GozYeri): string => hucreAnahtari(y.bolme, y.kat, y.goz);
export const doluMetni = (dolu: number | null, toplam: number): string => (dolu === null ? `${sayiMetni(toplam)} göz` : `${sayiMetni(dolu)}/${sayiMetni(toplam)} göz dolu`);
