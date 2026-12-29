// 5415: gönderilecek parçanın istasyondan alınacak kısmı ve nerede durduğu. Gönderme düğmesi onu da teslim alır, ayrı ekrana gidilmez.
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';

// Uzun liste, altındaki "Kim götürüyor?" seçimini telefonda ekranın altına iter.
const GORUNEN_YER = 3;
export function TeslimNotu({ teslim, alinacak }: { teslim: NonNullable<DepoGonderimBilgisi['teslim']>; alinacak: number }) {
  const kalan = teslim.yerler.length - GORUNEN_YER;
  return (
    <div className="tc-stok-bilgi tc-stok-teslim" role="status">
      <p>{`${String(alinacak)} parça henüz teslim alınmadı. Gönderince teslim almış olursunuz.`}</p>
      <p>İstasyonda duranlar:</p>
      <ul>
        {teslim.yerler.slice(0, GORUNEN_YER).map((y) => <li key={`${y.yer}:${y.birakan ?? ''}`}>{[`${y.yer}: ${String(y.adet)} adet`, y.birakan === null ? null : `bırakan ${y.birakan}`].filter(Boolean).join(' · ')}</li>)}
        {kalan > 0 && <li>{`ve ${String(kalan)} yer daha`}</li>}
      </ul>
    </div>
  );
}
