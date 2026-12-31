import { emriOku, planaAl, terminaldeEmir, terminaleGonder } from '../hazirlik.ts';
import { DEPO_YERI } from '../depo.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { SayiHatasi } from '../ekran.ts';
import { istasyonKodu, kg, sayimlar, sonDenetim, yerdekiler } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';
import type { Terminal } from '../terminal.ts';

const AYIR = "OP 10 sayılmadan kol ayrılır: 4 adet, OP 10'dan sonra, OP 30'da birleşir; OP 20'sine makine seçilir";
const TORNA = "OP 10'da 10 sayılır, 10'u birden frezeye teslim edilir, OP 10 bitirilir";
const ALMA = 'Freze ana emirden 10 parçayı teslim alır';
const KOL = 'Frezede kolda 4 sayılır, kol bitirilir';
const ANA = 'Frezede ana emirde 6 sayılır';
const TESLIM = "Kolun 4 ve ana emrin 6 parçası OP 30'a teslim edilir";
const KONTROL = "OP 30'da 10";
const SON = 'Son denetim';

export const z5: TiklamaSenaryosu = {
  ad: 'Z5', baslik: 'İşi ikiye ayırmak (4756)', tesis: 1,
  adimlar: [AYIR, TORNA, ALMA, KOL, ANA, TESLIM, KONTROL, SON],
  async kos(s) {
    const { i } = s.k;
    const { torna, freze } = s.tesis;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let ana!: EmirSayfasi, t!: Terminal, f!: Terminal;
    let kolId = 0;
    const sayildi = (emirId: () => number, op: number, adet: number): Promise<void> =>
      s.esit(`Sunucuda OP ${String(op)}`, adet, async () => (await sayimlar(i, emirId()))[op] ?? 0);
    const frezede = (ne: string, beklenen: number[]): Promise<void> => s.esit(ne, beklenen, () => yerdekiler(i, kurulan.parca.hammaddeNo, istasyonKodu(freze.id)));
    await s.adim(HAZIRLIK_ADIMI, async () => { kurulan = await terminaldeEmir(s.k, s.tesis, 10); });
    await s.adim(AYIR, async () => {
      ana = new EmirSayfasi((await s.cihaz('ornek.planlama')).sayfa, kurulan.emir.id);
      await ana.ac();
      kolId = await ana.kolAyir(1, 3, 4);
      const kol = new EmirSayfasi(ana.sayfa, kolId);
      await kol.ac();
      await kol.makineSec(20, freze.makineKod);
      await planaAl(i, kolId);
      await terminaleGonder(i, (await emriOku(i, kolId)).isEmirleri);
    });
    await s.adim(TORNA, async () => {
      t = await s.terminal('ornek.operator1', torna);
      await t.baslat();
      await t.topluGiris(10);
      await sayildi(() => kurulan.emir.id, 10, 10);
      await t.teslimEt(10);
      // Kol, üst emirde ayrıldığı adım bitmeden başlamaz.
      await t.bitir();
    });
    await s.adim(ALMA, async () => {
      f = await s.terminal('ornek.operator2', freze);
      await f.emreGec(kurulan.emir.no, 20);
      await f.teslimAl();
      // Lot akışında kolun 4 parçası kendi lotuyla ayrı satırdadır: satırların toplamına bakılır, eksi satır olmaz. Lotsuz işte tek satır olmalıdır.
      if (s.k.lotAkisi === true) {
        const satirlar = (): Promise<number[]> => yerdekiler(i, kurulan.parca.hammaddeNo, istasyonKodu(freze.id));
        await s.esit('Frezede parça (kg)', kg(10), async () => (await satirlar()).reduce((n, x) => n + x, 0));
        await s.esit('Frezede eksi satır (kg)', [], async () => (await satirlar()).filter((n) => n < 0));
      } else {
        await frezede('Frezede parça (kg)', [kg(10)]);
      }
    });
    await s.adim(KOL, async () => {
      const kol = await emriOku(i, kolId);
      await f.emreGec(kol.no, 20);
      if (await f.buradakiGirdi() === 0) throw new SayiHatasi('Kolda elde', '0 değil', '0');
      const uyari = (await f.baslat()).find((u) => /eksiye/i.test(u));
      if (uyari !== undefined) throw new SayiHatasi('Kol başlarken "eksiye düştü" uyarısı', 'yok', uyari.slice(0, 200));
      await f.topluGiris(4);
      await sayildi(() => kolId, 20, 4);
      // Biten kol ana emre katılır; parçası OP 30'a ana emirden teslim edilir.
      await f.bitir();
    });
    await s.adim(ANA, async () => {
      await f.emreGec(kurulan.emir.no, 20);
      await f.calistir();
      await f.topluGiris(6);
      await sayildi(() => kurulan.emir.id, 20, 6);
      const eksi = (await yerdekiler(i, kurulan.parca.hammaddeNo, istasyonKodu(freze.id))).filter((n) => n < 0);
      if (eksi.length > 0) throw new SayiHatasi('Frezede eksi satır (kg)', 'yok', eksi.join(', '));
    });
    await s.adim(TESLIM, async () => {
      await f.teslimEt(10);
      await f.bitir();
    });
    await s.adim(KONTROL, async () => {
      const k = await s.kontrol(s.tesis.kontrol);
      await s.esit('OP 30 teslim alınan', 10, () => k.teslimAl(kurulan.parca.mamulAd), 0);
      await frezede('Frezede kalan parça (kg)', []);
      await k.baslat();
      await k.hepsiniKabulEt();
      await sayildi(() => kurulan.emir.id, 30, 10);
      await k.bitirDepoyaVer(DEPO_YERI);
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, {
        parca: kurulan.parca, tesis: s.tesis, bitenler: ['torna', 'freze'],
        emirler: [{ sayfa: ana, saglam: { 10: 10, 20: 6, 30: 10 } }, { sayfa: new EmirSayfasi(ana.sayfa, kolId), saglam: { 20: 4 } }],
      }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
