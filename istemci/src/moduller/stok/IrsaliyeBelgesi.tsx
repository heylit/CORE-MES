import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IrsaliyeBelgeleriCevabi, IrsaliyeBelgesi, IrsaliyeEkleGovdesi } from '#paylasilan/sozlesme/stok-irsaliye.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useBaglanti } from '../../ortak/veri/baglanti.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { DosyaHatasi, dosyaYukle } from '../belge-merkezi/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { belgeyiOkut, irsaliyePdfi, sayfaReddi } from './irsaliye-pdf.ts';
import { ayniNo, bilgiVarMi, BOS_OKUMA, sayfalariBirlestir, tarihGirdisi, type OkunanBilgiler } from './irsaliye-okuma.ts';
import { pdfMi, resimMi } from './irsaliye-okuyucu.ts';
import { bekleyeniSil, irsaliyeyiSakla, kaliciRedMi, useBekleyenIrsaliyeler, yenidenDene, type BekleyenIrsaliye } from './irsaliye-kuyrugu.ts';
import { hataMetni, korumaliPost, useIslem } from './ortak.tsx';

// 3063: mal kabulün irsaliye belgesi. Fotoğraf ve dosyalar istemcide tek PDF olur (irsaliye-pdf.ts), `/dosyalar` ile yüklenir ve
// mal kabule eklenir; belge Çizim ve Dosya Merkezi'nde "İrsaliyeler" altında da durur. Kaldırılan belge orada arşive alınır.

const KABUL = 'image/*,application/pdf,.pdf,.png,.jpg,.jpeg,.webp';
let sayac = 0;
// bekleyenId: sayfa bu cihazda bekleyen bir irsaliyeden geldi (3063 dilim 2).
export interface IrsaliyeSayfasi { anahtar: number; dosya: File; resim: string | null; bekleyenId?: string }

export function bekleyenSayfasi(dosya: File, bekleyenId: string): IrsaliyeSayfasi {
  return { anahtar: ++sayac, dosya, resim: null, bekleyenId };
}

export function irsaliyeAdresi(malKabulId: number, belgeId: number): string {
  return `/api/stok/mal-kabuller/${malKabulId}/irsaliyeler/${belgeId}`;
}

async function pdfGonder(malKabulId: number, pdf: Uint8Array, ilerleme: (oran: number) => void): Promise<IrsaliyeBelgeleriCevabi> {
  const ozet = await dosyaYukle(pdf, ilerleme);
  const govde: IrsaliyeEkleGovdesi = { ozet, dosyaAdi: 'irsaliye.pdf' };
  return korumaliPost<IrsaliyeBelgeleriCevabi>(`/stok/mal-kabuller/${malKabulId}/irsaliye-ekle`, govde);
}

// Sayfaları PDF yapar, yükler ve mal kabule ekler. Mal kabul komutundan sonra ayrı çağrılır: mal kabul kaydı bundan etkilenmez.
export async function irsaliyeEkle(malKabulId: number, sayfalar: readonly IrsaliyeSayfasi[], ilerleme: (oran: number) => void): Promise<IrsaliyeBelgeleriCevabi> {
  return pdfGonder(malKabulId, await irsaliyePdfi(sayfalar.map((s) => s.dosya)), ilerleme);
}

// 3063 dilim 2: yükleme bağlantı yüzünden olmazsa PDF bu cihazda mal kabule bağlı bekler, bağlantı gelince kendiliğinden gider.
// Sunucunun reddi ve okunamayan sayfa beklemez, çağırana hata olarak döner.
export async function irsaliyeEkleYaDaBeklet(
  kisiId: number | null, malKabul: { id: number; no: string; irsaliyeNo: string }, sayfalar: readonly IrsaliyeSayfasi[],
): Promise<'eklendi' | 'bekliyor'> {
  const pdf = await irsaliyePdfi(sayfalar.map((s) => s.dosya));
  try {
    await pdfGonder(malKabul.id, pdf, () => undefined);
    return 'eklendi';
  } catch (e) {
    if (e instanceof DosyaHatasi || kaliciRedMi(e) || kisiId === null) throw e;
    await irsaliyeyiSakla(kisiId, { pdf, irsaliyeNo: malKabul.irsaliyeNo, malKabul: { id: malKabul.id, no: malKabul.no } });
    return 'bekliyor';
  }
}

