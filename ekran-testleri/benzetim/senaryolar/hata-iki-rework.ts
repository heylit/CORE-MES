import { ATOLYE_ROLLERI, DEPO, OPERATOR, PLANLAMA, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z3 (4735): OP 20'de 1 sağlam 2 hatalı; rework'te biri düzelir, öteki yeniden hatalı çıkar ve ikinci rework'te düzelir. Beklenen: OP 30
// 3 parçayla biter, hurda 0, açık rework işi kalmaz, hammadde 7,5 kg bir kez düşer.
export default senaryo({
  ad: 'hata-iki-rework',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z3: OP 30 ve depo 3, hurda 0, açık rework yok',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze', 'kontrol']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 3);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 3));
    const [op10, op20, op30] = e.isler as [IsEmri, IsEmri, IsEmri];
    const neden = await a.hurdaNedeni();
    await a.tamamla(e, op10, 3);
    await a.teslimAl(OPERATOR, ...await a.parcaGonder(e, op10, op20, 3));
    await a.baslat(e, op20);
    await a.say(op20, 1);
    const ilk = await a.hatali(e, op20, 2, neden);
    await a.karar(ilk, 'rework');
    await a.ilkParca(e, op20);
    await a.bitir(op20);
    // Ana emrin OP 20 çıkışı, OP 30'a girendir: her düzelen parça ona eklenir (1, 2, 3).
    const cikti = async (beklenen: number): Promise<void> => a.sayilar(OPERATOR, `Z3: OP 20 çıkışı ${String(beklenen)}`, '4735: rework ile düzelen parça ana emre döner', { giren: beklenen },
      async () => ({ giren: alan(await a.oku(OPERATOR, `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op30.id)}/giren-siniri`), 'giren') as number }));
    await cikti(1);

    const r1 = await a.reworkPlanla(e, ilk, op20.ist);
    await a.tamamla(r1.emir, r1.rework, 2);
    await a.baslat(r1.emir, r1.tekrar);
    await a.say(r1.tekrar, 1);
    const ikinci = await a.hatali(r1.emir, r1.tekrar, 1, neden);
    await a.karar(ikinci, 'rework');
    await a.ilkParca(r1.emir, r1.tekrar);
    await a.bitir(r1.tekrar);
    await cikti(2);
    const r2 = await a.reworkPlanla(r1.emir, ikinci, op20.ist);
    await a.tamamla(r2.emir, r2.rework, 1);
    await a.tamamla(r2.emir, r2.tekrar, 1);
    await cikti(3);

    await a.teslimAl(OPERATOR, ...await a.parcaGonder(e, op20, op30, 3));
    await a.tamamla(e, op30, 3);
    await a.sayilar(DEPO, 'Z3: OP 30 ve depo 3, hurda 0, açık rework yok', '4735: 1 + 1 + 1 = 3', { op30: 3, depoda: 3, hurda: 0, acik: 0, atolyede: 0 }, async () => {
      const mamul = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.mamulNo)}`);
      const hm = liste(await a.oku(DEPO, `/api/stok/malzemeler/${String(p.hammaddeNo)}`), 'bakiyeler').reduce<number>((n, x) => n + Math.abs(Number(alan(x, 'miktar'))), 0);
      const isler = await Promise.all([r1.emir.id, r2.emir.id].map(async (id) => liste(await a.oku(PLANLAMA, `/api/adimli-emirler/${String(id)}`), 'emir', 'isEmirleri')));
      return { op30: (await a.sayim(e, op30.id)).saglam, depoda: Number(alan(mamul, 'satir', 'toplam')), hurda: (await a.sayim(e, op20.id)).hurda,
        acik: isler.flat().filter((x) => alan(x, 'durum') !== 'tamam').length, atolyede: hm };
    });
  }),
});
