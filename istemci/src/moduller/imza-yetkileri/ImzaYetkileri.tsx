import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { ImzaRevizyonu, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Bant, DurumKutusu, FiltreCipleri, Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { ButunIsler } from './ButunIsler.tsx';
import { KimImzalar } from './KimImzalar.tsx';
import { KurallarVeGecmis } from './KurallarVeGecmis.tsx';
import { RolYetkileri } from './RolYetkileri.tsx';
import { anahtarlar } from './anahtarlar.ts';
import './imza-yetkileri.css';

const GORUNUMLER = [{ deger: 'kim', baslik: 'Kim imzalar?' }, { deger: 'rol', baslik: 'Benim yetkilerim' }, { deger: 'tablo', baslik: 'Bütün işler' }] as const;

function Yururlukteki({ r }: { r: ImzaRevizyonu }) {
  // Görünüm ve seçili iş adreste durur: tablodan işe geçen kişi geri tuşuyla tabloya döner, bağlantı paylaşılabilir.
  const [adres, adresYaz] = useSearchParams();
  const gorunum = GORUNUMLER.find((g) => g.deger === adres.get('gorunum'))?.deger ?? 'kim';
  const secili = r.isler.find((i) => String(i.id) === adres.get('is')) ?? null;
  const isAc = (id: number) => { adresYaz({ is: String(id) }); };
  return (
    <div className="iy">
      <p className="iy-kunye">
        <Rozet ton="tamam">Yürürlükte</Rozet>
        <span>{[r.belgeNo, `revizyon ${String(r.no)}`, tarihMetni(r.yururluk), r.kurulKararNo === null ? null : `kurul kararı ${r.kurulKararNo}`].filter((m) => m !== null).join(', ')}. Bu sayfa yalnız bilgi verir, onayı durdurmaz.</span>
      </p>
      <FiltreCipleri etiket="Görünüm" secenekler={GORUNUMLER} secili={gorunum} sec={(g) => { adresYaz(g === 'kim' ? (secili ? { is: String(secili.id) } : {}) : { gorunum: g }); }} />
      {gorunum === 'kim' && <KimImzalar isler={r.isler} secili={secili} sec={isAc} />}
      {gorunum === 'rol' && <RolYetkileri isler={r.isler} isAc={isAc} />}
      {gorunum === 'tablo' && <ButunIsler isler={r.isler} isAc={isAc} />}
      <KurallarVeGecmis r={r} />
    </div>
  );
}

// 4674: bilgi sayfası; kimseye yetki vermez, hiçbir onayı durdurmaz.
export function ImzaYetkileri() {
  const d = useQuery({ queryKey: anahtarlar.yetkiler, queryFn: () => api.get<ImzaYetkileriCevabi>('/imza-yetkileri') });
  if (d.isError) return <DurumKutusu durum="hata" hata={d.error} yenile={() => { void d.refetch(); }} />;
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  const { yururlukte, duzenleme } = d.data;
  return (
    <>
      {duzenleme !== undefined && (duzenleme.taslak !== null || duzenleme.bekleyen !== null) && (
        <Bant rol="note">Yürürlüğe girmemiş bir revizyon var; onu yalnız düzenleme yetkisi olanlar görür.</Bant>
      )}
      {yururlukte === null
        ? <div className="iy-bos"><DurumKutusu durum="bos" mesaj="Yürürlükte imza yetkileri yok"><p>Yönetim Kurulu kararı girilen revizyon yürürlük tarihinde burada görünür.</p></DurumKutusu></div>
        : <Yururlukteki r={yururlukte} />}
    </>
  );
}
