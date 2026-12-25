import { Simge } from '../../../../ortak/arayuz/index.ts';
import { baslayacakMetni } from './baslayacak-makine.ts';

// Geniş ekranda Başlat'ın yanında, telefonda Başlat'ın içinde (kimlik düğmenin açıklamasıdır): işin yazılacağı makine; belli değilse Başlat'ın soracağı söylenir.
export function BaslayacakMakine({ makine, kimlik }: { makine: string | null; kimlik?: string }) {
  return (
    <span className="tc-ay1-baslayacak" id={kimlik} role={kimlik === undefined ? 'status' : undefined} data-uyari={makine === null ? '' : undefined}>
      <Simge ad={makine === null ? 'alert' : 'cpu'} boyut="k" /><span>{baslayacakMetni(makine)}</span>
    </span>
  );
}
