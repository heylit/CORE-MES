import kalinAdresi from '#paylasilan/pdf/yazi-tipleri/Carlito-Bold.ttf?url';
import normalAdresi from '#paylasilan/pdf/yazi-tipleri/Carlito-Regular.ttf?url';
import type { BelgeLogosu, YaziTipleri } from '#paylasilan/pdf/belge-pdf.ts';
import { satinAlmaFormGorunumu, type FormGorunumu, type FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';

// 4441 D8: ekrandaki kâğıt, PDF'i çizen yerleşimin kendisiyle (aynı ölçüm, aynı Carlito) hesaplanır; pencere bunu SVG olarak çizer.
// Yazı tipleri uygulamayla gelen dosyalardır (dış adres yok); ilk kâğıtta bir kez indirilir ve ekranda da aynı harflerle görünür.
export const KAGIT_YAZI_TIPI = 'CoreMesBelge';
let bekleyen: Promise<YaziTipleri> | null = null;

async function oku(adres: string): Promise<ArrayBuffer> {
  const c = await fetch(adres);
  if (!c.ok) throw new Error(`Belge yazı tipi alınamadı (${String(c.status)}).`);
  return c.arrayBuffer();
}

function yaziTipleri(): Promise<YaziTipleri> {
  bekleyen ??= Promise.all([oku(normalAdresi), oku(kalinAdresi)])
    .then(([normal, kalin]) => {
      // Ekranda harfler PDF'teki yazı tipiyle çizilsin; tarayıcı FontFace desteklemiyorsa genişlik yine PDF'tekidir (textLength).
      if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
        document.fonts.add(new FontFace(KAGIT_YAZI_TIPI, normal.slice(0), { weight: '400' }));
        document.fonts.add(new FontFace(KAGIT_YAZI_TIPI, kalin.slice(0), { weight: '700' }));
      }
      return { normal, kalin };
    })
    .catch((h: unknown) => { bekleyen = null; throw h; });
  return bekleyen;
}

const LOGO = /^data:image\/(png|jpeg);base64,(.+)$/;
export function logoVerisi(logo: string | null): BelgeLogosu | null {
  const m = LOGO.exec(logo ?? '');
  if (!m) return null;
  const ikili = atob(m[2] ?? '');
  return { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Uint8Array.from(ikili, (c) => c.charCodeAt(0)) };
}

/** Kâğıdın sayfaları; logo kâğıtta (data URL) çizilir, burada yalnız yerleşim için gömülür. */
export async function kagitGorunumu(kagit: Omit<FormKagidi, 'logo'>, logo: string | null): Promise<FormGorunumu> {
  return satinAlmaFormGorunumu({ ...kagit, logo: logoVerisi(logo) }, await yaziTipleri());
}
