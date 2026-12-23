import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { senaryo } from '../senaryo.ts';

// Y7 (4770 Risk R2): 6 ve 4 parçalık iki hammadde lotuyla 10 sağlam sayılır, sonra 5'inin hurda olduğu anlaşılır ve düzeltilir.
// Beklenen elle hesaptır: her lotun kullandığı hammadde düzeltmeden önce de sonra da aynıdır; sağlamdan düşen 5 parça hangi lotlardan
// çıktıysa hurda da o lotlardan ve o kadar yazılır. Bir lotun hammaddesi geri gelir ya da ötekinden fazla düşerse izlenebilirlik bozulur.
export default senaryo({
  ad: 'hata-lot-dagilimi',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y7: hurda, düşen sağlamın lotlarına yazılır',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    const lotlar = [await a.malzemeGelsin(p.hammaddeNo, 6), await a.malzemeGelsin(p.hammaddeNo, 4)] as const;
    await a.malzemeVer(e, lotlar[0], 6);
    await a.malzemeVer(e, lotlar[1], 4);
    const op10 = e.isler[0] as IsEmri;
    const neden = await a.hurdaNedeni();
    const yer = `IST-${String(op10.ist.id)}`;
    const lotta = async (): Promise<Record<string, number>> => {
      const l = await a.durumlar(p.hammaddeNo, yer);
      const net = (partiId: number, islenmis: boolean): number => l.filter((x) => x.partiId === partiId && (x.statuId !== null) === islenmis).reduce((n, x) => n + x.adet, 0);
      const [x, y] = lotlar.map((s) => s.partiId) as [number, number];
      return { hamA: net(x, false), hamB: net(y, false), saglam: net(x, true) + net(y, true), saglamA: net(x, true), saglamB: net(y, true), eksi: l.filter((s) => s.adet < 0).length };
    };

    // İstasyonda iki lot varken terminal hangisiyle çalışıldığını sorar; operatör A'nın kartını okutur, B'ninkini okutmayı unutur.
    const kart = await a.kartSec(e, lotlar[0].partiId);
    await a.baslat({ ...e, kart }, op10);
    await a.say(op10, 10, OPERATOR, kart);
    await a.sayilar(DEPO, 'Y7: 10 sağlam iki lottan çıkar', 'elle hesap: A lotu 6, B lotu 4 parça', { hamA: 0, hamB: 0, saglamA: 6, saglamB: 4, eksi: 0 }, lotta);
    await a.say(op10, -5, OPERATOR, kart);
    await a.hurda(op10, 5, neden, OPERATOR, kart);
    await a.sayilar(DEPO, 'Y7: hurda, düşen sağlamın lotlarına yazılır', '4770 Risk R2: iki lotta da kullanılan hammadde değişmez',
      { hamA: 0, hamB: 0, saglam: 5, eksi: 0 }, lotta);
  }),
});
