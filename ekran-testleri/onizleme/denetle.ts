import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KAYNAK_DESENI, OLCULER, kaynakIsareti } from './adim.ts';
import { commitVarMi, sha256 } from './kaynak.ts';

// Ön izleme klasörü gerçek uygulamadan mı çekilmiş (4252): kaynak, prototip diff'i, beş ölçü resim ve işaretli görüntüler.
// Elle çizilmiş sayfada kaynak işareti ve diff sha256'sı tutmaz. Arayüz ön bakışı ilk iş bunu koşar:
//   node ekran-testleri/onizleme/denetle.ts /mnt/project-files/<kart>/onizleme/cikti

export interface KaynakDosyasi { baslik: string; main: string; diffSha: string; adimlar: { ad: string; olculer: string[] }[] }

export interface Sonuc { hatalar: string[]; uyarilar: string[] }

// Görüntüde yalnız iki betik olur: kaydırma yerleri (JSON, [seçici, sol, üst] üçlüleri) ve bağlantı betiği. Desen JSON'un
// kendisine sıkı bağlıdır: dizinin içine ya da arkasına yazılan çağrı geçmez.
const KAY_BETIGI = /^<script>window\.__kay=\[(?:\["(?:[^"\\<]|\\.)*",\d+(?:\.\d+)?,\d+(?:\.\d+)?\](?:,(?=\[))?)*\]<\/script>$/;
const izinliBetik = (b: string): boolean => KAY_BETIGI.test(b) || b === '<script src="baglanti.js"></script>';

export function denetle(klasor: string, depo: string | null): Sonuc {
  const hatalar: string[] = [];
  const uyarilar: string[] = [];
  const kaynakYolu = join(klasor, 'kaynak.json');
  if (!existsSync(kaynakYolu)) return { hatalar: ['kaynak.json yok: ön izleme gercek-onizleme.spec.ts ile çekilmemiş'], uyarilar };
  let k: KaynakDosyasi;
  try { k = JSON.parse(readFileSync(kaynakYolu, 'utf8')) as KaynakDosyasi; } catch { return { hatalar: ['kaynak.json okunamadı'], uyarilar }; }
  const isaret = kaynakIsareti(k.main, k.diffSha);
  if (!KAYNAK_DESENI.test(isaret)) hatalar.push('kaynak.json: main ya da diffSha biçimi bozuk');
  const diffYolu = join(klasor, 'prototip.diff');
  if (!existsSync(diffYolu)) hatalar.push('prototip.diff yok');
  else if (sha256(readFileSync(diffYolu, 'utf8')) !== k.diffSha) hatalar.push('prototip.diff sha256 kaynak.json ile tutmuyor (diff sonradan değişmiş)');
  if (depo !== null && KAYNAK_DESENI.test(isaret) && !commitVarMi(depo, k.main)) uyarilar.push(`main ${k.main.slice(0, 9)} bu depoda yok (git fetch?)`);

  const goruntu = join(klasor, 'goruntu');
  const masaustuOlcusu = OLCULER.find((o) => o.cihaz === 'masaustu')?.ad;
  const telefonOlcusu = OLCULER.find((o) => o.cihaz === 'telefon')?.ad;
  for (const a of k.adimlar) {
    for (const o of a.olculer) if (!existsSync(join(klasor, 'resim', `${o}-${a.ad}.png`))) hatalar.push(`resim yok: ${o}-${a.ad}.png`);
    if (masaustuOlcusu !== undefined && a.olculer.includes(masaustuOlcusu) && !existsSync(join(goruntu, `${a.ad}.html`))) hatalar.push(`görüntü yok: ${a.ad}.html`);
    if (telefonOlcusu !== undefined && a.olculer.includes(telefonOlcusu) && !existsSync(join(goruntu, `${a.ad}-360.html`))) hatalar.push(`görüntü yok: ${a.ad}-360.html`);
  }
  if (!existsSync(goruntu)) return { hatalar: [...hatalar, 'goruntu/ klasörü yok'], uyarilar };
  for (const d of readdirSync(goruntu).filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(join(goruntu, d), 'utf8');
    const m = /<meta name="onizleme-kaynak" content="([^"]*)">/.exec(html);
    if (m?.[1] !== isaret) { hatalar.push(`${d}: kaynak işareti yok ya da kaynak.json ile tutmuyor`); continue; }
    if (d === 'index.html') continue;
    const yabanci = (html.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) ?? []).filter((b) => !izinliBetik(b));
    if (yabanci.length > 0) hatalar.push(`${d}: uygulama görüntüsünde elle eklenmiş betik var (${String(yabanci.length)})`);
    if (!html.includes('tc-')) uyarilar.push(`${d}: uygulamanın ortak bileşen sınıfı (tc-) yok`);
  }
  if (!existsSync(join(goruntu, 'index.html'))) hatalar.push('goruntu/index.html yok');
  return { hatalar, uyarilar };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const klasor = process.argv[2];
  if (klasor === undefined) { console.error('kullanım: node ekran-testleri/onizleme/denetle.ts <klasör>'); process.exit(2); }
  const depo = resolve(fileURLToPath(import.meta.url), '../../..');
  const s = denetle(klasor, existsSync(join(depo, '.git')) ? depo : null);
  for (const u of s.uyarilar) console.log(`UYARI ${u}`);
  for (const h of s.hatalar) console.log(`KIRMIZI ${h}`);
  console.log(s.hatalar.length === 0 ? 'ön izleme kaynağı: GEÇTİ' : `ön izleme kaynağı: KIRMIZI (${String(s.hatalar.length)})`);
  process.exit(s.hatalar.length === 0 ? 0 : 1);
}
