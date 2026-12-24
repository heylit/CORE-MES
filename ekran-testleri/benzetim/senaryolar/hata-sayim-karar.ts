import { randomUUID } from 'node:crypto';
import { ATOLYE_ROLLERI, DEPO, KALITE, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z15 (4742): 4 sağlam, 1 hatalı varken kalite "Hurda" kararını yazarken operatör aynı anda bir parça daha sayar. Beklenen: 5 sağlam, 1 hurda;
// "meşgul" diyen istek aynı kayıtla yinelenir ve bir kez yazılır. Hammadde 6 parça düşer.
const MESGUL_DENEME = 5;

export default senaryo({
  ad: 'hata-sayim-karar',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z15: 5 sağlam, 1 hurda',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const op10 = e.isler[0] as IsEmri;
    await a.baslat(e, op10);
    await a.say(op10, 4);
    const kayitId = await a.hatali(e, op10, 1, await a.hurdaNedeni());
    const satir = a.satir(op10, { kind: 'good', delta: 1 });
    const govde = { karar: 'hurda', ncrKimlik: `ncr-${randomUUID().slice(0, 8)}`, ciddiyet: 'Minör', not: null };
    const mesgulse = async (is: () => Promise<{ durum: number; govde: unknown }>): Promise<{ durum: number; govde: unknown }> => {
      let c = await is();
      for (let i = 0; i < MESGUL_DENEME && (c.durum === 503 || (c.durum === 409 && /meşgul/i.test(JSON.stringify(c.govde)))); i += 1) c = await is();
      return c;
    };
    const gecti = await b.adim(OPERATOR, 'sayım ile kalite kararı aynı anda', async () => {
      const [s, k] = await Promise.all([
        mesgulse(() => a.kayitIste(OPERATOR, 'counts', [satir])),
        mesgulse(() => b.rol(KALITE).istek('POST', `/api/kalite-merkezi/hatali/${String(kayitId)}/karar`, govde)),
      ]);
      const uygun = s.durum === 200 && liste(s.govde, 'reddedilen').length === 0 && k.durum === 200;
      return { beklenen: '200, 200', gelen: `${String(s.durum)}, ${String(k.durum)}`, ileti: JSON.stringify([s.govde, k.govde]).slice(0, 500), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!gecti) throw new Durdu('sayım ile karar');
    await a.sayilar(DEPO, 'Z15: 5 sağlam, 1 hurda', '4742: iki kayıt da yazılır; 6 x 2,5 kg düşer', { saglam: 5, hurda: 1, ham: 4, islenmis: 5, eksi: 0 }, async () => {
      const emirler = liste(await a.oku(PLANLAMA, `/api/hatali-parcalar?emirId=${String(e.id)}`), 'kayitlar');
      const d = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
      return { saglam: (await a.sayim(e, op10.id)).saglam, hurda: emirler.filter((x) => alan(x, 'karar') === 'hurda').reduce<number>((n, x) => n + Number(alan(x, 'adet')), 0), ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
    });
  }),
});
