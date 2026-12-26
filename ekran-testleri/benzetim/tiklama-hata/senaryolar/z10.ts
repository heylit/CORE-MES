import { PARCA_BASI_KG, terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { basiliTut, bekleGorunsun, dugme, pencereleriKapat, tikla, yazmayiBekle } from '../../tiklama/ekran.ts';
import { eksiYok, istasyonKodu, sayimlar, yerdekiler } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { BITIR, type Terminal } from '../../tiklama/terminal.ts';

const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const YANLIS = "Toplu girişle 5 yerine 8 yazılır, İyi −1 ile üç kez düzeltilir: 5 adet, 12,5 kg harcanır";
const EKSIK = '4 daha sayılır, 9\'da Bitir: iş biter ama ekran "1 adet eksik" der';
const DEVAM = 'Bitiş ekranından Devam et: sayaç 9\'dan sürer, 10 olur';
const FAZLA = '11. parça sorulur; vazgeçince 10 kalır';
const SON = 'Son denetim: 25 kg harcandı';

export const z10: TiklamaSenaryosu = {
  ad: 'Z10', baslik: 'Yanlış giriş, düzeltme, eksik ve fazla (4695)', tesis: 1,
  adimlar: [YANLIS, EKSIK, DEVAM, FAZLA, SON],
  async kos(s) {
    const { i } = s.k;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let t!: Terminal;
    const sayildi = async (adet: number): Promise<void> => {
      await s.esit('Terminalde iyi parça', adet, () => t.iyi());
      await s.esit('Sunucuda OP 10', adet, async () => (await sayimlar(i, kurulan.emir.id))[10] ?? 0);
    };
    // Tornada işlenen ve işlenmeyen malzeme ayrı satırdır; biri biterse tek satır kalır.
    const tornada = (ne: string, adetler: number[]): Promise<void> =>
      s.esit(ne, adetler.map((a) => a * PARCA_BASI_KG), () => yerdekiler(i, kurulan.parca.hammaddeNo, istasyonKodu(s.tesis.torna.id)));
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, 10); });
    await s.adim(YANLIS, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await t.baslat();
      await t.topluGiris(8);
      await sayildi(8);
      await tikla('Düzelt', dugme(t.sayfa, 'Düzelt'));
      for (let n = 0; n < 3; n += 1) await yazmayiBekle('İyi −1', t.sayfa, SAYIM, () => tikla('İyi −1', dugme(t.sayfa, 'İyi parça eksi bir')));
      await sayildi(5);
      await tornada('Tornada kg: 5 işlenmiş, 5 işlenmemiş', [5, 5]);
    });
    await s.adim(EKSIK, async () => {
      await t.iyiArti(4);
      await sayildi(9);
      await yazmayiBekle('Bitir', t.sayfa, OLAY, () => basiliTut('Bitir', dugme(t.sayfa, BITIR)));
      await bekleGorunsun('1 adet eksik iletisi', t.sayfa.getByText(/1 adet eksik/));
    });
    await s.adim(DEVAM, async () => {
      await tikla('Devam et · 1 adet eksik', dugme(t.sayfa.getByRole('dialog').filter({ hasText: 'İş emri tamamlandı' }), 'Devam et · 1 adet eksik'));
      await bekleGorunsun('İyi +1', dugme(t.sayfa, /^İyi \+1/));
      await sayildi(9);
      await t.calistir();
      await t.iyiArti();
      await sayildi(10);
    });
    await s.adim(FAZLA, async () => {
      await tikla('Düzelt', dugme(t.sayfa, 'Düzelt'));
      await tikla('Fazla +1', dugme(t.sayfa, /^Fazla \+1/));
      const p = await bekleGorunsun('Hedef adede ulaşıldı penceresi', t.sayfa.getByRole('dialog', { name: 'Hedef adede ulaşıldı' }));
      await t.sayfa.keyboard.press('Escape');
      await p.waitFor({ state: 'hidden' });
      await pencereleriKapat(t.sayfa);
      await sayildi(10);
    });
    await s.adim(SON, async () => {
      await tornada('Tornada kg: 10 işlenmiş', [10]);
      await eksiYok(i, kurulan.parca);
      s.hataYok();
    });
  },
};
