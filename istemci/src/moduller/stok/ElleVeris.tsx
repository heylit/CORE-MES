// İşe elle verilen malzemenin sayıları (2522): verme düzenini değiştirme kararı bunlarla verilir. Yalnız sayı gösterir.
import type { ElleVerisSayilari } from '#paylasilan/sozlesme/stok.ts';
import { BilgiListesi, Kart } from '../../ortak/arayuz/index.ts';
import { zamanMetni } from './gorunum.ts';
import './stok.css';

export function ElleVerisKarti({ sayilar: { zaman, gun, kayit, is, acikIs, payAlanParti } }: { sayilar: ElleVerisSayilari }) {
  const n = (sayi: number) => <strong>{sayi.toLocaleString('tr-TR')}</strong>;
  return (
    <Kart baslik={`İşe elle verilen malzeme · ${zamanMetni(zaman)}`}>
      <p className="tc-stok-not tc-stok-karsi-aciklama">“Üretime sarf” ile işe verilen malzeme; geri alınanlar sayılmaz. Yalnız bilgidir, bu karttan bir işlem yapılmaz.</p>
      <BilgiListesi satirlar={[
        [`Elle verilen malzeme, son ${String(gun)} gün (kayıt)`, n(kayit)],
        [`Elle malzeme verilen iş, son ${String(gun)} gün`, n(is)],
        ['Elle verilmiş malzemesi olan açık iş', n(acikIs)],
        ['Elle verilenden pay alan açık parti', n(payAlanParti)],
      ]} />
    </Kart>
  );
}
