import { useQuery } from '@tanstack/react-query';
import type { BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { DurumKutusu, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

const DURUM_ILETISI: Record<BenzerParcalarCevabi['durum'], string> = {
  'tamam': 'Rotası yürürlükte benzer parça bulunamadı.',
  'model-yok': 'Bu kartta 3B model yok; benzer parça aranamaz. Modeli kartın belgelerine ekleyince burada görünür.',
  'analiz-bekliyor': 'Model henüz incelenmedi. Birkaç dakika sonra yeniden deneyin.',
  'analiz-hatali': 'Model okunamadı; benzer parça aranamaz. Kartın 3B Atölyesi sekmesinde hatayı görün.',
  'imza-bekliyor': 'Benzerlik hesaplanıyor. Birkaç dakika sonra yeniden deneyin.',
};

// Benzer parçalar (4405, CAPP K1): kartın 3B modeline en çok benzeyen, rotası yürürlükte olan kartlar. Süre alınmaz (1195 c),
// ölçülen süre yalnız burada görünür.
export function BenzerParcalarPenceresi({ malzeme, kapat }: { malzeme: { id: number; kod: string }; kapat: () => void }) {
  const sorgu = useQuery({
    queryKey: anahtarlar.benzerParcalar(malzeme.id),
    queryFn: () => api.get<BenzerParcalarCevabi>(`/proses/benzer-parcalar?malzemeNo=${String(malzeme.id)}`),
  });
  return (
    <Pencere acik kapat={kapat} baslik={`Benzer parçalar · ${malzeme.kod}`} tur="yan" genis alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-proses-benzer">
        <p className="tc-proses-not">
          3B modele göre en çok benzeyen, rotası yürürlükte olan parçalar. Operasyonlar ön rotaya alınır; süreler alınmaz, ölçülen süre yalnız burada görünür.
        </p>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : (
            <DurumKutusu durum="bos" mesaj={DURUM_ILETISI[sorgu.data.durum]}>
              {(sorgu.data.durum === 'analiz-bekliyor' || sorgu.data.durum === 'imza-bekliyor') && (
                <Dugme simge="rotate" onClick={() => { void sorgu.refetch(); }}>Yenile</Dugme>
              )}
            </DurumKutusu>
          )}
      </div>
    </Pencere>
  );
}
