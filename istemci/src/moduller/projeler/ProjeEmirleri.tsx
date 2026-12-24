import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { URETIM_EMRI_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import type { AdimliEmirOzeti, AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, Kart, Rozet, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { ilerlemeyeGirer, ustKayitAdetMetni, ustKayitAgaci } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tarihMetni } from './gosterim.ts';

// Emir listesini okuyabilen işlemler: üretim emirleri ucunun okuma kümesi (GET /adimli-emirler). Yetkisi olmayana bölüm gösterilmez.
export const EMIR_OKUMA_ISLEMLERI = ['sayfa.uretim-emirleri', 'sayfa.rota', ...URETIM_EMRI_YAZMA_ISLEMLERI, 'uretim-emirleri.fason', 'plan.yaz'] as const;

type EmirSatiri = { emir: AdimliEmirOzeti; derinlik: number };

// Durum adı ve tonu emir durumunun tek sözlüğünden (1389 a). 4384: partilere dağıtılmış ana emir (üst kayıt) Üretim Emirleri'ndeki gibi
// görünür: adedi "N parti, X adet", partileri hemen altında simgeyle; kendi adımları çalışmadığı için adım sütunu boş.
const SUTUNLAR: Sutun<EmirSatiri>[] = [
  // Emir ayrıntısı Rota'nın emir listesindedir; numarayla aranmış olarak açılır.
  {
    anahtar: 'emirNo', baslik: 'Emir no', mono: true, kirilmaz: true,
    hucre: ({ emir: e, derinlik }) => (
      <span className="tc-prj-emir-no" data-derinlik={derinlik > 0 ? String(Math.min(derinlik, 2)) : undefined}>
        {derinlik > 0 && <Simge ad="layers" boyut="k" />}
        <Link to={`/uretim-emirleri?ara=${encodeURIComponent(e.emirNo)}`}>{e.emirNo}</Link>
      </span>
    ),
  },
  { anahtar: 'urun', baslik: 'Ürün', hucre: ({ emir: e }) => `${e.urun.kod} · ${e.urun.ad}` },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, hucre: ({ emir: e }) => ustKayitAdetMetni(e) ?? e.adet },
  { anahtar: 'ilerleme', baslik: 'Adım', hizala: 'sag', mono: true, hucre: ({ emir: e }) => (ilerlemeyeGirer(e) ? `${e.tamamAdim}/${e.adimSayisi}` : '—') },
  { anahtar: 'teslim', baslik: 'Teslim', mono: true, kirilmaz: true, hucre: ({ emir: e }) => tarihMetni(e.teslim) },
  { anahtar: 'durum', baslik: 'Durum', hucre: ({ emir: e }) => <Rozet ton={EMIR_DURUMU[e.durum].ton}>{EMIR_DURUMU[e.durum].etiket}</Rozet> },
];

// 3303-3 a: üretim ilerlemesi, projenin iptal dışındaki emirlerinde biten adımın bütün adımlara oranıdır; görev ilerlemesiyle
// birleştirilmez. Adımı olan emir yoksa null. 4384: üst kaydın çalışmayan adımları sayılmaz (adımlar partilerinde sayılır).
export function uretimIlerlemesi(emirler: readonly Pick<AdimliEmirOzeti, 'durum' | 'tamamAdim' | 'adimSayisi' | 'ustKayit'>[]): number | null {
  const sayilan = emirler.filter((e) => e.durum !== 'iptal' && ilerlemeyeGirer(e));
  const toplam = sayilan.reduce((t, e) => t + e.adimSayisi, 0);
  if (toplam === 0) return null;
  return Math.round((100 * sayilan.reduce((t, e) => t + e.tamamAdim, 0)) / toplam);
}

export function useProjeEmirleri(projeId: number, etkin = true) {
  return useQuery({
    queryKey: anahtarlar.emirler(projeId),
    queryFn: () => api.get<AdimliListeCevabi>(`/adimli-emirler?projeId=${projeId}`),
    enabled: etkin,
    select: (c) => c.emirler.filter((e) => e.projeId === projeId),
  });
}

export function ProjeEmirleri({ projeId }: { projeId: number }) {
  const sorgu = useProjeEmirleri(projeId);
  // Süzgeç sunucudadır; projeId'si tutmayan satır (süzgeci bilmeyen sunucu) gösterilmez, başka projenin emri karışmaz.
  const emirler = ustKayitAgaci(sorgu.data ?? []);
  return (
    <Kart baslik="Üretim emirleri">
      {sorgu.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Üretim emirleri alınamadı')} yenile={() => { void sorgu.refetch(); }} />
        : (
          <Tablo
            etiket="Projenin üretim emirleri" sabitSira
            sutunlar={SUTUNLAR}
            satirlar={emirler}
            satirAnahtari={(s) => s.emir.id}
            mesgul={sorgu.isPending}
            bosMesaj="Bu projeye bağlı üretim emri yok"
          />
        )}
    </Kart>
  );
}
