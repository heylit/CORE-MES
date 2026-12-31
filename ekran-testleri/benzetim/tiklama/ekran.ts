import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page, Response } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { oturumDosyasi } from '../../yollar.ts';
import { ADRES } from './istemci.ts';
import { tesisGunu } from './hazirlik.ts';
import type { Hesap } from '../../hesaplar.ts';

// Ekrana dokunan ortak parça. Aranan düğme ya da alan yoksa hata EskimisSenaryo'dur: uygulamanın yanlış saydığı değil, senaryonun
// ekranı artık tanımadığı anlaşılır (T23, T24). Yanlış sayı yalnız SayiHatasi ile bildirilir.
export class EskimisSenaryo extends Error {}
// Düğmeye basıldı ama ekran sunucuya bir şey göndermedi. Sayımda karar sayınındır (Terminal.sayimBekle).
export class IstekGitmedi extends EskimisSenaryo {}
export class SayiHatasi extends Error {
  readonly beklenen: string;
  readonly gelen: string;
  constructor(ne: string, beklenen: string, gelen: string) {
    super(ne);
    this.beklenen = beklenen;
    this.gelen = gelen;
  }
}

export const BULMA_SURESI = 15_000;
// Ekran sunucudaki sayıyı kendi yenilemesiyle alır (terminal en geç bir dakikada); bu süre dolunca fark gerçek farktır (T19).
export const YENILENME_SURESI = 65_000;
const BASILI_TUTMA_MS = 1_600;

export interface Cihaz { sayfa: Page; baglam: BrowserContext; hatalar: string[] }

// Sunucunun 5xx cevabı kusurdur. Tek istisna: "meşgul" (503) denen istek ekranın yeniden sormasıyla sonuçlanırsa silinir; kişi hata görmemiştir.
export function sunucuHatasiYaz(hatalar: string[], c: Response): void {
  const yol = new URL(c.url()).pathname, kimlik = c.request().headers()['istek-kimligi'];
  if (!yol.includes('/api/')) return;
  const mesgul = `503 ${c.request().method()} ${yol}${kimlik === undefined ? '' : ` (istek ${kimlik})`}`;
  if (c.status() >= 500) { hatalar.push(c.status() === 503 ? mesgul : `${String(c.status())} ${c.request().method()} ${yol}`); return; }
  if (kimlik === undefined) return;
  for (let i = hatalar.indexOf(mesgul); i >= 0; i = hatalar.indexOf(mesgul)) hatalar.splice(i, 1);
}

