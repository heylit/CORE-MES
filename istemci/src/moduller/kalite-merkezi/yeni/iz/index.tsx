import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { KmIzlerCevabi, KmIzlerSorgusu, KmIzSatiri, KmIzSuzgecleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Secim, Simge, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { CSV_AZAMI_SATIR, tumSatirlar } from '../../../../ortak/veri/butun-sayfalar.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { sayfaDegisirkenTut, sorguMetni } from '../../../../ortak/veri/liste-durumu.ts';
import { KOL_AD } from '../sabitler.ts';
import { gorunumYolu, type KmGorunum } from '../sekmeler.ts';
import { izZamani } from './izZamani.ts';
import './iz.css';

const SAYFA_BOYU = 50;
const ANAHTAR = ['kalite-merkezi', 'izler'] as const;
const kolAdi = (c: string): string => (KOL_AD as Record<string, string>)[c] ?? c;

// Kaydı kendi adresinde (`?ac=`) açan görünümler; ötekilerin numarası düz yazıdır.
const GORUNUMU: Readonly<Record<string, KmGorunum>> = {
  ncr: 'uygunsuzluklar', capa: 'uygunsuzluklar', vir: 'uygunsuzluklar', insp: 'kayitlar', lot: 'lot-kabul', frm: 'kayitlar', belge: 'kayitlar',
};
export function kayitYolu(x: Pick<KmIzSatiri, 'koleksiyon' | 'kimlik' | 'kayitVar'>): string | null {
  const g = x.kayitVar ? GORUNUMU[x.koleksiyon] : undefined;
  return g === undefined ? null : `${gorunumYolu(g)}?ac=${encodeURIComponent(x.kimlik)}`;
}

const CSV_BASLIKLARI = ['Zaman', 'Kişi', 'Rol', 'İşlem', 'Kayıt türü', 'Kayıt', 'Değişenler', 'Gerekçe'];
export const izCsvSatirlari = (izler: readonly KmIzSatiri[]): string[][] => izler.map((x) => [
  izZamani(x.zaman), x.kisi, x.rol, x.islem, kolAdi(x.koleksiyon), x.no,
  x.degisen.map((d) => `${d.alan}: ${d.eski} -> ${d.yeni}`).join(' | '), x.gerekce,
]);

const SUTUNLAR: readonly Sutun<KmIzSatiri>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (x) => izZamani(x.zaman) },
  { anahtar: 'kisi', baslik: 'Kişi', hucre: (x) => <>{x.kisi}{x.rol && <span className="tc-kmiz-alt">{x.rol}</span>}</> },
  { anahtar: 'islem', baslik: 'İşlem', hucre: (x) => x.islem },
  { anahtar: 'tur', baslik: 'Kayıt türü', hucre: (x) => kolAdi(x.koleksiyon) },
  {
    anahtar: 'kayit', baslik: 'Kayıt',
    hucre: (x) => {
      const yol = kayitYolu(x);
      if (yol !== null) return <Link to={yol} className="tc-kmiz-bag">{x.no || 'Kaydı aç'}</Link>;
      return <>{x.no}{!x.kayitVar && <span className="tc-kmiz-alt">silinmiş</span>}</>;
    },
  },
  { anahtar: 'degisen', baslik: 'Değişenler', hucre: (x) => (x.degisen.length === 0 ? null : x.degisen.map((d) => <div key={d.alan}><b>{d.alan}</b>: {d.eski || 'boş'} → {d.yeni || 'boş'}</div>)) },
  { anahtar: 'gerekce', baslik: 'Gerekçe', hucre: (x) => x.gerekce },
];

interface Suzgec { kisi: string; koleksiyon: string; baslangic: string; bitis: string }
const BOS: Suzgec = { kisi: '', koleksiyon: '', baslangic: '', bitis: '' };
const TERS_TARIH = 'Bitiş tarihi başlangıçtan önce olamaz.';

