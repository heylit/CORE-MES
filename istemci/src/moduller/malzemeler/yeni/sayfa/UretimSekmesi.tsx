import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { ParcaSopCevabi } from '#paylasilan/sozlesme/proses-sop.ts';
import { URETIM_EMRI_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import type { ADIMLI_OKUMA_ISLEMLERI as SUNUCUDAKI_LISTE, AdimliEmirOzeti, AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, GitBaglantisi, IsaretKutusu, Kart, Rozet, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { ilerlemeyeGirer, ustKayitAdetMetni, ustKayitAgaci } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';

type Revizyon = UrunRevizyonlariCevabi['revizyonlar'][number];
type RotaSatiri = UrunRevizyonlariCevabi['rotalar'][number] & { yururlukte: Revizyon | null; acik: Revizyon | null };

const REVIZYON_DURUMU: Readonly<Record<Revizyon['durum'], { ad: string; ton: RozetTonu }>> = {
  taslak: { ad: 'Taslak', ton: 'pasif' },
  onay_bekliyor: { ad: 'Onay bekliyor', ton: 'uyari' },
  onayli: { ad: 'Onaylı', ton: 'bilgi' },
  yururlukte: { ad: 'Yürürlükte', ton: 'tamam' },
  iptal: { ad: 'İptal', ton: 'pasif' },
};

const tarih = (z: string | null): string => (z === null ? '—' : new Date(z).toLocaleDateString('tr-TR'));

const SUTUNLAR: readonly Sutun<RotaSatiri>[] = [
  { anahtar: 'ad', baslik: 'Rota', hucre: (r) => <span>{r.ad}{r.standart && <> <Rozet ton="bilgi">Standart</Rozet></>}</span> },
  { anahtar: 'turler', baslik: 'Emir türleri', kartta: true, hucre: (r) => (r.emirTurleri.length === 0 ? '—' : r.emirTurleri.map((t) => EMIR_TURU_ADLARI[t]).join(', ')) },
  { anahtar: 'yururlukte', baslik: 'Yürürlükte', kirilmaz: true, hucre: (r) => (r.yururlukte === null ? '—' : `Rev ${r.yururlukte.harf} · ${tarih(r.yururlukte.yururlugeAlma)}`) },
  {
    anahtar: 'acik', baslik: 'Açık revizyon', kirilmaz: true,
    hucre: (r) => (r.acik === null ? '—' : <span>Rev {r.acik.harf} <Rozet ton={REVIZYON_DURUMU[r.acik.durum].ton}>{REVIZYON_DURUMU[r.acik.durum].ad}</Rozet></span>),
  },
];

const ROTA_OKUMA = ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz'] as const;
// Emir listesi ucunun okuma kümesi; tip sunucudaki listeye bağlar (istemci sözleşmeden değer ithal etmez).
const ADIMLI_OKUMA_ISLEMLERI: typeof SUNUCUDAKI_LISTE = ['sayfa.uretim-emirleri', 'sayfa.rota', ...URETIM_EMRI_YAZMA_ISLEMLERI, 'uretim-emirleri.fason', 'plan.yaz'];

type EmirSatiri = { emir: AdimliEmirOzeti; derinlik: number };

// 4384: partilere dağıtılmış ana emir (üst kayıt) Üretim Emirleri'ndeki gibi: adedi "N parti, X adet", partileri hemen altında; kendi adımları
// çalışmadığı için adım sütunu boş.
const EMIR_SUTUNLARI: readonly Sutun<EmirSatiri>[] = [
  {
    anahtar: 'no', baslik: 'Emir', mono: true, kirilmaz: true,
    hucre: ({ emir: e, derinlik }) => (
      <span className="tc-ms-emir-no" data-derinlik={derinlik > 0 ? String(Math.min(derinlik, 2)) : undefined}>
        {derinlik > 0 && <Simge ad="layers" boyut="k" />}
        <GitBaglantisi to={`/uretim-emirleri/${String(e.id)}`}>{e.emirNo}</GitBaglantisi>
      </span>
    ),
  },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: ({ emir: e }) => ustKayitAdetMetni(e) ?? e.adet.toLocaleString('tr-TR') },
  {
    anahtar: 'ilerleme', baslik: 'Adım', kirilmaz: true, kartta: true,
    hucre: ({ emir: e }) => (e.adimSayisi === 0 || !ilerlemeyeGirer(e) ? '—' : `${String(e.tamamAdim)} / ${String(e.adimSayisi)}`),
  },
  { anahtar: 'teslim', baslik: 'Teslim', kirilmaz: true, hucre: ({ emir: e }) => tarih(e.teslim) },
  { anahtar: 'durum', baslik: 'Durum', hucre: ({ emir: e }) => <Rozet ton={EMIR_DURUMU[e.durum].ton}>{EMIR_DURUMU[e.durum].etiket}</Rozet> },
];

// Sekmeyi Reçete ve Rota'yı, üretim emirlerini ya da parça SOP'sini okuyan görür (o modüllerin okuma işlemleri; ekran gizler, uçlar kendi listesiyle denetler).
export function useRotaOkur(): boolean {
  return useYetki().herhangi(...ROTA_OKUMA, ...ADIMLI_OKUMA_ISLEMLERI, 'proses.oku');
}

// Malzeme sayfasının Üretim sekmesi (3839, 3855): ürünün rotaları (Ürün ve rotalar ekranıyla aynı uç) ve üretim emirleri (emir listesinin
// ucu, kart no süzgeciyle). Modül kat kuralı gereği ekran burada, veri kendi modülünün ucundan; düzenleme kendi ekranlarında.
export function UretimSekmesi({ urunId }: { urunId: number }) {
  const y = useYetki();
  const rotaOkur = y.herhangi(...ROTA_OKUMA);
  const emirOkur = y.herhangi(...ADIMLI_OKUMA_ISLEMLERI);
  const sopOkur = y.herhangi('proses.oku');
  return (
    <>
      {sopOkur && <Sop urunId={urunId} />}
      {rotaOkur && <Rotalar urunId={urunId} />}
      {emirOkur && <Emirler urunId={urunId} />}
    </>
  );
}

// 3957: parçanın SOP'si Proses'tedir; kart yalnız özetini ve oraya geçişi gösterir (talimata SOP sayfasından geçilir).
function Sop({ urunId }: { urunId: number }) {
  const s = useQuery({ queryKey: ['malzemeler', 'sayfa', 'sop', urunId], queryFn: () => api.get<ParcaSopCevabi>(`/proses/sop?malzemeNo=${String(urunId)}`) });
  const git = <GitBaglantisi to={`/proses/sop?malzemeNo=${String(urunId)}`}>SOP'yi aç</GitBaglantisi>;
  if (s.isPending) return <Kart baslik="SOP" simge="book"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (s.isError) return <Kart baslik="SOP" simge="book"><DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'SOP alınamadı')} yenile={() => { void s.refetch(); }} /></Kart>;
  const { rota, operasyonlar } = s.data;
  const eksik = operasyonlar.filter((o) => o.kaynak === 'yok' && !o.fason).length;
  const taslak = operasyonlar.filter((o) => o.taslak !== null).length;
  return (
    <Kart baslik="SOP" simge="book" sag={git}>
      {rota === null ? <DurumKutusu durum="bos" mesaj="Yürürlükte rota yok; SOP rotanın operasyonlarından kurulur." /> : (
        <div className="tc-ms-sop">
          <span>Rota rev {rota.revizyon} · {operasyonlar.length} operasyon</span>
          {eksik > 0 ? <Rozet ton="uyari">{eksik} operasyonda talimat yok</Rozet> : <Rozet ton="tamam">Her operasyonun talimatı var</Rozet>}
          {taslak > 0 && <Rozet ton="bilgi">{taslak} taslak talimat</Rozet>}
        </div>
      )}
    </Kart>
  );
}

