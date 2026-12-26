import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type {
  AcikTeslim, AparatCevabi, EmirTakimListesi, EmirTakimOzetleriCevabi, HazirlanacaklarCevabi, KutuphaneCevabi, SeceneklerCevabi, TakimSatiri, TakimhaneOzeti,
} from '#paylasilan/sozlesme/takimhane.ts';
import { DurumKutusu, Dugme, Kart, Pencere, SayfaBasligi, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmirAparatlari } from './Aparat.tsx';
import { AcikTeslimler, CikisFormu, IadePenceresi, type IadeKaydi } from './CikisIade.tsx';
import { kutuphaneRaflari, referansKatalogu } from '../cnc-kurulum/disari.ts';
import { EmirListesi, type EmirSuzgeci } from './EmirListesi.tsx';
import { EmirTakimDuzenleyici, EmirTakimlari } from './EmirTakimlari.tsx';
import { aparatSatiri, kartTeslimleri } from './envanter.ts';
import { useGenis } from './genis.ts';
import { BAGSIZ_RAF, kutuphaneSatirlari, type KutuphaneSatiri } from './kutuphane.ts';
import { kartliReferansRaflari } from './referans.ts';
import { BaglaPenceresi, GirisPenceresi, KartAcPenceresi, KutuphaneListesi, type PencereTuru } from './Kutuphane.tsx';
import { BekleyenIadeCipi, KonumOzeti, KritikListe } from './Parcalar.tsx';
import { useTasima } from './Tasima.tsx';
import { TopluGiris } from './Toplu.tsx';
import { TakimAyrinti } from './TakimAyrinti.tsx';
import './takimhane.css';


function useTakimlar() {
  return useQuery({ queryKey: anahtarlar.takimlar, queryFn: () => api.get<{ takimlar: TakimSatiri[] }>('/takimhane/takimlar') });
}

// Çıkış ve iade aparatı da kapsar (3651): aparat satırı takım satırı biçimine çevrilir, kategorisi "Aparat"tır; ayrı bir form yoktur.
const aparatTakim = (a: AparatCevabi['satirlar'][number]): TakimSatiri => ({
  kartKimlik: a.kartKimlik, kod: a.kod, ad: a.ad, kategori: 'Aparat', sinif: 'diger', capMm: null, kesiciSayisi: null, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: a.rafKodu, konumlar: a.konumlar, toplam: a.toplam, kritikSeviye: null,
  kullanilabilir: a.serbest, saglam: (a.konumlar.raf ?? 0) + (a.konumlar.tezgah ?? 0) + (a.konumlar.kisi ?? 0), tasinabilir: a.tasinabilir,
  kutuphaneKimligi: null, kartDurumu: 'aktif', gozler: [], omurYuzde: null,
});

// Teslim et (çıkış) ve teslim al (iade) kayıtları; Çıkış ve iade ekranı ile Envanter aynı yolu kullanır (4090).
type CikisGirdisi = { kartKimlik: number; adet: number; alici: string; emir: string; goz: string };
function useTeslim({ cikti, alindi }: { cikti: (g: CikisGirdisi) => void; alindi: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const yenile = () => { void istemci.invalidateQueries({ queryKey: ['takimhane'] }); };
  const cikis = useMutation({
    mutationFn: (g: CikisGirdisi) => {
      const istekKimligi = yeniIstekKimligi();
      const [tur, id] = g.alici.split(':');
      return api.post('/takimhane/cikis', {
        kartKimlik: g.kartKimlik, adet: g.adet, kisiId: tur === 'k' ? Number(id) : null, istasyonId: tur === 'i' ? Number(id) : null,
        uretimEmriId: g.emir === '' ? null : Number(g.emir), konumKimligi: g.goz === '' ? null : Number(g.goz), istekKimligi,
      }, { istekKimligi });
    },
    onSuccess: (_c, g) => { cikti(g); bildirim.bildir('tamam', 'Çıkış kaydedildi; alan kabul edince teslim tamamlanır.'); yenile(); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Çıkış kaydedilemedi.')); },
  });
  const iadeAl = useMutation({
    mutationFn: (g: IadeKaydi & { teslim: AcikTeslim }) => {
      const istekKimligi = yeniIstekKimligi();
      return api.post('/takimhane/iade', {
        kartKimlik: g.teslim.kartKimlik, konumKimligi: g.teslim.konumKimligi, adet: g.adet, durum: g.durum, neden: g.neden, sonuc: g.sonuc, istekKimligi,
      }, { istekKimligi });
    },
    onSuccess: () => { alindi(); bildirim.bildir('tamam', 'İade alındı.'); yenile(); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'İade alınamadı.')); },
  });
  return { cikis, iadeAl };
}

