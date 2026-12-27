import { expect, test, yazi130 } from './ortak.ts';

// 4870: darda hedef dolmadan İşi bitir seyrektir, İşim'in sonundaki Diğer satırındadır; hedef dolunca çubuğun geniş tuşu olur (tek tuş testleri).
// Kaydırınca alttaki çubuk onu örtmez.
// İşi bitir basılı tutulur; dokunuş işi bitirmez. Sayfada ikinci İşi bitir yoktur. Paket ORN- sentetik.
const paket = {
  id: 'ekran-4160', no: 'UE-ORN-4160', opType: 'cnc', st: {}, partNo: 'ORN-PRC-2', part: 'ORN flanş', rev: 'A', op: 'Op 30 · Freze (CNC)',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

test.describe('dar ekranda erken İşi bitir Diğer satırında (4160, 4870)', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [en, boy, buyuk] of [[640, 1024, false], [360, 780, false], [360, 780, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: erken İşi bitir çubukta değil, Diğer satırında; kaydırınca açık, dokunuş bitirmez`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
      if (buyuk) {
        await yazi130(page);
      }
      // Her koşu kendi paketini alır: önceki koşunun başlattığı iş bu koşuyu etkilemez.
      const p = { ...paket, id: `${paket.id}-${bilgi.testId}-${String(bilgi.retry)}-${String(bilgi.repeatEachIndex)}-${String(test.info().workerIndex)}-${String(process.pid)}` };
      await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
      await ac('/uretim-terminali');
      const cubuk = page.getByRole('group', { name: 'İş eylemleri' });
      // 4294 D3 (M14): bekleyen işte İşi bitir yoktur; iş başlayınca Diğer satırında basılı tutulur.
      await expect(cubuk.getByRole('button', { name: /[İi]şi bitir/ })).toHaveCount(0);
      await cubuk.getByRole('button', { name: /İşi Başlat/ }).click();
      await expect(cubuk.getByRole('button', { name: /Durdur/ })).toBeVisible();
      await expect(cubuk.getByRole('button', { name: /[İi]şi bitir/ })).toHaveCount(0);
      const bitir = page.getByRole('group', { name: 'Diğer' }).getByRole('button', { name: 'İşi bitir, basılı tutun' });
      await expect(bitir).toBeEnabled();
      await bitir.scrollIntoViewIfNeeded();
      // Düğmenin ortasında üstte duran öğe düğmenin kendisidir (çubuk ya da bildirim örtmez).
      expect(await bitir.evaluate((d) => {
        const r = d.getBoundingClientRect();
        return d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      })).toBe(true);
      // Tek İşi bitir: kaydırılan sayfadaki düğme grubu darda çizilmez.
      await expect(page.getByRole('button', { name: /[İi]şi bitir/ })).toHaveCount(1);
      await expect(page.getByRole('group', { name: 'İş durumu' })).toHaveCount(0);
      // Çubuktaki düğmelerin yazısı kutusundan taşmaz.
      const tasan = await cubuk.evaluate((c) => [...c.querySelectorAll('button, .tc-orb-etiket, .tc-orb-ipucu')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent ?? ''));
      expect(tasan, 'çubukta taşan yazı').toEqual([]);
      // Dokunuş bitirmez: iş sürmeye devam eder.
      await bitir.click();
      await expect(cubuk.getByRole('button', { name: /Durdur/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Yine de işi bitir' })).toHaveCount(0);
    });
  }
});
