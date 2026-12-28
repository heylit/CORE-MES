// 5415: gönderilecek parçanın istasyondan alınacak kısmı ve nerede durduğu. Gönderme düğmesi onu da teslim alır, ayrı ekrana gidilmez.
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';

export function TeslimNotu({ teslim, alinacak }: { teslim: NonNullable<DepoGonderimBilgisi['teslim']>; alinacak: number }) {
  return (
    <div className="tc-stok-bilgi" role="status">
      <p>{`${String(alinacak)} parça henüz teslim alınmadı. Gönderince teslim almış olursunuz.`}</p>
      <ul>
        {teslim.yerler.map((y) => <li key={`${y.yer}:${y.birakan ?? ''}`}>{[`${y.yer}: ${String(y.adet)} adet`, y.birakan === null ? null : `bırakan ${y.birakan}`].filter(Boolean).join(' · ')}</li>)}
      </ul>
    </div>
  );
}
