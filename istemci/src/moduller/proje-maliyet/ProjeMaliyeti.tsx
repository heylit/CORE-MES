import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { EksikVeri, KalemSatiri, ProjeMaliyetCevabi, SapanIsEmri } from '#paylasilan/sozlesme/proje-maliyet.ts';
import { AcilirBolum, DurumKutusu, IkiSeriKarti, Kart, Rozet, SayiKarti, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KALEM_ADI, MaliyetTabani, tl } from './MaliyetTabani.tsx';
import { MasrafBelgeleri } from './MasrafBelgeleri.tsx';
import { FiyatsizMalzemeler } from './FiyatsizMalzemeler.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GIZLI, GIZLI_ACIKLAMA, GIZLI_BIRIKIM, GIZLI_KIRILIM, GIZLI_SAPMA, gizliVeyaDeger } from './gizli.ts';
import './proje-maliyet.css';

// Sekmeyi açan uç bu işlemi ister; Projeler sekmeyi yalnız buna sahip olana gösterir.
export const MALIYET_OKUMA_ISLEMI = 'finans.maliyet-oku';


const EKSIK_METNI: Record<EksikVeri, string> = {
  siparis_yok: 'Proje bir siparişe bağlı değil; termin, vade ve gecikme cezası bilinmez.',
  kur_yok: 'Siparişin para birimi için kur girilmemiş; gelir hesaplanmaz.',
  is_emirleri_bagli_degil: 'Üretim emirlerinin süreleri henüz bağlanmadı; işleme, ayar ve işçilik maliyeti boş.',
  fason_bagli_degil: 'Fason alım tutarları henüz bağlanmadı.',
  birim_maliyet_eksik: 'Bazı istasyon, kişi ya da malzemelerin birim maliyeti girilmemiş.',
  genel_gider_orani_yok: 'Finansta genel gider oranı girilmemiş; genel gider hesaplanmaz.',
  talas_dusulmedi: 'Bazı emirlerde talaş fiyatı, kütük ya da parça ağırlığı eksik; talaş değeri düşülmedi.',
  faiz_yok: 'Finansta TL faizi girilmemiş; bekleme finansmanı hesaplanmaz.',
  vade_yok: 'Siparişte ödeme vadesi girilmemiş; bekleme finansmanı üretim bitişine kadar hesaplandı.',
  amortisman_dahil_degil: 'Finanstaki genel gider oranı amortismanı içermiyor; makine amortismanı henüz hesaba girmez.',
  satirsiz_emir: 'Bazı üretim emirleri sipariş satırına bağlı değil; bu emirlerin geliri hesaba girmez.',
  butce_kuru_yok: 'Proje bütçesinin para birimi için kur girilmemiş; hedef plan maliyetidir.',
  is_emri_yok: 'Projenin üretim emri yok; maliyet ve gelir emir açılınca hesaplanır.',
  plan_tarihi_yok: 'Bazı iş emirleri canlı planda değil; bu işlerin bekleme finansmanı planı hesaplanmadı.',
  fason_siparisi_yok: 'Bazı fason işlerin siparişi açılmamış; fason tutarı ve katkı payı bilinmez.',
  iscilik_plani_yok: 'Rotada işçilik (kişi) süresi planlanmamış; gerçek katkı payı ve kâr riski plan girilince hesaplanır.',
};

// Hesaplanamayan sayının yerine nedeni yazılır: eksik bilgi listesi kapalı gelir, boş kart tek başına anlaşılmalı (PM-1 a, 4947).
const KART_NEDENI: Partial<Record<EksikVeri, string>> = {
  is_emri_yok: 'Üretim emri yok', is_emirleri_bagli_degil: 'Emir süreleri yok', kur_yok: 'Kur girilmemiş',
  iscilik_plani_yok: 'İşçilik planı yok', fason_siparisi_yok: 'Fason siparişi yok',
};
const KATKI_NEDENLERI: readonly EksikVeri[] = ['is_emri_yok', 'kur_yok', 'iscilik_plani_yok', 'fason_siparisi_yok'];
function nedenliTutar(m: ProjeMaliyetCevabi, tutar: number | null, adaylar: readonly EksikVeri[]): string {
  const olan = tutar === null ? adaylar.filter((e) => m.eksikler.includes(e)) : [];
  if (olan.includes('iscilik_plani_yok') && olan.includes('fason_siparisi_yok')) return 'İşçilik planı ve fason siparişi yok';
  return (olan[0] && KART_NEDENI[olan[0]]) ?? tl(tutar);
}

