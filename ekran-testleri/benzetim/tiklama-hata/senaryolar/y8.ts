import { emriOku, firmaAc, terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { dugme, sec, tikla, yaz, yazmayiBekle } from '../../tiklama/ekran.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { DepoIsleri } from '../../tiklama/depo.ts';
import { bakiyeler, kg, sayimlar } from '../../tiklama/kayitlar.ts';
import { alan, liste } from '../../senaryolar/uretim.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { firmaSec, kismiYaz, yerPenceresiAc } from '../fason-penceresi.ts';

const ADET = 10;
const KISMI = '"Bir kısmı fasonda" 4 adet yazılır, "Tamamı"na dönülüp kaydedilir: kol açılmaz, adımın hepsi fasondadır';
const IC = 'Termin yazılır, firma seçilir, "İç üretim"e dönülüp kaydedilir: firma ve termin gitmez';
const GIDER = "Yeniden fason seçilip kaydedilir: depo fasona 4'ü değil 10'un hepsini gönderir";
const SON = 'Ekran hatası yok';

// Y8: alan doldurulur, seçim değişince gizlenir; gizli alanın değeri kaydedilmez. Beklenen, ekranda en son görünendir.
export const y8: TiklamaSenaryosu = {
  ad: 'Y8', baslik: 'Gizlenen alanın değeri kaydedilmez', tesis: 1,
  adimlar: [KISMI, IC, GIDER, SON],
  async kos(s) {
    const { i } = s.k;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let sayfa!: EmirSayfasi, firma!: Awaited<ReturnType<typeof firmaAc>>;
    const op20 = async (): Promise<unknown> => liste(await i.oku('ornek.planlama', `/adimli-emirler/${String(kurulan.emir.id)}`), 'emir', 'isEmirleri').find((x) => alan(x, 'opNo') === 20);
    const emirSayisi = async (): Promise<number> => liste(await i.oku('ornek.planlama', '/uretim-emirleri'), 'emirler').filter((e) => alan(e, 'malzemeNo') === kurulan.parca.mamulNo).length;
    const kaydet = async (p: Awaited<ReturnType<typeof yerPenceresiAc>>): Promise<void> => {
      await yazmayiBekle('Kaydet', sayfa.sayfa, /\/(kismi-fason|uretim-yeri)$/, () => tikla('Kaydet', dugme(p, 'Kaydet')));
      await p.waitFor({ state: 'hidden' });
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      kurulan = await terminaldeEmir(s.k, s.tesis, ADET);
      firma = await firmaAc(s.k, 'fason');
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sayfa.ac();
    });
    await s.adim(KISMI, async () => {
      const once = await emirSayisi();
      const p = await yerPenceresiAc(sayfa.sayfa, 20);
      await sec('Nerede yapılır', p.getByLabel('Nerede yapılır'), 'fason');
      await kismiYaz(p, 4);
      await firmaSec(sayfa.sayfa, p, firma.ad);
      await sec('Ne kadarı', p.getByLabel('Ne kadarı'), 'tamami');
      await kaydet(p);
      await s.esit('Bu parçanın açık emri', once, emirSayisi);
      await s.esit('Emrin adedi', ADET, async () => (await emriOku(i, kurulan.emir.id)).adet);
      await s.esit('OP 20 yeri', { tur: 'fason', firma: firma.ad }, async () => ({ tur: alan(await op20(), 'kaynak', 'tur'), firma: alan(await op20(), 'kaynak', 'ad') }));
    });
    await s.adim(IC, async () => {
      const p = await yerPenceresiAc(sayfa.sayfa, 20);
      await yaz('Termin (gün)', p.getByLabel('Termin (gün)'), '9');
      await sec('Nerede yapılır', p.getByLabel('Nerede yapılır'), 'ic');
      await kaydet(p);
      await s.esit('OP 20 yeri', { tur: 'makine', termin: null }, async () => ({ tur: alan(await op20(), 'kaynak', 'tur'), termin: alan(await op20(), 'terminGun') ?? null }));
    });
    await s.adim(GIDER, async () => {
      const p = await yerPenceresiAc(sayfa.sayfa, 20);
      await sec('Nerede yapılır', p.getByLabel('Nerede yapılır'), 'fason');
      await firmaSec(sayfa.sayfa, p, firma.ad);
      await kaydet(p);
      const t = await s.terminal('ornek.operator1', s.tesis.torna);
      await t.baslat();
      await t.topluGiris(ADET);
      await s.esit('Sunucuda OP 10', ADET, async () => (await sayimlar(i, kurulan.emir.id))[10] ?? 0);
      await t.bitir();
      await new DepoIsleri((await s.cihaz('ornek.depo')).sayfa).fasonaGonder(kurulan.emir.no, ADET);
      await s.esit('Firmada parça (kg)', kg(ADET), async () =>
        (await bakiyeler(i, kurulan.parca.hammaddeNo)).filter((b) => b.konumKod.startsWith('FSN-')).reduce((n, b) => n + b.miktar, 0), 10_000);
    });
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
};
