import { useQuery } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, Girdi, Menu, OnayPenceresi, Rozet, Secim, Simge, Tablo, type MenuOgesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { miktar, sayi, tarih, YOK, zaman } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { RR_ANAHTARI, useRrBaglami, type RrDurumu } from '../veri.ts';
import { IkameNotu } from '../../../uretim-emirleri/disari.ts';
import { secilenLotlar, useBolmeLotlari, type BolmeKomutu } from './LotDagilimi.tsx';
import { BekleyenLotlar, useIsinLotlari } from './BekleyenLotlar.tsx';
import {
  AdimSeridi, altEmirRotalari, altEmirTeslimleri, altEmirTurleri, BolmePaneli, bolmeSonucu, bosBolme, EK_TURLERI, partiRotasiReddi, takvimliBolme, type BolmeDurumu,
  type PartiRotaKaynagi,
} from './Bolme.tsx';
import type { useEmirKomutu } from './komut.ts';
import type { EkYeri } from './EkAdim.tsx';
import { EmirTuruPaneli } from './EmirTuru.tsx';
import { ReworkSatirlari } from './ReworkAdimi.tsx';
import { ArsivPenceresi, useArsivKapanisi } from './ArsiveAl.tsx';
import { AdetPenceresi, adetMenuNedeni } from './AdetPenceresi.tsx';
import { IptalPenceresi } from './IptalPenceresi.tsx';
import { DalRozeti } from '../rotalar/PatlamisRota.tsx';
import { ParcaRevizyonuUyarisi, ParcaRevRozeti } from './ParcaRevizyonu.tsx';
import { IS_EMRI_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import {
  acikMi, adimDugumu, adimDurumu, altDugumAdimlari, adimPlani, canliAdimPlani, durumAdi, durumGosterimi, emirAdimlari, emirAraligi, ilerleme, planOzeti, planSirasi, plandaMi, rotaFarki, sureMetni, sureOzetiNedenleri, type AdimSureOzeti,
  ONCELIK_ADI, eksikKalani, emirTalepTaslagi, musteridenMi, talepAcikMi, talepGunu, yeniOpNo, yururluktekiRevizyon, anaRotaMetni, anaRotasi, bolmeTurRotasi, tekRotaMetni, type AdimPlani, type EmirAdimi, type Emir,
  dagitimHedefi, ustKayitOzeti,
} from './kurallar.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { IhtiyacSatinAlma, MalzemeIhtiyaciCevabi, MalzemeIhtiyaciSatiri } from '#paylasilan/sozlesme/recete-rota.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { AdimliEmirCevabi, TakvimPartileriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { planMetni, tamponRozeti, turAdi, type TamponRozeti } from './gorunum.ts';
import { seriRotasiNotu } from './kurallar.ts';
import type { AdimTablosuYuvasi, TabloSatiri } from '../../../uretim-emirleri/disari.ts';
import { useSmartesPlanBildirimi } from '../../../uretim-emirleri/disari.ts';

const KANBAN_YOLU = '/recete-rota/kanban';
// Kapanış onayları emrin ana yerindedir (3003 a).
const KAPANIS_EVI = '/uretim-emirleri/kapanis';
// Talep satın alma merkezinde değil, talep açanın Taleplerim sayfasında açılır (2405 a).
const TALEP_YOLU = '/taleplerim?bolum=yeni';
const TALEP_DURUMU: Record<NonNullable<IhtiyacSatinAlma['talepDurumu']>, string> = {
  taslak: 'taslak', talep_onayda: 'talep onayında', onayi_kaldirildi: 'onayı kaldırıldı', teklif_isteniyor: 'teklif toplanıyor', degerlendirme: 'değerlendirmede', onayda: 'onay bekliyor', siparis_verildi: 'sipariş verildi',
  teslim_alindi: 'teslim alındı', iptal: 'iptal',
};
const alimRozeti = (s: Omit<IhtiyacSatinAlma, 'digerleri'>): ReactNode => (s.asama === 'talep'
  ? <Rozet key={`talep ${s.no ?? ''}`} ton="bilgi" gorunum="cizgi">Talep {s.no}{s.talepDurumu ? ` · ${TALEP_DURUMU[s.talepDurumu]}` : ''}</Rozet>
  : <Rozet key={`siparis ${s.no ?? ''}`} ton="tamam" gorunum="cizgi">Sipariş {s.no ?? ''}{s.termin ? ` · geliş ${tarih(s.termin)}` : ''}</Rozet>);
// Malzemenin bu emre açık talep ve siparişleri, en ileri aşama önde; fiyat ve tedarikçi yok.
function satinAlmaHucresi(e: MalzemeIhtiyaciSatiri): ReactNode {
  const s = e.satinAlma;
  // Alınacak malzemenin talebi de ön talebi de yoksa bu görünür olmalıdır; alınacak yoksa satın alma beklenmez.
  if (s === null) return Number(e.alinacak) > 1e-6 ? <Rozet ton="hata">Talep yok</Rozet> : YOK;
  if (s.asama === 'musteriden') return <Rozet ton="uyari" gorunum="cizgi">Müşteriden beklenen {miktar(Number(e.alinacak), e.birim)}</Rozet>;
  if (s.asama === 'on_talep') return <Rozet ton="uyari" gorunum="cizgi">Ön talep {miktar(Number(e.alinacak), e.birim)}</Rozet>;
  return s.digerleri === undefined ? alimRozeti(s) : <span className="tc-rr3-etiketler">{[s, ...s.digerleri].map(alimRozeti)}</span>;
}

interface Ozellikler {
  durum: RrDurumu;
  emir: Emir;
  yetki: EkranOzellikleri['yetki'];
  git: EkranOzellikleri['git'];
  komut: ReturnType<typeof useEmirKomutu>;
  emirAc: (id: string) => void;
  kapat: () => void;
}

// Eski ekranın plan hücresi: tarih renkli kalın yazı, tampon yanında küçük hap; tarih yoksa düz metin (plan dışı, motor yok).
export function PlanHucresi({ plan, tampon }: { plan: ReturnType<typeof planMetni>; tampon: TamponRozeti | null }) {
  return (
    <>
      {plan.ton ? <b className="tc-rr3-plan-t" data-ton={plan.ton}>{plan.metin}</b> : <span className="tc-rr3-plan-t">{plan.metin}</span>}
      {tampon && <span className="tc-rr3-tampon" data-tampon={tampon.tur} title={tampon.ipucu}>{tampon.metin}</span>}
    </>
  );
}

// Emir ayrıntısı (1100 B): listenin yanındaki panel. Emrin alanları burada düzenlenmez (812 a; ilerleme terminalden gelir). Sıra: başlık ve
// üç bilgi, uyarılar, adımlar ve malzeme, en altta tek eylem çubuğu. Seyrek ya da geri alınamaz işler (böl, katılma, geri katma, iptal)
// "Diğer" menüsündedir (1102 a). Emrin ana yeri Üretim Emirleri'dir (3003 a): işlemler orada aşağıdaki parçalarla çizilir; Reçete ve Rota'daki
// liste salt okunur yetkiyle çizer, düğmeler görünmez. Üretim yeri, stoğa işleme ve kapanış onayı Üretim Emirleri'ndedir.
export function EmirAyrintisi({ durum: d, emir: o, yetki, git, komut, emirAc, kapat }: Ozellikler) {
  const yonlen = useNavigate();
  const smartesPlanBildirimi = useSmartesPlanBildirimi();
  const [iptal, setIptal] = useState(false);
  const [arsiv, setArsiv] = useState(false);
  const [islem, setIslem] = useState<'bol' | 'katil' | null>(null);
  const urun = d.items?.find((i) => i.id === o.itemId) ?? null;
  const adimlar = emirAdimlari(d, o);
  const plan = planOzeti(d, d.planYerlesim, o, d.planCanli);
  const pm = planMetni(plan);
  const tampon = tamponRozeti(plan);
  const il = ilerleme(d, o);
  const rev = o.rev === null ? null : d.routeRevs?.find((r) => r.id === o.rev) ?? null;
  const yururlukte = yururluktekiRevizyon(d, o.itemId);
  const fark = rotaFarki(d, o);
  const surum = { surum: o.surum };
  const yuzde = il.toplam ? Math.round((il.biten / il.toplam) * 100) : o.status === 'tamam' ? 100 : 0;
  const ana = o.parentId === null ? null : d.emirler?.orders.find((x) => x.id === o.parentId) ?? null;
  const acik = acikMi(o);
  // 4282: partilere dağıtılmış ana emir (üst kayıt) üretmez: bölünmez, adım eklenmez; adet yerine partileri gösterilir.
  const ustKayit = ustKayitOzeti(d.emirler?.orders ?? [], o);
  const uretir = acik && ustKayit === null;
  const sira = planSirasi(d).findIndex((x) => x.id === o.id);
  const ueAc = () => { void yonlen(`/uretim-emirleri/${String(o.kayitNo)}`); };
  const rotaMetni = o.rotasiz ? 'Rotasız'
    : rev ? `${rev.no}, ${fark ? 'emrin rotası' : 'yürürlükteki'}` : yururlukte ? `${yururlukte.no}, yürürlükteki` : null;
  const diger: MenuOgesi[] = [
    ...(uretir && yetki.emirBol && adimlar.length > 0 ? [{ anahtar: 'bol', baslik: 'Böl (parti ya da kol)', simge: 'layers' as const, sec: () => { setIslem('bol'); } }] : []),
    ...(o.kol && acik && yetki.emirBol ? [{ anahtar: 'katil', baslik: 'Katılma ya da ayrı ilerleme', simge: 'route' as const, sec: () => { setIslem('katil'); } }] : []),
    ...(ana && acik && yetki.emirBol ? [{
      anahtar: 'kat', baslik: o.kol ? 'Kolu geri al' : 'Ana emre geri kat', simge: 'back' as const, ton: 'tehlike' as const,
      sec: () => {
        void komut.calistir('emir-birlestir', { id: o.id, surum: o.surum }, `${o.no} ${ana.no} emrine geri katıldı.`)
          .then((c) => { if (c.tamam) emirAc(ana.id); });
      },
    }] : []),
    // 2721: başlamış emir iptal edilemez (sahibi reddeder); uyarı ve durdurmayla arşive alınır, kapanış açık kalır.
    ...(acik && yetki.emirIptal && o.status !== 'uretimde' ? [{ anahtar: 'iptal', baslik: 'İptal et', simge: 'x' as const, ton: 'tehlike' as const, sec: () => { setIptal(true); } }] : []),
    ...(acik && yetki.emirIptal && o.status === 'uretimde'
      ? [{ anahtar: 'arsiv', baslik: 'Durdur ve arşive al', simge: 'box' as const, ton: 'tehlike' as const, sec: () => { setArsiv(true); } }] : []),
  ];

  return (
    <section className="tc-rr3-ayrinti" aria-label={`${o.no} ayrıntısı`}>
      <header className="tc-rr3-pbas">
        <Dugme className="tc-rr3-geri" simge="chev-left" onClick={kapat}>Emirler</Dugme>
        <h3 className="tc-rr3-emirno">{o.no}</h3>
        <ParcaRevRozeti emir={o} rotaHarfi={o.rotasiz ? null : rev?.no ?? yururlukte?.no ?? null} />
        <span className="tc-rr3-durum" data-durum={o.status} data-ton={durumGosterimi(o).ton}>{durumAdi(o)}</span>
        <Dugme className="tc-rr3-kapat" simge="x" aria-label="Ayrıntıyı kapat" onClick={kapat} />
      </header>
      <p className="tc-rr3-purun">
        {urun ? <><b>{urun.code}</b> {urun.name}</> : 'Ürün okunamadı'}
        <small> · {ustKayit ? `${String(ustKayit.parti)} parti, ${sayi(ustKayit.adet)}` : sayi(o.qty)} {urun?.unit ?? ''} · {turAdi(o.tur)}{o.priority <= 2 ? ` · ${ONCELIK_ADI[o.priority] ?? ''}` : ''}</small>
      </p>
      <dl className="tc-rr3-bilgi">
        <div><dt>Teslim</dt><dd>{tarih(o.due)}</dd></div>
        <div>
          <dt>Plan bitiş</dt>
          <dd><PlanHucresi plan={pm} tampon={tampon} />{pm.alt && <small className="tc-rr3-plan-alt" data-ton={pm.altTon ?? undefined}>{pm.alt}</small>}</dd>
        </div>
        <div className="tc-rr3-ilerleme">
          <dt>İlerleme {il.toplam ? `${String(il.biten)}/${String(il.toplam)}` : ''}</dt>
          <dd><progress max={100} value={yuzde} aria-label={`İlerleme ${String(il.biten)}/${String(il.toplam)}`} /></dd>
        </div>
      </dl>

      {/* Parça revizyonu uyarısı yalnız bu panelde: emir sayfası kendi şeridini çizer (EmirAdimBolumu orada gömülüdür). */}
      <ParcaRevizyonuUyarisi emir={o} />
      <EmirUyarilari durum={d} emir={o} yetki={yetki} komut={komut} bittiNotu bolAc={() => { setIslem('bol'); }} />

      <EmirYapisi durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} islem={islem} islemKapat={() => { setIslem(null); }} />
      {o.rotasiz && <RotasizAdimlar durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} />}
      <PlanBolumu durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} />

      <p className="tc-rr3-meta">
        {o.start && <span>Başlangıç <b>{tarih(o.start)}</b></span>}
        {rotaMetni && <span>Rota <b>{rotaMetni}</b></span>}
        {sira >= 0 && <span>Plan sırası <b>{sira + 1}</b></span>}
        {o.note && <span>Not <b>{o.note}</b></span>}
      </p>

      <div className="tc-rr3-eylem">
        {/* Emrin işlemleri Üretim Emirleri'ndedir (3003 a); buradaki liste salt okunurdur. */}
        <Dugme simge="list" onClick={ueAc}>Üretim Emirleri'nde aç</Dugme>
        <Dugme simge="route" onClick={() => { git('schema', o.itemId); }}>Akışta aç</Dugme>
        {plandaMi(o) && <Dugme simge="grid" onClick={() => { void yonlen(KANBAN_YOLU); }}>Kanbanda göster</Dugme>}
        {ana && <Dugme simge="back" onClick={() => { emirAc(ana.id); }}>Ana emir {ana.no}</Dugme>}
        {diger.length > 0 && <Menu etiket={`${o.no} için diğer işlemler`} metin="Diğer" ogeler={diger} />}
        {o.status === 'taslak' && yetki.emirPlanaAl && (
          <Dugme tur="birincil" simge="play" className="tc-rr3-ana" yukleniyor={komut.mesgul} onClick={() => { void komut.calistir('emir-serbest', { id: o.id, ...surum }, 'Emir plana alındı.').then((c) => { if (c.tamam) void smartesPlanBildirimi(o.kayitNo); }); }}>
            Plana al
          </Dugme>
        )}
      </div>

      <IptalPenceresi emir={o} acik={iptal} kapat={() => { setIptal(false); }} komut={komut} />
      <ArsivPenceresi emir={o} acik={arsiv} kapat={() => { setArsiv(false); }} komut={komut} />
    </section>
  );
}