// Teslim et ve teslim al için alan ve emir seçenekleri (yalnız takımhane çıkış-iade yetkisinde istenir).
function useSecenekler(acik: boolean) {
  const q = useQuery({ queryKey: [...anahtarlar.ozet, 'secenekler'], enabled: acik, queryFn: () => api.get<SeceneklerCevabi>('/takimhane/secenekler') });
  const alicilar = q.data ? [
    ...q.data.kisiler.map((k) => ({ deger: `k:${String(k.id)}`, baslik: k.ad })),
    ...q.data.istasyonlar.map((i) => ({ deger: `i:${String(i.id)}`, baslik: i.ad })),
  ] : [];
  const emirler = (q.data?.emirler ?? []).map((e) => ({ deger: String(e.id), baslik: `${e.emirNo} · ${e.parca}` }));
  return { ...q, alicilar, emirler };
}

// Teslim et, teslim al ve teslimdekiler listesi bulunulan ekranda pencerede açılır (4090-2: ayrı Çıkış ve iade sayfası yok).
// Seçili kart (satırdan) ya da emirle gelen kart ön seçilir; seçilmemişse bütün takım ve aparatlar listelenir.
type CikisIstegi = { takimlar: readonly TakimSatiri[] | null; kart: number | null; emir: string };
export function useTeslimPencereleri(yetkili: boolean) {
  const takimSorgusu = useTakimlar();
  const aparatSorgusu = useQuery({ queryKey: anahtarlar.aparat, queryFn: () => api.get<AparatCevabi>('/takimhane/aparat') });
  const teslimSorgusu = useQuery({ queryKey: anahtarlar.acikTeslimler, queryFn: () => api.get<{ teslimler: AcikTeslim[] }>('/takimhane/teslimdekiler') });
  const secenekler = useSecenekler(yetkili);
  const [cikis, cikisYaz] = useState<CikisIstegi | null>(null);
  const [iade, iadeYaz] = useState<AcikTeslim | null>(null);
  const [liste, listeYaz] = useState(false);
  const [son, sonYaz] = useState<number[]>([]);
  const { cikis: cikisKaydi, iadeAl } = useTeslim({
    cikti: (g) => { sonYaz((x) => [g.kartKimlik, ...x.filter((k) => k !== g.kartKimlik)].slice(0, 5)); cikisYaz(null); },
    alindi: () => { iadeYaz(null); },
  });
  const tumu = useMemo(
    () => [...takimSorgusu.data?.takimlar ?? [], ...(aparatSorgusu.data?.satirlar ?? []).map(aparatTakim)],
    [takimSorgusu.data, aparatSorgusu.data],
  );
  const teslimler = teslimSorgusu.data?.teslimler ?? [];
  const bekliyor = secenekler.isPending || takimSorgusu.isPending || aparatSorgusu.isPending;
  const hata = secenekler.error ?? takimSorgusu.error ?? aparatSorgusu.error;
  const iadeKarti = iade === null ? null : tumu.find((x) => x.kartKimlik === iade.kartKimlik) ?? null;
  const formTakimlari = cikis?.takimlar ?? tumu;
  const pencereler = (
    <>
      <Pencere acik={cikis !== null} kapat={() => { cikisYaz(null); }} baslik="Teslim et" tur="orta">
        {cikis && (
          bekliyor ? <DurumKutusu durum="yukleniyor" />
            : hata ? <DurumKutusu durum="hata" hata={hata} mesaj="Alanlar yüklenemedi." yenile={() => { void secenekler.refetch(); void takimSorgusu.refetch(); void aparatSorgusu.refetch(); }} />
              : (
                <CikisFormu
                  key={`${String(cikis.kart)}-${cikis.emir}`} takimlar={formTakimlari} son={son.flatMap((id) => formTakimlari.filter((t) => t.kartKimlik === id))}
                  alicilar={secenekler.alicilar} emirler={secenekler.emirler} ilkKart={cikis.kart} ilkEmir={cikis.emir} gonder={(g) => { cikisKaydi.mutate(g); }}
                />
              )
        )}
      </Pencere>
      <Pencere acik={liste} kapat={() => { listeYaz(false); }} baslik="Teslimdekiler" tur="yan">
        {teslimSorgusu.isError ? <DurumKutusu durum="hata" hata={teslimSorgusu.error} mesaj="Teslimdekiler yüklenemedi." yenile={() => { void teslimSorgusu.refetch(); }} />
          : <AcikTeslimler teslimler={teslimler} iade={(t) => { listeYaz(false); iadeYaz(t); }} />}
      </Pencere>
      <IadePenceresi
        key={iade === null ? 'kapali' : `${String(iade.konumKimligi)}-${String(iade.kartKimlik)}`} teslim={iade}
        aparat={iadeKarti?.kategori === 'Aparat'} yenidenBilenir={iadeKarti?.yenidenBilenir ?? true}
        kapat={() => { iadeYaz(null); }} onayla={(g) => { if (iade) iadeAl.mutate({ teslim: iade, ...g }); }}
      />
    </>
  );
  return {
    teslimler, pencereler,
    teslimDurumu: { isPending: teslimSorgusu.isPending, isError: teslimSorgusu.isError, error: teslimSorgusu.error, yenile: () => { void teslimSorgusu.refetch(); } },
    teslimEt: (t: TakimSatiri) => { cikisYaz({ takimlar: [t], kart: t.kartKimlik, emir: '' }); },
    cikisAc: (kart: number | null = null, emir = '') => { cikisYaz({ takimlar: null, kart, emir }); },
    teslimAl: iadeYaz,
    // Emirden gelen İade: kartın ilk açık teslimi; yoksa (alan henüz kabul etmedi) liste açılır.
    kartIadesi: (kart: number) => { const t = teslimler.find((x) => x.kartKimlik === kart); if (t) iadeYaz(t); else listeYaz(true); },
    listeAc: () => { listeYaz(true); },
  };
}

