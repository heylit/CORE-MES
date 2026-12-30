import { siparisAyrintiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import { altParcaEkleDurumuCevabi, siparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';

// 5666: alt parçalı siparişin sentetik cevapları (ORN-). İki montaj kalemi, bir rota bekleyen kalem; ikinci katta parça, öteki işlerin beklediği stok ve
// emre giremeyen alt parça var.
const satir = (kalemId: number, sira: number, kod: string, ad: string, ek: Record<string, unknown> = {}) => ({
  kalemId, kalemSira: sira, partiId: null, malzemeNo: kalemId, malzemeKodu: kod, malzemeAdi: ad, emirTuru: 'seri', adet: 40, teslim: '2099-07-14',
  rota: { ad: 'Standart', harf: 'C' }, emir: null, atlama: null, ...ek,
});
const dugum = (yol: string, malzemeNo: number, oran: number, engel: string | null = null) => ({
  dugum: engel === null ? yol : null, ustDugum: yol.split('.').slice(0, -1).join('.'), katman: yol.split('.').length - 1, malzemeNo, oran, engel,
});
const ALTLAR = [dugum('0.1', 911, 1), dugum('0.2', 912, 2), dugum('0.2.1', 913, 4)];
export const ALT_PARCALI_ACILIS = {
  adayProjeler: [], acik: true, proje: { id: null, kod: 'ORN_SS_2099_066', ad: 'ORN-Müşteri A ORN-SS-2099-066', bitis: '2099-07-14' },
  satirlar: [
    satir(901, 1, 'ORN-MNT-100', 'Örnek kutu montajı uzun adlı kalem', { altParcalar: { ileti: null, dugumler: ALTLAR } }),
    satir(902, 2, 'ORN-MNT-200', 'Örnek kapak montajı', { adet: 12, altParcalar: { ileti: null, dugumler: [dugum('0.1', 911, 1), dugum('0.2', 914, 1, 'rotası yürürlükte değil')] } }),
    satir(903, 3, 'ORN-MNT-300', 'Örnek ayak montajı', { rota: null }),
  ],
  altParcaStogu: [
    { malzemeNo: 911, kod: 'ORN-GOV-011', ad: 'Örnek gövde', serbest: 45, bekleyen: 0 },
    { malzemeNo: 912, kod: 'ORN-KOL-012', ad: 'Örnek bağlantı kolu uzun adlı alt parça', serbest: 30, bekleyen: 1250 },
    { malzemeNo: 913, kod: 'ORN-PIM-013', ad: 'Örnek pim', serbest: 0, bekleyen: 0 },
    { malzemeNo: 914, kod: 'ORN-KPK-014', ad: 'Örnek kapak', serbest: 4, bekleyen: 0 },
  ],
  eksikIslemler: [], geriAlmaUyarilari: [],
};
siparisAcilisiCevabi.parse(ALT_PARCALI_ACILIS);

const EMIRLER = [{ uretilen: 2, stoktan: 1 }, { uretilen: 0, stoktan: 2 }, null];
export const ALT_PARCALI_ACILMIS = {
  ...ALT_PARCALI_ACILIS, proje: { ...ALT_PARCALI_ACILIS.proje, id: 1 },
  satirlar: ALT_PARCALI_ACILIS.satirlar.map((s, i) => ({
    ...s, emir: { id: 900 + i, no: `ORN-A-ORN_SS_2099_066-${s.malzemeKodu}-99-07-00${String(i + 1)}`, durum: 'taslak', rotaBekliyor: s.rota === null, ...(EMIRLER[i] == null ? {} : { altParca: EMIRLER[i] }) },
  })),
};
siparisAcilisiCevabi.parse(ALT_PARCALI_ACILMIS);

export const siparis = (id: number, durum: 'taslak' | 'onayli') => siparisAyrintiSemasi.parse({
  id, no: 'ORN-SIP-2099-066', durum, firmaId: 1, firmaAd: 'ORN-Müşteri A', firmaKodu: 'ORN-MUS-01', musteriSiparisNo: null,
  siparisTarihi: '2099-06-01', termin: '2099-07-14', paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: null, aciklama: null,
  araToplam: '400.00', kdvTutari: '80.00', genelToplam: '480.00', cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, iptalNedeni: null,
  olusturma: '2099-06-01T08:00:00+03:00', guncelleme: null, onayZamani: durum === 'onayli' ? '2099-06-01T09:00:00+03:00' : null, surum: 2, arsiv: null,
  satirlar: [{
    id: 901, sira: 1, malzemeNo: 901, malzemeKodu: 'ORN-MNT-100', malzemeAdi: 'Örnek kutu montajı uzun adlı kalem', aciklamalar: [], birim: 'adet', miktar: '40',
    birimFiyat: '10.00', tutar: '400.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
  }],
});
export const ONAY_UYARILARI = [
  'Kalem 1: ORN-KOL-012 stoktan karşılanacak, 50 adet eksik.',
  'Kalem 2: ORN-KPK-014 alt parçası emre eklenemedi: rotası yürürlükte değil.',
  'Kalem 2: ORN-GOV-011 stoktan karşılanacak, 7 adet eksik.',
  'Kalem 2: ORN-KPK-014 stoktan karşılanacak, 8 adet eksik.',
];

// Emir sayfasındaki "Alt parçaları ekle": engelsiz ve nedeni yazan iki hâl.
export const altParcaEksigi = (engel: string | null) => altParcaEkleDurumuCevabi.parse({
  durum: { eksik: 2, engel, surum: 1, revizyon: { id: 1, ad: 'Standart', harf: 'C' }, satir: ALT_PARCALI_ACILIS.satirlar[0], altParcaStogu: ALT_PARCALI_ACILIS.altParcaStogu },
});