// Denetim Kaydı > Kalite kayıtları (5364): kalite kayıtlarında kim, neyi, ne zaman değiştirdi. Satırı sunucu yazar; liste salt okunurdur.
export function KaliteKayitlari() {
  const { bildir } = useBildirim();
  const [ara, araYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState(BOS);
  const [sayfa, sayfaYaz] = useState(1);
  const [acik, acikYaz] = useState(false);
  const [indiriliyor, indiriliyorYaz] = useState(false);
  const kimlik = useId();
  const tersTarih = suzgec.baslangic !== '' && suzgec.bitis !== '' && suzgec.baslangic > suzgec.bitis;
  const degistir = (d: Partial<Suzgec>) => { suzgecYaz((s) => ({ ...s, ...d })); sayfaYaz(1); };

  const suzme = {
    ...(ara.trim() === '' ? {} : { ara: ara.trim() }),
    ...(suzgec.kisi === '' ? {} : { kisi: Number(suzgec.kisi) }),
    ...(suzgec.koleksiyon === '' ? {} : { koleksiyon: suzgec.koleksiyon as NonNullable<KmIzlerSorgusu['koleksiyon']> }),
    ...(suzgec.baslangic === '' ? {} : { baslangic: suzgec.baslangic }),
    ...(suzgec.bitis === '' ? {} : { bitis: suzgec.bitis }),
  } satisfies KmIzlerSorgusu;
  const sorgu = { ...suzme, sayfa, sayfaBoyu: SAYFA_BOYU };
  const anahtar = [...ANAHTAR, 'liste', sorgu];
  const secenekler = useQuery({ queryKey: [...ANAHTAR, 'suzgecler'], queryFn: () => api.get<KmIzSuzgecleriCevabi>('/kalite-merkezi/izler/suzgecler') });
  const liste = useQuery({
    queryKey: anahtar, placeholderData: sayfaDegisirkenTut(anahtar), enabled: !tersTarih,
    queryFn: () => api.get<KmIzlerCevabi>(`/kalite-merkezi/izler${sorguMetni(sorgu)}`),
  });

  const kisiler = secenekler.data?.kisiler ?? [];
  const suzulenler = [
    ara.trim() === '' ? null : `"${ara.trim()}"`,
    suzgec.kisi === '' ? null : kisiler.find((k) => String(k.id) === suzgec.kisi)?.ad ?? 'Kişi',
    suzgec.koleksiyon === '' ? null : kolAdi(suzgec.koleksiyon),
    suzgec.baslangic === '' ? null : 'Başlangıç',
    suzgec.bitis === '' ? null : 'Bitiş',
  ].filter((x) => x !== null);

  // CSV süzgece uyan bütün satırlardır, yalnız ekrandaki sayfa değil.
  const indir = async () => {
    indiriliyorYaz(true);
    try {
      const t = await tumSatirlar<KmIzSatiri>('/kalite-merkezi/izler', suzme);
      csvIndir('kalite-kayitlari', CSV_BASLIKLARI, izCsvSatirlari(t.satirlar));
      if (t.kesik) bildir('bilgi', `CSV ilk ${CSV_AZAMI_SATIR.toLocaleString('tr-TR')} satırla sınırlandı; süzgeci daraltın.`);
    } catch (e) {
      bildir('hata', hataIletisi(e, 'CSV hazırlanamadı.'));
    } finally {
      indiriliyorYaz(false);
    }
  };

  return (
    <Kart
      baslik="Kalite kayıtları"
      sag={<Dugme simge="download" yukleniyor={indiriliyor} disabled={tersTarih || !liste.data?.toplam} onClick={() => { void indir(); }}>CSV indir</Dugme>}
    >
      <div className="tc-kmiz">
        <div className="tc-kmiz-suzgec">
          <Girdi etiket="Ara" type="search" placeholder="Kayıt no, alan veya değer" value={ara} onChange={(e) => { araYaz(e.target.value); sayfaYaz(1); }} />
          {/* Yalnız telefonda görünür (iz.css): süzgeçler kapalı gelir, liste ilk ekranda başlar. */}
          <Dugme simge="search" className="tc-kmiz-suzgec-ac" aria-expanded={acik} aria-controls={kimlik} onClick={() => { acikYaz(!acik); }}>
            {suzulenler.length === 0 ? 'Süzgeçler' : `Süzgeçler (${String(suzulenler.length)})`}
          </Dugme>
        </div>
        <div id={kimlik} className={acik ? 'tc-kmiz-suzgec' : 'tc-kmiz-suzgec tc-kmiz-suzgec-kapali'}>
          <Secim
            etiket="Kişi" bosSecenek="Hepsi" value={suzgec.kisi} onChange={(e) => { degistir({ kisi: e.target.value }); }}
            secenekler={kisiler.map((k) => ({ deger: String(k.id), baslik: k.ad }))}
          />
          <Secim
            etiket="Kayıt türü" bosSecenek="Hepsi" value={suzgec.koleksiyon} onChange={(e) => { degistir({ koleksiyon: e.target.value }); }}
            secenekler={(secenekler.data?.koleksiyonlar ?? []).map((k) => ({ deger: k, baslik: kolAdi(k) })).sort((a, b) => a.baslik.localeCompare(b.baslik, 'tr'))}
          />
          <Girdi etiket="Başlangıç" type="date" value={suzgec.baslangic} max={suzgec.bitis || undefined} onChange={(e) => { degistir({ baslangic: e.target.value }); }} />
          <Girdi etiket="Bitiş" type="date" value={suzgec.bitis} min={suzgec.baslangic || undefined} hata={tersTarih ? TERS_TARIH : undefined} onChange={(e) => { degistir({ bitis: e.target.value }); }} />
          <Dugme disabled={suzulenler.length === 0} onClick={() => { suzgecYaz(BOS); araYaz(''); sayfaYaz(1); }}><Simge ad="x" boyut="k" />Temizle</Dugme>
        </div>
        {!tersTarih && liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {!tersTarih && liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Kalite kayıtları alınamadı.')} yenile={() => { void liste.refetch(); }} />}
        {!tersTarih && liste.data && (
          <Tablo
            etiket="Kalite kayıtları" sutunlar={SUTUNLAR} satirlar={liste.data.satirlar} satirAnahtari={(x) => x.id} mesgul={liste.isPlaceholderData}
            bosMesaj={suzulenler.length === 0 ? 'Henüz değişiklik yok' : 'Bu süzgece uyan değişiklik yok'}
            sayfalama={{ sayfa: liste.data.sayfa, sayfaBoyu: liste.data.sayfaBoyu, toplam: liste.data.toplam, degistir: sayfaYaz }}
          />
        )}
      </div>
    </Kart>
  );
}