type OkumaDurumu = 'okunuyor' | 'okundu' | 'okunamadi';

// Fotoğraf sayfası eklenince cihazda okunur (3054 a); sonuç PDF yapılırken de kullanılır. Bilgiler sayfa sırasıyla birleşir.
export function useSayfaOkumalari(sayfalar: readonly IrsaliyeSayfasi[]): { durumlar: ReadonlyMap<number, OkumaDurumu>; bilgiler: OkunanBilgiler } {
  const [sonuclar, setSonuclar] = useState<ReadonlyMap<number, { durum: OkumaDurumu; bilgiler: OkunanBilgiler }>>(new Map());
  useEffect(() => {
    let acik = true;
    for (const s of sayfalar) {
      if (!(resimMi(s.dosya) || pdfMi(s.dosya))) continue;
      // Süren okuma yeniden dinlenir (sayfa eklenince önceki dinleyici kapanır); okuma dosya başına tektir, yeniden başlamaz.
      const onceki = sonuclar.get(s.anahtar);
      if (onceki && onceki.durum !== 'okunuyor') continue;
      if (!onceki) setSonuclar((m) => new Map(m).set(s.anahtar, { durum: 'okunuyor', bilgiler: BOS_OKUMA }));
      void belgeyiOkut(s.dosya).then((o) => {
        if (acik) setSonuclar((m) => new Map(m).set(s.anahtar, o ? { durum: 'okundu', bilgiler: o } : { durum: 'okunamadi', bilgiler: BOS_OKUMA }));
      });
    }
    return () => { acik = false; };
  }, [sayfalar]);
  return useMemo(() => {
    const durumlar = new Map<number, OkumaDurumu>();
    for (const s of sayfalar) { const r = sonuclar.get(s.anahtar); if (r) durumlar.set(s.anahtar, r.durum); }
    return { durumlar, bilgiler: sayfalariBirlestir(sayfalar.map((s) => sonuclar.get(s.anahtar)?.bilgiler ?? BOS_OKUMA)) };
  }, [sayfalar, sonuclar]);
}

// Okunan değer yalnız öneridir: kişi "Kullan" demeden alana yazılmaz (3054 a). Sipariş no Satın almada açık siparişlerde aranır.
export function OkunanBilgilerKutusu({ bilgiler, irsaliyeNo, kullan, siparisAra, irsaliyeTarihi, tarihKullan, kilitli = false }: {
  bilgiler: OkunanBilgiler; irsaliyeNo: string; kullan: (no: string) => void; siparisAra?: (no: string) => void;
  irsaliyeTarihi?: string; tarihKullan?: (tarih: string) => void; kilitli?: boolean;
}) {
  if (!bilgiVarMi(bilgiler)) return null;
  const { irsaliyeNo: okunanNo, siparisNo, tarih } = bilgiler;
  return (
    <section className="tc-stok-bilgi tc-stok-okunan" aria-label="Okunan bilgiler">
      <div className="tc-stok-okunan-ust"><Simge ad="scan" boyut="k" /><strong>Okunan bilgiler</strong></div>
      <dl className="tc-stok-okunan-liste">
        {okunanNo !== null && (
          <div>
            <dt>İrsaliye no</dt><dd className="mono">{okunanNo}</dd>
            {ayniNo(irsaliyeNo, okunanNo)
              ? <span className="tc-stok-okunan-ayni"><Simge ad="check" boyut="k" />Alanla aynı</span>
              : <Dugme tur="ikincil" disabled={kilitli} aria-label="İrsaliye no'yu kullan" onClick={() => kullan(okunanNo)}>Kullan</Dugme>}
          </div>
        )}
        {siparisNo !== null && (
          <div>
            <dt>Sipariş no</dt><dd className="mono">{siparisNo}</dd>
            {siparisAra && <Dugme tur="ikincil" simge="search" disabled={kilitli} onClick={() => siparisAra(siparisNo)}>Siparişlerde ara</Dugme>}
          </div>
        )}
        {tarih !== null && (
          <div>
            <dt>Tarih</dt><dd>{tarih}</dd>
            {tarihKullan && (irsaliyeTarihi === tarihGirdisi(tarih)
              ? <span className="tc-stok-okunan-ayni"><Simge ad="check" boyut="k" />Alanla aynı</span>
              : <Dugme tur="ikincil" disabled={kilitli} aria-label="Tarihi kullan" onClick={() => tarihKullan(tarihGirdisi(tarih))}>Kullan</Dugme>)}
          </div>
        )}
      </dl>
      <p className="tc-stok-not">İrsaliyeden okundu; kontrol edin.</p>
    </section>
  );
}

