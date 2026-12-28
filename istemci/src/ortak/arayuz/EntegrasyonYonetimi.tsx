import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AyarDegistirGovdesi } from '#paylasilan/sozlesme/ayarlar.ts';
import type {
  EntegrasyonAkisi, EntegrasyonGunlukCevabi, EntegrasyonGunlukSatiri, EntegrasyonKomutCevabi, EntegrasyonYonetimiCevabi, EntegrasyonYonu,
} from '#paylasilan/sozlesme/entegrasyon.ts';
import { SIKLIK_ETIKETI, type OkumaSikligi } from '#paylasilan/okuma-sikligi.ts';
import { useAdresAramasi } from '../veri/adres-aramasi.ts';
import { api, hataIletisi } from '../veri/api.ts';
import { useOturum } from '../veri/oturum.ts';
import { zamanMetni } from '../veri/zaman-metni.ts';
import { AcKapa } from './AcKapa.tsx';
import { Secim } from './Alan.tsx';
import { useBildirim } from './Bildirim.tsx';
import { Dugme } from './Dugme.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { GunlukAyrintisi } from './GunlukAyrintisi.tsx';
import { Kart } from './Kart.tsx';
import { OnayPenceresi } from './OnayPenceresi.tsx';
import { Rozet, type RozetTonu } from './Rozet.tsx';
import { Simge } from './Simge.tsx';
import { Tablo, type Sutun, type TabloSuzgeci } from './Tablo.tsx';
import './entegrasyon-yonetimi.css';

// 3445: dış sistem (Logo, SmartES) yönetim bölümü. 4091 a: bağlantı tek şerit; akışlar tek tabloda (hatalılar üstte), aç/kapa,
// sıklık ve "Şimdi oku" satırda; seçilen akışın ayrıntısı ve günlüğü tablonun altında. Yön sütunu yok (grup başlığı söyler):
// tablo tam genişlikte kaydırmasız sığar, sığmayan genişlikte kart olur (Arayüz bakışı 4091). Ayar değişikliği genel ayar ucundan gider (ayarlar.yaz);
// "Şimdi oku" ve bağlantı testi modülün yönetim ucundandır. Adres ve anahtar ekrana gelmez, ekrandan değişmez.

interface Ozellikler {
  // Kullanıcının tanıdığı ad: "Logo", "SmartES".
  ad: string;
  // Modülün uç kökü: '/logo', '/smartes'.
  kok: string;
  // Akış tablosunun araç çubuğunda modüle özgü düğmeler (Logo: tek kayıt oku).
  araclar?: ReactNode;
}

const YON_ADI: Record<EntegrasyonYonu, string> = { okuma: 'Okuma', yazma: 'Yazma', istek: 'İstek üzerine' };
const GUNLUK_YON_ADI: Record<EntegrasyonGunlukSatiri['yon'], string> = { ...YON_ADI, baglanti: 'Bağlantı' };
const GRUPLAR: readonly { yon: EntegrasyonYonu; baslik: string; simge: 'down' | 'up' | 'search' }[] = [
  { yon: 'okuma', baslik: 'Okumalar', simge: 'down' },
  { yon: 'yazma', baslik: 'Yazmalar', simge: 'up' },
  { yon: 'istek', baslik: 'Tıklayınca gidenler', simge: 'search' },
];

// Özet şeridi (3737) aynı önbelleği okur: sayfadaki yönetim bölümüyle tek istek.
export const entegrasyonAnahtari = (kok: string) => ['entegrasyon', kok] as const;
const anahtar = entegrasyonAnahtari;

