import { Simge } from '../../../../ortak/arayuz/index.ts';
import { baslayacakMetni } from './baslayacak-makine.ts';

// Geniş ekranda Başlat'ın yanında, telefonda Başlat'ın içinde (kimlik düğmenin açıklamasıdır): işin yazılacağı makine; belli değilse Başlat'ın soracağı söylenir.
export function BaslayacakMakine({ makine, kilitli = false, bozuk = null, engelli = false, kimlik }: { makine: string | null; kilitli?: boolean | undefined; bozuk?: string | null; engelli?: boolean; kimlik?: string }) {
  return (
    <span className="tc-ay1-baslayacak" id={kimlik} role={kimlik === undefined ? 'status' : undefined} data-uyari={makine === null || kilitli || bozuk !== null ? '' : undefined}>
      <Simge ad={makine === null || (bozuk !== null && !kilitli) ? 'alert' : kilitli ? 'lock' : 'cpu'} boyut="k" /><span>{baslayacakMetni(makine, kilitli, bozuk, engelli)}</span>
    </span>
  );
}