// Fotoğraf çek ve Dosya seç aynı düzeyde ikincildir; formun birincil düğmesi çağıranındır (Arayüz notu, 3063).
export function IrsaliyeSecici({ sayfalar, degistir, kilitli = false, sakla, sade = false }: {
  sayfalar: IrsaliyeSayfasi[]; degistir: (s: IrsaliyeSayfasi[]) => void; kilitli?: boolean;
  // 4579: mal kabul formunda "isteğe bağlı" notu yazılmaz; açıklama düğmelerin ipucundadır.
  sade?: boolean;
  // Verilirse sayfalar mal kabulsüz bu cihazda saklanabilir (3063 dilim 2).
  sakla?: () => Promise<void>;
}) {
  const { kopuk } = useBaglanti();
  const { durumlar } = useSayfaOkumalari(sayfalar);
  const [saklaniyor, setSaklaniyor] = useState(false);
  const kamera = useRef<HTMLInputElement>(null);
  const dosya = useRef<HTMLInputElement>(null);
  const [hata, setHata] = useState<string | null>(null);
  useEffect(() => () => { for (const s of sayfalar) if (s.resim) URL.revokeObjectURL(s.resim); }, []);
  const ekle = (liste: FileList | null) => {
    setHata(null);
    const yeni: IrsaliyeSayfasi[] = [];
    for (const f of Array.from(liste ?? [])) {
      const red = sayfaReddi(f, sayfalar.length + yeni.length);
      if (red) { setHata(red); break; }
      yeni.push({ anahtar: ++sayac, dosya: f, resim: f.type.startsWith('image/') ? URL.createObjectURL(f) : null });
    }
    if (yeni.length) degistir([...sayfalar, ...yeni]);
  };
  const cikar = (a: number) => {
    const s = sayfalar.find((x) => x.anahtar === a);
    if (s?.resim) URL.revokeObjectURL(s.resim);
    degistir(sayfalar.filter((x) => x.anahtar !== a));
  };
  return (
    <div className={sade ? 'tc-stok-irsaliye tc-stok-irsaliye-sade' : 'tc-stok-irsaliye'} role="group" aria-label="İrsaliye belgesi">
      <div className="tc-stok-irsaliye-ust">
        <span className="tc-stok-irsaliye-baslik">İrsaliye belgesi</span>
        <Dugme tur="ikincil" simge="camera" disabled={kilitli} title="İsteğe bağlı. Sayfalar tek PDF olur ve mal kabulde saklanır." onClick={() => kamera.current?.click()}>Fotoğraf çek</Dugme>
        <Dugme tur="ikincil" simge="upload" disabled={kilitli} onClick={() => dosya.current?.click()}>Dosya seç</Dugme>
      </div>
      <input ref={kamera} hidden type="file" accept="image/*" capture="environment" aria-label="Fotoğraf çek" onChange={(e) => { ekle(e.target.files); e.target.value = ''; }} />
      <input ref={dosya} hidden type="file" accept={KABUL} multiple aria-label="Dosya seç" onChange={(e) => { ekle(e.target.files); e.target.value = ''; }} />
      {sayfalar.length > 0 ? (
        <ol className="tc-stok-irsaliye-sayfalar" aria-label="İrsaliye sayfaları">
          {sayfalar.map((s, i) => (
            <li key={s.anahtar}>
              {s.resim ? <img src={s.resim} alt={`Sayfa ${i + 1}`} /> : <span className="tc-stok-irsaliye-pdf"><Simge ad="file" />PDF</span>}
              <span className="tc-stok-irsaliye-no">{i + 1}</span>
              {durumlar.get(s.anahtar) === 'okunuyor' && <span className="tc-stok-irsaliye-okunuyor" role="status">Okunuyor…</span>}
              <Dugme simge="x" aria-label={`Sayfa ${i + 1}'i çıkar`} disabled={kilitli} onClick={() => cikar(s.anahtar)} />
            </li>
          ))}
        </ol>
      ) : sade ? null : <p className="tc-stok-not">İsteğe bağlı. Sayfalar tek PDF olur ve mal kabulde saklanır.</p>}
      {sayfalar.some((s) => resimMi(s.dosya) && durumlar.get(s.anahtar) === 'okunamadi') && <p className="tc-stok-not">Fotoğraf okunamadı; irsaliye görüntü olarak eklenir.</p>}
      {sayfalar.some((s) => pdfMi(s.dosya) && durumlar.get(s.anahtar) === 'okunamadi') && <p className="tc-stok-not">PDF okunamadı; dosya olduğu gibi eklenir.</p>}
      {sakla && sayfalar.length > 0 && (
        <div className="tc-stok-irsaliye-sakla">
          {kopuk && <span className="tc-stok-not">Bağlantı yok. İrsaliyeyi bu cihazda saklayın; bağlantı gelince mal kabule ekleyin.</span>}
          <Dugme tur="ikincil" simge="clock" yukleniyor={saklaniyor} disabled={kilitli} onClick={() => {
            setSaklaniyor(true); setHata(null);
            void sakla().catch((e: unknown) => setHata(e instanceof Error ? e.message : 'Saklanamadı.')).finally(() => setSaklaniyor(false));
          }}>Bu cihazda sakla</Dugme>
        </div>
      )}
      {hata && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hata}</p>}
    </div>
  );
}

