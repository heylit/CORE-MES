import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { PfmeaCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Dugme, DurumKutusu, Kart, MalzemeSecici, Simge, type SeciliKayit } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { adrestekiParca, makineHaritasi, PFMEA_YOLU, PfmeaListesi, prosesAnahtarlari } from '../../proses/disari.ts';
import { KontrolPlani } from './KontrolPlani.tsx';
import { useStudyoParcasi } from './veri.ts';
import './studyo.css';

// 4181 b: parçanın kontrol planı PFMEA'nın yanında, PFMEA sırasıyla. Satırlar ve kayıt Kalite Merkezi'nin planıdır (balon, numune, tepki,
// yayın); bu sayfa onu PFMEA operasyon ve zincir sırasıyla, PFMEA yapısındaki makineyle gösterir. Yazma ve yayın Kalite Merkezi'ndeki
// sekmeyle aynı uç ve aynı yetkidir (kalite onayı); iki yerde yazılan tek kayda gider.
function Plan({ no }: { no: number }) {
  const yetki = useYetki();
  const parca = useStudyoParcasi(no);
  const pfmea = useQuery({
    queryKey: prosesAnahtarlari.pfmea(no),
    queryFn: () => api.get<PfmeaCevabi>(`/proses/pfmea?malzemeNo=${String(no)}`),
  });
  const makineler = useMemo(() => makineHaritasi(pfmea.data?.pfmea?.isOgeleri ?? [], parca.data?.operasyonlar ?? []), [pfmea.data, parca.data]);
  // Kalite Merkezi'ndeki sekme gibi güncel resim açılır; eski revizyonlar orada seçilir.
  const resimler = (parca.data?.resimler ?? []).filter((r) => r.aktif);
  const resim = resimler.find((r) => !r.eski) ?? resimler[0] ?? null;
  if (parca.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (parca.isError) return <DurumKutusu durum="hata" hata={parca.error} yenile={() => { void parca.refetch(); }} />;
  if (resim === null) {
    return (
      <DurumKutusu durum="bos" mesaj="Parçanın resmi yok. Kontrol planı resmin balonlarından ve PFMEA'dan kurulur; önce Kalite Merkezi'nde parçaya resim alın.">
        <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/kalite-merkezi/resimler?parca=${String(no)}`}><Simge ad="chev-right" />Kalite Merkezi'nde aç</Link>
      </DurumKutusu>
    );
  }
  return (
    <>
      {pfmea.data !== undefined && pfmea.data.pfmea === null ? (
        <p className="km-st-soluk">
          Bu parçanın PFMEA'sı yok; satırlar balon sırasıyla gösterilir. <Link to={`${PFMEA_YOLU}?malzemeNo=${String(no)}`}>PFMEA'yı başlatın</Link>.
        </p>
      ) : null}
      <KontrolPlani key={`${String(resim.id)}-${String(resim.kontrolTablosuSurum ?? 0)}`} gomulu acik kapat={() => undefined} resim={resim}
        rota={parca.data?.operasyonlar ?? []} planlar={parca.data?.numunePlanlari ?? []} duzenler={yetki.var('kalite-merkezi.onayla')}
        sira="pfmea" makineler={makineler} />
    </>
  );
}

// Sayfa Proses menüsündedir (/proses/kontrol-plani); ekran ve kayıt Kalite Merkezi'nindir (4099'daki şartname sayfası gibi).
export function ProsesKontrolPlani() {
  const yetki = useYetki();
  const [arama, aramaYaz] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const [secilen, secilenYaz] = useState<SeciliKayit | null>(null);
  const parcaSorgusu = useQuery({
    queryKey: prosesAnahtarlari.parca(no ?? 0, null),
    queryFn: () => api.get<ProsesParcaCevabi>(`/proses/parca?malzemeNo=${String(no ?? 0)}`),
    enabled: no !== null,
  });
  const m = parcaSorgusu.data?.malzeme;
  const parca: SeciliKayit | null = no === null ? null : secilen?.id === no ? secilen : m !== undefined ? { id: m.no, kod: m.kod, ad: m.ad ?? '' } : null;
  const sec = (k: SeciliKayit | null) => { secilenYaz(k); aramaYaz(k === null ? {} : { malzemeNo: String(k.id) }); };
  const okur = yetki.var('kalite-merkezi.oku');
  return (
    <Kart baslik={m === undefined || m.no !== no ? 'Kontrol planı' : `Kontrol planı · ${m.kod}`} simge="clipboard-check">
      <div className="km-st-pkp">
        <div className="km-st-pkp-secim">
          <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Listede yoksa parça arayın" />
        </div>
        {no !== null && <div><Dugme simge="chev-left" onClick={() => { sec(null); }}>Parça listesi</Dugme></div>}
        {!okur ? <DurumKutusu durum="bos" mesaj="Kontrol planını görmek için Kalite Merkezi okuma yetkisi gerekir." />
          : no === null ? <PfmeaListesi ac={(r) => { sec({ id: r.malzeme.no, kod: r.malzeme.kod, ad: r.malzeme.ad ?? '' }); }} />
          : <Plan key={no} no={no} />}
      </div>
    </Kart>
  );
}
