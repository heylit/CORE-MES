import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { text as metin } from 'node:stream/consumers';
import { kosuEngeli } from '../ayar.ts';
import { HESAP_DOSYASI } from '../../yollar.ts';
import type { Hesap } from '../../hesaplar.ts';
import { CIHAZLAR } from './cihazlar.ts';
import { adres, cerezleriIsle, hedefAdresi, hedefeIste, istekBasliklari, kapiAc } from './kapi.ts';
import type { Cerezler, Hedef } from './kapi.ts';
import { gorunumSayfasi } from './sayfa.ts';

// Yan yana telefon ve tablet: her çerçevede ayrı kişi, gerçek uygulama. Uygulama ayrıca açık olmalıdır (npm run gelistir:sunucu -- --arayuz
// ya da deneme kurulumu); hesaplar npm run ekran:hazirla ile gelir. Yalnız TMIV2_ORTAM=test sunucuya ve yalnız bu makineden bağlanır.
const ANA_PORT = 4200;

function sor(hedef: Hedef, yol: string, o: { govde?: unknown; cerezler?: Cerezler } = {}): Promise<{ kod: number; cerezler: string[]; json: unknown }> {
  return new Promise((tamam, hata) => {
    const basliklar = istekBasliklari({ origin: hedefAdresi(hedef), 'content-type': 'application/json' }, o.cerezler ?? new Map(), hedef);
    const istek = hedefeIste(hedef, { yol, yontem: o.govde === undefined ? 'GET' : 'POST', basliklar }, (r) => {
      metin(r).then((m) => { tamam({ kod: r.statusCode ?? 0, cerezler: r.headers['set-cookie'] ?? [], json: r.statusCode === 200 ? JSON.parse(m) : null }); }).catch(hata);
    });
    istek.on('error', hata);
    istek.end(o.govde === undefined ? undefined : JSON.stringify(o.govde));
  });
}

async function gir(hedef: Hedef, hesap: Hesap, parola: string): Promise<Cerezler> {
  const c = await sor(hedef, '/api/oturum/giris', { govde: { kullaniciAdi: hesap, parola } });
  if (c.kod !== 200) throw new Error(`${hesap} giremedi (${String(c.kod)}). Örnek veriyi yenileyin: npm run ekran:hazirla`);
  const kap: Cerezler = new Map();
  cerezleriIsle(kap, c.cerezler);
  return kap;
}

// Bu betiğin ortamı test olabilir ama kapıda başka bir kurulum dinliyor olabilir; son söz sunucunun kendisinindir.
export async function sunucuTestMi(hedef: Hedef, yonetici: Cerezler): Promise<void> {
  const { json } = await sor(hedef, '/api/saglik/ayrinti', { cerezler: yonetici });
  const ortam = (json as { ortam?: unknown } | null)?.ortam;
  if (ortam !== 'test') throw new Error(`Cihaz görünümü yalnız test ortamında açılır; ${hedefAdresi(hedef)} ortamı: ${typeof ortam === 'string' ? ortam : 'okunamadı'}.`);
}

const dinle = (s: Server, port: number): Promise<void> => new Promise((tamam, hata) => {
  s.once('error', hata);
  s.listen(port, '127.0.0.1', () => { tamam(); });
});

export async function gorunumuAc(env: Record<string, string | undefined>, anaPort = ANA_PORT): Promise<Server[]> {
  kosuEngeli(env);
  if (env['TMIV2_ORTAM']?.trim() !== 'test') throw new Error('Cihaz görünümü yalnız TMIV2_ORTAM=test ile açılır.');
  const sertifika = env['TMIV2_HTTPS_SERTIFIKA']?.trim() ?? '';
  const hedef: Hedef = { port: Number(env['TMIV2_ARAYUZ_PORT']?.trim() || '4101'), ...(sertifika === '' ? {} : { sertifika: readFileSync(sertifika) }) };
  const { parola } = JSON.parse(readFileSync(HESAP_DOSYASI, 'utf8')) as { parola: string };
  await sunucuTestMi(hedef, await gir(hedef, 'ornek.yonetici', parola));
  return await kapilariAc(hedef, parola, anaPort);
}

export async function kapilariAc(hedef: Hedef, parola: string, anaPort: number): Promise<Server[]> {
  const acilan: Server[] = [];
  const ac = async (s: Server, port: number): Promise<void> => { await dinle(s, port); acilan.push(s); };
  try {
    const cihazlar = [];
    for (const [n, cihaz] of CIHAZLAR.entries()) {
      const port = anaPort + 1 + n;
      await ac(kapiAc({ port, hedef, anaPort, cerezler: await gir(hedef, cihaz.hesap, parola) }), port);
      cihazlar.push({ cihaz, port });
    }
    const sayfa = gorunumSayfasi(cihazlar);
    await ac(createServer((_istek, cevap) => { cevap.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); cevap.end(sayfa); }), anaPort);
    return acilan;
  } catch (h) {
    // Bir kapı doluysa öncekiler oturumla açık kalmaz.
    for (const s of acilan) s.close();
    throw h;
  }
}

if (import.meta.main) {
  gorunumuAc(process.env).then(() => { console.log(`Cihaz görünümü: ${adres(ANA_PORT)} (kapatmak için Ctrl+C)`); }, (h: unknown) => {
    console.error(h instanceof Error ? h.message : String(h));
    process.exitCode = 1;
  });
}
