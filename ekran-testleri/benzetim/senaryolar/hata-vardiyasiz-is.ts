import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { ATOLYE_ROLLERI, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { Atolye, Emir, IsEmri } from '../hata/atolye.ts';
import { PLAN_DENEMESI, alan, liste, sayi } from './uretim.ts';
import type { Cevap } from '../senaryo.ts';
import { senaryo } from '../senaryo.ts';

// 4869: müdür yeni tezgâhın vardiyasını tanımlamayı unutur, operatör orada işe başlar. Bu tek iş başka emrin planını durdurmamalıdır.
// Emrin iki operasyonu vardır, ikisi de plana girer; süren iş çalışıyor kalır.
const SON = '4869: vardiyasız tezgâhta süren iş çalışıyor kalır, malzemesi yerinde';

// Sıra yazımı: başka kopya planı o arada değiştirdiyse planlamacı yeniler ve yeniden yazar.
async function sirayaYaz(a: Atolye, emir: Emir): Promise<{ c: Cevap; yerlesen: number }> {
  for (let i = 1; ; i += 1) {
    const plan = await a.oku(PLANLAMA, '/api/plan');
    const isler = liste(plan, 'yerlesmemis').filter((y) => alan(y, 'uretimEmriId') === emir.id);
    const c = await a.b.rol(PLANLAMA).istek('POST', '/api/plan/kuyruklari-yaz', {
      kuyruklar: isler.map((y) => ({ kaynak: { tur: 'makine', id: sayi(y, 'kaynak', 'id') }, baslangic: new Date(Date.now() + 3_600_000).toISOString(),
        isler: [{ emirNo: alan(y, 'emirNo'), opNo: alan(y, 'opNo'), dondurulmus: false }] })),
      planSurumu: alan(plan, 'surum'),
    });
    if (c.durum === 409 && alan(c.govde, 'ayrinti', 'neden') === ESKI_SURUM_NEDENI && i < PLAN_DENEMESI) continue;
    if (c.durum !== 200) return { c, yerlesen: 0 };
    const taslak = await a.oku(PLANLAMA, `/api/plan?taslak=${String(sayi(c.govde, 'taslak'))}`);
    return { c, yerlesen: liste(taslak, 'yerlesimler').filter((y) => alan(y, 'uretimEmriId') === emir.id).length };
  }
}

export default senaryo({
  ad: 'hata-vardiyasiz-is',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => SON,
  kos: (b) => hataKos(b, async (a) => {
    const planli = await a.istasyonlar(['torna', 'freze']);
    const p2 = await a.parca(planli);
    const baska = await a.emirAc(p2, planli, 4);

    const unutulan = await a.istasyonlar(['torna', 'freze'], { vardiyali: false });
    const p1 = await a.parca(unutulan);
    const e = await a.emirAc(p1, unutulan, 4);
    await a.malzemeVer(e, await a.malzemeGelsin(p1.hammaddeNo, 4));
    const op10 = e.isler[0] as IsEmri;
    await a.baslat(e, op10);

    const yazildi = await b.adim(PLANLAMA, '4869: başka emrin iki işi sıraya yazılır', async () => {
      const { c, yerlesen } = await sirayaYaz(a, baska);
      return { yontem: 'POST', yol: '/api/plan/kuyruklari-yaz', beklenen: '200, planda 2 iş', gelen: `${String(c.durum)}, planda ${String(yerlesen)} iş`,
        ...(c.durum === 200 && yerlesen === 2 ? {} : { sonuc: 'dustu' as const, ileti: JSON.stringify(c.govde).slice(0, 400) }) };
    });
    // Önce okunur, sonra iş bitirilir: açık kalan iş aynı koşudaki öteki akışların planını da durdururdu.
    const d = await a.duran(p1.hammaddeNo, `IST-${String(op10.ist.id)}`), s = await a.sayim(e, op10.id);
    await a.say(op10, 4);
    await a.ilkParca(e, op10);
    await a.bitir(op10);
    if (!yazildi) throw new Durdu('plan yazımı');
    await a.sayilar(OPERATOR, SON, 'elle hesap: hiç sayılmadı, 4 parçalık hammadde duruyor', { durum: 'calisiyor', ham: 4, eksi: 0 },
      () => Promise.resolve({ durum: s.durum, ham: d.ham, eksi: d.eksi }));
  }),
});
