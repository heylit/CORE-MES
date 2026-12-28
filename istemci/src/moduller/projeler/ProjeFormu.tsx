import { useDeferredValue, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type {
  ACIK_GOREVLER_DEGISTI, FirmaSecenekleriCevabi, Proje, ProjeDurumu, ProjeGuncelleGovdesi, ProjeOlusturGovdesi, SablonSecenekleriCevabi, SiparisProjeleriCevabi, SiparisSecenekleriCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import { GENEL_PROJE_EKI, MUSTERI_KATEGORISI, PROJE_KATEGORILERI, genelOlurMu, kategoriAdi, type ProjeKategorisi } from '#paylasilan/sozlesme/proje-kategorileri.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, KayitHatasi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { ApiHatasi, api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { useHataOdagi } from '../../ortak/veri/form.ts';
import { FirmaKoduSecimi } from '../../ortak/veri/firma-kodlari.tsx';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DURUMLAR, DURUM_METNI, MALIYET_ISLEMI, tarihMetni } from './gosterim.ts';
import { KapanistaAcikGorevler, useKapanisGorevleri } from './KapanistaAcikGorevler.tsx';

const DURUM_SECENEKLERI = DURUMLAR.map((d) => ({ deger: d, baslik: DURUM_METNI[d] }));
// 4613 a: on bir sabit kategori; kod önde, ad yanında (26-ARG-001'deki önek).
const KATEGORI_SECENEKLERI = PROJE_KATEGORILERI.map((k) => ({ deger: k.kod, baslik: `${k.kod} · ${k.ad}` }));

// Firma finanstadır: seçici ilk 20 eşleşmeyi getirir; düzenlenen projenin firması listede olmasa da seçili kalır.
function FirmaSecimi({ firmaId, firmaAd, hata, degistir }: { firmaId: string; firmaAd: string | null; hata?: string | undefined; degistir: (id: string) => void }) {
  const [ara, araYaz] = useState('');
  const gecikmeli = useDeferredValue(ara.trim());
  const firmalar = useQuery({
    queryKey: anahtarlar.firmalar(gecikmeli),
    queryFn: () => api.get<FirmaSecenekleriCevabi>(`/projeler/firma-secenekleri?ara=${encodeURIComponent(gecikmeli)}`),
  });
  const secenekler = (firmalar.data?.firmalar ?? []).map((f) => ({ deger: String(f.id), baslik: f.kod === null ? f.ad : `${f.kod} · ${f.ad}` }));
  if (firmaId !== '' && !secenekler.some((s) => s.deger === firmaId)) secenekler.unshift({ deger: firmaId, baslik: firmaAd ?? `Firma ${firmaId}` });
  return (
    <>
      <Girdi etiket="Müşteri ara" type="search" placeholder="Firma adı ya da kodu" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
      <Secim
        etiket="Müşteri" value={firmaId} bosSecenek="Firma yok" secenekler={secenekler}
        hata={hata ?? (firmalar.isError ? hataIletisi(firmalar.error, 'Firmalar alınamadı') : undefined)}
        onChange={(e) => { degistir(e.target.value); }}
      />
    </>
  );
}

// 4612 a: sipariş isteğe bağlıdır; seçilirse müşteri siparişten gelir. Seçici ilk 20 onaylı siparişi getirir.
function SiparisSecimi({ siparisId, hata, degistir }: {
  siparisId: string; hata: string | undefined; degistir: (id: string, termin: string | null) => void;
}) {
  const [ara, araYaz] = useState('');
  const gecikmeli = useDeferredValue(ara.trim());
  const siparisler = useQuery({
    queryKey: anahtarlar.siparisler(gecikmeli),
    queryFn: () => api.get<SiparisSecenekleriCevabi>(`/projeler/siparis-secenekleri?ara=${encodeURIComponent(gecikmeli)}`),
  });
  const secenekler = (siparisler.data?.siparisler ?? []).map((s) => ({
    deger: String(s.id), baslik: `${s.no} · ${s.firmaAd ?? 'Firma bilinmiyor'} · ${s.termin === null ? 'termin yok' : `termin ${tarihMetni(s.termin)}`}`,
  }));
  return (
    <>
      <Girdi etiket="Sipariş ara" type="search" placeholder="Sipariş no" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
      <Secim
        etiket="Sipariş" value={siparisId} bosSecenek="Siparişsiz" secenekler={secenekler}
        ipucu="İsteğe bağlı. Seçilirse müşteri siparişten gelir."
        hata={hata ?? (siparisler.isError ? hataIletisi(siparisler.error, 'Siparişler alınamadı') : undefined)}
        onChange={(e) => {
          const id = e.target.value;
          degistir(id, siparisler.data?.siparisler.find((x) => String(x.id) === id)?.termin ?? null);
        }}
      />
    </>
  );
}

// Aynı siparişe ikinci proje açılabilir; işin iki projeye dağılmaması için var olanlar bağıyla gösterilir (PRO-3).
function SiparisinProjeleri({ siparisId }: { siparisId: string }) {
  const projeler = useQuery({
    queryKey: anahtarlar.siparisinProjeleri(siparisId),
    queryFn: () => api.get<SiparisProjeleriCevabi>(`/projeler/siparis/${siparisId}`),
  });
  const liste = projeler.data?.projeler ?? [];
  if (liste.length === 0) return null;
  return (
    <p className="tc-form-tam tc-prj-uyari" role="status">
      {'Bu siparişin projesi var: '}
      {liste.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/projeler/${p.id}`}>{`${p.kod} ${p.ad}`}</Link></span>)}
      {'. Yine de yeni proje açabilirsiniz.'}
    </p>
  );
}

// 3458-2 a: seçilen şablon proje açılınca uygulanmaz; Görevleri dağıt ekranı onu seçili açar. Boş seçim varsayılan şablondur (varsa).
const SABLONSUZ = 'yok';
function SablonSecimi({ deger, degistir }: { deger: string; degistir: (d: string) => void }) {
  const sablonlar = useQuery({ queryKey: anahtarlar.sablonSecenekleri, queryFn: () => api.get<SablonSecenekleriCevabi>('/projeler/sablon-secenekleri') });
  const liste = sablonlar.data?.sablonlar ?? [];
  const varsayilan = liste.find((x) => x.varsayilan);
  const secenekler = [
    ...liste.filter((x) => !x.varsayilan).map((x) => ({ deger: String(x.id), baslik: `${x.ad} · ${x.gorevSayisi} görev` })),
    { deger: SABLONSUZ, baslik: 'Şablonsuz (görevleri sonra eklerim)' },
  ];
  return (
    <Secim
      etiket="Görev şablonu" value={deger} secenekler={secenekler}
      bosSecenek={varsayilan === undefined ? 'Varsayılan şablon yok' : `${varsayilan.ad} (varsayılan) · ${varsayilan.gorevSayisi} görev`}
      ipucu="Proje açılınca görevler Görevleri dağıt ekranında atanır; tarihler projenin başlangıç ve bitişinden gelir."
      hata={sablonlar.isError ? hataIletisi(sablonlar.error, 'Şablonlar alınamadı') : undefined}
      onChange={(e) => { degistir(e.target.value); }}
    />
  );
}

function bitisIpucu(proje: Proje | null, bitis: string, termin: string | null): string | undefined {
  if (proje === null) return termin !== null && bitis === termin ? 'Sipariş termininden; termin değişince bitiş de değişir.' : undefined;
  if (!proje.bitisBagli) return undefined;
  return bitis === proje.bitis ? 'Sipariş terminine bağlı; değiştirirseniz bağ kopar.' : 'Bitiş değişti; sipariş termini bağı kopacak.';
}

const GOREVLER_DEGISTI: typeof ACIK_GOREVLER_DEGISTI = 'acik-gorevler-degisti';
// Görev listesinin yanında yazılan retler: gerekçe eksik ya da açık görevler kişinin gördüğünden farklı.
const gerekceReddiMi = (h: unknown): h is ApiHatasi => h instanceof ApiHatasi
  && (h.govde.alan === 'acikGorevIptalGerekcesi' || (h.govde.ayrinti as { neden?: unknown } | null | undefined)?.neden === GOREVLER_DEGISTI);

// acildi: şablon seçildiyse (boş: varsayılan) Görevleri dağıt ekranına, "Şablonsuz"da null ile projeye gidilir.
interface ProjeFormuOzellikleri { proje: Proje | null; kapat: () => void; acildi?: (p: Proje, sablon: string | null) => void }

export function ProjeFormu({ proje, ...z }: ProjeFormuOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(proje);
  return <ProjeAlanlari key={anahtar} proje={kayit} yenile={yenile} {...z} />;
}

function ProjeAlanlari({ proje, kapat, acildi, yenile }: ProjeFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const kimlik = useId();
  const istemci = useQueryClient();
  // 4613 a: yeni projede kategori seçilir; kod kaydedince kategoriden ve müşteriden verilir (4612 a).
  const [kategori, kategoriYaz] = useState<ProjeKategorisi | ''>('');
  const [genel, genelYaz] = useState(false);
  const [kategoriHatasi, kategoriHatasiYaz] = useState<string | undefined>(undefined);
  const [firmaHatasi, firmaHatasiYaz] = useState<string | undefined>(undefined);
  const [ad, adYaz] = useState(proje?.ad ?? '');
  const [firmaId, firmaYaz] = useState(proje?.firmaId === null || proje === null ? '' : String(proje.firmaId));
  const [siparisId, siparisYaz] = useState('');
  // 3399 a: yeni projede boş seçim siparişin kodunu (yoksa varsayılanı) alır; düzenlemede kayıtlı kod gelir.
  const [firmaKodu, firmaKoduYaz] = useState<string | null>(proje?.firmaKodu ?? null);
  const [sablon, sablonYaz] = useState('');
  const [siparisHatasi, siparisHatasiYaz] = useState<string | undefined>(undefined);
  // 3244 b: yeni projede bitiş seçilen siparişin termininden gelir; termine eşit kalan bitiş sipariş terminine bağlı açılır.
  const [termin, terminYaz] = useState<string | null>(null);
  const [baslangic, baslangicYaz] = useState(proje?.baslangic ?? '');
  const [bitis, bitisYaz] = useState(proje?.bitis ?? '');
  const [aciklama, aciklamaYaz] = useState(proje?.aciklama ?? '');
  const [durum, durumYaz] = useState<ProjeDurumu>(proje?.durum ?? 'aktif');
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  // PRJ-17: kapanmış proje gerekçeyle yeniden açılır; gerekçe statü geçmişine düşer.
  const yenidenAcma = proje !== null && proje.durum !== 'aktif' && durum === 'aktif';
  // PRJ-59: tamamlanan projenin açık görevleri gerekçeyle iptal edilir.
  const tamamlaniyor = proje !== null && proje.durum !== 'tamamlandi' && durum === 'tamamlandi';
  const [iptalGerekcesi, iptalGerekcesiYaz] = useState('');
  const [iptalHatasi, iptalHatasiYaz] = useState<string | undefined>(undefined);
  const [hataNo, hataNoYaz] = useState(0);
  const kok = useRef<HTMLFormElement>(null);
  useHataOdagi(hataNo, kok);
  const kapanis = useKapanisGorevleri(proje?.id ?? 0, tamamlaniyor);
  const iptalEdilecek = kapanis.veri !== undefined && kapanis.veri.toplam > 0;
  const iptalReddi = (ileti: string) => { iptalHatasiYaz(ileti); hataNoYaz((n) => n + 1); };
  const maliyetGorur = useOturum().data?.islemler.includes(MALIYET_ISLEMI) === true;
  const [butceTutari, butceYaz] = useState(proje?.butceTutari ?? '');
  const [butceParaBirimi, paraBirimiYaz] = useState(proje?.butceParaBirimi ?? 'TRY');

  const ortak = {
    ad, baslangic: baslangic === '' ? null : baslangic, bitis: bitis === '' ? null : bitis, aciklama,
    // Maliyet görmeyen bütçe göndermez; sunucu da yok sayar ve var olanı korur.
    ...(maliyetGorur ? { butceTutari: butceTutari.trim() === '' ? null : butceTutari.trim().replace(',', '.'), butceParaBirimi } : {}),
  };
  // Proje no'yu sunucu verdiği için aynı kaydın ikinci gelişi yeni proje açardı: pencere tek kimlik taşır, kopan bağlantıdan sonraki
  // Kaydet de aynı isteği yineler. İşaret, düğme kapanmadan gelen ikinci basışı durdurur.
  const [istekKimligi] = useState(yeniIstekKimligi);
  const suruyor = useRef(false);
  // Sonucu bilinmeyen denemeden sonra gelen ret (alan değiştiyse kimlik reddi) projenin açılmadığını göstermez.
  const [acilmisOlabilir, acilmisOlabilirYaz] = useState(false);
  const komut = useMutation({
    mutationFn: () => (proje === null
      ? api.post<Proje>('/projeler', {
        ...ortak, kategori: kategori === '' ? undefined : kategori, genel: genel && kategori !== '' && genelOlurMu(kategori),
        siparisId: siparisId === '' ? null : Number(siparisId),
        firmaId: kategori === MUSTERI_KATEGORISI && siparisId === '' && firmaId !== '' ? Number(firmaId) : null,
        ...(firmaKodu === null ? {} : { firmaKodu }),
        ...(sablon === '' ? {} : { sablonId: sablon === SABLONSUZ ? null : Number(sablon) }),
      } satisfies ProjeOlusturGovdesi, { istekKimligi })
      : api.post<Proje>(`/projeler/${proje.id}/guncelle`, {
        ...ortak, firmaId: firmaId === '' ? null : Number(firmaId), firmaKodu, durum, surum: proje.surum,
        ...(yenidenAcma ? { yenidenAcmaGerekcesi: gerekce } : {}),
        ...(tamamlaniyor && iptalGerekcesi.trim() !== '' ? { acikGorevIptalGerekcesi: iptalGerekcesi } : {}),
        ...(tamamlaniyor && kapanis.veri?.damga !== undefined ? { acikGorevDamgasi: kapanis.veri.damga } : {}),
      } satisfies ProjeGuncelleGovdesi)),
    onSuccess: async (kayit) => {
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      kapat();
      // Yeni projede ilk iş görev ve kilometre taşı yazmaktır; kullanıcı listede aramadan ayrıntıya geçer.
      if (proje === null) acildi?.(kayit, sablon === SABLONSUZ ? null : sablon);
    },
    onError: async (hata) => {
      if (proje === null) {
        if (!yenidenDenenebilirMi(hata)) return;
        acilmisOlabilirYaz(true);
        // Kişi listeye bakmaya yönlendirilir: eski listede görünmeyen proje ikinci kez açılmasın.
        void istemci.invalidateQueries({ queryKey: anahtarlar.kok });
        return;
      }
      if (eskiSurumHatasiMi(hata)) void istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      if (!tamamlaniyor) return;
      // Liste eski kalmış olabilir (araya görev eklendi): yenilenince gerekçe alanı ekrana gelir, sonra odaklanılır.
      await istemci.invalidateQueries({ queryKey: anahtarlar.yonetim(proje.id) });
      if (gerekceReddiMi(hata)) iptalReddi(hata.message);
    },
    onSettled: () => { suruyor.current = false; },
  });
  const ilet = (o: FormEvent) => {
    o.preventDefault();
    if (proje === null && kategori === '') { kategoriHatasiYaz('Kategori seçin.'); return; }
    if (proje === null && kategori === MUSTERI_KATEGORISI && siparisId === '' && firmaId === '') {
      firmaHatasiYaz('Müşteri projesinde müşteri ya da sipariş seçin.');
      return;
    }
    if (yenidenAcma && gerekce.trim() === '') { gerekceHatasiYaz('Kapanmış projeyi yeniden açmak için gerekçe yazın.'); return; }
    if (iptalEdilecek && iptalGerekcesi.trim().length < 3) { iptalReddi('Görevleri iptal etmek için en az 3 karakter gerekçe yazın.'); return; }
    if (suruyor.current) return;
    suruyor.current = true;
    komut.mutate();
  };

  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={proje === null ? 'Yeni proje' : `Proje: ${proje.kod}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={komut.isPending}>{iptalEdilecek ? 'Görevleri iptal et ve kapat' : 'Kaydet'}</Dugme>
        </>
      )}
    >
      <form id={kimlik} ref={kok} className="tc-form" onSubmit={ilet} noValidate>
        {proje === null ? (
          <>
            <div className="tc-form-tam">
            <Secim
              etiket="Kategori" required value={kategori} bosSecenek="Kategori seçin" secenekler={KATEGORI_SECENEKLERI} hata={kategoriHatasi}
              ipucu={PROJE_KATEGORILERI.find((k) => k.kod === kategori)?.aciklama ?? 'Proje kodunun öneki kategoriden gelir; müşteri projesinde müşterinin kısaltmasıdır.'}
              onChange={(e) => {
                const k = e.target.value as ProjeKategorisi | '';
                kategoriYaz(k);
                kategoriHatasiYaz(undefined);
                if (k !== MUSTERI_KATEGORISI) { siparisYaz(''); firmaYaz(''); }
                if (k === '' || !genelOlurMu(k)) genelYaz(false);
              }}
            />
            </div>
            <Girdi
              etiket="Proje no" value="Kaydedince verilir" disabled
              ipucu={kategori === '' ? 'Yıl, önek ve sıra: 26-ORN-001.' : kategori === MUSTERI_KATEGORISI ? 'Yıl, müşterinin kısaltması ve sıra (26-ORN-001); açıldıktan sonra değişmez.'
                : genel ? `Yıl, ${kategori} ve ${GENEL_PROJE_EKI}; yılda bir açılır.` : `Yıl, ${kategori} ve sıra (26-${kategori}-001); açıldıktan sonra değişmez.`}
            />
          </>
        ) : (
          <>
            <Girdi etiket="Proje no" value={proje.kod} disabled ipucu="Proje no değişmez." />
            <Girdi etiket="Kategori" value={proje.kategori === undefined ? '—' : `${proje.kategori} · ${kategoriAdi(proje.kategori)}`} disabled ipucu="Kategori açılışta seçilir; değişmez." />
          </>
        )}
        <Girdi etiket="Ad" required value={ad} maxLength={200} onChange={(e) => { adYaz(e.target.value); }} />
        {proje === null && kategori !== '' && genelOlurMu(kategori) && (
          <div className="tc-form-tam">
            <IsaretKutusu
              etiket={`Yıllık genel proje (${kategori}-${GENEL_PROJE_EKI})`} checked={genel}
              onChange={(e) => { genelYaz(e.target.checked); }}
            />
          </div>
        )}
        {proje === null && kategori === MUSTERI_KATEGORISI && <SiparisSecimi siparisId={siparisId} hata={siparisHatasi} degistir={(id, t) => {
          siparisYaz(id);
          siparisHatasiYaz(undefined);
          firmaHatasiYaz(undefined);
          if (bitis === '' || bitis === termin) bitisYaz(t ?? '');
          terminYaz(t);
        }} />}
        {proje === null && siparisId !== '' && <SiparisinProjeleri siparisId={siparisId} />}
        {proje === null && kategori === MUSTERI_KATEGORISI && siparisId === '' && (
          <FirmaSecimi firmaId={firmaId} firmaAd={null} hata={firmaHatasi} degistir={(id) => { firmaYaz(id); firmaHatasiYaz(undefined); }} />
        )}
        {proje !== null && proje.siparisId === null && <FirmaSecimi firmaId={firmaId} firmaAd={proje.firmaAd} degistir={firmaYaz} />}
        {proje !== null && proje.siparisId !== null && (
          <Girdi etiket="Müşteri" value={proje.firmaAd ?? '—'} disabled ipucu="Siparişe bağlı projenin müşterisi siparişten gelir." />
        )}
        {proje === null && <SablonSecimi deger={sablon} degistir={sablonYaz} />}
        <FirmaKoduSecimi
          deger={firmaKodu} degistir={firmaKoduYaz} bosSecenek={proje === null ? 'Siparişten (yoksa varsayılan)' : 'Seçilmedi'}
          ipucu="Üretim emri numarasındaki {FIRMA} bu koddur."
        />
        <Girdi etiket="Başlangıç" type="date" value={baslangic} onChange={(e) => { baslangicYaz(e.target.value); }} />
        <Girdi etiket="Bitiş" type="date" value={bitis} ipucu={bitisIpucu(proje, bitis, termin)} onChange={(e) => { bitisYaz(e.target.value); }} />
        {maliyetGorur && (
          <>
            <Girdi
              etiket="Bütçe" inputMode="decimal" value={butceTutari} placeholder="Örnek: 250000,00"
              ipucu="Boş bırakılırsa hedef plan maliyetidir." onChange={(e) => { butceYaz(e.target.value); }}
            />
            <Girdi etiket="Para birimi" value={butceParaBirimi} maxLength={3} onChange={(e) => { paraBirimiYaz(e.target.value.toUpperCase()); }} />
          </>
        )}
        {proje !== null && (
          <Secim etiket="Durum" required value={durum} secenekler={DURUM_SECENEKLERI} onChange={(e) => { durumYaz(e.target.value as ProjeDurumu); }} />
        )}
        {yenidenAcma && (
          <div className="tc-form-tam">
            <CokSatir
              etiket="Yeniden açma gerekçesi" required value={gerekce} maxLength={500} hata={gerekceHatasi}
              ipucu="Statü geçmişine yazılır." onChange={(e) => { gerekceYaz(e.target.value); gerekceHatasiYaz(undefined); }}
            />
          </div>
        )}
        {tamamlaniyor && (
          <KapanistaAcikGorevler gorevler={kapanis} gerekce={iptalGerekcesi} hata={iptalHatasi} degistir={(g) => { iptalGerekcesiYaz(g); iptalHatasiYaz(undefined); }} />
        )}
        <div className="tc-form-tam">
          <CokSatir etiket="Açıklama" value={aciklama} maxLength={1000} onChange={(e) => { aciklamaYaz(e.target.value); }} />
        </div>
        {komut.isError && !(gerekceReddiMi(komut.error) && iptalEdilecek) && (
          <div className="tc-form-tam">
            <KayitHatasi
              ileti={acilmisOlabilir && !yenidenDenenebilirMi(komut.error)
                ? 'Proje açılmış olabilir. Bu pencereyi kapatıp Projeler listesine bakın; yoksa yeniden açın.'
                : hataIletisi(komut.error, 'Proje kaydedilemedi')}
              yenile={yenile}
            />
          </div>
        )}
      </form>
    </Pencere>
  );
}
