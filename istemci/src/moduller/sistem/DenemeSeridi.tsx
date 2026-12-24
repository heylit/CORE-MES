import { useQuery } from '@tanstack/react-query';
import type { DenemeKopyasiCevabi } from '#paylasilan/sozlesme/saglik.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './deneme-seridi.css';

// Deneme kopyası ile canlı ekran birbirinin aynısıdır; kişi kaydı yanlış yere girmesin diye şerit her sayfada durur ve kapatılamaz.
export function DenemeSeridi() {
  const d = useQuery({ queryKey: anahtarlar.denemeKopyasi, queryFn: () => api.get<DenemeKopyasiCevabi>('/saglik/deneme-kopyasi'), staleTime: Infinity });
  if (d.data?.denemeKopyasi !== true) return null;
  return <p className="tc-deneme-serit" role="note" data-testid="deneme-seridi"><Simge ad="alert" boyut="k" /><b>DENEME</b> Örnek veri; gerçek iş girilmez.</p>;
}
