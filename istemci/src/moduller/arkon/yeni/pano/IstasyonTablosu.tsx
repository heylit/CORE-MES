import { yuzdeMetni } from '../../../../../../arkon/web/src/data/yuzde.ts';
import { Rozet, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { durusNedeni } from '../cekirdek/ayarlar.ts';
import { dakika, dakikaMetni, saat, sayi } from '../cekirdek/bicim.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { useArkon } from '../veri/baglam.ts';
import { karoSinifi, type KaroSinifi, type PanoKarosu } from './kurallar.ts';

// 3885 B: panonun istasyon tablosu. Her istasyon bir satır, iş merkezine göre gruplu; Hazırlık tablosuyla aynı veri ızgarası
// (sütun genişliği, sırası, sabitleme, başlık menüsü). Durum rozetle ve yazıyla; renk tek başına anlam taşımaz.
const IZGARA = 'arkon-pano-istasyonlar';
const ekipAdi = (k: string): string => CAGRI_EKIPLERI.find((x) => x.k === k)?.l ?? k;
const TON: Readonly<Record<KaroSinifi, RozetTonu>> = { calisiyor: 'tamam', plansiz: 'hata', planli: 'bilgi', diger: 'pasif' };

// İş ilerlemesi: iyi, hurda ve kalan aynı çubukta. Hedef yoksa çubuk boş kalır.
export function IlerlemeCubugu({ iyi, hurda, hedef }: { iyi: number; hurda: number; hedef: number }) {
  if (!hedef) return <svg className="tc-ay3-karo-cubuk" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" />;
  const iyiPay = Math.min(100, (iyi / hedef) * 100);
  const hurdaPay = Math.min(100 - iyiPay, (hurda / hedef) * 100);
  return (
    <svg className="tc-ay3-karo-cubuk" viewBox="0 0 100 8" preserveAspectRatio="none" role="img"
      aria-label={`İlerleme: ${sayi(iyi)} iyi, ${sayi(hurda)} hurda, hedef ${sayi(hedef)}`}>
      <rect data-renk="run" x="0" y="0" width={iyiPay} height="8" />
      <rect data-renk="stop" x={iyiPay} y="0" width={hurdaPay} height="8" />
    </svg>
  );
}

export function IstasyonTablosu({ karolar, simdi }: { karolar: readonly PanoKarosu[]; simdi: number }) {
  const { ayarlar } = useArkon();
  const neden = (k: PanoKarosu): string | null => (k.state === 'stopped' && karoSinifi(k) === 'plansiz'
    ? (k.last?.reason ? durusNedeni(ayarlar, k.last.reason)?.l ?? k.last.reason : 'Neden girilmedi') : null);
  const sutunlar: Sutun<PanoKarosu>[] = [
    {
      anahtar: 'istasyon', baslik: 'İstasyon', sabit: 'sol', kirilmaz: true, csv: (k) => `${k.s.id} ${k.s.name}`,
      hucre: (k) => <span className="tc-ay3-ist"><b className="mono">{k.s.id}</b><small title={k.s.name}>{k.s.name}</small></span>,
    },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, csv: (k) => k.look.etiket, hucre: (k) => <Rozet ton={TON[karoSinifi(k)]}>{k.look.etiket}</Rozet> },
    { anahtar: 'sure', baslik: 'Süre', kirilmaz: true, hizala: 'sag', csv: (k) => (k.since ? dakikaMetni(simdi - k.since) : ''), hucre: (k) => (k.since ? dakikaMetni(simdi - k.since) : '—') },
    {
      anahtar: 'is', baslik: 'İş ya da duruş nedeni', kes: true,
      csv: (k) => neden(k) ?? (k.pkg ? `${k.pkg.no} ${k.pkg.part}` : ''),
      hucre: (k) => {
        const n = neden(k);
        if (n !== null) return <span className={n === 'Neden girilmedi' ? 'tc-ay3-uyari' : undefined}>Duruş: {n}</span>;
        if (k.dn) return <span>Planlı duruş → {saat(k.dn.e)}</span>;
        return k.pkg ? <span>{k.pkg.no} · {k.pkg.part}</span> : <span className="tc-ay3-not">İş yok</span>;
      },
    },
    {
      anahtar: 'uretim', baslik: 'Üretim', kirilmaz: true, csv: (k) => `${String(k.res?.good ?? 0)}/${String(k.pkg?.target ?? '')}`,
      hucre: (k) => (
        <span className="tc-ay3-uretim">
          <IlerlemeCubugu iyi={k.res?.good ?? 0} hurda={k.res?.scrap ?? 0} hedef={k.pkg?.target ?? 0} />
          <span>{sayi(k.res?.good ?? 0)}/{k.pkg?.target ? sayi(k.pkg.target) : '—'}</span>
        </span>
      ),
    },
    { anahtar: 'oee', baslik: 'OEE', kirilmaz: true, hizala: 'sag', csv: (k) => yuzdeMetni(k.c.oee), hucre: (k) => (k.tanimsiz ? <span title="Aktif vardiya tanımlı değil">—</span> : yuzdeMetni(k.c.oee)) },
    { anahtar: 'hurda', baslik: 'Hurda', kirilmaz: true, hizala: 'sag', csv: (k) => k.c.scrap, hucre: (k) => <span className={k.c.scrap ? 'tc-ay3-gec' : undefined}>{k.c.scrap}</span> },
    {
      anahtar: 'cagri', baslik: 'Çağrı ve arıza', kes: true,
      csv: (k) => [...k.calls.map((x) => ekipAdi(x.team)), ...k.mts.map((m) => m.title)].join(', '),
      hucre: (k) => (k.calls.length || k.mts.length ? (
        <span className="tc-ay3-cagrilar">
          {k.calls.map((x) => (
            <span key={x.id} className="tc-ay3-bayrak" data-renk={x.esc ? 'stop' : x.ack ? 'done' : 'hazard'}>
              <Simge ad="bell" boyut="k" />{ekipAdi(x.team)} · {x.esc ? 'yükseltildi' : x.ack ? 'üstlenildi' : 'bekliyor'} · {dakika(simdi - (x.open ?? simdi))} dk
            </span>
          ))}
          {k.mts.length > 0 && <span className="tc-ay3-bayrak" data-renk="stop"><Simge ad="wrench" boyut="k" />Arıza · {k.mts[0]?.title ?? ''}</span>}
        </span>
      ) : <span className="tc-ay3-not">—</span>),
    },
    {
      anahtar: 'sonraki', baslik: 'Planlı duruş', kirilmaz: true, csv: (k) => (k.nx ? saat(k.nx.s) : ''),
      hucre: (k) => (k.nx && !k.dn ? <span>{saat(k.nx.s)}</span> : <span className="tc-ay3-not">—</span>),
    },
  ];
  return (
    <Tablo
      etiket="İstasyonlar"
      kip="kaydir"
      sutunlar={sutunlar}
      satirlar={karolar}
      satirAnahtari={(k) => k.s.id}
      grup={{ yol: (k) => [k.s.wcName || 'İş merkezi yok'], baslik: (yol) => yol[0], sayi: (yol) => karolar.filter((k) => (k.s.wcName || 'İş merkezi yok') === yol[0]).length }}
      serit={(k) => TON[karoSinifi(k)]}
      izgara={{ anahtar: IZGARA }}
      bosMesaj="İstasyon yok."
    />
  );
}
