import type { TalepOnayAdimi, TalepOnayAdimlari } from '#paylasilan/sozlesme/satin-alma.ts';
import { Simge } from '../../../ortak/arayuz/index.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import { ONAY_HALI, onayAyrintisi } from './onay-adimlari.ts';

const gunu = (z: string) => tarihMetni(tesisSaati(Date.parse(z)).slice(0, 10)).slice(0, 5);
function Adim({ sira, a }: { sira: 1 | 2; a: TalepOnayAdimi }) {
  return (
    <span className="sa-tl-onay" title={`${String(sira)}. onay: ${onayAyrintisi(a)}`}>
      <b>{sira}</b>
      {a.hal === 'verildi' ? <><Simge ad="check" boyut="k" /><span className="sa-okunan">Onaylandı</span><span>{a.acan ? 'Açan' : a.zaman === null ? null : gunu(a.zaman)}</span></>
        : <span data-ton={ONAY_HALI[a.hal].ton}>{ONAY_HALI[a.hal].metin}</span>}
    </span>
  );
}

// Talepler'in "Onaylar" hücresi: iki onay iki satır. Olağan dışı hâl yazıyla durur (tablette ipucu yoktur); ad ve saat ipucunda ve talebin sayfasındadır.
export function OnaylarHucresi({ l }: { l: TalepOnayAdimlari }) {
  return <span className="sa-tl-onaylar"><Adim sira={1} a={l.planlama} /><Adim sira={2} a={l.onay} /></span>;
}