const yuzde = (x: number | null): string => (x === null ? '—' : `%${(x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`);
const isaretliYuzde = (x: number | null): string => (x === null ? '—' : `${x > 0 ? '+' : ''}${yuzde(x)}`);
const gunAy = (tarih: string): string => `${tarih.slice(8, 10)}.${tarih.slice(5, 7)}`;
const bolum = (pay: number | null, payda: number | null): number | null => (pay === null || payda === null || !(payda > 0) ? null : pay / payda);

// Gizli ayda yalnız genel gider satırı "Gizli" yazar; öteki kalemler oranla değişmez.
const kalemSutunlari = (gizli: boolean): Sutun<KalemSatiri>[] => {
  const g = (k: KalemSatiri): boolean => gizli && k.kalem === 'genel_gider';
  return [
    { anahtar: 'kalem', baslik: 'Kalem', hucre: (k) => KALEM_ADI[k.kalem] },
    { anahtar: 'plan', baslik: 'Plan', hizala: 'sag', mono: true, kirilmaz: true, hucre: (k) => gizliVeyaDeger(tl(k.plan), g(k)) },
    { anahtar: 'gerceklesen', baslik: 'Gerçekleşen', hizala: 'sag', mono: true, kirilmaz: true, hucre: (k) => gizliVeyaDeger(tl(k.gerceklesen), g(k)) },
    {
      anahtar: 'sapma', baslik: 'Sapma', hizala: 'sag', mono: true,
      hucre: (k) => (g(k) ? GIZLI : k.sapmaOrani !== null && k.sapmaOrani > 0 ? <Rozet ton="uyari">{isaretliYuzde(k.sapmaOrani)}</Rozet> : isaretliYuzde(k.sapmaOrani)),
    },
  ];
};

const IS_EMRI_SUTUNLARI: Sutun<SapanIsEmri>[] = [
  { anahtar: 'emir', baslik: 'İş emri', mono: true, kirilmaz: true, hucre: (s) => `${s.emirNo} · ${s.opNo}` },
  { anahtar: 'istasyon', baslik: 'İstasyon', hucre: (s) => s.istasyonAd ?? '—' },
  { anahtar: 'plan', baslik: 'Plan', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => tl(s.plan) },
  { anahtar: 'gerceklesen', baslik: 'Gerçekleşen', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => tl(s.gerceklesen) },
  { anahtar: 'sapma', baslik: 'Sapma', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => <Rozet ton="uyari">+{tl(s.sapma)}</Rozet> },
  { anahtar: 'neden', baslik: 'Neden', hucre: (s) => KALEM_ADI[s.neden] },
];

// Plan sayfasını görmeyene bağlantı çizilmez: "yetkiniz yok" sayfasına götürürdü.
const PLAN_SAYFASI = 'sayfa.plan';

function KarRiskiSeridi({ m }: { m: ProjeMaliyetCevabi }) {
  const { gecikmeGunu, gunlukOran, tutar, ceza } = m.karRiski;
  const planGorur = useOturum().data?.islemler.includes(PLAN_SAYFASI) === true;
  const oranMetni = `%${gunlukOran.toLocaleString('tr-TR')}/gün`;
  return (
    <Kart baslik="Gecikme kâr riski">
      <div className="tc-pm-risk">
        <span className="tc-pm-risk-deger">
          <span className="tc-pm-risk-etiket">Tahmini gecikme</span>
          <span className="mono">{gecikmeGunu === null ? '—' : `${gecikmeGunu} gün`}</span>
        </span>
        {m.fiyatGorunur && (
          <>
            <span className="tc-pm-risk-deger">
              <span className="tc-pm-risk-etiket">Kâr riski (katkı × {oranMetni} × gün)</span>
              <span className="mono">{m.genelGiderGizli ? GIZLI : tutar !== null && tutar > 0 ? <Rozet ton="hata">{tl(tutar)}</Rozet> : nedenliTutar(m, tutar, KATKI_NEDENLERI)}</span>
            </span>
            {ceza !== null && (
              <span className="tc-pm-risk-deger">
                <span className="tc-pm-risk-etiket">Sözleşme cezası</span>
                <span className="mono">{tl(ceza)}</span>
              </span>
            )}
          </>
        )}
        {planGorur && <Link className="tc-pm-risk-git" to="/plan"><Simge ad="gantt" /> Plana git</Link>}
      </div>
    </Kart>
  );
}

// 940 c: taban alma ve masraf bağı proje yazma işlemiyle.
const YAZMA_ISLEMI = 'projeler.yaz';

