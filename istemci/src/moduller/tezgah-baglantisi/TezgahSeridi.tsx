import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import './tezgah-seridi.css';

// 4399: Üretim Terminali'nin üretim bölümünde, Şimdi satırının altında tezgâhın canlı bilgisi. Terminalin düzeni değişmez: şerit her
// ölçüde tek satırdır; makine tezgâhla eşlenmemişse ya da tezgâhın okuması yoksa hiç çizilmez. Tezgâha hiçbir şey gönderilmez.
export const SERIT_YENILEME_MS = 5000;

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

export function TezgahSeridi({ makineKodu, isEmriId = null, iyiYaz, iyiDus, duzeltebilir = false, bekleyenAdet = 0, yerelAdet = null }: {
  makineKodu: string | null;
  // Terminalin ekranındaki iş; fark yalnız makinede süren iş buysa yazılır.
  isEmriId?: number | null;
  // Terminalin toplu sağlam girişi (izin, ilk parça kuralı ve geri al onundur); yazdıysa true.
  iyiYaz?: (adet: number) => boolean;
  // Terminalin sayım düzeltmesi (İyi −N; izin prod.fix ve geri al onundur); düştüyse true. Yetkisi olmayan "Amir düzeltir" görür.
  iyiDus?: (adet: number) => boolean;
  duzeltebilir?: boolean;
  // Terminalin bu işte sunucuya henüz ulaşmamış sayımı (kuyrukta, net); farktan düşer (Risk k1).
  bekleyenAdet?: number;
  // Terminalin bu işteki yerel sayısı (iyi + hurda); geri alınınca düşer.
  yerelAdet?: number | null;
}) {
  const q = useQuery({
    queryKey: ['tezgah-baglantisi', 'serit', makineKodu],
    queryFn: () => api.get<MakineSeridiCevabi>(`/tezgah-baglantisi/makine-seridi/${encodeURIComponent(makineKodu ?? '')}`),
    enabled: makineKodu !== null && makineKodu !== '',
    refetchInterval: SERIT_YENILEME_MS,
    retry: false,
  });
  // Kuyruk değişince (yazı gitti ya da eklendi) eski fark kullanılmaz: o andan sonra gelen okuma beklenir.
  const [kuyrukDegisti, kuyrukDegistiYaz] = useState(0);
  const { refetch } = q;
  const acik = makineKodu !== null && makineKodu !== '';
  useEffect(() => { kuyrukDegistiYaz(Date.now()); if (acik) void refetch(); }, [bekleyenAdet, refetch, acik]);
  // Basıldıktan sonra yazı ne sunucuda ne kuyrukta görünene kadar düğme gizli; yerel sayı yazı yönünde oynayıp geri dönerse (geri al,
  // ret) yeniden açılır. Süreyle açılmaz: bağlantı kopukken de aynı fark ikinci kez yazılmaz. yon: yaz +1, düş −1.
  const [yazilan, yazilanYaz] = useState<{ terminal: number | null; bekleyen: number; yerel: number | null; yon: 1 | -1; oynadi: boolean } | null>(null);
  const s = q.data;
  const kayma = yazilan === null || yazilan.yerel === null || yerelAdet === null ? null : yazilan.yon * (yerelAdet - yazilan.yerel);
  const oynadi = yazilan !== null && (yazilan.oynadi || (kayma !== null && kayma > 0));
  const geriAlindi = oynadi && kayma !== null && kayma <= 0;
  const yansidi = yazilan !== null && s !== undefined && (s.terminal !== yazilan.terminal || bekleyenAdet !== yazilan.bekleyen || geriAlindi);
  useEffect(() => {
    if (yansidi) yazilanYaz(null);
    else if (yazilan !== null && oynadi && !yazilan.oynadi) yazilanYaz({ ...yazilan, oynadi: true });
  }, [yansidi, oynadi, yazilan]);
  if (!s || !s.esli || s.durum === null) return null;
  const d = DURUM[s.durum];
  const bagSiz = s.durum === 'baglanti-yok' || s.eski;
  const fark = s.fark === null ? null : s.fark - bekleyenAdet;
  const taze = q.dataUpdatedAt >= kuyrukDegisti;
  const acikFark = !bagSiz && taze && (yazilan === null || yansidi) && fark !== null && isEmriId !== null && isEmriId === s.isEmriId;
  const yazar = iyiYaz !== undefined && acikFark && s.yazilabilir && fark > 0;
  // Terminal fazla saymış: yetkili düşer, operatör amire bırakır. Kuyrukta sayım varken düşülmez (henüz sunucuda değil).
  const fazla = iyiDus !== undefined && acikFark && s.dusulebilir && fark < 0 && bekleyenAdet === 0;
  const yazildi = (yon: 1 | -1) => yazilanYaz({ terminal: s.terminal, bekleyen: bekleyenAdet, yerel: yerelAdet, yon, oynadi: false });

  const alan = (ad: string, deger: ReactNode, sinif?: string, fark?: boolean) => (
    <span className={sinif ? `tc-tz-alan ${sinif}` : 'tc-tz-alan'} data-fark={fark ? '' : undefined}><small>{ad}</small><b>{deger}</b></span>
  );
  const tezgahAlani = alan('Tezgâh', s.tezgah ?? '—');
  const farkAlani = alan('Fark', farkMetni(fark), undefined, fark !== null && fark !== 0);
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
    const n = fark!;
    eylem = (
      <Dugme tur="birincil" simge="check" onClick={() => { if (iyiYaz(n)) yazildi(1); }}>
        {`${String(n)} iyi yaz`}
      </Dugme>
    );
  } else if (fazla) {
    const n = -fark!;
    govde = <>{tezgahAlani}<span className="tc-tz-metin" data-ton="hold"><small>Terminal</small><b>{`${String(n)} fazla`}</b></span></>;
    eylem = duzeltebilir
      ? <Dugme tur="ikincil" simge="minus" onClick={() => { if (iyiDus(n)) yazildi(-1); }}>{`${String(n)} düş`}</Dugme>
      : <span className="tc-tz-not"><Simge ad="lock" boyut="k" />Amir düzeltir</span>;
  } else if (s.alarm !== null) {
    govde = <><span className="tc-tz-metin" data-ton="stop" title={s.alarm}><small>Alarm</small><b>{s.alarm}</b></span>{tezgahAlani}{cevrimAlani}</>;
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
