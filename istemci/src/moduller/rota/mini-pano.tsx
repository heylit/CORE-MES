import { useQuery } from '@tanstack/react-query';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import type { OzetCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { MiniPanoIzgarasi, MiniPanoKutucugu, MiniPanoSeridi } from '../../ortak/arayuz/MiniPano.tsx';
import type { MiniPano } from '../../ortak/rota/mini-pano.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useCanliPlan } from './pano-kaynaklari.tsx';

export { akislar } from './akis.tsx';

function PlanlamaMiniPanosu() {
  const p = useCanliPlan();
  const islemler = useOturum().data?.islemler ?? [];
  const emirOkur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  // Ana sayfadaki emir kartlarıyla aynı anahtar: tek istek.
  const o = useQuery({ queryKey: ['uretim-emirleri', 'ozet'], queryFn: () => api.get<OzetCevabi>('/uretim-emirleri/ozet'), enabled: emirOkur });
  const plan = p.data ?? (p.isError ? null : undefined);
  const ozet = o.data ?? (o.isError ? null : undefined);
  // Plan geride değilken sunucu bu sayıyı vermez; sıfır uydurmamak için kutucuk da çizilmez.
  const baslamayan = plan?.geride?.baslamayan;
  return (
    <MiniPanoIzgarasi>
      <MiniPanoKutucugu baslik="Geciken emir" simge="clock" sayi={plan && plan.gostergeler.geciken} altMetin="planda teslimden sonra bitiyor" ton="dikkat" />
      <MiniPanoKutucugu baslik="Yerleşemeyen emir" simge="alert" sayi={plan && plan.emirler.filter((e) => e.engelli).length} altMetin="rotası, istasyonu ya da takvimi eksik" ton="uyari" />
      {emirOkur && (
        <MiniPanoKutucugu baslik="Plana alınacak" simge="flag" sayi={ozet && ozet.planlanacak} altMetin="taslak emir" ton="uyari"
          yol={islemler.includes('sayfa.uretim-emirleri') ? '/uretim-emirleri?cip=taslak' : undefined} />
      )}
      {baslamayan !== undefined && <MiniPanoKutucugu baslik="Başlamayan iş" simge="play" sayi={baslamayan} altMetin="planlanan başlangıcı geçti" ton="dikkat" />}
    </MiniPanoIzgarasi>
  );
}

function PlanlamaSeridi() {
  const p = useCanliPlan();
  return <MiniPanoSeridi sayi={p.data?.gostergeler.geciken ?? (p.isError ? null : undefined)} birim="geciken" ton="dikkat" />;
}

export const miniPanolar: readonly MiniPano[] = [{
  anahtar: 'planlama', sira: 200, baslik: 'Planlama', simge: 'gantt',
  islem: 'plan.oku', veya: ['plan.yaz'], seyrek: true,
  masaustu: 'evet', ekran: PlanlamaMiniPanosu, serit: PlanlamaSeridi,
}];
