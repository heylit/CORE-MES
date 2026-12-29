import { ATOLYE_ROLLERI, DEPO, OPERATOR2, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { senaryo } from '../senaryo.ts';

// Z11 (4700, 4719): tornada A'nın malzemesi dururken malzemesi gelmemiş B sayılır. Beklenen: B kendi eksisine düşer, A'nın 10 kg'ına
// dokunmaz; B'nin malzemesi gelince eksi kapanır. Sonda A 4, B 3, tornada hammadde 0. İki lot olduğu için A kendi kartıyla çalışır.
export default senaryo({
  ad: 'hata-malzemesiz-is',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Z11: A 4, B 3, hammadde 0',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const A = await a.emirAc(p, ist, 4);
    const B = await a.emirAc(p, ist, 3);
    const lotA = await a.malzemeGelsin(p.hammaddeNo, 4);
    const istasyonda = await a.malzemeVer(A, lotA);
    const [opA, opB] = [A.isler[0], B.isler[0]] as [IsEmri, IsEmri];
    const oku = async (): Promise<Record<string, number | null>> => {
      const l = await a.durumlar(p.hammaddeNo, `IST-${String(opA.ist.id)}`);
      const ham = l.filter((x) => x.statuId === null);
      return {
        lotA: ham.filter((x) => x.partiId === istasyonda).reduce((n, x) => n + x.adet, 0), eksi: ham.filter((x) => x.adet < 0).reduce((n, x) => n + x.adet, 0),
        ham: ham.reduce((n, x) => n + x.adet, 0), A: (await a.sayim(A, opA.id)).saglam ?? 0, B: (await a.sayim(B, opB.id)).saglam ?? 0,
      };
    };
    await a.baslat(B, opB, OPERATOR2);
    await a.say(opB, 3, OPERATOR2);
    await a.sayilar(DEPO, "Z11: B eksiye düşer, A'nın malzemesi durur", '4700: başka emrin malzemesi harcanmaz; 10 kg = 4, -7,5 kg = -3', { lotA: 4, eksi: -3, A: 0, B: 3 }, oku);
    await a.ilkParca(B, opB);
    await a.bitir(opB, OPERATOR2);
    await a.malzemeVer(B, await a.malzemeGelsin(p.hammaddeNo, 3));
    await a.sayilar(DEPO, "Z11: B'nin malzemesi gelince eksi kapanır", '4719: 7,5 kg gelir, eksi 0', { lotA: 4, eksi: 0, ham: 4 }, oku);
    await a.tamamla(A, opA, 4);
    await a.sayilar(DEPO, 'Z11: A 4, B 3, hammadde 0', 'elle hesap: 10 + 7,5 kg bir kez', { A: 4, B: 3, ham: 0, eksi: 0 }, oku);
  }),
});
