import { useQuery } from '@tanstack/react-query';
import { GOREVLI_ADLARI, rolVekilleri } from '#paylasilan/imza-yetkisi-hesap.ts';
import type { ImzaRevizyonlariCevabi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { AcilirBolum, DurumKutusu, Kart } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';

function Gecmis() {
  const d = useQuery({ queryKey: anahtarlar.revizyonlar, queryFn: () => api.get<ImzaRevizyonlariCevabi>('/imza-yetkileri/revizyonlar') });
  if (d.isError) return <DurumKutusu durum="hata" hata={d.error} yenile={() => { void d.refetch(); }} />;
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  return (
    <dl>
      {d.data.revizyonlar.map((r) => (
        <div key={r.id}>
          <dt>Revizyon {r.no}{r.yururluk === null ? '' : `, ${tarihMetni(r.yururluk)}`}</dt>
          <dd>{[r.degisiklikNotu, r.kurulKararNo === null ? 'Kurul kararı bekleniyor' : `Kurul kararı ${r.kurulKararNo}`].filter((m) => m !== null).join('. ')}</dd>
        </div>
      ))}
    </dl>
  );
}

export function KurallarVeGecmis({ r }: { r: ImzaRevizyonu }) {
  const vekiller = rolVekilleri(r.isler);
  return (
    <Kart>
      <AcilirBolum baslik="Kurallar, vekiller ve revizyon geçmişi">
        <div className="iy-kurallar">
          {r.kurallar.length > 0 && <section><h3>Kurallar</h3><ol>{r.kurallar.map((k, sira) => <li key={sira}>{k}</li>)}</ol></section>}
          {vekiller.length > 0 && <section>
            <h3>Kim kimin vekili?</h3>
            <dl>{vekiller.map((v) => <div key={v.rol}><dt>{GOREVLI_ADLARI[v.rol]}</dt><dd>{v.vekiller.length > 1 ? `İşe göre: ${v.vekiller.join(', ')}` : v.vekiller[0]}</dd></div>)}</dl>
          </section>}
          <section><h3>Revizyon geçmişi</h3><Gecmis /></section>
        </div>
      </AcilirBolum>
    </Kart>
  );
}