const GORUNEN_BEKLEYEN = 3;

function sayfaMetni(k: BekleyenIrsaliye): string {
  return `${k.sayfa} sayfa`;
}

// Formun üstündeki "Bu cihazda bekleyen irsaliyeler": kapıda saklanan (bağsız) irsaliye forma eklenir; mal kabule bağlı olan kendiliğinden gider.
export function BekleyenIrsaliyeler({ ekle, eklenenler, kilitli = false }: { ekle: (k: BekleyenIrsaliye) => void; eklenenler: readonly string[]; kilitli?: boolean }) {
  const kisiId = useOturum().data?.id ?? null;
  const liste = useBekleyenIrsaliyeler(kisiId);
  const { bildir } = useBildirim();
  const [silinecek, setSilinecek] = useState<BekleyenIrsaliye | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);
  const [hepsi, setHepsi] = useState(false);
  if (liste.length === 0) return null;
  // En çok 20 olabilir: formu aşağı itmesin diye ilk üçü görünür (Arayüz notu).
  const gorunen = hepsi ? liste : liste.slice(0, GORUNEN_BEKLEYEN);
  return (
    <section className="tc-stok-bilgi tc-stok-bekleyen" aria-label="Bu cihazda bekleyen irsaliyeler">
      <div className="tc-stok-bekleyen-ust">
        <Simge ad="clock" boyut="k" />
        <strong>Bu cihazda bekleyen irsaliyeler ({liste.length})</strong>
      </div>
      <ul className="tc-stok-bekleyen-liste">
        {gorunen.map((k) => (
          <li key={k.id}>
            <span className="tc-stok-bekleyen-metin">
              <span>{zamanMetni(k.zaman)}{k.irsaliyeNo ? ` · İrsaliye ${k.irsaliyeNo}` : ''} · {sayfaMetni(k)}</span>
              {k.malKabul && k.hata === null && <span className="tc-stok-not">Bağlantı gelince {k.malKabul.no} numaralı mal kabule eklenecek.</span>}
              {k.malKabul && k.hata !== null && <span className="tc-stok-bilgi-uyari">{k.malKabul.no} numaralı mal kabule eklenemedi: {k.hata}</span>}
            </span>
            <span className="tc-stok-bekleyen-eylem">
              {k.malKabul === null && (eklenenler.includes(k.id)
                ? <span className="tc-stok-not">Forma eklendi</span>
                : <Dugme tur="ikincil" simge="plus" disabled={kilitli} onClick={() => ekle(k)}>Bu mal kabule ekle</Dugme>)}
              {k.malKabul !== null && (
                <Dugme tur="ikincil" simge="rotate" disabled={kilitli} onClick={() => {
                  void yenidenDene(k).then((ok) => bildir(ok ? 'tamam' : 'bilgi', ok ? 'İrsaliye eklendi.' : 'İrsaliye henüz gönderilemedi; bağlantı gelince yeniden denenir.'));
                }}>Şimdi dene</Dugme>
              )}
              <Dugme simge="trash" aria-label="Bekleyen irsaliyeyi sil" disabled={kilitli || eklenenler.includes(k.id)} onClick={() => setSilinecek(k)} />
            </span>
          </li>
        ))}
      </ul>
      {liste.length > GORUNEN_BEKLEYEN && (
        <button type="button" className="tc-stok-bag" onClick={() => setHepsi((h) => !h)}>{hepsi ? 'Daha az göster' : `Tümünü göster (${liste.length})`}</button>
      )}
      <p className="tc-stok-not">Tarayıcı verisi silinirse ya da telefon değişirse yüklenmemiş irsaliye kaybolur.</p>
      <OnayPenceresi acik={silinecek !== null} baslik="Bekleyen irsaliyeyi sil" onayMetni="Sil" tehlikeli yukleniyor={siliniyor}
        onayla={() => {
          if (!silinecek) return;
          setSiliniyor(true);
          void bekleyeniSil(silinecek.id).finally(() => { setSiliniyor(false); setSilinecek(null); });
        }} vazgec={() => setSilinecek(null)}>
        <p>{silinecek ? `${zamanMetni(silinecek.zaman)}${silinecek.irsaliyeNo ? ` · İrsaliye ${silinecek.irsaliyeNo}` : ''} · ${sayfaMetni(silinecek)}` : ''}</p>
        <p className="tc-stok-not">İrsaliye bu cihazdan silinir; sunucuya gönderilmemişti, geri alınamaz.</p>
      </OnayPenceresi>
    </section>
  );
}