export async function cihazAc(tarayici: Browser, hesap: Hesap, secenek: { istasyon?: string } & BrowserContextOptions = {}): Promise<Cihaz> {
  const { istasyon, ...ek } = secenek;
  const dosya = oturumDosyasi(hesap);
  const { kisiId } = JSON.parse(readFileSync(dosya, 'utf8')) as { kisiId: number };
  const baglam = await tarayici.newContext({
    baseURL: ADRES, storageState: dosya, viewport: { width: 1280, height: 1000 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce', ...ek,
  });
  // Karşılama ve tanıtım ekranı örter; kişi onları görmüş sayılır. İstasyon, tabletin bağlı olduğu yerdir.
  await baglam.addInitScript(({ id, gun, yer }) => {
    localStorage.setItem('tmi-performans', 'acik');
    localStorage.setItem(`tmi:tanitim:${String(id)}`, '1');
    localStorage.setItem('tmi.karsilama', `${String(id)}|${gun}`);
    if (yer !== null && localStorage.getItem('arkon:station') === null) localStorage.setItem('arkon:station', JSON.stringify(yer));
  }, { id: kisiId, gun: tesisGunu(), yer: istasyon ?? null });
  const sayfa = await baglam.newPage();
  sayfa.setDefaultTimeout(BULMA_SURESI);
  const hatalar: string[] = [];
  sayfa.on('pageerror', (h) => { hatalar.push(`sayfa: ${h.message.slice(0, 200)}`); });
  sayfa.on('response', (c) => { sunucuHatasiYaz(hatalar, c); });
  return { sayfa, baglam, hatalar };
}

export async function sayfaAc(sayfa: Page, yol: string, sure?: number): Promise<void> {
  await sayfa.goto(yol, { waitUntil: 'domcontentloaded', ...(sure === undefined ? {} : { timeout: sure }) });
}

// Bir süre dokunulmayan terminal uzak görünüme geçer ve düğmeleri örter; operatör ekrana dokunup döner.
async function uzakGorunumdenDon(sayfa: Page): Promise<void> {
  const uzak = sayfa.getByRole('dialog', { name: 'Uzak mod' });
  if (await uzak.count() === 0) return;
  await uzak.click({ timeout: 2_000 }).catch(() => undefined);
  await uzak.waitFor({ state: 'hidden', timeout: 2_000 }).catch(() => undefined);
}

export async function bekleGorunsun(ne: string, l: Locator, sure = BULMA_SURESI): Promise<Locator> {
  await uzakGorunumdenDon(l.page());
  const ilk = l.filter({ visible: true }).first();
  try {
    await ilk.waitFor({ state: 'visible', timeout: sure });
  } catch {
    throw new EskimisSenaryo(`"${ne}" ekranda yok`);
  }
  return ilk;
}

async function dokun(ne: string, is: () => Promise<void>): Promise<void> {
  try {
    await is();
  } catch (h) {
    throw new EskimisSenaryo(`"${ne}" ekranda ama kullanılamadı: ${(h instanceof Error ? h.message : String(h)).split('\n').slice(0, 6).join(' ').slice(0, 300)}`);
  }
}

export async function tikla(ne: string, l: Locator, sure = BULMA_SURESI): Promise<void> {
  const o = await bekleGorunsun(ne, l, sure);
  await dokun(ne, () => o.click({ timeout: sure }));
}

export async function basiliTut(ne: string, l: Locator): Promise<void> {
  const o = await bekleGorunsun(ne, l);
  await dokun(ne, () => o.click({ delay: BASILI_TUTMA_MS }));
}

export async function yaz(ne: string, l: Locator, deger: string): Promise<void> {
  const o = await bekleGorunsun(ne, l);
  await dokun(ne, () => o.fill(deger));
}

export async function sec(ne: string, l: Locator, deger: string | { label: string }): Promise<void> {
  const o = await bekleGorunsun(ne, l);
  await dokun(ne, async () => { await o.selectOption(deger); });
}

// Ekrandaki tutar: kuruşun yazılıp yazılmadığı biçimdir, karşılaştırılan sayıdır.
export function tutarOku(ne: string, metin: string | undefined): number {
  const n = Number(metin?.replace(/\./g, '').replace(',', '.') || NaN);
  if (Number.isNaN(n)) throw new EskimisSenaryo(`"${ne}" okunamadı`);
  return n;
}

export const dugme = (kok: Page | Locator, ad: string | RegExp): Locator =>
  kok.getByRole('button', typeof ad === 'string' ? { name: ad, exact: true } : { name: ad });

// Yalnız çıkarsa cevaplanan pencere (uyarı onayı): çıkmaması hata değildir.
export async function varsaTikla(l: Locator, sure = 1_500): Promise<boolean> {
  const ilk = l.filter({ visible: true }).first();
  try {
    await ilk.click({ timeout: sure });
    return true;
  } catch {
    return false;
  }
}

// Terminalin alt düğmesi. "Sıradaki işi aç" ve "Sıradaki işe geç" başka düğmedir: iş listesini açmaz, işi değiştirir.
const ISLER_DUGMESI = /^(İşler|Sıradaki)\s*\d*$/;

// Geniş ekranda liste yan panelde kart, dar ekranda pencerede tablo satırıdır. İş zaten ekrandaysa dokunulmaz, "zaten ekranda" döner.
export async function listedenSec(sayfa: Page, ne: string, metinler: readonly (string | RegExp)[]): Promise<'secildi' | 'zaten ekranda'> {
  await tikla('Sıradaki', dugme(sayfa, ISLER_DUGMESI));
  let satir = sayfa.locator('.tc-sk').or(sayfa.getByRole('dialog').locator('tbody tr'));
  for (const m of metinler) satir = satir.filter({ hasText: m });
  const o = await bekleGorunsun(ne, satir);
  if (await o.getAttribute('aria-pressed') === 'true') return 'zaten ekranda';
  await tikla(ne, satir);
  return 'secildi';
}

// "Bana gelen" listesinde kapalı satırın düğmesi satırın bütün teslimlerini alır ("Al, 2 malzeme"); açık satırda her kartın kendi düğmesi vardır.
export const AL_DUGMESI = /^Teslim al, |: Al(, \d+ malzeme)?$/;

// Stok yer değiştirmeden önce ekran bir kez sorar ("Teslim ediyor musunuz?", "Teslim alıyor musunuz?", 4868); operatör özeti görüp onaylar.
// Soruyu bilmeyen eski sürümde pencere çıkmaz, senaryo orada da koşar (E1).
export async function teslimiOnayla(sayfa: Page): Promise<void> {
  const p = sayfa.getByRole('dialog', { name: /^(Gönderiyor|Teslim ediyor|Teslim alıyor) musunuz\?$/ });
  if (!await p.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) return;
  await tikla('Teslim onayı', p.getByRole('button', { name: /^(?!Vazgeç$|Kapat$)/ }).last());
}

export async function pencereleriKapat(sayfa: Page): Promise<void> {
  for (let n = 0; n < 4 && await sayfa.getByRole('dialog').filter({ visible: true }).count() > 0; n += 1) {
    const kapat = sayfa.getByRole('dialog').filter({ visible: true }).last().getByRole('button', { name: 'Kapat', exact: true });
    if (!await varsaTikla(kapat, 700)) await sayfa.keyboard.press('Escape');
    await sayfa.waitForTimeout(300);
  }
}

const mesaj = (metin: string): string => {
  try { return String((JSON.parse(metin) as { mesaj?: unknown }).mesaj ?? metin).slice(0, 300); } catch { return metin.slice(0, 300); }
};

// Ekran cevap alamadığı isteği aynı istek kimliğiyle yeniden sorar; ilk istek hâlâ sürüyorsa ara cevap 503'tür. Kişinin gördüğü son
// cevaptır, karar da onundur. Yavaşlık gizlenmez: koşu çıktısına yazılır. Ekran yeniden sormazsa 503 son cevaptır ve adımı düşürür.
const YENIDEN_SORMA_SURESI = 12_000;
export async function sonCevap(ne: string, sayfa: Pick<Page, 'waitForResponse'>, ilk: Response, sure = YENIDEN_SORMA_SURESI): Promise<Response> {
  const kimlik = ilk.request().headers()['istek-kimligi'];
  let c = ilk;
  while (c.status() === 503 && kimlik !== undefined) {
    const sonraki = await sayfa.waitForResponse((x) => x.request().headers()['istek-kimligi'] === kimlik, { timeout: sure }).catch(() => null);
    if (sonraki === null) break;
    console.log(`YAVAŞ · ${ne} · ${new URL(c.url()).pathname} meşgul dedi, ekran yeniden sordu: ${String(sonraki.status())}`);
    c = sonraki;
  }
  return c;
}

// Tıklamanın sunucuya yazdığı istek: ret uygulamanın cevabıdır ve senaryoyu düşürür. 404 uç adının değiştiğini gösterir (E1).
// `soruyaDonen` red, ekranda onay penceresi açar ve çağıranın işidir.
export async function yazmayiBekle(ne: string, sayfa: Page, yol: RegExp, is: () => Promise<void>, soruyaDonen: (red: unknown) => boolean = () => false): Promise<unknown> {
  let gelen: Response | null = null;
  const bekleyen = sayfa.waitForResponse((c) => c.request().method() !== 'GET' && yol.test(new URL(c.url()).pathname), { timeout: BULMA_SURESI + BASILI_TUTMA_MS })
    .then((c) => { gelen = c; }, () => { /* aşağıda sorulur */ });
  await is();
  await bekleyen;
  const ilk = gelen as Response | null;
  if (ilk === null) throw new IstekGitmedi(`"${ne}" sunucuya istek göndermedi (${String(yol)})`);
  const c = await sonCevap(ne, sayfa, ilk);
  const metin = await c.text().catch(() => '');
  if (c.status() === 404) throw new EskimisSenaryo(`"${ne}": ${new URL(c.url()).pathname} yok (404)`);
  let govde: unknown = null;
  try { govde = JSON.parse(metin); } catch { /* boş gövde */ }
  if (!c.ok() && !soruyaDonen(govde)) throw new SayiHatasi(ne, 'kabul edilir', `${String(c.status())}: ${mesaj(metin)}`);
  // Terminal kaydının reddi 200 ile döner (arkon/kayitlar).
  const red = (govde as { reddedilen?: unknown } | null)?.reddedilen;
  if (Array.isArray(red) && red.length > 0 && !red.every(soruyaDonen)) throw new SayiHatasi(ne, 'kabul edilir', `reddedildi: ${JSON.stringify(red).slice(0, 300)}`);
  return govde;
}

// Ekrandaki sayı beklenene varana kadar okunur; süre dolunca son okunan değerle düşer.
export async function sayiyiBekle<T>(ne: string, beklenen: T, oku: () => Promise<T>, sure = YENILENME_SURESI): Promise<void> {
  const son = Date.now() + sure;
  const istenen = JSON.stringify(beklenen);
  let gelen = JSON.stringify(await oku());
  while (gelen !== istenen && Date.now() < son) {
    await new Promise((c) => setTimeout(c, 500));
    gelen = JSON.stringify(await oku());
  }
  if (gelen !== istenen) throw new SayiHatasi(ne, istenen, gelen);
}

// Bağlantı kopması. Tam kopukta tarayıcı sayfayı da, terminal açılış verisini de alamaz; yenilenen ekranın bekleyen kayıtla ne gösterdiği
// yalnız okuma geri gelip yazma hâlâ gitmezken görülür (zayıf bağlantı).
export interface Kopukluk { okumaGelsin(): Promise<void>; bagla(): Promise<void> }
export async function baglantiyiKes(baglam: BrowserContext): Promise<Kopukluk> {
  const veri = '**/api/**';
  await baglam.route(veri, async (r) => {
    if (r.request().method() === 'GET') await r.continue();
    else await r.abort('internetdisconnected');
  });
  await baglam.setOffline(true);
  return {
    okumaGelsin: () => baglam.setOffline(false),
    async bagla() { await baglam.unroute(veri); await baglam.setOffline(false); },
  };
}
