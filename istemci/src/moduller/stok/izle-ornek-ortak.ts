import type { IslerCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Ornek } from '../../ortak/gosterim/ornek.ts';

// Stok gösterimlerinin ortak örnek deposu: depocu, iki malzeme, bir raf ve sayfanın her açılışta okudukları.
export const KISI: Ornek['kisi'] = {
  id: 9, ad: 'Örnek Depocu', roller: ['depo'],
  islemler: ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.istek', 'etiket-merkezi.oku', 'etiket-merkezi.bas', 'sayfa.stok', 'sayfa.etiket-merkezi', 'sayfa.malzemeler', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const GUN_MS = 86_400_000;
export const an = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toISOString();

const CUBUK = 901, LEVHA = 902;
export const RAF = { konumId: 31, kod: 'ORN-A-01' };
export const MALZEMELER = [
  { id: CUBUK, kod: 'ORN-CBK-50', ad: 'ORN çubuk Ø50' },
  { id: LEVHA, kod: 'ORN-LVH-10', ad: 'ORN levha 10 mm' },
] as const;

export const isSatiri = (id: number, malzeme: (typeof MALZEMELER)[number], miktar: string, nereye: string): IslerCevabi['satirlar'][number] => ({
  anahtar: `istek:${String(id)}`, tur: 'istek', no: `MI-00000${String(id)}`, ozet: `${nereye} istiyor`, malzeme: malzeme.ad, miktar, birim: 'adet', nereden: 'Depo', nereye, aciklama: 'Vardiya için malzeme',
  durum: 'Açık', ton: 'bilgi', zaman: an(0), kimden: 'Örnek Operatör', eylemler: [{ anahtar: 'teslim-et', kayitId: id }], etiket: null, proje: null, emir: null, kalite: null, olcu: null, malzemeKod: malzeme.kod,
});
export const SABIT: Readonly<Record<string, unknown>> = {
  '/stok/sepet': { satirlar: [] },
  '/stok/harita-ozeti': { bolum: 1, goz: 12, alan: 1, eslenmemis: 0, deposuzYer: 0, bagsizKonumlar: [], bolumler: [{ salonId: 1, kod: 'ORN-DEP', gozSayisi: 12, depoKod: 'ORN-DEP' }] },
  '/stok/is-kutusu': { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0, teslimBekleyenIstek: 2, depoyaGelenTeslim: 0, defterFarki: null },
  '/stok/menu-sayaclari': { 'is-kutusu': 4, 'uretim-emri-isleri': null, malzemeler: null, depo: null, 'uretim-lotlari': null },
  '/stok/teslim-kutusu/sayac': { gelen: 0 },
  '/stok/musteri-mallari': { mallar: [], partiler: [] },
  '/cizimler/kucuk-resimler': { resimler: [] },
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  '/profil/mini-pano': { kapali: [], acilistaOner: false, surum: 0 },
  '/bildirimler/ortada': { satirlar: [] },
};
