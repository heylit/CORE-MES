import { bekleGorunsun, dugme, sayfaAc, tikla } from '../../tiklama/ekran.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';

const SAYFALAR = [['Toplantılarım', '/profil/toplantilarim'], ['Tanıtım', '/profil/tanitim']] as const;
const CIK = SAYFALAR.map(([madde]) => `Hesap menüsünden "${madde}" açılır, ana menüden Stok'a geçilir`);
const YENIDEN = 'Aynı madde ikinci kez de açılır';
const SON = 'Son denetim';

// Hesap menüsünün açtığı sayfa kişiyi kendine geri çekerse ana menü çalışmıyor görünür: tıklanır, adres bir an değişir, sayfa geri gelir.
export const z17: TiklamaSenaryosu = {
  ad: 'Z17', baslik: 'Hesap menüsünden açılan sayfadan çıkmak (5017)', tesis: 0,
  adimlar: [...CIK, YENIDEN, SON],
  async kos(s) {
    const { sayfa } = await s.cihaz('ornek.planlama');
    const yol = (): string => new URL(sayfa.url()).pathname;
    const menu = sayfa.getByRole('navigation', { name: 'Ana menü' });
    const stok = menu.getByRole('link', { name: /^Stok/ });
    const ac = async ([madde, adres]: (typeof SAYFALAR)[number]): Promise<void> => {
      await tikla('Hesap', dugme(sayfa, 'Hesap'));
      await tikla(madde, sayfa.getByRole('menuitem', { name: madde }));
      await s.esit(`${madde} adresi`, adres, () => Promise.resolve(yol()), 5_000);
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      await sayfaAc(sayfa, '/');
      await bekleGorunsun('Ana menü', menu, 30_000);
    });
    for (const [n, x] of SAYFALAR.entries()) {
      await s.adim(CIK[n] ?? '', async () => {
        await ac(x);
        if (await stok.filter({ visible: true }).count() === 0) await tikla('Stok kümesi', menu.getByRole('button', { name: /^Stok/i }));
        await tikla('Stok', stok);
        await sayfa.waitForTimeout(1_500);
        await s.esit('Menüden geçince açık sayfa', 'stok', () => Promise.resolve(yol().split('/')[1]), 0);
      });
    }
    await s.adim(YENIDEN, () => ac(SAYFALAR[0]));
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
};
