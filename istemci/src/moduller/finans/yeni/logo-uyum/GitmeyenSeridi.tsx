import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GitmeyenBelgelerCevabi } from '#paylasilan/sozlesme/logo.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';

// 4947 madde 23 a: Logo'ya gitmeyen belgenin faturası da Logo'da aranır, karşılığı bulunmaz. Liste Satın Alma'dadır; burada sayısı ve yolu durur.
export function GitmeyenSeridi() {
  const okur = useYetki().var('logo.giden-oku');
  const q = useQuery({ queryKey: ['logo', 'gitmeyen-belgeler'], queryFn: () => api.get<GitmeyenBelgelerCevabi>('/logo/gitmeyen-belgeler'), enabled: okur });
  // Sırada olan belge kendiliğinden gider; uyarı değildir.
  const belgeler = q.data?.belgeler.filter((b) => b.durum !== 'sirada') ?? [];
  if (!okur || belgeler.length === 0) return null;
  const duran = belgeler.filter((b) => b.durum === 'durdu').length;
  return (
    <p className="tc-lu-serit" data-ton="uyari">
      <span>{belgeler.length} belge Logo&apos;ya gitmedi{duran === 0 ? '' : duran === belgeler.length ? '; hepsi durdu' : `, ${String(duran)} tanesi durdu`}.</span>
      <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to="/satin-alma/logoya-gitmeyen">Listeyi aç</Link>
    </p>
  );
}
