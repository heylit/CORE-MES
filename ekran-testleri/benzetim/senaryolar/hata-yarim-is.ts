import { ATOLYE_ROLLERI, DEPO, OPERATOR, OPERATOR2, Durdu, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y5 (4861; kart 1144, 1148): vardiya sonunda iş yarım kalır, öteki operatör sürdürür. İlk operatör işi bırakmayı unutmuştur: ikincinin
// başlatması kimin çalıştığını söyleyerek reddedilir. Bırakınca ikinci 4'ten sürdürür. Beklenen elle hesaptır: 4 + 6 = 10, 25 kg bir kez.
export default senaryo({
  ad: 'hata-yarim-is',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y5: iki vardiyanın toplamı 10, malzeme bir kez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const op10 = e.isler[0] as IsEmri;
    await a.baslat(e, op10);
    await a.say(op10, 4);

    const oku = async (): Promise<Record<string, number | string | null>> => {
      const s = await a.sayim(e, op10.id);
      const d = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
      return { saglam: s.saglam, durum: s.durum, ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
    };
    const reddedildi = await b.adim(OPERATOR2, 'bırakılmamış işi başlatmayı dener', async () => {
      const c = await a.kayitIste(OPERATOR2, 'events', [a.satir(op10, { state: 'running' })]);
      const ileti = String(alan(liste(c.govde, 'reddedilen')[0], 'ileti'));
      return { beklenen: 'ret: kimin adına çalıştığı', gelen: ileti, ...(/adına çalışıyor/.test(ileti) ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!reddedildi) throw new Durdu('başkasının işi');
    await a.sayilar(DEPO, 'Y5: reddedilen başlatma sayıyı değiştirmez', 'elle hesap: 4 sayıldı, 6 parçalık hammadde duruyor', { saglam: 4, durum: 'calisiyor', ham: 6, islenmis: 4, eksi: 0 }, oku);

    await a.kayit(OPERATOR, 'vardiya sonunda işi bırak', 'events', a.satir(op10, { state: 'paused' }));
    await a.baslat(e, op10, OPERATOR2);
    await a.say(op10, 6, OPERATOR2);
    await a.ilkParca(e, op10);
    await a.bitir(op10, OPERATOR2);
    await a.sayilar(DEPO, 'Y5: iki vardiyanın toplamı 10, malzeme bir kez', 'elle hesap: 4 + 6 = 10, 10 x 2,5 kg', { saglam: 10, durum: 'tamam', ham: 0, islenmis: 10, eksi: 0 }, oku);
  }),
});
