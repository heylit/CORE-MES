import { ATOLYE_ROLLERI, DEPO, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { senaryo } from '../senaryo.ts';

// Y6 (4862): freze "Teslim al" demeden sayar, birini hatalı ayırır, kalite kabul eder; parça ancak ondan sonra teslim alınır.
// Beklenen 4862 kabul maddesi 1'dendir: teslimden sonra frezede yalnız OP 20'den çıkmış 3 parça durur, eksi ve artan OP 10 parçası kalmaz.
export default senaryo({
  ad: 'hata-gec-teslim',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y6: teslimden sonra eksi kapanır',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze', 'kontrol']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 3);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 3));
    const [op10, op20] = e.isler as [IsEmri, IsEmri, IsEmri];
    const neden = await a.hurdaNedeni();
    await a.tamamla(e, op10, 3);
    const [t] = await a.parcaGonder(e, op10, op20, 3);

    await a.baslat(e, op20);
    await a.say(op20, 2);
    await a.karar(await a.hatali(e, op20, 1, neden), 'kabul');
    await a.teslimAl(DEPO, t);

    await a.sayilar(DEPO, 'Y6: teslimden sonra eksi kapanır', '4862 kabul maddesi 1: OP 10 hâlinde 0, OP 20 hâlinde 3',
      { op10Hali: 0, op20Hali: 3, eksi: 0, tornada: 0 }, async () => {
        const f = await a.durumlar(p.hammaddeNo, `IST-${String(op20.ist.id)}`);
        const torna = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
        const op10Hali = f.filter((x) => x.statuId === t.statuId);
        const net = (l: typeof f): number => l.reduce((n, x) => n + x.adet, 0);
        return { op10Hali: net(op10Hali.filter((x) => x.adet > 0)), op20Hali: net(f.filter((x) => x.statuId !== t.statuId)), eksi: f.filter((x) => x.adet < 0).length, tornada: torna.ham + torna.islenmis };
      });
  }),
});
