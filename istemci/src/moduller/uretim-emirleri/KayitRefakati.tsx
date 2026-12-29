import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { bekleyenHataliMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiCsvCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Rozet, Tablo, Yenile, type Sutun } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { TARIHLER_TUTMUYOR, kisaAnMetni, saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { bitenUrun, gunAdliMetni } from './gorunum.ts';
import { useGenisKap } from './genis-kap.ts';
import { gunluSure, kayitAsamalari, operasyonSureleri, topla, type KayitAsamasi, type OperasyonSuresi } from './kayit-refakat.ts';
import { BASTAN_BITISE, SONUC, girenMetni, yerYazisi } from './uretim-akisi-metin.ts';
import './kayit-refakat.css';

// 5425: emrin bütün kayıtları baştan sona, operasyon başına bir satır; hareketler satır açılınca. Satırlar Kayıtlar tablosuyla aynı uçtan ve
// hepsi birden gelir (yarım liste gösterilmez), süreler Akış Süresi'nin cevabından.

const YOK = '—';
const COK_BUYUK = 'Bu emrin kayıtları tek seferde okunamayacak kadar çok. Tablo görünümünde sayfa sayfa bakın.';

type Ton = 'run' | 'stop' | 'bekle' | 'fason' | 'yol' | 'stok';
// Duran işin süresi devam satırında yazar: durduran satır turuncu, devam ettiren yeşildir.
const DURDURAN: ReadonlySet<string> = new Set(['Duraklatıldı', 'Durduruldu', 'Emir bekletildi', 'Hazırlık durdu']);
const hareketTonu = (s: UretimAkisiSatiri): Ton =>
  (s.sonuc === 'reddedildi' || s.sonuc === 'eslenemedi' || (s.hurda ?? 0) > 0 ? 'stop' : s.sonuc === 'bekliyor' || DURDURAN.has(s.islem) ? 'bekle'
    : s.asama === 'uretim' || s.sureTuru === 'duraklama' || s.sureTuru === 'bekletme' ? 'run' : s.asama === 'fason' ? 'fason' : s.asama === 'stok' || s.asama === 'malzeme' ? 'yol' : 'stok');
const SURE_ADI = { calisma: 'Süre', ayar: 'Ayar', duraklama: 'Durdu', bekletme: 'Bekledi', katilim: 'Çalıştı' } as const;
const gunu = (s: UretimAkisiSatiri): string => tesisGunu(Date.parse(s.zaman));

function Cip({ ad, children }: { ad: string; children: ReactNode }) {
  return <span className="tc-kr-cip">{ad} <b>{children}</b></span>;
}
function Hareket({ s, onceki }: { s: UretimAkisiSatiri; onceki: UretimAkisiSatiri | null }) {
  const fark = onceki === null || s.saatsiz === true || onceki.saatsiz === true ? null : Math.floor((Date.parse(s.zaman) - Date.parse(onceki.zaman)) / 60_000);
  const yer = [yerYazisi(s.nereden), yerYazisi(s.nereye)].filter((y) => y !== null).join(' → ');
  const makine = s.makine?.ad ?? s.istasyon?.ad ?? null;
  // Geri alınan kaydın adedi ve süresi toplama girmez; durduğu üstü çizili yazıyla belli olur.
  const deger = (d: ReactNode) => (s.sonuc === 'geri_alindi' ? <s>{d}</s> : d);
  return (
    <li className="tc-kr-an" data-ton={hareketTonu(s)}>
      {(onceki === null || gunu(onceki) !== gunu(s)) && <div className="tc-kr-gun">{gunAdliMetni(gunu(s))}</div>}
      <div className="tc-kr-an-satir">
        <span className="tc-kr-an-zaman mono">
          {s.saatsiz === true ? 'saat yok' : saatMetni(s.zaman)}{fark !== null && fark > 0 && <small title="Önceki hareketten sonra">+{gunluSure(fark)}</small>}
        </span>
        <div className="tc-kr-an-govde">
          <span className="tc-kr-an-ad"><i aria-hidden="true" />{deger(s.islem)}{s.sonuc !== 'yazildi' && <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet>}</span>
          <span className="tc-kr-cipler">
            {s.saglam !== null && <Cip ad="Sağlam">{deger(s.saglam)}</Cip>}
            {s.hurda !== null && <Cip ad="Hurda">{deger(s.hurda)}</Cip>}
            {s.cikan !== null && s.saglam === null && <Cip ad="Adet">{deger(s.cikan)}</Cip>}
            {s.sureDk !== null && <Cip ad={SURE_ADI[s.sureTuru ?? 'calisma']}>{deger(gunluSure(s.sureDk))}{s.sureTuru === 'calisma' && ` ${BASTAN_BITISE}`}</Cip>}
            {s.giren !== null && <Cip ad="Malzeme">{girenMetni(s)}</Cip>}
            {yer !== '' && <Cip ad="Yer">{yer}</Cip>}
            {makine !== null && <Cip ad="Makine">{makine}</Cip>}
            {s.kart !== undefined && <Cip ad="Kart"><span className="mono">{s.kart.no}</span></Cip>}
            {s.ureten !== null && <Cip ad="Kişi">{s.ureten.ad}</Cip>}
            {s.bagliEmir !== undefined && <Cip ad="Emir"><Link to={`/uretim-emirleri/${String(s.bagliEmir.id)}?sekme=kayitlar`} className="mono tc-ua-baglanti">{s.bagliEmir.no}</Link></Cip>}
            {s.neden !== null && <Cip ad="Not">{s.neden}</Cip>}
          </span>
        </div>
      </div>
    </li>
  );
}
function Hareketler({ a }: { a: KayitAsamasi }) {
  return <ol className="tc-kr-anlar" aria-label={`${a.kod} hareketleri`}>{a.satirlar.map((s, i) => <Hareket key={s.id} s={s} onceki={a.satirlar[i - 1] ?? null} />)}</ol>;
}

// Alt alta kısa etiketli değerler: tablo yana kaymadan sığar. Hepsi boşsa null döner ki tablo hücreyi boş saysın.
function yigin(satirlar: readonly (readonly [string, ReactNode])[]): ReactNode {
  const dolu = satirlar.filter(([, d]) => d !== null && d !== undefined);
  return dolu.length === 0 ? null : <span className="tc-kr-yigin">{dolu.map(([ad, d]) => <span key={ad}><small>{ad}</small> <span className="mono">{d}</span></span>)}</span>;
}
const olculen = (dk: number | null | undefined): string | null => (dk === undefined || dk === 0 ? null : gunluSure(dk));
const anYaz = (z: string | null): string | null => (z === null ? null : kisaAnMetni(z));
// genis değilse Yer aşamanın altına, bekleme Süre'nin içine iner.
function sutunlariKur(sureler: ReadonlyMap<number, OperasyonSuresi> | null, genis: boolean): readonly Sutun<KayitAsamasi>[] {
  const suresi = (a: KayitAsamasi) => (a.isEmriId === null ? undefined : sureler?.get(a.isEmriId));
  const bekleme = (a: KayitAsamasi): ReactNode => olculen(suresi(a)?.beklemeDk) ?? (a.birlikte ? <span title="Önceki operasyon sürerken başladı">birlikte</span> : null);
  const s: Sutun<KayitAsamasi>[] = [{
    anahtar: 'asama', baslik: 'Aşama', csv: (a) => `${a.kod} ${a.baslik}`,
    hucre: (a) => (
      <span className="tc-kr-asama">
        <span><span className="mono">{a.kod}</span> {a.baslik}</span>
        {!genis && a.yer !== null && <small>{a.yer}</small>}
        {a.satirlar.length > 0 && <small>{a.satirlar.length} hareket</small>}
      </span>
    ),
  }];
  if (genis) s.push({ anahtar: 'yer', baslik: 'Yer', hucre: (a) => (a.yer === null ? null : <span className="tc-kr-yer">{a.yer}</span>) });
  if (genis && sureler !== null) s.push({ anahtar: 'bekleme', baslik: 'Önünde bekledi', mono: true, kirilmaz: true, hucre: bekleme });
  s.push({
    anahtar: 'zaman', kartta: true, kartTamSatir: true, baslik: 'Ne zaman', kirilmaz: true, hucre: (a) => (a.tur === 'bas' || a.tur === 'son'
      ? yigin([['İlk', anYaz(a.bas)], ['Son', anYaz(a.bit)]]) : yigin([['Başladı', anYaz(a.bas)], ['Bitti', a.suruyor ? 'sürüyor' : anYaz(a.bit)]])),
  });
  if (sureler !== null) {
    s.push({
      anahtar: 'sure', kartta: true, kartTamSatir: true, baslik: 'Süre', kirilmaz: true, hucre: (a) => {
        const o = suresi(a);
        return yigin([...(genis ? [] : [['Bekledi', bekleme(a)] as const]), ['Ayar', olculen(o?.ayarDk)], ['Üretim', olculen(o?.uretimDk)], ['Duruş', olculen(o?.durusDk)], ['Firmada', olculen(o?.fasonDk)]]);
      },
    });
  }
  s.push({ anahtar: 'adet', kartta: true, kartTamSatir: true, baslik: 'Adet', kirilmaz: true, hucre: (a) => yigin([['Sağlam', a.saglam], ['Sonradan', a.sonradan], ['Hurda', a.hurda], ['Bekleyen', a.bekleyen]]) });
  return s;
}

// Kutular Akış Süresi'nin sayılarıdır (refakat kartı da onları yazar); yetki yoksa uç çağrılmaz, yalnız adet kalır.
function Kutular({ akis, adet }: { akis: EmirAkisiCevabi; adet: string | null }) {
  const t = akis.toplam;
  const u = akis.olculer.uctanUca;
  const kutular: readonly (readonly [string, string | null, string | null])[] = [
    ['Baştan sona', u.ters === true ? TARIHLER_TUTMUYOR : gunluSure(u.dk), [u.acik ? 'sürüyor' : null, adet].filter((x) => x !== null).join(' · ') || null],
    ['Bekleme', gunluSure(t?.bekleme ?? null), akis.olculer.vardiyaSaatiyle === true ? 'operasyonlar arasında, vardiya saatiyle' : 'operasyonlar arasında'],
    ['Ayar', gunluSure(t?.hazirlik ?? null), 'operasyon başında'],
    ['Üretim', gunluSure(t?.isleme ?? null), 'ayar ve duruş düşülmüş'],
    ['Duruş', gunluSure(topla(t?.duraklama ?? null, t?.durus ?? null)), 'operasyon sürerken'],
    ['Fasonda', gunluSure(t?.fason ?? null), 'gidişten dönüşe'],
  ];
  return <dl className="tc-kr-toplam">{kutular.map(([ad, d, alt]) => <div key={ad}><dt>{ad}</dt><dd className="mono">{d ?? YOK}</dd>{alt !== null && <dd className="tc-kr-alt">{alt}</dd>}</div>)}</dl>;
}

export function KayitRefakati({ emirId }: { emirId: number }) {
  const akisGorur = useYetki().var('sayfa.akis');
  const [kap, genis] = useGenisKap();
  const [acik, setAcik] = useState<ReadonlySet<string>>(() => new Set());
  const emir = useQuery({ queryKey: anahtarlar.ayrinti(emirId), queryFn: () => api.get<EmirAyrintiCevabi>(`/uretim-emirleri/${String(emirId)}`) });
  const q = `emirId=${String(emirId)}&aralik=tumu`;
  const kayitlar = useQuery({
    queryKey: anahtarlar.uretimAkisi(`hepsi:${q}`),
    queryFn: () => api.get<UretimAkisiCsvCevabi>(`/akis/uretim-akisi/csv?${q}`),
  });
  const akis = useQuery({
    queryKey: anahtarlar.akis(emirId), queryFn: () => api.get<EmirAkisiCevabi>(`/akis/emirler/${String(emirId)}`), enabled: akisGorur,
  });
  const asamalar = useMemo(() => kayitAsamalari(kayitlar.data?.satirlar ?? [], emir.data?.ilerleme?.adimlar ?? []), [kayitlar.data, emir.data]);
  const sutunlar = useMemo(() => sutunlariKur(!akisGorur || akis.isError ? null : akis.data === undefined ? new Map() : operasyonSureleri(akis.data), genis), [akisGorur, akis.isError, akis.data, genis]);
  if (emir.isPending || kayitlar.isPending) return <DurumKutusu durum="yukleniyor" />;
  const hata = kayitlar.error ?? emir.error;
  if (hata !== null && (emir.data === undefined || kayitlar.data === undefined)) {
    return (
      <DurumKutusu durum="hata" mesaj={hata instanceof ApiHatasi && hata.durum === 413 ? COK_BUYUK : hataIletisi(hata, 'Emrin kayıtları alınamadı.')}
        yenile={() => { void emir.refetch(); void kayitlar.refetch(); }} />
    );
  }
  const { emir: e } = emir.data!;
  const saglam = bitenUrun(e).adet;
  const hurda = e.canli?.hurda ?? null;
  const biten = e.bekleyenHatali ? bekleyenHataliMetni(e.bekleyenHatali) : saglam === null ? null : `${String(saglam)} biten`;
  const adet = [biten, hurda === null ? null : `${String(hurda)} hurda`].filter((x) => x !== null).join(', ') || null;
  const acilir = asamalar.filter((a) => a.satirlar.length > 0).map((a) => a.anahtar);
  const hepsiAcik = acilir.length > 0 && acilir.every((k) => acik.has(k));
  const degistir = (k: string) => { setAcik((o) => { const y = new Set(o); if (!y.delete(k)) y.add(k); return y; }); };
  return (
    <section ref={kap} className="tc-kr" aria-label={`${e.emirNo} refakat görünümü`}>
      {akis.data !== undefined && <Kutular akis={akis.data} adet={adet} />}
      {akis.data !== undefined && asamalar.some((a) => a.birlikte) && <p className="tc-ua-not">Operasyonlar üst üste bindi; kutuların toplamı baştan sona süresini aşabilir.</p>}
      {!akisGorur && <p className="tc-ua-not">{adet !== null && <><b>{adet}</b> · </>}Süre toplamı Akış Süresi yetkisiyle görünür.</p>}
      {akis.isError && <p className="tc-ua-not" role="status">{adet !== null && <><b>{adet}</b> · </>}Süreler alınamadı. {hataIletisi(akis.error, '')}</p>}
      <Tablo etiket="Operasyon operasyon" kip="kayit" sabitSira sutunlar={sutunlar} satirlar={asamalar} satirAnahtari={(a) => a.anahtar}
        acikSatir={{ acik, degistir }} ayrinti={(a) => (a.satirlar.length === 0 ? null : <Hareketler a={a} />)}
        satirTuru={(a) => (a.satirlar.length === 0 ? 'sirada' : undefined)} mesgul={kayitlar.isFetching && !kayitlar.isPending} bosMesaj="Bu emirde henüz kayıt yok"
        arac={{ sag: (
          <>
            <Yenile sorgu={akisGorur ? [kayitlar, emir, akis] : [kayitlar, emir]} ad="Refakat görünümü" />
            {acilir.length > 0 && <Dugme simge={hepsiAcik ? 'up' : 'down'} onClick={() => { setAcik(new Set(hepsiAcik ? [] : acilir)); }}>{hepsiAcik ? 'Hepsini kapat' : 'Hepsini aç'}</Dugme>}
          </>
        ) }} />
    </section>
  );
}
