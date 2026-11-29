import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';

type Revizyon = UrunRevizyonlariCevabi['revizyonlar'][number];
type RotaSatiri = UrunRevizyonlariCevabi['rotalar'][number] & { yururlukte: Revizyon | null; acik: Revizyon | null };

const REVIZYON_DURUMU: Readonly<Record<Revizyon['durum'], { ad: string; ton: RozetTonu }>> = {
  taslak: { ad: 'Taslak', ton: 'pasif' },
  onay_bekliyor: { ad: 'Onay bekliyor', ton: 'uyari' },
  onayli: { ad: 'Onaylı', ton: 'bilgi' },
  yururlukte: { ad: 'Yürürlükte', ton: 'tamam' },
  iptal: { ad: 'İptal', ton: 'pasif' },
};

const tarih = (z: string | null): string => (z === null ? '—' : new Date(z).toLocaleDateString('tr-TR'));

const SUTUNLAR: readonly Sutun<RotaSatiri>[] = [
  { anahtar: 'ad', baslik: 'Rota', hucre: (r) => <span>{r.ad}{r.standart && <> <Rozet ton="bilgi">Standart</Rozet></>}</span> },
  { anahtar: 'turler', baslik: 'Emir türleri', kartta: true, hucre: (r) => (r.emirTurleri.length === 0 ? '—' : r.emirTurleri.map((t) => EMIR_TURU_ADLARI[t]).join(', ')) },
  { anahtar: 'yururlukte', baslik: 'Yürürlükte', kirilmaz: true, hucre: (r) => (r.yururlukte === null ? '—' : `Rev ${r.yururlukte.harf} · ${tarih(r.yururlukte.yururlugeAlma)}`) },
  {
    anahtar: 'acik', baslik: 'Açık revizyon', kirilmaz: true,
    hucre: (r) => (r.acik === null ? '—' : <span>Rev {r.acik.harf} <Rozet ton={REVIZYON_DURUMU[r.acik.durum].ton}>{REVIZYON_DURUMU[r.acik.durum].ad}</Rozet></span>),
  },
];

// Sekmeyi Reçete ve Rota'yı okuyan görür (o modülün okuma işlemleri; ekran gizler, uç kendi listesiyle denetler).
export function useRotaOkur(): boolean {
  return useYetki().herhangi('sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz');
}

// Malzeme sayfasının Üretim sekmesi (3839): ürünün rotaları, yürürlükteki ve açık revizyonu; Ürün ve rotalar ekranıyla aynı uç
// (modül kat kuralı gereği ekran burada, veri rota modülünün ucundan). Düzenleme yalnız Reçete ve Rota'da; üretim emirleri sunucu ucuyla gelir.
export function UretimSekmesi({ urunId }: { urunId: number }) {
  const s = useQuery({ queryKey: ['malzemeler', 'sayfa', 'rota', urunId], queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunId)}`) });
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Rotalar alınamadı')} yenile={() => { void s.refetch(); }} />;
  const satirlar: RotaSatiri[] = s.data.rotalar.map((r) => {
    const l = s.data.revizyonlar.filter((v) => v.rotaId === r.id);
    return {
      ...r,
      yururlukte: l.find((v) => v.durum === 'yururlukte') ?? null,
      acik: l.find((v) => v.durum === 'taslak' || v.durum === 'onay_bekliyor' || v.durum === 'onayli') ?? null,
    };
  });
  return (
    <Kart baslik="Rotalar" simge="route" sag={<Link to="/recete-rota/schema">Reçete ve Rota'da aç</Link>}>
      <Tablo etiket="Rotalar" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(r) => r.id} bosMesaj="Bu ürünün rotası yok." />
    </Kart>
  );
}