function Rotalar({ urunId }: { urunId: number }) {
  const s = useQuery({ queryKey: ['malzemeler', 'sayfa', 'rota', urunId], queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunId)}`) });
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Rotalar alınamadı')} yenile={() => { void s.refetch(); }} />;
  const satirlar: RotaSatiri[] = s.data.rotalar.map((r) => {
    const l = s.data.revizyonlar.filter((v) => v.rotaId === r.id);
    return {
      ...r,
      yururlukte: l.find((v) => v.durum === 'yururlukte') ?? null,
      acik: l.find((v) => v.durum === 'taslak' || v.durum === 'onay_bekliyor' || v.durum === 'onayli') ?? null,
    };
  });
  return (
    <Kart baslik="Rotalar" simge="route" sag={<GitBaglantisi to="/recete-rota/schema">Reçete ve Rota'da aç</GitBaglantisi>}>
      <Tablo etiket="Rotalar" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(r) => r.id} bosMesaj="Bu ürünün rotası yok." />
    </Kart>
  );
}

// Açık emirler önce; biten ve iptal emirler "Bitenler de" ile aynı uçtan (kapsam=hepsi) gelir.
function Emirler({ urunId }: { urunId: number }) {
  const [hepsi, hepsiYaz] = useState(false);
  const s = useQuery({
    queryKey: ['malzemeler', 'sayfa', 'emirler', urunId, hepsi],
    queryFn: () => api.get<AdimliListeCevabi>(`/adimli-emirler?malzemeNo=${String(urunId)}${hepsi ? '&kapsam=hepsi' : ''}`),
  });
  return (
    <Kart baslik="Üretim emirleri" simge="list" sag={<GitBaglantisi to="/uretim-emirleri">Üretim emirlerinde aç</GitBaglantisi>}>
      <IsaretKutusu etiket="Bitenler de" checked={hepsi} onChange={(e) => { hepsiYaz(e.target.checked); }} />
      {s.isPending ? <DurumKutusu durum="yukleniyor" />
        : s.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Üretim emirleri alınamadı')} yenile={() => { void s.refetch(); }} />
        : <Tablo etiket="Üretim emirleri" sabitSira sutunlar={EMIR_SUTUNLARI} satirlar={ustKayitAgaci(s.data.emirler)} satirAnahtari={(r) => r.emir.id} bosMesaj={hepsi ? 'Bu ürünün üretim emri yok.' : 'Bu ürünün açık üretim emri yok.'} />}
    </Kart>
  );
}
