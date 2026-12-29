import { EmirIptaliBandi } from '../talep/EmirIptali.tsx';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CURRENCIES, type Currency, type PurchaseRequest, type RequestItem } from '../merkez/tipler.ts';
import type { TeklifEki } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { AcilirBolum, AsamaSeridi, Bant, CokSatir, Dugme, IsaretKutusu, KilitliSutunNotu, Girdi, Menu, OnayPenceresi, Pencere, Rozet, SayfaBasligi, Sekmeler, Simge, Tablo, YETKI_ADI, type Sutun, type TabloGrubu } from '../../../ortak/arayuz/index.ts';
import { ayrintidanDon } from '../merkez/bagla.ts';
import { approvalState, awardOrders, awardTotals, durumEtiketi, hedefKuru, hedefKurYokNedeni, supName } from '../merkez/calc.ts';
import { BASKA_ONAY_BEKLENIYOR, KENDI_ONAYI_METNI, kararFirmalari, kendiKarariMi } from '../merkez/karar-onayi.ts';
import { gerekceyiYaz, kalemiAta, kalemiDahilEt, kararaDahil, parcaliSecilir, secilemezNedeni, seciliTeklif, secimDurumu, secimFormu, secimiOnayaGonder } from '../merkez/karar-matrisi.ts';
import { backend, FIRMA_KARTLARI, S, saveRequest, settings, V } from '../merkez/store.ts';
import { ayrintiliKararHTML, cizimeAboneOl } from '../merkez/views.ts';
import { kayitsizAnahtar, kayitsizMi, kisaFirmaAdi, teklifFirmasi, teklifSatiri, type FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { TOPLAMA_ASAMALARI, toplamaAsamasi, type MatrisHucresi } from '../merkez/teklif-matrisi.ts';
import { OLCUT_ADI, kalemKalemSatirlari, teklifTablosuSatirlari, satirBicimi, type KalemKalemSatiri, type KalemOlcutu, type TabloSatiri } from '../merkez/teklif-tablosu.ts';
import { teklifGorunumu } from '../merkez/teklif-taslagi.ts';
import type { SartSatiri } from '../merkez/teklif-sartlari.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { belgeEpostasiVar } from '../merkez/belge-epostasi-kopru.ts';
import { eylemCalistir, kararaOnayVer, tedarikciyiKaldir, teklifIstendiIsaretle, toast } from '../merkez/ui.ts';
import { clone, fiyatKilitli, fmtDate, money, norm, numIn, todayStr, uid } from '../merkez/util.ts';
import { faizsizNotu, PARA_ADI } from '../merkez/teklif-matrisi.ts';
import { DosyaHatasi, dosyaYukle } from '../../belge-merkezi/disari.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { EpostaTaslagiPenceresi } from './EpostaTaslagiPenceresi.tsx';
import { useTeklifGirisi } from './TeklifGirisi.tsx';
import { siparisVerAc } from '../merkez/siparis-penceresi.ts';
import { onaylayabilir } from '../merkez/roles.ts';
import { YeniRfqPenceresi } from './YeniRfqPenceresi.tsx';
import { KalemleriDuzenlePenceresi } from './KalemleriDuzenlePenceresi.tsx';
import { SiparisDuzenlemePenceresi } from './SiparisDuzenlemePenceresi.tsx';
import { TalepBilgisi } from './TalepBilgisi.tsx';
import './teklif-toplama.css';

// Teklif toplama (4418): talebin teklif adımları tek sayfada: aşama şeridi ve tek ortak teklif tablosu (D9, kullanıcı 06:17 "b"):
// solda kalem, yanında ölçüt, sütunlarda tedarikçi; tedarikçi satırında tedarikçinin düğmeleri; kalem başına seçim ve
// seçilenleri onaya gönderme. Seçim karar adımının taslağıdır (karar-matrisi.ts), kural ve onay yolu aynen; sipariş talebin
// Sipariş adımında verilir.
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };

