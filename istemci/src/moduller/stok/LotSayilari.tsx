// Stok kayıtlarının ne kadarı lota bağlı (5512). Yalnız sayı gösterir: ad, numara ve düzeltme düğmesi yoktur.
import type { LotSayilari } from '#paylasilan/sozlesme/stok.ts';
import { BilgiListesi, Kart } from '../../ortak/arayuz/index.ts';
import { zamanMetni } from './gorunum.ts';
import './stok.css';

const sayilar = (...l: [ad: string, sayi: number][]) => (
  <span className="tc-stok-lot-sayilari">{l.map(([ad, sayi]) => <span key={ad}>{ad}: <strong>{sayi.toLocaleString('tr-TR')}</strong></span>)}</span>
);

export function LotSayilariKarti({ sayilar: { zaman, acikIs, bolunmusIs, istasyonSatiri, eksiSatir, malKabul } }: { sayilar: LotSayilari }) {
  return (
    <Kart baslik={`Lot takibi sayıları · ${zamanMetni(zaman)}`}>
      <p className="tc-stok-not tc-stok-karsi-aciklama">Kayıtların ne kadarının lota bağlı olduğunu gösterir. Yalnız bilgidir, bu karttan bir işlem yapılmaz.</p>
      <BilgiListesi satirlar={[
        ['Açık iş', sayilar(
          ['Toplam', acikIs.toplam], ['Lot akışında', acikIs.lotAkisinda], ['Stok hareketi var, lot akışında değil', acikIs.eskiAkista],
          ['Henüz stok hareketi yok', acikIs.toplam - acikIs.lotAkisinda - acikIs.eskiAkista])],
        ['Bölünmüş açık iş', sayilar(['Toplam', bolunmusIs.toplam], ['Lot akışında', bolunmusIs.lotAkisinda])],
        ['İstasyonda stok satırı', sayilar(
          ['Toplam', istasyonSatiri.toplam], ['Üretim lotlu', istasyonSatiri.uretimLotlu], ['Eski kartlı', istasyonSatiri.eskiKartli],
          ['İşe bağlı başka lot', istasyonSatiri.iseBagli], ['Alış lotlu', istasyonSatiri.alisLotlu], ['Lotsuz', istasyonSatiri.lotsuz])],
        ['İstasyonda eksi satır', sayilar(['Toplam', eksiSatir.toplam], ['Lotsuz', eksiSatir.lotsuz])],
        [`Son ${String(malKabul.gun)} günde mal kabul girişi`, sayilar(['Toplam', malKabul.toplam], ['Lotsuz', malKabul.lotsuz])],
      ]} />
    </Kart>
  );
}
