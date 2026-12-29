import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { Duran, Emir, IsEmri } from '../hata/atolye.ts';
import { senaryo } from '../senaryo.ts';

// Y3 (4404 D5, Risk k3): operatör işi başlatırken elindeki malzeme etiketini yanlış yerde okutur. Etiket önce teslim alınmış, bu
// istasyona gelmiş ve bu emrin olmalıdır; üç yanlışta da nedeni söylenir ve hiçbir sayı değişmez.
const baslatmaKarti = (kod: string, e: Emir, is: IsEmri): string =>
  `/api/stok/teslimler/baslatma-karti?kod=${encodeURIComponent(kod)}&uretimEmriId=${String(e.id)}&isEmriId=${String(is.id)}`;

export default senaryo({
  ad: 'hata-yanlis-istasyon',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y3: yanlış okutmalar hiçbir sayıyı değiştirmez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze', 'kontrol']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 4);
    const baska = await a.emirAc(p, ist, 2);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 4));
    const [op10, op20, op30] = e.isler as [IsEmri, IsEmri, IsEmri];
    await a.tamamla(e, op10, 4);
    const [t] = await a.parcaGonder(e, op10, op20, 4);

    await a.ret(OPERATOR, 'yoldaki etiket okutulur', 'GET', baslatmaKarti(t.no, e, op20), undefined, 400, /henüz teslim alınmadı/);
    await a.teslimAl(OPERATOR, t);
    await a.ret(OPERATOR, 'frezeye gelen etiket kontrolde okutulur', 'GET', baslatmaKarti(t.no, e, op30), undefined, 400, /bu istasyona gelen etiketi okutun/);
    await a.ret(OPERATOR, 'başka emrin işinde okutulur', 'GET', baslatmaKarti(t.no, baska, baska.isler[1] as IsEmri), undefined, 400, /bu iş emrinin değil/);

    await a.sayilar(DEPO, 'Y3: yanlış okutmalar hiçbir sayıyı değiştirmez', 'elle hesap: 4 parça frezede, OP 20 ve OP 30 başlamadı',
      { torna: 0, freze: 4, kontrol: 0, eksi: 0, op20: 'bekliyor', op30: 'bekliyor', baskaOp20: 'bekliyor' }, async () => {
        const [x, y, z] = await Promise.all([op10, op20, op30].map((i) => a.duran(p.hammaddeNo, `IST-${String(i.ist.id)}`))) as [Duran, Duran, Duran];
        return { torna: x.ham + x.islenmis, freze: y.islenmis, kontrol: z.ham + z.islenmis, eksi: x.eksi + y.eksi + z.eksi,
          op20: (await a.sayim(e, op20.id)).durum, op30: (await a.sayim(e, op30.id)).durum, baskaOp20: (await a.sayim(baska, (baska.isler[1] as IsEmri).id)).durum };
      });
  }),
});
