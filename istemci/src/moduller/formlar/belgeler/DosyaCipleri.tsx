import { useState } from 'react';
import { YONETIM_DOSYA_TUR_ADLARI, type YonetimDosyaTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { useBildirim } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { ikiliOku, kaydet } from '../../../ortak/veri/dosya-aktarimi.ts';

export interface InenDosya { tur: YonetimDosyaTuru; ad: string; es: boolean }
export const surumDosyaYolu = (belgeId: number, surumId: number, es: boolean): string => `/yonetim-belgeleri/${String(belgeId)}/surumler/${String(surumId)}/dosya${es ? '?es=1' : ''}`;

// Dosyanın türü düğmedir, basınca iner. Listede satırın kendisi de tıklanır: çipe basmak satırı açmaz.
export function DosyaCipleri({ belgeId, surumId, dosyalar }: { belgeId: number; surumId: number; dosyalar: readonly InenDosya[] }) {
  const { bildir } = useBildirim();
  const [inen, inenYaz] = useState<string | null>(null);
  const indir = async (d: InenDosya) => {
    inenYaz(d.tur);
    try { kaydet(await ikiliOku(surumDosyaYolu(belgeId, surumId, d.es)), d.ad, 'application/octet-stream'); } catch (h) { bildir('hata', hataIletisi(h, 'Dosya indirilemedi.')); }
    inenYaz(null);
  };
  return (
    <span className="tc-frm-cipler">
      {dosyalar.map((d) => (
        <button key={d.tur} type="button" className="tc-frm-cip" data-tur={d.tur} title={`${d.ad} indir`} disabled={inen !== null} aria-busy={inen === d.tur}
          onClick={(e) => { e.stopPropagation(); void indir(d); }}>
          {YONETIM_DOSYA_TUR_ADLARI[d.tur]}
        </button>
      ))}
    </span>
  );
}
