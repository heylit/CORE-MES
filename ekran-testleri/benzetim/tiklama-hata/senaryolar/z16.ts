import { emirAc, emriOku, firmaAc, hammaddeGir, parcaKur, planaAl, terminaleGonder } from '../../tiklama/hazirlik.ts';
import { basiliTut, bekleGorunsun, dugme, sec, tikla, yazmayiBekle } from '../../tiklama/ekran.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { baslamaSaatleri, eksiYok, kg, sayimlar } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { firmaSec, yerPenceresiAc } from '../fason-penceresi.ts';

const OKUT = 'OP 10 ekrandayken hammaddenin etiketi okutulur: "yanlış malzeme" çıkmaz';
const TORNA = "OP 10'da 4 sağlam sayılır, iş bitirilir";
const GEC = '"Sıradaki işe geç": fason bekleyen OP 25 açılmaz, ekran beklenen adımı yazar';
const SON = 'Son denetim';

// Rota: OP 10 ve OP 25 aynı tezgâhta, OP 20 fasonda. İstasyonun listesinde fason adım görünmez; atlanırsa operatör işlenmemiş parçayı sayar.
export const z16: TiklamaSenaryosu = {
  ad: 'Z16', baslik: 'Fason adımdan sonra "Sıradaki işe geç" (5031)', tesis: 1,
  adimlar: [OKUT, TORNA, GEC, SON],
  async kos(s) {
    const { i } = s.k;
    let parca!: Awaited<ReturnType<typeof parcaKur>>;
    let emirId = 0;
    let t!: Terminal;
    await s.adim(HAZIRLIK_ADIMI, async () => {
      const firma = await firmaAc(s.k, 'fason');
      const { sayfa } = await s.cihaz('ornek.planlama');
      parca = await parcaKur(s.k, s.tesis);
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
      // Fasondaki adımın terminal paketi yoktur.
      await terminaleGonder(i, (await emriOku(i, emirId)).isEmirleri.filter((x) => x.opNo !== 20));
      await hammaddeGir(s.k, parca, kg(4), s.tesis.torna.id);
    });
    await s.adim(OKUT, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await s.esit('Açılan operasyon', 10, () => t.op());
      await t.sayfa.keyboard.type(`MLZ:${String(parca.hammaddeNo)}`);
      await t.sayfa.keyboard.press('Enter');
      await bekleGorunsun('Okutmanın cevabı', t.sayfa.getByText(parca.hammaddeAd).or(t.sayfa.getByText(/malzeme/i)).first());
      await s.esit('"Yanlış malzeme" iletisi', 0, () => t.sayfa.getByText(/^Yanlış malzeme/).filter({ visible: true }).count(), 0);
    });
    await s.adim(TORNA, async () => {
      await t.baslat();
      await t.topluGiris(4);
      await s.esit('Sunucuda OP 10', 4, async () => (await sayimlar(i, emirId))[10] ?? 0);
      await yazmayiBekle('Bitir', t.sayfa, /\/api\/arkon\/kayitlar\/events\/ekle$/, () => basiliTut('Bitir', dugme(t.sayfa, /^Bitir/)));
    });
    await s.adim(GEC, async () => {
      await tikla('Sıradaki işe geç', dugme(t.sayfa, /Sıradaki işe geç/));
      await t.sayfa.waitForTimeout(1_500);
      await s.esit('Geçince ekrandaki operasyon', 10, () => t.op(), 0);
      await bekleGorunsun('Beklenen fason adım', t.sayfa.getByText(/önceki adımı bekliyor · Op 20 .*\(fason\)/).first());
      await s.esit('OP 25 başlama saati', null, async () => (await baslamaSaatleri(i, emirId))[25] ?? null, 0);
    });
    await s.adim(SON, async () => {
      await s.esit('Sunucuda sayımlar', [4, 0, 0], async () => { const n = await sayimlar(i, emirId); return [n[10] ?? 0, n[20] ?? 0, n[25] ?? 0]; });
      await eksiYok(i, parca);
      s.hataYok();
    });
  },
};
