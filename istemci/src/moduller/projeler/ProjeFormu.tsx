import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  ACIK_GOREVLER_DEGISTI, Proje, ProjeDurumu, ProjeGuncelleGovdesi, ProjeOlusturGovdesi,
} from '#paylasilan/sozlesme/projeler.ts';
import { GENEL_PROJE_EKI, MUSTERI_KATEGORISI, genelOlurMu, kategoriAdi, type ProjeKategorisi } from '#paylasilan/sozlesme/proje-kategorileri.ts';
import { CokSatir, FormBolmesi, FormKarti, Girdi, HizliGirdi, IsaretKutusu, KayitHatasi, OzetliForm, Pencere, Secim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { ApiHatasi, api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import { FirmaKoduSecimi } from '../../ortak/veri/firma-kodlari.tsx';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DURUMLAR, DURUM_METNI, MALIYET_ISLEMI, bugun, tarihMetni } from './gosterim.ts';
import { KapanistaAcikGorevler, useKapanisGorevleri } from './KapanistaAcikGorevler.tsx';
import { KategoriSecimi, MusteriSecimi, SABLONSUZ, SiparisSecimi, useSablonlar, type FirmaSecenegi, type SiparisSecenegi } from './ProjeSecimleri.tsx';
import { ayOtesi } from './tarih-araligi.ts';

const DURUM_SECENEKLERI = DURUMLAR.map((d) => ({ deger: d, baslik: DURUM_METNI[d] }));
const AD_ENCOK = 200;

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

type Hatalar = Partial<Record<'kategori' | 'firma' | 'ad' | 'gerekce' | 'iptal', string | undefined>>;

// Kişi yazana kadar ad siparişten gelir; siparişin kendisi projeye bağlandığı için kısa hâli yeter.
const onerilenAd = (s: SiparisSecenegi): string => [s.firmaAd === null ? null : kisaFirmaAdi(s.firmaAd), s.no].filter((x) => x !== null).join(' ').slice(0, AD_ENCOK);

function kodMetni(kategori: ProjeKategorisi | '', genel: boolean): string {
  if (kategori === '') return 'Proje no kaydedince verilir';
  if (kategori === MUSTERI_KATEGORISI) return 'Proje no: yıl, müşterinin kısaltması ve sıra (26-ORN-001)';
  return genel ? `Proje no: yıl, ${kategori} ve ${GENEL_PROJE_EKI}; yılda bir açılır` : `Proje no: yıl, ${kategori} ve sıra (26-${kategori}-001)`;
}

function ProjeAlanlari({ proje, kapat, acildi, yenile }: ProjeFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const istemci = useQueryClient();
  const yeni = proje === null;
  // 4613 a: yeni projede kategori seçilir; kod kaydedince kategoriden ve müşteriden verilir (4612 a).
  const [kategori, kategoriYaz] = useState<ProjeKategorisi | ''>('');
  const [genel, genelYaz] = useState(false);
  const [ad, adYaz] = useState(proje?.ad ?? '');
  const [oneri, oneriYaz] = useState<string | null>(null);
  const [firma, firmaYaz] = useState<FirmaSecenegi | null>(proje === null || proje.firmaId === null ? null : { id: proje.firmaId, ad: proje.firmaAd ?? `Firma ${String(proje.firmaId)}`, kod: null });
  const [siparis, siparisYaz] = useState<SiparisSecenegi | null>(null);
  // 3399 a: yeni projede boş seçim siparişin kodunu (yoksa varsayılanı) alır; düzenlemede kayıtlı kod gelir.
  const [firmaKodu, firmaKoduYaz] = useState<string | null>(proje?.firmaKodu ?? null);
  const [sablon, sablonYaz] = useState('');
  const sablonlar = useSablonlar(yeni);
  const [baslangic, baslangicYaz] = useState(proje?.baslangic ?? '');
  const [bitis, bitisYaz] = useState(proje?.bitis ?? '');
  const [aciklama, aciklamaYaz] = useState(proje?.aciklama ?? '');
  const [durum, durumYaz] = useState<ProjeDurumu>(proje?.durum ?? 'aktif');
  const [gerekce, gerekceYaz] = useState('');
  // PRJ-17: kapanmış proje gerekçeyle yeniden açılır; gerekçe statü geçmişine düşer.
  const yenidenAcma = proje !== null && proje.durum !== 'aktif' && durum === 'aktif';
  // PRJ-59: tamamlanan projenin açık görevleri gerekçeyle iptal edilir.
  const tamamlaniyor = proje !== null && proje.durum !== 'tamamlandi' && durum === 'tamamlandi';
  const [iptalGerekcesi, iptalGerekcesiYaz] = useState('');
  const [hatalar, hatalarYaz] = useState<Hatalar>({});
  const hataSil = (...alanlar: (keyof Hatalar)[]) => { hatalarYaz((h) => ({ ...h, ...Object.fromEntries(alanlar.map((a) => [a, undefined])) })); };
  const [hataNo, hataNoYaz] = useState(0);
  const [digerAcik, digerAcikYaz] = useState(false);
  const kapanis = useKapanisGorevleri(proje?.id ?? 0, tamamlaniyor);
  const iptalEdilecek = kapanis.veri !== undefined && kapanis.veri.toplam > 0;
  const iptalReddi = (ileti: string) => { hatalarYaz((h) => ({ ...h, iptal: ileti })); hataNoYaz((n) => n + 1); };
  const maliyetGorur = useOturum().data?.islemler.includes(MALIYET_ISLEMI) === true;
  const [butceTutari, butceYaz] = useState(proje?.butceTutari ?? '');
  const [butceParaBirimi, paraBirimiYaz] = useState(proje?.butceParaBirimi ?? 'TRY');
  const musteriIsi = kategori === MUSTERI_KATEGORISI;
  const hal = JSON.stringify([kategori, genel, ad, firma?.id, siparis?.id, firmaKodu, sablon, baslangic, bitis, aciklama, durum, butceTutari, butceParaBirimi, gerekce, iptalGerekcesi]);
  const [ilkHal] = useState(hal);

  // Siparişten gelen ad ve bitiş, kişi değiştirmediyse siparişle birlikte değişir ve kalkar; kişinin yazdığı ezilmez.
  // 3244 b: termine eşit kalan bitiş sipariş terminine bağlı açılır.
  const siparisSec = (s: SiparisSecenegi | null) => {
    const yeniAd = s === null ? null : onerilenAd(s);
    if (ad.trim() === '' || ad === oneri) adYaz(yeniAd ?? '');
    if (bitis === '' || bitis === siparis?.termin) bitisYaz(s?.termin ?? '');
    oneriYaz(yeniAd);
    siparisYaz(s);
    if (s !== null) { kategoriYaz(MUSTERI_KATEGORISI); genelYaz(false); }
    hataSil('kategori', 'firma', 'ad');
  };
  const kategoriSec = (k: ProjeKategorisi | '') => {
    if (k !== MUSTERI_KATEGORISI) firmaYaz(null);
    if (k === '' || !genelOlurMu(k)) genelYaz(false);
    kategoriYaz(k);
    hataSil('kategori', 'firma');
  };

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
        siparisId: siparis?.id ?? null,
        firmaId: musteriIsi && siparis === null ? firma?.id ?? null : null,
        ...(firmaKodu === null ? {} : { firmaKodu }),
        ...(sablon === '' ? {} : { sablonId: sablon === SABLONSUZ ? null : Number(sablon) }),
      } satisfies ProjeOlusturGovdesi, { istekKimligi })
      : api.post<Proje>(`/projeler/${proje.id}/guncelle`, {
        ...ortak, firmaId: firma?.id ?? null, firmaKodu, durum, surum: proje.surum,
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
  const gonder = () => {
    const h: Hatalar = {
      kategori: yeni && kategori === '' ? 'Sipariş ya da kategori seçin.' : undefined,
      firma: yeni && musteriIsi && siparis === null && firma === null ? 'Müşteri projesinde müşteri ya da sipariş seçin.' : undefined,
      ad: ad.trim() === '' ? 'Projenin adını yazın.' : undefined,
      gerekce: yenidenAcma && gerekce.trim() === '' ? 'Kapanmış projeyi yeniden açmak için gerekçe yazın.' : undefined,
      iptal: iptalEdilecek && iptalGerekcesi.trim().length < 3 ? 'Görevleri iptal etmek için en az 3 karakter gerekçe yazın.' : undefined,
    };
    hatalarYaz(h);
    if (Object.values(h).some((x) => x !== undefined)) { hataNoYaz((n) => n + 1); return; }
    if (suruyor.current) return;
    suruyor.current = true;
    komut.mutate();
  };

  const siparisli = siparis === null ? false : 'siparişten';
  const musteriAdi = siparis === null ? firma?.ad ?? null : siparis.firmaAd;
  const satirlar: FormOzetSatiri[] = [
    ...(yeni ? [{ ad: 'Kategori', deger: kategori === '' ? null : kategoriAdi(kategori), zorunlu: true, varsayilan: siparisli, git: 'kategori' }] : []),
    ...(!yeni || musteriIsi ? [{ ad: 'Müşteri', deger: musteriAdi === null ? null : kisaFirmaAdi(musteriAdi), zorunlu: yeni, varsayilan: siparisli, git: 'musteri' }] : []),
    { ad: 'Ad', deger: ad.trim() === '' ? null : ad === oneri ? 'önerildi' : 'yazıldı', zorunlu: true, varsayilan: ad !== '' && ad === oneri ? 'siparişten' : false, git: 'ad' },
    { ad: 'Bitiş', deger: bitis === '' ? null : tarihMetni(bitis), varsayilan: bitis !== '' && bitis === siparis?.termin ? 'siparişten' : false, git: 'bitis' },
    ...(yeni ? [{ ad: 'Görevler', deger: sablonlar.adi(sablon), varsayilan: sablon === '' }] : [{ ad: 'Durum', deger: DURUM_METNI[durum], git: 'durum' }]),
  ];
  const varsayilanSablon = sablonlar.adi('');
  const digerleri = [yeni && sablon !== '' ? sablonlar.adi(sablon) : null, firmaKodu, aciklama.trim() === '' ? null : 'Açıklama var'].filter((x) => x !== null);
  const bas = baslangic === '' ? bugun() : baslangic;

  return (
    <Pencere
      acik tur="yan" formlu kapat={kapat} simge="kanban" degisti={hal !== ilkHal}
      baslik={yeni ? 'Yeni proje' : `Proje: ${proje.kod}`}
      altBaslik={yeni ? kodMetni(kategori, genel) : `${proje.kategori === undefined ? '' : `${proje.kategori} · ${kategoriAdi(proje.kategori)}. `}Proje no ve kategori değişmez.`}
    >
      <OzetliForm
        ozet={{ baslik: yeni ? 'Yeni proje' : proje.kod, sonuc: ad.trim() === '' ? 'Adsız proje' : ad, satirlar }}
        gonder={gonder} vazgec={kapat} suruyor={komut.isPending} hataNo={hataNo} kaydetAdi={iptalEdilecek ? 'Görevleri iptal et ve kapat' : 'Kaydet'}
      >
        {komut.isError && !(gerekceReddiMi(komut.error) && iptalEdilecek) && (
          <KayitHatasi
            ileti={acilmisOlabilir && !yenidenDenenebilirMi(komut.error)
              ? 'Proje açılmış olabilir. Bu pencereyi kapatıp Projeler listesine bakın; yoksa yeniden açın.'
              : hataIletisi(komut.error, 'Proje kaydedilemedi')}
            yenile={yenile}
          />
        )}
        {yeni && (
          <FormKarti simge="box" baslik="Neyin projesi?" not="Siparişi seçince müşteri, ad ve bitiş dolar.">
            <SiparisSecimi secili={siparis} sec={siparisSec} />
            {siparis === null && <div data-git="kategori"><KategoriSecimi deger={kategori} sec={kategoriSec} hata={hatalar.kategori} /></div>}
            {siparis === null && musteriIsi && <div data-git="musteri"><MusteriSecimi zorunlu secili={firma} hata={hatalar.firma} sec={(f) => { firmaYaz(f); hataSil('firma'); }} /></div>}
            {kategori !== '' && genelOlurMu(kategori) && (
              <IsaretKutusu etiket={`Yıllık genel proje (${kategori}-${GENEL_PROJE_EKI})`} checked={genel} onChange={(e) => { genelYaz(e.target.checked); }} />
            )}
          </FormKarti>
        )}
        <FormKarti simge="edit" baslik="Proje bilgileri" not={maliyetGorur ? 'Bütçe boşsa hedef plan maliyetidir.' : undefined}>
          <div className="tc-ozf-alanlar">
            <div data-tam="" data-git="ad">
              <Girdi
                etiket="Ad" required value={ad} maxLength={AD_ENCOK} autoComplete="off" hata={hatalar.ad} ipucu={ad !== '' && ad === oneri ? 'Siparişten önerildi, değiştirebilirsiniz.' : undefined}
                onChange={(e) => { adYaz(e.target.value); hataSil('ad'); }}
              />
            </div>
            {!yeni && (
              <>
                <div data-git="musteri">
                  {proje.siparisId === null ? <MusteriSecimi zorunlu={false} secili={firma} sec={firmaYaz} />
                    : <Girdi etiket="Müşteri" value={proje.firmaAd ?? '—'} disabled ipucu="Siparişe bağlı projenin müşterisi siparişten gelir." />}
                </div>
                <div data-git="durum"><Secim etiket="Durum" required value={durum} secenekler={DURUM_SECENEKLERI} onChange={(e) => { durumYaz(e.target.value as ProjeDurumu); hataSil('gerekce', 'iptal'); }} /></div>
              </>
            )}
            {yenidenAcma && (
              <div data-tam="">
                <CokSatir
                  etiket="Yeniden açma gerekçesi" required value={gerekce} maxLength={500} hata={hatalar.gerekce}
                  ipucu="Statü geçmişine yazılır." onChange={(e) => { gerekceYaz(e.target.value); hataSil('gerekce'); }}
                />
              </div>
            )}
            {tamamlaniyor && <div data-tam=""><KapanistaAcikGorevler gorevler={kapanis} gerekce={iptalGerekcesi} hata={hatalar.iptal} degistir={(g) => { iptalGerekcesiYaz(g); hataSil('iptal'); }} /></div>}
            <div data-yarim=""><HizliGirdi tarih etiket="Başlangıç" deger={baslangic} yaz={baslangicYaz} hazir={yeni ? [{ deger: bugun(), ad: 'Bugün' }] : []} /></div>
            <div data-yarim="" data-git="bitis">
              <HizliGirdi
                tarih etiket="Bitiş" deger={bitis} yaz={bitisYaz} ipucu={bitisIpucu(proje, bitis, siparis?.termin ?? null)}
                hazir={yeni ? [...(siparis === null || siparis.termin === null ? [] : [{ deger: siparis.termin, ad: 'Termin' }]), ...[1, 3, 6].map((n) => ({ deger: ayOtesi(bas, n), ad: `${String(n)} ay` }))] : []}
              />
            </div>
            {maliyetGorur && (
              <>
                <div data-yarim=""><Girdi etiket="Bütçe" inputMode="decimal" autoComplete="off" value={butceTutari} onChange={(e) => { butceYaz(e.target.value); }} /></div>
                <div data-yarim=""><Girdi etiket="Para birimi" value={butceParaBirimi} maxLength={3} onChange={(e) => { paraBirimiYaz(e.target.value.toUpperCase()); }} /></div>
              </>
            )}
          </div>
        </FormKarti>
        <FormBolmesi
          baslik="Diğer" ozet={digerleri.length > 0 ? digerleri.join(' · ') : yeni ? `görev şablonu${varsayilanSablon === null ? '' : ` (${varsayilanSablon})`}, firma kodu, açıklama` : 'firma kodu, açıklama'}
          dolu={digerleri.length > 0} acik={digerAcik || sablonlar.hata !== undefined} acikYaz={digerAcikYaz}
        >
          <div className="tc-ozf-alanlar">
            {yeni && (
              <Secim
                etiket="Görev şablonu" value={sablon} secenekler={sablonlar.secenekler} bosSecenek={sablonlar.bos} hata={sablonlar.hata}
                ipucu="Görevler proje açılınca Görevleri dağıt ekranında atanır; tarihler projenin başlangıç ve bitişinden gelir." onChange={(e) => { sablonYaz(e.target.value); }}
              />
            )}
            <FirmaKoduSecimi
              deger={firmaKodu} degistir={firmaKoduYaz} bosSecenek={yeni ? 'Siparişten (yoksa varsayılan)' : 'Seçilmedi'}
              ipucu="Üretim emri numarasındaki {FIRMA} bu koddur."
            />
            <div data-tam=""><CokSatir etiket="Açıklama" rows={2} value={aciklama} maxLength={1000} onChange={(e) => { aciklamaYaz(e.target.value); }} /></div>
          </div>
        </FormBolmesi>
      </OzetliForm>
    </Pencere>
  );
}
