import { useQuery } from '@tanstack/react-query';
import type { ImzaRevizyonu, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Bant, BilgiListesi, DurumKutusu, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';

function Yururlukteki({ r }: { r: ImzaRevizyonu }) {
  return (
    <Kart baslik={r.belgeAdi ?? 'İmza ve onay yetkileri'} sag={<Rozet ton="tamam">Yürürlükte</Rozet>}>
      <BilgiListesi satirlar={[
        ['Belge no', r.belgeNo],
        ['Revizyon', String(r.no)],
        ['Yürürlük', tarihMetni(r.yururluk)],
        ['Kurul karar no', r.kurulKararNo],
        ['İş sayısı', String(r.isler.length)],
      ]} />
    </Kart>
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
        ? <DurumKutusu durum="bos" mesaj="Yürürlükte imza yetkileri yok"><p>Yönetim Kurulu kararı girilen revizyon yürürlük tarihinde burada görünür.</p></DurumKutusu>
        : <Yururlukteki r={yururlukte} />}
    </>
  );
}