// Takımhane listesi = CNC kütüphanesi (hazır katalog + atölyenin eklediği kalemler) ile stok kartlarının birleşimi.
function useKutuphane() {
  const takimlar = useTakimlar();
  const kutuphane = useQuery({ queryKey: anahtarlar.kutuphane, queryFn: () => api.get<KutuphaneCevabi>('/takimhane/kutuphane') });
  const raflar = useMemo(() => {
    if (!kutuphane.data) return null;
    const temel = kutuphaneRaflari(kutuphane.data.ozelKalemler);
    if (!takimlar.data) return temel;
    // Referans kütüphanesinden kart açılan takım CNC raflarında yok; stok listesinde kaybolmasın diye kendi rafında durur.
    const bilinen = new Set(temel.flatMap((r) => r.kalemler.map((k) => k.kimlik)));
    return [...temel, ...kartliReferansRaflari(referansKatalogu(), takimlar.data.takimlar, bilinen)];
  }, [kutuphane.data, takimlar.data]);
  const satirlar = useMemo(() => (raflar && takimlar.data ? kutuphaneSatirlari(raflar, takimlar.data.takimlar) : null), [raflar, takimlar.data]);
  return {
    satirlar, takimlar: takimlar.data?.takimlar ?? null, ozelKalemler: kutuphane.data?.ozelKalemler ?? [],
    isPending: takimlar.isPending || kutuphane.isPending, isError: takimlar.isError || kutuphane.isError, error: takimlar.error ?? kutuphane.error,
    refetch: () => { void takimlar.refetch(); void kutuphane.refetch(); },
  };
}

