import { DIGER_BELGE_TURLERI, altSecimleri, secimMetni, type BelgeAltSecimi, type BelgeGrubu } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { BelgeTuru } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { BELGE_TURLERI, KULLANIMLAR } from './gosterim.ts';

// Tek listenin (5361) adresi `/cizimler?grup=&alt=`: menüden kalkan tür sayfalarının yer imleri ve bildirimleri buraya yönlenir.
export const LISTE_YOLU = '/cizimler';

const digerMi = (tur: string): tur is (typeof DIGER_BELGE_TURLERI)[number] => (DIGER_BELGE_TURLERI as readonly string[]).includes(tur);

export function belgeListesiYolu(tur: BelgeTuru): string {
  return digerMi(tur) ? `${LISTE_YOLU}?grup=diger&alt=${tur}` : `${LISTE_YOLU}?grup=${tur}`;
}
export const ARSIV_YOLU = `${LISTE_YOLU}?grup=arsiv`;

interface Gorunum { grup: BelgeGrubu; alt?: BelgeAltSecimi }
// Eski sayfanın açtığı liste: 3B modeller malzeme sekmesiyle, Diğer belgeler makine dokümanıyla açılıyordu.
const ESKI_SAYFALAR: Readonly<Record<string, Gorunum>> = {
  '/cizimler/teknik-resim': { grup: 'teknik-resim' },
  '/cizimler/3b-model': { grup: '3b-model', alt: 'malzeme' },
  '/cizimler/fotograf': { grup: 'fotograf' },
  '/cizimler/digerleri': { grup: 'diger', alt: 'makine' },
  '/cizimler/arsiv': { grup: 'arsiv' },
  ...Object.fromEntries(DIGER_BELGE_TURLERI.map((t) => [`/cizimler/${t}`, { grup: 'diger', alt: t } as const])),
};
export const ESKI_YOLLAR: readonly string[] = Object.keys(ESKI_SAYFALAR);

// Eski listenin kullanım süzgeci tür sütununun değerlerine çevrilir; öteki parametreler (arama, yeni belge) olduğu gibi kalır.
export function tekListeAdresi(yol: string, sorgu: string): string {
  const p = new URLSearchParams(sorgu);
  const g = ESKI_SAYFALAR[yol];
  const tur = p.get('tur') ?? '';
  const kullanim = p.get('kullanim') ?? '';
  p.delete('tur');
  p.delete('kullanim');
  if (g) {
    const alt = yol === '/cizimler/digerleri' && digerMi(tur) ? tur : g.alt;
    p.set('grup', g.grup);
    if (alt !== undefined) p.set('alt', alt);
  }
  const turler = BELGE_TURLERI.filter((t) => !g || g.grup === 'arsiv' || (g.grup === 'diger' ? digerMi(t) : t === g.grup));
  if (kullanim === 'orijinal' || (KULLANIMLAR as readonly string[]).includes(kullanim)) {
    p.set('turler', secimMetni({ haric: false, degerler: turler.map((t) => (kullanim === 'orijinal' ? t : `${t}:${kullanim}`)) }));
  }
  const metin = p.toString();
  return metin === '' ? LISTE_YOLU : `${LISTE_YOLU}?${metin}`;
}

export const altSecimi = (grup: BelgeGrubu, alt: string): BelgeAltSecimi | '' => altSecimleri(grup).find((a) => a === alt) ?? '';

// Yeni belge penceresinin türü; null: seçili gruptan anlaşılmaz, kişi seçer.
export function yeniBelgeTuru(grup: BelgeGrubu, alt: string): BelgeTuru | null {
  if (grup === 'diger') return DIGER_BELGE_TURLERI.find((t) => t === alt) ?? null;
  return grup === 'tumu' || grup === 'arsiv' ? 'teknik-resim' : grup;
}
