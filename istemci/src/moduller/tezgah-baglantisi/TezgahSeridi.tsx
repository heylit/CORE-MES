import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import './tezgah-seridi.css';

// 4399: Üretim Terminali'nin üretim bölümünde, Şimdi satırının altında tezgâhın canlı bilgisi. Terminalin düzeni değişmez: şerit her
// ölçüde tek satırdır; makine tezgâhla eşlenmemişse, tezgâhın okuması hiç yoksa ya da kesikken uyarısı kapalıysa çizilmez. Tezgâha hiçbir şey gönderilmez.
export const SERIT_YENILEME_MS = 5000;

type Durum = NonNullable<MakineSeridiCevabi['durum']>;
export type SmartesEmirsiz = NonNullable<MakineSeridiCevabi['smartesEmirsiz']>;
export type SmartesBaska = NonNullable<MakineSeridiCevabi['smartesBaska']>;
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

// 4398: tezgâh eşikten uzun durunca terminal duruş nedenini sorar. sorulur: terminalde iş çalışıyor (ya da nedensiz durmuş) ve iş
// SmartES'ten üretilmiyor. onayla terminalin bugünkü duruş yoludur (kişiyle, emre yansır); yazdıysa true. degistir neden penceresidir.
export interface DurusSorusu {
  sorulur: boolean;
  oneri: (alarmli: boolean) => { kod: string; ad: string } | null;
  onayla: (kod: string, ad: string) => boolean;
  degistir: () => void;
  // D2: terminal durmuşken tezgâh yeniden çalışıyorsa önerilen sürdürme (terminalin Yeniden Başlat yolu; kendiliğinden sürdürülmez:
  // kişisiz yazma olurdu). Terminal durmamışsa ya da iş SmartES'tense verilmez.
  surdur?: () => void;
  // D2: soru DURUS_CAGRI_SN boyunca cevapsız kalırsa duruş başına bir kez amir çağrısı (tekrarı ve açık çağrıyı terminal eler).
  cagir?: (anahtar: string, dk: number) => void;
}

// Tezgâh bu kadar süredir duruyor ve neden girilmediyse amir çağrılır (KURGU D2, rapor "15 dk").
export const DURUS_CAGRI_SN = 15 * 60;
// Sürdür önerisi tezgâh bu kadar süredir çalışıyorsa çıkar: kısa ısınma ya da tek çevrim denemesi terminali sürdürtmez.
export const SURDUR_ESIGI_SN = 30;

