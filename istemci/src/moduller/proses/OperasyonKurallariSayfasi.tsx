import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OperasyonKurali, OperasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kosulCumlesi } from './operasyon-kurali.ts';
import './proses.css';

const ORNEKLER = ['Dönel parça → Torna', 'Kör delik L/D ≥ 5 → Derin delme', 'Diş adayı delik var → Kılavuz', 'Şartnamede "ısıl işlem" → Fason ısıl işlem'];

const SUTUNLAR: Sutun<OperasyonKurali>[] = [
  { anahtar: 'sira', baslik: 'Sıra', kirilmaz: true, mono: true, csv: (k) => String(k.sira), hucre: (k) => String(k.sira) },
  { anahtar: 'kosul', baslik: 'Koşul', csv: kosulCumlesi, hucre: (k) => <b>{kosulCumlesi(k)}</b> },
  {
    anahtar: 'oneri', baslik: 'Önerilen operasyon', kartTamSatir: true, csv: (k) => k.operasyonTipi.kod, hucre: (k) => (
      <span className="tc-proses-benzer-parca">
        <span>{k.operasyonTipi.kod} · {k.operasyonTipi.ad ?? ''}</span>
        {k.tanim !== null && <small>{k.tanim}</small>}
      </span>
    ),
  },
  {
    anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (k) => (k.aktif ? 'Aktif' : 'Pasif'), hucre: (k) => (
      <span className="tc-proses-benzer-oran">
        {k.aktif ? <Rozet ton="tamam" gorunum="cizgi">Aktif</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Pasif</Rozet>}
        {!k.operasyonTipi.aktif && <Rozet ton="uyari" gorunum="cizgi">Tip kullanımdan kalktı</Rozet>}
      </span>
    ),
  },
];

// Operasyon kuralları (4406, CAPP K2): atölyenin "özellik → operasyon" tablosu. Kural tek koşul ve tek operasyon tipidir; silinmez, pasif yapılır.
// Öneri ön rotada "Kurallardan öner" ile gelir; kural yazma ön rota yazma yetkisiyledir (yeni işlem yok).
export function OperasyonKurallariSayfasi() {
  const sorgu = useQuery({ queryKey: anahtarlar.operasyonKurallari(), queryFn: () => api.get<OperasyonKurallariCevabi>('/proses/operasyon-kurallari') });
  const kurallar = useMemo(() => sorgu.data?.kurallar ?? [], [sorgu.data]);
  return (
    <Kart baslik="Operasyon kuralları" simge="bolt">
      <div className="tc-proses">
        <p className="tc-proses-not">
          Parçanın 3B modelinden tanınan özelliklere ve ön rotanın metinlerine göre operasyon önerir. Öneri ön rotada "Kurallardan öner" ile gelir; mühendis seçtiklerini ekler, süre önerilmez.
        </p>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : kurallar.length === 0 ? (
            <DurumKutusu durum="bos" mesaj="Henüz kural yok. Atölyenin alışkanlığını kural olarak yazın, örneğin:">
              <ul className="tc-proses-kural-ornek">{ORNEKLER.map((o) => <li key={o}>{o}</li>)}</ul>
            </DurumKutusu>
          )
          : (
            <Tablo etiket="Operasyon kuralları" sutunlar={SUTUNLAR} satirlar={kurallar} satirAnahtari={(k) => k.id}
              arac={{ csv: { ad: 'operasyon-kurallari' } }} serit={(k) => (!k.aktif || !k.operasyonTipi.aktif ? 'pasif' : null)}
              bosMesaj="Kural yok." />
          )}
      </div>
    </Kart>
  );
}
