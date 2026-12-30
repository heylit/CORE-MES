import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { Proje, ProjeDurumu, SiparisProjeleriCevabi, SiparistenProjeGovdesi } from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, Dugme, DurumKutusu, FormKarti, Girdi, HizliGirdi, Kart, KayitHatasi, OzetliForm, Pencere, Rozet, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { bugun, tarihMetni } from './gorunum.ts';
import { altParcalilar } from './AltParcaSecimi.tsx';
import { acilacaklar, AcilisTablosu, DagitimUyarisi, EksikEmirPenceresi, useEksikleriAc, useSiparisAcilisi } from './SiparisAcilisi.tsx';

// Proje no sınırı Projeler sözleşmesindeki PROJE_KODU_EN_COK'tur (istemci sözleşmeden değer ithal etmez); aşan girdiyi sunucu reddeder.
const PROJE_KODU_EN_COK = 24;
const AD_EN_COK = 200;

// Projeler ucunun okuma kümesi (GET /projeler/siparis/:id); yetkisi olmayana bölüm hiç gösterilmez, 403 düşmez.
const PROJE_OKUMA = ['sayfa.projeler', 'projeler.oku'] as const;

const DURUM: Record<ProjeDurumu, { metin: string; ton: RozetTonu }> = {
  aktif: { metin: 'Aktif', ton: 'bilgi' },
  tamamlandi: { metin: 'Tamamlandı', ton: 'tamam' },
  iptal: { metin: 'İptal', ton: 'hata' },
};

const SUTUNLAR: Sutun<Proje>[] = [
  { anahtar: 'kod', baslik: 'Proje no', mono: true, kirilmaz: true, hucre: (p) => <Link to={`/projeler/${p.id}`}>{p.kod}</Link> },
  { anahtar: 'ad', baslik: 'Ad', hucre: (p) => p.ad },
  { anahtar: 'bitis', baslik: 'Bitiş', mono: true, kirilmaz: true, hucre: (p) => (p.bitis === null ? '—' : tarihMetni(p.bitis)) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (p) => <Rozet ton={DURUM[p.durum].ton}>{DURUM[p.durum].metin}</Rozet> },
];