export function TezgahSeridi({ makineKodu, isEmriId = null, iyiYaz, iyiDus, duzeltebilir = false, bekleyenAdet = 0, yerelAdet = null, durusSorusu, emirsizBildir, baskaBildir }: {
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
  durusSorusu?: DurusSorusu;
  // 4623 B4b: makinede SmartES'te çalışan ama CORE'da emri olmayan iş; terminal bildirimlerinde gösterir (şerit tek satır kalır).
  emirsizBildir?: (e: SmartesEmirsiz | null) => void;
  // 4851: terminal işi çalışırken SmartES'in gösterdiği başka iş; aynı yoldan bildirilir.
  baskaBildir?: (e: SmartesBaska | null) => void;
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
  // Soru görünürken eşik geçerse amir çağrılır; anahtar tezgâh (cihaz adı) + duruş başı: her okumada aynı, yenileme tekrar etmez.
  const ds = s?.esli && s.durus && s.durum !== 'baglanti-yok' && !s.eski && durusSorusu?.sorulur && isEmriId !== null && isEmriId === s.isEmriId
    && s.durus.sn >= DURUS_CAGRI_SN ? s.durus : null;
  const cagriAnahtari = ds === null ? null : `${s?.cihazAdi ?? ''}|${ds.basladi}`;
  const cagriDk = ds === null ? 0 : Math.floor(ds.sn / 60);
  const cagir = durusSorusu?.cagir;
  useEffect(() => { if (cagriAnahtari !== null && cagir) cagir(cagriAnahtari, cagriDk); }, [cagriAnahtari, cagir, cagriDk]);
  const emirsiz = s?.smartesEmirsiz ?? null;
  const emirsizAnahtari = emirsiz === null ? null : `${emirsiz.isEmriNo}|${emirsiz.baslangic ?? ''}`;
  // Yalnız iş değişince bildirilir: her 5 sn okumada yeni nesne gelir, anahtar aynı kalır.
  useEffect(() => { emirsizBildir?.(emirsiz); }, [emirsizAnahtari, emirsizBildir]);
  useEffect(() => () => { emirsizBildir?.(null); }, [emirsizBildir]);
  const baska = s?.smartesBaska ?? null;
  const baskaAnahtari = baska === null ? null : `${baska.isEmriNo}|${baska.emirNo ?? ''}|${baska.opNo ?? ''}`;
  useEffect(() => { baskaBildir?.(baska); }, [baskaAnahtari, baskaBildir]);
  useEffect(() => () => { baskaBildir?.(null); }, [baskaBildir]);
  if (!s || !s.esli || s.durum === null) return null;
  const d = DURUM[s.durum];
  // Okuma eski ya da bağlantı yoksa tezgâhın son durumu bugünü anlatmaz: durum ve süresi yazılmaz, yalnız son okumanın zamanı.
  const bagSiz = s.durum === 'baglanti-yok' || s.eski;
  // Kesik okuma operatörün işini değiştirmez; yalnız ayarı açıksa yazılır (yönetici kesintiyi Tezgâh bağlantısı ekranında görür).
  if (bagSiz && s.okumaUyarisi !== true) return null;
  const fark = s.fark === null ? null : s.fark - bekleyenAdet;
  const taze = q.dataUpdatedAt >= kuyrukDegisti;
  const acikFark = !bagSiz && taze && (yazilan === null || yansidi) && fark !== null && isEmriId !== null && isEmriId === s.isEmriId;
  const yazar = iyiYaz !== undefined && acikFark && s.yazilabilir && fark > 0;
  // Terminal fazla saymış: yetkili düşer, operatör amire bırakır. Kuyrukta sayım varken düşülmez (henüz sunucuda değil).
  const fazla = iyiDus !== undefined && acikFark && s.dusulebilir && fark < 0 && bekleyenAdet === 0;
  // Soru terminalin hâliyle kalkar: Onayla terminali durdurur (sorulur false), Geri al yeniden sordurur.
  const durus = durusSorusu !== undefined && durusSorusu.sorulur && !bagSiz && s.durus !== null && isEmriId !== null && isEmriId === s.isEmriId
    ? { ...s.durus, oneri: durusSorusu.oneri(s.durus.alarmli), soru: durusSorusu }
    : null;
  const surdur = durusSorusu?.surdur !== undefined && !bagSiz && s.durum === 'calisiyor' && s.durumSn !== null && s.durumSn >= SURDUR_ESIGI_SN
    && isEmriId !== null && isEmriId === s.isEmriId ? durusSorusu.surdur : null;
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
  } else if (durus !== null) {
    const { oneri, soru } = durus;
    govde = (
      <span className="tc-tz-metin" data-ton="hold">
        <small>{`Duruş ${sureMetni(durus.sn)} · Neden`}</small>
        <b>{oneri === null ? 'Girilmedi' : `${oneri.ad}?`}</b>
      </span>
    );
    eylem = oneri === null
      ? <Dugme tur="birincil" simge="list" onClick={soru.degistir}>Neden seç</Dugme>
      : (
        <>
          <Dugme tur="birincil" simge="check" aria-label="Onayla" onClick={() => { soru.onayla(oneri.kod, oneri.ad); }}><span className="tc-tz-yazi">Onayla</span></Dugme>
          <Dugme tur="ikincil" simge="edit" aria-label="Neden değiştir" title="Neden değiştir" onClick={soru.degistir} />
        </>
      );
  } else if (surdur !== null) {
    govde = (
      <span className="tc-tz-metin" data-ton="run">
        <small>{`Terminal durmuş · tezgâh ${sureMetni(s.durumSn ?? 0)}`}</small>
        <b>Tezgâh çalışıyor</b>
      </span>
    );
    eylem = <Dugme tur="birincil" simge="play" aria-label="Sürdür" onClick={surdur}><span className="tc-tz-yazi">Sürdür</span></Dugme>;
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
          <i aria-hidden="true"><Simge ad={bagSiz ? 'x' : d.simge} boyut="k" /></i>
          <span><b>{bagSiz ? 'Okuma yok' : d.metin}</b>{!bagSiz && s.durumSn !== null && <small>{sureMetni(s.durumSn)}</small>}</span>
        </span>
        {govde}
        {eylem !== null && <span className="tc-tz-eylem" role="group" aria-label={durus !== null ? 'Duruş nedeni' : surdur !== null ? 'Terminal durumu' : 'Sayaç farkı'}>{eylem}</span>}
      </div>
    </section>
  );
}
