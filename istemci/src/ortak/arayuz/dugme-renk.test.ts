// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ekran kökündeki "button { font: inherit; color: inherit }" sıfırlaması ortak düğmenin (.tc-dugme) tür rengini ezer:
// özgüllüğü (.kok button) .tc-dugme-birincil'den yüksektir, dolu mavi düğmede yazı çevrenin gri rengine döner (4547, 4572).
// Böyle bir sıfırlama ortak düğmeyi :not(:where(.tc-dugme)) ile dışarıda bırakmalıdır; :where özgüllüğü artırmaz.

const KOK = fileURLToPath(new URL('../..', import.meta.url));
const SIFIRLAMA_OZELLIGI = /^(font(-[a-z-]+)?|color)$/;

function renkEzenSifirlamalar(css: string): string[] {
  const temiz = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bulunan: string[] = [];
  for (const kural of temiz.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const bildirimler = (kural[2] ?? '').split(';').map((b) => b.trim()).filter(Boolean)
      .map((b) => { const i = b.indexOf(':'); return [b.slice(0, i).trim().toLowerCase(), b.slice(i + 1).trim().toLowerCase()] as const; });
    const yalnizSifirlama = bildirimler.length > 0 && bildirimler.every(([ad]) => SIFIRLAMA_OZELLIGI.test(ad));
    const renkDevralir = bildirimler.some(([ad, deger]) => ad === 'color' && deger === 'inherit');
    if (!yalnizSifirlama || !renkDevralir) continue;
    for (const secici of (kural[1] ?? '').split(',').map((s) => s.trim())) {
      if (/\s+button$/.test(secici)) bulunan.push(secici);
    }
  }
  return bulunan;
}

function cssDosyalari(klasor: string): string[] {
  return readdirSync(klasor).flatMap((ad) => {
    const yol = join(klasor, ad);
    if (statSync(yol).isDirectory()) return cssDosyalari(yol);
    return yol.endsWith('.css') ? [yol] : [];
  });
}

describe('ortak dugme yazi rengi (4572)', () => {
  it('denetim kendi ornegini yakalar, dislayani ve ozel dugme kuralini gecirir', () => {
    expect(renkEzenSifirlamalar('.kok button, .kok input{ font:inherit; color:inherit; }')).toEqual(['.kok button']);
    expect(renkEzenSifirlamalar('.kok button:not(:where(.tc-dugme)) { color: inherit; }')).toEqual([]);
    expect(renkEzenSifirlamalar('.sekme button { color: inherit; border: 0; }')).toEqual([]);
  });

  it('hicbir ekran kokunde ortak dugmenin rengini ezen dugme sifirlamasi yok', () => {
    const bulunan = cssDosyalari(KOK).flatMap((dosya) =>
      renkEzenSifirlamalar(readFileSync(dosya, 'utf8')).map((s) => `${relative(KOK, dosya)}: ${s}`));
    expect(bulunan).toEqual([]);
  });
});
