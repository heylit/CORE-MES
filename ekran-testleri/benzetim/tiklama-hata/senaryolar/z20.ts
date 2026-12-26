import type { Page } from '@playwright/test';
import { baglantiyiKes, bekleGorunsun, dugme, tikla, yazmayiBekle } from '../../tiklama/ekran.ts';
import { ekibeAl, terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { eksiYok, sayimlar } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { Kopukluk } from '../../tiklama/ekran.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';

const IKISI = 'İki operatör A\'yı aynı anda başlatır: biri başlatır, ötekine sorulur, o devralır';
const SAYIM = 'İkisi aynı anda üçer İyi +1 basar: iki ekranda ve sunucuda 6';
const DURDUR = 'Birincinin bağlantısı yokken 1 sayılır, o sırada ikinci operatör aynı makinede B\'yi başlatır: A durur';
const BAGLAN = 'Bağlantı gelir: bekleyen parça A\'ya yazılır, B\'ye yazılmaz, birincinin ekranı A\'yı durmuş gösterir';
const GERI_AL = 'Birinci operatör makineyi geri alır: B durur, A 8 ile biter';
const SON = 'Son denetim';

const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const BASLAT = /^(İşi Başlat|Devam et|Yeniden Başlat)/i;
const pencere = (s: Page, ad: string) => s.getByRole('dialog', { name: ad }).filter({ visible: true });
const calisiyor = async (t: Terminal): Promise<boolean> => await dugme(t.sayfa, /^Durdur/).filter({ visible: true }).count() > 0;

export const z20: TiklamaSenaryosu = {
  ad: 'Z20', baslik: 'Aynı makinede iki operatör: işi devralma, aynı anda sayma, makineyi geri alma', tesis: 1,
  adimlar: [IKISI, SAYIM, DURDUR, BAGLAN, GERI_AL, SON],
  async kos(s) {
    const { i } = s.k;
    let a!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let b!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let bir!: Terminal, iki!: Terminal;
    let ag!: Kopukluk;
    const saglam = async (): Promise<number[]> => [(await sayimlar(i, a.emir.id))[10] ?? 0, (await sayimlar(i, b.emir.id))[10] ?? 0];
    await s.adim(HAZIRLIK_ADIMI, async () => {
      a = await terminaldeEmir(s.k, s.tesis, 8);
      b = await terminaldeEmir(s.k, s.tesis, 4);
      // İş ancak istasyonun ekibindeki kişiye devredilir.
      await ekibeAl(s.k, s.tesis.torna.id, ['ornek.operator1', 'ornek.operator2']);
      [bir, iki] = await Promise.all([s.terminal('ornek.operator1', s.tesis.torna), s.terminal('ornek.operator2', s.tesis.torna)]);
      await Promise.all([bir.emreGec(a.emir.no, 10), iki.emreGec(a.emir.no, 10)]);
    });
    await s.adim(IKISI, async () => {
      await Promise.all([bir, iki].map((t) => yazmayiBekle('İşi Başlat', t.sayfa, OLAY, () => tikla('İşi Başlat', dugme(t.sayfa, BASLAT)), () => true)));
      const soru = async (): Promise<number> => (await Promise.all([bir, iki].map((t) => pencere(t.sayfa, 'İş başkasında').count()))).reduce((x, y) => x + y, 0);
      await s.esit('"İş başkasında" sorulan operatör', 1, soru, 10_000);
      const sorulan = await pencere(bir.sayfa, 'İş başkasında').count() > 0 ? bir : iki;
      const p = pencere(sorulan.sayfa, 'İş başkasında');
      await yazmayiBekle('Devral', sorulan.sayfa, /devral/, () => tikla('Devral', dugme(p, 'Devral')));
      for (const [ad, t] of [['Birincide', bir], ['İkincide', iki]] as const) await s.esit(`${ad} iş çalışıyor`, true, () => calisiyor(t));
    });
    await s.adim(SAYIM, async () => {
      await Promise.all([bir.iyiArti(3), iki.iyiArti(3)]);
      await s.esit('Sunucuda A ve B', [6, 0], saglam);
      await s.esit('Birincide iyi parça', 6, () => bir.iyi());
      await s.esit('İkincide iyi parça', 6, () => iki.iyi());
    });
    await s.adim(DURDUR, async () => {
      ag = await baglantiyiKes(bir.sayfa.context());
      await bir.iyiArtiKopuk();
      await iki.iseGec(b.emir.no, 10);
      await iki.baslat();
      await s.esit('İkincide B çalışıyor', true, () => calisiyor(iki));
      await iki.iyiArti();
      await s.esit('Sunucuda A ve B', [6, 1], saglam);
    });
    await s.adim(BAGLAN, async () => {
      await ag.bagla();
      await s.esit('Sunucuda A ve B', [7, 1], saglam);
      await s.esit('Birincide A çalışıyor', false, () => calisiyor(bir));
      await s.esit('Birincide iyi parça', 7, () => bir.iyi());
    });
    await s.adim(GERI_AL, async () => {
      await bir.baslat();
      await s.esit('Birincide A çalışıyor', true, () => calisiyor(bir));
      await s.esit('İkincide B çalışıyor', false, () => calisiyor(iki));
      await bir.iyiArti();
      await s.esit('Sunucuda A ve B', [8, 1], saglam);
      await bir.bitir();
    });
    await s.adim(SON, async () => {
      await s.esit('Sunucuda A ve B', [8, 1], saglam);
      await bekleGorunsun('B ikinci operatörün ekranında', iki.sayfa.getByRole('heading', { name: b.emir.no, exact: true }));
      for (const p of [a.parca, b.parca]) await eksiYok(i, p);
      s.hataYok();
    });
  },
};
