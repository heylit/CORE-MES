import { gunEkle } from '../../senaryolar/uretim.ts';
import { BIRIM_FIYAT, firmaAc, hammaddeGir, mamulunEmri, parcaKur, planaAl } from '../hazirlik.ts';
import { DEPO_YERI, DepoIsleri } from '../depo.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { bakiyeler, kg, sayimlar, sonDenetim, yerdekiler } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import { Siparis } from '../siparis.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';

const ADET = 10;
const SIPARIS = 'Satış 10 adetlik sipariş açar, müdür onaylar';
const PLAN = 'Emir plana alınır ve terminale gönderilir';
const MALZEME = 'Depo 25 kg verir, torna teslim alır';
const TORNA = "OP 10'da 10 sayılır, frezeye teslim edilir";
const FREZE = "Freze teslim alır, OP 20'de 10 sayılır, son kontrole teslim edilir";
const KONTROL = 'Son kontrol 10 adedi kabul eder, parça depoya girer';

export const o1: TiklamaSenaryosu = {
  ad: 'Ö1', baslik: 'Düz iş, siparişten faturaya', tesis: 1,
  adimlar: [SIPARIS, PLAN, MALZEME, TORNA, FREZE, KONTROL],
  async kos(s) {
    const { i, bugun } = s.k;
    const { torna, freze, kontrol } = s.tesis;
    let parca!: Awaited<ReturnType<typeof parcaKur>>;
    let firma!: Awaited<ReturnType<typeof firmaAc>>;
    let emir!: Awaited<ReturnType<typeof mamulunEmri>>;
    let sayfa!: EmirSayfasi, depo!: DepoIsleri;
    let siparisId = 0;
    const sayildi = (op: number): Promise<void> => s.esit(`Sunucuda OP ${String(op)}`, ADET, async () => (await sayimlar(i, emir.id))[op] ?? 0);
    const hammadde = async (): Promise<number> => (await bakiyeler(i, parca.hammaddeNo)).filter((b) => b.statuId === null).reduce((n, b) => n + b.miktar, 0);
    await s.adim(HAZIRLIK_ADIMI, async () => {
      parca = await parcaKur(s.k, s.tesis);
      firma = await firmaAc(s.k, 'musteri');
      await hammaddeGir(s.k, parca, kg(ADET), null);
    });
    await s.adim(SIPARIS, async () => {
      siparisId = await new Siparis((await s.cihaz('ornek.satis')).sayfa)
        .ac({ firmaAd: firma.ad, malzemeKod: parca.mamulKod, adet: ADET, fiyat: BIRIM_FIYAT, termin: gunEkle(bugun, 21) });
      await new Siparis((await s.cihaz('ornek.mudur')).sayfa).onayla(siparisId);
      emir = await mamulunEmri(i, parca.mamulNo);
    });
    await s.adim(PLAN, async () => {
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, emir.id);
      await sayfa.ac();
      await sayfa.planaAl();
      // Plan stüdyosundaki yerleştirme senaryonun konusu değildir; uçtan yapılır.
      await planaAl(i, emir.id);
      await sayfa.terminaleGonder(emir.no, [10, 20, 30]);
    });
    await s.adim(MALZEME, async () => {
      depo = new DepoIsleri((await s.cihaz('ornek.depo')).sayfa);
      await depo.uretimeVer(emir.no, kg(ADET));
      const t = await s.terminal('ornek.operator1', torna);
      await t.teslimAl();
      await s.esit('Tornada hammadde (kg)', [kg(ADET)], () => yerdekiler(i, parca.hammaddeNo, `IST-${String(torna.id)}`));
    });
    await s.adim(TORNA, async () => {
      const t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.topluGiris(ADET);
      await sayildi(10);
      await s.esit('Kalan hammadde (kg)', 0, hammadde);
      await t.teslimEt(ADET);
      await t.bitir();
    });
    await s.adim(FREZE, async () => {
      const f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(ADET);
      await sayildi(20);
      await f.teslimEt(ADET);
      await f.bitir();
    });
    await s.adim(KONTROL, async () => {
      const k = await s.kontrol(kontrol);
      const alinan = await k.teslimAl(parca.mamulAd);
      await s.esit('OP 30 teslim alınan', ADET, () => Promise.resolve(alinan), 0);
      await k.baslat();
      await k.hepsiniKabulEt();
      await sayildi(30);
      await k.bitirDepoyaVer(DEPO_YERI);
      await depo.teslimAl(emir.no);
      await s.esit('Depoda ürün', [ADET], () => yerdekiler(i, parca.mamulNo, DEPO_YERI), 10_000);
    });
    void sonDenetim;
  },
};
