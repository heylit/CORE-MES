import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { emriOku, parcaninEmri, planaAl, terminaldeEmir, terminaleGonder } from '../../tiklama/hazirlik.ts';
import { Kalite } from '../../tiklama/kalite.ts';
import { acikKollar, sayimlar, sonDenetim } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { KontrolTerminali, Terminal } from '../../tiklama/terminal.ts';
import { emrinLotlari } from '../lotlar.ts';

const OTEKI = "Aynı malzemeden başka emrin 2 parçası OP 30'da bekler";
const TORNA = "OP 10'da 8 sayılır, frezeye teslim edilir";
const FREZE = "OP 20'de 6 sağlam, 2 hatalı girilir; kalite Rework der, planlama işi açar";
const REWORK = 'Rework adımı ve tekrar OP 20 ikişer adetle biter: 2 parça düzelir';
const TESLIM = "6'lık ve rework'ten dönen 2'lik lot birlikte OP 30'a teslim edilir";
const KONTROL = "OP 30'da 8 sağlam sayılır; öteki emrin 2 parçası yerinde durur";
const SON = 'Son denetim';

export const l2: TiklamaSenaryosu = {
  ad: 'L2', baslik: "Rework'ten dönen lot (4753)", tesis: 1,
  adimlar: [OTEKI, TORNA, FREZE, REWORK, TESLIM, KONTROL, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze, kontrol } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let oteki!: Awaited<ReturnType<typeof parcaninEmri>>;
    let kolEmri!: Awaited<ReturnType<typeof emriOku>>;
    let t!: Terminal, f!: Terminal, k!: KontrolTerminali, sayfa!: EmirSayfasi, kol!: EmirSayfasi;
    const sayildi = (op: number, adet: number, emirId = kurulan.emir.id): Promise<void> => s.esit(`Sunucuda OP ${String(op)}`, adet, async () => (await sayimlar(i, emirId))[op] ?? 0);
    const otekiDurur = (): Promise<void> => s.esit('Öteki emrin lotunda parça', 2, async () => (await emrinLotlari(i, oteki.id)).reduce((n, l) => n + l.adet, 0));
    await s.adim(HAZIRLIK_ADIMI, async () => {
      kurulan = await terminaldeEmir(s.k, s.tesis, 8);
      oteki = await parcaninEmri(s.k, s.tesis, kurulan.parca, 2);
    });
    await s.adim(OTEKI, async () => {
      const yap = async (terminal: Terminal, op: number): Promise<void> => {
        await terminal.emreGec(oteki.no, op);
        if (op === 20) await terminal.teslimAl();
        await terminal.baslat();
        await terminal.topluGiris(2);
        await sayildi(op, 2, oteki.id);
        await terminal.teslimEt(2);
        await terminal.bitir();
      };
      t = await s.terminal('ornek.operator1', torna);
      await yap(t, 10);
      f = await s.terminal('ornek.operator2', freze);
      await yap(f, 20);
      k = await s.kontrol(kontrol);
      await s.esit('OP 30 teslim alınan', 2, () => k.teslimAl(kurulan.parca.mamulAd), 0);
    });
    await s.adim(TORNA, async () => {
      await t.emreGec(kurulan.emir.no, 10);
      await t.baslat();
      await t.topluGiris(8);
      await sayildi(10, 8);
      await t.teslimEt(8);
      await t.bitir();
    });
    await s.adim(FREZE, async () => {
      await f.sayfa.reload();
      await f.hazir();
      await f.emreGec(kurulan.emir.no, 20);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(6);
      await f.hataliGir(2);
      await sayildi(20, 6);
      await new Kalite((await s.cihaz('ornek.kalite')).sayfa).hataliyaKarar(kurulan.emir.no, 2, 'Rework');
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      const kollar = await acikKollar(i, kurulan.emir.id);
      await s.esit('Açık rework kolu', 1, () => Promise.resolve(kollar.length), 0);
      kol = new EmirSayfasi(sayfa.sayfa, kollar[0]!);
      await sayfa.reworkOnerisiniOnayla(kurulan.emir.no, 2, 'CPK', freze.makineKod);
      await planaAl(i, kol.emirId);
      kolEmri = await emriOku(i, kol.emirId);
      await terminaleGonder(i, kolEmri.isEmirleri.filter((e) => e.opNo >= 16));
    });
    await s.adim(REWORK, async () => {
      for (const is of kolEmri.isEmirleri.filter((e) => e.opNo >= 16)) {
        await f.emreGec(kolEmri.no, is.opNo);
        await f.calistir();
        await f.topluGiris(2);
        await sayildi(is.opNo, 2, kol.emirId);
        await f.bitir();
      }
    });
    await s.adim(TESLIM, async () => {
      await f.emreGec(kurulan.emir.no, 20);
      await f.lotlariTeslimEt([6, 2]);
      await f.bitir();
      await s.esit('OP 30 teslim alınan', 8, () => k.teslimAl(kurulan.parca.mamulAd), 0);
    });
    await s.adim(KONTROL, async () => {
      await k.emreGec(kurulan.emir.no);
      await k.baslat();
      await k.hepsiniKabulEt();
      await sayildi(30, 8);
      await sayildi(30, 0, oteki.id);
      await otekiDurur();
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, {
        parca: kurulan.parca, tesis: s.tesis, bitenler: ['torna', 'freze'],
        emirler: [{ sayfa, saglam: { 10: 8, 20: 6, 30: 8 } }, { sayfa: kol, saglam: { 20: 2 } }],
      }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