// Proje ve emirler onayda kendiliğinden açılır; düğme yalnız eksik kalan varken çıkar (ayar kapalıyken ya da ayardan önce onaylanmış
// sipariş, iptal edilmiş emir) ve yalnız eksiğin adını taşır. Siparişe bilerek ikinci proje Projeler'den açılır.
const EMIR_ACMA = ['uretim-emirleri.emir-ac', 'rota.emre-kopyala'] as const;
export function SiparisProjeleri({ siparis }: { siparis: SiparisAyrintisi }) {
  const islemler = useOturum().data?.islemler ?? [];
  const okur = PROJE_OKUMA.some((i) => islemler.includes(i));
  const onayli = siparis.durum === 'onayli';
  const acabilir = islemler.includes('projeler.yaz') && onayli;
  const emirYetkisi = EMIR_ACMA.some((i) => islemler.includes(i));
  const [form, formYaz] = useState(false);
  // Dolu ise seçim penceresi açıktır; değeri düğmenin adıdır (açılıştan sonra düğme kalkar, pencere uyarıyı göstermek için kalır).
  const [secim, secimYaz] = useState<string | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.siparisProjeleri(siparis.id),
    queryFn: () => api.get<SiparisProjeleriCevabi>(`/projeler/siparis/${siparis.id}`),
    enabled: okur,
  });
  const acilis = useSiparisAcilisi(siparis.id, onayli || siparis.durum === 'kapandi');
  const eksikleriAc = useEksikleriAc(siparis.id);
  const acikProjeYok = acilis.data !== undefined && acilis.data.proje.id === null;
  const emirEksik = acilis.data !== undefined && acilacaklar(acilis.data).length > 0;
  // 5666: alt parçası olmayan emirler bugünkü gibi tek dokunuşla açılır.
  const altParcaVar = acilis.data !== undefined && altParcalilar(acilis.data.satirlar).length > 0;
  // Biten proje de siparişin projesidir: açılacak emir yoksa yenisi önerilmez. Liste gelmeden "projesiz" denmez.
  const projesiz = acikProjeYok && (!okur || (sorgu.data !== undefined && sorgu.data.projeler.every((p) => p.durum === 'iptal')));
  const eksikMetni = emirEksik ? (acikProjeYok ? 'Proje ve emirleri aç' : 'Eksik emirleri aç') : projesiz ? 'Proje aç' : null;
  const emirliSatirlar = (acilis.data?.satirlar ?? []).filter((s) => s.emir !== null || s.atlama !== null);
  if (!okur && acilis.data === undefined) return null;

  return (
    <Kart
      baslik="Proje ve emirler"
      sag={acabilir && eksikMetni !== null && (emirYetkisi || projesiz) ? (
        // Emir açma yetkisi olmayan kişi yalnız projeyi, numarasını yazarak açar.
        emirYetkisi
          ? <Dugme tur="birincil" simge="layers" yukleniyor={eksikleriAc.isPending} onClick={() => { if (altParcaVar) secimYaz(eksikMetni); else eksikleriAc.mutate({}); }}>{eksikMetni}</Dugme>
          : <Dugme simge="plus" onClick={() => formYaz(true)}>Proje aç</Dugme>
      ) : undefined}
    >
      <div className="tc-sp-yigin">
        {okur && (sorgu.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Projeler alınamadı')} yenile={() => { void sorgu.refetch(); }} />
          : (
            <Tablo
              etiket="Siparişin projeleri"
              sutunlar={SUTUNLAR}
              satirlar={sorgu.data?.projeler ?? []}
              satirAnahtari={(p) => p.id}
              mesgul={sorgu.isPending}
              bosMesaj={onayli ? 'Bu siparişten açılmış proje yok.' : 'Proje onaylı siparişten açılır.'}
            />
          ))}
        {eksikleriAc.isError && <p className="tc-sp-hata" role="alert">{hataIletisi(eksikleriAc.error, 'Proje ve emirler açılamadı.')}</p>}
        {acilis.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(acilis.error, 'Emirler alınamadı')} yenile={() => { void acilis.refetch(); }} />}
        <DagitimUyarisi satirlar={acilis.data?.satirlar ?? []} />
        {emirliSatirlar.length > 0 && <AcilisTablosu satirlar={acilis.data?.satirlar ?? []} emirli />}
      </div>
      {secim !== null && <EksikEmirPenceresi siparisId={siparis.id} siparisNo={siparis.no} metin={secim} kapat={() => secimYaz(null)} />}
      {form && <ProjeAcmaFormu siparis={siparis} kapat={() => formYaz(false)} />}
    </Kart>
  );
}

