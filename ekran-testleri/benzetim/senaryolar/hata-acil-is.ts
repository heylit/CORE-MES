import { ATOLYE_ROLLERI, DEPO, MUDUR, OPERATOR, Durdu, hataKos } from '../hata/atolye.ts';
import type { Emir, IsEmri } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z12, uçtan yürüyen hâli: A 4 sayılmışken aynı tezgâha 2 adetlik acil B gelir. Beklenen elle hesaptır: A çalışırken B başlamaz; A durur,
// B 2/2 biter, A 4'ten sürüp 10'da biter. Hiçbir anda iki iş birden çalışmaz. Planın yeniden yayını tıklamalı koşuda denenir.
export default senaryo({
  ad: 'hata-acil-is',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z12: A 10/10, B 2/2',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const [pA, pB] = [await a.parca(ist), await a.parca(ist)];
    const [A, B] = [await a.emirAc(pA, ist, 10), await a.emirAc(pB, ist, 2)];
    await a.malzemeVer(A, await a.malzemeGelsin(pA.hammaddeNo, 10));
    await a.malzemeVer(B, await a.malzemeGelsin(pB.hammaddeNo, 2));
    const [opA, opB] = [A.isler[0], B.isler[0]] as [IsEmri, IsEmri];
    const oku = async (): Promise<Record<string, number | string>> => {
      const [x, y] = [await a.sayim(A, opA.id), await a.sayim(B, opB.id)];
      return { A: x.saglam ?? 0, aHali: await hal(A), B: y.saglam ?? 0, bHali: await hal(B) };
    };
    const hal = async (e: Emir): Promise<string> => {
      const c = await a.oku(MUDUR, `/api/uretim-emirleri/${String(e.id)}`);
      const is = liste(c, 'emir', 'acikAdimlar').find((x) => alan(x, 'isEmriId') === e.isler[0]?.id);
      return is === undefined ? 'bitti' : String(alan(is, 'calisma'));
    };
    await a.baslat(A, opA);
    await a.say(opA, 4);
    const reddedildi = await b.adim(OPERATOR, "A çalışırken B'yi başlatmayı dener", async () => {
      const c = await a.kayitIste(OPERATOR, 'events', [a.satir(opB, { state: 'running' })]);
      const ileti = JSON.stringify(c.govde);
      return { beklenen: 'ret, tezgâh dolu', gelen: String(c.durum), ileti: ileti.slice(0, 400), ...(liste(c.govde, 'reddedilen').length === 1 ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!reddedildi) throw new Durdu('dolu tezgâh');
    await a.kayit(OPERATOR, 'A durdurulur', 'events', a.satir(opA, { state: 'paused' }));
    await a.tamamla(B, opB, 2);
    await a.sayilar(DEPO, "Z12: B bitti, A'nın sayacı 4", 'elle hesap: B 2/2, A yerinde', { A: 4, aHali: 'durakli', B: 2, bHali: 'bitti' }, oku);
    await a.baslat(A, opA);
    await a.say(opA, 6);
    await a.ilkParca(A, opA);
    await a.bitir(opA);
    await a.sayilar(DEPO, 'Z12: A 10/10, B 2/2', 'elle hesap: 4 + 6 = 10', { A: 10, aHali: 'bitti', B: 2, bHali: 'bitti' }, oku);
  }),
});
