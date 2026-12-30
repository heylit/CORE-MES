import { Simge } from '../../../ortak/arayuz/index.ts';
import { KABUL_EDILEN, dosyaReddi, dosyaSecimi } from './dosya-sec.ts';

export function DosyaAlani({ dosyalar, sec, bos, zorunlu }: { dosyalar: readonly File[]; sec: (d: File[]) => void; bos: string; zorunlu: boolean }) {
  return (
    <div className="tc-frm-yigin">
      <label className="tc-frm-klasor">
        <Simge ad="upload" /> {dosyalar.length === 0 ? 'Dosya seç' : 'Dosya ekle ya da değiştir'}{zorunlu && <span className="tc-alan-zorunlu" aria-hidden="true">*</span>}
        <input type="file" multiple accept={KABUL_EDILEN} required={zorunlu} onChange={(e) => sec(dosyaSecimi(dosyalar, [...(e.target.files ?? [])]))} />
      </label>
      {dosyalar.length === 0 && <p className="tc-frm-soluk">{bos}</p>}
      {dosyalar.map((d) => {
        const ret = dosyaReddi(d.name, d.size);
        return <p key={d.name} className={ret === null ? 'tc-frm-soluk' : 'tc-frm-hata'} role={ret === null ? undefined : 'alert'}>{ret === null ? d.name : `${d.name}: ${ret}`}</p>;
      })}
    </div>
  );
}
