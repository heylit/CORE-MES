import { ATOLYE_ROLLERI, DEPO, MUDUR, PLANLAMA, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z14 (4743): OP 10 bitince başka tezgâha OP 15 eklenir; OP 15 ve OP 20 hiç "Teslim et" denmeden yapılır. Beklenen: üç operasyonda 4 sağlam,
// tornada parça kalmaz, eksi yok.
export default senaryo({
  ad: 'hata-ara-adim',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z14: üç operasyonda 4 sağlam, eksi yok',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const ek = (await a.istasyonlar(['ek tezgah']))[0]!;
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 4);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 4));
    const [op10, op20] = e.isler as [IsEmri, IsEmri];
    await a.tamamla(e, op10, 4);
    const once = await a.oku(PLANLAMA, `/api/adimli-emirler/${String(e.id)}`);
    const tip = sayi(liste(await a.oku(PLANLAMA, '/api/rota/secenekler'), 'operasyonTipleri').find((x) => alan(x, 'kod') === 'FRZ'), 'id');
    const c = await a.tamam(PLANLAMA, 'araya OP 15 ekle', 'POST', `/api/adimli-emirler/${String(e.id)}/ek-adim`, {
      oncekiOpNo: 10, opNo: 15, tur: 'ek', ad: 'Ara işlem', operasyonTipiId: tip, kaynak: { tur: 'makine', id: ek.makineId }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null,
      surum: sayi(once, 'emir', 'surum'),
    });
    const op15: IsEmri = { id: sayi(liste(c, 'emir', 'isEmirleri').find((x) => alan(x, 'opNo') === 15), 'id'), opNo: 15, ist: ek };
    await a.yayinla([op15]);
    await a.tamamla(e, op15, 4);
    await a.tamamla(e, op20, 4);
    await a.sayilar(DEPO, 'Z14: üç operasyonda 4 sağlam, eksi yok', '4743: parça durduğu istasyondan düşer', { op10: 4, op15: 4, op20: 4, istasyonda: 0, eksi: 0, depoda: 4 }, async () => {
      const s = await Promise.all([op10, op15, op20].map((o) => a.sayim(e, o.id)));
      const hm = liste(await a.oku(DEPO, `/api/stok/malzemeler/${String(p.hammaddeNo)}`), 'bakiyeler').map((x) => Number(alan(x, 'miktar')));
      const mamul = await a.oku(MUDUR, `/api/stok/malzemeler/${String(p.mamulNo)}`);
      return { op10: s[0]!.saglam, op15: s[1]!.saglam, op20: s[2]!.saglam, istasyonda: hm.reduce((n, x) => n + x, 0), eksi: hm.filter((x) => x < 0).length, depoda: Number(alan(mamul, 'satir', 'toplam')) };
    });
  }),
});
