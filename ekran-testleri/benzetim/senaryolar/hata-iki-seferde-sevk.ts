import { ATOLYE_ROLLERI, DEPO, MUDUR, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { FINANS } from './finans.ts';
import { alan, gunEkle, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Z13 (4720, 4726): 10 adetlik siparişte 1 hurda çıkar; 5'ini firma kendi alır, 4'ü kendi araçla gider, ikisi de faturalanır. Beklenen elle
// hesaptır (birim 100 TL, KDV %20): önce sevk 5, depo 4, fatura 600; sonra sevk 9, depo 0, faturalar 1.080, siparişte faturasız 120 TL
// kalır. Çıkan mal yeniden sevk beklemez.
export default senaryo({
  ad: 'hata-iki-seferde-sevk',
  roller: [...ATOLYE_ROLLERI, FINANS],
  sonAdim: () => 'Z13: sevk 9, depo 0, faturalar 1.080 TL',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'kontrol']);
    const p = await a.parca(ist);
    const s = await a.siparisAc(p.mamulNo, 10);
    const e = await a.emirAc(p, ist, 10, s);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const [op10, op20] = e.isler as [IsEmri, IsEmri];
    await a.baslat(e, op10);
    await a.say(op10, 9);
    await a.hurda(op10, 1, await a.hurdaNedeni());
    await a.ilkParca(e, op10);
    await a.bitir(op10);
    await a.teslimAl(OPERATOR, ...await a.parcaGonder(e, op10, op20, 9));
    await a.tamamla(e, op20, 9);

    const faturalar: number[] = [];
    const faturaKes = async (adet: number, sevk: Record<string, number>): Promise<void> => {
      const c = await a.tamam(FINANS, `${String(adet)} adedi faturala`, 'POST', '/api/finans/belgeler/ekle', { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: s.firmaId,
        siparisId: s.id, ...sevk, belgeTarihi: a.bugun, vade: gunEkle(a.bugun, 30), tutar: adet * 100, kdvOrani: 20 });
      faturalar.push(Number(alan(c, 'belge', 'toplam')));
    };
    const oku = async (): Promise<Record<string, number>> => {
      const m = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.mamulNo)}`);
      const k = liste(await a.oku(MUDUR, `/api/akis/siparisler/${String(s.id)}`), 'kalemler')[0];
      const sip = liste(await a.oku(FINANS, `/api/finans/satis-siparisleri?firmaId=${String(s.firmaId)}`), 'siparisler').find((x) => alan(x, 'id') === s.id);
      const bekleyen = liste(await a.oku(DEPO, '/api/stok/depo-sevk'), 'satirlar').filter((x) => alan(x, 'uretimEmriId') === e.id);
      return { depoda: Number(alan(m, 'satir', 'toplam')), sevk: Number(alan(k, 'sevkEdilen')), fatura: faturalar.reduce((n, x) => n + x, 0),
        faturasiz: Number(alan(sip, 'faturaKalani', 'kalan')), bekleyen: bekleyen.length };
    };

    const ilk = await a.sevkeBirak(e);
    await a.tamam(DEPO, '5 adedi firmaya ver', 'POST', `/api/stok/depo-sevk/${String(ilk)}/cikis`, { adet: 5 });
    await faturaKes(5, { sevkKalemiId: ilk });
    await a.sayilar(DEPO, 'Z13: sevk 5, depo 4, fatura 600 TL', '4720: 5 x 100 + %20', { depoda: 4, sevk: 5, fatura: 600, faturasiz: 600, bekleyen: 0 }, oku);

    // Kalan 4 adet kendi satırıyla bekler; sevkiyat onu Tüm işlerdeki anahtarıyla yeniden bırakır.
    const kalan = liste(await a.tamam(DEPO, 'Tüm işlerde kalanı gör', 'GET', `/api/sevkiyat/tum-isler?baslangic=${a.bugun}&bitis=${gunEkle(a.bugun, 30)}`), 'satirlar').find((x) => alan(x, 'uretimEmriId') === e.id && alan(x, 'asama') === 'hazir');
    const birak = await a.tamam(DEPO, 'kalan 4 adedi sevke bırak (kendi araç)', 'POST', '/api/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [String(alan(kalan, 'anahtar'))], tasima: 'biz' });
    const kalem = sayi(birak, 'kalemIdleri', 0);
    const nokta = await a.tamam(DEPO, 'teslim noktası aç', 'POST', '/api/sevkiyat/noktalar/ekle',
      { ad: a.kod('nokta'), tur: 'musteri', enlem: 39.9, boylam: 32.8, adres: null, durakSuresiDakika: 15, firmaId: s.firmaId });
    const is = await a.tamam(DEPO, 'sevkiyat işine çevir', 'POST', `/api/sevkiyat/bekleyenler/${String(kalem)}/ise-cevir`, {
      tarih: a.bugun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: sayi(nokta, 'nokta', 'id'), agirlikKilogram: 4, paletSayisi: 1,
      durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: a.kod('irs'), aciklama: null, sabitAracId: null,
    });
    const isId = sayi(is, 'is', 'id');
    await a.tamam(DEPO, 'sevk et', 'POST', `/api/sevkiyat/isler/${String(isId)}/tetikle`);
    await a.tamam(DEPO, '4 adedi araca yükle', 'POST', `/api/stok/depo-sevk/${String(kalem)}/cikis`);
    await a.tamam(DEPO, 'teslim edildi', 'POST', `/api/sevkiyat/isler/${String(isId)}/durum`, { durum: 'tamamlandi', tarih: a.bugun, not: null });
    await faturaKes(4, { sevkiyatIsiId: isId });
    await a.sayilar(DEPO, 'Z13: sevk 9, depo 0, faturalar 1.080 TL', '4720, 4726: 9 x 100 + %20; siparişte 1 adet (120 TL) kalır',
      { depoda: 0, sevk: 9, fatura: 1080, faturasiz: 120, bekleyen: 0 }, oku);
  }),
});
