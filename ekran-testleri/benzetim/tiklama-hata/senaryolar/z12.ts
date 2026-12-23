import { emirAc, hammaddeGir, parcaKur, PARCA_BASI_KG, planaAl, terminaldeEmir, terminaleGonder } from '../../tiklama/hazirlik.ts';
import { dugme, sec, tikla, yazmayiBekle } from '../../tiklama/ekran.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { eksiYok, sayimlar } from '../../tiklama/kayitlar.ts';
import { alan, liste } from '../../senaryolar/uretim.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { durdurVeGec } from '../gecis.ts';

const DORT = 'A çalışırken 4 sayılır';
const ACIL = 'Planlamacı B\'nin önceliğini Acil yapar, plan canlıya alınır: A çalışır ve 4 kalır';
const B_BITER = 'Operatör B\'ye geçer, A\'yı durdurur, B 2/2 biter';
const A_SURER = 'A\'ya döner: 4\'ten sürer, 10/10 biter';
const SON = 'Son denetim';

export const z12: TiklamaSenaryosu = {
  ad: 'Z12', baslik: 'Çalışan işin önüne acil iş', tesis: 1,
  adimlar: [DORT, ACIL, B_BITER, A_SURER, SON],
  async kos(s) {
    const { i } = s.k;
    let a!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let parcaB!: Awaited<ReturnType<typeof parcaKur>>, b!: Awaited<ReturnType<typeof emirAc>>;
    let t!: Terminal;
    const hal = async (emirId: number): Promise<{ saglam: number; calisma: string }> => {
      const is = liste(await i.oku('ornek.mudur', `/uretim-emirleri/${String(emirId)}`), 'emir', 'acikAdimlar').find((x) => alan(x, 'opNo') === 10);
      return { saglam: (await sayimlar(i, emirId))[10] ?? 0, calisma: is === undefined ? 'bitti' : String(alan(is, 'calisma')) };
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      a = await terminaldeEmir(s.k, s.tesis, 10);
      parcaB = await parcaKur(s.k, s.tesis);
      b = await emirAc(s.k, parcaB, 2);
      await hammaddeGir(s.k, parcaB, 2 * PARCA_BASI_KG, s.tesis.torna.id);
    });
    await s.adim(DORT, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await t.emreGec(a.emir.no, 10);
      await t.baslat();
      await t.iyiArti(4);
      await s.esit('A', { saglam: 4, calisma: 'calisiyor' }, () => hal(a.emir.id));
    });
    await s.adim(ACIL, async () => {
      const sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, b.id);
      await sayfa.ac();
      await tikla('Düzenle', dugme(sayfa.sayfa, 'Düzenle'));
      const p = sayfa.sayfa.getByRole('dialog');
      await sec('Öncelik', p.getByLabel('Öncelik'), { label: 'Acil' });
      await yazmayiBekle('Kaydet', sayfa.sayfa, /\/adimli-emirler\/\d+\//, () => tikla('Kaydet', dugme(p, 'Kaydet')));
      await p.waitFor({ state: 'hidden' });
      await planaAl(i, b.id);
      await terminaleGonder(i, b.isEmirleri);
      await s.esit('Plan yayınından sonra A', { saglam: 4, calisma: 'calisiyor' }, () => hal(a.emir.id));
      await s.esit('Terminalde A', 4, async () => (await t.sayilar()).iyi);
    });
    await s.adim(B_BITER, async () => {
      await durdurVeGec(t.sayfa, b.no);
      await s.esit('Geçince A', { saglam: 4, calisma: 'durdu' }, () => hal(a.emir.id));
      await t.baslat();
      await t.iyiArti(2);
      await s.esit('Aynı makinede çalışan', ['durdu', 'calisiyor'], async () => [(await hal(a.emir.id)).calisma, (await hal(b.id)).calisma]);
      await t.bitir();
      await s.esit('B', { saglam: 2, calisma: 'bitti' }, () => hal(b.id));
    });
    await s.adim(A_SURER, async () => {
      await t.emreGec(a.emir.no, 10);
      await s.esit('Dönünce A sayacı', 4, async () => (await t.sayilar()).iyi);
      await t.calistir();
      await t.iyiArti(6);
      await t.bitir();
      await s.esit('A', { saglam: 10, calisma: 'bitti' }, () => hal(a.emir.id));
    });
    await s.adim(SON, async () => {
      for (const p of [a.parca, parcaB]) await eksiYok(i, p);
      s.hataYok();
    });
  },
};
