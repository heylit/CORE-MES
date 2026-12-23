import { ATOLYE_ROLLERI, DEPO, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, siparisGovdesi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y14 (4856, satın alma tuzağı): boş tarih, sıfır, çok büyük sayı, virgül ve nokta. Beklenen: anlamsız değer 400 ile ya da satır ret
// nedeniyle döner (500 değil) ve hiçbir sayı değişmez; noktalı ondalık yazıldığı kadar girer (12.5 kg, 125 değil).
const MIKTARLAR: readonly [string, unknown][] = [
  ['boş', ''], ['sıfır', '0'], ['eksi', '-5'], ['virgüllü', '12,5'], ['binlik ayraçlı', '1.234,5'], ['üslü', '1e9'], ['çok büyük', '9'.repeat(30)], ['harfli', 'on iki'], ['yok', null],
];
const SAYIMLAR: readonly [string, unknown][] = [['sıfır', 0], ['kesirli', 1.5], ['çok büyük', 1e15], ['metin', '3'], ['boş', null]];
const TARIHLER: readonly [string, unknown][] = [['boş metin', ''], ['olmayan gün', '2026-02-30'], ['gün önde', '23.12.2026']];

export default senaryo({
  ad: 'hata-bozuk-deger',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y14: noktalı ondalık yazıldığı kadar girer',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 4);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 4));
    const op10 = e.isler[0] as IsEmri;
    await a.baslat(e, op10);
    const kabul = (miktar: unknown, ek: Record<string, unknown> = {}): unknown => ({ tur: 'diger', irsaliyeNo: a.kod('irs').slice(0, 30), satirlar: [{ malzemeId: p.hammaddeNo, miktar }], ...ek });

    for (const [ad, miktar] of MIKTARLAR) await a.ret(DEPO, `mal kabul miktarı ${ad}`, 'POST', '/api/stok/mal-kabul', kabul(miktar), 400, /./);
    for (const [ad, tarih] of TARIHLER) await a.ret(DEPO, `irsaliye tarihi ${ad}`, 'POST', '/api/stok/mal-kabul', kabul('5', { irsaliyeTarihi: tarih }), 400, /./);
    for (const [ad, tarih] of TARIHLER) {
      await a.ret(PLANLAMA, `sipariş termini ${ad}`, 'POST', '/api/siparisler/ekle', siparisGovdesi(1, a.kod('ms'), a.bugun, String(tarih), p.mamulNo, 4, null), 400, /./);
    }
    for (const [ad, delta] of SAYIMLAR) {
      const gecti = await b.adim(OPERATOR, `sayım ${ad}`, async () => {
        const c = await a.kayitIste(OPERATOR, 'counts', [a.satir(op10, { kind: 'good', delta })]);
        // Sıfır sayım kaydedilir ama sayaca işlemez; ölçü cevabın biçimi değil, aşağıdaki sayıdır.
        const uygun = c.durum === 200 || c.durum === 400;
        return { beklenen: '200 ya da 400', gelen: String(c.durum), ileti: JSON.stringify(c.govde).slice(0, 300), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
      });
      if (!gecti) throw new Durdu(ad);
    }
    const oku = async (): Promise<Record<string, number>> => {
      const hm = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.hammaddeNo)}`);
      return { kg: Number(alan(hm, 'satir', 'toplam')), saglam: (await a.sayim(e, op10.id)).saglam ?? 0 };
    };
    await a.sayilar(DEPO, 'Y14: reddedilen değerler hiçbir sayıyı değiştirmez', 'elle hesap: 4 x 2,5 = 10 kg, sayım yok', { kg: 10, saglam: 0 }, oku);
    await a.tamam(DEPO, 'mal kabul 12.5 kg', 'POST', '/api/stok/mal-kabul', kabul('12.5', { irsaliyeTarihi: null }));
    await a.sayilar(DEPO, 'Y14: noktalı ondalık yazıldığı kadar girer', 'elle hesap: 10 + 12,5 = 22,5 kg', { kg: 22.5 }, oku);
  }),
});
