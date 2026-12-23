import { randomUUID } from 'node:crypto';
import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { ciftGonderen, tekKayit } from '../hata/cift-gonderen.ts';
import { FINANS } from './finans.ts';
import fasonHurda from './hata-fason-hurda.ts';
import ikiRework from './hata-iki-rework.ts';
import ikiSeferdeSevk from './hata-iki-seferde-sevk.ts';
import { alan } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y9 (KURGU T28): ağ her yazmayı aynı istek kimliğiyle iki kez iletir. Üç akış (siparişten faturaya, iki rework, fason) böyle yürür; kendi
// elle hesaplı sayıları tek kayıtla aynı kalmalı, ikinci cevap yeni kayıt göstermemelidir. Ayrı kimlikli aynı istek ise iki kayıttır:
// kasıtlı ikinci sayım ve irsaliyesiz ikinci kabul meşrudur.
const AKISLAR = [ikiSeferdeSevk, ikiRework, fasonHurda] as const;

export default senaryo({
  ad: 'hata-cift-istek',
  roller: [...ATOLYE_ROLLERI, FINANS],
  sonAdim: () => 'Y9: ayrı kimlikli istek ayrı kayıttır',
  async kos(b) {
    for (const akis of AKISLAR) {
      const { baglam, ikinciler } = ciftGonderen(b);
      await akis.kos(baglam);
      const gecti = await b.adim(DEPO, `Y9: ${akis.ad} akışında ikinci istek yeni kayıt açmaz`, () => {
        const acan = [...new Set(ikinciler.filter((x) => !tekKayit(x)).map((x) => `${x.uc}: ${String(x.ikinci.durum)} ${JSON.stringify(x.ikinci.govde).slice(0, 200)}`))];
        const uclar = new Set(ikinciler.map((x) => x.uc)).size;
        return Promise.resolve({ beklenen: '0 uç', gelen: `${String(acan.length)} uç (${String(uclar)} yazma ucu, ${String(ikinciler.length)} çift istek)`, ileti: acan.join('\n'),
          ...(acan.length === 0 && ikinciler.length > 0 ? {} : { sonuc: 'dustu' as const }) });
      });
      if (!gecti) return;
    }
    await hataKos(b, async (a) => {
      const ist = await a.istasyonlar(['torna', 'freze']);
      const p = await a.parca(ist);
      const e = await a.emirAc(p, ist, 4);
      await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 4));
      const op10 = e.isler[0] as IsEmri;
      await a.baslat(e, op10);
      const kabul = { tur: 'diger', irsaliyeNo: null, satirlar: [{ malzemeId: p.hammaddeNo, miktar: '5' }] };
      const [k1, k2] = [randomUUID(), randomUUID()];
      await b.adim(DEPO, 'irsaliyesiz kabul: iki kez aynı kimlikle, bir kez ayrı kimlikle', async () => {
        const c = [];
        for (const kimlik of [k1, k1, k2]) c.push((await b.rol(DEPO).istek('POST', '/api/stok/mal-kabul', kabul, { kimlik })).durum);
        return { yontem: 'POST', yol: '/api/stok/mal-kabul', beklenen: '200, 200, 200', gelen: c.join(', '), ...(c.every((x) => x === 200) ? {} : { sonuc: 'dustu' as const }) };
      });
      await a.say(op10, 1, OPERATOR);
      await a.say(op10, 1, OPERATOR);
      await a.sayilar(DEPO, 'Y9: ayrı kimlikli istek ayrı kayıttır', 'elle hesap: 10 + 5 + 5 kg kabul, 2 sayım 5 kg düşer', { kg: 20, saglam: 2 }, async () => {
        const hm = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.hammaddeNo)}`);
        return { kg: Number(alan(hm, 'satir', 'toplam')), saglam: (await a.sayim(e, op10.id)).saglam };
      });
    });
  },
});
