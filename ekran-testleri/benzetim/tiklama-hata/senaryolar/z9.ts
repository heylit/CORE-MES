import { terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { bekleGorunsun, dugme, sayiyiBekle, tikla } from '../../tiklama/ekran.ts';
import { eksiYok, sayimlar } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { TELEFON, TelefonTerminali } from '../telefon.ts';

const TABLET = 'Tablette 3 sayılır, telefonda aynı iş 3 ile açılır';
const BIRLIKTE = 'İki cihazda aynı anda İyi +1: ikisi de 5, sunucuda 5';
const DURUS = "Telefonda iş durdurulur, tablet en geç bir dakikada Duruş gösterir";
const BASKA_IS = 'Telefonda başka işe dokunulur: dokunulan işin adı ve emri yazar, ekrandaki iş değişmez';
const SON = 'Son denetim';

export const z9: TiklamaSenaryosu = {
  ad: 'Z9', baslik: 'Aynı iş iki cihazda (4721, 4759)', tesis: 1,
  adimlar: [TABLET, BIRLIKTE, DURUS, BASKA_IS, SON],
  async kos(s) {
    const { i } = s.k;
    let is!: Awaited<ReturnType<typeof terminaldeEmir>>, baska!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let tablet!: Terminal, telefon!: TelefonTerminali;
    const sunucuda = (adet: number): Promise<void> => s.esit('Sunucuda OP 10', adet, async () => (await sayimlar(i, is.emir.id))[10] ?? 0);
    await s.adim(HAZIRLIK_ADIMI, async () => {
      is = await terminaldeEmir(s.k, s.tesis, 8);
      baska = await terminaldeEmir(s.k, s.tesis, 2);
    });
    await s.adim(TABLET, async () => {
      tablet = await s.terminal('ornek.operator1', s.tesis.torna);
      await tablet.emreGec(is.emir.no, 10);
      await tablet.baslat();
      await tablet.iyiArti(3);
      await sunucuda(3);
      // Aynı kişinin telefonu: işte başkası da çalışıyorken durdurma reddedilir.
      telefon = new TelefonTerminali((await s.cihaz('ornek.operator1', { ...TELEFON, istasyon: s.tesis.torna.kod })).sayfa);
      await telefon.ac();
      await telefon.iseGec(is.emir.no);
      await s.esit('Telefonda iyi parça', 3, () => telefon.iyi());
    });
    await s.adim(BIRLIKTE, async () => {
      await Promise.all([tablet.iyiArti(), telefon.iyiArti()]);
      await sunucuda(5);
      await s.esit('Tablette iyi parça', 5, async () => (await tablet.sayilar()).iyi);
      await s.esit('Telefonda iyi parça', 5, () => telefon.iyi());
    });
    await s.adim(DURUS, async () => {
      const durusta = async (): Promise<boolean> => await tablet.sayfa.getByText('Duruş', { exact: true }).filter({ visible: true }).count() > 0;
      await sayiyiBekle('Durdurmadan önce tablette Duruş', false, durusta, 0);
      await telefon.durdur();
      await s.esit('Tablette Duruş', true, durusta);
    });
    await s.adim(BASKA_IS, async () => {
      await telefon.isler();
      await tikla('Başka iş', telefon.sayfa.locator('.tc-ay1-is').filter({ hasText: baska.emir.no }));
      const kart = await bekleGorunsun('Önizleme kartı', telefon.sayfa.getByRole('region', { name: /^Önizleme: / }));
      const metin = await kart.innerText();
      await sayiyiBekle('Önizlemede işin adı', true, () => Promise.resolve(metin.includes(baska.parca.mamulAd)), 0);
      await sayiyiBekle('Önizlemede emir no', true, () => Promise.resolve(metin.includes(baska.emir.no)), 0);
      await sayiyiBekle('Önizlemede ekrandaki işin emri', false, () => Promise.resolve(metin.includes(is.emir.no)), 0);
      await s.esit('Geçilmeyen işte sayaç', 5, () => telefon.iyi());
      await tikla('Ekrandakine dön', dugme(telefon.sayfa, 'Ekrandakine dön'));
    });
    await s.adim(SON, async () => {
      await sunucuda(5);
      await s.esit('Sunucuda dokunulan iş', 0, async () => (await sayimlar(i, baska.emir.id))[10] ?? 0);
      for (const p of [is.parca, baska.parca]) await eksiYok(i, p);
      s.hataYok();
    });
  },
};
