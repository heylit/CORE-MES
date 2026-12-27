import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OperasyonKurali, OperasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { DurumKutusu, Dugme, Kart, Rozet, Tablo, kayitIziSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kosulCumlesi } from './operasyon-kurali.ts';
import { OperasyonKuraliFormu } from './OperasyonKuraliFormu.tsx';
import './proses.css';

const ORNEKLER = ['Dönel parça → Torna', 'Kör delik L/D ≥ 5 → Derin delme', 'Diş adayı delik var → Kılavuz', 'İşleme yönü ≥ 3 → 5 eksen freze', 'Şartnamede "ısıl işlem" → Fason ısıl işlem'];

function sutunlar(yazabilir: boolean, duzenle: (k: OperasyonKurali) => void): Sutun<OperasyonKurali>[] {
  return [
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
    kayitIziSutunu((k) => k.iz),
    ...(yazabilir ? [{
      anahtar: 'eylem', baslik: '', csv: false as const, kartTamSatir: true, hucre: (k: OperasyonKurali) => (
        <Dugme simge="edit" aria-label={`${kosulCumlesi(k)}: düzenle`} onClick={() => { duzenle(k); }}>Düzenle</Dugme>
      ),
    }] : []),
  ];
}

// Operasyon kuralları (4406, CAPP K2): atölyenin "özellik → operasyon" tablosu. Kural tek koşul ve tek operasyon tipidir; silinmez, pasif yapılır.
// Öneri ön rotada "Kurallardan öner" ile gelir; kural yazma ön rota yazma yetkisiyledir (yeni işlem yok).
export function OperasyonKurallariSayfasi() {
  const yazabilir = useYetki().var('proses.on-rota-yaz');
  const sorgu = useQuery({ queryKey: anahtarlar.operasyonKurallari(), queryFn: () => api.get<OperasyonKurallariCevabi>('/proses/operasyon-kurallari') });
  // Operasyon tipi seçimi ön rotanın katalog seçeneklerinden (yalnız aktif tipler); okuyan yalnız listeyi gördüğü için istenmez.
  const secenekler = useQuery({ queryKey: anahtarlar.onRotaSecenekleri(), queryFn: () => api.get<OnRotaSecenekleriCevabi>('/proses/on-rota-secenekleri'), enabled: yazabilir });
  const [form, formYaz] = useState<{ kural: OperasyonKurali | null } | null>(null);
  const kurallar = useMemo(() => sorgu.data?.kurallar ?? [], [sorgu.data]);
  const sonrakiSira = Math.min(9999, (Math.floor(Math.max(0, ...kurallar.map((k) => k.sira)) / 10) + 1) * 10);
  return (
    <Kart baslik="Operasyon kuralları" simge="bolt"
      {...(yazabilir ? { sag: <Dugme tur="birincil" simge="plus" onClick={() => { formYaz({ kural: null }); }}>Kural ekle</Dugme> } : {})}>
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
            <Tablo etiket="Operasyon kuralları" sutunlar={sutunlar(yazabilir, (k) => { formYaz({ kural: k }); })} satirlar={kurallar} satirAnahtari={(k) => k.id}
              arac={{ csv: { ad: 'operasyon-kurallari' } }} serit={(k) => (!k.aktif || !k.operasyonTipi.aktif ? 'pasif' : null)}
              bosMesaj="Kural yok." />
          )}
      </div>
      {form !== null && <OperasyonKuraliFormu kural={form.kural} sonrakiSira={sonrakiSira} s={secenekler.data} kapat={() => { formYaz(null); }} />}
    </Kart>
  );
}
