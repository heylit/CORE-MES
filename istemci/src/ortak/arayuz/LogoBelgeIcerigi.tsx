import { useQuery } from '@tanstack/react-query';
import type { LogoBelgeIcerigi as Icerik, LogoBelgeIcerigiCevabi, LogoBelgeIcerikTuru } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { api, hataIletisi } from '../veri/api.ts';
import { Dugme } from './Dugme.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { Rozet } from './Rozet.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';
import { DOVIZ, tarihMetni, tutarMetni } from './LogoBelgeAramasi.tsx';
import './logo-rozeti.css';

// 4172-6 (madde 1 B): "İçeriği gör" pencerenin içinde belgenin ayrıntısına geçer; "Sonuçlara dön" listeyi aramayı tekrarlamadan geri getirir.
// Yalnız okur. Tutarlar sunucudan yalnız fiyat yetkisi olana gelir; gelmeyen tutar satırı ve sütunu çizilmez.
type Satir = Icerik['satirlar'][number];
// 4667: talep satırının Logo türü; malzeme (0) ve türü okunmamış satır rozetsiz, hizmet "Hizmet", başkası tür numarasıyla (kodu boş gelir).
function SatirTuruRozeti({ tur }: { tur: number | null | undefined }) {
  if (tur === 4) return <Rozet ton="bilgi">Hizmet</Rozet>;
  if (tur == null || tur === 0) return null;
  return <Rozet ton="pasif">{`Tür ${String(tur)}`}</Rozet>;
}

export function LogoBelgeIcerigi({ tur, logoKayitNo, don }: { tur: LogoBelgeIcerikTuru; logoKayitNo: number; don: () => void }) {
  const sonuc = useQuery({
    queryKey: ['logo', 'belge-icerigi', tur, logoKayitNo],
    queryFn: () => api.get<LogoBelgeIcerigiCevabi>(`/logo/belge-icerigi/${tur}/${String(logoKayitNo)}`),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const b = sonuc.data?.belge ?? null;
  const fiyat = sonuc.data?.fiyatGorunur === true;
  // Logo TRCURR 0 yerel paradır (TL).
  const doviz = b?.dovizTuru === 0 ? null : (b?.dovizTuru ?? null);
  const tutar = (t: string | null) => (t === null ? '—' : tutarMetni(t, doviz));
  const karsilananAdi = tur === 'talep' ? 'Karşılanan' : 'Sevk edilen';
  const karsilananVar = b?.satirlar.some((x) => x.karsilanan !== null) === true;
  const sutunlar: Sutun<Satir>[] = [
    {
      anahtar: 'kod', baslik: 'Malzeme / hizmet',
      hucre: (x) => (
        <span className="tc-logo-ara-no">
          <span className="mono">{x.kod ?? '—'}</span>
          <SatirTuruRozeti tur={x.satirTuru} />
          {x.ad !== null && <span className="tc-logo-rozet-neden">{x.ad}</span>}
        </span>
      ),
    },
    { anahtar: 'miktar', baslik: 'Miktar', mono: true, kirilmaz: true, hucre: (x) => `${x.miktar}${x.birim !== null ? ` ${x.birim}` : ''}` },
    ...(karsilananVar ? [{ anahtar: 'karsilanan', baslik: karsilananAdi, mono: true, kirilmaz: true, hucre: (x: Satir) => x.karsilanan ?? '—' }] : []),
    ...(fiyat ? [
      { anahtar: 'fiyat', baslik: 'Birim fiyat', mono: true, kirilmaz: true, hucre: (x: Satir) => tutar(x.fiyat) },
      { anahtar: 'tutar', baslik: 'Tutar', mono: true, kirilmaz: true, hucre: (x: Satir) => tutar(x.tutar) },
    ] : []),
    ...(b?.satirlar.some((x) => x.siparisNo !== null) === true ? [{ anahtar: 'siparis', baslik: 'Sipariş', mono: true, kirilmaz: true, hucre: (x: Satir) => x.siparisNo ?? '—' }] : []),
  ];
  const bilgi: [string, string][] = b === null ? [] : [
    ['Tarih', tarihMetni(b.tarih)],
    ...(b.belgeNo !== null ? [['Belge no', b.belgeNo] as [string, string]] : []),
    ...(b.cariKodu !== null || b.cariAdi !== null ? [['Cari', [b.cariKodu, b.cariAdi].filter((p) => p !== null).join(' · ')] as [string, string]] : []),
    ...(b.projeKodu !== null ? [['Proje', b.projeKodu] as [string, string]] : []),
    ...(b.odemePlani !== null ? [['Ödeme planı', b.odemePlani] as [string, string]] : []),
    ...(doviz !== null ? [['Döviz', `${DOVIZ[doviz] ?? `döviz ${String(doviz)}`}${b.kur !== null ? ` · kur ${b.kur}` : ''}`] as [string, string]] : []),
  ];
  const toplamlar: [string, string | null][] = b === null || !fiyat ? [] : [['Brüt', b.brut], ['İskonto', b.iskonto], ['KDV', b.kdv], ['Net', b.net]];

  return (
    <section className="tc-logo-icerik" aria-label="Logo belge içeriği">
      <div className="tc-logo-icerik-ust">
        <Dugme simge="back" onClick={don}>Sonuçlara dön</Dugme>
        {b !== null && (
          <span className="tc-logo-icerik-baslik">
            <span className="mono">{b.no ?? `#${String(b.logoKayitNo)}`}</span>
            {b.iptal ? <Rozet ton="pasif">İptal</Rozet> : <Rozet ton="bilgi">Açık</Rozet>}
          </span>
        )}
      </div>
      {sonuc.isPending && <DurumKutusu durum="yukleniyor" mesaj="Logo'dan okunuyor…" />}
      {sonuc.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sonuc.error, 'Belge Logo\'dan okunamadı.')} yenile={() => { void sonuc.refetch(); }} />}
      {sonuc.data && sonuc.data.durum !== 'tamam' && <p className="tc-logo-ara-ileti" role="alert">{sonuc.data.ileti}</p>}
      {b !== null && (
        <>
          <dl className="tc-logo-icerik-bilgi">
            {bilgi.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}
          </dl>
          <Tablo etiket="Belge satırları" sutunlar={sutunlar} satirlar={b.satirlar} satirAnahtari={(x) => x.logoKayitNo} bosMesaj="Belgede satır yok." />
          {toplamlar.length > 0 && (
            <dl className="tc-logo-icerik-toplam">
              {toplamlar.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd className="mono">{tutar(deger)}</dd></div>)}
            </dl>
          )}
        </>
      )}
    </section>
  );
}
