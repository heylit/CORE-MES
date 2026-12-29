import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { FrameLocator, Page } from '@playwright/test';
import type { GosterimTanimi } from '../istemci/src/ortak/gosterim/tipler.ts';
import { ADRES, expect, test, yazi130 } from './ortak.ts';
import { gosterimiYap } from './gosterim-ortak.ts';
import type { GosterimCevabi } from './gosterim-sema.ts';

// 5207: her gösterimin geçtiği ortak denemeler. Gösterimin kendi testi yalnız hesabı ve tanımı verir.

// Oynatıcısız çerçeve: örnek ekranı yalnız test sürer.
export async function ornekEkran(page: Page, tanim: GosterimTanimi, bolum: number, profil: string): Promise<FrameLocator> {
  await page.route('**/gosterim-deneme', (r) => r.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="tr"><body style="margin:0"><iframe title="Örnek" src="/gosterim.html" data-gosterim="${tanim.ad}" data-bolum="${String(bolum)}" data-profil="${profil}" style="border:0;width:100vw;height:100vh;display:block"></iframe></body></html>`,
  }));
  await page.goto(`${ADRES}/gosterim-deneme`);
  return page.frameLocator('iframe');
}
export const kayitlar = (f: FrameLocator): Promise<GosterimCevabi[]> => f.locator('body').evaluate(() => (window as unknown as { tmiGosterimKayitlari?: GosterimCevabi[] }).tmiGosterimKayitlari ?? []);

// Açık sayfanın gösterimi listede ilk sıradadır; sayfanın birden çok gösterimi varsa `baslik` seçer.
export async function yardimdanAc(page: Page, dugme: string | RegExp, baslik?: string): Promise<void> {
  await page.keyboard.press('F1');
  const yardim = page.getByRole('dialog', { name: 'Yardım ve rehber' });
  const konu = yardim.locator('.tc-izle-konu').filter({ hasText: baslik ?? '' }).first();
  await konu.getByRole('button', { name: /^Bölümler: / }).click();
  await konu.getByRole('button', { name: dugme }).first().click();
}
export const oynatici = (page: Page, tanim: GosterimTanimi) => page.getByRole('dialog', { name: `Gösterim: ${tanim.baslik}` });

// Hedef ekranda görünür; balon onu örtmez, sahnenin dışına taşmaz.
const balonKusuru = (page: Page): Promise<string | null> => page.evaluate(() => {
  const k = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
  const balon = k('.tc-gst-balon'), isik = k('.tc-gst-isik'), sahne = k('.tc-gst-sahne');
  if (balon === null || isik === null || sahne === null) return null;
  const metin = document.querySelector('.tc-gst-balon')?.textContent ?? '';
  // Işık çerçevesi düğmenin 8 px dışındadır. Ekrandan uzun yer bütünüyle sığmaz.
  const sigar = isik.height - 16 <= sahne.height;
  if (isik.left + 8 < sahne.left - 1 || isik.right - 8 > sahne.right + 1 || sigar && (isik.top + 8 < sahne.top - 1 || isik.bottom - 8 > sahne.bottom + 1)) return `hedef ekranın dışında: ${metin}`;
  // Açılan menünün ya da listenin kenarında yarım kalan hedef de görünmüyor sayılır.
  const cerceve = document.querySelector('iframe'), belge = cerceve?.contentDocument;
  if (cerceve && belge) {
    const c = cerceve.getBoundingClientRect(), yakin = (a: number, b: number) => Math.abs(a - b) < 1.5;
    const oran = c.width / belge.documentElement.clientWidth;
    const hedef = [...belge.querySelectorAll('body *')].find((e) => {
      const r = e.getBoundingClientRect();
      return yakin(c.left + r.left * oran, isik.left + 8) && yakin(c.top + r.top * oran, isik.top + 8) && yakin(r.width * oran, isik.width - 16) && yakin(r.height * oran, isik.height - 16);
    });
    // Kısa telefonda yer yetmezse uzun hedefin yalnız başı görünür.
    if (hedef !== undefined) {
      const h = hedef.getBoundingClientRect(), ust = belge.elementFromPoint(h.x + h.width / 2, h.y + Math.min(h.height / 2, 24));
      if (h.height <= belge.documentElement.clientHeight && ust !== null && !hedef.contains(ust) && !ust.contains(hedef)) return `hedefin üstünde başka şey var (${ust.className}): ${metin}`;
    }
    for (let kutu = hedef?.parentElement ?? null; hedef !== undefined && kutu !== null; kutu = kutu.parentElement) {
      const h = hedef.getBoundingClientRect(), r = kutu.getBoundingClientRect();
      if (/^(auto|scroll)$/.test(getComputedStyle(kutu).overflowY) && h.height <= r.height && (h.top < r.top - 2 || h.bottom > r.bottom + 2)) return `hedef kutusunda yarım: ${metin}`;
      if (getComputedStyle(kutu).position === 'fixed') break;
    }
  }
  const en = Math.min(balon.right, isik.right - 8) - Math.max(balon.left, isik.left + 8), boy = Math.min(balon.bottom, isik.bottom - 8) - Math.max(balon.top, isik.top + 8);
  if (en > 1 && boy > 1) return `balon hedefi örtüyor: ${metin}`;
  return balon.left < 0 || balon.right > window.innerWidth + 1 || balon.top < sahne.top - 1 || balon.bottom > sahne.bottom + 1 ? `balon taşıyor: ${metin}` : null;
});

// Sunucunun uçları ayrı süreçte yüklenir: Playwright'ın dönüştürücüsü yüzlerce sunucu dosyasını koşucular arasında yarışarak
// dönüştürünce arada yarım modül okuyor, test sebepsiz düşüyordu.
async function semaKusurlari(kayit: readonly GosterimCevabi[]): Promise<string[]> {
  const surec = promisify(execFile)(process.execPath, [fileURLToPath(new URL('./gosterim-sema.ts', import.meta.url))], { maxBuffer: 16 * 1024 * 1024 });
  surec.child.stdin?.end(JSON.stringify(kayit));
  return JSON.parse((await surec).stdout) as string[];
}

const UZUN_ADIM = 16;
// yerlesti: sayfanın açılışta cihaza kendi yazdığı kayıtlar bitene dek bekler.
export function gosterimTestleri(tanim: GosterimTanimi, yerlesti?: (page: Page) => Promise<void>): void {
  test('adımlar örnek ekranda gerçek tıklamayla yürür; örnek cevaplar sunucunun şemasına uyar, istek dışarı çıkmaz', async ({ page }, bilgi) => {
    test.setTimeout(90_000);
    const disari: string[] = [];
    page.on('request', (r) => { if (/\/api\//.test(r.url()) || !r.url().startsWith(ADRES) && !/^(data|blob):/.test(r.url())) disari.push(`${r.method()} ${r.url()}`); });
    const profil = bilgi.project.name === 'g360' ? 'telefon' : 'tam';
    let f = await ornekEkran(page, tanim, 0, profil);
    await gosterimiYap(f, tanim);
    const hepsi = await kayitlar(f);
    // Her bölüm hazır örnekle de açılır: başlangıcı, öncekinin bıraktığı hâldir.
    for (let b = 1; b < tanim.bolumler.length; b += 1) {
      f = await ornekEkran(page, tanim, b, profil);
      await gosterimiYap(f, { ...tanim, hazir: [...tanim.hazir, ...tanim.bolumler[b - 1]!.son], bolumler: [tanim.bolumler[b]!] });
      hepsi.push(...await kayitlar(f));
    }
    expect(disari).toEqual([]);
    expect(await semaKusurlari(hepsi)).toEqual([]);
  });

  // Uzun gösterim CI makinesinde süre sınırına dayanıyordu: her bölümü ayrı denemede yürür. Deneme sonraki bölümün başlığını görünce biter,
  // bölümler arası geçiş de denenmiş olur.
  const uzun = tanim.bolumler.length > 1 && tanim.bolumler.reduce((t, b) => t + b.adimlar.length, 0) > UZUN_ADIM;
  const parcalar = uzun ? tanim.bolumler.map((b, i) => ({ ad: ` (bölüm ${String(i + 1)})`, bas: i, bolumler: [b] })) : [{ ad: '', bas: 0, bolumler: tanim.bolumler }];
  for (const { parca, buyuk } of parcalar.flatMap((p) => [false, true].map((b) => ({ parca: p, buyuk: b })))) {
    const sonraki = tanim.bolumler[parca.bas + parca.bolumler.length];
    test(`oynatıcı baştan sona yürür, balon hiçbir düğmeyi örtmez${parca.ad}${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
      test.setTimeout(120_000);
      if (buyuk) {
        await yazi130(page);
        // En dar yer: kısa telefonda büyük yazı. Kaydet çubuğu ve bildirim burada ekranın yarısını tutar.
        if (bilgi.project.name === 'g360') await page.setViewportSize({ width: 360, height: 640 });
      }
      // Örnek ekranın istasyonu kişininkiyle aynı adı taşıyabilir: asıl depoya yazması değerden değil, yazmanın kendisinden anlaşılır.
      await page.addInitScript(() => {
        if (window === window.top) return;
        const yaz = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k: string, v: string) { window.top!.document.documentElement.dataset['ornekYazdi'] = k; yaz.call(this, k, v); };
      });
      // Saat elle sarılır: iki dakikalık gösterim saniyelerde biter.
      await page.clock.install();
      await ac(tanim.yol);
      const depo = () => page.evaluate(() => Object.entries(localStorage).map((k) => k.join(': ')).sort());
      await yerlesti?.(page);
      // Sayfanın açılışta kendi yazdığı kayıtlar yüklü makinede geç gelir: depo bir saniye değişmeyince okunur.
      let onceki = await depo();
      await expect(async () => {
        await page.waitForTimeout(1000);
        const simdi = await depo(), ayni = simdi.join() === onceki.join();
        onceki = simdi;
        expect(ayni).toBe(true);
      }).toPass({ timeout: 20_000, intervals: [0] });
      // Saat durur, yalnız sarınca ilerler. Akarken sarılırsa sayfanın ve örnek ekranın saatleri ayrışır: yavaş makinede basılı tutma, ekranın
      // saatinde süresi dolmadan bitiyordu. Gösterim açılmadan durdurulur, sonradan açılan çerçeve de duran saatle başlar.
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      await yardimdanAc(page, /Baştan sona/, tanim.baslik);
      const once = await depo();
      ag.sifirla();
      await oynatici(page, tanim).getByRole('button', { name: /^Hız/ }).click();
      await oynatici(page, tanim).getByRole('button', { name: new RegExp(`^Bölüm ${String(parca.bas + 1)}: `) }).click();
      const kusurlar = new Set<string>();
      const metinler = new Set<string>();
      const okunanlar = new Set<string>();
      const cevapsizlar = new Set<string>();
      const sonrakiBaslik = sonraki === undefined ? null : `Bölüm ${String(parca.bas + parca.bolumler.length + 1)}: ${sonraki.baslik}`;
      const parcaBitti = (): boolean => sonrakiBaslik !== null && okunanlar.has(sonrakiBaslik);
      await expect(async () => {
        for (let n = 0; n < 4 && !parcaBitti(); n += 1) {
          await page.clock.runFor(250);
          // Pencere açılır ya da içi dolarken düğme kayar, balon sonraki karede ona uyar. Saat elle sarıldığından kare de yalnız sarınca gelir:
          // ekran çizimini bitirsin diye arada gerçek süre de verilir. Kusur gösterimin saatiyle 0,6 sn sonra da duruyorsa sayılır.
          let kusur = await balonKusuru(page);
          for (let kare = 0; kusur !== null && kare < 8; kare += 1) {
            await page.waitForTimeout(25);
            await page.clock.runFor(80);
            kusur = await balonKusuru(page);
          }
          if (kusur !== null) kusurlar.add(kusur);
          const m = await page.locator('.tc-gst-balon').textContent({ timeout: 50 }).catch(() => null);
          if (m !== null) metinler.add(m);
          okunanlar.add(await oynatici(page, tanim).getByRole('status').first().textContent() ?? '');
          // Yazarken bekleyip giden aramalar yalnız oynatıcının hızında çıkar; hızlı yürüyen adım denemesi onları görmez.
          for (const y of await page.evaluate(() => ((document.querySelector('iframe')?.contentWindow as unknown as { tmiGosterimKayitlari?: GosterimCevabi[] } | null)?.tmiGosterimKayitlari ?? []).filter((k) => k.cevap === undefined).map((k) => `${k.yontem} ${k.yol}`))) cevapsizlar.add(y);
        }
        if (!parcaBitti()) expect(await oynatici(page, tanim).getAttribute('data-hal')).toMatch(/^(bitti|hata)$/);
      }).toPass({ timeout: 100_000, intervals: [0] });
      // Bitiş, döngünün son okumasıyla durum denetimi arasında gelebilir.
      okunanlar.add(await oynatici(page, tanim).getByRole('status').first().textContent() ?? '');
      expect(await oynatici(page, tanim).getAttribute('data-hal'), await oynatici(page, tanim).innerText()).toBe(sonraki === undefined ? 'bitti' : 'kart');
      expect([...kusurlar]).toEqual([]);
      expect([...cevapsizlar]).toEqual([]);
      expect([...metinler]).toEqual([...new Set(parca.bolumler.flatMap((b) => b.adimlar.map((a) => a.metin)))]);
      // Balonu görmeyen kişi aynı cümleleri ekran okuyucudan alır.
      expect([...metinler, ...(sonraki === undefined ? [tanim.bitis] : [])].filter((m) => !okunanlar.has(m))).toEqual([]);
      if (sonraki === undefined) await expect(oynatici(page, tanim).getByText(tanim.bitis).first()).toBeVisible();
      // Kişinin cihazındaki kayıt ve sunucu gösterimden habersizdir.
      expect(await depo()).toEqual(once);
      expect(await page.locator('html').getAttribute('data-ornek-yazdi')).toBeNull();
      expect(ag.yazmalar.filter((y) => !/\/(oturum\/nabiz|saglik\/)/.test(y))).toEqual([]);
    });
  }
}
