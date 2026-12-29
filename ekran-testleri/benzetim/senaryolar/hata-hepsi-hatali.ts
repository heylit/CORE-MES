import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z2 (4730, 4755), uçtan yürüyen hâli: OP 10'da 3 parçanın üçü de hatalı çıkar, üçü de rework ile kurtulur. Beklenen: OP 10 0 sağlam 3
// hatalı; rework ve tekrar 3'er sağlam; 7,5 kg bir kez düşer; parçanın teslim yeri OP 20'nin frezesidir; OP 20 ve depo 3. Planın canlıya
// alınması tıklamalı koşudadır.
export default senaryo({
  ad: 'hata-hepsi-hatali',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z2: OP 20 ve depo 3, malzeme bir kez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 3);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 3));
    const [op10, op20] = e.isler as [IsEmri, IsEmri];
    await a.baslat(e, op10);
    const kayitId = await a.hatali(e, op10, 3, await a.hurdaNedeni());
    await a.sayilar(DEPO, 'Z2: OP 10 0 sağlam, 3 hatalı', '4730: üçü de kalitede', { saglam: 0, hatali: 3 }, async () => {
      const s = await a.sayim(e, op10.id);
      return { saglam: s.saglam, hatali: s.hatali };
    });
    await a.karar(kayitId, 'rework');
    const r = await a.reworkPlanla(e, kayitId, op10.ist);
    await a.tamamla(r.emir, r.rework, 3);
    await a.tamamla(r.emir, r.tekrar, 3);
    await a.sayilar(DEPO, "Z2: rework ve tekrar 3'er sağlam", 'elle hesap: 3 x 2,5 = 7,5 kg bir kez', { rework: 3, tekrar: 3, ham: 0, islenmis: 3, eksi: 0 }, async () => {
      const d = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
      return { rework: (await a.sayim(r.emir, r.rework.id)).saglam, tekrar: (await a.sayim(r.emir, r.tekrar.id)).saglam, ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
    });
    await a.sayilar(OPERATOR, 'Z2: teslim yeri OP 20 frezesi', '4755: bitmiş kalite adımı önerilmez', { yer: op20.ist.kod }, async () => {
      const sepet = await a.oku(OPERATOR, `/api/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(op10.ist.id)}&uretimEmriId=${String(e.id)}`);
      return { yer: String(alan(liste(sepet, 'cikan').find((x) => alan(x, 'uretimEmriId') === e.id), 'sonraki', 'kod')) };
    });
    await a.teslimAl(OPERATOR, ...await a.parcaGonder(e, r.tekrar, op20, 3));
    await a.tamamla(e, op20, 3);
    await a.sayilar(DEPO, 'Z2: OP 20 ve depo 3, malzeme bir kez', 'elle hesap: 3 parça kurtuldu', { op20: 3, depoda: 3, torna: 0, freze: 0 }, async () => {
      const [t, f] = [await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`), await a.duran(p.hammaddeNo, `IST-${String(op20.ist.id)}`)];
      const mamul = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.mamulNo)}`);
      return { op20: (await a.sayim(e, op20.id)).saglam, depoda: Number(alan(mamul, 'satir', 'toplam')), torna: t.ham + t.islenmis, freze: f.ham + f.islenmis };
    });
  }),
});