// Emrin uyarıları: rota revizyonu farkı ve arşivdeki açık kapanış; `bittiNotu` Reçete ve Rota listesinde üretimi biten emre yol gösterir.
// `yalniz`: emir sayfası uyarıları kendi bandında dizer; işi durduran (rota farkı) orada katlanmaz, bu yüzden ayrı istenir.
export type UyariTuru = 'durduran' | 'oteki';
function EmirUyarilari({ durum: d, emir: o, yetki, komut, bittiNotu = false, bolAc, yalniz }: {
  durum: RrDurumu; emir: Emir; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>; bittiNotu?: boolean; bolAc?: () => void; yalniz?: UyariTuru;
}) {
  const oteki = yalniz !== 'durduran';
  const yonlen = useNavigate();
  // 4371 madde 1: kalemin 2+ satırlı teslim takvimi bu emirde dağıtılmadıysa ilk teslim satırı; kök ve açık emirde sorulur, sunucu hesaplar.
  const takvimIsareti = useQuery({
    queryKey: [...RR_ANAHTARI, 'takvim-isareti', o.id, o.surum] as const,
    enabled: oteki && acikMi(o) && o.ustKayit !== true && o.parentId === null,
    queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${encodeURIComponent(o.id)}`),
    retry: false,
  }).data?.emir.dagitilmamisTakvim ?? null;
  const bolebilir = bolAc !== undefined && yetki.emirBol && emirAdimlari(d, o).length > 0;
  const arsivKapanisi = useArsivKapanisi(o).data ?? null;
  const fark = rotaFarki(d, o);
  // 3411 a: not, ürünün bu türe bağlı rotası varsa çıkar; rotalar yeni emir formu ve bölmeyle aynı önbellekten okunur.
  const urunNo = Number(o.itemId);
  const urunRotalari = useQuery({
    queryKey: [...RR_ANAHTARI, 'urun-rotalari', urunNo] as const,
    enabled: oteki && o.tur !== 'seri' && !o.rotasiz && o.rev !== null && Number.isInteger(urunNo) && urunNo > 0,
    queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunNo)}`),
    retry: false,
  });
  const seri = seriRotasiNotu(d, o, urunRotalari.data?.rotalar);
  return (
    <>
      {oteki && takvimIsareti && (
        <div className="tc-rr3-uyari-kutu" role="status" data-takvim-isareti="">
          <Simge ad="calendar" />
          <span>Teslim takvimi dağıtılmadı; ilk teslim {tarih(takvimIsareti.ilkTermin)}, {sayi(takvimIsareti.ilkAdet)} adet</span>
          {bolebilir && <Dugme simge="layers" onClick={bolAc}>Bölme'den dağıt</Dugme>}
        </div>
      )}
      {oteki && seri && (
        <div className="tc-rr3-uyari-kutu" data-ton="bilgi" role="status"><Simge ad="route" /><span>{seri}</span></div>
      )}
      {yalniz !== 'oteki' && fark && (
        <div className="tc-rr3-uyari-kutu" role="status">
          <Simge ad="layers" />
          <span>
            Bu emir Rota {fark.eskiNo} ile açıldı; yürürlükte Rota {fark.yeniNo} var.
            {fark.eklenen.length > 0 && ` Rotaya eklenen: ${fark.eklenen.map((x) => `OP ${String(x.opNo)}${x.ad ? ` ${x.ad}` : ''}`).join(', ')}.`}
            {fark.cikan.length > 0 && ` Rotadan çıkan: ${fark.cikan.map((x) => `OP ${String(x)}`).join(', ')}.`}
            {' '}Başlamış ya da bitmiş adımlar değişmez.
          </span>
          {yetki.rotaEmreKopyala && (
            <Dugme
              simge="rotate" yukleniyor={komut.mesgul}
              onClick={() => {
                void komut.calistir('emir-rota-guncelle', { id: o.id }).then((c) => {
                  if (!c.tamam) return;
                  const degisen = (c.sonuc as { degisenler?: string[] } | null)?.degisenler ?? [];
                  komut.bildir('tamam', degisen.length ? degisen.join(', ') : 'Emrin rotası güncellendi.');
                });
              }}
            >
              Rotayı güncelle
            </Dugme>
          )}
        </div>
      )}
      {oteki && arsivKapanisi && arsivKapanisi.asama !== 'tamam' && (
        <div className="tc-rr3-uyari-kutu" data-ton="bilgi" role="status">
          <Simge ad="clipboard-check" />
          <span>Emir arşivde; kapanış açık. Sayılanlar stoğa işlenir, eksikler kararla ya da muafiyetle kapanır.</span>
          <Dugme simge="next" onClick={() => { void yonlen(`${KAPANIS_EVI}?emir=${String(o.kayitNo)}`); }}>Kapanış onayları</Dugme>
        </div>
      )}
      {bittiNotu && o.status === 'tamam' && !o.kapanisSonucu && (
        <div className="tc-rr3-uyari-kutu" data-ton="bilgi" role="status">
          <Simge ad="clipboard-check" />
          <span>Üretimi bitti: aşağıda stoğa işlenir, kapanış onaylarıyla kapanır.</span>
          <Dugme simge="next" onClick={() => { void yonlen(`${KAPANIS_EVI}?emir=${String(o.kayitNo)}`); }}>Kapanış onayları</Dugme>
        </div>
      )}

    </>
  );
}

