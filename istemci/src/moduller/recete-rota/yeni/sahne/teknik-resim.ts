import type { MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { dikdortgen, enAzBoy, type Dikdortgen, type Nokta } from './resim.ts';

// Stüdyonun Teknik resim sekmesi (3846): ürünün yayındaki teknik resminden bir bölge seçilir ve Resim sekmesinde işaretlenip adıma eklenir.
// Bu dosya saf hesaptır; koordinatlar çizilen sayfanın pikselidir.

export type TeknikResimBicimi = 'pdf' | 'resim';
export interface TeknikResim { belgeId: number; revizyonId: number; ad: string; rev: string; bicim: TeknikResimBicimi; dosyaAdi: string }

const RESIM_TURLERI = new Set(['png', 'jpeg', 'webp']);

// Yalnız yayındaki revizyon atölyede geçerlidir; taslak ya da eskimiş revizyon talimata girmez. DXF gibi çizilemeyen biçimler listelenmez.
export function yayindakiTeknikResimler(c: MalzemeBelgeleriCevabi): TeknikResim[] {
  const sonuc: TeknikResim[] = [];
  for (const b of c.belgeler) {
    if (b.tur !== 'teknik-resim') continue;
    const r = b.revizyonlar.find((x) => x.durum === 'yayinda');
    if (r === undefined) continue;
    const bicim: TeknikResimBicimi | null = r.dosyaTuru === 'pdf' ? 'pdf' : RESIM_TURLERI.has(r.dosyaTuru) ? 'resim' : null;
    if (bicim === null) continue;
    sonuc.push({ belgeId: b.id, revizyonId: r.id, ad: b.resimNo === null ? b.ad : `${b.ad} (${b.resimNo})`, rev: r.revKodu ?? r.antetRev ?? r.harf, bicim, dosyaAdi: r.dosyaAdi });
  }
  return sonuc;
}

// Çizilemeyen biçimde yayında teknik resim varsa söylenir (sekme boş kalınca nedeni bilinsin).
export const cizilemeyenVarMi = (c: MalzemeBelgeleriCevabi): boolean =>
  c.belgeler.some((b) => b.tur === 'teknik-resim' && b.revizyonlar.some((r) => r.durum === 'yayinda' && r.dosyaTuru !== 'pdf' && !RESIM_TURLERI.has(r.dosyaTuru)));

export const YAKINLIKLAR = [1, 2, 4] as const;
export type Yakinlik = (typeof YAKINLIKLAR)[number];

// Sayfa bu cihazda yüksek çözünürlükte bir kez çizilir; bölge bu çizimden kesilir. Uzun kenar en çok bu kadar piksel olur.
export const CALISMA_KENARI = 4096;
export const calismaOlcegi = (en: number, boy: number): number => CALISMA_KENARI / Math.max(en, boy, 1);

// Sürüklenen bölge sayfanın içinde kalır; çok küçük bölge seçilmez.
export function bolgeSec(bas: Nokta, son: Nokta, sayfa: { en: number; boy: number }): Dikdortgen | { hata: string } {
  const k = dikdortgen(bas, son, 'serbest', sayfa);
  const enAz = enAzBoy(sayfa.en, sayfa.boy);
  if (k.en < enAz || k.boy < enAz) return { hata: 'Bölge seçmek için resmin üzerinde bir alan sürükleyin.' };
  return { x: Math.round(k.x), y: Math.round(k.y), en: Math.round(k.en), boy: Math.round(k.boy) };
}

const dosyaAdiParcasi = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'teknik-resim';

export const bolgeAdi = (t: TeknikResim, sayfa: number | null): string =>
  `${dosyaAdiParcasi(t.ad)}-rev${dosyaAdiParcasi(t.rev)}${sayfa === null ? '' : `-s${String(sayfa)}`}-bolge.png`;
