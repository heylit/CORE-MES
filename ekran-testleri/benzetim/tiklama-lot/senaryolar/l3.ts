import { okuyucuYaz } from '../../../ortak.ts';
import { DepoIsleri } from '../../tiklama/depo.ts';
import { EmirSayfasi } from '../../tiklama/emir-sayfasi.ts';
import { SayiHatasi, bekleGorunsun, dugme, sayfaAc, tikla, varsaTikla, yaz, yazmayiBekle } from '../../tiklama/ekran.ts';
import { PARCA_BASI_KG, terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { sayimlar, sonDenetim } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';
import { emrinLotlari } from '../lotlar.ts';
import type { EmrinLotu } from '../lotlar.ts';

const BOL = "Depo 4'lük lotu 3 ve 1 olarak böler";
const HATALI = "1'lik lotun parçası hatalı girilir: lotta parça kalmaz";
const LISTELER = 'Depo işleri, Yapılanlar ve Malzeme akışı açılır';
const OKUT = 'Boşalan lotun kartı okutulur: hata vermez, 0 adet gösterir';
const SURER = 'Emir 3 sağlamla devam eder';
const SON = 'Son denetim';

export const l3: TiklamaSenaryosu = {
  ad: 'L3', baslik: 'Bütün parçası hatalı lot (4739)', tesis: 1,
  adimlar: [BOL, HATALI, LISTELER, OKUT, SURER, SON],
  async kos(s) {
    const { i } = s.k;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let t!: Terminal, depo!: DepoIsleri;
    let tekli!: EmrinLotu, uclu!: EmrinLotu;
    const sayildi = (op: number, adet: number): Promise<void> => s.esit(`Sunucuda OP ${String(op)}`, adet, async () => (await sayimlar(i, kurulan.emir.id))[op] ?? 0);
    const lotlar = (): Promise<EmrinLotu[]> => emrinLotlari(i, kurulan.emir.id);
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, 4); });
    await s.adim(BOL, async () => {
      depo = new DepoIsleri((await s.cihaz('ornek.depo')).sayfa);
      const ilk = (await lotlar())[0]!;
      await sayfaAc(depo.sayfa, '/stok/uretim-lotlari');
      await tikla(`${ilk.no} lotunu böl`, dugme(depo.sayfa, `${ilk.no} lotunu böl`), 30_000);
      const p = await bekleGorunsun('Lotu böl penceresi', depo.sayfa.getByRole('dialog', { name: /^Lotu böl/ }));
      await yaz('Ayrılacak miktar', p.getByLabel('Ayrılacak miktar'), String(PARCA_BASI_KG).replace('.', ','));
      await yazmayiBekle('Böl', depo.sayfa, /\/uretim-lotlari\/\d+\/bol$/, () => tikla('Böl', dugme(p, 'Böl')));
      await s.esit('Lotlardaki parça', [1, 3], async () => (await lotlar()).map((l) => l.adet).sort((a, b) => a - b));
      [tekli, uclu] = (await lotlar()).sort((a, b) => a.adet - b.adet) as [EmrinLotu, EmrinLotu];
    });
    await s.adim(HATALI, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await t.baslat(tekli.no);
      if (t.sorulanLotlar.length === 0) throw new SayiHatasi('İki lot varken "Hangi lotla?"', 'sorulur', 'sorulmadı');
      await t.hataliGir(1, 0, tekli.no);
      await s.esit('Lotlardaki parça', [0, 3], async () => {
        const hepsi = await lotlar();
        return [tekli, uclu].map(({ id }) => hepsi.find((l) => l.id === id)?.adet ?? null);
      });
    });
    await s.adim(LISTELER, async () => {
      await depo.ac();
      await sayfaAc(depo.sayfa, '/stok?bolum=yapilanlar');
      await bekleGorunsun('Yapılanlar satırı', depo.sayfa.locator('tbody tr'), 30_000);
      await sayfaAc(depo.sayfa, '/stok?pencere=akis');
      await bekleGorunsun('Malzeme akışında emir', depo.sayfa.getByRole('dialog').getByText(kurulan.emir.no), 30_000);
      s.hataYok();
    });
    await s.adim(OKUT, async () => {
      await depo.ac();
      await tikla('Okut', dugme(depo.sayfa, /^Okut(, \d+ gelen teslim)?$/));
      // Götürülecek işi olan depocunun paneli onlarla açılır; kart okuyucu "Okut"tadır.
      await varsaTikla(depo.sayfa.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Okut/ }));
      await depo.sayfa.waitForTimeout(500);
      await okuyucuYaz(depo.sayfa, `RP:${String(tekli.id)}`);
      await bekleGorunsun('Okutulan kart', depo.sayfa.getByText(tekli.no), 15_000);
      await bekleGorunsun('0 adet', depo.sayfa.getByText(/(^|\s)0 adet/), 15_000);
      s.hataYok();
    });
    await s.adim(SURER, async () => {
      await t.topluGiris(3);
      await sayildi(10, 3);
      await t.teslimEt(3);
      const f = await s.terminal('ornek.operator2', s.tesis.freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(3);
      await sayildi(20, 3);
    });
    await s.adim(SON, async () => {
      const sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sonDenetim(i, { parca: kurulan.parca, tesis: s.tesis, bitenler: [], emirler: [{ sayfa, saglam: { 10: 3, 20: 3 } }] }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
