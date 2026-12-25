import { Simge } from '../../../ortak/arayuz/index.ts';
import { pdfReddi } from './pdf-sec.ts';

export function PdfAlani({ dosya, sec, bos, zorunlu }: { dosya: File | null; sec: (d: File | null) => void; bos: string; zorunlu: boolean }) {
  const ret = dosya === null ? null : pdfReddi(dosya);
  return (
    <div className="tc-frm-yigin">
      <label className="tc-frm-klasor">
        <Simge ad="upload" /> {dosya === null ? 'PDF seç' : 'Başka PDF seç'}{zorunlu && <span className="tc-alan-zorunlu" aria-hidden="true">*</span>}
        <input type="file" accept="application/pdf,.pdf" required={zorunlu} onChange={(e) => sec(e.target.files?.[0] ?? null)} />
      </label>
      <p className={ret === null ? 'tc-frm-soluk' : 'tc-frm-hata'} role={ret === null ? undefined : 'alert'}>{ret === null ? dosya?.name ?? bos : `${dosya?.name ?? ''}: ${ret}`}</p>
    </div>
  );
}
