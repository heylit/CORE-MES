import type { Page } from '@playwright/test';

// Sayfanın o anki DOM'u, uygulama betiği olmadan: CSS ve yazı tipleri gömülü, girişlerin değeri ve kaydırma yeri korunur.
// Görüntü dışarıdan bir şey istemez; yalnız kendi klasöründeki app.css ve baglanti.js'e bağlanır.

// css: sayfanın stil sayfaları ayrı ayrı; çağıran adımlar boyunca birleştirir (sonradan yüklenen modül CSS'i kaybolmasın).
export interface Goruntu { html: string; css: string[] }

export async function goruntuAl(sayfa: Page, isaret: string, onbellek: Map<string, string>): Promise<Goruntu> {
  const ham = await sayfa.evaluate(() => {
    const css = [...document.styleSheets].map((s) => { try { return [...s.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } });
    document.querySelectorAll('input,textarea').forEach((e) => { e.setAttribute('value', (e as HTMLInputElement).value); });
    document.querySelectorAll('textarea').forEach((e) => { e.textContent = e.value; });
    document.querySelectorAll('select').forEach((s) => { [...s.options].forEach((o) => { if (o.selected) o.setAttribute('selected', ''); }); });
    const kay: [string, number, number][] = [];
    let n = 0;
    document.querySelectorAll('*').forEach((e) => {
      if (e.scrollLeft > 0 || e.scrollTop > 0) { n += 1; e.setAttribute('data-onizleme-kay', String(n)); kay.push([`[data-onizleme-kay="${String(n)}"]`, e.scrollLeft, e.scrollTop]); }
    });
    const k = document.documentElement.cloneNode(true) as HTMLElement;
    k.querySelectorAll('script,link[rel=stylesheet],style,link[rel=modulepreload],link[rel=preload]').forEach((e) => { e.remove(); });
    // Satır içi olay öznitelikleri de betiktir.
    k.querySelectorAll('*').forEach((e) => { for (const a of [...e.attributes]) if (a.name.startsWith('on')) e.removeAttribute(a.name); });
    return { html: k.outerHTML, css, kay };
  });

  const adres = new URL(sayfa.url()).origin;
  const veriAdresi = async (yol: string, tur: string): Promise<string> => {
    const tam = new URL(yol, adres).toString();
    const eski = onbellek.get(tam);
    if (eski !== undefined) return eski;
    const c = await sayfa.request.get(tam);
    const veri = `data:${c.headers()['content-type'] ?? tur};base64,${(await c.body()).toString('base64')}`;
    onbellek.set(tam, veri);
    return veri;
  };

  const css: string[] = [];
  for (let sayfaCss of ham.css) {
    for (const eslesme of new Set(sayfaCss.match(/url\("?([^")]+\.(?:woff2?|ttf|otf|png|svg|jpe?g|webp))"?\)/g) ?? [])) {
      const yol = /url\("?([^")]+)"?\)/.exec(eslesme)?.[1];
      if (yol === undefined || yol.startsWith('data:')) continue;
      sayfaCss = sayfaCss.split(eslesme).join(`url("${await veriAdresi(yol, 'application/octet-stream')}")`);
    }
    css.push(sayfaCss);
  }

  let html = ham.html;
  for (const eslesme of new Set(html.match(/<img[^>]*\ssrc="(\/[^"]+)"/g) ?? [])) {
    const yol = /\ssrc="([^"]+)"/.exec(eslesme)?.[1];
    if (yol === undefined) continue;
    html = html.split(`src="${yol}"`).join(`src="${await veriAdresi(yol, 'image/png')}"`);
  }

  const bas = `<meta name="onizleme-kaynak" content="${isaret}"><link rel="stylesheet" href="app.css">`
    + `<script>window.__kay=${JSON.stringify(ham.kay)}</script><script src="baglanti.js"></script>`;
  return { html: `<!DOCTYPE html>${html.replace('</head>', `${bas}</head>`)}`, css };
}
