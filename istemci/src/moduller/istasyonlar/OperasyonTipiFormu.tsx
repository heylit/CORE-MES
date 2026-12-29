import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IstasyonlarCevabi, OperasyonGrubu, OperasyonTipiGovdesi, SurumluOperasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { KONTROL_TIPI_KODU } from '#paylasilan/fason-kontrol.ts';
import { CokSatir, Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { OPERASYON_GRUP_SECENEKLERI } from './etiketler.ts';
import { useKayitIslemleri } from './kayitIslemleri.ts';
import { KayitPenceresi } from './KayitPenceresi.tsx';

const AZAMI_BELGE = 10;
const AZAMI_BELGE_ADI = 60;

// Rotada ya da iş emrinde kullanılmış tipin kodu değişmez (#544; sunucu da reddeder). Rotadaki kullanım biliniyorsa alan baştan kilitlidir;
// iş emrindeki kullanım ekranda bilinmez, sunucunun iletisi gösterilir. Silme yok, tip pasife alınır.
export function OperasyonTipiFormu({ kayit, kullanim, kapat }: { kayit: SurumluOperasyonTipi | null; kullanim: number | null; kapat: () => void }) {
  const [kod, kodYaz] = useState(kayit?.kod ?? '');
  const [ad, adYaz] = useState(kayit?.ad ?? '');
  const [grup, grupYaz] = useState<OperasyonGrubu | ''>(kayit?.grup ?? '');
  const [aktif, aktifYaz] = useState(kayit?.aktif ?? true);
  const [ayarDk, ayarDkYaz] = useState(kayit?.varsayilanAyarDk ?? '');
  const [birimDk, birimDkYaz] = useState(kayit?.varsayilanBirimDk ?? '');
  const [istasyonId, istasyonIdYaz] = useState(kayit?.varsayilanIstasyonId == null ? '' : String(kayit.varsayilanIstasyonId));
  const [belgeler, belgelerYaz] = useState((kayit?.zorunluBelgeler ?? []).join('\n'));
  const [muayene, muayeneYaz] = useState(kayit?.kaynaktaMuayene ?? false);
  const { kaydet, hata, mesgul } = useKayitIslemleri('/operasyon-tipleri', kapat);
  const istasyonlar = useQuery({
    queryKey: anahtarlar.istasyonlar,
    queryFn: () => api.get<IstasyonlarCevabi>('/istasyonlar?pasifler=true'),
  });
  const istasyonSecenekleri = (istasyonlar.data?.istasyonlar ?? [])
    .filter((i) => i.aktif || i.id === kayit?.varsayilanIstasyonId)
    .map((i) => ({ deger: String(i.id), baslik: `${i.kod} - ${i.ad}${i.aktif ? '' : ' (pasif)'}` }));
  // 3708: zorunlu belgeler yalnız kalite tipinde (kaynağında muayene) anlamlıdır; başka grupta alan yalnız değer varsa görünür, gönderilmeyen değer sunucuda değişmez.
  const belgeAlani = grup === 'KAL' || (kayit?.zorunluBelgeler ?? []).length > 0;
  // 5526: işaret yalnız kalite grubunda konur; giriş kontrolünün (GKK) kendi düzeni vardır.
  const muayeneAlani = (grup === 'KAL' && kod.trim().toLocaleUpperCase('tr-TR') !== KONTROL_TIPI_KODU.gkk) || kayit?.kaynaktaMuayene === true;
  // Satır başına bir ad; sunucunun sınırı (10 ad, ad başına 60 harf) yazarken alanın altında gösterilir ve kayıt gönderilmez.
  const belgeAdlari = [...new Set(belgeler.split('\n').map((b) => b.trim()).filter((b) => b !== ''))];
  const belgeHatasi = !belgeAlani ? undefined
    : belgeAdlari.length > AZAMI_BELGE ? `Zorunlu belgeler: en çok ${String(AZAMI_BELGE)} ad (${String(belgeAdlari.length)} yazıldı).`
      : belgeAdlari.some((b) => b.length > AZAMI_BELGE_ADI) ? `Zorunlu belgeler: her ad en çok ${String(AZAMI_BELGE_ADI)} harf.` : undefined;
  // Kısaltma ekranda yok (kullanıcı kararı: kod zaten kısaltmadır); gönderilmediği için girilmiş değer sunucuda değişmez.
  // Varsayılanlar rota adımına öneridir; boş bırakılan "bilinmiyor" olarak gider. Ekran hepsini gönderir; boşaltılan alan null gider, sunucu yalnız gönderilmeyeni korur.
  const ortak = {
    ad, grup: grup as OperasyonGrubu, aktif,
    varsayilanAyarDk: ayarDk.trim() === '' ? null : ayarDk.trim().replace(',', '.'),
    varsayilanBirimDk: birimDk.trim() === '' ? null : birimDk.trim().replace(',', '.'),
    varsayilanIstasyonId: istasyonId === '' ? null : Number(istasyonId),
    ...(belgeAlani ? { zorunluBelgeler: belgeAdlari } : {}),
    ...(muayeneAlani ? { kaynaktaMuayene: muayene } : {}),
  };
  // Kod yalnız değiştirilince gönderilir: gönderilmeyen kod sunucuda aynı kalır, kullanılmış tipte kilide takılmaz.
  const kodDegisti = kayit !== null && kod.trim().toLocaleUpperCase('tr-TR') !== kayit.kod;
  const govde: OperasyonTipiGovdesi | Omit<OperasyonTipiGovdesi, 'kod'> = kayit && !kodDegisti ? ortak : { kod, ...ortak };
  const kodKilitli = kayit !== null && kullanim !== null && kullanim > 0;

  return (
    <KayitPenceresi
      baslik={kayit ? 'Operasyon tipi düzenle' : 'Yeni operasyon tipi'}
      kapat={kapat}
      kaydet={() => { if (belgeHatasi === undefined) kaydet.mutate({ kayit, govde }); }}
      mesgul={mesgul}
      hata={hata}
    >
      <Girdi
        etiket="Kod"
        value={kod}
        onChange={(o) => kodYaz(o.target.value)}
        required
        maxLength={24}
        disabled={kodKilitli}
        ipucu={kodKilitli ? 'Rotada kullanıldığı için kod değiştirilemez.' : 'Büyük harfe çevrilir; rotada ya da iş emrinde kullanılınca değiştirilemez.'}
      />
      <Girdi etiket="Ad" value={ad} onChange={(o) => adYaz(o.target.value)} required />
      <Secim
        etiket="Grup"
        bosSecenek="Grup seçin"
        secenekler={OPERASYON_GRUP_SECENEKLERI}
        value={grup}
        onChange={(o) => grupYaz(o.target.value as OperasyonGrubu | '')}
        required
      />
      <Girdi etiket="Varsayılan hazırlık (dk)" inputMode="decimal" value={ayarDk} onChange={(o) => ayarDkYaz(o.target.value)} ipucu="Boşsa bilinmiyor." />
      <Girdi etiket="Varsayılan birim süre (dk)" inputMode="decimal" value={birimDk} onChange={(o) => birimDkYaz(o.target.value)} />
      <Secim
        etiket="Varsayılan istasyon"
        bosSecenek="Yok"
        secenekler={istasyonSecenekleri}
        value={istasyonId}
        onChange={(o) => istasyonIdYaz(o.target.value)}
      />
      <IsaretKutusu etiket="Aktif" checked={aktif} onChange={(o) => aktifYaz(o.target.checked)} />
      {muayeneAlani && (
        <div className="tc-form-tam">
          <IsaretKutusu etiket="Kaynağında muayene" checked={muayene} onChange={(o) => muayeneYaz(o.target.checked)} />
          <p className="tc-ist-ipucu">
            Rotadaki adımında nerede (bizde ya da firmada) ve kimin (müşteri, kontrol kuruluşu, bizim kalite) muayene edeceği seçilir; karar Kalite Merkezi&apos;nde verilir.
            {muayene && kayit?.kaynaktaMuayene !== true && kullanim !== null && kullanim > 0
              && ` Bu tipi kullanan ${String(kullanim)} rota adımı var; Nerede ve Kim yapar seçilmeden yeni düzen çalışmaz.`}
          </p>
        </div>
      )}
      {belgeAlani && (
        <div className="tc-form-tam">
          <CokSatir
            etiket="Zorunlu belgeler"
            value={belgeler}
            onChange={(o) => belgelerYaz(o.target.value)}
            rows={4}
            hata={belgeHatasi}
            ipucu="Her satıra bir belge adı (ör. Malzeme sertifikası). Kaynağında muayene bu belgeler yüklenmeden onaylanmaz; boşsa belge istenmez."
          />
        </div>
      )}
    </KayitPenceresi>
  );
}
