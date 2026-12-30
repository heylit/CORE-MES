// Başka modül ekranlarının ithal edebildiği tek dosya.
// 3854: malzeme sayfasının Satış sekmesi teklif ve sipariş durumunu satış ekranlarıyla aynı adla gösterir.
export { SIPARIS_DURUMU, TEKLIF_DURUMU } from './gorunum.ts';
// 5666: emir sayfasındaki "Alt parçaları ekle" siparişin onay penceresindeki seçimi ve sonucu kullanır.
export { AcilisUyarilari, AltParcaBolumu, altParcaKararlari, secimGovdesi, type AltParcaSecimleri } from './AltParcaSecimi.tsx';
