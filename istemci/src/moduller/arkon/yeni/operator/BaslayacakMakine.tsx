import { Simge } from '../../../../ortak/arayuz/index.ts';
import { baslayacakMetni } from './baslayacak-makine.ts';

// Geniş ekranda Başlat'ın yanında, telefonda Başlat'ın içinde (kimlik düğmenin açıklamasıdır): işin yazılacağı makine; belli değilse Başlat'ın soracağı söylenir.
export function BaslayacakMakine({ makine, kilitli = false, kimlik }: { makine: string | null; kilitli?: boolean | undefined; kimlik?: string }) {
  return (
    <span className="tc-ay1-baslayacak" id={kimlik} role={kimlik === undefined ? 'status' : undefined} data-uyari={makine === null || kilitli ? '' : undefined}>
      <Simge ad={makine === null ? 'alert' : kilitli ? 'lock' : 'cpu'} boyut="k" /><span>{baslayacakMetni(makine, kilitli)}</span>
    </span>
  );
}
