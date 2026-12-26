import { TESIS_SAAT_DILIMI } from '#paylasilan/tesis-zamani.ts';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { EmirNo } from '../ortak/emir-no.ts';
import { AKIS_SINIRI, farkYaz, tarihSaatYaz, type AkisSatiri } from './bitis-gecmisi.ts';

export const zamanYaz = (ms: number): string => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TESIS_SAAT_DILIMI });

// İş emirlerinin plandaki bitişi hangi değişiklikle, ne kadar kaydı; en yeni üstte.
export function BitisGecmisi({ satirlar: l, taban, emirNo }: { satirlar: readonly AkisSatiri[]; taban: number; emirNo: EmirNo }) {
  const sutunlar: Sutun<AkisSatiri>[] = [
    { anahtar: 'zaman', baslik: 'Zaman', mono: true, hucre: (x) => zamanYaz(x.kayit.t) },
    { anahtar: 'siparis', baslik: 'İş emri', hucre: (x) => <b className="mono">{emirNo(x.id)}</b> },
    { anahtar: 'degisiklik', baslik: 'Değişiklik', hucre: (x) => x.ad },
    { anahtar: 'bitis', baslik: 'Yeni bitiş', mono: true, hucre: (x) => tarihSaatYaz(taban, x.kayit.C) },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', hucre: (x) => farkYaz(x.fark) },
    { anahtar: 'kaynak', baslik: 'Kaynak', hucre: (x) => <>{x.kayit.kaynak}{x.kayit.kim ? `, ${x.kayit.kim}` : ''}</> },
  ];
  return (
    <>
      <Tablo etiket="Bitiş günleri nasıl değişti" sutunlar={sutunlar} satirlar={l.slice(0, AKIS_SINIRI)} satirAnahtari={(x) => `${x.id}-${String(x.sira)}`}
        bosMesaj="Henüz plan değişikliği yok. Plan her çözüldüğünde ya da değiştiğinde iş emrinin bitişi kaydedilir." />
      {l.length > AKIS_SINIRI && <p className="tc-yp-soluk">{`Son ${String(AKIS_SINIRI)} değişiklik gösteriliyor (toplam ${String(l.length)}).`}</p>}
    </>
  );
}