function akisRozeti(a: EntegrasyonAkisi): { metin: string; ton: RozetTonu } {
  if (a.yardimcidaYok === true) return { metin: 'Yardımcıda yok', ton: 'uyari' };
  if (a.uyari !== undefined) return { metin: 'Dikkat', ton: 'uyari' };
  if (!a.acik) return { metin: 'Kapalı', ton: 'pasif' };
  if (a.okunuyor) return { metin: 'Okunuyor', ton: 'bilgi' };
  if (a.son === null) return { metin: 'Henüz yok', ton: 'pasif' };
  return a.son.sonuc === 'tamam' ? { metin: zamanMetni(a.son.zaman), ton: 'tamam' } : { metin: 'Hata', ton: 'hata' };
}

function akisAlti(a: EntegrasyonAkisi): string {
  if (a.yon === 'okuma') return a.siklik === null ? 'Sıklık yok' : SIKLIK_ETIKETI[a.siklik];
  if (a.yon === 'yazma') return a.bekleyen === null ? 'Kayıt oluşunca gider' : `Kayıt oluşunca gider · ${a.bekleyen} bekleyen`;
  return 'Yalnız tıklayınca';
}

const GUNLUK_SUTUNLARI: readonly Sutun<EntegrasyonGunlukSatiri>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', hucre: (g) => zamanMetni(g.zaman), mono: true, kirilmaz: true },
  { anahtar: 'akis', baslik: 'Akış', hucre: (g) => g.akisAdi },
  { anahtar: 'yon', baslik: 'Yön', hucre: (g) => GUNLUK_YON_ADI[g.yon] },
  { anahtar: 'sonuc', baslik: 'Sonuç', hucre: (g) => (g.sonuc === 'tamam' ? <Rozet ton="tamam">Tamam</Rozet> : <Rozet ton="hata">Hata</Rozet>) },
  { anahtar: 'ayrinti', baslik: 'Ayrıntı', hucre: (g) => <GunlukAyrintisi satir={g} /> },
];

function Gunluk({ kok, akis, baslik }: { kok: string; akis?: string; baslik: string }) {
  const [yalnizHata, setYalnizHata] = useState(false);
  const g = useInfiniteQuery({
    queryKey: [...anahtar(kok), 'gunluk', akis ?? null, yalnizHata],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (akis !== undefined) p.set('akis', akis);
      if (yalnizHata) p.set('yalnizHata', 'evet');
      if (pageParam !== null) p.set('once', String(pageParam));
      const q = p.toString();
      return api.get<EntegrasyonGunlukCevabi>(`${kok}/yonetim/gunluk${q === '' ? '' : `?${q}`}`);
    },
    getNextPageParam: (son) => (son.dahaVar ? (son.satirlar.at(-1)?.id ?? null) : null),
  });
  const satirlar = g.data?.pages.flatMap((s) => s.satirlar) ?? [];
  return (
    <div className="tc-ey-gunluk">
      <div className="tc-ey-gunluk-ust">
        <h3 className="tc-ey-altbaslik"><Simge ad="list" />{baslik}</h3>
        <Secim
          data-yazi-degil=""
          etiket="Süzgeç"
          value={yalnizHata ? 'hata' : 'hepsi'}
          onChange={(e) => setYalnizHata(e.target.value === 'hata')}
          secenekler={[{ deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'hata', baslik: 'Yalnız hatalar' }]}
        />
      </div>
      {g.isPending && <DurumKutusu durum="yukleniyor" />}
      {g.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(g.error, 'Günlük alınamadı')} yenile={() => { void g.refetch(); }} />}
      {g.data && (satirlar.length === 0
        ? <p className="tc-ey-not">Kayıt yok. Günlük 30 gün saklanır.</p>
        : <Tablo etiket={baslik} sutunlar={GUNLUK_SUTUNLARI} satirlar={satirlar} satirAnahtari={(s) => String(s.id)} />)}
      {g.hasNextPage && <Dugme yukleniyor={g.isFetchingNextPage} onClick={() => { void g.fetchNextPage(); }}>Daha eski</Dugme>}
    </div>
  );
}

