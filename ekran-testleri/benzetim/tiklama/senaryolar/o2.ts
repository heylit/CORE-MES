import { EmirSayfasi } from '../emir-sayfasi.ts';
import { terminaldeEmir } from '../hazirlik.ts';
import { Kalite } from '../kalite.ts';
import { sayimlar } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';

const ADET = 10;
const TORNA = "OP 10'da 10 sayılır, frezeye teslim edilir";
const FREZE = "OP 20'de 7 sağlam, 3 hatalı girilir";
const KARAR = 'Kalite birine Hurda, ikisine Rework der';

export const o2: TiklamaSenaryosu = {
  ad: 'Ö2', baslik: 'Bir hurda, iki rework', tesis: 1,
  adimlar: [TORNA, FREZE, KARAR],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let sayfa!: EmirSayfasi;
    const sayildi = (op: number, n: number): Promise<void> => s.esit(`Sunucuda OP ${String(op)} sağlam`, n, async () => (await sayimlar(i, kurulan.emir.id))[op] ?? 0);
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, ADET); });
    await s.adim(TORNA, async () => {
      const t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.topluGiris(ADET);
      await sayildi(10, ADET);
      await t.teslimEt(ADET);
      await t.bitir();
    });
    await s.adim(FREZE, async () => {
      const f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(7);
      await f.hataliGir(1);
      await f.hataliGir(2);
      await sayildi(20, 7);
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sayfa.ac();
      await s.esit('Emir sayfasında OP 20 hatalı', 3, () => sayfa.adet(20, 'Hatalı'));
    });
    await s.adim(KARAR, async () => {
      const kalite = new Kalite((await s.cihaz('ornek.kalite')).sayfa);
      await kalite.hataliyaKarar(kurulan.emir.no, 1, 'Hurda');
      await kalite.hataliyaKarar(kurulan.emir.no, 2, 'Rework');
      await sayfa.ac();
      await s.esit('Emir sayfasında OP 20 hurda', 1, () => sayfa.adet(20, 'Hurda'));
    });
  },
};
