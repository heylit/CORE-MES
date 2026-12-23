import { ATOLYE_ROLLERI, DEPO, MUDUR, OPERATOR, Durdu, hataKos } from '../hata/atolye.ts';
import type { IsEmri, Sayilar } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y1 (4861): operatör Bitir'e iki kez basar. Önce iki basış aynı anda, sonra terminal yavaş ağda aynı kaydı yeniden gönderir.
// Beklenen elle hesaptır: 10 adet x 2,5 kg = 25 kg hammadde bir kez düşer; OP 10 sağlam 10; ikinci basış hiçbir sayıyı değiştirmez.
export default senaryo({
  ad: 'hata-cift-bitir',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y1: geç gelen tekrar da sayıyı değiştirmez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const [op10] = e.isler as [IsEmri, IsEmri];
    await a.baslat(e, op10);
    await a.say(op10, 10);
    await a.ilkParca(e, op10);

    const basis = (): Record<string, unknown> => a.satir(op10, { state: 'done' });
    const ilk = basis();
    const ayniAnda = await b.adim(OPERATOR, 'Bitir: iki basış aynı anda', async () => {
      const c = await Promise.all([ilk, basis()].map((s) => a.kayitIste(OPERATOR, 'events', [s])));
      const uygun = c.every((x) => x.durum === 200 || x.durum === 409);
      return { beklenen: 'ikisi de 200 ya da 409', gelen: c.map((x) => x.durum).join(', '), ileti: JSON.stringify(c.map((x) => x.govde)).slice(0, 400), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!ayniAnda) throw new Durdu('çift bitir');

    const sonuc = async (): Promise<Sayilar> => {
      const s = await a.sayim(e, op10.id);
      const torna = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
      const emir = await a.oku(MUDUR, `/api/adimli-emirler/${String(e.id)}`);
      const biten = liste(emir, 'emir', 'isEmirleri').filter((x) => alan(x, 'durum') === 'tamam').length;
      return { saglam: s.saglam, hurda: s.hurda, durum: s.durum, bitenOperasyon: biten, ham: torna.ham, islenmis: torna.islenmis, eksi: torna.eksi };
    };
    const beklenen = { saglam: 10, hurda: 0, durum: 'tamam', bitenOperasyon: 1, ham: 0, islenmis: 10, eksi: 0 };
    await a.sayilar(DEPO, 'Y1: çift basıştan sonra bir bitiş', 'elle hesap: 10 x 2,5 kg bir kez (4861 Y1)', beklenen, sonuc);

    await b.adim(OPERATOR, 'Bitir: aynı kayıt geç yeniden gelir', async () => {
      const c = await a.kayitIste(OPERATOR, 'events', [ilk]);
      return { beklenen: '200 ya da 409', gelen: String(c.durum), ileti: JSON.stringify(c.govde).slice(0, 400), ...(c.durum === 200 || c.durum === 409 ? {} : { sonuc: 'dustu' as const }) };
    });
    await a.sayilar(DEPO, 'Y1: geç gelen tekrar da sayıyı değiştirmez', 'elle hesap: 10 x 2,5 kg bir kez (4861 Y1)', beklenen, sonuc);
  }),
});