// Kalem bloğunun devam satırında kalem hücresi boş kalır (Tablo boş değere çizgi koyar; blok içinde çizgi istenmez).
const BOS = <span aria-hidden="true" />;
const yuzdeMetni = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}%${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(Math.abs(n))}`;

/** Teklife eklenen proforma ve teklif dosyaları (indirme bağlantısı); yoksa "yok". */
function ProformaHucresi({ talepId, teklifId }: { talepId: string; teklifId: string }) {
  const [ekler, eklerYaz] = useState<TeklifEki[] | null | undefined>(undefined);
  useEffect(() => {
    let canli = true;
    void backend.teklifEkleri(talepId, teklifId).then((l) => { if (canli) eklerYaz(l); });
    return () => { canli = false; };
  }, [talepId, teklifId]);
  if (ekler === undefined) return <span className="sa-tt-bos">…</span>;
  if (!ekler?.length) return <span className="sa-tt-bos">yok</span>;
  return (
    <span className="sa-tt-hucre">
      {ekler.map((e) => (
        <a key={e.ozet} download={e.ad} href={`/api/satin-alma-talepleri/${encodeURIComponent(talepId)}/teklifler/${encodeURIComponent(teklifId)}/ekler/${encodeURIComponent(e.ozet)}/dosya`}>{e.ad}</a>
      ))}
    </span>
  );
}

// 4451: "Diğer ayrıntılar" açık mı ve hangi görünüm seçili, oturum boyunca (sayfa ve talep değişse de) kalır.
type Gorunum = 'yan' | 'kalem';
// 4510: karşılaştırma para birimi de oturum boyunca kalır; varsayılan TL (önceki "≈ TL" satırı).
export const tabloOturumu: { diger: boolean; gorunum: Gorunum; hedef: Currency } = { diger: false, gorunum: 'yan', hedef: 'TRY' };
// 4510: "En iyi" yerine neyde avantajlı olduğu yazılır; tedarikçi satırında da toplu gösterilir (maliyet, vade, termin).
const AVANTAJ_ADI: Record<string, string> = { net: 'En düşük toplam maliyet', odeme: 'En uzun vade', termin: 'En kısa termin', bugun: 'En düşük maliyet' };
const AVANTAJ_SIRASI = ['net', 'odeme', 'termin'] as const;
const GORUNUMLER = [{ anahtar: 'yan', baslik: 'Tedarikçiler yan yana', simge: 'grid' }, { anahtar: 'kalem', baslik: 'Kalem kalem', simge: 'list' }] as const;

export function TeklifToplama() {
  const r = V.id ? S.requests[V.id] : undefined;
  if (!r) return <div className="sa-ekran"><SayfaBasligi baslik="Talep bulunamadı" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }} /></div>;
  // Talep değişince giriş, pencere ve seçim durumu yeniden kurulur.
  return <TeklifToplamaGovdesi key={r.id} r={r} baslikli />;
}

/** Teklifler sayfası ve talep sayfasının Teklif adımı aynı gövdeyi çizer (4442). 4451 (kullanıcı 13.12): tedarikçi başına düğmeler
 *  (form, e-posta, teklif gir/düzenle, proforma ekle, kaldır), tek "Tedarikçi ekle" düğmesi, ana bilgiler dışındaki ayrıntılar kapalı
 *  satırda, ayrıca kalem kalem görünüm. */
export function TeklifToplamaGovdesi({ r, baslikli = false, seritsiz = false }: { r: PurchaseRequest; baslikli?: boolean; seritsiz?: boolean }) {
  const kilit = fiyatKilitli();
  // Katlı karar tablosundaki seçimler merkezde çizilir; React gövdesi de onunla yeniden çizilir.
  const [, merkezCizdi] = useReducer((n: number) => n + 1, 0);
  useEffect(() => (baslikli ? cizimeAboneOl(merkezCizdi) : undefined), [baslikli]);
  const kararHTML = baslikli ? ayrintiliKararHTML(r) : '';
  // Eylemler (teklif, tedarikçi, karar, sipariş) yalnız satın almada yazana; okuyucu sayfayı izler.
  const satinAlmaYazar = useYetki().var('satin-alma.yaz');
  // 5124: talebin onayı kalkınca (ya da talep onay beklerken) teklif, istek ve seçim durur; kayıtlar okunur.
  const durdu = r.status === 'reqApproval';
  const yazar = satinAlmaYazar && !durdu;
  // Teklif Talep Formu penceresi: hangi tedarikçinin formu açık (4418 D5b).
  const [formFirma, formFirmaYaz] = useState<string | null>(null);
  const logo = useKurumLogosu(formFirma !== null);
  // Gerekçe modüldeki karar taslağına yazılır; Onaya gönder düğmesinin durumu için sayfa yeniden çizilir.
  const [, gerekceDegisti] = useReducer((n: number) => n + 1, 0);
  const [ekleAcik, ekleYaz] = useState(false);
  const [duzenleAcik, duzenleYaz] = useState(false);
  const [kendiOnay, kendiOnayYaz] = useState(false);
  const [siparisDuzenleAcik, siparisDuzenleYaz] = useState(false);
  const [taslakFirma, taslakFirmaYaz] = useState<string | null>(null);
  const [gecisFirma, gecisFirmaYaz] = useState<string | null>(null);
  const [kaldirFirma, kaldirFirmaYaz] = useState<string | null>(null);
  const [kalemFirma, kalemFirmaYaz] = useState<string | null>(null);
  // 4532: kayıtlı olmayan tedarikçinin adı soruluyor mu; ad yazılınca giriş açılır, sütun teklif kaydedilene kadar burada tutulur.
  const [kayitsizSoru, kayitsizSoruYaz] = useState<string | null>(null);
  const [yeniKayitsiz, yeniKayitsizYaz] = useState<{ anahtar: string; ad: string } | null>(null);
  const [onayNotu, onayNotuYaz] = useState('');
  const [onayHatasi, onayHatasiYaz] = useState(false);
  const [digerAcik, digerAcikYaz] = useState(tabloOturumu.diger);
  const digerYaz = (v: boolean) => { tabloOturumu.diger = v; digerAcikYaz(v); };
  const [gorunum, gorunumYaz] = useState<Gorunum>(tabloOturumu.gorunum);
  const [hedefSecili, hedefYaz] = useState<Currency>(tabloOturumu.hedef);
  // Proforma yüklenen tedarikçi (düğme meşgul) ve yükleme sonrası ek listesinin yeniden okunması.
  const [proformaFirma, proformaFirmaYaz] = useState<string | null>(null);
  const [ekSurumu, ekYenile] = useReducer((n: number) => n + 1, 0);
  const proformaKutusu = useRef<HTMLInputElement>(null);
  const proformaHedef = useRef<{ firmaId: string; teklifId: string } | null>(null);
  const bugun = todayStr();
  const satir = teklifSatiri(r, bugun, !kilit, (id) => S.suppliers[id]?.name ?? FIRMA_KARTLARI.find((f) => f.id === id)?.ad);
  const kayitliFirmalar = satir?.firmalar ?? [];
  const firmalar: FirmaSatiri[] = yeniKayitsiz && !kayitliFirmalar.some((f) => f.firmaId === yeniKayitsiz.anahtar)
    ? [...kayitliFirmalar, { firmaId: yeniKayitsiz.anahtar, ad: yeniKayitsiz.ad, soruldu: null, sonGun: null, cevap: 'bekleniyor', teklifTarihi: null, fiyatKalem: null, iz: null }]
    : kayitliFirmalar;
  const rfqNo = r.rfqNo ?? r.no;
  const onaylandi = approvalState(r).state === 'approved';
  const asama = toplamaAsamasi(r, onaylandi);
  // Seçili para biriminin kuru sonradan silinmişse TL'ye dönülür (kur uydurulmaz).
  const hedef: Currency = hedefKuru(r, hedefSecili, settings()) === null ? 'TRY' : hedefSecili;
  const iptal = r.status === 'cancelled';
  const teklifi = (firmaId: string) => (r.quotes ?? []).find((x) => teklifFirmasi(x) === firmaId && x.source !== 'siparis') ?? null;
  const siparisler = awardOrders(r).filter((o) => o.orderNo);
  const bilgi = [`${String(firmalar.length)} firma`, firmalar.length ? `${String(satir?.sorulan ?? 0)} gönderildi` : '', satir ? `${String(satir.cevaplayan)}/${String(satir.sorulan)} cevap` : '',
    satir?.secilen ? `${String(satir.secilen)}/${String(satir.kalem)} kalem` : '', onaylandi ? 'Onaylandı' : r.status === 'approval' ? 'Bekliyor' : '', siparisler[0]?.orderNo ?? ''].map((x, i) => (durdu && i === asama ? [x, 'durdu'].filter(Boolean).join(' · ') : x || null));
  const teklifVar = (satir?.cevaplayan ?? 0) > 0;
  // Giriş fiyat taşır: fiyat görmeyen ya da yazamayan açamaz; onaydan sonra teklif değişmez (sıra 4 ve sonrası).
  const girisAcilir = yazar && !iptal && !kilit && asama <= 3 && (r.items ?? []).length > 0;
  // Tedarikçi ekleme ve çıkarma onaydan önce, açık talepte.
  const tedarikciDegisir = yazar && !iptal && asama <= 3;
  const giris = useTeklifGirisi(r, () => { digerYaz(true); });
  // Giriş kapanınca ya da başka tedarikçiye geçince bekleyen kayıtsız sütun kalkar; kaydedildiyse teklifiyle tabloda durur.
  useEffect(() => { yeniKayitsizYaz((x) => (x && x.anahtar === giris.firmaId ? x : null)); }, [giris.firmaId]);
  // 5130: giriş açıkken başka tedarikçinin düğmesi o sütuna geçer; kaydedilmemiş değişiklik varsa önce sorulur.
  const girisAc = (firmaId: string) => { if (giris.degisti) gecisFirmaYaz(firmaId); else giris.ac(firmaId); };
  const { matris, sartlar: sartlarHam, kurYok } = teklifGorunumu(r, giris.taslak, firmalar.map((f) => f.firmaId), !kilit, hedef, bugun, settings());
  const giriliyor = (firmaId: string) => giris.firmaId === firmaId;
  const kayitsizAdi = (kayitsizSoru ?? '').trim();
  // Kayıtlı bir firmanın adı yazılırsa o firma listeden eklenir (teklif firmaya bağlı olsun; Logo, fatura ve ödeme planı kayıtlı firmayla yürür).
  const kayitliAyni = kayitsizAdi ? Object.values(S.suppliers).find((s) => norm(s.name) === norm(kayitsizAdi)) ?? null : null;
  const kayitsizAc = () => {
    if (!kayitsizAdi || kayitliAyni) return;
    const anahtar = kayitsizAnahtar(kayitsizAdi);
    const var_ = (r.quotes ?? []).find((q) => q.source !== 'siparis' && teklifFirmasi(q) === anahtar);
    kayitsizSoruYaz(null);
    if (!var_) yeniKayitsizYaz({ anahtar, ad: kayitsizAdi });
    giris.ac(anahtar, kayitsizAdi);
  };
  // Girişte seçim düğmeleri ve Onaya dahil yerinde durur ama basılmaz: tablo kıpırdamaz, karar yarım fiyatla verilmez.
  const secimGorunur = yazar && !iptal && asama <= 3 && teklifVar;
  const secimAcik = secimGorunur && !giris.acik;
  const parcali = secimGorunur && parcaliSecilir(r);
  const seciliTeklifMi = (teklifId: string) => !!r.award && (r.award.quoteId === teklifId || Object.values(r.award.splits ?? {}).includes(teklifId));

  const sartlar = [...sartlarHam, { anahtar: 'proforma', ad: 'Proforma', hucreler: {} }];
  const satirlar = teklifTablosuSatirlari(r, sartlar, !kilit, digerAcik);
  const kalemi = (id: string) => (r.items ?? []).find((k) => k.id === id);
  const matrisi = (id: string) => matris.find((m) => m.kalemId === id);

  const proformaSec = (firmaId: string, teklifId: string) => { proformaHedef.current = { firmaId, teklifId }; proformaKutusu.current?.click(); };
  const proformaYukle = (dosya: File | undefined) => {
    const h = proformaHedef.current;
    if (!dosya || !h) return;
    proformaFirmaYaz(h.firmaId);
    void (async () => {
      try {
        const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), () => {});
        const l = await backend.teklifEkiBagla(r.id, h.teklifId, uid(), { ozet, dosyaAdi: dosya.name.slice(0, 120) });
        if (l) { toast('Proforma teklife eklendi'); ekYenile(); }
      } catch (e) {
        toast(e instanceof DosyaHatasi ? e.message : 'Dosya yüklenemedi; yeniden deneyin.');
      } finally {
        proformaFirmaYaz(null);
        if (proformaKutusu.current) proformaKutusu.current.value = '';
      }
    })();
  };

  const istegi = (firmaId: string) => r.rfqs?.find((x) => x.supplierId === firmaId);
  const firmaDugmeleri = (f: (typeof firmalar)[number]) => {
    const q = teklifi(f.firmaId);
    // 4450: tabloya eklenmiş (istek satırı olan) her firmaya form ve e-posta gider.
    const istekli = f.soruldu !== null || f.cevap === 'sorulmadi';
    const kaldirilir = tedarikciDegisir && !(q && seciliTeklifMi(q.id));
    if (iptal || durdu || giriliyor(f.firmaId) || !(yazar || (S.istekFormu && istekli))) return null;
    return (
      <span className="sa-tt-firma-dugmeler sa-tt-firma-simgeler">
        {S.istekFormu && istekli && <Dugme disabled={giris.acik} simge="file" title="Teklif talep formu (PDF)" aria-label={`${f.ad} teklif talep formu`} onClick={() => { formFirmaYaz(f.firmaId); }} />}
        {/* Belge e-postası kapalıyken taslak: metin kopyalanır ya da kişinin e-posta programında açılır. */}
        {yazar && istekli && <Dugme disabled={giris.acik} simge="mail" title="Teklif isteme e-postası" aria-label={`${f.ad} teklif isteme e-postası`}
          onClick={() => { if (belgeEpostasiVar()) eylemCalistir('belge-eposta', { sid: f.firmaId }); else taslakFirmaYaz(f.firmaId); }} />}
        {/* Fiyat görmeyen teklif fiyatını giremez (fiyat taşır, 3401-1 a); onaydan sonra teklif değişmez. */}
        {girisAcilir && <Dugme simge={q ? 'edit' : 'plus'} title={q ? 'Teklifi düzenle' : 'Teklif gir'} aria-label={`${f.ad} ${q ? 'teklifini düzenle' : 'teklif gir'}`} onClick={() => { girisAc(f.firmaId); }} />}
        {/* 4512 a: proforma teklife bağlanır; teklifsiz tedarikçide düğme Teklif gir'i açar ve önce teklifin kaydedilmesini söyler. */}
        {yazar && !kilit && asama <= 3 && (q || girisAcilir) && <Dugme disabled={giris.acik} simge="upload" title="Proforma ekle" aria-label={`${f.ad} proforma ekle`} yukleniyor={proformaFirma === f.firmaId}
          onClick={() => { if (q) proformaSec(f.firmaId, q.id); else { toast('Önce teklifi kaydedin; proforma teklife eklenir.'); giris.ac(f.firmaId); } }} />}
        {tedarikciDegisir && istegi(f.firmaId) && <Dugme disabled={giris.acik} simge="list" title="Kalemleri düzenle" aria-label={`${f.ad} kalemlerini düzenle`} onClick={() => { kalemFirmaYaz(f.firmaId); }} />}
        {kaldirilir && <Dugme disabled={giris.acik} simge="trash" title={q ? 'Tedarikçiyi ve teklifini kaldır' : 'Tedarikçiyi kaldır'} aria-label={`${f.ad} kaldır`}
          onClick={() => { if (q) kaldirFirmaYaz(f.firmaId); else tedarikciyiKaldir(r.id, f.firmaId); }} />}
      </span>
    );
  };
  const avantajlari = (firmaId: string): string[] => AVANTAJ_SIRASI.filter((a) => sartlarHam.find((x) => x.anahtar === a)?.hucreler[firmaId]?.enIyi);
  const firmaHucresi = (f: (typeof firmalar)[number]) => {
    const istekli = f.soruldu !== null || f.cevap === 'sorulmadi';
    return (
      <span className="sa-tt-hucre sa-tt-firmahucre" title={kisaFirmaAdi(f.ad) === f.ad ? undefined : f.ad}>
        {giriliyor(f.firmaId) ? <Rozet ton="bilgi">{teklifi(f.firmaId) ? 'Teklif düzenleniyor' : 'Teklif giriliyor'}</Rozet> : <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>}
        {kayitsizMi(f.firmaId) && <Rozet ton="pasif" gorunum="cizgi">Kayıtlı değil</Rozet>}
        <small>{f.soruldu ? `soruldu ${fmtDate(f.soruldu)}` : istekli ? 'form ya da e-posta gönderin' : 'elle girildi'}</small>
        {f.soruldu && f.sonGun && <small>{`son gün ${fmtDate(f.sonGun)}`}</small>}
        {/* 4508: seçimli istekte istenen kalem sayısı; gönderilmiş isteğe kalem eklendiyse yeniden gönderim uyarısı. */}
        {istegi(f.firmaId)?.items && <small>{`${String(istegi(f.firmaId)!.items!.length)}/${String((r.items ?? []).length)} kalem istendi`}</small>}
        {istegi(f.firmaId)?.yenidenGonderilecek && <Rozet ton="uyari">Yeniden gönderilecek</Rozet>}
        {avantajlari(f.firmaId).length > 0 && (
          <span className="sa-tt-avantaj" aria-label="Avantajları">{avantajlari(f.firmaId).map((a) => <Rozet key={a} ton="tamam" gorunum="cizgi">{AVANTAJ_ADI[a]}</Rozet>)}</span>
        )}
        {giriliyor(f.firmaId) && giris.paraKutusu()}
        {firmaDugmeleri(f)}
      </span>
    );
  };
  const kalemHucresi = (kalemId: string, olcut: KalemOlcutu, ilk: boolean, firmaId: string) => {
    const f = firmalar.find((y) => y.firmaId === firmaId)!;
    const h = matrisi(kalemId)?.hucreler[firmaId];
    // 4508: firmadan istenmeyen kalem; fiyat yok sayılmaz, seçilemez.
    if (h?.istenmedi) return ilk ? <span className="sa-tt-bos" data-istenmedi="">İstenmedi</span> : BOS;
    const k = kalemi(kalemId);
    if (giriliyor(firmaId) && olcut !== 'secim') {
      const deger = h?.teklif && k ? (olcut === 'fiyat' ? fiyatNotlari(h, k) : olcut === 'bugun' && kurYok ? <span className="sa-tt-bos">kur yok</span> : kalemIcerigi(h, k, olcut)) : null;
      if (olcut !== 'fiyat') return deger ?? <span className="sa-tt-bos">–</span>;
      return <span className="sa-tt-hucre sa-tt-giris-hucre" data-en-iyi={h?.enIyi ? '' : undefined}>{giris.fiyatKutusu(kalemId)}{deger}</span>;
    }
    const q = teklifi(firmaId);
    if (!q) return ilk ? <span className="sa-tt-bos">{CEVAP[f.cevap][0]}</span> : BOS;
    if (!h || !k) return BOS;
    // 4510: seçilen tedarikçinin bu kalemdeki hücreleri renklenir (karar hangi sütunda, bir bakışta).
    const secili = seciliTeklif(r, kalemId) === q.id;
    if (olcut !== 'secim') return secili ? <span className="sa-tt-secili" data-secili="">{kalemIcerigi(h, k, olcut)}</span> : kalemIcerigi(h, k, olcut);
    if (!secimGorunur) return secili ? <Rozet ton="bilgi">Seçili</Rozet> : <span className="sa-tt-bos">–</span>;
    const neden = secili ? null : secilemezNedeni(r, kalemId, q.id);
    const dugme = (
      <Dugme tur={secili ? 'birincil' : 'ikincil'} simge={secili ? 'check' : undefined} aria-pressed={secili} disabled={neden !== null || giris.acik}
        aria-label={`${k.name}: ${f.ad} teklifini seç`} onClick={() => { kalemiAta(r, kalemId, q.id); }}>{secili ? 'Seçili' : 'Seç'}</Dugme>
    );
    const govde = neden === null ? dugme : <span className="sa-tt-hucre">{dugme}<small className="sa-tt-bos">{neden}</small></span>;
    return secili ? <span className="sa-tt-secili" data-secili="">{govde}</span> : govde;
  };
  const fiyatNotlari = (h: MatrisHucresi, k: RequestItem) => (
    <>
      {h.basamak !== null && <small>{`${numIn(h.basamak)} ${k.unit} ve üstü basamak`}</small>}
      {h.hedefFiyat !== null && <small className="sa-tt-sayi">{`≈ ${money(h.hedefFiyat, hedef)}`}</small>}
      {h.teklif?.talepDegisimi?.[k.id] === 'fiyat' && <>
        <Rozet ton="uyari">Talep değişti</Rozet>
        {yazar && asama <= 3 && <Dugme disabled={giris.acik} title="Firma eski fiyatın geçerli olduğunu bildirdi" aria-label={`${k.name}: ${supName(h.teklif)} eski fiyat geçerli`}
          onClick={() => { const q = h.teklif!; void backend.fiyatGecerli(r.id, q.id, [k.id]).then((tamam) => { if (tamam) toast('Eski fiyat geçerli sayıldı'); }); }}>Eski fiyat geçerli</Dugme>}
      </>}
      {h.teklif?.talepDegisimi?.[k.id] === 'termin' && <small data-uyari="">İhtiyaç tarihi değişti; teslim süresi eski</small>}
      {h.sonAlis !== null && <small data-uyari={h.sonAlis > 0 ? '' : undefined}>{`son alışa göre ${yuzdeMetni(h.sonAlis)}`}</small>}
    </>
  );
  const kalemIcerigi = (h: MatrisHucresi, k: RequestItem, olcut: Exclude<KalemOlcutu, 'secim'>) => {
    const q = h.teklif!;
    if (olcut === 'fiyat') {
      if (h.fiyat === null) return <span className="sa-tt-bos">Fiyat yok</span>;
      return (
        // En düşük fiyat yalnız işaretlenir (etiket bugünkü birim maliyette: kalem başına tek "en düşük").
        <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
          <b className="sa-tt-sayi">{money(h.fiyat, h.paraBirimi ?? 'TRY')}</b>
          {fiyatNotlari(h, k)}
        </span>
      );
    }
    if (olcut === 'bugun') {
      if (h.bugunBirim === null) return <span className="sa-tt-bos">–</span>;
      return (
        <span className="sa-tt-hucre" data-en-iyi={h.bugunEnIyi ? '' : undefined}>
          <span className="sa-tt-sayi">{h.bugunEnIyi ? <b>{money(h.bugunBirim, hedef)}</b> : money(h.bugunBirim, hedef)}</span>
          <small>{faizsizNotu(q, h.faizYok)}</small>
          {h.bugunEnIyi && <Rozet ton="tamam" gorunum="cizgi">{AVANTAJ_ADI.bugun}</Rozet>}
        </span>
      );
    }
    if (h.tutar === null) return <span className="sa-tt-bos">–</span>;
    const tutar = <span className="sa-tt-sayi">{money(h.tutar, h.paraBirimi ?? 'TRY')}</span>;
    return h.enAz === null ? tutar : <span className="sa-tt-hucre">{tutar}<small>{`en az ${numIn(h.enAz)} ${k.unit}`}</small></span>;
  };
  const sartHucresi = (sart: SartSatiri, firmaId: string, ilk: boolean) => {
    const f = firmalar.find((y) => y.firmaId === firmaId)!;
    const q = teklifi(firmaId);
    if (giriliyor(firmaId) && sart.anahtar !== 'proforma') {
      const kutular = giris.sartKutulari(sart.anahtar), deger = sart.hucreler[firmaId];
      // Girilen şartın yazısı kutudadır; satırda ayrıca yalnız hesaplanan TL karşılığı ve avantaj etiketi durur.
      if (kutular) return <span className="sa-tt-hucre sa-tt-giris-hucre">{sart.anahtar === 'toplam-tl' && deger && <span className="sa-tt-sayi">{deger.metin}</span>}{kutular}{deger?.enIyi && <Rozet ton="tamam" gorunum="cizgi">{AVANTAJ_ADI[sart.anahtar] ?? 'En iyi'}</Rozet>}</span>;
    } else if (!q) return ilk ? <span className="sa-tt-bos">{CEVAP[f.cevap][0]}</span> : BOS;
    if (sart.anahtar === 'proforma') return !q ? <span className="sa-tt-bos">teklif kaydedilince eklenir</span> : <ProformaHucresi key={ekSurumu} talepId={r.id} teklifId={q.id} />;
    const h = sart.hucreler[firmaId];
    if (!h) return <span className="sa-tt-bos">–</span>;
    return (
      <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
        <span className={sart.anahtar === 'not' ? undefined : 'sa-tt-sayi'} data-uyari={h.uyari ? '' : undefined}>{h.enIyi ? <b>{h.metin}</b> : h.metin}</span>
        {h.alt && <small>{h.alt}</small>}
        {h.enIyi && <Rozet ton="tamam" gorunum="cizgi">{AVANTAJ_ADI[sart.anahtar] ?? 'En iyi'}</Rozet>}
      </span>
    );
  };
  // 4532: kayıtlı olmayan tedarikçinin teklifi adıyla, tabloda elle girilir (fiyat girişi açılabiliyorsa).
  const kayitsizDugmesi = tedarikciDegisir && girisAcilir
    ? <Dugme disabled={giris.acik} simge="user" title="Kayıtlı olmayan tedarikçinin teklifini adıyla gir" aria-label="Kayıtsız tedarikçi teklifi gir" className="sa-tt-kayitsiz" onClick={() => { kayitsizSoruYaz(''); }}>Kayıtsız</Dugme> : null;
  const tedarikciEkleDugmesi = tedarikciDegisir
    ? <span className="sa-tt-firma-ekle"><Dugme disabled={giris.acik} simge="user-plus" title="Tedarikçi ekle" aria-label="Tedarikçi ekle" onClick={() => { ekleYaz(true); }} />{kayitsizDugmesi}</span> : null;
  const digerDugmesi = (x: Extract<TabloSatiri, { tur: 'diger' }>) => (
    <button type="button" className="sa-tt-diger" aria-expanded={x.acik} onClick={() => { digerYaz(!x.acik); }}>
      <Simge ad={x.acik ? 'down' : 'chev-right'} />{`Diğer ayrıntılar (${String(x.sayi)})`}
    </button>
  );
  const sutunlar: Sutun<TabloSatiri>[] = [
    {
      anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol', kartta: true,
      hucre: (x) => {
        if (x.tur === 'firma') return <span className="sa-tt-firma-baslik"><b>Tedarikçi</b>{tedarikciEkleDugmesi}</span>;
        if (x.tur === 'diger') return digerDugmesi(x);
        // Dar ekranda ölçüt sütunu gizlenir; ölçüt adı bu sabit sütunda görünür, tedarikçi sütunlarına yer kalır.
        const dar = <span className="sa-tt-olcut-dar">{x.tur === 'genel' ? (x.sart.anahtar === 'teslim-tarihi' ? `${x.sart.ad} (bugün sipariş verilirse)` : x.sart.ad) : OLCUT_ADI[x.olcut]}</span>;
        if (x.tur === 'genel') return x.ilk ? <span className="sa-ekran-govde"><b>Teklif geneli</b>{dar}</span> : dar;
        if (!x.ilk) return dar;
        const k = kalemi(x.kalemId)!;
        return (
          <span className="sa-ekran-govde">
            <b className="sa-tt-kalem-adi" title={k.name}>{k.name}</b><small>{`${String(k.qty)} ${k.unit}`}</small>
            {parcali && <IsaretKutusu etiket="Onaya dahil" disabled={giris.acik} checked={kararaDahil(r, k.id)} onChange={(e) => { kalemiDahilEt(r, k.id, e.target.checked); }} />}
            {dar}
          </span>
        );
      },
    },
    {
      anahtar: 'olcut', baslik: 'Ölçüt',
      // Termin iki tabandan sayılır: girişte teklif tarihinden (tedarikçinin yazdığı tarih kaymaz), tabloda siparişin verileceği günden.
      hucre: (x) => (x.tur === 'firma' || x.tur === 'diger' ? BOS : x.tur === 'kalem' ? OLCUT_ADI[x.olcut]
        : <span className="sa-ekran-govde"><span>{x.sart.ad}</span>{x.sart.aciklama && <small>{x.sart.aciklama}</small>}</span>),
    },
    ...firmalar.map((f): Sutun<TabloSatiri> => ({
      anahtar: `${giriliyor(f.firmaId) ? 'giris-' : 'f-'}${f.firmaId}`, baslik: kisaFirmaAdi(f.ad),
      hucre: (x) => {
        if (x.tur === 'firma') return firmaHucresi(f);
        if (x.tur === 'diger') return BOS;
        if (x.tur === 'kalem') return kalemHucresi(x.kalemId, x.olcut, x.ilk, f.firmaId);
        return sartHucresi(x.sart, f.firmaId, x.ilk);
      },
    })),
  ];
  // Kalem kalem (4451 madde 5): aynı veri, kalem başına tedarikçiler alt alta; seçim iki görünümde aynı karardır.
  const sarti = (anahtar: string) => sartlarHam.find((x) => x.anahtar === anahtar);
  const kkIkili = (anahtar: string, baslik: string, sartlar: readonly [string, string]): Sutun<KalemKalemSatiri> => ({
    anahtar, baslik, hucre: (x) => {
      const h = sartlar.flatMap((a) => { const sv = sarti(a); return sv ? [<span key={a}>{sartHucresi(sv, x.firmaId, false)}</span>] : []; });
      return h.length ? <span className="sa-tt-kk-ikili">{h}</span> : BOS;
    },
  });
  const kkSutunlar: Sutun<KalemKalemSatiri>[] = [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', kartta: true, sabit: 'sol',
      hucre: (x) => { const f = firmalar.find((y) => y.firmaId === x.firmaId)!; return <span className="sa-ekran-govde"><b>{f.ad}</b>{!teklifi(x.firmaId) && <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>}</span>; } },
    ...(kilit ? [] : [
      { anahtar: 'fiyat', baslik: 'Birim fiyat', kartta: true, hucre: (x: KalemKalemSatiri) => (teklifi(x.firmaId) ? kalemHucresi(x.kalemId, 'fiyat', false, x.firmaId) : BOS) },
      { anahtar: 'bugun', baslik: OLCUT_ADI.bugun, kartta: true, hucre: (x: KalemKalemSatiri) => (teklifi(x.firmaId) ? kalemHucresi(x.kalemId, 'bugun', false, x.firmaId) : BOS) },
      { anahtar: 'toplam', baslik: 'Toplam', kartta: true, hucre: (x: KalemKalemSatiri) => (teklifi(x.firmaId) ? kalemHucresi(x.kalemId, 'tutar', false, x.firmaId) : BOS) },
    ]),
    // 4544 D2 (kullanıcı 17.12 05:07Z madde 3): tablo 1280'de kaymasın, tedarikçi adı satırdan kaybolmasın; iki şart bir sütunda alt alta.
    kkIkili('teslim', 'Teslim', ['termin', 'teslim-tarihi']), kkIkili('kosul', 'Vade ve teslim şekli', ['odeme', 'teslim-sekli']),
    { anahtar: 'secim', baslik: 'Seçim', kartta: true, hucre: (x) => (teklifi(x.firmaId) ? kalemHucresi(x.kalemId, 'secim', false, x.firmaId) : BOS) },
  ];
  const kkGrup: TabloGrubu<KalemKalemSatiri> = {
    yol: (x) => [x.kalemId],
    baslik: ([id]) => { const k = kalemi(id ?? ''); return k ? <span className="sa-tt-kk-baslik"><b>{k.name}</b><small>{`${String(k.qty)} ${k.unit}`}</small></span> : null; },
    sayi: () => firmalar.length,
    ...(parcali ? { on: ([id]: readonly string[]) => <IsaretKutusu etiket="Onaya dahil" checked={kararaDahil(r, id ?? '')} onChange={(e) => { kalemiDahilEt(r, id ?? '', e.target.checked); }} /> } : {}),
  };
  const kalemKalem = gorunum === 'kalem' && !giris.acik;
  // 4510: tablonun sağ üst köşesinde karşılaştırma para birimi; kuru Finans'ta olmayan seçilemez.
  const paraDugmesi = kilit ? null : (
    <Menu etiket="Karşılaştırma para birimi" simge="lira" metin={`Karşılaştır: ${PARA_ADI[hedef]}`}
      ogeler={CURRENCIES.map((c) => {
        const yok = hedefKuru(r, c, settings()) === null;
        return { anahtar: c, baslik: `${PARA_ADI[c]}${c === hedef ? ' (seçili)' : ''}`, ...(c === hedef ? { simge: 'check' as const } : {}),
          pasif: yok, ...(yok ? { pasifNedeni: hedefKurYokNedeni(r) } : {}), sec: () => { tabloOturumu.hedef = c; hedefYaz(c); } };
      })} />
  );
  const firmaAdi = (id: string | null) => firmalar.find((f) => f.firmaId === id)?.ad ?? '';
  const kaldirilan = kaldirFirma ? firmalar.find((f) => f.firmaId === kaldirFirma) : undefined;
  const secim = secimAcik ? secimDurumu(r) : null;
  // 4467 D4a: eski talep sayfasındaki Onayla/Reddet; yalnız onay bekleyen kararda ve onay yetkisinde.
  const onayVerir = yazar && !iptal && r.status === 'approval' && approvalState(r).state === 'pending' && onaylayabilir();
  // 4661 D2: kararı veren onaylarken ayrı pencere (çift basış onaya dönüşmez); dört göz açıkken kararı verene Onayla çıkmaz.
  const kendi = onayVerir && kendiKarariMi(r, S.me?.id);
  const dortGozBekler = kendi && settings().dortGoz !== false;
  // 4658: onaydaki (onaylı ya da onay bekleyen) karar değerlendirmeye döner; değişir ve yeniden onaya gider, önceki onay sayılmaz.
  const duzenlenir = yazar && !iptal && r.status === 'approval' && !!r.award;
  // 4658 D2: siparişi verilmiş teklif de düzenlemeye açılır; engelleri (mal kabul, fatura, Logo) sunucu söyler, pencere gösterir.
  const siparisDuzenlenir = yazar && !iptal && (r.status === 'ordered' || r.status === 'received') && !!r.award;
  return (
    <div className={baslikli ? 'sa-ekran sa-teklif-toplama' : 'sa-teklif-toplama'}>
      {baslikli && <SayfaBasligi baslik={`${rfqNo} · ${r.title}`} simge="tag" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }}
        alt={`${r.no} · ${String((r.items ?? []).length)} kalem${r.needDate ? ` · istenen ${fmtDate(r.needDate)}` : ''}`}
        ek={satir ? <Rozet ton={iptal ? 'pasif' : durdu ? 'uyari' : onaylandi ? 'tamam' : 'bilgi'}>{onaylandi && r.status === 'approval' ? TALEP_STATU_ADLARI.teklif_onaylandi : satir.durumAdi}</Rozet> : undefined} />}
      {iptal ? <p className="sa-tt-not">Talep iptal edildi; teklifler salt okunur.</p> : (
        <div className="sa-tt-ust">
          {!seritsiz && <AsamaSeridi etiket="Teklif toplama aşaması" asamalar={[...TOPLAMA_ASAMALARI]} sira={asama} bilgi={bilgi} />}
          {((yazar && asama === 5) || asama === 4 || siparisDuzenlenir) && (
            <div className="sa-tt-eylem">
              {siparisDuzenlenir && <Dugme simge="edit" onClick={() => { siparisDuzenleYaz(true); }}>Düzenlemeye aç</Dugme>}
              {yazar && asama === 5 && <Dugme tur="birincil" simge="cart" onClick={() => { siparisVerAc(r.id); }}>Siparişi ver</Dugme>}
              {duzenlenir && <Dugme simge="edit" onClick={() => { duzenleYaz(true); }}>Düzenle</Dugme>}
              {asama === 4 && <span className="sa-tt-not">{`Onayda: fiyat ve seçim kilitli.${r.status === 'approval' && approvalState(r).state === 'pending' && !onaylayabilir() ? ' Onay, onay yetkisi olan kişide; Onaylar sayfasından verilir.' : ''}`}</span>}
            </div>
          )}
        </div>
      )}
      {durdu && <Bant ton="uyari" baslik={`${durumEtiketi(r)}; teklif adımları durdu`} eylem={<Link className="sa-tl-bag" to={`/satin-alma/talepler?talep=${encodeURIComponent(r.id)}`}>Talebi aç</Link>}>
        Teklifler duruyor. Talep onaylanınca teklif, seçim ve sipariş adımları açılır.</Bant>}
      {baslikli && <EmirIptaliBandi emirler={(r.iptalEmirler ?? []).map((x) => x.emirNo)} siparisVerildi={r.status === 'ordered'} />}
      {r.siparisIptalUyarisi && <p className="sa-tt-uyari" role="alert"><Rozet ton="uyari">Logo</Rozet> {r.siparisIptalUyarisi}</p>}
      <TalepBilgisi r={r} />
      {kilit && <KilitliSutunNotu ne="Fiyatlar" yetki={YETKI_ADI.satinAlmaFiyati} />}
      {firmalar.length === 0 && (
        <p className="sa-tt-not sa-tt-bos-tablo">Henüz tedarikçi eklenmedi.{tedarikciDegisir && <Dugme tur="birincil" simge="user-plus" onClick={() => { ekleYaz(true); }}>Tedarikçi ekle</Dugme>}
          {kayitsizDugmesi && <Dugme simge="user" onClick={() => { kayitsizSoruYaz(''); }}>Kayıtsız tedarikçi teklifi gir</Dugme>}</p>
      )}
      {firmalar.length > 0 && (r.items ?? []).length > 0 && (
        <div className="sa-tt-gorunum">
          <Sekmeler etiket="Teklif tablosu görünümü" sekmeler={GORUNUMLER} secili={giris.acik ? 'yan' : gorunum} sec={(g) => { if (giris.acik) { if (g !== 'yan') toast('Önce teklifi kaydedin ya da vazgeçin.'); return; } tabloOturumu.gorunum = g; gorunumYaz(g); }} />
          <span className="sa-tt-gorunum-sag">{paraDugmesi}{kalemKalem && tedarikciEkleDugmesi}</span>
        </div>
      )}
      {firmalar.length > 0 && !kalemKalem && (
        <div className={giris.acik ? 'sa-tt-giris' : undefined}>
          <Tablo kip="kaydir" etiket="Teklif tablosu" sabitSira sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.anahtar} satirTuru={satirBicimi} bosMesaj="Kalem yok." />
        </div>
      )}
      {firmalar.length > 0 && kalemKalem && (
        <div className="sa-tt-kk">
          <Tablo kip="kayit" etiket="Kalem kalem karşılaştırma" sabitSira sutunlar={kkSutunlar} satirlar={kalemKalemSatirlari(r, firmalar.map((f) => f.firmaId))} satirAnahtari={(x) => x.anahtar}
            grup={kkGrup} bosMesaj="Kalem yok." />
        </div>
      )}
      {giris.cubuk}
      {secim && (
        <section className="sa-tt-karar" aria-label="Seçim ve onay">
          <div className="sa-ekran-govde"><b>{secim.ozet}</b>{secim.alt && <small>{secim.alt}</small>}{secim.onaylayan && <small>{`${secim.onaylayan} onayı gerekir`}</small>}</div>
          <b className="sa-tt-sayi">{secim.tutar === null ? '–' : money(secim.tutar, 'TRY', 0)}</b>
          <CokSatir etiket={secim.ister ? 'Gerekçe (zorunlu: önerilen seçim değişti)' : 'Gerekçe (isteğe bağlı)'} rows={2} maxLength={2000} defaultValue={secim.gerekce}
            onChange={(e) => { gerekceyiYaz(r, e.target.value); gerekceDegisti(); }} />
          <span className="sa-tt-eylem">
            <Dugme simge="file" onClick={() => { secimFormu(r); }}>Onay formu</Dugme>
            <Dugme tur="birincil" simge="check" aria-disabled={secim.neden ? true : undefined} title={secim.neden || undefined} onClick={() => { secimiOnayaGonder(r); }}>{secim.etiket}</Dugme>
          </span>
          {secim.neden && <small className="sa-tt-not" aria-live="polite">{secim.neden}</small>}
        </section>
      )}
      {onayVerir && (
        <section className="sa-tt-karar sa-tt-onay" aria-label="Onay">
          <div className="sa-ekran-govde"><b>{dortGozBekler ? 'Karar başka bir yetkilinin onayını bekliyor' : 'Karar onayınızı bekliyor'}</b><small>Seçim ve fiyatlar yukarıdaki tabloda; ayrıntı için Onay formu.</small></div>
          <CokSatir etiket="Not (reddederken zorunlu)" rows={2} maxLength={500} value={onayNotu} data-onay-eylemi="reddet" hata={onayHatasi ? 'Ret gerekçesini yazın.' : undefined}
            onChange={(e) => { onayNotuYaz(e.target.value); onayHatasiYaz(false); }} />
          <span className="sa-tt-eylem">
            <Dugme simge="file" onClick={() => { eylemCalistir('approval-form'); }}>Onay formu</Dugme>
            <Dugme title={dortGozBekler ? 'Kendi kararınızı geri çekmek için reddedebilirsiniz; karar değerlendirmeye döner.' : undefined}
              onClick={() => { if (!onayNotu.trim()) { onayHatasiYaz(true); return; } kararaOnayVer(r, 'ret', onayNotu); onayNotuYaz(''); }}>Reddet</Dugme>
            {dortGozBekler ? <span className="sa-tt-not" role="status">{BASKA_ONAY_BEKLENIYOR}</span> : (
              <Dugme tur="birincil" simge="check" id="ap-onayla" data-onay-eylemi="onayla"
                onClick={() => { if (kendi) { kendiOnayYaz(true); return; } kararaOnayVer(r, 'onay', onayNotu); onayNotuYaz(''); }}>Onayla</Dugme>
            )}
          </span>
        </section>
      )}
      {kararHTML && (
        // 4467 D4a: eski talep sayfasındaki karar tablosu (kalem bölme, parçalı karar) buraya taşındı; içerik ve kurallar aynı.
        <details className="adv sa-tek-karar">
          <summary>Ayrıntılı karşılaştırma ve kalem bölme</summary>
          <div dangerouslySetInnerHTML={{ __html: kararHTML }} />
        </details>
      )}
      {siparisler.length > 0 && (
        <AcilirBolum baslik="Siparişler" sayi={siparisler.length} simge="cart" ilkAcik>
          <ul className="sa-tt-liste">{siparisler.map((o) => <li key={o.qid}><b>{o.orderNo}</b> · {S.suppliers[o.supplierId]?.name ?? ''} · {o.deliveredDate ? 'Geldi' : `beklenen ${fmtDate(o.expectedDate)}`}</li>)}</ul>
        </AcilirBolum>
      )}
      {(r.iptalEdilenSiparisler ?? []).length > 0 && (
        <AcilirBolum baslik="İptal edilen siparişler" sayi={(r.iptalEdilenSiparisler ?? []).length} simge="x">
          <ul className="sa-tt-liste">{(r.iptalEdilenSiparisler ?? []).map((x) => (
            <li key={`${x.no ?? ''}${x.zaman}`}>
              <strong>{x.no ?? '-'}</strong> {x.tedarikciAdi}{x.tutar === null ? '' : ` · ${money(Number(x.tutar), x.paraBirimi)}`} · {`${String(x.satirSayisi)} satır`}
              {' '}<Rozet ton={x.logoIptalDurumu === 'hata' ? 'hata' : x.logoIptalDurumu === 'bekliyor' ? 'uyari' : 'pasif'}>{IPTAL_LOGO_ADI[x.logoIptalDurumu ?? 'yok']}</Rozet>
              <br /><small>{`${new Date(x.zaman).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · ${x.kisiAdi ?? ''} · ${x.gerekce}`}</small>
            </li>
          ))}</ul>
        </AcilirBolum>
      )}
      <AcilirBolum baslik="Geçmiş" sayi={(r.log ?? []).length} simge="clock">
        <ul className="sa-tt-liste">{[...(r.log ?? [])].reverse().map((l) => <li key={l.id}><small>{new Date(l.at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</small> {l.t}</li>)}</ul>
      </AcilirBolum>
      <input ref={proformaKutusu} type="file" hidden accept="application/pdf,image/*" aria-label="Proforma dosyası" onChange={(e) => { proformaYukle(e.target.files?.[0]); }} />
      <OnayPenceresi acik={kendiOnay} baslik="Kendi kararınızı onaylıyor musunuz?" onayMetni="Onayla"
        onayla={() => { kendiOnayYaz(false); kararaOnayVer(r, 'onay', onayNotu); onayNotuYaz(''); }} vazgec={() => { kendiOnayYaz(false); }}>
        <p>{KENDI_ONAYI_METNI}</p>
        <p><b>{kararFirmalari(r)}</b>{(() => { const tt = awardTotals(r); return tt ? ` · ${money(tt.totalTRY, 'TRY', 0)}` : ''; })()}</p>
      </OnayPenceresi>
      {siparisDuzenlenir && <SiparisDuzenlemePenceresi talepId={r.id} acik={siparisDuzenleAcik} kapat={() => { siparisDuzenleYaz(false); }} />}
      <OnayPenceresi acik={duzenleAcik} baslik="Kararı düzenle" onayMetni="Düzenle"
        onayla={() => { duzenleYaz(false); kararDuzenlemeyeAc(r); }} vazgec={() => { duzenleYaz(false); }}>
        <p>Karar değerlendirmeye döner; fiyat ve seçim değiştirilebilir. Yeniden onaya gönderilince önceki onay sayılmaz, sipariş yeni onayla verilir.</p>
      </OnayPenceresi>
      <Pencere acik={gecisFirma !== null} kapat={() => { gecisFirmaYaz(null); }} baslik="Kaydedilmemiş teklif"
        alt={<>
          <Dugme onClick={() => { gecisFirmaYaz(null); }}>Girişe dön</Dugme>
          <Dugme tur="tehlike" onClick={() => { const f = gecisFirma; gecisFirmaYaz(null); if (f) giris.ac(f); }}>Kaydetmeden geç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={giris.kilit !== null} onClick={() => { const f = gecisFirma; gecisFirmaYaz(null); if (f && giris.kaydet()) giris.ac(f); }}>Kaydet ve geç</Dugme>
        </>}>
        <p>{`${firmaAdi(giris.firmaId)} teklifinde kaydedilmemiş değişiklik var. ${firmaAdi(gecisFirma)} teklifine geçilecek.`}</p>
      </Pencere>
      <OnayPenceresi acik={kaldirilan !== undefined} baslik="Tedarikçiyi kaldır" onayMetni="Kaldır" tehlikeli
        onayla={() => { if (kaldirFirma) tedarikciyiKaldir(r.id, kaldirFirma); kaldirFirmaYaz(null); }} vazgec={() => { kaldirFirmaYaz(null); }}>
        <p>{`${kaldirilan?.ad ?? ''} tablodan çıkar; girilmiş teklifi de silinir. "Geri al" ile geri getirilebilir.`}</p>
      </OnayPenceresi>
      {yazar && !iptal && <EpostaTaslagiPenceresi r={r} firmaId={taslakFirma} kapat={() => { taslakFirmaYaz(null); }} />}
      {yazar && !iptal && <YeniRfqPenceresi acik={ekleAcik} kapat={() => { ekleYaz(false); }} talep={r} />}
      <Pencere acik={kayitsizSoru !== null} kapat={() => { kayitsizSoruYaz(null); }} baslik="Kayıtlı olmayan tedarikçi teklifi"
        alt={<><Dugme onClick={() => { kayitsizSoruYaz(null); }}>Vazgeç</Dugme><Dugme tur="birincil" simge="edit" disabled={!kayitsizAdi || kayitliAyni !== null} onClick={kayitsizAc}>Teklif gir</Dugme></>}>
        <form className="sa-ekran-govde" onSubmit={(e) => { e.preventDefault(); kayitsizAc(); }}>
          <Girdi etiket="Tedarikçi adı" maxLength={160} autoFocus value={kayitsizSoru ?? ''} onChange={(e) => { kayitsizSoruYaz(e.target.value); }}
            ipucu={`Teklif bu adla tutulur. Logo'ya gönderim, fatura ve ödeme planı kayıtlı firma ister. Formu Talepler'deki "Genel teklif formu" ile verin.`}
            {...(kayitliAyni ? { hata: `${kayitliAyni.name} kayıtlı; "Tedarikçi ekle" ile listeden ekleyin.` } : {})} />
        </form>
      </Pencere>
      {kalemFirma !== null && <KalemleriDuzenlePenceresi key={kalemFirma} r={r} firmaId={kalemFirma} ad={firmalar.find((f) => f.firmaId === kalemFirma)?.ad ?? ''} kapat={() => { kalemFirmaYaz(null); }} />}
      <BelgePenceresi baslik="Teklif Talep Formu" html={formFirma === null ? null : teklifTalepBelgesi(r, formFirma, logo.data?.logo ?? null)} kapat={() => { formFirmaYaz(null); }}
        yazdirildi={() => { if (formFirma !== null) teklifIstendiIsaretle(r.id, formFirma, 'form'); }} />
    </div>
  );
}

const IPTAL_LOGO_ADI = { bekliyor: "Logo'da iptal bekliyor", gonderildi: "Logo'da iptal edildi", hata: 'Logo iptali başarısız', yok: "Logo'ya gitmemişti" } as const;

// 4658: onaydaki karar ve onay geçmişi kalır; durum değerlendirmeye döner (sunucuda kur kilidi kalkar, yeniden gönderimde yenilenir).
export function kararDuzenlemeyeAc(r: PurchaseRequest): void {
  const n = clone(r);
  n.status = 'eval';
  saveRequest(n, 'Karar düzenlemeye açıldı; yeniden onay gerekir');
}
