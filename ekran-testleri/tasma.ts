import type { Page } from '@playwright/test';

// Dar ekran taşma ölçüsü (4621 madde 3): Arayüz geri dönmelerinin çoğu 360 ve 360 %130'da yatay taşma ve kırpılan metindi;
// teslim resmi çekilirken makine ölçer, teslim-denetle kırmızı verir. Ana içerik kendi kaydırdığı için belge genişliği taşmayı
// göstermez (dar-tasma.spec.ts); iki ölçü birlikte alınır.
export interface TasmaOlcusu {
  pencere: number;
  // Belge ya da ana içerik (main.tc-kabuk-icerik) pencereden ya da kendi kutusundan kaç px geniş; 0 taşma yok.
  belgeFazla: number;
  anaFazla: number;
  // Kendi metni kutusuna sığmayıp gizlenen öğeler (ilk 10). title taşıyan öğe sayılmaz: tam metin ipucunda okunur. Yalnız ekran
  // okuyucu için gizlenen etiket (1 px kutu, clip-path; temel.css tc-gizli-etiket kalıbı) görünür metin değildir, sayılmaz.
  kirpilan: { etiket: string; metin: string }[];
}

export function tasmaOlc(page: Page): Promise<TasmaOlcusu> {
  return page.evaluate(() => {
    const kok = document.documentElement;
    const govde = document.body;
    const pencere = window.innerWidth;
    const belgeFazla = Math.max(0, Math.max(kok.scrollWidth, govde.scrollWidth) - pencere);
    const ana = document.querySelector('main.tc-kabuk-icerik');
    const anaFazla = ana ? Math.max(0, ana.scrollWidth - ana.clientWidth) : 0;
    const kirpilan: { etiket: string; metin: string }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      if (kirpilan.length >= 10) break;
      if (el.scrollWidth <= el.clientWidth + 1 || el.clientWidth <= 1 || el.clientHeight <= 1) continue;
      const stil = getComputedStyle(el);
      if (stil.overflowX !== 'hidden' && stil.overflowX !== 'clip') continue;
      if (stil.clipPath !== 'none' || (stil.clip !== '' && stil.clip !== 'auto')) continue;
      if (stil.visibility === 'hidden' || el.closest('[title],[aria-hidden="true"]')) continue;
      const metin = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(' ').trim();
      if (metin === '') continue;
      const sinif = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean)[0] : undefined;
      kirpilan.push({ etiket: el.tagName.toLowerCase() + (sinif ? `.${sinif}` : ''), metin: metin.slice(0, 40) });
    }
    return { pencere, belgeFazla, anaFazla, kirpilan };
  });
}
