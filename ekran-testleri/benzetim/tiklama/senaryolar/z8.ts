import { ortakCihazCerezi, terminaldeEmir } from '../hazirlik.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { baglantiyiKes } from '../ekran.ts';
import type { Kopukluk } from '../ekran.ts';
import { sayimlar, sonDenetim } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import type { Dialog, Page } from '@playwright/test';
import type { TiklamaSenaryosu } from '../sahne.ts';
import type { Terminal } from '../terminal.ts';

const TABLET_SAY = 'Kayıtlı tablet: 3 sayılır, bağlantı kesilir, 2 daha sayılır';
const TABLET_YENILE = 'Kayıtlı tablet: bağlantı yokken yenilenir, ekran 5';
const TABLET_BAGLAN = 'Kayıtlı tablet: bağlantı gelir, bir daha yenilenir, ekran ve sunucu 5';
const TELEFON_SAY = 'Kayıtsız telefon: 3 sayılır, bağlantı kesilir, 2 daha sayılır';
const TELEFON_YENILE = 'Kayıtsız telefon: bekleyen sayım varken yenilenir, sayım silinmez, ekran 5';
const TELEFON_BAGLAN = 'Kayıtsız telefon: bağlantı gelir, ekran ve sunucu 5';
const SON = 'Son denetim';
const TELEFON = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } as const;

// Sayfa kapanırken tarayıcı sorarsa operatör yine de çıkar: kaybı gösteren budur.
const yenile = async (sayfa: Page): Promise<void> => {
  const cik = (d: Dialog): void => { void d.accept().catch(() => undefined); };
  sayfa.on('dialog', cik);
  try { await sayfa.reload({ waitUntil: 'domcontentloaded' }); } finally { sayfa.off('dialog', cik); }
};

export const z8: TiklamaSenaryosu = {
  ad: 'Z8', baslik: 'Bağlantı kopukken saymak ve sayfayı yenilemek (4754)', tesis: 2,
  adimlar: [TABLET_SAY, TABLET_YENILE, TABLET_BAGLAN, TELEFON_SAY, TELEFON_YENILE, TELEFON_BAGLAN, SON],
  async kos(s) {
    const { i } = s.k;
    const [t1, t2] = s.tesisler as [typeof s.tesis, typeof s.tesis];
    type Is = Awaited<ReturnType<typeof terminaldeEmir>>;
    let tabletIsi!: Is, telefonIsi!: Is, tablet!: Terminal, telefon!: Terminal, kopuk!: Kopukluk;
    const iyi = (ne: string, t: () => Terminal, adet: number): Promise<void> => s.esit(ne, adet, async () => (await t().sayilar()).iyi);
    const sunucuda = (is: Is, adet: number): Promise<void> => s.esit('Sunucuda OP 10', adet, async () => (await sayimlar(i, is.emir.id))[10] ?? 0);
    const say = async (t: Terminal, is: Is): Promise<Kopukluk> => {
      await t.baslat();
      await t.iyiArti(3);
      await sunucuda(is, 3);
      const kopuk = await baglantiyiKes(t.sayfa.context());
      await t.iyiArtiKopuk(2);
      await iyi('Bağlantı yokken ekran', () => t, 5);
      return kopuk;
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      tabletIsi = await terminaldeEmir(s.k, t1, 10);
      telefonIsi = await terminaldeEmir(s.k, t2, 10);
    });
    await s.adim(TABLET_SAY, async () => {
      const { sayfa } = await s.cihaz('ornek.operator1', { istasyon: t1.torna.kod });
      await sayfa.context().addCookies(await ortakCihazCerezi(s.playwright, s.k.r.kod('tablet')));
      tablet = await s.terminalAc(sayfa);
      kopuk = await say(tablet, tabletIsi);
    });
    await s.adim(TABLET_YENILE, async () => {
      await kopuk.okumaGelsin();
      await yenile(tablet.sayfa);
      await tablet.hazir();
      await iyi('Bağlantı yokken yenilenen ekran', () => tablet, 5);
    });
    await s.adim(TABLET_BAGLAN, async () => {
      await kopuk.bagla();
      await sunucuda(tabletIsi, 5);
      await yenile(tablet.sayfa);
      await tablet.hazir();
      await iyi('Bağlantı gelince yenilenen ekran', () => tablet, 5);
      await sunucuda(tabletIsi, 5);
    });
    await s.adim(TELEFON_SAY, async () => {
      telefon = await s.terminal('ornek.operator2', t2.torna, TELEFON);
      kopuk = await say(telefon, telefonIsi);
    });
    await s.adim(TELEFON_YENILE, async () => {
      await kopuk.okumaGelsin();
      await yenile(telefon.sayfa);
      await telefon.hazir();
      await iyi('Bağlantı yokken yenilenen ekran', () => telefon, 5);
    });
    await s.adim(TELEFON_BAGLAN, async () => {
      await kopuk.bagla();
      await sunucuda(telefonIsi, 5);
      await iyi('Bağlantı gelince ekran', () => telefon, 5);
    });
    await s.adim(SON, async () => {
      const { sayfa } = await s.cihaz('ornek.planlama');
      for (const [is, tesis] of [[tabletIsi, t1], [telefonIsi, t2]] as const) {
        await sonDenetim(i, { parca: is.parca, tesis, bitenler: [], emirler: [{ sayfa: new EmirSayfasi(sayfa, is.emir.id), saglam: { 10: 5 } }] }, (a, b, c) => s.esit(a, b, c));
      }
      s.hataYok();
    });
  },
};
