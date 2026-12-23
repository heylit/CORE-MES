import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z10 (4695), uçtan yürüyen hâli: 5 yerine 8 yazılır, düzeltilir; iş 9'da bitirilir, "Devam et" ile açılıp 10'a tamamlanır. 11. parçanın
// gerekçesini terminal sorar; burada terminalin o soruyu sormak için okuduğu sınır denetlenir.
export default senaryo({
  ad: 'hata-yanlis-giris',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z10: 10 parça, malzeme bir kez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const op10 = e.isler[0] as IsEmri;
    const oku = async (): Promise<Record<string, number | string | null>> => {
      const s = await a.sayim(e, op10.id);
      const d = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
      return { saglam: s.saglam, durum: s.durum, ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
    };
    await a.baslat(e, op10);
    await a.say(op10, 8);
    for (let i = 0; i < 3; i += 1) await a.say(op10, -1);
    await a.sayilar(DEPO, 'Z10: düzeltmeden sonra 5', '4695: 5 x 2,5 = 12,5 kg harcandı', { saglam: 5, durum: 'calisiyor', ham: 5, islenmis: 5, eksi: 0 }, oku);
    await a.say(op10, 4);
    await a.ilkParca(e, op10);
    await a.bitir(op10);
    await a.sayilar(DEPO, 'Z10: 9 adetle bitti', 'elle hesap: 5 + 4; 1 parçalık hammadde duruyor', { saglam: 9, durum: 'tamam', ham: 1, islenmis: 9, eksi: 0 }, oku);
    await a.tamam(OPERATOR, '"Devam et": bitişi geri al', 'POST', `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op10.id)}/bitisi-geri-al`);
    await a.baslat(e, op10);
    await a.say(op10, 1);
    await a.sayilar(OPERATOR, 'Z10: 11. parça için gerekçe sınırı', '4695 D5: adıma 10 girdi, 10 sayıldı', { giren: 10, sayilan: 10 }, async () => {
      const g = await a.oku(OPERATOR, `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op10.id)}/giren-siniri`);
      return { giren: alan(g, 'giren') as number, sayilan: alan(g, 'sayilan') as number };
    });
    await a.bitir(op10);
    await a.sayilar(DEPO, 'Z10: 10 parça, malzeme bir kez', '4695: 10 x 2,5 = 25 kg', { saglam: 10, durum: 'tamam', ham: 0, islenmis: 10, eksi: 0 }, oku);
  }),
});
