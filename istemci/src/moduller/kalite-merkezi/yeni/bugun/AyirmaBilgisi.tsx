import type { KmAyirmaOnizlemesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { BilgiListesi } from '../../../../ortak/arayuz/index.ts';
import { kalanMetni, sonrakiSayimMetni } from './ayirma-metni.ts';

// Ayırmadan önce görülen hesap: ayrılacak parçanın yeri, ayrılamayacak olan ve sonraki sayımın ne olacağı.
export function AyirmaBilgisi({ o }: { o: KmAyirmaOnizlemesi }) {
  const kalan = kalanMetni(o.kalan);
  const sonraki = sonrakiSayimMetni(o);
  return (
    <>
      {(o.yerler.length > 0 || kalan !== null || o.baskaMakine) && (
        <BilgiListesi satirlar={[
          ...(o.yerler.length > 0 ? [['Ayrılacak', o.yerler.map((y) => `${y.yer}: ${String(y.adet)} adet`).join(', ')] as const] : []),
          ...(kalan === null ? [] : [['Ayrılmayacak', kalan] as const]),
          ...(o.baskaMakine ? [['Başka makine', 'Bu adım başka makinede de sayıldı; oradaki parça ayrılmaz.'] as const] : []),
        ]} />
      )}
      {sonraki !== null && <p className="tc-km1-panel-etki">{sonraki}</p>}
    </>
  );
}
