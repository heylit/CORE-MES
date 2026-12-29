import { SAYFALAR, acikModulDosyalari } from '#paylasilan/sayfalar.ts';
import type { Adim, Bolum, GosterimTanimi } from './tipler.ts';

export type * from './tipler.ts';

export function gosterimleriTopla(dosyalar: Record<string, unknown>, sayfalar: readonly { yol: string }[] = SAYFALAR): GosterimTanimi[] {
  const sahip = new Map<string, string>();
  const toplam: GosterimTanimi[] = [];
  for (const dosya of Object.keys(dosyalar).sort()) {
    const { gosterimler } = dosyalar[dosya] as { gosterimler?: unknown };
    if (!Array.isArray(gosterimler)) throw new Error(`Modül gösterim dizisi vermiyor (export const gosterimler): ${dosya}`);
    for (const g of gosterimler as GosterimTanimi[]) {
      if (!sayfalar.some((s) => s.yol === g.yol)) throw new Error(`Gösterimin yolu bir sayfa değil: ${g.yol} (${dosya})`);
      const onceki = sahip.get(g.ad);
      if (onceki !== undefined) throw new Error(`Aynı adla iki gösterim verildi: ${g.ad} (${onceki}, ${dosya})`);
      sahip.set(g.ad, dosya);
      toplam.push(g);
    }
  }
  return toplam;
}

export const tumGosterimler: readonly GosterimTanimi[] = gosterimleriTopla(
  acikModulDosyalari(import.meta.glob(['../../moduller/*/izle.ts', '!../../moduller/portal/**', '!../../moduller/mesaj/**'], { eager: true })),
);

// Açık sayfanın gösterimi listenin başındadır.
export function gorunenGosterimler(liste: readonly GosterimTanimi[], sayfalar: readonly { yol: string }[], islemler: readonly string[], bulunulan = ''): GosterimTanimi[] {
  const burada = (g: GosterimTanimi): number => Number(bulunulan === g.yol || bulunulan.startsWith(`${g.yol}/`));
  return liste.filter((g) => sayfalar.some((s) => s.yol === g.yol) && g.islemler.every((i) => islemler.includes(i))).sort((a, b) => burada(b) - burada(a));
}

// Süreler: okuma payı yazının boyundan, dokunma payı dokunuş sayısından.
export const KART_MS = 1700;
const OKUMA_ENAZ_MS = 2300;
const HARF_MS = 55;
const YER_MS = 900;
const EK_DOKUNUS_MS = 750;
export const TUTMA_MS = 1600;
const DOKUNMA_MS = 700;
export const TUS_MS = 90;
export const okumaSuresi = (a: Adim): number => YER_MS + Math.max(OKUMA_ENAZ_MS, a.metin.length * HARF_MS);
export function adimSuresi(a: Adim): number {
  if (a.eylem === undefined) return okumaSuresi(a);
  if (a.eylem === 'yaz') return okumaSuresi(a) + DOKUNMA_MS + a.deger.length * TUS_MS;
  if (a.eylem === 'sec' || a.eylem === 'dosya' || a.eylem === 'yapistir') return okumaSuresi(a) + DOKUNMA_MS;
  return okumaSuresi(a) + ((a.kez ?? 1) - 1 + (a.sonraki?.length ?? 0) + Number(a.ardindan !== undefined)) * EK_DOKUNUS_MS + (a.eylem === 'tut' ? TUTMA_MS : DOKUNMA_MS);
}
export const bolumSuresi = (b: Bolum): number => KART_MS + b.adimlar.reduce((t, a) => t + adimSuresi(a), 0);
export function dakikaSaniye(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}