function BelgeSatiri({ malKabulId, b, kaldirabilir, kaldir }: { malKabulId: number; b: IrsaliyeBelgesi; kaldirabilir: boolean; kaldir: () => void }) {
  const adres = irsaliyeAdresi(malKabulId, b.id);
  return (
    <li>
      <span className="tc-stok-irsaliye-ad"><Simge ad="file" />{b.ad}</span>
      <span className="tc-stok-irsaliye-eylem">
        <a className="tc-stok-bag" href={adres} target="_blank" rel="noopener"><Simge ad="eye" boyut="k" />Aç</a>
        <a className="tc-stok-bag" href={adres} download="irsaliye.pdf"><Simge ad="download" boyut="k" />İndir</a>
        {kaldirabilir && <button type="button" className="tc-stok-bag tc-stok-irsaliye-kaldir" onClick={kaldir}><Simge ad="trash" boyut="k" />Kaldır</button>}
      </span>
    </li>
  );
}

// Mal kabul ayrıntısının "İrsaliye belgeleri" kartı: aç, indir, sonradan ekle, kaldır (mal kabul yapabilen, 3058 c).
export function IrsaliyeBelgeleri({ malKabulId }: { malKabulId: number }) {
  const yazabilir = useIslem('stok.giris');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = anahtarlar.ayrinti('mal-kabul-irsaliyeleri', malKabulId);
  const l = useQuery({ queryKey: anahtar, queryFn: () => api.get<IrsaliyeBelgeleriCevabi>(`/stok/mal-kabuller/${malKabulId}/irsaliyeler`) });
  const [sayfalar, setSayfalar] = useState<IrsaliyeSayfasi[]>([]);
  const [ekleAcik, setEkleAcik] = useState(false);
  const [oran, setOran] = useState<number | null>(null);
  const [kaldirilacak, setKaldirilacak] = useState<IrsaliyeBelgesi | null>(null);
  const yenile = async (c: IrsaliyeBelgeleriCevabi) => {
    istemci.setQueryData(anahtar, c);
    await istemci.invalidateQueries({ queryKey: ['stok', 'liste', 'mal-kabul-satirlari'] });
  };
  const ekle = useMutation({
    mutationFn: () => irsaliyeEkle(malKabulId, sayfalar, setOran),
    onSuccess: async (c) => { await yenile(c); setSayfalar([]); setEkleAcik(false); bildir('tamam', 'İrsaliye eklendi.'); },
    onError: (e) => bildir('hata', e instanceof DosyaHatasi ? e.message : hataMetni(e)),
    onSettled: () => setOran(null),
  });
  const kaldir = useMutation({
    mutationFn: (b: IrsaliyeBelgesi) => korumaliPost<IrsaliyeBelgeleriCevabi>(`/stok/mal-kabuller/${malKabulId}/irsaliyeler/${b.id}/kaldir`, {}),
    onSuccess: async (c) => { await yenile(c); setKaldirilacak(null); bildir('tamam', 'İrsaliye mal kabulden kaldırıldı; Çizim ve Dosya Merkezi\'nde arşivde.'); },
    onError: (e) => bildir('hata', hataMetni(e)),
  });
  const belgeler = l.data?.belgeler ?? [];
  const kisiId = useOturum().data?.id ?? null;
  const bekleyen = useBekleyenIrsaliyeler(kisiId).filter((k) => k.malKabul?.id === malKabulId);
  const ipucu = useMemo(() => (oran === null ? null : `Yükleniyor: %${Math.round(oran * 100)}`), [oran]);
  return (
    <Kart baslik="İrsaliye belgeleri" sag={yazabilir && !ekleAcik ? <Dugme tur="ikincil" simge="plus" onClick={() => setEkleAcik(true)}>Belge ekle</Dugme> : undefined}>
      {l.isPending ? <DurumKutusu durum="yukleniyor" />
        : l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
          : belgeler.length === 0 && !ekleAcik ? <p className="tc-stok-not">Bu mal kabulde irsaliye belgesi yok.</p>
            : <ul className="tc-stok-irsaliye-belgeler">{belgeler.map((b) => <BelgeSatiri key={b.id} malKabulId={malKabulId} b={b} kaldirabilir={yazabilir} kaldir={() => setKaldirilacak(b)} />)}</ul>}
      {bekleyen.map((k) => (
        <p key={k.id} className={k.hata === null ? 'tc-stok-bilgi' : 'tc-stok-bilgi tc-stok-bilgi-uyari'} role="status">
          <Simge ad="clock" boyut="k" />
          <span>{k.hata === null ? `Bu cihazda yüklenmeyi bekliyor · ${sayfaMetni(k)}` : `Bu cihazdaki irsaliye eklenemedi: ${k.hata}`}</span>
          <Dugme tur="ikincil" simge="rotate" onClick={() => {
            void yenidenDene(k).then(async (ok) => { if (ok) { await l.refetch(); bildir('tamam', 'İrsaliye eklendi.'); } else bildir('bilgi', 'İrsaliye henüz gönderilemedi; bağlantı gelince yeniden denenir.'); });
          }}>Şimdi dene</Dugme>
        </p>
      ))}
      {ekleAcik && (
        <div className="tc-stok-form">
          <IrsaliyeSecici sayfalar={sayfalar} degistir={setSayfalar} kilitli={ekle.isPending} />
          {ipucu && <p className="tc-stok-not">{ipucu}</p>}
          <div className="tc-stok-sag">
            <Dugme tur="ikincil" disabled={ekle.isPending} onClick={() => { setSayfalar([]); setEkleAcik(false); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="upload" yukleniyor={ekle.isPending} disabled={sayfalar.length === 0} onClick={() => ekle.mutate()}>Ekle</Dugme>
          </div>
        </div>
      )}
      <OnayPenceresi acik={kaldirilacak !== null} baslik="İrsaliyeyi kaldır" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending}
        onayla={() => { if (kaldirilacak) kaldir.mutate(kaldirilacak); }} vazgec={() => setKaldirilacak(null)}>
        <p>{kaldirilacak?.ad}</p>
        <p className="tc-stok-not">İrsaliye mal kabulden kalkar ve Çizim ve Dosya Merkezi'nde arşivde saklanır. Kim ve ne zaman kaldırdığı kayda yazılır.</p>
      </OnayPenceresi>
    </Kart>
  );
}
