import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Ekran testlerinin tarayıcısı denemeden önce seçilir (4062). Playwright sürümü depoda sabittir ve kendi Chromium
// sürümünü bekler; yazar ortamında çoğu zaman başka sürümün Chromium'u kuruludur (bulut oturumu: /opt/pw-browsers).
// Seçilmeden koşunca her test "Executable doesn't exist" ile düşer ve teslimde hiç ekran ölçümü kalmaz (4054/4056).
// Tarayıcı indirilmez: dış istek yoktur, yalnız diskte olan aranır; bulunamazsa ekran adımı açık hatayla durur.

export type TarayiciSecimi =
  | { yol: string | null; kaynak: 'ortam' | 'playwright' | 'bulunan' }
  | { hata: string };

export interface TarayiciOrtami {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  ev: string;
  // Playwright'ın kendi tarayıcılarının kökü (PLAYWRIGHT_BROWSERS_PATH ya da varsayılan önbellek).
  kok: string;
  // Kurulu Playwright'ın beklediği başsız Chromium revizyonu; bilinmiyorsa null.
  revizyon: string | null;
  var: (yol: string) => boolean;
  klasorler: (yol: string) => string[];
}

const BASSIZ_ALT = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell', 'chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-win/headless_shell.exe', 'chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell'];
const TAM_ALT = ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'];

export function playwrightKoku(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, ev: string, paketKoku: string): string {
  const verilen = env['PLAYWRIGHT_BROWSERS_PATH']?.trim();
  if (verilen === '0') return join(paketKoku, 'node_modules', 'playwright-core', '.local-browsers');
  if (verilen) return verilen;
  if (platform === 'win32') return join(env['LOCALAPPDATA'] ?? join(ev, 'AppData', 'Local'), 'ms-playwright');
  if (platform === 'darwin') return join(ev, 'Library', 'Caches', 'ms-playwright');
  return join(env['XDG_CACHE_HOME'] ?? join(ev, '.cache'), 'ms-playwright');
}

// Revizyonu yüksek olan önce: aynı kökte birden çok sürüm varsa en yenisi.
function revizyonlu(o: TarayiciOrtami, onek: string, altlar: readonly string[]): string[] {
  const adlar = o.klasorler(o.kok)
    .filter((ad) => ad.startsWith(`${onek}-`) && /^\d+$/.test(ad.slice(onek.length + 1)))
    .sort((a, b) => Number(b.slice(onek.length + 1)) - Number(a.slice(onek.length + 1)));
  return adlar.flatMap((ad) => altlar.map((alt) => join(o.kok, ad, alt)));
}

function sistemAdaylari(o: TarayiciOrtami): string[] {
  if (o.platform === 'win32') {
    const kokler = [o.env['ProgramFiles'], o.env['ProgramFiles(x86)'], o.env['LOCALAPPDATA']].filter((k): k is string => Boolean(k));
    return kokler.flatMap((k) => [join(k, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(k, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]);
  }
  if (o.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];
}

export function tarayiciSec(o: TarayiciOrtami): TarayiciSecimi {
  const verilen = o.env['TMIV2_EKRAN_TARAYICI']?.trim();
  if (verilen) {
    return o.var(verilen)
      ? { yol: verilen, kaynak: 'ortam' }
      : { hata: `TMIV2_EKRAN_TARAYICI ile verilen tarayıcı yok: ${verilen}` };
  }
  if (o.revizyon !== null && o.var(join(o.kok, `chromium_headless_shell-${o.revizyon}`))) return { yol: null, kaynak: 'playwright' };
  const adaylar = [...revizyonlu(o, 'chromium_headless_shell', BASSIZ_ALT), ...revizyonlu(o, 'chromium', TAM_ALT), ...sistemAdaylari(o)];
  const bulunan = adaylar.find((y) => o.var(y));
  if (bulunan !== undefined) return { yol: bulunan, kaynak: 'bulunan' };
  return {
    hata: `ekran testleri için tarayıcı bulunamadı (Playwright'ın beklediği chromium_headless_shell-${o.revizyon ?? '?'} ${o.kok} altında yok; `
      + 'başka Chromium ya da Chrome da bulunamadı). TMIV2_EKRAN_TARAYICI ile kurulu Chromium ya da Chrome yolunu verin.',
  };
}

export function beklenenRevizyon(paketKoku: string): string | null {
  try {
    const b = JSON.parse(readFileSync(join(paketKoku, 'node_modules', 'playwright-core', 'browsers.json'), 'utf8')) as { browsers?: { name?: string; revision?: string }[] };
    return b.browsers?.find((x) => x.name === 'chromium-headless-shell')?.revision ?? null;
  } catch {
    return null;
  }
}

export function ekranTarayicisiSec(paketKoku: string, env: NodeJS.ProcessEnv = process.env): TarayiciSecimi {
  const ev = homedir();
  return tarayiciSec({
    env,
    platform: process.platform,
    ev,
    kok: playwrightKoku(env, process.platform, ev, paketKoku),
    revizyon: beklenenRevizyon(paketKoku),
    var: existsSync,
    klasorler: (yol) => {
      try {
        return readdirSync(yol);
      } catch {
        return [];
      }
    },
  });
}

export function secimSatiri(s: TarayiciSecimi): string {
  if ('hata' in s) return `KIRMIZI ekran: ${s.hata}`;
  if (s.kaynak === 'playwright') return "Ekran tarayıcısı: Playwright'ın kendi Chromium'u.";
  return `Ekran tarayıcısı: ${s.yol ?? ''} (${s.kaynak === 'ortam' ? 'TMIV2_EKRAN_TARAYICI' : "Playwright'ın beklediği sürüm yok, kurulu olan bulundu"}).`;
}
