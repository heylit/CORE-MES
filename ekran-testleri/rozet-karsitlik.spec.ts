import { expect, test } from './ortak.ts';

// 5204: açık temada durum rengi kendi açık zemininde 4,5:1'in altında kalıyordu. Rozet yazısı her tonda ve her temada okunur.
test.use({ hesap: 'ornek.yonetici' });

const TONLAR = ['bilgi', 'tamam', 'uyari', 'hata', 'pasif'];

test('rozet yazısı her ton ve temada panelde ve sayfa zemininde en az 4,5:1', async ({ page, ac }) => {
  await ac('/kalibrasyon');
  await expect(page.locator('.tc-rozet').first()).toBeVisible();
  for (const tema of ['light', 'dark']) {
    for (const yuksek of [false, true]) {
      const olculen = await page.evaluate(([t, k, tonlar]) => {
        const kok = document.documentElement;
        kok.dataset.theme = t;
        kok.toggleAttribute('data-kontrast', k);
        const tuval = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const parlaklik = (renkler: string[]) => {
          for (const r of renkler) { tuval.fillStyle = r; tuval.fillRect(0, 0, 1, 1); }
          const [a = 0, b = 0, c = 0] = [...tuval.getImageData(0, 0, 1, 1).data].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * a + 0.7152 * b + 0.0722 * c;
        };
        return ['--panel-solid', '--bg'].flatMap((yer) => tonlar.map((ton) => {
          const kutu = document.createElement('div');
          kutu.style.background = `var(${yer})`;
          const rozet = document.createElement('span');
          rozet.className = `tc-rozet tc-rozet-${ton}`;
          rozet.textContent = 'Ölçü';
          kutu.append(rozet);
          document.body.append(kutu);
          const stil = getComputedStyle(rozet);
          const zeminler = [getComputedStyle(kutu).backgroundColor, stil.backgroundColor];
          const [koyu = 0, acik = 0] = [parlaklik(zeminler), parlaklik([...zeminler, stil.color])].sort((x, y) => x - y);
          kutu.remove();
          return { ad: `${ton} ${yer}`, oran: (acik + 0.05) / (koyu + 0.05) };
        }));
      }, [tema, yuksek, TONLAR] as const);
      expect(olculen).toHaveLength(TONLAR.length * 2);
      expect(olculen.filter((o) => o.oran < 4.5), `${tema}${yuksek ? ' yüksek karşıtlık' : ''}`).toEqual([]);
    }
  }
});