function ProjeAcmaFormu({ siparis, kapat }: { siparis: SiparisAyrintisi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kod, kodYaz] = useState('');
  // Projeler'deki yeni projeyle aynı öneri: müşterinin kısa adı ve sipariş no.
  const [oneri] = useState(() => [siparis.firmaAd === null ? null : kisaFirmaAdi(siparis.firmaAd), siparis.no].filter((x) => x !== null).join(' ').slice(0, AD_EN_COK));
  const [ad, adYaz] = useState(oneri);
  const [baslangic, baslangicYaz] = useState('');
  const [bitis, bitisYaz] = useState(siparis.termin ?? '');
  const [aciklama, aciklamaYaz] = useState('');
  // Pencere tek kimlik taşır: çift basış ya da kopan bağlantıdan sonraki yeniden deneme ikinci projeyi açmaz.
  const [istekKimligi] = useState(yeniIstekKimligi);
  const suruyor = useRef(false);
  // Sonucu bilinmeyen denemeden sonra gelen ret projenin açılmadığını göstermez.
  const [acilmisOlabilir, acilmisOlabilirYaz] = useState(false);
  const komut = useMutation({
    mutationFn: () => api.post<Proje>(`/projeler/siparisten/${siparis.id}/ac`, {
      kod, ad, baslangic: baslangic || null, bitis: bitis || null, aciklama: aciklama || null,
    } satisfies SiparistenProjeGovdesi, { istekKimligi }),
    onSuccess: (p) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisProjeleri(siparis.id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisAcilisi(siparis.id) });
      bildir('tamam', `${p.kod} projesi açıldı.`);
      kapat();
    },
    onError: (h) => {
      if (!yenidenDenenebilirMi(h)) return;
      acilmisOlabilirYaz(true);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisProjeleri(siparis.id) });
    },
    onSettled: () => { suruyor.current = false; },
  });
  const [hatalar, hatalarYaz] = useState<{ kod?: string | undefined; ad?: string | undefined }>({});
  const [hataNo, hataNoYaz] = useState(0);
  const [ilkHal] = useState(() => JSON.stringify([kod, ad, baslangic, bitis, aciklama]));
  const gonder = () => {
    const h = { kod: kod.trim() === '' ? 'Proje no yazın.' : undefined, ad: ad.trim() === '' ? 'Projenin adını yazın.' : undefined };
    hatalarYaz(h);
    if (h.kod !== undefined || h.ad !== undefined) { hataNoYaz((n) => n + 1); return; }
    if (suruyor.current) return;
    suruyor.current = true;
    komut.mutate();
  };

  return (
    <Pencere
      acik tur="yan" formlu kapat={kapat} simge="kanban" degisti={JSON.stringify([kod, ad, baslangic, bitis, aciklama]) !== ilkHal}
      baslik={`${siparis.no} siparişinden proje`} altBaslik="Müşteri siparişten gelir."
    >
      <OzetliForm
        ozet={{
          baslik: 'Yeni proje', sonuc: ad.trim() === '' ? 'Adsız proje' : ad,
          satirlar: [
            { ad: 'Müşteri', deger: siparis.firmaAd === null ? `Firma ${String(siparis.firmaId)}` : kisaFirmaAdi(siparis.firmaAd), varsayilan: 'siparişten' },
            { ad: 'Proje no', deger: kod.trim() === '' ? null : kod, zorunlu: true, git: 'kod' },
            { ad: 'Ad', deger: ad.trim() === '' ? null : ad === oneri ? 'önerildi' : 'yazıldı', zorunlu: true, varsayilan: ad === oneri ? 'siparişten' : false, git: 'ad' },
            { ad: 'Bitiş', deger: bitis === '' ? null : tarihMetni(bitis), varsayilan: bitis !== '' && bitis === siparis.termin ? 'siparişten' : false, git: 'bitis' },
          ],
        }}
        gonder={gonder} vazgec={kapat} suruyor={komut.isPending} hataNo={hataNo} kaydetAdi="Projeyi aç"
      >
        {komut.isError && (
          <KayitHatasi ileti={acilmisOlabilir && !yenidenDenenebilirMi(komut.error)
            ? 'Proje açılmış olabilir. Bu pencereyi kapatıp siparişin proje listesine bakın; yoksa yeniden açın.'
            : hataIletisi(komut.error, 'Proje açılamadı')} />
        )}
        <FormKarti simge="edit" baslik="Proje bilgileri">
          <div className="tc-ozf-alanlar">
            <div data-git="kod">
              <Girdi
                etiket="Proje no" required value={kod} maxLength={PROJE_KODU_EN_COK} autoComplete="off" hata={hatalar.kod}
                ipucu="Üretim emri numarasına girer; açıldıktan sonra değişmez."
                onChange={(e) => { kodYaz(e.target.value.toUpperCase()); hatalarYaz((h) => ({ ...h, kod: undefined })); }}
              />
            </div>
            <div data-git="ad">
              <Girdi
                etiket="Ad" required value={ad} maxLength={AD_EN_COK} autoComplete="off" hata={hatalar.ad}
                ipucu={ad === oneri ? 'Siparişten önerildi, değiştirebilirsiniz.' : undefined}
                onChange={(e) => { adYaz(e.target.value); hatalarYaz((h) => ({ ...h, ad: undefined })); }}
              />
            </div>
            <div data-yarim=""><HizliGirdi tarih etiket="Başlangıç" deger={baslangic} yaz={baslangicYaz} hazir={[{ deger: bugun(), ad: 'Bugün' }]} /></div>
            <div data-yarim="" data-git="bitis">
              <HizliGirdi tarih etiket="Bitiş" deger={bitis} yaz={bitisYaz} hazir={siparis.termin === null ? [] : [{ deger: siparis.termin, ad: 'Termin' }]} />
            </div>
            <div data-tam=""><CokSatir etiket="Açıklama" rows={2} value={aciklama} maxLength={1000} onChange={(e) => { aciklamaYaz(e.target.value); }} /></div>
          </div>
        </FormKarti>
      </OzetliForm>
    </Pencere>
  );
}
