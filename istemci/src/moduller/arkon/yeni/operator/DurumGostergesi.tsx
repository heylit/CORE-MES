import { Simge, type MakineDurumu } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { GecenSure } from './DurumSuresi.tsx';
import type { Is } from './tipler.ts';

// 3126: terminalin durumu bir bakışta. Renk, simge ve kelime birlikte; hiçbiri tek başına değil.
export interface DurumOzeti { durum: MakineDurumu; simge: SimgeAdi; kelime: string; neden: string | null; adim: string | null; adimKisa: string | null }

export function durumOzeti(o: Is, bekletme: string | null, durusNedeni: string | null): DurumOzeti {
  const adim = o.empty ? null : o.op || null;
  const adimKisa = adim ? adim.split(' · ')[0] ?? adim : null;
  if (o.empty) return { durum: 'sirada', simge: 'box', kelime: 'İş yok', neden: 'İşler’den seç', adim, adimKisa };
  if (bekletme && o.state !== 'running') return { durum: 'durakli', simge: 'clock', kelime: 'Beklemede', neden: bekletme, adim, adimKisa };
  switch (o.state) {
    case 'running': return { durum: 'calisiyor', simge: 'play', kelime: 'Çalışıyor', neden: null, adim, adimKisa };
    case 'paused': return { durum: 'ayar', simge: 'pause', kelime: 'Duraklatıldı', neden: null, adim, adimKisa };
    case 'stopped': return { durum: 'durdu', simge: 'stop', kelime: 'Duruş', neden: durusNedeni ?? 'neden girilmedi', adim, adimKisa };
    case 'setup': if (o.hazirlikDurdu) return { durum: 'durdu', simge: 'stop', kelime: 'Hazırlık durdu', neden: durusNedeni ?? 'neden girilmedi', adim, adimKisa };
      return { durum: 'bitti', simge: 'wrench', kelime: 'Hazırlık', neden: null, adim, adimKisa };
    case 'done': return { durum: 'calisiyor', simge: 'check', kelime: 'Tamamlandı', neden: null, adim, adimKisa };
    case 'queued': return { durum: 'sirada', simge: 'clock', kelime: 'Başlamadı', neden: 'sırada', adim, adimKisa };
  }
}

// Durum, süre ve uyarı tek satırda; rotada bu adımın kartında ve başlığında çizilir.
// sureYoksaYazma: süre bilinmezken tire yazılmaz (İş ayrıntısı formu, 4240 D2); şerit ve kart tireyi korur.
export function AnlikDurum({ oz, since, uyari, sureYoksaYazma = false }: { oz: DurumOzeti; since: number | null; uyari: boolean; sureYoksaYazma?: boolean }) {
  return (
    <span className="tc-ay1-kd" data-durum={oz.durum}>
      <Simge ad={oz.simge} boyut="k" /><b>{oz.kelime}</b>{oz.kelime === 'İş yok' || (sureYoksaYazma && since === null) ? null : <GecenSure since={since} />}
      {uyari ? <em className="tc-ay1-ds-unlem" title="Uyarı var"><Simge ad="alert" boyut="k" /></em> : null}
    </span>
  );
}
