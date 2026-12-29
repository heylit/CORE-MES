import { DEPO_YERI, DepoIsleri } from '../depo.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { emriOku, planaAl, terminaldeEmir, terminaleGonder } from '../hazirlik.ts';
import { Kalite } from '../kalite.ts';
import { acikKollar, sayimlar, sonDenetim, yerdekiler } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import { Sevkiyat } from '../sevkiyat.ts';
import { Siparis } from '../siparis.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';
import type { Terminal } from '../terminal.ts';

const ADET = 10;
const TORNA = "OP 10'da 10 sayılır, frezeye teslim edilir";
const FREZE = "OP 20'de 7 sağlam, 3 hatalı girilir";
const KARAR = 'Kalite birine Hurda, ikisine Rework der';
const DOLDUR = 'Planlama rework önerisini onaylar, iş terminale gider';
const REWORK = "Rework adımı ve tekrar OP 20 2'şer adetle biter, ana emre döner";
const KONTROL = "OP 30'un hedefi 9; 9 parça depoya girer";
const SEVK = 'Depo 9 adedi sevk eder, siparişte kalan 1';
const SON = 'Son denetim';

export const o2: TiklamaSenaryosu = {
  ad: 'Ö2', baslik: 'Bir hurda, iki rework', tesis: 1,
  adimlar: [TORNA, FREZE, KARAR, DOLDUR, REWORK, KONTROL, SEVK, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let sayfa!: EmirSayfasi, kol!: EmirSayfasi, f!: Terminal, depo!: DepoIsleri;
    let kolEmri!: Awaited<ReturnType<typeof emriOku>>;
    const sayildi = (op: number, n: number, emirId = kurulan.emir.id): Promise<void> => s.esit(`Sunucuda OP ${String(op)} sağlam`, n, async () => (await sayimlar(i, emirId))[op] ?? 0);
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
      f = await s.terminal('ornek.operator2', freze);
      await f.teslimAl();
      await f.baslat();
      await f.topluGiris(7);
      await f.hataliGir(1);
      await f.hataliGir(2);
      await sayildi(20, 7);
      await s.esit('Terminalde OP 20 adetleri', { hatali: 3, kalan: 0, toplam: ADET }, () => f.adetler());
      sayfa = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await sayfa.ac();
      await s.esit('Emir sayfasında OP 20 hatalı', 3, () => sayfa.adet(20, 'Hatalı'));
    });
    await s.adim(KARAR, async () => {
      const kalite = new Kalite((await s.cihaz('ornek.kalite')).sayfa);
      await kalite.hataliyaKarar(kurulan.emir.no, 1, 'Hurda');
      await kalite.hataliyaKarar(kurulan.emir.no, 2, 'Rework');
      await sayfa.ac();
      const kollar = await acikKollar(i, kurulan.emir.id);
      await s.esit('Açık rework kolu', 1, () => Promise.resolve(kollar.length), 0);
      kol = new EmirSayfasi(sayfa.sayfa, kollar[0]!);
    });
    await s.adim(DOLDUR, async () => {
      await sayfa.reworkOnerisiniOnayla(kurulan.emir.no, 2, 'CPK', freze.makineKod);
      await kol.ac();
      await planaAl(i, kol.emirId);
      kolEmri = await emriOku(i, kol.emirId);
      await terminaleGonder(i, kolEmri.isEmirleri.filter((e) => e.opNo >= 16));
    });
    await s.adim(REWORK, async () => {
      const [rework, tekrar] = kolEmri.isEmirleri.filter((e) => e.opNo >= 16);
      await f.emreGec(kolEmri.no, rework!.opNo);
      await f.calistir();
      await f.topluGiris(2);
      await sayildi(rework!.opNo, 2, kol.emirId);
      await f.bitir();
      await f.emreGec(kolEmri.no, tekrar!.opNo);
      await f.calistir();
      await f.topluGiris(2);
      await sayildi(tekrar!.opNo, 2, kol.emirId);
      await f.bitir();
    });
    await s.adim(KONTROL, async () => {
      await f.emreGec(kurulan.emir.no, 20);
      await f.teslimEt(9);
      await f.bitir();
      const k = await s.kontrol(s.tesis.kontrol);
      await s.esit('OP 30 teslim alınan', 9, () => k.teslimAl(kurulan.parca.mamulAd), 0);
      await k.baslat();
      await k.hepsiniKabulEt();
      await sayildi(30, 9);
      await k.bitirDepoyaVer(DEPO_YERI);
      depo = new DepoIsleri((await s.cihaz('ornek.depo')).sayfa);
      await depo.teslimAl(kurulan.emir.no, kurulan.parca.mamulAd);
      await s.esit('Depoda ürün', [9], () => yerdekiler(i, kurulan.parca.mamulNo, DEPO_YERI), 10_000);
    });
    await s.adim(SEVK, async () => {
      await new Sevkiyat(depo.sayfa).firmaAlacak(kurulan.emir.no);
      await depo.sevkEt(kurulan.emir.no, 9);
      await s.esit('Sevkten sonra depoda ürün', [], () => yerdekiler(i, kurulan.parca.mamulNo, DEPO_YERI), 10_000);
      const siparis = new Siparis((await s.cihaz('ornek.mudur')).sayfa);
      await siparis.sayfasiniAc(kurulan.emir.siparisId);
      await s.esit<(number | null)[]>('Siparişte sevk edilen ve kalan', [9, 1], async () => { const d = await siparis.durum(); return [d.sevkEdilen, d.kalan]; });
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, {
        parca: kurulan.parca, tesis: s.tesis, bitenler: ['torna', 'freze', 'kontrol'],
        emirler: [{ sayfa, saglam: { 10: ADET, 20: 7, 30: 9 } }, { sayfa: kol, saglam: { 20: 2 } }],
      }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