// Ek operasyonun girebileceği yerler: emrin kendi adımları (kolda kendi aralığı) ve ek adımları, op sırasıyla.
export function ekYerleri(d: RrDurumu, o: Emir, adimlar: readonly EmirAdimi[]): EkYeri[] {
  const { ilk, son } = emirAraligi(o, adimlar.length);
  const kisa = (opId: string | null, ad: string) => d.opdefs?.find((x) => x.id === opId)?.abbr ?? ad;
  return [
    ...adimlar.filter((a) => a.sira >= ilk && a.sira <= son).map((a) => ({ opNo: a.opNo, baslik: `OP ${String(a.opNo)} ${kisa(a.opId, a.ad)}` })),
    ...(o.ekAdimlar ?? []).map((e) => ({ opNo: e.opNo, baslik: `OP ${String(e.opNo)} ${kisa(e.opId, e.ad)}` })),
  ].sort((a, b) => a.opNo - b.opNo);
}

// Alt emir bilgisi her zaman; bölme ve katılma panelleri yalnız "Diğer" menüsünden seçilince açılır (1102 a), içerikleri değişmez.
function EmirYapisi({ durum: d, emir: o, adimlar, yetki, komut, islem, islemKapat }: {
  durum: RrDurumu; emir: Emir; adimlar: EmirAdimi[]; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>;
  islem: 'bol' | 'katil' | null; islemKapat: () => void;
}) {
  const [bolme, setBolme] = useState<BolmeDurumu>(bosBolme(false));
  const yonlen = useNavigate();
  // 4323 D3b: siparişten gelen emrin teslim takvimi Bölme'nin varsayılan partileridir; panel açılınca bir kez doldurulur, vazgeçince sıfırlanır.
  const takvimSorgusu = useQuery({
    queryKey: [...RR_ANAHTARI, 'takvim-partileri', o.id, o.surum] as const,
    enabled: islem === 'bol' && o.ustKayit !== true,
    queryFn: () => api.get<TakvimPartileriCevabi>(`/adimli-emirler/${String(o.id)}/takvim-partileri`),
    retry: false,
  });
  const takvim = takvimSorgusu.data?.partiler ?? [];
  const [takvimUygulandi, setTakvimUygulandi] = useState(false);
  if (islem === 'bol' && !takvimUygulandi && takvim.length > 0 && bolme.tur === null) {
    setTakvimUygulandi(true);
    setBolme(takvimliBolme(takvim));
  }
  const bolmeKapat = () => { setBolme(bosBolme(false)); setTakvimUygulandi(false); islemKapat(); };
  // 3296-2 a: ürünün rotaları (yeni emir formuyla aynı önbellek); bölmede partinin türünün rotası buradan okunur, okunamazsa çizilmez.
  const urunNo = Number(o.itemId);
  const urunRotalari = useQuery({
    queryKey: [...RR_ANAHTARI, 'urun-rotalari', urunNo] as const,
    enabled: islem === 'bol' && !o.rotasiz && Number.isInteger(urunNo) && urunNo > 0,
    queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunNo)}`),
    retry: false,
  });
  // 3578: Parti rotası alanının kaynağı; rotasız emirde alan yoktur.
  const anaRota = anaRotasi(urunRotalari.data, o);
  const rotaKaynagi: PartiRotaKaynagi | undefined = o.rotasiz ? undefined : {
    durum: urunRotalari.isError ? 'okunamadi' : urunRotalari.data === undefined ? 'yukleniyor' : 'hazir',
    yenile: () => { void urunRotalari.refetch(); },
    tekRota: tekRotaMetni(urunRotalari.data), ana: anaRotaMetni(urunRotalari.data, anaRota),
    coz: (tur, secilen) => bolmeTurRotasi(d, urunRotalari.data, o, anaRota, tur, secilen),
  };
  const emirler = d.emirler?.orders ?? [];
  const ana = o.parentId === null ? null : emirler.find((x) => x.id === o.parentId) ?? null;
  const altlar = emirler.filter((x) => x.parentId === o.id);
  const partiler = altlar.filter((x) => x.kol === null);
  const toplam = partiler.reduce((a, x) => a + x.qty, o.qty);
  const acik = acikMi(o);
  const kisa = (j: number) => { const a = adimlar[j - 1]; return a ? d.opdefs?.find((x) => x.id === a.opId)?.abbr ?? a.ad : String(j); };
  // Ayrı ilerleyen kolun katılma yeri rotanın sonrasıdır (sunucu: birlesmeOpNo boş).
  const kolAyri = o.kol !== null && o.kol.m > adimlar.length;
  const opStatus = d.emirler?.opStatus ?? {};
  const opProg = d.emirler?.opProg ?? {};
  const baslamis = adimlar.filter((a) => {
    const k = `${o.id}|root|${String(a.sira)}`;
    return Object.keys(opStatus).some((x) => x === k || x.startsWith(`${k}~`)) || Object.entries(opProg).some(([x, v]) => (x === k || x.startsWith(`${k}~`)) && v > 0);
  }).map((a) => a.sira);
  // 4282: dağıtılacak adet, sunucunun kuralıyla: bitmemiş ilk adımın eldeki adedinden o adımda sayılmış adet düşülür.
  const hedef = dagitimHedefi(o, adimlar.map((a) => a.sira), opStatus, opProg, d.emirler?.opSaglam ?? {}, d.emirler?.opGiden ?? {});
  const girdi = {
    anaAd: o.no, miktar: o.qty, adimSayisi: adimlar.length, aralik: emirAraligi(o, adimlar.length),
    mevcutKollar: altlar.filter((x) => x.kol !== null).map((x) => ({ n: x.kol!.n, m: x.kol!.m, miktar: x.qty })),
    bitti: (j: number) => adimDurumu(o, j, opStatus) === 'tamam',
    dagitilacak: hedef.dagitilacak, islenen: hedef.islenen, ...(hedef.fasonda === true ? { fasonda: true as const } : {}),
  };

  // Bölme komutu; lot önerisi de aynı gövdeyle sorulur.
  const bolmeKomutu = (r: NonNullable<ReturnType<typeof bolmeSonucu>>): BolmeKomutu => {
    const ekAdimlar = bolme.ekler.map((e) => ({
      tur: e.tur, sonra: e.sonra, ad: e.ad.trim() || (d.opdefs?.find((x) => x.id === e.opId)?.name ?? ''), operasyonTipiId: e.opId,
      ayarSuresiDk: sureMetni(e.ayar), birimSureDk: sureMetni(e.birim), aciklama: e.aciklama.trim(),
    }));
    const turler = altEmirTurleri(bolme, r.siralar, o.tur);
    const rotalar = altEmirRotalari(bolme, r.siralar);
    const teslimler = altEmirTeslimleri(bolme, r.siralar);
    const turu = (i: number) => { const t = turler[i]; return t === undefined ? {} : { emirTuru: t }; };
    if (bolme.tur === 'kol') {
      return { ad: 'emir-bol', govde: { id: o.id, adet: r.partiler[0], kolN: bolme.n, kolM: bolme.m, surum: o.surum, ekAdimlar, ...turu(0) }, adlar: ['Kol'] };
    }
    const partiler = r.partiler.map((adet, i) => {
      const rotaId = rotalar[i];
      return { adet, ...turu(i), ...(rotaId === undefined ? {} : { rotaId }), ...teslimler[i] };
    });
    return { ad: 'emir-partilere-dagit', govde: { id: o.id, surum: o.surum, partiler }, adlar: r.siralar.map((i) => `Parti ${String(i + 1)}`) };
  };
  const isinLotlari = useIsinLotlari(o.id, o.surum ?? null, acik && yetki.emirBol && (islem === 'bol' || altlar.length > 0));
  const bolunen = islem === 'bol' && o.ustKayit !== true ? bolmeSonucu(girdi, bolme) : null;
  const lotlar = useBolmeLotlari(o.id, isinLotlari.data?.cokLotlu === true, bolunen?.hazir === true && bolunen.engel === null ? bolmeKomutu(bolunen) : null);
  const bol = async () => {
    const r = bolmeSonucu(girdi, bolme);
    if (!r?.hazir) { komut.bildir('hata', r?.ileti ?? r?.ipucu ?? 'Bölmeyi tamamlayın.'); return; }
    if (lotlar.engel !== null) { komut.bildir('hata', lotlar.engel); return; }
    const { ad, govde } = bolmeKomutu(r);
    if (bolme.tur === 'kol') {
      const c = await komut.calistir(ad, { ...govde, ...secilenLotlar(lotlar, 0) },
        `Kol ${sayi(r.partiler[0])} adetle ${String(bolme.n)}. adımdan sonra ayrıldı, ${String(bolme.m)}. adımda ${o.no} emrine yeniden bağlanır.`);
      if (c.tamam) bolmeKapat(); else lotlar.yenile();
      return;
    }
    if (r.engel !== null) { komut.bildir('hata', r.engel); return; }
    // 4282: bütün partiler tek istekte açılır; biri reddedilirse hiçbiri açılmaz, adetler formda kalır. Sunucu rotayı yürürlükte
    // bulmadıysa (başkası yürürlükten kaldırmış olabilir) rota listesi yenilenir; hangi partinin rotası olduğu iletide söylenmez, ilk elle
    // rotalı partinin alanının altında gösterilir.
    const rotalar = altEmirRotalari(bolme, r.siralar);
    const partiler = (govde['partiler'] as object[]).map((p, i) => ({ ...p, ...secilenLotlar(lotlar, i) }));
    const c = await komut.calistir(ad, { ...govde, partiler });
    if (!c.tamam) {
      lotlar.yenile();
      if (c.hata !== undefined && partiRotasiReddi(c.hata)) {
        void urunRotalari.refetch();
        const elle = r.siralar.find((_, k) => rotalar[k] !== undefined);
        if (elle !== undefined) setBolme({ ...bolme, rotaHatasi: { parti: elle, ileti: c.hata } });
      }
      return;
    }
    bolmeKapat();
    komut.bildir('tamam', `${o.no} ${String(r.partiler.length)} partiye dağıtıldı${hedef.islenen > 0 ? `; ${hedef.fasonda === true ? 'fasona gitmiş' : 'sayılmış'} ${sayi(hedef.islenen)} adet ana emirde kalır` : '; ana emir partilerin üst kaydı oldu'}.`);
  };

  return (
    <div className="tc-rr3-yapi">
      {o.parentId !== null && (
        <p className="tc-rr3-ipucu">
          {o.kol && kolAyri
            ? `Kol emri: ana emrin ${String(o.kol.n)}. adımından sonra ${sayi(o.qty)} adetle ayrılır ve ana emre katılmaz; ana rotanın kalan adımlarını bu emir kendisi yapar.`
            : o.kol
              ? `Kol emri: ana emrin ${String(o.kol.n)}. adımından sonra ${sayi(o.qty)} adetle ayrılır, ${String(o.kol.m)}. adımında ana emre yeniden bağlanır; ara adımları bu emir, ana emir de kalan miktarla yapar.`
              : 'Alt emir: ana emre bağlı parti.'}
          {ana ? '' : ' Ana emri listede yok.'}
        </p>
      )}
      {acik && yetki.emirAdimYaz && <ReworkSatirlari durum={d} emir={o} komut={komut} />}
      {o.kol && acik && islem === 'katil' && yetki.emirBol && (
        <div className="tc-rr3-katil">
          <h4>Kolun devamı</h4>
          {/* 1825 a+b: kol ya ana kola yeniden katılır (varsayılan) ya da ana rotanın kalan adımlarını kopyalayıp ayrı ilerler; emir sayısı değişmez. */}
          <div className="tc-rr3-arac" role="group" aria-label="Kolun devamı">
            <Dugme tur={kolAyri ? 'ikincil' : 'birincil'} simge="route" aria-pressed={!kolAyri} disabled={!kolAyri || komut.mesgul || o.kol.n + 1 > adimlar.length}
              onClick={() => {
                // Hatalı parça kolunun varsayılanı gibi ayrıldığı adımın ardılında katılır; başka adım aşağıdaki şeritten seçilir.
                const m = o.kol!.n + 1;
                islemKapat();
                void komut.calistir('emir-katilma', { id: o.id, m, surum: o.surum }, `${o.no} ${String(m)}. adımda ${ana?.no ?? 'ana emre'} bağlanır.`);
              }}>
              Ana kola katılır
            </Dugme>
            <Dugme tur={kolAyri ? 'birincil' : 'ikincil'} simge="layers" aria-pressed={kolAyri} disabled={kolAyri || komut.mesgul}
              onClick={() => {
                islemKapat();
                void komut.calistir('emir-katilma', { id: o.id, m: null, surum: o.surum }, `${o.no} ayrı ilerler: ana rotanın kalan adımları bu emre kopyalandı.`);
              }}>
              Ayrı ilerler
            </Dugme>
          </div>
          <p className="tc-rr3-ipucu">
            {kolAyri
              ? 'Bu kol ana emre katılmaz; ana rotanın kalan adımları bu emirdedir. "Ana kola katılır" ya da aşağıdan bir adım seçilirse kopyalanan bekleyen adımlar silinir ve kol o adımda katılır.'
              : `Bu kol ana emre ${String(o.kol.m)} ${kisa(o.kol.m)} adımında katılır. Başka adım seçin ya da "Ayrı ilerler"i seçin; seçim hemen uygulanır.`}
          </p>
          <AdimSeridi
            etiket="Katılma adımı" adimlar={adimlar} opdefs={d.opdefs} istasyonlar={d.stations}
            durum={(j) => (j === o.kol!.n ? ['ayril', 'Kol bu adımdan sonra ayrılır'] : j === o.kol!.m ? ['birles', 'Şu an burada katılır']
              : j > o.kol!.n && j < o.kol!.m ? ['kol', 'Kol yapar'] : ['', ''])}
            secili={(j) => j === o.kol!.m}
            sec={(j) => {
              islemKapat();
              void komut.calistir('emir-katilma', { id: o.id, m: j, surum: o.surum }, `${o.no} ${String(j)}. adımda ${ana?.no ?? 'ana emre'} bağlanır.`);
            }}
          />
          <div className="tc-rr3-arac"><Dugme onClick={islemKapat}>Vazgeç</Dugme></div>
        </div>
      )}
      {altlar.length > 0 && <p className="tc-rr3-ipucu">{altlar.length} alt emir listede bu emrin altında görünür.</p>}
      {acik && yetki.emirBol && altlar.length > 0 && <BekleyenLotlar emirId={o.id} surum={o.surum ?? null} bekleyen={isinLotlari.data?.bekleyen ?? []} />}
      {o.ustKayit === true ? (
        <p className="tc-rr3-ipucu" data-ust-kayit="">
          Bu emir partilere dağıtıldı: üretmez, partilerin üst kaydıdır. Adımlar partilerde yürür; durumu partilerinden gelir, son parti kapanınca kapanır.
        </p>
      ) : partiler.length > 0 && (
        <p className="tc-rr3-ipucu">Parti toplamı: ana emir {sayi(o.qty)} + alt emirler {sayi(toplam - o.qty)} = {sayi(toplam)}</p>
      )}
      {acik && o.ustKayit !== true && islem === 'bol' && yetki.emirBol && adimlar.length > 0 && (
        <div className="tc-rr3-bol">
          <h4>Böl</h4>
          <BolmePaneli
            yeni={false} anaTur={o.tur} girdi={girdi} adimlar={adimlar} baslamis={baslamis} opdefs={d.opdefs} istasyonlar={d.stations} deger={bolme} degistir={setBolme}
            gonder={() => { void bol(); }} vazgec={bolmeKapat} mesgul={komut.mesgul}
            rota={rotaKaynagi} anaTeslim={o.due ?? null} takvim={takvim} lotlar={lotlar}
            yeniEmirAc={(t, adet, rotaId) => { void yonlen(`/uretim-emirleri?${new URLSearchParams({ yeni: '1', urun: o.itemId, tur: t, adet, ...(rotaId === null ? {} : { rota: String(rotaId) }) }).toString()}`); }}
          />
        </div>
      )}
    </div>
  );
}

// Rotasız emir: adımlar emrin kendisindedir; yalnız başlamamış adım düzenlenir ya da silinir.
function RotasizAdimlar({ durum: d, emir: o, adimlar, yetki, komut }: {
  durum: RrDurumu; emir: Emir; adimlar: EmirAdimi[]; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>;
}) {
  const acik = acikMi(o) && yetki.emirAdimYaz;
  const [duzen, setDuzen] = useState<{ opNo: number; ad: string; opId: string; ayar: string; birim: string } | null>(null);
  const [yeni, setYeni] = useState({ opId: '', ad: '', ayar: '', birim: '' });
  const [sil, setSil] = useState<number | null>(null);
  const opSecenekleri = (secili: string) => (d.opdefs ?? []).filter((x) => x.aktif || x.id === secili).map((x) => ({ deger: x.id, baslik: `${x.abbr ?? x.code} ${x.name}` }));
  const kaynak = (o.adimlar ?? []);
  const sutunlar: Sutun<EmirAdimi>[] = [
    { anahtar: 'op', baslik: 'Op', hucre: (a) => a.opNo, hizala: 'sag', mono: true },
    { anahtar: 'ad', baslik: 'Ad', hucre: (a) => a.ad },
    { anahtar: 'operasyon', baslik: 'Operasyon', hucre: (a) => { const x = d.opdefs?.find((p) => p.id === a.opId); return x ? `${x.abbr ?? x.code} ${x.name}` : null; } },
    { anahtar: 'ayar', baslik: 'Hazırlık (dk)', hizala: 'sag', hucre: (a) => sayi(kaynak.find((k) => k.opNo === a.opNo)?.setup ?? null) },
    { anahtar: 'birim', baslik: 'Birim (dk)', hizala: 'sag', hucre: (a) => sayi(kaynak.find((k) => k.opNo === a.opNo)?.cycle ?? null) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (a) => IS_EMRI_DURUMU[a.durum ?? 'bekliyor'].etiket },
    {
      anahtar: 'eylem', baslik: 'İşlem', csv: false,
      hucre: (a) => (acik && (a.durum ?? 'bekliyor') === 'bekliyor' ? (
        <span className="tc-rr3-eylemler">
          <Dugme simge="edit" onClick={() => {
            const k = kaynak.find((x) => x.opNo === a.opNo);
            setDuzen({ opNo: a.opNo, ad: a.ad, opId: a.opId ?? '', ayar: k?.setup === null || k?.setup === undefined ? '' : String(k.setup), birim: k?.cycle === null || k?.cycle === undefined ? '' : String(k.cycle) });
          }}
          >
            Düzenle
          </Dugme>
          <Dugme simge="trash" onClick={() => { setSil(a.opNo); }}>Sil</Dugme>
        </span>
      ) : null),
    },
  ];
  const ekle = () => {
    const op = d.opdefs?.find((x) => x.id === yeni.opId);
    if (!op) { komut.bildir('hata', 'Önce operasyonu seçin.'); return; }
    const son = adimlar.at(-1);
    const ad = yeni.ad.trim() || op.name;
    void komut.calistir('emir-adim-ekle', {
      id: o.id, surum: o.surum, oncekiOpNo: son ? son.opNo : null, opNo: yeniOpNo(adimlar), ad, operasyonTipiId: op.id,
      ayarSuresiDk: sureMetni(yeni.ayar), birimSureDk: sureMetni(yeni.birim),
    }, `${ad} adımı eklendi.`).then((c) => { if (c.tamam) setYeni({ opId: '', ad: '', ayar: '', birim: '' }); });
  };

  return (
    <div className="tc-rr3-rotasiz">
      <h4>Adımlar <small>Rotasız emir: adımlar bu emre aittir.</small></h4>
      <Tablo
        etiket={`${o.no} adımları`} sabitSira sutunlar={sutunlar} satirlar={adimlar} satirAnahtari={(a) => a.opNo}
        bosMesaj="Bu emrin henüz adımı yok. Adım eklenene kadar plana ve terminale gitmez."
      />
      {acik && (
        <div className="tc-rr3-satir" role="group" aria-label="Yeni adım">
          <Secim etiket="Operasyon" bosSecenek="Seçin" value={yeni.opId} secenekler={opSecenekleri(yeni.opId)} onChange={(e) => { setYeni({ ...yeni, opId: e.target.value }); }} />
          <Girdi etiket="Adım adı" placeholder="Boşsa operasyon adı" value={yeni.ad} onChange={(e) => { setYeni({ ...yeni, ad: e.target.value }); }} />
          <Girdi etiket="Hazırlık süresi (dk)" inputMode="decimal" value={yeni.ayar} onChange={(e) => { setYeni({ ...yeni, ayar: e.target.value }); }} />
          <Girdi etiket="Birim süre (dk)" inputMode="decimal" value={yeni.birim} onChange={(e) => { setYeni({ ...yeni, birim: e.target.value }); }} />
          <Dugme tur="birincil" simge="plus" yukleniyor={komut.mesgul} onClick={ekle}>Adım ekle</Dugme>
        </div>
      )}
      {duzen && (
        <div className="tc-rr3-satir" role="group" aria-label={`OP ${String(duzen.opNo)} düzenle`}>
          <Girdi etiket="Adım adı" value={duzen.ad} onChange={(e) => { setDuzen({ ...duzen, ad: e.target.value }); }} />
          <Secim etiket="Operasyon" value={duzen.opId} secenekler={opSecenekleri(duzen.opId)} onChange={(e) => { setDuzen({ ...duzen, opId: e.target.value }); }} />
          <Girdi etiket="Hazırlık süresi (dk)" inputMode="decimal" value={duzen.ayar} onChange={(e) => { setDuzen({ ...duzen, ayar: e.target.value }); }} />
          <Girdi etiket="Birim süre (dk)" inputMode="decimal" value={duzen.birim} onChange={(e) => { setDuzen({ ...duzen, birim: e.target.value }); }} />
          <Dugme
            tur="birincil" simge="check" yukleniyor={komut.mesgul}
            onClick={() => {
              const g = duzen;
              setDuzen(null);
              void komut.calistir('emir-adim-duzenle', {
                id: o.id, surum: o.surum, opNo: g.opNo, ad: g.ad.trim(), operasyonTipiId: g.opId, ayarSuresiDk: sureMetni(g.ayar), birimSureDk: sureMetni(g.birim),
              }, 'Adım kaydedildi.');
            }}
          >
            Kaydet
          </Dugme>
          <Dugme onClick={() => { setDuzen(null); }}>Vazgeç</Dugme>
        </div>
      )}
      <OnayPenceresi
        acik={sil !== null} baslik={`OP ${String(sil ?? '')} silinsin mi?`} onayMetni="Sil" tehlikeli yukleniyor={komut.mesgul} vazgec={() => { setSil(null); }}
        onayla={() => { const opNo = sil; setSil(null); void komut.calistir('emir-adim-sil', { id: o.id, surum: o.surum, opNo }, 'Adım silindi.'); }}
      >
        <p>Başlamamış adım emirden çıkar.</p>
      </OnayPenceresi>
    </div>
  );
}

// 2571: başlamış iş emirlerinin süre özeti (opNo ile); okunamazsa (yetki ya da ağ) satır hiç yazılmaz, adım listesi aynı kalır.
function useEmirSureOzetleri(emirId: number, etkin: boolean) {
  const { kopru } = useRrBaglami();
  return useQuery({
    queryKey: [...RR_ANAHTARI, 'emir-sure-ozeti', emirId],
    enabled: etkin,
    queryFn: async () => {
      const c = await kopru('emir-sure-ozetleri', { emirId }) as { ozetler: { opNo: number; ozet: AdimSureOzeti }[] };
      return new Map(c.ozetler.map((x) => [x.opNo, x.ozet]));
    },
  });
}

function SureOzetiSatiri({ o }: { o: AdimSureOzeti }) {
  const n = sureOzetiNedenleri(o);
  const dk = (v: number | null, neden: string | null) => (v === null ? <span title={neden ?? undefined}>{YOK}</span> : sayi(v));
  return (
    <small className="tc-rr3-adim-sure">
      <span>Hazırlık {dk(o.hazirlikDk, n.hazirlik)} dk</span>
      <span>Net {dk(o.netBirimDk, n.islem)} · brüt {dk(o.brutBirimDk, n.islem)} dk/adet</span>
      <span>{sayi(o.saglam)} sağlam / {sayi(o.hurda)} hurda</span>
      {(n.hazirlik ?? n.islem) && <span className="tc-rr3-adim-sure-neden">{[n.hazirlik, n.islem].filter(Boolean).join(' · ')}</span>}
    </small>
  );
}

interface OpSatiri {
  adim: EmirAdimi; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; baslangic: string | null; makine: string | null; saglam: number | null; oneri: boolean;
  // 2530 a: rotada olmayan, emre konmuş adımın türü.
  ek?: 'rework' | 'tamir' | 'ek';
}

// Adımlar ve malzeme: her emirde adım tablosu; plandaki (serbest ya da üretimdeki) emirde plan yerleşimi, uyarılar, malzeme ihtiyacı ve yan ürün.
// Araya adım ekleme (3039): satırın altındaki "Buraya ekle" iş açma penceresini yeri seçili açar. `yer` önceki adımın op numarasıdır, emrin başı EMRIN_BASI.
interface Araya { yerler: ReadonlySet<number>; ac: (yer: number) => void }
export const EMRIN_BASI = 0;

function PlanBolumu({ durum: d, emir: o, adimlar, yetki, komut, goster = 'hepsi', araya, satirEki }: {
  durum: RrDurumu; emir: Emir; adimlar: EmirAdimi[]; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>;
  goster?: 'hepsi' | 'adimlar' | 'malzeme'; araya?: Araya; satirEki?: AdimTablosuYuvasi;
}) {
  const [kaldir, setKaldir] = useState<number | null>(null);
  const yonlen = useNavigate();
  // Malzeme ihtiyacı sunucudan okunur (B-2484-3): emrin kendi iş emri kopyası, verilen sarf, ara adım stoğu ve plan sırasıyla paylaştırma
  // (461 b) orada tek kuraldır. Anahtarda emrin sürümü vardır: emir komutu sürümü artırınca yeniden okunur.
  const planda = plandaMi(o);
  const adimGoster = goster !== 'malzeme';
  const malzemeGoster = goster !== 'adimlar';
  const ihtiyac = useQuery({
    queryKey: [...RR_ANAHTARI, 'malzeme-ihtiyaci', o.kayitNo, o.surum] as const,
    enabled: planda,
    // Talep başka ekranda açılır; emre dönüşte eski cevap "talep yok" göstermesin.
    refetchOnMount: 'always',
    queryFn: () => api.get<MalzemeIhtiyaciCevabi>(`/recete-rota/malzeme-ihtiyaci?emir=${String(o.kayitNo)}`),
  });
  const R = ihtiyac.data?.emirler.find((e) => e.emirId === o.kayitNo) ?? null;
  // Eksiğin açık talep ve siparişten kalanı (5442): talep formundaki öneriyle aynı sayı. Yalnız talep açabilen sorar, uç da o yetkiyi ister.
  const kalanSorulur = malzemeGoster && yetki.talepAc && (R?.eksikler.length ?? 0) > 0;
  const oneri = useQuery({
    queryKey: [...RR_ANAHTARI, 'emir-onerileri', o.kayitNo, o.surum] as const,
    enabled: kalanSorulur, refetchOnMount: 'always', retry: false,
    queryFn: () => api.get<EmirOnerileriCevabi>(`/satin-alma-talepleri/emir-onerileri?emir=${String(o.kayitNo)}`),
  });
  const plan = planOzeti(d, d.planYerlesim, o, d.planCanli);
  const { ilk, son } = emirAraligi(o, adimlar.length);
  const opStatus = d.emirler?.opStatus ?? {};
  const opProg = d.emirler?.opProg ?? {};
  const opSaglam = d.emirler?.opSaglam ?? {};
  const basladi = adimlar.some((a) => (a.durum ?? 'bekliyor') !== 'bekliyor') || Object.keys(opStatus).some((k) => k.startsWith(`${o.id}|`));
  const sureler = useEmirSureOzetleri(o.kayitNo, adimGoster && basladi && o.kayitNo > 0).data ?? null;
  const makineKodu = (id: string) => d.machines?.find((m) => m.id === id)?.code ?? id;
  // B-2499-7: saat canlı plandan okunur; canlıda olmayan adımda motorun yerleşimi "öneri" diye gösterilir. Canlı özet yoksa (plan okuması
  // gelmedi) ayrım yapılamaz, eskisi gibi motor saati yazılır.
  const adimYerlesimi = (opNo: number): { p: AdimPlani | null; oneri: boolean } => {
    if (!planda) return { p: null, oneri: false };
    const c = canliAdimPlani(d.planCanli, o.no, opNo);
    if (c) return { p: c, oneri: false };
    return { p: adimPlani(d.planYerlesim, o.no, opNo), oneri: d.planCanli !== undefined };
  };
  const kokOps: OpSatiri[] = adimlar.filter((a) => a.sira >= ilk && a.sira <= son).map((a) => {
    const { p, oneri } = adimYerlesimi(a.opNo);
    const k = `${o.id}|root|${String(a.sira)}`;
    const durum = a.durum ?? adimDurumu(o, a.sira, opStatus);
    // Süren adımın sağlamı canlı sayaçtır (opProg); biten adımınki kayda geçen sağlamdır (opSaglam, B18).
    const saglam = (durum === 'tamam' ? opSaglam[k] : opProg[k]) ?? null;
    return {
      adim: a, durum, baslangic: p?.baslangic ?? null,
      makine: p && p.makineIdler.length ? p.makineIdler.map(makineKodu).join(', ') : null, saglam, oneri: oneri && p !== null,
    };
  });
  // 1476-F C: alt parça adımları kökten önce (iş sırası); durumları emrin kaydından, sağlam sayacı yalnız kök adımda vardır.
  const altOps: OpSatiri[] = altDugumAdimlari(d, o).map((a) => {
    const { p, oneri } = adimYerlesimi(a.opNo);
    return {
      adim: a, durum: a.durum ?? 'bekliyor', baslangic: p?.baslangic ?? null,
      makine: p && p.makineIdler.length ? p.makineIdler.map(makineKodu).join(', ') : null, saglam: null, oneri: oneri && p !== null,
    };
  });
  // 2530 a: emre konan adım rotada yoktur; op numarası komşularının arasındadır, kök adımlarla op sırasıyla dizilir.
  const ekOps: OpSatiri[] = o.rotasiz ? [] : (o.ekAdimlar ?? []).map((e) => {
    const { p, oneri } = adimYerlesimi(e.opNo);
    return {
      adim: { sira: 0, opNo: e.opNo, ad: e.ad, opId: e.opId, stationId: null, durum: e.durum }, durum: e.durum, baslangic: p?.baslangic ?? null,
      makine: p && p.makineIdler.length ? p.makineIdler.map(makineKodu).join(', ') : null, saglam: e.saglam, oneri: oneri && p !== null, ek: e.tur,
    };
  });
  const ops = [...altOps, ...[...kokOps, ...ekOps].sort((a, b) => a.adim.opNo - b.adim.opNo)];
  const kaldirilir = acikMi(o) && yetki.emirAdimYaz;
  const kart = (id: string) => d.items?.find((i) => i.id === id) ?? null;
  const tutar = (e: MalzemeIhtiyaciSatiri): string | null => {
    const m = d.maliyet?.malzeme[String(e.malzemeNo)];
    return m ? `${sayi(Number(e.alinacak) * Number(m.birimMaliyet))} ${m.paraBirimi}` : null;
  };
  const kod = (e: { kod: string | null; malzemeNo: number }) => e.kod ?? String(e.malzemeNo);
  // Yan panel dardır: tablo sığmayıp karta döner; adım tek satırda (OP, operasyon ve yeri, sağlam, durum) yazılır (tuval 3).
  // Başlamamış adımın plan başlangıcı, makinesi ve sağlam adedi "henüz yok"tur, veri eksikliği değil: çizgi yazılır.
  const adimYeri = (s: OpSatiri): string => [
    d.stations?.find((x) => x.id === s.adim.stationId)?.name ?? null, s.makine, s.baslangic ? `${s.oneri ? 'öneri (canlı planda yok)' : 'plan'} ${zaman(s.baslangic)}` : null,
  ].filter((x) => x !== null).join(' · ') || YOK;
  const hamSutunlar: Sutun<MalzemeIhtiyaciSatiri>[] = [
    { anahtar: 'kod', baslik: 'Kod', hucre: kod, mono: true },
    { anahtar: 'ad', baslik: 'Malzeme', hucre: (e) => <span>{e.ad}<IkameNotu ikame={e.ikame} /></span> },
    { anahtar: 'brut', baslik: 'Brüt', hizala: 'sag', hucre: (e) => miktar(Number(e.brut), e.birim) },
    // 3175: rezerve stok okuyana, satın alma satın alma ya da açık sipariş okuyana görünür (Risk D1); yetkisize sütun hiç çizilmez.
    ...(ihtiyac.data?.stokGorunur ? [{ anahtar: 'rezerve', baslik: 'Rezerve', hizala: 'sag' as const, hucre: (e: MalzemeIhtiyaciSatiri) => (e.rezerve === null ? YOK : miktar(Number(e.rezerve), e.birim)) }] : []),
    { anahtar: 'verilen', baslik: 'Verilen', hizala: 'sag', hucre: (e) => miktar(Number(e.verilen), e.birim) },
    { anahtar: 'stoktan', baslik: 'Stoktan', hizala: 'sag', hucre: (e) => <span>{miktar(Number(e.stoktan), e.birim)}{Number(e.disaridan) > 0 && <small>{` (fasonda ${sayi(Number(e.disaridan))})`}</small>}</span> },
    { anahtar: 'alinacak', baslik: 'Alınacak', hizala: 'sag', hucre: (e) => miktar(Number(e.alinacak), e.birim) },
    ...(yetki.maliyetOku ? [{ anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag' as const, hucre: tutar }] : []),
    ...(ihtiyac.data?.satinAlmaGorunur ? [{ anahtar: 'satin-alma', baslik: 'Satın alma', hucre: satinAlmaHucresi }] : []),
  ];
  type YanSatir = MalzemeIhtiyaciCevabi['emirler'][number]['yanUrun'][number];
  const yanSutunlar: Sutun<YanSatir>[] = [
    { anahtar: 'kod', baslik: 'Kod', hucre: kod, mono: true },
    { anahtar: 'ad', baslik: 'Malzeme', hucre: (e) => e.ad },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (e) => miktar(Number(e.miktar), e.birim) },
  ];
  const hedefNo = d.emirler?.orders.find((x) => x.id === o.birlestigiId)?.no;
  // Emir sayfasında (satirEki) taslak, iptal ve birleşme üst satırın "Şu an"ındadır, geciken bitiş "Planlanan bitiş"tedir; adımın nedeni kendi satırındadır.
  const panelde = satirEki === undefined;
  const planNotu = (opNo: number): string | null => {
    const y = plan.tur === 'planlanamiyor' ? plan.adimlar.find((a) => a.opNo === opNo) : undefined;
    if (y !== undefined) return `Planlanamadı: ${y.neden}`;
    return (plan.tur === 'plan' || plan.tur === 'yerlesmedi') && plan.calisanPlanDisi.includes(opNo) ? 'Çalışıyor, planda yok: makinesi bilinmiyor ya da plan kapsamı dışında.' : null;
  };
  const ipuclari = [
    ...(panelde && o.status === 'taslak' ? ['Taslak emirler plana girmez. Plana alınca yerleşir.'] : []),
    ...(!panelde ? [] : o.birlestigiId !== null ? [`Bu emir ${hedefNo === undefined ? 'başka bir emirle' : `${hedefNo} emriyle`} birleşti; adedi o emre geçti.`]
      : o.status === 'iptal' ? ['Bu emir iptal edildi.'] : []),
    ...(o.kol && planda ? ['Bu kol ana emre bağlıdır; ana emirle birlikte stoğa işlenir.'] : []),
    ...(panelde && plan.tur === 'plan' && plan.gecikiyor ? [`Plan bitişi teslimden sonra (${tarih(plan.bitis)}, teslim ${tarih(o.due)}).`] : []),
    ...(panelde && plan.tur === 'planlanamiyor' ? plan.adimlar.map((a) => `OP ${String(a.opNo)} planlanamadı: ${a.neden}`) : []),
    ...(plan.tur === 'yerlesmedi' && o.ustKayit !== true ? ['Emrin açık adımları plan motorunun yerleşiminde yok: rota, istasyon ya da vardiya eksik olabilir.'] : []),
    ...(panelde && (plan.tur === 'plan' || plan.tur === 'yerlesmedi') ? plan.calisanPlanDisi.map((op) => `OP ${String(op)} çalışıyor, planda yok: makinesi bilinmiyor ya da plan kapsamı dışında.`) : []),
    ...(R?.uyarilar ?? []),
  ];
  const yanUrun = R?.yanUrun ?? [];
  // Adım tablosunun satırları (3581): ek adım yeri, başlamamış adımın önündeki tek giriştir (sahibin kuralı); tablo "Adım ekle" kipinde gösterir.
  const tabloSatirlari: TabloSatiri[] = ops.map((s, i) => {
    const onceki = ops[i - 1];
    const yer = onceki === undefined ? EMRIN_BASI : onceki.adim.opNo;
    const ekleyebilir = araya !== undefined && s.durum === 'bekliyor' && (yer === EMRIN_BASI || araya.yerler.has(yer));
    const g = adimDugumu(o, s.adim.opNo);
    const ad = d.opdefs?.find((x) => x.id === s.adim.opId)?.abbr ?? s.adim.ad;
    const istasyon = d.stations?.find((x) => x.id === s.adim.stationId)?.name ?? null;
    return {
      opNo: s.adim.opNo, adMetni: ad, fason: false,
      ad: (
        <span className="tc-rr3-adim-dal">
          {g && <DalRozeti dal={g.dal} />}{ad}
          {g && <small>{` ${kart(g.itemId)?.code ?? g.itemId} · rotada OP ${String(g.kaynakOpNo)}`}</small>}
        </span>
      ),
      ekEtiketi: s.ek ? `${EK_TURLERI.find((t) => t.deger === s.ek)?.baslik ?? 'Ek'} · rotada yok` : null,
      yer: [istasyon, s.makine].filter((x) => x !== null).join(' · ') || null,
      baslangic: s.baslangic ? `${s.oneri ? 'öneri' : 'plan'} ${zaman(s.baslangic)}` : null,
      oneri: s.oneri && s.baslangic ? zaman(s.baslangic) : null, planNotu: planNotu(s.adim.opNo),
      yedek: o.ustKayit === true && s.durum === 'bekliyor'
        ? <Rozet ton="pasif" gorunum="cizgi">Partilerde</Rozet>
        : <Rozet ton={IS_EMRI_DURUMU[s.durum].ton}>{IS_EMRI_DURUMU[s.durum].etiket}</Rozet>,
      ekle: ekleyebilir ? { yer, baslik: yer === EMRIN_BASI ? 'emrin başına (ek adım ya da tamir)' : `OP ${String(yer)} ile OP ${String(s.adim.opNo)} arasına` } : null,
      kaldir: s.ek && kaldirilir && s.durum === 'bekliyor' ? () => { setKaldir(s.adim.opNo); } : undefined,
      alt: s.durum !== 'bekliyor' && sureler?.get(s.adim.opNo) ? <SureOzetiSatiri o={sureler.get(s.adim.opNo)!} /> : undefined,
    };
  });

  return (
    <section className="tc-rr3-plan" aria-label={`${o.no} planı`}>
      {adimGoster && ipuclari.length > 0 && <ul className="tc-rr3-mesajlar">{ipuclari.map((t) => <li key={t}>{t}</li>)}</ul>}
      {malzemeGoster && R && R.eksikler.length > 0 && (() => {
        const okunan = !kalanSorulur ? 'sorulmadi' as const : oneri.isError || oneri.data === undefined ? 'okunamadi' as const : oneri.data.malzeme;
        const eksikler = R.eksikler.map((satir) => ({ satir, kalan: eksikKalani(satir, okunan) }));
        const kapsanan = eksikler.flatMap((x) => (x.kalan.tur === 'kapsandi' ? [{ ...x, neden: x.kalan.neden }] : []));
        // Bütün eksik karşılandıysa kutu bilgidir, düğme yoktur.
        if (kapsanan.length === eksikler.length) {
          const talepli = R.eksikler.every(talepAcikMi);
          return (
            <div className="tc-rr3-uyari-kutu" role="status">
              <Simge ad="box" />
              <span>{talepli ? 'Talep açıldı' : 'Yeni talep gerekmiyor'}: {kapsanan.map((x) => `${kod(x.satir)} ${x.neden}`).join('; ')}.{ihtiyac.data?.satinAlmaGorunur ? ' Durum Satın alma sütunundadır.' : ''}</span>
            </div>
          );
        }
        const okunuyor = kalanSorulur && oneri.isFetching;
        const ek = ({ satir: e, kalan }: (typeof eksikler)[number]): string => {
          // Satın alma sütununu görmeyen kişide aşama gelmez; kartın alınmayacağını öneri söyler.
          if (musteridenMi(e) || kalan.tur === 'alinmaz') return ' (müşteriden beklenen)';
          if (okunuyor && oneri.data === undefined) return '';
          if (kalan.tur === 'belirsiz') return ' (kalanı belli değil)';
          if (kalan.tur !== 'kalan' || kalan.miktar === Number(e.alinacak)) return '';
          return ` (${kalan.istenen > 0 ? `istenen ${miktar(kalan.istenen, e.birim)}, ` : ''}kalan ${miktar(kalan.miktar, e.birim)})`;
        };
        return (
          <div className="tc-rr3-uyari-kutu" role="status">
            <Simge ad="box" />
            <span>
              {R.eksikler.length} kalem eksik: {eksikler.map((x) => `${kod(x.satir)} ${miktar(Number(x.satir.alinacak), x.satir.birim)}${ek(x)}`).join(', ')}.
              {kapsanan.length > 0 ? ` ${String(kapsanan.length)} kalem için ${kapsanan.every((x) => talepAcikMi(x.satir)) ? 'talep açıldı' : 'yeni talep gerekmiyor'}.` : ''}
              {' '}Stok, plan sırasında önceki emirlere ayrıldıktan sonra kalan miktara göre hesaplanır.
            </span>
            {yetki.talepAc && eksikler.some((x) => x.kalan.tur === 'kalan' || x.kalan.tur === 'belirsiz') && <Dugme simge="cart" yukleniyor={okunuyor} onClick={() => {
              void yonlen(TALEP_YOLU, { state: { taslak: emirTalepTaslagi(o.no, eksikler, talepGunu(plan.tur === 'plan' ? plan.ilk : null)), uretimEmriId: o.kayitNo } });
            }}>Satın alma talebi aç</Dugme>}
          </div>
        );
      })()}
      {adimGoster && (<>
      {goster === 'hepsi' && <h4>Adımlar</h4>}
      {satirEki ? satirEki({ satirlar: tabloSatirlari, ustKayit: o.ustKayit === true, ekleme: araya === undefined ? undefined : { ac: araya.ac } }) : (
        <ol className="tc-rr3-adimlar" aria-label={`${o.no} operasyonları`}>
          {ops.map((s, i) => {
            // Ek adım ancak başlamamış adımın önüne girer (sahibin kuralı): yer, başlamamış her adımın üstünde tek girişle sunulur.
            const onceki = ops[i - 1];
            const yer = onceki === undefined ? EMRIN_BASI : onceki.adim.opNo;
            const arayaYer = araya !== undefined && s.durum === 'bekliyor' && (yer === EMRIN_BASI || araya.yerler.has(yer));
            // 1476-F C (1553 a): çok katmanlı emirde alt parça adımı dal etiketi, parça kodu ve rotadaki op numarasıyla gösterilir.
            const g = adimDugumu(o, s.adim.opNo);
            const rozet = <Rozet ton={IS_EMRI_DURUMU[s.durum].ton}>{IS_EMRI_DURUMU[s.durum].etiket}</Rozet>;
            return (
            <Fragment key={s.adim.opNo}>
            {araya && arayaYer && (
              <li className="tc-rr3-araya-yer">
                <Dugme className="tc-rr3-araya" simge="plus" onClick={() => { araya.ac(yer); }}
                  title={yer === EMRIN_BASI ? 'Emrin başına ek adım ya da tamir' : `OP ${String(yer)} ile OP ${String(s.adim.opNo)} arasına`}>
                  Buraya adım ekle
                </Dugme>
              </li>
            )}
            <li>
              <span className="tc-rr3-op">{s.adim.opNo}</span>
              <span className="tc-rr3-adim-ad">
                <span className="tc-rr3-adim-dal">{g && <DalRozeti dal={g.dal} />}{d.opdefs?.find((x) => x.id === s.adim.opId)?.abbr ?? s.adim.ad}</span>
                <small>
                  {s.ek ? `${EK_TURLERI.find((t) => t.deger === s.ek)?.baslik ?? ''} · rotada yok · ` : ''}
                  {g ? `${kart(g.itemId)?.code ?? g.itemId} · rotada OP ${String(g.kaynakOpNo)} · ` : ''}{adimYeri(s)}
                </small>
              </span>
              <span className="tc-rr3-adim-saglam"><small>Sağlam</small><b>{sayi(s.saglam)}</b></span>
              {/* Kaldır rozetle aynı hücrede: satırın ızgarası dört sütundur, dar panelde üçe iner; ayrı öğe yeni satıra düşerdi. */}
              <span className="tc-rr3-eylemler">
                {rozet}
                {s.ek && kaldirilir && s.durum === 'bekliyor' && (
                  <Dugme
                    simge="trash" aria-label={`OP ${String(s.adim.opNo)} ek adımını kaldır`} title="Başlamamış ek adımı emirden kaldır"
                    onClick={() => { setKaldir(s.adim.opNo); }}
                  />
                )}
              </span>
              {s.durum !== 'bekliyor' && sureler?.get(s.adim.opNo) && <SureOzetiSatiri o={sureler.get(s.adim.opNo)!} />}
            </li>
            </Fragment>
            );
          })}
          {ops.length === 0 && <li className="tc-rr3-adim-bos">Adım yok.</li>}
        </ol>
      )}
      <OnayPenceresi
        acik={kaldir !== null} baslik={`OP ${String(kaldir ?? '')} kaldırılsın mı?`} onayMetni="Kaldır" tehlikeli yukleniyor={komut.mesgul}
        vazgec={() => { setKaldir(null); }}
        onayla={() => { const opNo = kaldir; setKaldir(null); void komut.calistir('emir-ek-adim-kaldir', { id: o.id, surum: o.surum, opNo }, `OP ${String(opNo)} emirden kaldırıldı.`); }}
      >
        <p>Başlamamış ek adım emirden çıkar; rota değişmez.</p>
      </OnayPenceresi>
      {!o.rotasiz && goster === 'hepsi' && <p className="tc-rr3-ipucu">Fason ya da iç üretim değişikliği aşağıdaki "Operasyon adımları" bölümünde yapılır; rota değişmez.</p>}
      </>)}
      {goster === 'malzeme' && !planda && <p className="tc-rr3-ipucu">Malzeme ihtiyacı emir plana alınınca hesaplanır.</p>}
      {malzemeGoster && planda && (
        <>
          {goster === 'hepsi' && <h4>Malzeme</h4>}
          {ihtiyac.isError && <p className="tc-rr3-ipucu" role="alert">{hataIletisi(ihtiyac.error, 'Malzeme ihtiyacı okunamadı.')}</p>}
          {ihtiyac.isPending && <p className="tc-rr3-ipucu" aria-busy="true">Malzeme ihtiyacı okunuyor…</p>}
          {ihtiyac.data?.stokGorunur === false && <p className="tc-rr3-ipucu">Stok yetkiniz yok: yalnız serbest stok sayıldı, ara adım stoğu düşülmedi.</p>}
          {ihtiyac.isSuccess && (
            <Tablo etiket={`${o.no} malzeme ihtiyacı`} sutunlar={hamSutunlar} satirlar={R?.hammadde ?? []} satirAnahtari={(e) => String(e.malzemeNo)} bosMesaj="Satın alınacak malzeme yok." />
          )}
          {yanUrun.length > 0
            ? <Tablo etiket={`${o.no} yan ürünleri`} sutunlar={yanSutunlar} satirlar={yanUrun} satirAnahtari={(e) => String(e.malzemeNo)} bosMesaj="Yan ürün ya da hurda çıkmıyor." />
            : <p className="tc-rr3-ipucu">Yan ürün ya da hurda çıkmıyor.</p>}
        </>
      )}
    </section>
  );
}

// Üretim Emirleri emir sayfasının parçaları (3039). Seçilen işlem adreste durur (`islem`): üstteki "İşlemler" menüsü formu açar, sayfa
// "İş emirleri" sekmesine geçer. Yetki ve başlamışlık kuralları sahibin ucundadır.
export type EmirIslemi = 'bol' | 'katil' | 'tur';
const ISLEMLER: readonly EmirIslemi[] = ['bol', 'katil', 'tur'];

export function useEmirIslemi() {
  const [adres, yaz] = useSearchParams();
  const ham = adres.get('islem');
  const islem = ISLEMLER.find((x) => x === ham) ?? null;
  const ac = (i: EmirIslemi) => { yaz((a) => { const n = new URLSearchParams(a); n.set('sekme', 'adimlar'); n.set('islem', i); n.delete('yer'); return n; }, { replace: true }); };
  // Ek adım penceresi Üretim Emirleri'nindir; bu modül yalnız yeri seçili açar.
  const ekAc = (yer: number) => { yaz((a) => { const n = new URLSearchParams(a); n.set('islem', 'ek'); n.set('yer', String(yer)); return n; }, { replace: true }); };
  const kapat = () => { yaz((a) => { const n = new URLSearchParams(a); n.delete('islem'); return n; }, { replace: true }); };
  return { islem, ac, ekAc, kapat };
}

type ParcaOzellikleri = Omit<Ozellikler, 'kapat'>;

// Başlıktaki işlemler: duruma göre tek ana düğme (taslakta "Plana al", üretimi bitince "Kapanış onayları") ve "İşlemler" menüsü.
export function EmirIslemDugmeleri({ durum: d, emir: o, yetki, git, komut, emirAc, ekOgeler = [], baglantilar = [] }: ParcaOzellikleri & { ekOgeler?: readonly MenuOgesi[]; baglantilar?: readonly MenuOgesi[] }) {
  const smartesPlanBildirimi = useSmartesPlanBildirimi();
  const yonlen = useNavigate();
  const isl = useEmirIslemi();
  const [iptal, setIptal] = useState(false);
  const [arsiv, setArsiv] = useState(false);
  const acik = acikMi(o);
  // 4710: adet penceresi adresten açılır (Emri düzenle penceresindeki "Değiştir" de buraya gelir).
  const [adres, adresYaz] = useSearchParams();
  const adetAcik = adres.get('islem') === 'adet' && acik && yetki.emirDuzenle;
  const adetIslemi = (ac: boolean) => { adresYaz((a) => { const n = new URLSearchParams(a); if (ac) n.set('islem', 'adet'); else n.delete('islem'); return n; }, { replace: true }); };
  const arsivKapanisi = useArsivKapanisi(o).data ?? null;
  const adimlar = emirAdimlari(d, o);
  const ana = o.parentId === null ? null : d.emirler?.orders.find((x) => x.id === o.parentId) ?? null;
  const uretir = acik && o.ustKayit !== true;
  const kapanisAcik = (o.status === 'tamam' && !o.kapanisSonucu) || (arsivKapanisi !== null && arsivKapanisi.asama !== 'tamam');
  const ogeler: MenuOgesi[] = [
    ...ekOgeler,
    ...(uretir && yetki.emirBol && adimlar.length > 0 ? [{ anahtar: 'bol', baslik: 'Böl (parti ya da kol)', simge: 'layers' as const, sec: () => { isl.ac('bol'); } }] : []),
    ...(acik && yetki.emirDuzenle ? [((neden: string | null): MenuOgesi => ({
      anahtar: 'adet', baslik: 'Adedi değiştir', simge: 'edit', sec: () => { adetIslemi(true); }, ...(neden === null ? {} : { pasif: true, pasifNedeni: neden }),
    }))(adetMenuNedeni(o, (d.emirler?.orders ?? []).some((x) => x.parentId === o.id && acikMi(x))))] : []),
    ...(ana && acik && yetki.emirDuzenle ? [{ anahtar: 'tur', baslik: 'Emir türünü değiştir', simge: 'tag' as const, sec: () => { isl.ac('tur'); } }] : []),
    ...(o.kol && acik && yetki.emirBol ? [{ anahtar: 'katil', baslik: 'Katılma ya da ayrı ilerleme', simge: 'route' as const, sec: () => { isl.ac('katil'); } }] : []),
    ...baglantilar,
    ...(plandaMi(o) ? [{ anahtar: 'kanban', baslik: 'Kanbanda göster', simge: 'grid' as const, sec: () => { void yonlen(KANBAN_YOLU); } }] : []),
    ...(ana ? [{ anahtar: 'ana', baslik: `Ana emir ${ana.no}`, simge: 'back' as const, sec: () => { emirAc(ana.id); } }] : []),
    ...(ana && acik && yetki.emirBol ? [{
      anahtar: 'kat', baslik: o.kol ? 'Kolu geri al' : 'Ana emre geri kat', simge: 'back' as const, ton: 'tehlike' as const,
      sec: () => {
        void komut.calistir('emir-birlestir', { id: o.id, surum: o.surum }, `${o.no} ${ana.no} emrine geri katıldı.`)
          .then((c) => { if (c.tamam) emirAc(ana.id); });
      },
    }] : []),
    ...(acik && yetki.emirIptal && o.status !== 'uretimde' ? [{ anahtar: 'iptal', baslik: 'İptal et', simge: 'x' as const, ton: 'tehlike' as const, sec: () => { setIptal(true); } }] : []),
    ...(acik && yetki.emirIptal && o.status === 'uretimde' ? [{ anahtar: 'arsiv', baslik: 'Durdur ve arşive al', simge: 'box' as const, ton: 'tehlike' as const, sec: () => { setArsiv(true); } }] : []),
  ];
  return (
    <>
      {o.status === 'taslak' && yetki.emirPlanaAl && (
        <Dugme tur="birincil" simge="play" yukleniyor={komut.mesgul} onClick={() => { void komut.calistir('emir-serbest', { id: o.id, surum: o.surum }, 'Emir plana alındı.').then((c) => { if (c.tamam) void smartesPlanBildirimi(o.kayitNo); }); }}>
          Plana al
        </Dugme>
      )}
      {kapanisAcik && (
        <Dugme tur="birincil" simge="clipboard-check" onClick={() => { void yonlen(`${KAPANIS_EVI}?emir=${String(o.kayitNo)}`); }}>Kapanış onayları</Dugme>
      )}
      <Menu etiket={`${o.no} işlemleri`} metin="İşlemler" ogeler={ogeler} />
      <IptalPenceresi emir={o} acik={iptal} kapat={() => { setIptal(false); }} komut={komut} />
      <ArsivPenceresi emir={o} acik={arsiv} kapat={() => { setArsiv(false); }} komut={komut} />
      <AdetPenceresi emir={o} acik={adetAcik} kapat={() => { adetIslemi(false); }} komut={komut} />
    </>
  );
}

// Emir sayfasının uyarı bandına giren uyarılar.
export function EmirUyariBolumu({ durum: d, emir: o, yetki, komut, tur }: ParcaOzellikleri & { tur: UyariTuru }) {
  const isl = useEmirIslemi();
  return <EmirUyarilari durum={d} emir={o} yetki={yetki} komut={komut} bolAc={() => { isl.ac('bol'); }} yalniz={tur} />;
}

// "İş emirleri" sekmesi: emrin yapısı (alt emir, bölme, katılma), tek iş emri listesi ve aralarına ek adım.
export function EmirAdimBolumu({ durum: d, emir: o, yetki, komut, satirEki }: ParcaOzellikleri & { satirEki?: AdimTablosuYuvasi }) {
  const isl = useEmirIslemi();
  const adimlar = emirAdimlari(d, o);
  const ekAcik = acikMi(o) && o.ustKayit !== true && yetki.emirAdimYaz && !o.rotasiz && adimlar.length > 0;
  const yerler = ekAcik ? ekYerleri(d, o, adimlar) : [];
  return (
    <div className="tc-rr3-sayfa-adim">
      {o.parentId !== null && acikMi(o) && yetki.emirDuzenle && isl.islem === 'tur' && <EmirTuruPaneli emir={o} komut={komut} kapat={isl.kapat} />}
      <EmirYapisi durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} islem={isl.islem === 'tur' ? null : isl.islem} islemKapat={isl.kapat} />
      {o.rotasiz && <RotasizAdimlar durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} />}
      {!o.rotasiz && (
        <PlanBolumu
          durum={d} emir={o} adimlar={adimlar} yetki={yetki} komut={komut} goster="adimlar" satirEki={satirEki}
          araya={ekAcik ? { yerler: new Set(yerler.map((y) => y.opNo)), ac: isl.ekAc } : undefined}
        />
      )}
    </div>
  );
}

// "Malzeme" sekmesi: ihtiyaç, eksikler ve yan ürün.
export function EmirMalzemeBolumu({ durum: d, emir: o, yetki, komut }: ParcaOzellikleri) {
  return <PlanBolumu durum={d} emir={o} adimlar={emirAdimlari(d, o)} yetki={yetki} komut={komut} goster="malzeme" />;
}
