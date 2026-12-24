import { ATOLYE_ROLLERI, DEPO, PLANLAMA, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';

// Y16 (4731 S5, KURGU T15): fasona 10 parça gider, 8'i döner, 2'si firmada hurda olur. Beklenen: 10 = 8 + 2 + 0; firmada parça kalmaz,
// fason işi kapanır ve "Fasondan dönecek" listesinde beklemez, sonraki operasyon 8 parça bekler.
export default senaryo({
  ad: 'hata-fason-hurda',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y16: 10 = 8 + 2 + 0, satır kapanır',
  kos: (b) => hataKos(b, async (a) => {
    b.baglanmamis(DEPO, 'Y16: firmada kayıp', 'Hurda olmadan kaybolan parçanın kaydı 4731 D1 ile gelir; bugün uygulamada girilecek yeri yok.');
    const firmaId = await a.firmaAc(PLANLAMA, { tur: 'tedarikci', fason: true });
    const ist = await a.istasyonlar(['torna', 'fason', 'kontrol']);
    const p = await a.parca(ist, { fasonOp: { opNo: 20, firmaId }, donusKontrolu: 'adet_hasar' });
    const e = await a.emirAc(p, ist, 10);
    await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
    const [op10, op20, op30] = e.isler as [IsEmri, IsEmri, IsEmri];
    await a.tamamla(e, op10, 10);
    await a.tamam(PLANLAMA, 'fasona 10 gönder', 'POST', `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op20.id)}/fason-gidis`, { adet: 10 });

    const oku = async (): Promise<Record<string, number | string | boolean>> => {
      const hm = await a.oku(DEPO, `/api/stok/malzemeler/${String(p.hammaddeNo)}`);
      const firmada = liste(hm, 'bakiyeler').filter((x) => /^(YLD|FSN)-/.test(String(alan(x, 'konumKod')))).reduce<number>((n, x) => n + Number(alan(x, 'miktar')), 0) / 2.5;
      const emir = await a.oku(PLANLAMA, `/api/adimli-emirler/${String(e.id)}`);
      const f = liste(emir, 'emir', 'isEmirleri').find((x) => alan(x, 'id') === op20.id);
      return { giden: sayi(f, 'fason', 'gonderilen'), donen: sayi(f, 'fason', 'donenSaglam'), hurda: sayi(f, 'fason', 'donenHurda'), firmada, torna: (await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`)).islenmis, durum: String(alan(f, 'durum')) };
    };
    await a.sayilar(DEPO, 'Y16: 10 parça firmada', 'elle hesap: 10 gitti, dönen yok', { giden: 10, donen: 0, hurda: 0, firmada: 10, torna: 0 }, oku);
    const isler = await a.tamam(DEPO, 'dönecek fason işini gör', 'GET', `/api/stok/fason-isleri?isEmriId=${String(op20.id)}`);
    const is = liste(isler, 'isler').find((x) => alan(x, 'isEmriId') === op20.id);
    await a.tamam(DEPO, '8 sağlam, 2 firmada hurda kabul et', 'POST', '/api/stok/mal-kabul', {
      tur: 'satin_alma', irsaliyeNo: a.kod('irs').slice(0, 30),
      satirlar: [{ malzemeId: sayi(is, 'donenKart', 'malzemeId'), miktar: '8', fasonIsi: { isEmriId: op20.id, hasarAdet: 2 } }],
    });
    await a.tamam(PLANLAMA, 'fasonu tamamla', 'POST', `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op20.id)}/fason-tamamla`);
    await a.sayilar(DEPO, 'Y16: 10 = 8 + 2 + 0, satır kapanır', '4731 S5: firmada hurda dönmüş sayılır, satır onu beklemez',
      { giden: 10, donen: 8, hurda: 2, firmada: 0, durum: 'tamam', donecek: 0, siradakiBekler: 8 }, async () => {
        const kalan = liste(await a.oku(DEPO, `/api/stok/fason-isleri?isEmriId=${String(op20.id)}`), 'isler').filter((x) => alan(x, 'isEmriId') === op20.id);
        const giren = await a.oku(PLANLAMA, `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op30.id)}/giren-siniri`);
        return { ...await oku(), donecek: kalan.length, siradakiBekler: sayi(giren, 'giren') };
      });
  }),
});