// Ana ekran (4090 Envanter): önce neresi sıkıştı (kritik liste, nerede), altında takım ve aparat tek listede; satırdan teslim et ve
// teslim al. Seçilen satırın ayrıntısı masaüstünde sağda, daha darda yan pencerede: nerede, ne zamandır.
export function TakimhaneGenel() {
  const yetki = useYetki();
  const genis = useGenis();
  const ozet = useQuery({ queryKey: anahtarlar.ozet, queryFn: () => api.get<TakimhaneOzeti>('/takimhane/ozet') });
  const k = useKutuphane();
  const aparat = useQuery({ queryKey: anahtarlar.aparat, queryFn: () => api.get<AparatCevabi>('/takimhane/aparat') });
  const teslimYetkisi = yetki.var('takimhane.cikis-iade');
  const t = useTeslimPencereleri(teslimYetkisi);
  const tasima = useTasima();
  const git = useNavigate();
  // 4090-5: kart -> listesinde olduğu ilk gönderilmemiş açık emir (satırdaki Hazırla oraya gider).
  const hazirlanacaklar = useQuery({ queryKey: anahtarlar.hazirlanacaklar, enabled: teslimYetkisi, queryFn: () => api.get<HazirlanacaklarCevabi>('/takimhane/hazirlanacaklar') });
  const hazirlanacakEmir = useMemo(() => {
    const m = new Map<number, number>();
    for (const e of hazirlanacaklar.data?.emirler ?? []) for (const k of e.kartlar) if (!m.has(k)) m.set(k, e.id);
    return m;
  }, [hazirlanacaklar.data]);
  const hazirlanacakKartlar = useMemo(() => new Set(hazirlanacakEmir.keys()), [hazirlanacakEmir]);
  const [acik, acikYaz] = useState<KutuphaneSatiri | null>(null);
  const [pencere, pencereYaz] = useState<{ tur: 'giris' | 'bagla'; takim: TakimSatiri } | null>(null);
  const [kartAcilacak, kartAcilacakYaz] = useState<KutuphaneSatiri | null>(null);
  const [toplu, topluYaz] = useState(false);
  const satirlar = useMemo(
    () => (k.satirlar && aparat.data ? [...k.satirlar, ...aparat.data.satirlar.map((a) => aparatSatiri(aparatTakim(a)))] : null),
    [k.satirlar, aparat.data],
  );
  const teslimler = t.teslimler;
  const ac = (s: KutuphaneSatiri, tur: PencereTuru) => {
    if (tur === 'kart-ac') kartAcilacakYaz(s);
    else if (!s.takim) return;
    else if (tur === 'teslim-et') t.teslimEt(s.takim);
    else if (tur === 'hazirla') {
      const emir = hazirlanacakEmir.get(s.takim.kartKimlik);
      if (emir !== undefined) void git(`/takimhane/emirler?emir=${String(emir)}`);
    }
    else if (tur === 'teslim-al') {
      // Tek açık teslim doğrudan alınır; birden çoksa hangisinin alınacağı ayrıntıda seçilir.
      const acikTeslimler = kartTeslimleri(teslimler, s.takim.kartKimlik);
      if (acikTeslimler.length === 1 && acikTeslimler[0]) t.teslimAl(acikTeslimler[0]); else acikYaz(s);
    } else pencereYaz({ tur, takim: s.takim });
  };

  if (ozet.isPending || k.isPending || aparat.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ozet.isError || k.isError || aparat.isError || !ozet.data || !satirlar || !k.takimlar) {
    return <DurumKutusu durum="hata" hata={ozet.error ?? k.error ?? aparat.error} mesaj="Takımhane yüklenemedi." yenile={() => { void ozet.refetch(); k.refetch(); void aparat.refetch(); }} />;
  }
  const o = ozet.data;
  const kartli = satirlar.filter((s) => s.takim !== null).length;
  // Kayıt değişince (teslim, iade) ayrıntı güncel satırı gösterir.
  const seciliSatir = acik === null ? null : satirlar.find((s) => s.anahtar === acik.anahtar) ?? acik;
  // Kritik listeden açılan kartın kütüphane satırı (çizimi için); kütüphanede yoksa yalnız kart gösterilir.
  const takimAc = (k: TakimSatiri) => {
    acikYaz(satirlar.find((s) => s.takim?.kartKimlik === k.kartKimlik)
      ?? { anahtar: `t:${String(k.kartKimlik)}`, raf: BAGSIZ_RAF, rafAnahtari: null, kimlik: null, ad: k.ad, kod: k.kod, takim: k, ornek: false });
  };
  const islem = { teslimler, teslimEt: t.teslimEt, teslimAl: t.teslimAl, tasi: tasima.tasi };
  return (
    <div className="tc-tkm-yigin">
      <SayfaBasligi
        baslik="Takımhane" simge="tool"
        ek={<BekleyenIadeCipi sayi={o.bekleyenIade} ac={t.listeAc} />}
        // Ortak başlık telefonda simgeli düğmenin metnini gizler; burada düğme metniyle görünsün diye dar ekranda simge verilmez.
        birincil={teslimYetkisi ? { etiket: 'Çıkış yap', simge: genis ? 'truck' : undefined, yap: () => { t.cikisAc(); } } : undefined}
      />
      <div className="tc-tkm-ust-yatay">
        <Kart baslik="Şu an nerede" simge="pin"><KonumOzeti konumlar={o.konumlar} /></Kart>
        <Kart baslik="Önce bunlar" simge="alert" baslikEki={<span className="tc-tkm-soluk">{o.kritik} kritik · {o.sifir} stok yok</span>}>
          <KritikListe takimlar={k.takimlar} ac={takimAc} toplam={o.kritik + o.sifir} />
        </Kart>
      </div>
      <div className="tc-tkm-envanter" data-yan={genis && seciliSatir ? '' : undefined}>
        <Kart
          baslik="Envanter" simge="list" baslikEki={<span className="tc-tkm-soluk">{satirlar.length} kalem · {kartli} kartlı</span>}
          sag={yetki.var('stok.giris') ? <Dugme simge="file" onClick={() => { topluYaz(true); }}>Excel'den giriş</Dugme> : undefined}
        >
          <KutuphaneListesi satirlar={satirlar} satirSec={acikYaz} ac={ac} hazirlanacak={hazirlanacakKartlar} />
        </Kart>
        <TakimAyrinti satir={seciliSatir} ozelKalemler={k.ozelKalemler} kapat={() => { acikYaz(null); }} islem={islem} yerinde={genis} />
      </div>
      {t.pencereler}
      {tasima.pencere}
      {/* Açılış ve sayım toplu girişi (3762): Excel satır satır ön izlenir; boş göz açılış, dolu göz kör sayım. Tek satır için listedeki düğme. */}
      <Pencere acik={toplu} kapat={() => { topluYaz(false); }} baslik="Excel'den açılış ve sayım" tur="orta">
        {toplu && <TopluGiris kalemler={satirlar} />}
      </Pencere>
      <GirisPenceresi
        key={pencere?.tur === 'giris' ? `g-${String(pencere.takim.kartKimlik)}` : 'g'}
        takim={pencere?.tur === 'giris' ? pencere.takim : null} kapat={() => { pencereYaz(null); }}
      />
      <BaglaPenceresi
        key={pencere?.tur === 'bagla' ? `b-${String(pencere.takim.kartKimlik)}` : 'b'}
        takim={pencere?.tur === 'bagla' ? pencere.takim : null} kalemler={satirlar} kapat={() => { pencereYaz(null); }}
      />
      <KartAcPenceresi key={kartAcilacak?.anahtar ?? 'k'} satir={kartAcilacak} kapat={() => { kartAcilacakYaz(null); }} />
    </div>
  );
}

// Emrin takım listesi: eksik takım emir başlamadan görünür; yalnız uyarır, başlatmayı engellemez. Takımhane yetkisi olan listeyi düzenler.
export function EmirTakimlariSayfasi() {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const yetki = useYetki();
  const emirler = useQuery({ queryKey: anahtarlar.emirOzetleri, queryFn: () => api.get<EmirTakimOzetleriCevabi>('/takimhane/emirler') });
  const takimlar = useTakimlar();
  // Envanter satırındaki Hazırla emri adresle getirir (?emir=).
  const [adres, adresYaz] = useSearchParams();
  const emirId = adres.get('emir') ?? '';
  const emirYaz = (id: string) => { adresYaz(id === '' ? {} : { emir: id }); duzenYaz(false); };
  const [duzen, duzenYaz] = useState(false);
  // Süzgeç sayfadadır: emirden listeye dönünce kalır.
  const [suzgec, suzgecYaz] = useState<EmirSuzgeci>('tumu');
  const liste = useQuery({
    queryKey: anahtarlar.emirListesi(emirId), enabled: emirId !== '',
    queryFn: () => api.get<EmirTakimListesi>(`/takimhane/emirler/${emirId}/takimlar`),
  });
  // Cevap isteğin gittiği emrindir: istek sürerken sayfa öteki emre geçmiş olabilir.
  const emrinCevabi = async (istek: Promise<EmirTakimListesi>) => ({ id: emirId, c: await istek });
  const yenile = ({ id, c }: { id: string; c: EmirTakimListesi }) => {
    istemci.setQueryData(anahtarlar.emirListesi(id), c);
    void istemci.invalidateQueries({ queryKey: ['takimhane'], predicate: (q) => q.queryKey[1] !== 'emir' });
  };
  const kaydet = useMutation({
    mutationFn: (satirlar: { cep: string; kartKimlik: number; adet: number }[]) => {
      const istekKimligi = yeniIstekKimligi();
      return emrinCevabi(api.post<EmirTakimListesi>(`/takimhane/emirler/${emirId}/takimlar`, { satirlar }, { istekKimligi }));
    },
    onSuccess: (s) => { yenile(s); if (s.id === emirId) duzenYaz(false); bildirim.bildir('tamam', 'Takım listesi kaydedildi.'); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Takım listesi kaydedilemedi.')); },
  });
  // 4090-5 Hazırla: set toplandı işareti, sonra tezgâha tek tuşla gönderim (emre bağlı Takımhane çıkışı; tezgâh alınca stok yürür).
  const hazirla = useMutation({
    mutationFn: () => emrinCevabi(api.post<EmirTakimListesi>(`/takimhane/emirler/${emirId}/hazirla`, {}, { istekKimligi: yeniIstekKimligi() })),
    onSuccess: (s) => { yenile(s); bildirim.bildir('tamam', 'Takımlar hazırlandı.'); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Hazırlandı işareti konamadı.')); void liste.refetch(); },
  });
  const gonder = useMutation({
    mutationFn: (surum: number) => {
      const istekKimligi = yeniIstekKimligi();
      return emrinCevabi(api.post<EmirTakimListesi>(`/takimhane/emirler/${emirId}/tezgaha-gonder`, { surum, istekKimligi }, { istekKimligi }));
    },
    onSuccess: (s) => { yenile(s); bildirim.bildir('tamam', `Takımlar ${s.c.istasyon} tezgâhına gönderildi; tezgâh alınca stoğa geçer.`); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Takımlar gönderilemedi.')); void liste.refetch(); },
  });
  const duzenlenir = yetki.var('takimhane.cikis-iade') && takimlar.data !== undefined;
  const t = useTeslimPencereleri(yetki.var('takimhane.cikis-iade'));
  return (
    <div className="tc-tkm-yigin">
      <SayfaBasligi baslik="Emir takımları" simge="tool" geri={emirId === '' ? undefined : { etiket: 'Bütün emirler', yap: () => { emirYaz(''); } }} />
      {emirler.isError && <DurumKutusu durum="hata" hata={emirler.error} mesaj="Emirler yüklenemedi." yenile={() => { void emirler.refetch(); }} />}
      {emirler.isPending && <DurumKutusu durum="yukleniyor" />}
      {emirler.data && (
        <Kart baslik={emirId === '' ? 'Açık emirler' : 'Emir'} simge="list">
          {emirId === '' ? <EmirListesi emirler={emirler.data.emirler} suzgec={suzgec} suzgecYaz={suzgecYaz} sec={(id) => { emirYaz(String(id)); }} /> : (
            <Secim
              etiket="Üretim emri" value={emirId} onChange={(e) => { emirYaz(e.target.value); }} bosSecenek="Emir seçin"
              secenekler={emirler.data.emirler.map((e) => ({ deger: String(e.id), baslik: `${e.emirNo} · ${e.parca}` }))}
            />
          )}
        </Kart>
      )}
      {liste.isError && <DurumKutusu durum="hata" hata={liste.error} mesaj="Takım listesi yüklenemedi." yenile={() => { void liste.refetch(); }} />}
      {liste.data && (duzen && takimlar.data ? (
        <Kart baslik={`${liste.data.emirNo} takım listesi`} simge="edit">
          <EmirTakimDuzenleyici key={emirId} liste={liste.data} takimlar={takimlar.data.takimlar} mesgul={kaydet.isPending} vazgec={() => { duzenYaz(false); }} kaydet={(s) => { kaydet.mutate(s); }} />
        </Kart>
      ) : (
        <Kart sag={duzenlenir ? <Dugme simge="edit" onClick={() => { duzenYaz(true); }}>{liste.data.satirlar.length === 0 ? 'Liste gir' : 'Düzenle'}</Dugme> : undefined}>
          {liste.data.satirlar.length === 0 ? <p className="tc-tkm-bos">Bu emir için takım listesi girilmemiş.</p> : (
            <EmirTakimlari
              liste={liste.data} mesgul={hazirla.isPending || gonder.isPending}
              hazirla={yetki.var('takimhane.cikis-iade') ? () => { hazirla.mutate(); } : undefined}
              gonder={yetki.var('takimhane.cikis-iade') ? (surum) => { gonder.mutate(surum); } : undefined}
            />
          )}
        </Kart>
      ))}
      {emirId !== '' && <EmirAparatlari emirId={emirId} cikar={(kart) => { t.cikisAc(kart, emirId); }} iade={t.kartIadesi} />}
      {t.pencereler}
    </div>
  );
}
