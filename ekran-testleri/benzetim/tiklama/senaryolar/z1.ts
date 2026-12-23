import { terminaldeEmir } from '../hazirlik.ts';
import { EmirSayfasi } from '../emir-sayfasi.ts';
import { SayiHatasi } from '../ekran.ts';
import { baslamaSaatleri, sayimlar, sonDenetim } from '../kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../sahne.ts';
import type { TiklamaSenaryosu } from '../sahne.ts';
import type { Terminal } from '../terminal.ts';

const OP10_BASLAT = 'OP 10 başlatılır';
const OP15_SAY = "Yenilemeden OP 15'e geçilir, başlatılır, 1 sayılır";
const OP10_SAY = "OP 10'a dönülür, 1 sayılır";
const TOPLU = "OP 15'e yeniden geçilir, toplu 2 girilir";
const SAAT = 'İki operasyonun başlama saati kayıtlı';
const SON = 'Son denetim';

export const z1: TiklamaSenaryosu = {
  ad: 'Z1', baslik: 'Aynı makinede aynı emrin iki operasyonu (4747)', tesis: 1,
  adimlar: [OP10_BASLAT, OP15_SAY, OP10_SAY, TOPLU, SAAT, SON],
  async kos(s) {
    const { i } = s.k;
    let t!: Terminal;
    let kurulan!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let sayfa!: EmirSayfasi;
    const sayildi = (op: number, adet: number) => async (): Promise<void> => {
      await s.esit(`Terminalde OP ${String(op)}`, adet, async () => (await t.sayilar()).iyi);
      await s.esit(`Sunucuda OP ${String(op)}`, adet, async () => (await sayimlar(i, kurulan.emir.id))[op] ?? 0);
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      const { sayfa: ekran } = await s.cihaz('ornek.planlama');
      kurulan = await terminaldeEmir(s.k, s.tesis, 4, async (emirId) => {
        sayfa = new EmirSayfasi(ekran, emirId);
        await sayfa.ac();
        await sayfa.adimEkle(10, 'TRN');
        await sayfa.makineSec(15, s.tesis.torna.makineKod);
      });
    });
    const no = (): string => kurulan.parca.mamulAd;
    await s.adim(OP10_BASLAT, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await s.esit('Açılan operasyon', 10, () => t.op());
      await t.baslat();
    });
    await s.adim(OP15_SAY, async () => {
      await t.iseGec(no(), 15);
      await t.baslat();
      await t.iyiArti(1, true);
      await sayildi(15, 1)();
    });
    await s.adim(OP10_SAY, async () => {
      await t.iseGec(no(), 10);
      await t.calistir();
      await t.iyiArti();
      await sayildi(10, 1)();
    });
    await s.adim(TOPLU, async () => {
      await t.iseGec(no(), 15);
      await t.calistir();
      await t.topluGiris(2, true);
      await sayildi(15, 3)();
      await s.esit('Sunucuda OP 10', 1, async () => (await sayimlar(i, kurulan.emir.id))[10] ?? 0);
    });
    await s.adim(SAAT, async () => {
      const saat = await baslamaSaatleri(i, kurulan.emir.id);
      for (const op of [10, 15]) if (saat[op] === null || saat[op] === undefined) throw new SayiHatasi(`OP ${String(op)} başlama saati`, 'kayıtlı', 'yok');
    });
    await s.adim(SON, async () => {
      await sonDenetim(i, { parca: kurulan.parca, tesis: s.tesis, bitenler: [], emirler: [{ sayfa, saglam: { 10: 1, 15: 3 } }] }, (a, b, c) => s.esit(a, b, c));
      s.hataYok();
    });
  },
};
