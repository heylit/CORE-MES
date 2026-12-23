import { ATOLYE_ROLLERI, DEPO, MUDUR, Durdu, hataKos } from '../hata/atolye.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y4 (4861; aynı anda çıkış kuralı 4699): iki kişi aynı siparişin hazır malını aynı anda çıkarır. Beklenen elle hesaptır: 10 parça bir
// kez çıkar; siparişte sevk 10, depoda 0. Biri geçer, öteki "zaten çıktı" diye reddedilir; ikisi de geçerse mal iki kez düşer.
export default senaryo({
  ad: 'hata-iki-sevk',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y4: mal bir kez çıkar',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'kontrol']);
    const p = await a.parca(ist);
    const s = await a.siparisAc(p.mamulNo, 10);
    const e = await a.emirAc(p, ist, 10, s);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    await a.bastanSona(e);
    const kalem = await a.sevkeBirak(e);

    const yol = `/api/stok/depo-sevk/${String(kalem)}/cikis`;
    const gecti = await b.adim(DEPO, 'iki kişi aynı anda çıkarır', async () => {
      const c = await Promise.all([DEPO, MUDUR].map((r) => b.rol(r).istek('POST', yol)));
      // Neden de aranır: "stokta yok" reddi, sipariş dışı malı olan depoda çift çıkışı durdurmaz.
      const neden = c.filter((x) => x.durum === 409).map((x) => String(alan(x.govde, 'mesaj')))[0];
      const durumlar = c.map((x) => x.durum).sort((x, y) => x - y);
      return { yontem: 'POST', yol, beklenen: '200, 409 (son çıkışı yapılmış)', gelen: `${durumlar.join(', ')}${neden === undefined ? '' : ` (${neden})`}`, ileti: JSON.stringify(c.map((x) => x.govde)).slice(0, 400),
        ...(durumlar[0] === 200 && durumlar[1] === 409 && neden !== undefined && /son çıkışı yapılmış/.test(neden) ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!gecti) throw new Durdu('iki sevk');
    await a.sayilar(DEPO, 'Y4: mal bir kez çıkar', 'elle hesap: 10 üretildi, 10 sevk', { depoda: 0, sevk: 10, yolda: 0 }, async () => {
      const m = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.mamulNo)}`);
      const kalemAkisi = liste(await a.oku(MUDUR, `/api/akis/siparisler/${String(s.id)}`), 'kalemler')[0];
      return { depoda: Number(alan(m, 'satir', 'toplam')), sevk: Number(alan(kalemAkisi, 'sevkEdilen')), yolda: Number(alan(kalemAkisi, 'yolda')) };
    });
  }),
});
