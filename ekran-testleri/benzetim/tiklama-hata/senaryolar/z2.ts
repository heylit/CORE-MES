import { emirAc, parcaKur, planaAl, terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { DEPO_YERI, DepoIsleri } from '../../tiklama/depo.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { Kalite } from '../../tiklama/kalite.ts';
import { eksiYok, istasyonKodu, kg, sayimlar, yerdekiler } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { reworkPlanla } from '../rework.ts';
import type { ReworkIsi } from '../rework.ts';

const ADET = 3;
const HATALI = "OP 10'da üçü de toplu hatalı girilir: 0 sağlam, 3 hatalı";
const PLAN = 'Karar verilmeden plan canlıya alınır';
const REWORK = "Kalite üçüne Rework der; rework ve tekrar OP 10 aynı tornada 3'er sağlam, hammadde bir kez düşer";
const TESLIM = 'Teslim yeri OP 20 frezedir, bitmiş kalite adımı değil';
const FREZE = 'OP 20 3 sağlam biter';
const KONTROL = "OP 30'da 3 kabul edilir, depoya 3 girer";
const SON = 'Son denetim';

export const z2: TiklamaSenaryosu = {
  ad: 'Z2', baslik: 'Bütün parçaları hatalı operasyon (4730, 4755)', tesis: 1,
  adimlar: [HATALI, PLAN, REWORK, TESLIM, FREZE, KONTROL, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze, kontrol } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let sayfa!: EmirSayfasi, t!: Terminal, r!: ReworkIsi;
    const sayildi = (emirId: number, op: number, adet: number): Promise<void> => s.esit(`Sunucuda OP ${String(op)} sağlam`, adet, async () => (await sayimlar(i, emirId))[op] ?? 0);
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, ADET); });
    await s.adim(HATALI, async () => {
      t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.hataliGir(ADET);
      await s.esit('Terminalde OP 10 adetleri', { hatali: ADET, kalan: 0, toplam: ADET }, () => t.adetler());
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sayfa.ac();
      await s.esit('Emir sayfasında OP 10 sağlam ve hatalı', { saglam: 0, hatali: ADET }, async () => ({ saglam: await sayfa.adet(10, 'Sağlam') ?? 0, hatali: await sayfa.adet(10, 'Hatalı') }));
    });
    await s.adim(PLAN, async () => {
      const baska = await emirAc(s.k, await parcaKur(s.k, s.tesis), 2);
      await planaAl(i, baska.id);
    });
    await s.adim(REWORK, async () => {
      await new Kalite((await s.cihaz('ornek.kalite')).sayfa).hataliyaKarar(kurulan.emir.no, ADET, 'Rework');
      r = await reworkPlanla(i, kurulan.emir.id, torna);
      for (const op of [r.reworkOp, r.tekrarOp]) {
        await t.ac();
        await t.emreGec(r.emir.no, op);
        await t.baslat();
        await t.topluGiris(ADET);
        await sayildi(r.emir.id, op, ADET);
        if (op === r.reworkOp) await t.bitir();
      }
      await s.esit('Tornada kg: üç parça, hammadde kalmadı', [kg(ADET)], () => yerdekiler(i, kurulan.parca.hammaddeNo, istasyonKodu(torna.id)));
    });
    await s.adim(TESLIM, async () => {
      const yer = await t.teslimEt(ADET);
      await s.esit('Önerilen teslim yeri frezedir', true, () => Promise.resolve(yer.includes(freze.kod)), 0);
      await t.bitir();
    });
    await s.adim(FREZE, async () => {
      const f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(ADET);
      await sayildi(kurulan.emir.id, 20, ADET);
      await f.teslimEt(ADET);
      await f.bitir();
    });
    await s.adim(KONTROL, async () => {
      const k = await s.kontrol(kontrol);
      const alinan = await k.teslimAl(kurulan.parca.mamulAd);
      await s.esit('OP 30 teslim alınan', ADET, () => Promise.resolve(alinan), 0);
      await k.baslat();
      await k.hepsiniKabulEt();
      await sayildi(kurulan.emir.id, 30, ADET);
      await k.bitirDepoyaVer(DEPO_YERI);
      await new DepoIsleri((await s.cihaz('ornek.depo')).sayfa).teslimAl(kurulan.emir.no, kurulan.parca.mamulAd);
      await s.esit('Depoda ürün', [ADET], () => yerdekiler(i, kurulan.parca.mamulNo, DEPO_YERI), 10_000);
    });
    await s.adim(SON, async () => {
      await eksiYok(i, kurulan.parca);
      s.hataYok();
    });
  },
};
