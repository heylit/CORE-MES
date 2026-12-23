import { ATOLYE_ROLLERI, DEPO, KALITE, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { Atolye, Emir, IsEmri } from '../hata/atolye.ts';
import { alan, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y12 (4861; yan yol tuzağı 4770, 4815): aynı iş üç yoldan yapılır: terminal, planlamanın elle girişi, fazla sayıp geri alma. Beklenen elle
// hesaptır: 5 parçanın 4'ü sağlam, 1'i hurda; hammadde 12,5 kg bir kez düşer. Sayı da stok da yoldan bağımsızdır; nedensiz hurdayı iki
// giriş yolu da reddeder.
const SONUC = { saglam: 4, hurda: 1, durum: 'tamam', ham: 0, islenmis: 4, eksi: 0 };

export default senaryo({
  ad: 'hata-iki-yol',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y12: geri alıp yeniden sayma: 4 sağlam, 1 hurda',
  kos: (b) => hataKos(b, async (a) => {
    const neden = await a.hurdaNedeni();
    const nedenId = sayi(liste(await a.oku(KALITE, '/api/hurda-nedenleri'), 'nedenler').find((x) => alan(x, 'kod') === neden), 'id');
    const yollar: readonly [string, (e: Emir, op: IsEmri) => Promise<void>][] = [
      ['terminal', async (e, op) => {
        await a.baslat(e, op);
        await a.say(op, 4);
        await nedensizHurda(a, op);
        await a.hurda(op, 1, neden);
        await a.ilkParca(e, op);
        await a.bitir(op);
      }],
      ['elle giriş', async (e, op) => {
        const s = await a.tamam(PLANLAMA, 'elle giriş seçenekleri', 'GET', '/api/adimli-emirler/elle-hareket/secenekler');
        const yol = `/api/adimli-emirler/${String(e.id)}/elle-hareket`;
        const govde = (hurdaNedeniId: number | null): unknown => ({ isEmriId: op.id, baslangic: null, bitis: null, saglam: 4, hurda: 1, hurdaNedeniId,
          operatorId: sayi(liste(s, 'operatorler')[0], 'id'), makineId: null, not: null, engelOnayi: true });
        await a.ilkParca(e, op);
        await a.ret(PLANLAMA, 'nedensiz hurda (elle giriş)', 'POST', yol, govde(null), 400, /neden/i);
        await a.tamam(PLANLAMA, '4 sağlam, 1 hurda gir', 'POST', yol, govde(nedenId));
      }],
      ['geri alıp yeniden sayma', async (e, op) => {
        await a.baslat(e, op);
        await a.say(op, 5);
        await a.say(op, -5);
        await a.hurda(op, 1, neden);
        await a.say(op, 4);
        await a.ilkParca(e, op);
        await a.bitir(op);
      }],
    ];
    for (const [ad, yap] of yollar) {
      const ist = await a.istasyonlar(['torna', 'freze']);
      const p = await a.parca(ist);
      const e = await a.emirAc(p, ist, 5);
      await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 5));
      const op = e.isler[0] as IsEmri;
      await yap(e, op);
      await a.sayilar(DEPO, `Y12: ${ad}: 4 sağlam, 1 hurda`, 'elle hesap: 4 + 1 = 5, 5 x 2,5 kg', SONUC, async () => {
        const s = await a.sayim(e, op.id);
        const d = await a.duran(p.hammaddeNo, `IST-${String(op.ist.id)}`);
        return { saglam: s.saglam, hurda: s.hurda, durum: s.durum, ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
      });
    }
  }),
});

async function nedensizHurda(a: Atolye, op: IsEmri): Promise<void> {
  const gecti = await a.b.adim(OPERATOR, 'nedensiz hurda (terminal)', async () => {
    const c = await a.kayitIste(OPERATOR, 'counts', [a.satir(op, { kind: 'scrap', delta: 1 })]);
    const metin = JSON.stringify(c.govde);
    const reddedildi = (c.durum === 400 || (c.durum === 200 && liste(c.govde, 'reddedilen').length === 1)) && /neden/i.test(metin);
    return { beklenen: 'ret, neden ister', gelen: String(c.durum), ileti: metin.slice(0, 300), ...(reddedildi ? {} : { sonuc: 'dustu' as const }) };
  });
  if (!gecti) throw new Durdu('nedensiz hurda');
}
