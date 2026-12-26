import { bekleGorunsun, dugme, sec, tikla, yazmayiBekle } from '../../tiklama/ekran.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { emirAc, emriOku, firmaAc, hammaddeGir, parcaKur, planaAl, terminaleGonder } from '../../tiklama/hazirlik.ts';
import { eksiYok, kg, sayimlar } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { firmaSec, yerPenceresiAc } from '../fason-penceresi.ts';

const TORNA = "OP 10'da 4 sağlam sayılır, iş bitirilir";
const YER = 'Terminal sonraki yeri fason (OP 20) yazar, parçayı teslim ettirmez';
const SON = 'Son denetim';

// Rota: OP 10 torna, OP 20 fason, OP 25 aynı torna, OP 30 son kontrol; OP 10'un çıktısı kendi yarı mamul kartıdır. Parça hangi adımdan
// çıktığını statüsüyle söyleyemez: ekran onu OP 25'ten çıkmış sanırsa son kontrole teslim ettirir ve fason atlanır.
export const z18: TiklamaSenaryosu = {
  ad: 'Z18', baslik: 'Aynı tezgâha iki kez uğrayan işte parçanın sonraki yeri (5115)', tesis: 1,
  adimlar: [TORNA, YER, SON],
  async kos(s) {
    const { i } = s.k;
    let parca!: Awaited<ReturnType<typeof parcaKur>>;
    let emirId = 0;
    let t!: Terminal;
    await s.adim(HAZIRLIK_ADIMI, async () => {
      const firma = await firmaAc(s.k, 'fason');
      const { sayfa } = await s.cihaz('ornek.planlama');
      parca = await parcaKur(s.k, s.tesis, { op10Karti: true });
      emirId = (await emirAc(s.k, parca, 4)).id;
      const emir = new EmirSayfasi(sayfa, emirId);
      await emir.ac();
      await emir.adimEkle(20, 'TRN');
      await emir.makineSec(25, s.tesis.torna.makineKod);
      const p = await yerPenceresiAc(sayfa, 20);
      await sec('Nerede yapılır', p.getByLabel('Nerede yapılır'), 'fason');
      await firmaSec(sayfa, p, firma.ad);
      await yazmayiBekle('Kaydet', sayfa, /\/adimli-emirler\/.+/, () => tikla('Kaydet', dugme(p, 'Kaydet')));
      await p.waitFor({ state: 'hidden' });
      await planaAl(i, emirId);
      await terminaleGonder(i, (await emriOku(i, emirId)).isEmirleri.filter((x) => x.opNo !== 20));
      await hammaddeGir(s.k, parca, kg(4), s.tesis.torna.id);
    });
    await s.adim(TORNA, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await s.esit('Açılan operasyon', 10, () => t.op());
      await t.baslat();
      await t.topluGiris(4);
      await s.esit('Sunucuda OP 10', 4, async () => (await sayimlar(i, emirId))[10] ?? 0);
    });
    await s.adim(YER, async () => {
      const malzeme = await t.malzemeGorunumu();
      const teslim = dugme(malzeme, /^Teslim et: /);
      const fason = malzeme.getByText(/Sıradaki: OP 20 .*, fason\./);
      await bekleGorunsun('Çıkan parçanın sonraki yeri', teslim.or(fason));
      await s.esit('Teslim et düğmesi', 0, () => teslim.filter({ visible: true }).count(), 0);
    });
    await s.adim(SON, async () => {
      await eksiYok(i, parca);
      s.hataYok();
    });
  },
};
