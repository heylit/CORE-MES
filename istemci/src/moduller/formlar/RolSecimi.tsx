import { IsaretKutusu } from '../../ortak/arayuz/index.ts';
import { useRoller } from './veri.ts';

export function RolSecimi({ etiket, secili, yaz, aciklama = 'Hiçbiri seçili değilse yetkisi olan her rol.', herkes, roller: verilen }: {
  etiket: string; secili: readonly number[]; yaz: (r: number[]) => void; aciklama?: string; herkes?: { secili: boolean; yaz: (h: boolean) => void };
  // Verilirse roller buradan gelir; form hazırlama yetkisi olmayan ekran kendi ucundan okur.
  roller?: readonly { id: number; ad: string }[] | undefined;
}) {
  const sorgu = useRoller(verilen === undefined);
  const roller = verilen ?? sorgu.data?.roller;
  return (
    <fieldset className="tc-frm-kume">
      <legend>{etiket}</legend>
      <p className="tc-frm-soluk">{aciklama}</p>
      {herkes && <IsaretKutusu etiket="Herkes" checked={herkes.secili} onChange={(e) => herkes.yaz(e.target.checked)} />}
      {herkes?.secili !== true && (roller === undefined
        ? <p className="tc-frm-soluk">{sorgu.isError ? 'Roller alınamadı.' : 'Roller yükleniyor.'}</p>
        : (
          <div className="tc-frm-roller">
            {roller.map((r) => (
              <IsaretKutusu key={r.id} etiket={r.ad} checked={secili.includes(r.id)}
                onChange={(e) => yaz(e.target.checked ? [...secili, r.id] : secili.filter((x) => x !== r.id))} />
            ))}
          </div>
        ))}
    </fieldset>
  );
}
