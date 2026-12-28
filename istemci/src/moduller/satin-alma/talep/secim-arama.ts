import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type { AcikEmirlerCevabi, ProjeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { AramaliSecenek } from '../../../ortak/arayuz/index.ts';

// Talep formunun üretim emri ve proje araması (5441). Yazılan her sözcük aranır, sıra ve Türkçe harf gözetilmez: "mil 024" ve "isik" de bulur.
export interface EmirSecenegi {
  deger: string;
  baslik: string;
  no: AcikEmirlerCevabi['emirler'][number]['emirNo'];
  parca: string;
  proje: string | null;
  musteriTermini: string | null;
}
export type ProjeSecenegi = ProjeSecenekleriCevabi['projeler'][number];
export interface AramaSonucu { secenekler: AramaliSecenek[]; uyanlar: ReadonlySet<string> }

const sozcukler = (ara: string): string[] => aramaSade(ara).split(/\s+/).filter(Boolean);
const eksikler = (l: readonly string[], metin: string): string[] => { const m = aramaSade(metin); return l.filter((s) => !m.includes(s)); };

// Numarası yazılanla aynı olan en üsttedir: "024" yazıp Enter'a basan, o emrin "024/7" partisini seçmesin.
const tamUstte = <T>(l: readonly T[], no: (x: T) => string, ara: string): T[] => {
  const a = aramaSade(ara.trim());
  return a === '' ? [...l] : [...l.filter((x) => aramaSade(no(x)) === a), ...l.filter((x) => aramaSade(no(x)) !== a)];
};

// Liste ilk 150 satırı çizer; aranmıyorken seçili başta durmazsa sınırın dışında kalır ve Enter seçimi boşaltır.
const seciliUstte = <T>(l: readonly T[], ara: string, secili: (x: T) => boolean): T[] =>
  (ara.trim() !== '' ? [...l] : [...l.filter(secili), ...l.filter((x) => !secili(x))]);

export function emirAra(emirler: readonly EmirSecenegi[], ara: string, deger = ''): AramaSonucu {
  const l = sozcukler(ara);
  const sirali = seciliUstte(tamUstte(emirler, (e) => e.no, ara), ara, (e) => e.deger === deger);
  const alt = (e: EmirSecenegi) => [e.parca, e.proje].filter(Boolean).join(' · ');
  return {
    secenekler: sirali.map((e) => ({ deger: e.deger, baslik: e.no, ...(alt(e) === '' ? {} : { alt: alt(e) }) })),
    uyanlar: new Set(sirali.filter((e) => eksikler(l, `${e.no} ${alt(e)}`).length === 0).map((e) => e.deger)),
  };
}

const GOSTERILEN_MALZEME = 2;

// Proje kod, ad ve müşteriyle; bunlarda geçmeyen sözcükler tek bir malzemede birlikte aranır. Eşleşen malzeme satırda önce yazar.
export function projeAra(projeler: readonly ProjeSecenegi[], ara: string, deger = ''): AramaSonucu {
  const l = sozcukler(ara);
  const uyanlar = new Set<string>();
  const secenekler = seciliUstte(tamUstte(projeler, (p) => p.kod, ara), ara, (p) => String(p.id) === deger).map((p) => {
    const kalan = eksikler(l, `${p.kod} ${p.ad} ${p.musteri ?? ''}`);
    const malzemeler = (p.malzemeler ?? []).map((m) => `${m.kod} ${m.ad}`.trim());
    const eslesen = kalan.length === 0 ? [] : malzemeler.filter((m) => eksikler(kalan, m).length === 0);
    if (kalan.length === 0 || eslesen.length > 0) uyanlar.add(String(p.id));
    const gosterilen = [...new Set([...eslesen, ...malzemeler])].slice(0, GOSTERILEN_MALZEME);
    const gizli = malzemeler.length - gosterilen.length;
    const alt = [p.musteri ?? null, ...gosterilen, gizli > 0 ? `+${String(gizli)} malzeme` : null].filter(Boolean).join(' · ');
    return { deger: String(p.id), baslik: `${p.kod} · ${p.ad}`, ...(alt === '' ? {} : { alt }) };
  });
  return { secenekler, uyanlar };
}