export function ProjeMaliyeti({ projeId }: { projeId: number }) {
  const yazabilir = useOturum().data?.islemler.includes(YAZMA_ISLEMI) === true;
  const sorgu = useQuery({
    queryKey: anahtarlar.maliyet(projeId),
    // 236 a: ekran yalnız okur; bitmiş iş emirlerini deftere sunucu işi yazar.
    queryFn: () => api.get<ProjeMaliyetCevabi>(`/proje-maliyet/${projeId}`),
  });
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Maliyet alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  const m = sorgu.data;
  if (!m) return <DurumKutusu durum="yukleniyor" />;

  const g = m.genelGiderGizli;
  const iscilikHaric = m.katkiPayi === null ? m.iscilikHaricKatki : null;
  const planaOran = bolum(m.gerceklesen, m.hedef);
  const kalemNoktalari = m.kalemler.flatMap((k) => (k.plan === null || k.gerceklesen === null || (k.plan === 0 && k.gerceklesen === 0)
    ? [] : [{ etiket: KALEM_ADI[k.kalem], birinci: k.plan, ikinci: k.gerceklesen }]));
  // 3384-c a: gizli ayda (2661 a) öneri kartı çizilmez.
  const fiyatsiz = g ? [] : (m.fiyatsizMalzemeler ?? []);

  return (
    <div className="tc-pm">
      {g && (
        <p className="tc-pm-uyari" role="note">
          <Rozet ton="bilgi"><Simge ad="lock" boyut="k" /> {GIZLI}</Rozet> {GIZLI_ACIKLAMA}
        </p>
      )}
      {m.fazlaAdet !== null && (
        // 4370 (kullanıcı kararı 10.12): kalem miktarını aşan adet gelire girmez, stokta kalır; üretim engellenmez, görünür olur.
        <p className="tc-pm-uyari" role="note">
          <Simge ad="layers" boyut="k" />{`Kalemden fazla üretilen: ${m.fazlaAdet.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} adet (gelire girmez, stokta)`}
        </p>
      )}
      <div className="tc-pm-kartlar">
        {m.fiyatGorunur && (
          <SayiKarti baslik="Proje geliri" simge="lira" metin={nedenliTutar(m, m.gelir, ['kur_yok'])}
            altMetin={m.siparis === null ? 'Siparişe bağlı değil' : `${m.siparis.no} · ${m.siparis.termin === null ? 'termin yok' : `termin ${gunAy(m.siparis.termin)}`}`} />
        )}
        {m.faturalanan !== null && (
          // 4897: gelir siparişten hesaplanır, iade orada görünmez; kesilen fatura ve iadesi yanında durur.
          <SayiKarti baslik="Faturalanan" simge="file" metin={tl(m.faturalanan)}
            altMetin={m.iade === null ? 'İade yok · KDV hariç' : `${tl(m.iade)} iade düşüldü · KDV hariç`} {...(m.iade === null ? {} : { ton: 'uyari' as const })} />
        )}
        {m.faturalananBilinmiyor && (
          <SayiKarti baslik="Faturalanan" simge="file" metin="—" altMetin="Fatura var; fiyatı ya da adedi eksik kalem yüzünden projenin payı hesaplanamıyor" />
        )}
        {m.fiyatGorunur && m.siparis !== null && m.siparis.paraBirimi !== 'TRY' && (
          <SayiKarti baslik="Kur farkı" simge="rotate" metin={m.kurFarki === null ? '—' : `${m.kurFarki > 0 ? '+' : ''}${tl(m.kurFarki)}`}
            altMetin="Faturalanan kısım bugünün kuruyla; tutara ve katkıya eklenmez" />
        )}
        <SayiKarti baslik="Gerçekleşen maliyet" simge="chart" metin={gizliVeyaDeger(nedenliTutar(m, m.gerceklesen, ['is_emri_yok', 'is_emirleri_bagli_degil']), g)}
          altMetin={g ? `${m.butce === null ? 'Hedef (plan)' : 'Bütçe'} ${gizliVeyaDeger(tl(m.hedef), m.butce === null)}`
            : planaOran === null ? `Hedef ${tl(m.hedef)}` : `Hedefin ${yuzde(planaOran)}'i · ${m.butce === null ? 'plan' : 'bütçe'} ${tl(m.hedef)}`} />
        {m.telafi !== null && (
          // 4322 D3: hurda/red sonrası yeniden üretimin maliyeti; gerçekleşene ve plana dahildir, ayrıca görünür.
          <SayiKarti baslik="Telafi maliyeti" simge="tool" metin={gizliVeyaDeger(tl(m.telafi.gerceklesen), g)}
            altMetin={`${m.telafi.emirSayisi} emir · plan ${gizliVeyaDeger(tl(m.telafi.plan), g)} · toplamlara dahil`} />
        )}
        {m.fiyatGorunur && (
          <SayiKarti baslik={iscilikHaric === null ? 'Tahmini katkı payı' : 'Katkı payı (işçilik hariç)'} simge="target"
            metin={g ? GIZLI : iscilikHaric !== null ? tl(iscilikHaric) : nedenliTutar(m, m.katkiPayi, KATKI_NEDENLERI)}
            altMetin={iscilikHaric !== null ? 'İşçilik planı yok; gerçek katkı bundan düşüktür' : `${gizliVeyaDeger(yuzde(m.katkiOrani), g)} · planlanan ${gizliVeyaDeger(yuzde(m.planlananKatkiOrani), g && m.butce === null)}`}
            ton={(m.katkiPayi ?? iscilikHaric ?? 0) < 0 ? 'hata' : 'bilgi'} />
        )}
        {m.fiyatGorunur && (
          <SayiKarti baslik="Bugüne kadarki sapma" simge="gauge" metin={g ? GIZLI : m.sapma === null ? '—' : `${m.sapma > 0 ? '+' : ''}${tl(m.sapma)}`}
            altMetin={`Bugüne kadarki plan ${gizliVeyaDeger(tl(m.bugunePlan), g)}`} ton={m.sapma !== null && m.sapma > 0 ? 'uyari' : 'bilgi'} />
        )}
        {fiyatsiz.length > 0 && (
          <SayiKarti baslik="Fiyatı bilinmeyen" simge="alert" metin={String(fiyatsiz.length)} altMetin="malzeme toplamlara girmedi" ton="uyari" />
        )}
      </div>
      {m.eksikKalemler.length > 0 && (
        <p className="tc-pm-uyari" role="note">
          <Simge ad="alert" boyut="k" />{`Toplamlara girmeyen kalemler (bilinmeyen tutar var): ${m.eksikKalemler.map((k) => KALEM_ADI[k]).join(', ')}.`}
        </p>
      )}
      {m.eksikler.length > 0 && (
        <AcilirBolum baslik={`${m.eksikler.length} eksik bilgi`} simge="alert">
          <ul className="tc-pm-uyarilar" aria-label="Eksik bilgiler">
            {m.eksikler.map((e) => <li key={e} className="tc-pm-uyari">{EKSIK_METNI[e]}</li>)}
          </ul>
        </AcilirBolum>
      )}
      <MaliyetTabani projeId={projeId} ozet={m.ozet} kalemler={m.kalemler} yazabilir={yazabilir} gizli={g} />
      <KarRiskiSeridi m={m} />
      <div className="tc-pm-grafikler">
        <IkiSeriKarti baslik="Birikimli maliyet (haftalık)" simge="chart" seriAdlari={['Plan', 'Gerçekleşen']} birim="TL"
          noktalar={m.haftalar.map((h) => ({ etiket: gunAy(h.hafta), birinci: h.planBirikimli, ikinci: h.gerceklesenBirikimli }))}
          altMetin={`Bugün ${gunAy(m.bugun)}`} {...(g ? { bosMetin: GIZLI_BIRIKIM } : {})} />
        <IkiSeriKarti baslik="Kalem kırılımı" simge="layers" seriAdlari={['Plan', 'Gerçekleşen']} birim="TL" noktalar={kalemNoktalari}
          {...(g ? { altMetin: GIZLI_KIRILIM } : {})} />
      </div>
      <Kart baslik="Kalemler">
        <Tablo etiket="Maliyet kalemleri" sutunlar={kalemSutunlari(g)} satirlar={m.kalemler} satirAnahtari={(k) => k.kalem} />
      </Kart>
      <FiyatsizMalzemeler malzemeler={fiyatsiz} />
      <MasrafBelgeleri projeId={projeId} ozet={m.ozet} yazabilir={yazabilir} />
      {m.fiyatGorunur && (
        <Kart baslik="En çok sapan iş emirleri">
          <Tablo etiket="En çok sapan iş emirleri" sutunlar={IS_EMRI_SUTUNLARI} satirlar={m.sapanIsEmirleri} satirAnahtari={(s) => s.isEmriId}
            bosMesaj={g ? GIZLI_SAPMA : 'Planın üstüne çıkan iş emri yok'} />
        </Kart>
      )}
    </div>
  );
}
