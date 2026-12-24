import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DurumKutusu, FiltreCipleri, Ilerleme, Rozet, Simge, Tablo, useIzgaraListesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { GunlukHedefCevabi, IsHedefi, KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { hedefSayaci, type HedefToplami } from '#paylasilan/uretim-hedefi.ts';
import { oranDisi, yapilanDegeri, yapilanYok } from '../uretim-panosu/kurallar.ts';
import './hedef.css';

// 4640: Raporlar > Günlük hedef. Her makine ve kişi için o günkü canlı plana ve vardiyaya göre planlanan hedef, iş başlayınca hazırlık
// dahil kalan vardiyadan kesinleşen hedef. Sayılar sunucuda ortak hesapla (paylasilan/uretim-hedefi.ts) çıkar; ekran yalnız gösterir.
type Tur = 'makine' | 'kisi';
const YOK = '—';
const sayi = (n: number | null): string => (n === null ? YOK : n.toLocaleString('tr-TR'));
const saat = (iso: string | null): string => (iso === null ? YOK : new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }));
const sure = (dk: number | null): string => (dk === null ? YOK : `${(dk / 60).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sa`);
// Gösterilen hedef iş başınadır: iş başladıysa kesin, başlamadıysa planlanan; satır ikisinin toplamıdır.
const hedefi = (k: { kesin: number | null; planlanan: number | null }): number | null => k.kesin ?? k.planlanan;

// Satırın hedefle karşılaştırılan sayıları: plan dışı iş ne hedefe ne yapılana girer, adedi ayrı yazılır.
type HedefSatiri = KaynakHedefi & { h: HedefToplami };

function PlanaGore({ fark }: { fark: number | null }) {
  if (fark === null) return <span className="tc-gh-yok">{YOK}</span>;
  if (fark >= 0) return <Rozet ton="tamam">{fark === 0 ? 'Planda' : `${String(fark)} önde`}</Rozet>;
  return <Rozet ton="hata">{`${String(-fark)} geride`}</Rozet>;
}

const DURUM: Readonly<Record<IsHedefi['durum'], { metin: string; ton: 'bilgi' | 'tamam' | 'pasif' }>> = {
  bekliyor: { metin: 'Bekliyor', ton: 'pasif' }, calisiyor: { metin: 'Çalışıyor', ton: 'bilgi' }, tamam: { metin: 'Bitti', ton: 'tamam' },
};

function IsListesi({ k }: { k: KaynakHedefi }) {
  const sutunlar: Sutun<IsHedefi>[] = [
    { anahtar: 'saat', baslik: 'Plan', hucre: (i) => (i.planDisi ? <Rozet ton="uyari" gorunum="cizgi">Plan dışı</Rozet> : i.planBaslangic === null ? <small className="tc-gh-yok">Gün başı planı</small> : `${saat(i.planBaslangic)}–${saat(i.planBitis)}`), kirilmaz: true },
    { anahtar: 'is', baslik: 'İş', hucre: (i) => <span className="tc-gh-is"><span><b className="tc-gh-mono">{i.emirNo}</b> · OP {String(i.opNo)} {i.opAd}</span><small>{i.parcaNo} {i.parcaAd}</small></span>, kartTamSatir: true },
    { anahtar: 'durum', baslik: 'Durum', hucre: (i) => <Rozet ton={DURUM[i.durum].ton}>{DURUM[i.durum].metin}</Rozet>, csv: (i) => DURUM[i.durum].metin },
    { anahtar: 'planlanan', baslik: 'Planlanan', hucre: (i) => sayi(i.planlanan), hizala: 'sag' },
    { anahtar: 'kesin', baslik: 'Kesin', hucre: (i) => (i.kesin === null && i.neden !== null ? <small className="tc-gh-yok">{i.neden}</small> : sayi(i.kesin)), hizala: 'sag' },
    { anahtar: 'yapilan', baslik: 'Yapılan', hucre: (i) => sayi(i.yapilan), hizala: 'sag', kartta: true },
  ];
  if (k.isler.length === 0) return <p className="tc-gh-bos"><Simge ad="clock" boyut="k" />{k.neden ?? 'Bu gün için canlı planda iş yok.'}</p>;
  return (
    <div className="tc-gh-ayrinti">
      {k.tur === 'kisi' && k.makineler.length > 0 ? <p className="tc-gh-not"><Simge ad="cube" boyut="k" />Makine üzerinden: {k.makineler.join(', ')}</p> : null}
      <Tablo etiket={`${k.ad} işleri`} kip="kayit" sutunlar={sutunlar} satirlar={k.isler} satirAnahtari={(i) => i.isEmriId} />
    </div>
  );
}

