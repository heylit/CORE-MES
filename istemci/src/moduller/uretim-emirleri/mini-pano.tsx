import { useQuery } from '@tanstack/react-query';
import type { GunlukUretimCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { MiniPanoIzgarasi, MiniPanoKutucugu, MiniPanoSeridi } from '../../ortak/arayuz/MiniPano.tsx';
import type { MiniPano } from '../../ortak/rota/mini-pano.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from './gorunum.ts';
import { uretimOlculeri, useOzet } from './pano-kaynaklari.tsx';

// Aşama sayıları; veri yoksa null, okunuyorsa undefined.
function useAsamalar() {
  const o = useOzet();
  return o.data === undefined ? (o.isError ? null : undefined) : o.data.asamalar ?? null;
}

function UretimMiniPanosu() {
  const a = useAsamalar();
  const s = useQuery({ queryKey: ['uretim-emirleri', 'panel', 'gunluk-uretim'], queryFn: () => api.get<GunlukUretimCevabi>('/uretim-emirleri/gunluk-uretim') });
  const bugun = s.data === undefined ? (s.isError ? null : undefined) : uretimOlculeri(s.data, tesisGunu(Date.now()))[0]?.deger ?? null;
  const sayfaGorur = useOturum().data?.islemler.includes('sayfa.uretim-emirleri') ?? false;
  const liste = (cip: string) => (sayfaGorur ? `/uretim-emirleri?cip=${cip}` : undefined);
  return (
    <MiniPanoIzgarasi>
      <MiniPanoKutucugu baslik="Üretimde" simge="play" sayi={a && a.uretimde + a.duraklatilmis} altMetin="başlamış, bitmemiş emir" yol={liste('basladi')} />
      <MiniPanoKutucugu baslik="Duran" simge="pause" sayi={a && a.duraklatilmis} altMetin="duraklatılmış ya da durmuş" ton="dikkat" yol={liste('duran')} />
      <MiniPanoKutucugu baslik="Planlı" simge="flag" sayi={a && a.planda} altMetin="başlamayı bekliyor" yol={liste('planli')} />
      <MiniPanoKutucugu baslik="Bugün biten" simge="check" sayi={bugun} altMetin="sağlam parça" />
      <MiniPanoKutucugu baslik="Bu hafta biten" simge="calendar" sayi={a && a.buHaftaBiten} altMetin="üretim emri" />
    </MiniPanoIzgarasi>
  );
}

function UretimSeridi() {
  const a = useAsamalar();
  return <MiniPanoSeridi sayi={a && a.uretimde + a.duraklatilmis} birim="üretimde" />;
}

export const miniPanolar: readonly MiniPano[] = [{
  anahtar: 'uretim', sira: 300, baslik: 'Üretim', simge: 'gauge',
  islem: ADIMLI_OKUMA_ISLEMLERI[0], veya: ADIMLI_OKUMA_ISLEMLERI,
  masaustu: 'evet', ekran: UretimMiniPanosu, serit: UretimSeridi,
}];
