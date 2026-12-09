import { useQuery } from '@tanstack/react-query';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { GitBaglantisi } from '../../ortak/arayuz/GitBaglantisi.tsx';
import { OzetSeridi } from '../../ortak/arayuz/OzetSeridi.tsx';
import { SayiKarti } from '../../ortak/arayuz/SayiKarti.tsx';
import { oranMetni, sonGunler } from '../../ortak/arayuz/TeslimPerformansi.tsx';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { Firma } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4324 D3: firma kartında son 90 günün OTD, In-Full, OTIF oranı; müşteri tarafı satış siparişinden, tedarikçi tarafı satın almadan.
// Oranları tarafın kendi ucu verir ve tarafın okuma yetkisi ister (siparisler.oku, satin-alma.oku): görmeyen kişiye şerit çizilmez.
// "Ayrıntı" o tarafın teslim performansı ekranını aynı dönem ve firmayla açar.
const GUN = 90;

function Serit({ baslik, uc, ekran, firmaId, aralik }: {
  baslik: string; uc: string; ekran: string; firmaId: number; aralik: { baslangic: string; bitis: string };
}) {
  const sorgu = { ...aralik, firmaId };
  const c = useQuery({
    queryKey: anahtarlar.teslimPerformansi(uc, sorgu),
    queryFn: () => api.get<TeslimPerformansiCevabi>(`${uc}${sorguMetni(sorgu)}`),
  });
  const o = c.data?.ozet;
  const alt = c.isError ? 'Okunamadı' : o === undefined ? undefined : `${String(o.degerlendirilen)} satır, ${String(o.beklemede)} beklemede`;
  const adres = `${ekran}${ekran.includes('?') ? '&' : '?'}${sorguMetni({ donem: 'aralik', ...sorgu }).slice(1)}`;
  return (
    <section className="tc-mt-performans" aria-label={baslik}>
      <div className="tc-mt-performans-bas">
        <h3>{baslik}</h3>
        <GitBaglantisi to={adres}>Ayrıntı</GitBaglantisi>
      </div>
      <OzetSeridi etiket={`${baslik} özeti`}>
        <SayiKarti baslik="OTD (zamanında)" simge="chart" metin={oranMetni(o?.otd.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="In-Full (tam miktar)" simge="chart" metin={oranMetni(o?.inFull.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="OTIF (zamanında ve tam)" simge="chart" metin={oranMetni(o?.otif.oran ?? null)} altMetin={alt} />
      </OzetSeridi>
    </section>
  );
}

export function FirmaTeslimPerformansi({ firma, bugun = tesisGunu(Date.now()) }: { firma: Pick<Firma, 'id' | 'tur'>; bugun?: string }) {
  const { data: kullanici } = useOturum();
  const islemler: readonly string[] = kullanici?.islemler ?? [];
  const aralik = sonGunler(bugun, GUN);
  const musteri = firma.tur !== 'tedarikci' && islemler.includes('siparisler.oku');
  const tedarikci = firma.tur !== 'musteri' && islemler.includes('satin-alma.oku');
  if (!musteri && !tedarikci) return null;
  return (
    <>
      {musteri && (
        <Serit baslik={`Teslim performansımız (son ${String(GUN)} gün)`} uc="/siparisler/teslim-performansi" ekran="/siparisler/teslim-performansi"
          firmaId={firma.id} aralik={aralik} />
      )}
      {tedarikci && (
        <Serit baslik={`Tedarikçinin teslim performansı (son ${String(GUN)} gün)`} uc="/satin-alma/teslim-performansi"
          ekran="/satin-alma/siparisler?bolum=performans" firmaId={firma.id} aralik={aralik} />
      )}
    </>
  );
}