const simdiSutunu: Sutun<HedefSatiri> = { anahtar: 'simdi', baslik: 'Şu an', hucre: (k) => { const c = k.isler.find((i) => i.durum === 'calisiyor') ?? k.isler.find((i) => i.durum === 'bekliyor'); return c === undefined ? YOK : <span className="tc-gh-kaynak"><span>{c.emirNo} · OP {String(c.opNo)}</span><small>{c.durum === 'calisiyor' ? `Başladı ${saat(c.baslama)}` : `Sıradaki ${saat(c.planBaslangic)}`}</small></span>; }, kes: true, csv: (k) => { const c = k.isler.find((i) => i.durum === 'calisiyor') ?? k.isler.find((i) => i.durum === 'bekliyor'); return c === undefined ? '' : `${c.emirNo} OP ${String(c.opNo)}`; } };

export function GunlukHedef() {
  // Gün tesis saatiyle (Europe/Istanbul); tarayıcının saat dilimi değil.
  const bugun = tesisGunu(Date.now());
  const yarin = tesisGunu(Date.now() + 86_400_000);
  const [tarih, tarihYaz] = useState(bugun);
  const [tur, turYaz] = useState<Tur>('makine');
  const veri = useQuery({
    queryKey: ['arkon', 'gunluk-hedefler', tarih],
    queryFn: () => api.get<GunlukHedefCevabi>(`/arkon/gunluk-hedefler?tarih=${tarih}`),
    refetchInterval: 60_000,
    // Gün değişirken tablo ve gün seçimi yerinde kalır; yeni gün gelince yerini alır.
    placeholderData: keepPreviousData,
  });
  const satirlar = useMemo((): HedefSatiri[] => {
    const kaynaklar = veri.data?.kaynaklar ?? [];
    const say = hedefSayaci(kaynaklar, tur, hedefi);
    return kaynaklar.filter((k) => k.tur === tur).map((k) => ({ ...k, h: say(k.isler) }));
  }, [veri.data, tur]);
  // Kayıtlı (geçmiş) günde "şu an" yoktur; sütun gösterilmez.
  const kayitli = veri.data?.hesap === 'kayit';
  const sutunlar = useMemo((): Sutun<HedefSatiri>[] => [
    { anahtar: 'kaynak', baslik: tur === 'makine' ? 'Makine' : 'Kişi', hucre: (k) => <span className="tc-gh-kaynak"><b>{k.tur === 'kisi' ? k.ad : k.kod}</b><small>{[k.tur === 'kisi' ? k.kod : k.ad, k.istasyon].filter(Boolean).join(' · ')}</small></span>, csv: (k) => `${k.kod} ${k.ad}`, sirala: true },
    { anahtar: 'hedef', baslik: 'Hedef', hucre: (k) => <span className="tc-gh-hedef"><b>{sayi(k.h.hedef)}</b><small>{k.h.kesin !== null ? `${k.h.kesin === k.h.hedef ? 'Kesin' : `${sayi(k.h.kesin)} kesin`} · plan ${sayi(k.h.planlanan)}` : k.h.planlanan !== null ? 'Planlanan' : ''}</small></span>, csv: (k) => k.h.hedef, hizala: 'sag', sirala: true, kartta: true },
    { anahtar: 'yapilan', baslik: 'Yapılan', hucre: (k) => { const h = k.h.hedef; return <span className="tc-gh-yapilan">{h === null && yapilanYok(k.h) ? null : sayi(k.h.yapilan)}{h === null ? null : <Ilerleme deger={Math.max(0, k.h.yapilan)} en={Math.max(h, 1)} etiket={`${String(k.h.yapilan)} / ${String(h)}`} ton={k.h.planaGore !== null && k.h.planaGore < 0 ? 'hata' : 'calisiyor'} ince />}{oranDisi(k.h).map((x) => <small key={x}>{x}</small>)}</span>; }, csv: (k) => yapilanDegeri(k.h), hizala: 'sag', sirala: true, kartta: true },
    { anahtar: 'durum', baslik: 'Plana göre', hucre: (k) => <PlanaGore fark={k.h.planaGore} />, csv: (k) => k.h.planaGore, kartRozet: true },
    ...(kayitli ? [] : [simdiSutunu]),
    { anahtar: 'vardiya', baslik: 'Vardiya', hucre: (k) => (k.vardiya === null ? <small className="tc-gh-yok">{k.neden ?? 'Vardiya yok'}</small> : <span className="tc-gh-kaynak">{k.vardiya}<small>{sure(k.vardiyaDk)} net{k.doluluk === null ? '' : ` · %${String(Math.round(k.doluluk))} dolu`}</small></span>), csv: (k) => k.vardiya ?? '', kartta: false },
  ], [tur, kayitli]);
  const siraDegeri = useMemo(() => ({
    kaynak: (k: HedefSatiri) => k.kod, hedef: (k: HedefSatiri) => k.h.hedef, yapilan: (k: HedefSatiri) => k.h.yapilan,
  }), []);
  const izgara = useIzgaraListesi({ anahtar: 'arkon-gunluk-hedef', sutunlar, satirlar, siraDegeri });
  const toplam = (f: (h: HedefToplami) => number | null): number | null => {
    const v = satirlar.map((k) => f(k.h)).filter((x): x is number => x !== null);
    return v.length === 0 ? null : v.reduce((a, b) => a + b, 0);
  };
  // Önceki gün yerinde dururken özet sayısı gösterilmez: seçili günün sayısı sanılmasın.
  const bekliyor = veri.isLoading || veri.isPlaceholderData;
  const ayri = oranDisi({ planDisi: toplam((h) => h.planDisi) ?? 0, hedefsiz: toplam((h) => h.hedefsiz) ?? 0 });
  const geride = satirlar.filter((k) => k.h.planaGore !== null && k.h.planaGore < 0).length;
  const denetimler = (
    <div className="tc-gh-ust">
      <FiltreCipleri etiket="Gün" secili={tarih === bugun ? 'bugun' : tarih === yarin ? 'yarin' : 'diger'}
        secenekler={[{ deger: 'bugun', baslik: 'Bugün', simge: 'clock' }, { deger: 'yarin', baslik: 'Yarın' }]}
        sec={(d) => { if (d === 'bugun') tarihYaz(bugun); if (d === 'yarin') tarihYaz(yarin); }} />
      <input className="tc-alan-kutu tc-gh-tarih" type="date" aria-label="Tarih" value={tarih} onChange={(e) => { if (e.target.value) tarihYaz(e.target.value); }} />
      <FiltreCipleri etiket="Kaynak" secili={tur} sec={turYaz}
        secenekler={[{ deger: 'makine', baslik: 'Makineler', simge: 'cube' }, { deger: 'kisi', baslik: 'Kişiler', simge: 'user' }]} />
    </div>
  );
  return (
    <section className="tc-gh" aria-label="Günlük hedef">
      <h2 className="tc-gizli-etiket">Günlük hedef</h2>
      <dl className="tc-gh-ozet" aria-label="Günün hedefi">
        <div><dt>Planlanan</dt><dd>{bekliyor ? '…' : sayi(toplam((h) => h.planlanan))}</dd></div>
        <div><dt>Kesin hedef</dt><dd>{bekliyor ? '…' : sayi(toplam((h) => h.kesin))}</dd></div>
        <div><dt>Yapılan</dt><dd>{bekliyor ? '…' : sayi(toplam((h) => h.yapilan))}</dd>{bekliyor ? null : ayri.map((x) => <dd key={x} className="tc-gh-ek">{x}</dd>)}</div>
        <div data-ton={geride > 0 ? 'hata' : undefined}><dt>{tur === 'makine' ? 'Geride kalan makine' : 'Geride kalan kişi'}</dt><dd>{bekliyor ? '…' : sayi(geride)}</dd></div>
      </dl>
      {kayitli ? <p className="tc-gh-ipucu tc-gh-kayit-uzun"><Simge ad="clock" boyut="k" />Kayıtlı gün: planlanan gün başındaki plandan, kesin hedef işin ilk başlamasındaki hedeftir; yapılan sayımdan.</p> : null}
      {kayitli ? <details className="tc-gh-kayit-kisa"><summary className="tc-gh-ipucu"><Simge ad="clock" boyut="k" />Kayıtlı gün</summary><p className="tc-gh-ipucu">Planlanan gün başındaki plandan, kesin hedef işin ilk başlamasındaki hedeftir; yapılan sayımdan.</p></details> : null}
      {tur === 'kisi' ? <p className="tc-gh-ipucu"><Simge ad="cube" boyut="k" />Kişi toplamına atandığı makinelerin işleri de girer.</p> : null}
      {veri.isError ? <DurumKutusu durum="hata" mesaj="Günlük hedef okunamadı." /> : veri.isLoading ? <DurumKutusu durum="yukleniyor" /> : (
        <Tablo
          etiket={tur === 'makine' ? 'Makine hedefleri' : 'Kişi hedefleri'} kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar}
          satirAnahtari={(k) => `${k.tur}-${String(k.id)}`} serit={(k) => (k.h.planaGore !== null && k.h.planaGore < 0 ? 'hata' : null)}
          ayrinti={(k) => <IsListesi k={k} />}
          bosMesaj="Bu gün için canlı planda iş yok."
          siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
          arac={{ sol: denetimler, gorunum: izgara.gorunum, csv: { ad: `gunluk-hedef-${tarih}`, satirlar: izgara.satirlar } }}
        />
      )}
      {kayitli ? null : <p className="tc-gh-ipucu"><Simge ad="clock" boyut="k" />Planlanan: canlı plan ve vardiyadan. Kesin hedef: iş başlayınca kalan vardiyadan, hazırlık dahil. Her gün yeniden hesaplanır.</p>}
    </section>
  );
}