type AkisSuzgeci = 'hepsi' | EntegrasyonYonu | 'hatali' | 'kapali';
const hataliMi = (a: EntegrasyonAkisi): boolean => a.acik && a.son?.sonuc === 'hata';
const SUZGEC_ADI: Record<AkisSuzgeci, string> = { hepsi: 'Hepsi', okuma: 'Okuma', yazma: 'Yazma', istek: 'Tıklayınca', hatali: 'Hatalı', kapali: 'Kapalı' };
const suzgeceUyar = (s: AkisSuzgeci, a: EntegrasyonAkisi): boolean =>
  s === 'hepsi' ? true : s === 'hatali' ? hataliMi(a) : s === 'kapali' ? !a.acik : a.yon === s;
// Grup başlığı: hatalı akış yönüne bakılmaksızın en üstte toplanır, kalanlar yön sırasıyla.
const grupAdi = (a: EntegrasyonAkisi): string => (hataliMi(a) ? 'Hatalı' : GRUPLAR.find((g) => g.yon === a.yon)?.baslik ?? a.yon);
const GRUP_SIRASI = ['Hatalı', ...GRUPLAR.map((g) => g.baslik)];

export function EntegrasyonYonetimi({ ad, kok, araclar }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazabilir = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  const [secili, setSecili] = useState<string | null>(null);
  const [kesOnayi, setKesOnayi] = useState(false);
  const [arama, aramaYaz] = useAdresAramasi('akis-ara');
  const [suzgec, suzgecYaz] = useState<AkisSuzgeci>('hepsi');
  const [tumGunluk, tumGunlukYaz] = useState(false);
  const ayrintiRef = useRef<HTMLElement>(null);
  const ilkSecim = useRef(true);

  const y = useQuery({
    queryKey: anahtar(kok),
    queryFn: () => api.get<EntegrasyonYonetimiCevabi>(`${kok}/yonetim`),
    refetchInterval: 30_000,
  });
  const yenile = () => istemci.invalidateQueries({ queryKey: anahtar(kok) });

  // Ekranın gördüğü değer `beklenen` gider; başka yönetici arada değiştirdiyse 409 gelir ve ekran yenilenir.
  const ayar = useMutation({
    mutationFn: ({ anahtar: a, deger, beklenen }: { anahtar: string; deger: boolean | string; beklenen: boolean | string | null }) =>
      api.post(`/ayarlar/${encodeURIComponent(a)}/degistir`, { deger, beklenen } satisfies AyarDegistirGovdesi),
    onSuccess: () => { bildir('tamam', 'Ayar kaydedildi.'); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Ayar kaydedilemedi.')); },
    onSettled: () => { void yenile(); },
  });
  const simdiOku = useMutation({
    mutationFn: (a: string) => api.post<EntegrasyonKomutCevabi>(`${kok}/yonetim/akislar/${encodeURIComponent(a)}/simdi-oku`, {}),
    onSuccess: (c) => { bildir('tamam', c.ileti); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Okuma başlatılamadı.')); },
    onSettled: () => { void yenile(); },
  });
  const test = useMutation({
    mutationFn: () => api.get<EntegrasyonKomutCevabi>(`${kok}/yonetim/baglanti-testi`),
    onSuccess: (c) => { bildir(c.sonuc === 'tamam' ? 'tamam' : 'hata', c.ileti); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Bağlantı denenemedi.')); },
    onSettled: () => { void yenile(); },
  });

  const d = y.data;
  const akislar = d?.akislar ?? [];
  const sirali = GRUP_SIRASI.flatMap((g) => akislar.filter((x) => grupAdi(x) === g));
  const a = akislar.find((x) => x.anahtar === secili) ?? sirali[0];

  // Ayrıntı tablonun altında: satır seçince sayfa ayrıntıya kayar (ilk açılışta kaymaz).
  useEffect(() => {
    if (ilkSecim.current) { ilkSecim.current = false; return; }
    ayrintiRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [secili]);

  if (y.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (y.isError || !d) return <DurumKutusu durum="hata" mesaj={hataIletisi(y.error, 'Durum alınamadı')} yenile={() => { void y.refetch(); }} />;

  const b = d.baglanti;
  const durum: { metin: string; ton: RozetTonu } = !b.tanimli
    ? { metin: 'Adres tanımlı değil', ton: 'uyari' }
    : b.acik ? { metin: 'Açık', ton: 'tamam' } : { metin: 'Kesik', ton: 'pasif' };
  const okumalar = akislar.filter((x) => x.yon === 'okuma');
  const yazmalar = akislar.filter((x) => x.yon === 'yazma');
  const bekleyen = yazmalar.reduce<number | null>((t, x) => (x.bekleyen === null ? t : (t ?? 0) + x.bekleyen), null);
  const ayarKilidi = !yazabilir || ayar.isPending;
  const aranan = arama.trim().toLocaleLowerCase('tr');
  const gorunen = sirali.filter((x) => suzgeceUyar(suzgec, x) && (aranan === '' || `${x.ad} ${x.ne}`.toLocaleLowerCase('tr').includes(aranan)));
  const suzgecler: TabloSuzgeci[] = (['hepsi', 'okuma', 'yazma', 'istek', 'hatali', 'kapali'] as const)
    .map((s) => ({ s, n: akislar.filter((x) => suzgeceUyar(s, x)).length }))
    .filter(({ s, n }) => s === 'hepsi' || n > 0)
    .map(({ s, n }) => ({ deger: s, baslik: `${SUZGEC_ADI[s]} ${String(n)}` }));

  const sutunlar: readonly Sutun<EntegrasyonAkisi>[] = [
    { anahtar: 'ad', baslik: 'Akış', hucre: (x) => <span className="tc-ey-satir-ad"><b>{x.ad}</b><small>{x.ne}</small>{x.uyari !== undefined && <small className="tc-ey-uyari">{x.uyari}</small>}</span>, csv: (x) => x.ad },
    { anahtar: 'durum', baslik: 'Durum', hucre: (x) => { const r = akisRozeti(x); return <Rozet ton={r.ton}>{r.metin}</Rozet>; }, csv: (x) => akisRozeti(x).metin },
    {
      anahtar: 'siklik', baslik: 'Sıklık', kartta: true, csv: (x) => akisAlti(x),
      hucre: (x) => (x.siklikAyari !== null && x.siklikSecenekleri.length > 0
        ? (
          <select
            className="tc-alan-kutu tc-ey-siklik"
            aria-label={`${x.ad} sıklığı`}
            value={x.siklik ?? ''}
            disabled={ayarKilidi || !x.acik}
            title={x.acik ? undefined : 'Önce açın'}
            onChange={(e) => ayar.mutate({ anahtar: x.siklikAyari!, deger: e.target.value as OkumaSikligi, beklenen: x.siklik })}
          >
            {x.siklikSecenekleri.map((s) => <option key={s} value={s}>{SIKLIK_ETIKETI[s]}</option>)}
          </select>
        )
        : <span className="tc-ey-not">{akisAlti(x)}</span>),
    },
    {
      anahtar: 'acik', baslik: 'Açık', kartta: true, csv: (x) => (x.acik ? 'Açık' : 'Kapalı'),
      hucre: (x) => (x.acikAyari !== null
        ? <AcKapa etiket={`${x.ad} açık`} acik={x.acik} disabled={ayarKilidi} degistir={(acik) => ayar.mutate({ anahtar: x.acikAyari!, deger: acik, beklenen: x.acik })} />
        : <span className="tc-ey-not">Bağlantıyla</span>),
    },
    {
      anahtar: 'eylem', baslik: '', kartta: true, kartTamSatir: true, csv: false,
      hucre: (x) => (x.yon === 'okuma' && yazabilir
        ? (
          <Dugme
            tur={hataliMi(x) ? 'birincil' : 'ikincil'}
            simge="play"
            aria-label={`Şimdi oku: ${x.ad}`}
            disabled={!x.simdiOkunabilir || x.okunuyor}
            yukleniyor={simdiOku.isPending && simdiOku.variables === x.anahtar}
            onClick={() => simdiOku.mutate(x.anahtar)}
          >
            Şimdi oku
          </Dugme>
        )
        : null),
    },
  ];

  return (
    <div className="tc-ey">
      <section className="tc-ey-serit-baglanti" aria-label={`${ad} bağlantısı`}>
        <h2 className="tc-ey-altbaslik"><Simge ad="bolt" />{`${ad} bağlantısı`} <Rozet ton={durum.ton}>{durum.metin}</Rozet></h2>
        <span className="tc-ey-oge" title="Adres ve anahtar ekrandan değişmez; sunucu ayarındadır.">
          {b.karsiUc} · {b.tanimli ? 'Sunucu ayarında tanımlı' : 'Sunucu ayarında tanımlı değil'}
        </span>
        <span className="tc-ey-oge">
          Son test {b.sonTest === null ? '—' : <>{zamanMetni(b.sonTest.zaman)} <Rozet ton={b.sonTest.sonuc === 'tamam' ? 'tamam' : 'hata'}>{b.sonTest.sonuc === 'tamam' ? 'Tamam' : 'Hata'}</Rozet></>}
        </span>
        <p className="tc-ey-ozet" role="status">
          <span>{okumalar.filter((x) => x.acik).length}/{okumalar.length} okuma açık</span>
          <span>{yazmalar.filter((x) => x.acik).length}/{yazmalar.length} yazma açık</span>
          {bekleyen !== null && <span>{bekleyen} gönderim bekliyor</span>}
          <span className={d.bugunHata > 0 ? 'tc-ey-hata' : undefined}>{d.bugunHata} hata bugün</span>
        </p>
        <div className="tc-ey-dugmeler tc-ey-serit-sag">
          <Dugme simge="rotate" aria-label="Yenile" yukleniyor={y.isFetching} onClick={() => { void y.refetch(); }} />
          {yazabilir && <Dugme simge="gauge" yukleniyor={test.isPending} disabled={!b.acik || !b.tanimli} onClick={() => test.mutate()}>Bağlantıyı test et</Dugme>}
          {yazabilir && (b.acik
            ? <Dugme simge="x" disabled={ayarKilidi} onClick={() => setKesOnayi(true)}>Bağlantıyı kes</Dugme>
            : <Dugme simge="bolt" disabled={ayarKilidi} onClick={() => ayar.mutate({ anahtar: b.anaAyar, deger: true, beklenen: false })}>Bağlantıyı aç</Dugme>)}
        </div>
        {b.sonTest?.ileti && <p className="tc-ey-not tc-ey-serit-tam">{b.sonTest.ileti}</p>}
        {b.bakim && (
          <p className="tc-ey-not tc-ey-serit-tam" data-bakim={b.bakim.ton}>
            {b.bakim.baslik} {zamanMetni(b.bakim.zaman)} <Rozet ton={b.bakim.ton}>{b.bakim.durum}</Rozet> {b.bakim.ileti}
          </p>
        )}
      </section>
      <OnayPenceresi
        acik={kesOnayi}
        baslik={`${ad} bağlantısı kesilsin mi?`}
        onayMetni="Evet, kes"
        tehlikeli
        yukleniyor={ayar.isPending}
        vazgec={() => setKesOnayi(false)}
        onayla={() => ayar.mutate({ anahtar: b.anaAyar, deger: false, beklenen: true }, { onSettled: () => setKesOnayi(false) })}
      >
        <p>Okumalar ve yazmalar durur; kayıtlar kuyrukta bekler. Geri açmak için aynı yerde "Bağlantıyı aç" çıkar.</p>
      </OnayPenceresi>

      <div className="tc-ey-ikili">
        <Kart baslik="Akışlar" simge="layers">
          <Tablo
            etiket="Akışlar"
            sutunlar={sutunlar}
            satirlar={gorunen}
            satirAnahtari={(x) => x.anahtar}
            satirSec={(x) => setSecili(x.anahtar)}
            grup={{ yol: (x) => [grupAdi(x)], baslik: (yol) => yol[0] }}
            bosMesaj="Aramaya uyan akış yok."
            arac={{
              arama: { deger: arama, degistir: aramaYaz, etiket: 'Akış ara', yerTutucu: 'Akış ara' },
              suzgec: { etiket: 'Akış süzgeci', secenekler: suzgecler, secili: suzgec, sec: (s) => suzgecYaz(s as AkisSuzgeci) },
              sag: (
                <>
                  {araclar}
                  <Dugme simge="list" aria-pressed={tumGunluk} onClick={() => tumGunlukYaz((x) => !x)}>Bütün günlük</Dugme>
                </>
              ),
            }}
          />
        </Kart>
        {a && (
          <section ref={ayrintiRef} className="tc-ey-ayrinti" aria-label={`${a.ad} ayrıntısı`}>
            <Kart baslik={a.ad} simge={a.yon === 'yazma' ? 'up' : 'down'} baslikEki={<Rozet ton={akisRozeti(a).ton}>{akisRozeti(a).metin}</Rozet>}>
              <div className="tc-ey-ayrinti-ic">
                <dl className="tc-ey-alanlar">
                  <div><dt>Yön</dt><dd>{a.yon === 'yazma' ? `CORE → ${ad}` : `${ad} → CORE (yalnız okur)`}</dd></div>
                  <div><dt>{ad}’da</dt><dd>{a.ne}</dd></div>
                  {a.yon === 'okuma' && <div><dt>Sonraki okuma</dt><dd>{a.okunuyor ? 'Şimdi' : a.sonrakiTur === null ? '—' : zamanMetni(a.sonrakiTur)}</dd></div>}
                  {a.yon === 'yazma' && a.bekleyen !== null && <div><dt>Bekleyen</dt><dd>{a.bekleyen}</dd></div>}
                  <div><dt>Son</dt><dd>{a.son === null ? '—' : `${zamanMetni(a.son.zaman)}${a.son.ileti ? ` · ${a.son.ileti}` : ''}`}</dd></div>
                </dl>
                {a.acikAyari === null && <p className="tc-ey-not">Bu akış yalnız bağlantı anahtarıyla açılır.</p>}
                {a.uyari !== undefined && <p className="tc-ey-not tc-ey-uyari" role="alert">{a.uyari}</p>}
                {a.yardimcidaYok === true && <p className="tc-ey-not">Bu okuma yardımcıda henüz yok; yardımcı bu okumayla güncellenene kadar okunmaz.</p>}
                {a.yon === 'okuma' && !a.acik && <p className="tc-ey-not">Kapalı: sıklık ve "Şimdi oku" önce açınca çalışır.</p>}
                {a.yon === 'yazma' && <p className="tc-ey-not">Yazmalar kayıt oluştuğunda gider (kuyruk); sıklık yoktur. Kapalıyken kayıt bekler, açılınca gider.</p>}
                {a.yon === 'istek' && <p className="tc-ey-not">Yalnız bir ekranda tıklayınca gider; sıklık yoktur.</p>}
                <Gunluk kok={kok} akis={a.anahtar} baslik="Bu akışın günlüğü" />
              </div>
            </Kart>
          </section>
        )}
      </div>

      {tumGunluk && (
        <Kart baslik="Akış günlüğü" simge="list">
          <Gunluk kok={kok} baslik="Bütün akışlar" />
        </Kart>
      )}
    </div>
  );
}
