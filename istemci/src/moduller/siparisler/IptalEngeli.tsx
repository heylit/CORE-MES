import { useNavigate } from 'react-router-dom';
import type { SiparisAkisiCevabi, SiparisAkisKalemi } from '#paylasilan/sozlesme/akis.ts';
import { Dugme, OnayPenceresi, Pencere } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { miktarMetni, tarihMetni } from './gorunum.ts';

const adet = (n: number): string => miktarMetni(String(n));
// Sayılar siparişin kalem tablosuyla aynı sözcükleri taşır: teslim edilen ve yoldaki ayrı yazılır.
function gidenMetni(k: SiparisAkisKalemi): string {
  const giden = [k.sevkEdilen > 0 ? `${adet(k.sevkEdilen)} teslim edildi` : null, k.yolda > 0 ? `${adet(k.yolda)} yolda` : null].filter((x) => x !== null).join(', ');
  return `Kalem ${String(k.sira)}: ${adet(k.sevkEdilen + k.yolda)} / ${adet(k.miktar)}${k.birim === null ? '' : ` ${k.birim}`} depodan çıktı (${giden})`;
}

// SIP-78 (4929): ürünü depodan çıkmış ya da sevk işindeki sipariş iptal edilemez. Neden yazdırıp reddetmek yerine pencere doğru yolu gösterir;
// kuralı sunucu iptalde yeniden denetler.
export function IptalEngeli({ no, akis, vazgec, tamamla }: {
  no: string; akis: SiparisAkisiCevabi; vazgec: () => void; tamamla: () => void;
}) {
  const gezin = useNavigate();
  const sevkiyatGorur = useYetki().var('sayfa.sevkiyat');
  if (akis.iptalEngeli === 'sevk') {
    const gidenler = akis.kalemler.filter((k) => k.sevkEdilen + k.yolda > 0);
    return (
      <OnayPenceresi acik baslik="Sipariş iptal edilemez" onayMetni="Kapatma penceresini aç" vazgec={vazgec} onayla={tamamla}>
        <div className="tc-sp-yigin">
          <p>{`${no}: ürünü depodan çıktı. İptal edilirse giden ürün siparişe faturalanamaz.`}</p>
          {gidenler.length > 0 && (
            <ul className="tc-sp-kapanis-eksik">
              {gidenler.map((k) => <li key={k.id}>{gidenMetni(k)}</li>)}
            </ul>
          )}
          <p>Kalanı göndermeyecekseniz siparişi gerekçe yazarak tamamlandı olarak kapatın; gidenin faturası ve teslim kaydı siparişte kalır.</p>
        </div>
      </OnayPenceresi>
    );
  }
  const ilk = akis.iptalSevkIsleri[0];
  const govde = (
    <div className="tc-sp-yigin">
      <p>{`${no}: ürünü sevk işinde ama depodan çıkmadı. Önce sevk işi iptal edilmeli (planı onaylıysa önce onay kaldırılır), sonra sipariş iptal edilir.`}</p>
      <ul className="tc-sp-kapanis-eksik">
        {akis.iptalSevkIsleri.map((i) => <li key={i.isId}>{`Sevk işi #${String(i.isId)}, ${tarihMetni(i.tarih)}`}</li>)}
      </ul>
      {!sevkiyatGorur && <p>Sevkiyat ekranını görme yetkiniz yok; işin iptalini sevkiyat sorumlusundan isteyin.</p>}
    </div>
  );
  if (!sevkiyatGorur || ilk === undefined) {
    return <Pencere acik kapat={vazgec} baslik="Sipariş şimdi iptal edilemez" alt={<Dugme onClick={vazgec} data-ilk-odak>Kapat</Dugme>}>{govde}</Pencere>;
  }
  return (
    <OnayPenceresi acik baslik="Sipariş şimdi iptal edilemez" onayMetni={`#${String(ilk.isId)} işine git`} vazgec={vazgec} onayla={() => { void gezin(`/sevkiyat?tarih=${ilk.tarih}&is=${String(ilk.isId)}`); }}>
      {govde}
    </OnayPenceresi>
  );
}
