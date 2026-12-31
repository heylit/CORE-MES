import { emriOku, firmaAc, terminaldeEmir } from '../hazirlik.ts';
import { DEPO_YERI, DepoIsleri } from '../depo.ts';
import { Kalite } from '../kalite.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { bakiyeler, istasyonKodu, kg, sayimlar, sonDenetim, yerdekiler } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';
import type { Terminal } from '../terminal.ts';

const TORNA = "OP 10'da 8 sağlam";
const AYIR = 'OP 20 "Bir kısmı fasonda", 3 adet';
const GONDER = 'Depo gönderir: istasyonda 5 parça (12,5 kg), firmada 3 (7,5 kg)';
const FREZE = 'İçerideki 5 parça frezede işlenir';
const KABUL = 'Fasondan dönen 3 parça kabul edilir: firmada 0, karantinada 3';
const GKK = 'Girdi kontrolü geçer, 3 parça OP 30\'a hazırlanır';
const KONTROL = "İki parti OP 30'da birleşir: 8, depoya 8";
const SON = 'Son denetim';

export const z6: TiklamaSenaryosu = {
  ad: 'Z6', baslik: 'Bir kısmı fasona gitmek (4757)', tesis: 1,
  adimlar: [TORNA, AYIR, GONDER, FREZE, KABUL, GKK, KONTROL, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let firma!: Awaited<ReturnType<typeof firmaAc>>;
    let ana!: EmirSayfasi, t!: Terminal, f!: Terminal, depo!: DepoIsleri;
    let kolNo = '';
    const hm = (): number => kurulan.parca.hammaddeNo;
    const firmada = async (): Promise<number> => (await bakiyeler(i, hm())).filter((b) => b.konumKod.startsWith('FSN-')).reduce((n, b) => n + b.miktar, 0);
    await s.adim(HAZIRLIK_ADIMI, async () => {
      kurulan = await terminaldeEmir(s.k, s.tesis, 8);
      firma = await firmaAc(s.k, 'fason');
    });
    await s.adim(TORNA, async () => {
      t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.topluGiris(8);
      await s.esit('Sunucuda OP 10', 8, async () => (await sayimlar(i, kurulan.emir.id))[10] ?? 0);
      await t.bitir();
    });
    await s.adim(AYIR, async () => {
      ana = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await ana.ac();
      kolNo = (await emriOku(i, await ana.kismiFason(20, 3, firma.ad))).no;
    });
    await s.adim(GONDER, async () => {
      depo = new DepoIsleri((await s.cihaz('ornek.depo')).sayfa);
      await depo.fasonaGonder(kolNo, 3);
      await s.esit('Gönderince istasyonda parça (kg)', [kg(5)], () => yerdekiler(i, hm(), istasyonKodu(torna.id)), 10_000);
      await s.esit('Gönderince firmada parça (kg)', kg(3), firmada, 10_000);
    });
    await s.adim(FREZE, async () => {
      await t.sayfa.reload();
      await t.hazir();
      await t.teslimEt(5);
      f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(5);
      await s.esit('Sunucuda OP 20', 5, async () => (await sayimlar(i, kurulan.emir.id))[20] ?? 0);
      await f.teslimEt(5);
      await f.bitir();
    });
    await s.adim(KABUL, async () => {
      await depo.fasondanKabul(kolNo, 3);
      await s.esit('Kabulden sonra firmada parça (kg)', 0, firmada, 10_000);
      await s.esit('Karantinada parça (kg)', kg(3), async () =>
        (await bakiyeler(i, hm())).filter((b) => b.kaliteDurumu !== 'serbest').reduce((n, b) => n + b.miktar, 0), 10_000);
    });
    await s.adim(GKK, async () => {
      await new Kalite((await s.cihaz('ornek.kalite')).sayfa).fasonDonusunuSerbestBirak(kolNo, 3);
      await depo.malzemeHazirla(kurulan.emir.no, 3);
    });
    await s.adim(KONTROL, async () => {
      const k = await s.kontrol(s.tesis.kontrol);
      const alinan = await k.teslimAl(kurulan.parca.mamulAd);
      await s.esit('OP 30 teslim alınan', 8, () => Promise.resolve(alinan), 0);
      await k.baslat();
      await k.hepsiniKabulEt();
      await s.esit('Sunucuda OP 30', 8, async () => (await sayimlar(i, kurulan.emir.id))[30] ?? 0);
      await k.bitirDepoyaVer(DEPO_YERI);
      await depo.teslimAl(kurulan.emir.no, kurulan.parca.mamulAd);
      const depoda = (): Promise<number[]> => yerdekiler(i, kurulan.parca.mamulNo, DEPO_YERI);
      // Lotsuz işte ürün tek satırdadır; lot akışında her partinin kendi satırı olur.
      if (s.k.lotAkisi === true) await s.esit('Depoda ürün', 8, async () => (await depoda()).reduce((n, x) => n + x, 0), 10_000);
      else await s.esit('Depoda ürün', [8], depoda, 10_000);
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, { parca: kurulan.parca, tesis: s.tesis, bitenler: ['torna', 'freze', 'kontrol'], emirler: [{ sayfa: ana, saglam: { 10: 8, 20: 5, 30: 8 } }] }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
