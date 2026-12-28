import type { Page } from '@playwright/test';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import type { DisOperasyon, OnTalepleriCevabi, Talebim, TalepCizimleriCevabi, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { disOperasyonlarCevabi, onTalepleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';

// 5455: aynı üç iş her ekranda: operasyon görmüş parça gidecek, bir kısmı firmada, ham malzeme gidecek. Veriler uydurmadır (ORN-).
const HAM = 'ORN HM Yuvarlak çubuk 40';
const FIRMA = 'ORN Isıl İşlem Sanayi';
const KAPLAMA = { opNo: 30, ad: 'Isıl işlem' };
const TORNA = [{ opNo: 20, ad: 'Torna (CNC)' }];
// Dallı rotada parça iki operasyondan çıkıp birleşir; statü satırının en uzun hâli.
const IKI_DAL = [{ opNo: 20, ad: 'CNC torna ve freze işleme' }, { opNo: 25, ad: '5 eksen dik işleme merkezi' }];
export const HALLER: { emir: string; hal: FasonParcaHali; statu: string; durum: string }[] = [
  { emir: 'ORN-UE-0101', hal: { adim: KAPLAMA, gectigi: TORNA, cikti: true, durum: 'gidecek', adet: null }, statu: 'OP 20 ✓ Torna (CNC) bitti', durum: 'Gidecek' },
  { emir: 'ORN-UE-0102', hal: { adim: KAPLAMA, gectigi: IKI_DAL, cikti: true, durum: 'firmada', adet: 14 }, statu: 'OP 20 ✓ CNC torna ve freze işleme bitti + OP 25 ✓ 5 eksen dik işleme merkezi bitti', durum: 'Fasonda 14 adet' },
  { emir: 'ORN-UE-0103', hal: { adim: { opNo: 10, ad: 'Lazer kesim' }, gectigi: [], cikti: false, durum: 'gidecek', adet: null }, statu: 'Operasyon görmedi', durum: 'Gidecek' },
];
const talepKimligi = (n: number): string => `00000000-0000-4000-8000-${String(545500 + n).padStart(12, '0')}`;
export const talepYolu = (n: number): string => `/satin-alma/talepler?talep=${talepKimligi(n)}`;
const talep = (n: number): Talebim => {
  const x = HALLER[n]!;
  return {
    id: talepKimligi(n), no: `ORN-ST-2026-55${String(n)}`, baslik: 'ORN Isıl işlem hizmeti', durum: 'teklif_isteniyor', ihtiyacTarihi: '2026-12-30',
    olusturma: '2026-12-20T08:00:00Z', uretimEmriNo: x.emir, kaynak: 'elle', talepEdenAdi: 'ORN Kişi', oncelik: 'normal', benim: false,
    kalemler: [{ ad: 'ORN Isıl işlem', miktar: '20', birim: 'adet', kartBekliyor: false, uygulanan: `ORN-HM-0040 · ${HAM}`, uygulananKod: 'ORN-HM-0040', uygulananAd: HAM, fasonAdim: `${x.emir} Op ${String(x.hal.adim.opNo)}`, parcaHali: x.hal }],
  };
};
const onTalepler = (): OnTalepleriCevabi => onTalepleriCevabi.parse({
  onTalepler: HALLER.slice(0, 1).map((x) => ({ kaynak: 'fason', isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0104', opNo: 30, adim: 'Isıl işlem', parca: { no: 5, kod: 'ORN-HM-0040', ad: HAM }, parcaHali: x.hal,
    urun: 'ORN Mil', miktar: 20, birim: 'adet', gerekenTarih: null, terminGun: 5, firmaAdi: FIRMA })), yoksayilanlar: [],
});
const disOperasyon = (x: (typeof HALLER)[number], n: number): DisOperasyon => ({
  isEmriId: 71 + n, uretimEmriId: 11 + n, emirNo: x.emir, urun: 'ORN Mil', opNo: x.hal.adim.opNo, adim: x.hal.adim.ad, firmaId: 3, firmaAdi: FIRMA, teslimYeri: 'TMI', kaynaktaMuayene: false,
  planlananGidis: '2026-12-26', gerceklesenGidis: x.hal.durum === 'firmada' ? '2026-12-26T08:00:00Z' : null, termin: '2026-12-30', ilkDonus: null, sonDonus: null, gonderilen: x.hal.durum === 'firmada' ? 14 : null,
  donen: null, hurda: null, gecikmeGun: 0, gecikmeSonDonus: 0, gecikmeAgirlikli: 0, siparisSatirId: null, fasonKonumId: null, siparis: null, sirada: true, dieId: null, dieNo: null, durum: null, parcaHali: x.hal,
});
const sevkiyatIsi = (x: (typeof HALLER)[number], n: number): SevkiyatIsi => ({
  anahtar: `kalem:${String(n)}`, kaynak: 'fason', yon: 'gidis', asama: 'hazir', durum: 'hazir', kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: 11 + n, emirNo: x.emir, isEmriId: 71 + n,
  opNo: x.hal.adim.opNo, adim: x.hal.adim.ad, ilerleme: null, siparisNo: null, malzemeNo: 5, malzemeAd: HAM, adet: '20', birim: 'adet', firmaId: 3, firmaAd: FIRMA, noktaId: 3, tasima: null, elleTuru: null,
  aciklama: null, is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null, yer: { noktaId: 3, ad: FIRMA, adres: 'ORN Sanayi Bölgesi' },
  kilogram: null, palet: null, paletOrtak: false, saat: null, arac: null, yapilamadi: null, parcaHali: x.hal,
});
const depoIsleri = () => islerCevabi.parse({
  satirlar: HALLER.map((x, n) => ({
    anahtar: `fasona:${String(71 + n)}`, tur: 'fason', no: x.emir, ozet: x.hal.durum === 'firmada' ? 'Fasondan dönecek' : 'Fasona gidecek', malzeme: HAM, malzemeKod: 'ORN-HM-0040', miktar: '20', birim: 'adet',
    nereden: x.hal.durum === 'firmada' ? FIRMA : 'Depo', nereye: x.hal.durum === 'firmada' ? 'Depo' : FIRMA, aciklama: 'Sipariş yok', durum: x.hal.durum === 'firmada' ? 'Fasonda' : 'Gidecek', ton: 'bilgi', zaman: null,
    eylemler: x.hal.durum === 'firmada' ? [] : [{ anahtar: 'fasona-gonder', kayitId: null }], ...(x.hal.durum === 'firmada' ? {} : { birak: `fason:${String(71 + n)}` }), etiket: null,
    emir: { id: 11 + n, no: x.emir, urun: 'ORN Mil', opNo: x.hal.adim.opNo }, parcaHali: x.hal,
  })),
  sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: 3, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});
const girisler = () => kmGirisBekleyenCevabi.parse({ kayitlar: [], kaynakta: [], fason: [{
  fasonIsEmriId: 72, uretimEmriId: 12, emirNo: 'ORN-UE-0102', opNo: 30, parcaNo: 'ORN-MM-0007', parcaAd: 'ORN Mil', firmaAdi: FIRMA, malzemeKod: 'ORN-HM-0040', malzemeAd: HAM, birim: 'adet', gelen: '6', bekleyen: '6',
  gelenAdet: 6, bekleyenAdet: 6, redDonenAdet: 0, sonZaman: '2026-12-28T08:00:00Z', malKabulNo: 'ORN-MK-0011', gkkAdimi: true, parcaHali: { ...HALLER[1]!.hal, durum: 'dondu', adet: null },
}] });

export async function sahteCevaplar(page: Page): Promise<void> {
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: HALLER.map((_x, n) => talep(n)), toplam: 3 } satisfies TaleplerimCevabi }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => r.fulfill({ json: {
    talepId: new URL(r.request().url()).pathname.split('/').at(-2)!, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [],
  } satisfies TalepSureci }));
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: onTalepler() }));
  await page.route('**/api/satin-alma-dis-operasyonlar', (r) => r.fulfill({ json: disOperasyonlarCevabi.parse({ hazir: true, partiOperasyonlari: [], operasyonlar: HALLER.map(disOperasyon) }) }));
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: { satirlar: HALLER.map(sevkiyatIsi) } satisfies SevkiyatIsleriCevabi }));
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: depoIsleri() }));
  await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: girisler() }));
}
