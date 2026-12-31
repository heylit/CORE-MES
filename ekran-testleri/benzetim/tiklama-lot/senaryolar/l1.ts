import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { SayiHatasi, bekleGorunsun, tikla } from '../../tiklama/ekran.ts';
import { terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { Kalite } from '../../tiklama/kalite.ts';
import { sayimlar, sonDenetim } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { emrinLotlari } from '../lotlar.ts';

const AYRILIR = "OP 10'da 3 sağlam, 2 hatalı: Teslim et 3 gösterir, hatalılar -H lotuna ayrılır";
const TESLIM = '2 sağlam daha sayılır, Teslim et 5 gösterir, 5 parça frezeye gider';
const KARAR = 'Kalite hatalılara Hurda der: -H lotu hurda olur, sağlam lot 8 kalır';
const FREZE = 'Freze işi başlatır, 5 sayar; "Hangi lotla?" derse -H önerilmez';
const KALAN = 'Kalan 3 parça tornada ve frezede sayılır: iki operasyonda 8 sağlam, hurda 2';
const SON = 'Son denetim';

export const l1: TiklamaSenaryosu = {
  ad: 'L1', baslik: 'Hatalı ayrılan lot (4750, 4751, 4752)', tesis: 1,
  adimlar: [AYRILIR, TESLIM, KARAR, FREZE, KALAN, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let t!: Terminal, f!: Terminal, sayfa!: EmirSayfasi;
    const sayildi = (op: number, adet: number): Promise<void> => s.esit(`Sunucuda OP ${String(op)}`, adet, async () => (await sayimlar(i, kurulan.emir.id))[op] ?? 0);
    const hatali = (kaliteLotu: string): Promise<void> => s.esit('Hatalıların lotu', [{ sonu: '-H', kaliteLotu }], async () =>
      (await emrinLotlari(i, kurulan.emir.id)).filter((l) => l.kaliteLotu !== null).map((l) => ({ sonu: l.no.slice(-2), kaliteLotu: l.kaliteLotu })));
    const saglam = (adet: number): Promise<void> => s.esit('Sağlam lotlarda parça', adet, async () =>
      (await emrinLotlari(i, kurulan.emir.id)).filter((l) => l.kaliteLotu === null).reduce((n, l) => n + l.adet, 0));
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, 10); });
    await s.adim(AYRILIR, async () => {
      t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.hataliGir(2, 3);
      await sayildi(10, 3);
      await s.esit('Teslim et: burada', 3, () => t.teslimEtBak());
      await hatali('kalitede');
      await saglam(8);
    });
    await s.adim(TESLIM, async () => {
      await t.topluGiris(2);
      await sayildi(10, 5);
      await t.teslimEt(5);
    });
    await s.adim(KARAR, async () => {
      await new Kalite((await s.cihaz('ornek.kalite')).sayfa).hataliyaKarar(kurulan.emir.no, 2, 'Hurda');
      await hatali('hurda');
    });
    await s.adim(FREZE, async () => {
      f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      const hataliOnerilen = f.sorulanLotlar.flat().filter((l) => l.includes('-H'));
      if (hataliOnerilen.length > 0) throw new SayiHatasi('"Hangi lotla?" hatalı lotu önermez', '0', hataliOnerilen.join(', '));
      await f.topluGiris(5);
      await sayildi(20, 5);
      await saglam(8);
    });
    await s.adim(KALAN, async () => {
      await t.topluGiris(3);
      await sayildi(10, 8);
      await t.teslimEt(3);
      await t.bitir();
      await f.teslimGelsin();
      await f.teslimAl();
      await f.calistir();
      await f.topluGiris(3);
      await sayildi(20, 8);
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sayfa.ac();
      // Hurda kararı parçayı alt emre ayırır; ana emrin "Bilgi" sekmesi onu "Kollardaki hurda" satırında yazar.
      await tikla('Bilgi sekmesi', sayfa.sayfa.getByRole('tab', { name: 'Bilgi' }));
      await bekleGorunsun('Kollardaki hurda 2', sayfa.sayfa.locator('.tc-bilgi-satir').filter({ hasText: /^Kollardaki hurda2$/ }), 30_000);
      await saglam(8);
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, { parca: kurulan.parca, tesis: s.tesis, bitenler: ['torna'], emirler: [{ sayfa, saglam: { 10: 8, 20: 8 } }] }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
