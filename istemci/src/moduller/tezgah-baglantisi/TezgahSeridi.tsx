import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import './tezgah-seridi.css';

// 4399: Üretim Terminali'nin üretim bölümünde, Şimdi satırının altında tezgâhın canlı bilgisi. Terminalin düzeni değişmez: şerit her
// ölçüde tek satırdır; makine tezgâhla eşlenmemişse ya da tezgâhın okuması yoksa hiç çizilmez. Tezgâha hiçbir şey gönderilmez.
export const SERIT_YENILEME_MS = 5000;
// "N iyi yaz" terminalin kendi sayım yoluyla yazar; sayı sunucuya ulaşana kadar düğme gizlenir ki aynı fark iki kez yazılmasın. Geri
// alınan ya da ulaşmayan yazıda düğme bu süreden sonra yeniden görünür.
export const YAZI_BEKLEME_MS = 30_000;

type Durum = NonNullable<MakineSeridiCevabi['durum']>;
const DURUM: Record<Durum, { metin: string; ton: string; simge: SimgeAdi }> = {
  calisiyor: { metin: 'Çalışıyor', ton: 'run', simge: 'play' },
  bekliyor: { metin: 'Duruyor', ton: 'hold', simge: 'pause' },
  alarm: { metin: 'Alarm', ton: 'stop', simge: 'alert' },
  'baglanti-yok': { metin: 'Bağlantı yok', ton: 'idle', simge: 'x' },
  bilinmiyor: { metin: 'Bilinmiyor', ton: 'idle', simge: 'help' },
};

export const sureMetni = (sn: number): string =>
  sn < 60 ? `${String(sn)} sn` : sn < 3600 ? `${String(Math.floor(sn / 60))} dk` : `${String(Math.floor(sn / 3600))} sa ${String(Math.floor((sn % 3600) / 60))} dk`;
export const cevrimMetni = (sn: number | null): string =>
  sn === null ? '—' : sn >= 3600 ? sureMetni(sn) : `${String(Math.floor(sn / 60))}:${String(sn % 60).padStart(2, '0')}`;
const farkMetni = (f: number | null): string => (f === null ? '—' : f > 0 ? `+${String(f)}` : f < 0 ? `−${String(-f)}` : '0');

export function TezgahSeridi({ makineKodu, isEmriId = null, iyiYaz }: {
  makineKodu: string | null;
  // Terminalin ekranındaki iş; fark yalnız makinede süren iş buysa yazılır.
  isEmriId?: number | null;
  // Terminalin toplu sağlam girişi (izin, ilk parça kuralı ve geri al onundur); yazdıysa true.
  iyiYaz?: (adet: number) => boolean;
}) {
  const q = useQuery({
    queryKey: ['tezgah-baglantisi', 'serit', makineKodu],
    queryFn: () => api.get<MakineSeridiCevabi>(`/tezgah-baglantisi/makine-seridi/${encodeURIComponent(makineKodu ?? '')}`),
    enabled: makineKodu !== null && makineKodu !== '',
    refetchInterval: SERIT_YENILEME_MS,
    retry: false,
  });
  const [yazilan, yazilanYaz] = useState<{ terminal: number | null; an: number } | null>(null);
  const s = q.data;
  if (!s || !s.esli || s.durum === null) return null;
  const d = DURUM[s.durum];
  const bagSiz = s.durum === 'baglanti-yok' || s.eski;
  const yazida = yazilan !== null && yazilan.terminal === s.terminal && Date.now() - yazilan.an < YAZI_BEKLEME_MS;
  const yazar = iyiYaz !== undefined && !bagSiz && !yazida && s.yazilabilir && s.fark !== null && s.fark > 0 && isEmriId !== null && isEmriId === s.isEmriId;

  const alan = (ad: string, deger: ReactNode, sinif?: string, fark?: boolean) => (
    <span className={sinif ? `tc-tz-alan ${sinif}` : 'tc-tz-alan'} data-fark={fark ? '' : undefined}><small>{ad}</small><b>{deger}</b></span>
  );
  const tezgahAlani = alan('Tezgâh', s.tezgah ?? '—');
  const farkAlani = alan('Fark', farkMetni(s.fark), undefined, s.fark !== null && s.fark !== 0);
  const cevrimAlani = alan('Son çevrim', cevrimMetni(s.sonCevrimSn), 'tc-tz-cevrim');
  const programAlani = alan('Program', s.program ?? '—', 'tc-tz-program');

  let govde: ReactNode;
  let eylem: ReactNode = null;
  if (bagSiz) {
    govde = (
      <span className="tc-tz-metin">
        <small>{s.okunduSn === null ? 'Okuma yok' : `Son okuma ${sureMetni(s.okunduSn)} önce`}</small>
        <b>Sayım terminalden sürer</b>
      </span>
    );
  } else if (yazar) {
    govde = <>{programAlani}{tezgahAlani}{farkAlani}</>;
    const n = s.fark!;
    eylem = (
      <Dugme tur="birincil" simge="check" onClick={() => { if (iyiYaz(n)) yazilanYaz({ terminal: s.terminal, an: Date.now() }); }}>
        {`${String(n)} iyi yaz`}
      </Dugme>
    );
  } else if (s.alarm !== null) {
    govde = <><span className="tc-tz-metin" data-ton="stop"><small>Alarm</small><b>{s.alarm}</b></span>{tezgahAlani}{cevrimAlani}</>;
  } else {
    govde = <>{programAlani}{tezgahAlani}{farkAlani}{cevrimAlani}</>;
  }

  return (
    <section className="tc-tezgah-seridi" data-durum={s.durum} data-ton={bagSiz ? 'idle' : d.ton} aria-label="Tezgâh">
      <div className="tc-tz-satir">
        <span className="tc-tz-durum">
          <i aria-hidden="true"><Simge ad={d.simge} boyut="k" /></i>
          <span><b>{d.metin}</b>{s.durumSn !== null && <small>{sureMetni(s.durumSn)}</small>}</span>
        </span>
        {govde}
        {eylem !== null && <span className="tc-tz-eylem" role="group" aria-label="Sayaç farkı">{eylem}</span>}
      </div>
    </section>
  );
}
