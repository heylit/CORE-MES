import { useQuery } from '@tanstack/react-query';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { RevizyonOzetiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { YatayCubukKarti, sayi as grafikSayi } from '../../ortak/arayuz/grafik/grafikler.tsx';
import type { KategoriSatiri } from '../../ortak/arayuz/grafik/grafikler.tsx';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynakları (kart 1585, 4594 D2 planlama). Pano kartlarıyla aynı uçlar ve sorgu anahtarları: canlı plan ve revizyon özeti tek istek.
export const useCanliPlan = () => useQuery({ queryKey: ['rotalar', 'plan', 'canli'], queryFn: () => api.get<PlanCevabi>('/plan') });
const useRevizyonOzeti = () => useQuery({ queryKey: [...anahtarlar.liste, 'ozet'], queryFn: () => api.get<RevizyonOzetiCevabi>('/rota/revizyon-ozeti') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');
export const PLAN_YOLU = '/recete-rota/plan';
const DOLULUK_GUNU = 7;

// Önümüzdeki yedi günde (bugün dahil) istasyonun dolu dakikasının çalışma dakikasına oranı; çalışma zamanı olmayan istasyon yazılmaz.
export function haftalikDoluluk(yuk: PlanCevabi['istasyonYuku'], gun = DOLULUK_GUNU): KategoriSatiri[] {
  const topla = (l: readonly number[]) => l.slice(0, gun).reduce((t, x) => t + x, 0);
  return yuk.flatMap((i) => {
    const kapasite = topla(i.kapasite);
    return kapasite > 0 ? [{ etiket: i.kod, deger: Math.round((topla(i.dolu) / kapasite) * 100) }] : [];
  });
}

export function planKalemleri(p: PlanCevabi): IsKalemi[] {
  const kalemler: IsKalemi[] = [];
  const geciken = p.gostergeler.geciken;
  if (geciken > 0) {
    kalemler.push({
      anahtar: 'geciken', baslik: `${sayi(geciken)} emir planda teslimden sonra bitiyor`, ayrinti: 'Planlanan bitiş teslim gününü aşıyor',
      aciliyet: 'gecikmis', sonTarih: null, yol: PLAN_YOLU, eylem: 'Plana bak', neden: 'Öncelik ya da kapasite değişmezse teslim kaçar.', adet: geciken,
    });
  }
  const girmeyen = p.emirler.filter((e) => e.engelli).length;
  if (girmeyen > 0) {
    kalemler.push({
      anahtar: 'girmeyen', baslik: `${sayi(girmeyen)} emir plana yerleşemedi`, ayrinti: 'Rotası, istasyonu ya da takvimi eksik',
      aciliyet: 'bugun', sonTarih: null, yol: PLAN_YOLU, eylem: 'Plana bak', neden: 'Yerleşmeyen emrin bitişi bilinmez.', adet: girmeyen,
    });
  }
  return kalemler;
}

export function onayKalemi(o: RevizyonOzetiCevabi): IsKalemi[] {
  if (o.onayBekleyen === 0) return [];
  return [{
    anahtar: 'onay', baslik: `${sayi(o.onayBekleyen)} rota onayınızı bekliyor`, ayrinti: 'Onaylanınca yürürlüğe alınabilir',
    aciliyet: 'bekliyor', sonTarih: null, yol: '/recete-rota/schema', eylem: 'Onayla', neden: 'Onaysız rota emre geçmez.', adet: o.onayBekleyen,
  }];
}

export function revizyonKalemi(o: RevizyonOzetiCevabi): IsKalemi[] {
  if (o.acikRevizyon === 0) return [];
  return [{
    anahtar: 'revizyon', baslik: `${sayi(o.acikRevizyon)} rota revizyonu açık`, ayrinti: 'Taslakta ya da onay bekliyor',
    aciliyet: 'hafta', sonTarih: null, yol: '/recete-rota/schema', eylem: 'Aç', neden: null, adet: o.acikRevizyon,
  }];
}

// Halka: yedi günün toplam dolu dakikası / toplam çalışma dakikası; çalışma zamanı yoksa değer bilinmez (null).
// Dağılım verilmez: dağılımlı ölçü halka olmaz; istasyon başına doluluk grafik kaynağındadır.
export function dolulukOlcusu(p: PlanCevabi, gun = DOLULUK_GUNU): GidisatOlcusu[] {
  const topla = (l: readonly number[]) => l.slice(0, gun).reduce((t, x) => t + x, 0);
  const kapasite = p.istasyonYuku.reduce((t, i) => t + topla(i.kapasite), 0);
  const dolu = p.istasyonYuku.reduce((t, i) => t + topla(i.dolu), 0);
  return [{
    anahtar: 'haftalik-doluluk', ad: 'Bu hafta istasyon doluluğu', deger: kapasite > 0 ? Math.round((dolu / kapasite) * 100) : null, birim: '%',
    kiyas: null, plan: null, seri: [], dagilim: [],
  }];
}

function PlanIsleri() {
  const p = useCanliPlan();
  useKaynakBildir(p.isError ? null : p.data === undefined ? undefined : planKalemleri(p.data));
  return null;
}
function RotaOnayi() {
  const o = useRevizyonOzeti();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : onayKalemi(o.data));
  return null;
}
function RotaRevizyonu() {
  const o = useRevizyonOzeti();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : revizyonKalemi(o.data));
  return null;
}
function Doluluk() {
  const p = useCanliPlan();
  useKaynakBildir(p.isError ? null : p.data === undefined ? undefined : dolulukOlcusu(p.data));
  return null;
}

function DolulukGrafigi() {
  const p = useCanliPlan();
  const satirlar = p.data === undefined ? [] : haftalikDoluluk(p.data.istasyonYuku).map((s) => ({ ...s, yol: PLAN_YOLU }));
  return (
    <YatayCubukKarti baslik="Bu hafta istasyon doluluğu" alt="Önümüzdeki 7 gün, canlı plan; 100 üstü kapasiteyi aşar" simge="chart"
      hata={p.isError} yuklendi={p.data !== undefined} satirlar={satirlar} bicim={(n) => `%${grafikSayi(n, 0)}`} />
  );
}

export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'plan-is', tur: 'is', baslik: 'Plan', simge: 'clock', sira: 180, islem: 'plan.oku', veya: ['plan.yaz'], yolunda: 'Planda geciken ya da yerleşmeyen emir yok', seyrek: true, masaustu: 'evet', kaynak: PlanIsleri },
  { anahtar: 'rota-onay-is', tur: 'is', baslik: 'Rota onayı', simge: 'check', sira: 215, islem: 'rota.onayla', yolunda: 'Onay bekleyen rota yok', masaustu: 'evet', kaynak: RotaOnayi },
  { anahtar: 'rota-revizyon-is', tur: 'is', baslik: 'Rota', simge: 'tool', sira: 220, islem: 'rota.revizyon-yaz', veya: ['rota.onaya-gonder'], masaustu: 'evet', kaynak: RotaRevizyonu },
  { anahtar: 'plan-doluluk-olcu', tur: 'gidisat', baslik: 'Doluluk', simge: 'chart', sira: 150, islem: 'plan.oku', veya: ['plan.yaz'], seyrek: true, widget: { ad: 'Hafta doluluğu', yol: '/plan' }, masaustu: 'evet', kaynak: Doluluk },
  { anahtar: 'plan-doluluk-grafik', tur: 'grafik', baslik: 'İstasyon doluluğu', simge: 'chart', sira: 150, bolum: 'uretim', anaSayfada: true, islem: 'plan.oku', veya: ['plan.yaz'], seyrek: true, kaynak: DolulukGrafigi },
];
