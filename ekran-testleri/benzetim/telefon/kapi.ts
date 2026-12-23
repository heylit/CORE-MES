import { request, createServer } from 'node:http';
import { request as gizliRequest } from 'node:https';
import type { ClientRequest, IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders, Server } from 'node:http';

// Uygulama yalnız kendi adresindeki çerçevede açılır ve bir tarayıcıdaki bütün çerçeveler aynı çerezi paylaşır. Her cihaz için ayrı bir
// yerel kapı ikisini de çözer: oturum çerezi kapıda durur, çerçeve izni yalnız görünüm sayfasına açılır. Ürün kodu ve ayarı değişmez.
const YEREL = '127.0.0.1';
export const adres = (port: number): string => `http://${YEREL}:${String(port)}`;

// Uygulamanın dinlediği yer. Sertifika verilmişse uygulama yalnız HTTPS konuşur (kurulum/https.md); yalnız o sertifikaya güvenilir.
export interface Hedef { port: number; sertifika?: Buffer }
export const hedefAdresi = (h: Hedef): string => `${h.sertifika === undefined ? 'http' : 'https'}://${YEREL}:${String(h.port)}`;

export function hedefeIste(h: Hedef, o: { yol: string; yontem: string; basliklar: OutgoingHttpHeaders }, al: (r: IncomingMessage) => void): ClientRequest {
  const secenek = { host: YEREL, port: h.port, path: o.yol, method: o.yontem, headers: o.basliklar };
  return h.sertifika === undefined ? request(secenek, al) : gizliRequest({ ...secenek, ca: h.sertifika, allowPartialTrustChain: true }, al);
}

export type Cerezler = Map<string, string>;

export function cerezleriIsle(kap: Cerezler, satirlar: readonly string[] = []): void {
  for (const satir of satirlar) {
    const cift = satir.split(';')[0] ?? '';
    const n = cift.indexOf('=');
    if (n <= 0) continue;
    const ad = cift.slice(0, n).trim();
    const deger = cift.slice(n + 1).trim();
    if (deger === '' || /;\s*max-age=0\b/i.test(satir)) kap.delete(ad);
    else kap.set(ad, deger);
  }
}

// Kapı oturumu kendisi ekler; bu yüzden bu makinede açık başka bir sayfanın isteği içeri alınmaz (adres yeniden bağlama, siteler arası istek).
export function istekKabulMu(basliklar: IncomingHttpHeaders, port: number): boolean {
  if (basliklar.host !== `${YEREL}:${String(port)}`) return false;
  if (basliklar.origin !== undefined && basliklar.origin !== adres(port)) return false;
  const site = basliklar['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none' || (site === 'same-site' && basliklar['sec-fetch-dest'] === 'iframe');
}

export function istekBasliklari(gelen: IncomingHttpHeaders, kap: Cerezler, hedef: Hedef): OutgoingHttpHeaders {
  const b: OutgoingHttpHeaders = { ...gelen, host: `${YEREL}:${String(hedef.port)}` };
  delete b['cookie'];
  if (kap.size > 0) b['cookie'] = [...kap].map(([ad, deger]) => `${ad}=${deger}`).join('; ');
  if (gelen.origin !== undefined) b['origin'] = hedefAdresi(hedef);
  if (gelen.referer !== undefined) b['referer'] = `${hedefAdresi(hedef)}/`;
  return b;
}

export function cevapBasliklari(gelen: IncomingHttpHeaders, anaPort: number): OutgoingHttpHeaders {
  const b: OutgoingHttpHeaders = { ...gelen };
  delete b['set-cookie'];
  delete b['strict-transport-security'];
  const csp = gelen['content-security-policy'];
  if (typeof csp === 'string') b['content-security-policy'] = csp.replace(/frame-ancestors [^;]*/, `frame-ancestors ${adres(anaPort)}`);
  return b;
}

export function kapiAc(o: { port: number; hedef: Hedef; anaPort: number; cerezler: Cerezler }): Server {
  return createServer((istek, cevap) => {
    if (!istekKabulMu(istek.headers, o.port)) { cevap.writeHead(403); cevap.end(); return; }
    const ic = hedefeIste(o.hedef, { yol: istek.url ?? '/', yontem: istek.method ?? 'GET', basliklar: istekBasliklari(istek.headers, o.cerezler, o.hedef) }, (r) => {
      cerezleriIsle(o.cerezler, r.headers['set-cookie']);
      cevap.writeHead(r.statusCode ?? 502, cevapBasliklari(r.headers, o.anaPort));
      r.pipe(cevap);
    });
    ic.on('error', () => {
      if (!cevap.headersSent) cevap.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      cevap.end('Uygulama cevap vermiyor.');
    });
    // Çerçeve kapanınca açık kalan canlı bağlantı sunucuda da kapanır.
    cevap.on('close', () => { ic.destroy(); });
    istek.pipe(ic);
  });
}
