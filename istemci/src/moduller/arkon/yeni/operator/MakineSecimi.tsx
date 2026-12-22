import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';

// 4693: işin makinesi tek seçimli listedir; bir iş tek makineye yazılır. Ayrılmış ya da SmartES makinesi kilitlidir ve nedenini yazar.
export interface SecilecekMakine { id: string; ad?: string | undefined; secili: boolean; plan: boolean; cihaz: boolean; emirDisi: boolean; kilit: string | null }

export function MakineSecimi({ makineler, engel, ozet, cihazaBagli, sec, birak }: {
  makineler: readonly SecilecekMakine[];
  // Bütün listeyi kapatan neden (çalışan iş, yetki, önizleme).
  engel: string | null;
  ozet: string;
  cihazaBagli: boolean;
  sec: (id: string) => void;
  // Yalnız bu iş için yapılmış seçim varsa: bırakınca iş cihazın ya da planın makinesine döner.
  birak: (() => void) | null;
}) {
  return (
    <section aria-label="Makineler">
      <h3>Makineler</h3>
      <p className="tc-ay1-tcark-not" role="status">{engel === null ? null : <Simge ad="lock" boyut="k" />}{engel ?? ozet}</p>
      <div className="tc-ay1-yer-liste" role="radiogroup" aria-label="Makine">
        {makineler.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={m.secili} className="tc-ay1-yer-oge" data-secili={m.secili ? '' : undefined}
            disabled={engel !== null || m.kilit !== null} onClick={() => sec(m.id)}>
            <Simge ad={m.kilit ? 'lock' : 'cpu'} />
            <span>
              <span className="tc-ay1-yer-kodsatiri">
                <b>{m.id}</b>
                {m.cihaz ? <em className="tc-ay1-etiket">Bu cihaz</em> : null}
                {m.plan ? <em className="tc-ay1-etiket">Plan</em> : null}
                {m.emirDisi ? <em className="tc-ay1-etiket" data-ton="uyari">Emirde seçili değil</em> : null}
              </span>
              <small>{m.kilit ?? (m.ad || m.id)}</small>
            </span>
            {m.secili ? <Simge ad="check" /> : null}
          </button>
        ))}
      </div>
      <p className="tc-ay1-soluk">Bir iş tek makineye yazılır. Seçim yalnız ekrandaki iş içindir{cihazaBagli ? '; cihazın bağı değişmez' : ''}.</p>
      {birak && engel === null ? <span className="tc-ay1-tcark-dugmeler"><Dugme simge="x" onClick={birak}>Seçimi bırak</Dugme></span> : null}
    </section>
  );
}
