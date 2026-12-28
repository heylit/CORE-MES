import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { GOZ_DEGISTI_NEDENI, serbestYiginMi, yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import type { KaliteDurumu, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet, Tablo, type Sutun, type TabloAraci } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import { kaliteAdi, KaliteRozeti } from './ortak.tsx';
import { birlikteEksikler, sayilacakGoz, sayimGovdesiKur, type SayilacakGoz, type SistemYigini } from './sayim-satirlari.ts';
import { AraStokRozeti } from './ara-stok.tsx';
import { useAraStok, useStatuAdi } from './statu.ts';

type Durum = Pick<SayimYigini, 'statuId'> & { kaliteDurumu: KaliteDurumu };
// Parçanın durumu: işlem görmüşse biten son adım, kalitesi serbest değilse kalite rozeti. Serbestte bir şey yazmaz.
export function DurumRozeti({ statuId, kaliteDurumu }: Durum) {
  const a = useAraStok()(statuId);
  if (serbestYiginMi({ statuId, kaliteDurumu })) return null;
  return (
    <span className="tc-stok-etiketler">
      {statuId !== null && (a === null ? <Rozet ton="bilgi">Statü #{statuId}</Rozet> : <AraStokRozeti a={a} />)}
      <KaliteRozeti durum={kaliteDurumu} />
    </span>
  );
}
export function useDurumAdi(): (d: Durum) => string {
  const statuAdi = useStatuAdi();
  return (d) => [d.statuId === null ? null : statuAdi(d.statuId), kaliteAdi(d.kaliteDurumu)].filter((x): x is string => x !== null).join(' · ') || 'Serbest';
}

// Kaydı durduran neden gözün okunduktan sonra değişmesiyse yeniden açmak işe yarar; öteki engellerde (onay bekleyen fark) sayılanı boşuna siler.
export const gozDegistiMi = (hata: unknown): boolean => hata instanceof ApiHatasi && (hata.govde.ayrinti as { neden?: unknown } | null | undefined)?.neden === GOZ_DEGISTI_NEDENI;

// Sayılan göz bir kez okunur ve sayım bitene dek değişmez: arka planda yenilenirse sunucu, kişi sayarken değişen stoğu fark edemez.
export function useSayilanGoz(konumId: number | null) {
  const [okuma, setOkuma] = useState(0);
  const q = useQuery({
    queryKey: ['stok-sayilan-goz', konumId, okuma], queryFn: async () => { const c = await api.get<KonumAyrintiCevabi>(`/stok/konumlar/${konumId}`); return { ...sayilacakGoz(c), sonSayim: c.konum.sonSayim, kod: c.konum.kod }; },
    enabled: konumId !== null, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  return { q, yenidenOku: () => setOkuma((x) => x + 1) };
}

export interface SayimEki { malzemeId: number; malzemeAd: string }
export function useSayimGirisi(g: SayilacakGoz | undefined) {
  const [sayilan, setSayilan] = useState<Record<string, string>>({});
  const [ekler, setEkler] = useState<SistemYigini[]>([]);
  const satirlar = [...(g?.satirlar ?? []), ...ekler];
  const girilen = satirlar.filter((s) => (sayilan[yiginAnahtari(s)] ?? '').trim() !== '');
  return {
    satirlar, ekler, sayilan, girilen, eksikler: g === undefined ? [] : birlikteEksikler(girilen, g),
    yaz: (anahtar: string, v: string) => setSayilan((x) => ({ ...x, [anahtar]: v })),
    ekle: (m: SayimEki) => setEkler((l) => [...l, { malzemeId: m.malzemeId, malzemeAd: m.malzemeAd, partiId: null, partiEtiketi: null, statuId: null, kaliteDurumu: 'serbest', miktar: '0', yolda: null }]),
    temizle: () => { setSayilan({}); setEkler([]); },
    govde: (goz: SayilacakGoz) => sayimGovdesiKur(goz, girilen.map((s) => ({ ...s, sayilanMiktar: miktarGirdisi(sayilan[yiginAnahtari(s)] ?? '') }))),
  };
}
// 5013: sistemde eksi görünen, kendiliğinden kapanmayacak satır.
export const EKSI_SAYILIR = 'Sayılabilir. Kaydı eksi kalmış; gözdeki miktar yazılır, hiç yoksa 0.';
// 5415: götürülen parça stokta burada görünür, elde değildir.
export const goturulenMetni = (m: string): string => `${miktarMetni(m)} sevkiyat alanına götürüldü, depo teslim almadı. Önce depo teslim alsın.`;
type Giris = ReturnType<typeof useSayimGirisi>;

export function SayimTablosu({ goz, giris, bosMesaj, suz, arac, yenidenAc, hata }: {
  goz: SayilacakGoz; giris: Giris; bosMesaj: string; suz?: (l: readonly SistemYigini[]) => SistemYigini[]; arac?: TabloAraci<SistemYigini>; yenidenAc: () => void; hata: unknown;
}) {
  const durumAdi = useDurumAdi();
  const eksik = new Set(giris.eksikler.map(yiginAnahtari));
  const cokDurumlu = new Set(goz.satirlar.filter((s) => !serbestYiginMi(s)).map((s) => `${s.malzemeId}:${s.partiId ?? ''}`));
  const sutunlar: Sutun<SistemYigini>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme / lot', sabit: 'sol', hucre: (s) => (
      <span className="tc-stok-yigin">
        <span><Link to={`/stok/malzemeler/${s.malzemeId}`}>{s.malzemeAd ?? `Kart ${s.malzemeId}`}</Link> {giris.ekler.includes(s) && <Rozet ton="bilgi">Kayıt yok</Rozet>}</span>
        <small>{s.partiEtiketi ?? 'Parti bilinmiyor'}{serbestYiginMi(s) && cokDurumlu.has(`${s.malzemeId}:${s.partiId ?? ''}`) ? ' · Serbest' : ''}</small>
        <DurumRozeti statuId={s.statuId} kaliteDurumu={s.kaliteDurumu} />
        {s.eksiSayilir === true && <small>{EKSI_SAYILIR}</small>}
        {s.yolda !== null && <small>{miktarMetni(s.yolda)} gönderildi, alınmadı; buradaysa saymayın.</small>}
        {s.goturulen !== undefined && <small>{goturulenMetni(s.goturulen)}</small>}
      </span>
    ) },
    { anahtar: 'sayilan', baslik: 'Sayılan', hucre: (s) => {
      const k = yiginAnahtari(s), bos = eksik.has(k);
      return (
        <input className="tc-alan-kutu tc-stok-sayim-kutu" size={8} inputMode="decimal" value={giris.sayilan[k] ?? ''} onChange={(e) => giris.yaz(k, e.target.value)} aria-invalid={bos || undefined}
          aria-label={`Sayılan ${s.malzemeAd ?? s.malzemeId}${s.partiEtiketi ? ` ${s.partiEtiketi}` : ''}${serbestYiginMi(s) ? '' : ` ${durumAdi(s)}`}`} />
      );
    } },
  ];
  const l = suz ? suz(giris.satirlar) : giris.satirlar;
  return (
    <div className="tc-stok-sayim-bolum">
      {goz.satirlar.some((s) => !serbestYiginMi(s)) && <p className="tc-stok-not">Rozet, sistemde kaydı girilmiş son adımı ya da kalite durumunu gösterir. İşlenmiş ama kaydı girilmemiş parçayı eski durumuna yazın.</p>}
      {goz.sayilmayanlar.map((s) => <p key={yiginAnahtari(s)} className="tc-stok-not">Sayılmaz: {s.malzemeAd ?? `Kart ${s.malzemeId}`} ({durumAdi(s)}): {s.neden}</p>)}
      {goz.yolaCikan > 0 && <p className="tc-stok-not">{goz.yolaCikan} satırın tamamı gönderildi, alınmadı; listede yoktur. Parça hâlâ buradaysa saymayın.</p>}
      {goz.firmadakiler.length > 0 && <p className="tc-stok-not">Firmadaki işlem görmüş ve kararı bekleyen parça sayılmaz; adedi gidiş ve dönüş fişleri belirler.</p>}
      <Tablo etiket="Sayılacak satırlar" kip="kaydir" sutunlar={sutunlar} satirlar={l} satirAnahtari={yiginAnahtari} bosMesaj={bosMesaj} {...(arac === undefined ? {} : { arac })} />
      {giris.eksikler.length > 0 && <p className="tc-stok-uyari-yazi" role="status">Aynı lotun bütün durumları birlikte sayılır. Boş kalan: {giris.eksikler.map((s) => `${s.malzemeAd ?? `Kart ${s.malzemeId}`} (${durumAdi(s)})`).join(', ')}. Hiç yoksa 0 yazın.</p>}
      {gozDegistiMi(hata) && (
        <div className="tc-stok-dugmeler"><Dugme simge="rotate" onClick={yenidenAc}>Gözü yeniden aç</Dugme></div>
      )}
    </div>
  );
}
