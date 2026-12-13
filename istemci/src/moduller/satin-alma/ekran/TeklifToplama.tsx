import { useEffect, useReducer, useState } from 'react';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import type { TeklifEki } from '#paylasilan/sozlesme/satin-alma.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { AcilirBolum, AsamaSeridi, CokSatir, Dugme, IsaretKutusu, KilitliSutunNotu, Rozet, SayfaBasligi, Tablo, YETKI_ADI, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { ayrintidanDon, talepAdiminaGit } from '../merkez/bagla.ts';
import { approvalState, awardOrders, payText, terminMetni } from '../merkez/calc.ts';
import { gerekceyiYaz, kalemiAta, kalemiDahilEt, kararaDahil, parcaliSecilir, secilemezNedeni, seciliTeklif, secimDurumu, secimFormu, secimiOnayaGonder } from '../merkez/karar-matrisi.ts';
import { backend, FIRMA_KARTLARI, S, V } from '../merkez/store.ts';
import { teklifSatiri, type FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { TOPLAMA_ASAMALARI, teklifMatrisi, toplamaAsamasi } from '../merkez/teklif-matrisi.ts';
import { OLCUT_ADI, girisSatirlari, teklifTablosuSatirlari, satirBicimi, type TabloSatiri } from '../merkez/teklif-tablosu.ts';
import { teklifSartlari } from '../merkez/teklif-sartlari.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { belgeEpostasiVar } from '../merkez/belge-epostasi-kopru.ts';
import { eylemCalistir, teklifIstendiIsaretle } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, money, numIn, todayStr } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { EpostaTaslagiPenceresi } from './EpostaTaslagiPenceresi.tsx';
import { useTeklifGirisi } from './TeklifGirisi.tsx';
import { YeniRfqPenceresi } from './YeniRfqPenceresi.tsx';
import './teklif-toplama.css';

// Teklif toplama (4418): talebin teklif adımları tek sayfada: aşama şeridi ve tek ortak teklif tablosu (D9, kullanıcı 06:17 "b"):
// solda kalem, yanında ölçüt, sütunlarda tedarikçi; tedarikçi satırında form, e-posta, teklif gir/düzenle; kalem başına seçim ve
// seçilenleri onaya gönderme. Seçim karar adımının taslağıdır (karar-matrisi.ts), kural ve onay yolu aynen; sipariş talebin
// Sipariş adımında verilir.
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };
type AnaDugme = { ad: string; simge: SimgeAdi; yap: () => void };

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

// Talep sayfasının "Şimdi yapılacak: Tedarikçi ekle" düğmesi tablonun tedarikçi ekleme penceresini açar; tablo henüz çizilmemişse
// (başka adım açık) istek bekler ve Teklif adımı açılınca pencere açılır.
let tedarikciEkleAcici: (() => void) | null = null;
// Bekleyen istek kısa ömürlüdür: adım açılmadıysa (kalemsiz talep) sonraki bir açılışta pencere kendiliğinden açılmasın.
const BEKLEME_MS = 2000;
let ekleBekliyor = 0;
export function tedarikciEkle(): boolean { if (!tedarikciEkleAcici) { ekleBekliyor = Date.now(); return false; } tedarikciEkleAcici(); return true; }
// "Elimde teklifler var": tedarikçisi olan talepte giriş kipi, olmayanda önce tedarikçi ekleme.
let girisAcici: (() => boolean) | null = null;
let girisBekliyor = 0;
export function teklifleriGir(): boolean { if (!girisAcici) { girisBekliyor = Date.now(); return false; } return girisAcici(); }

export function TeklifToplama() {
  const r = V.id ? S.requests[V.id] : undefined;
  if (!r) return <div className="sa-ekran"><SayfaBasligi baslik="Talep bulunamadı" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }} /></div>;
  // Talep değişince giriş, pencere ve seçim durumu yeniden kurulur.
  return <TeklifToplamaGovdesi key={r.id} r={r} baslikli />;
}

/** 4442: Teklifler sayfası ve talep sayfasının Teklif adımı aynı gövdeyi çizer: tedarikçi ekleme, teklif isteme (form, e-posta),
 *  bütün tedarikçilerin teklifini tablonun içinde tek seferde girme, karşılaştırma ve seçim tek tabloda. */
export function TeklifToplamaGovdesi({ r, baslikli = false, seritsiz = false }: { r: PurchaseRequest; baslikli?: boolean; seritsiz?: boolean }) {
  const kilit = fiyatKilitli();
  // Eylemler (teklif, tedarikçi, karar, sipariş) yalnız satın almada yazana; okuyucu sayfayı izler.
  const yazar = useYetki().var('satin-alma.yaz');
  // Teklif Talep Formu penceresi: hangi tedarikçinin formu açık (4418 D5b).
  const [formFirma, formFirmaYaz] = useState<string | null>(null);
  const logo = useKurumLogosu(formFirma !== null);
  // Gerekçe modüldeki karar taslağına yazılır; Onaya gönder düğmesinin durumu için sayfa yeniden çizilir.
  const [, gerekceDegisti] = useReducer((n: number) => n + 1, 0);
  const [ekleAcik, ekleYaz] = useState(false);
  const [taslakFirma, taslakFirmaYaz] = useState<string | null>(null);
  useEffect(() => {
    tedarikciEkleAcici = () => { ekleYaz(true); };
    if (Date.now() - ekleBekliyor < BEKLEME_MS) { ekleBekliyor = 0; ekleYaz(true); }
    return () => { tedarikciEkleAcici = null; };
  }, []);
  useEffect(() => {
    girisAcici = () => { if (girisAcilir) giris.ac(); else ekleYaz(true); return true; };
    if (Date.now() - girisBekliyor < BEKLEME_MS) { girisBekliyor = 0; girisAcici(); }
    return () => { girisAcici = null; };
  });
  const bugun = todayStr();
  const satir = teklifSatiri(r, bugun, !kilit, (id) => S.suppliers[id]?.name ?? FIRMA_KARTLARI.find((f) => f.id === id)?.ad);
  const firmalar = satir?.firmalar ?? [];
  const rfqNo = r.rfqNo ?? r.no;
  const onaylandi = approvalState(r).state === 'approved';
  const asama = toplamaAsamasi(r, onaylandi);
  const matris = teklifMatrisi(r, firmalar.map((f) => f.firmaId), !kilit);
  const iptal = r.status === 'cancelled';
  const teklifi = (firmaId: string) => (r.quotes ?? []).find((x) => x.supplierId === firmaId && x.source !== 'siparis') ?? null;
  const sartlarHam = teklifSartlari(r, firmalar.map((f) => f.firmaId), !kilit, bugun);
  const siparisler = awardOrders(r).filter((o) => o.orderNo);
  const bilgi = [`${String(firmalar.length)} firma`, firmalar.length ? `${String(satir?.sorulan ?? 0)} gönderildi` : '', satir ? `${String(satir.cevaplayan)}/${String(satir.sorulan)} cevap` : '',
    satir?.secilen ? `${String(satir.secilen)}/${String(satir.kalem)} kalem` : '', onaylandi ? 'Onaylandı' : r.status === 'approval' ? 'Bekliyor' : '', siparisler[0]?.orderNo ?? ''].map((x) => x || null);
  const teklifVar = (satir?.cevaplayan ?? 0) > 0;
  // Giriş kipi fiyat taşır: fiyat görmeyen ya da yazamayan açamaz; onaydan sonra teklif değişmez (sıra 4 ve sonrası).
  const girisAcilir = yazar && !iptal && !kilit && asama >= 1 && asama <= 3 && firmalar.length > 0 && (r.items ?? []).length > 0;
  const giris = useTeklifGirisi(r, firmalar.map((f) => f.firmaId));
  const ana: AnaDugme | null = iptal || !yazar ? null
    : asama === 0 ? { ad: 'Tedarikçi ekle', simge: 'user-plus', yap: () => { ekleYaz(true); } }
      : asama <= 2 && !teklifVar && girisAcilir ? { ad: 'Teklifleri gir', simge: 'edit', yap: () => { giris.ac(); } }
        : asama === 5 ? { ad: 'Siparişi ver', simge: 'cart', yap: () => { talepAdiminaGit(r.id, 'order'); } } : null;

  // Tek ortak tablo (D9): satır sırası teklif-tablosu.ts'te; hücreyi burası çizer.
  const satirlar = giris.acik ? girisSatirlari(r) : teklifTablosuSatirlari(r, [...sartlarHam, { anahtar: 'proforma', ad: 'Proforma', hucreler: {} }], !kilit);
  const kalemi = (id: string) => (r.items ?? []).find((k) => k.id === id);
  const matrisi = (id: string) => matris.find((m) => m.kalemId === id);
  const secimAcik = yazar && !iptal && asama <= 3 && teklifVar && !giris.acik;
  const parcali = secimAcik && parcaliSecilir(r);
  const firmaHucresi = (f: (typeof firmalar)[number]) => {
    const q = teklifi(f.firmaId);
    // 4450: tabloya eklenmiş (istek satırı olan) her firmaya form ve e-posta gider; sorulmamışta rozet "Sorulmadı".
    const istekli = f.soruldu !== null || f.cevap === 'sorulmadi';
    return (
      <span className="sa-tt-hucre sa-tt-firmahucre">
        <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>
        <small>{f.soruldu ? `soruldu ${fmtDate(f.soruldu)}` : istekli ? 'form ya da e-posta gönderin' : 'elle girildi'}</small>
        {f.soruldu && f.sonGun && <small>{`son gün ${fmtDate(f.sonGun)}`}</small>}
        {giris.hucre({ tur: 'firma', anahtar: 'firma' }, f.firmaId)}
        {(yazar || (S.istekFormu && istekli)) && !iptal && !giris.acik && (
          <span className="sa-tt-firma-dugmeler">
            {S.istekFormu && istekli && <Dugme simge="file" title="Teklif talep formu (PDF)" aria-label={`${f.ad} teklif talep formu`} onClick={() => { formFirmaYaz(f.firmaId); }} />}
            {/* Belge e-postası kapalıyken taslak: metin kopyalanır ya da kişinin e-posta programında açılır. */}
            {yazar && istekli && <Dugme simge="mail" title="Teklif isteme e-postası" aria-label={`${f.ad} teklif isteme e-postası`}
              onClick={() => { if (belgeEpostasiVar()) eylemCalistir('belge-eposta', { sid: f.firmaId }); else taslakFirmaYaz(f.firmaId); }} />}
            {/* Fiyat görmeyen teklif fiyatını giremez ve tek teklif formunu da açmaz (fiyat taşır, 3401-1 a); onaydan sonra yeni teklif girilmez. */}
            {yazar && !kilit && (q
              ? <Dugme simge="edit" title="Teklifi düzenle, proforma ekle" aria-label={`${f.ad} teklifini düzenle`} onClick={() => { eylemCalistir('edit-quote', { qid: q.id }); }} />
              : asama <= 3 && <Dugme simge="plus" title="Teklif gir" aria-label={`${f.ad} teklif gir`} onClick={() => { if (girisAcilir) giris.ac(f.firmaId); else eylemCalistir('new-quote', { sid: f.firmaId }); }} />)}
          </span>
        )}
      </span>
    );
  };
  const kalemHucresi = (x: Extract<TabloSatiri, { tur: 'kalem' }>, firmaId: string) => {
    const f = firmalar.find((y) => y.firmaId === firmaId)!;
    const q = teklifi(firmaId);
    if (!q) return x.ilk ? <span className="sa-tt-bos">{CEVAP[f.cevap][0]}</span> : BOS;
    const h = matrisi(x.kalemId)?.hucreler[firmaId];
    const k = kalemi(x.kalemId);
    if (!h || !k) return BOS;
    if (x.olcut === 'fiyat') {
      if (h.fiyat === null) return <span className="sa-tt-bos">Fiyat yok</span>;
      return (
        <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
          <b className="sa-tt-sayi">{money(h.fiyat, h.paraBirimi ?? 'TRY')}</b>
          {h.basamak !== null && <small>{`${numIn(h.basamak)} ${k.unit} ve üstü basamak`}</small>}
          {h.tl !== null && <small className="sa-tt-sayi">{`≈ ${money(h.tl, 'TRY')}`}</small>}
          {h.sonAlis !== null && <small data-uyari={h.sonAlis > 0 ? '' : undefined}>{`son alışa göre ${yuzdeMetni(h.sonAlis)}`}</small>}
          {h.enIyi && <Rozet ton="tamam" gorunum="cizgi">En iyi</Rozet>}
        </span>
      );
    }
    if (x.olcut === 'tutar') return h.fiyat === null ? <span className="sa-tt-bos">–</span> : <span className="sa-tt-sayi">{money(h.fiyat * Number(k.qty), h.paraBirimi ?? 'TRY')}</span>;
    if (x.olcut === 'termin') return <span>{terminMetni(q, bugun) ?? '–'}</span>;
    if (x.olcut === 'vade') return <span>{payText(q)}</span>;
    const secili = seciliTeklif(r, x.kalemId) === q.id;
    if (!secimAcik) return secili ? <Rozet ton="bilgi">Seçili</Rozet> : <span className="sa-tt-bos">–</span>;
    const neden = secili ? null : secilemezNedeni(r, x.kalemId, q.id);
    const dugme = (
      <Dugme tur={secili ? 'birincil' : 'ikincil'} simge={secili ? 'check' : undefined} aria-pressed={secili} disabled={neden !== null}
        aria-label={`${k.name}: ${f.ad} teklifini seç`} onClick={() => { kalemiAta(r, x.kalemId, q.id); }}>{secili ? 'Seçili' : 'Seç'}</Dugme>
    );
    return neden === null ? dugme : <span className="sa-tt-hucre">{dugme}<small className="sa-tt-bos">{neden}</small></span>;
  };
  const sutunlar: Sutun<TabloSatiri>[] = [
    {
      anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol', kartta: true,
      hucre: (x) => {
        if (x.tur === 'firma') return <b>Tedarikçi</b>;
        if (x.tur === 'giris-sart' || x.tur === 'giris-sonuc') {
          const dar = <span className="sa-tt-olcut-dar">{x.tur === 'giris-sart' && x.alan === 'leadDate' ? `${x.ad} (teklif tarihinden)` : x.ad}</span>;
          return x.ilk ? <span className="sa-ekran-govde"><b>{x.tur === 'giris-sart' ? 'Ticari şartlar' : 'Sonuç'}</b>{dar}</span> : dar;
        }
        if (x.tur === 'giris-kalem') {
          const k = kalemi(x.kalemId)!;
          return <span className="sa-ekran-govde"><b>{k.name}</b><small>{`${String(k.qty)} ${k.unit}`}</small><span className="sa-tt-olcut-dar">Birim fiyat</span></span>;
        }
        // Dar ekranda ölçüt sütunu gizlenir; ölçüt adı bu sabit sütunda görünür, tedarikçi sütunlarına yer kalır.
        const dar = <span className="sa-tt-olcut-dar">{x.tur === 'genel' ? x.sart.ad : x.olcut === 'termin' ? `${OLCUT_ADI.termin} (bugün sipariş verilirse)` : OLCUT_ADI[x.olcut]}</span>;
        if (x.tur === 'genel') return x.ilk ? <span className="sa-ekran-govde"><b>Teklif geneli</b>{dar}</span> : dar;
        if (!x.ilk) return dar;
        const k = kalemi(x.kalemId)!;
        return (
          <span className="sa-ekran-govde">
            <b>{k.name}</b><small>{`${String(k.qty)} ${k.unit}`}</small>
            {parcali && <IsaretKutusu etiket="Onaya dahil" checked={kararaDahil(r, k.id)} onChange={(e) => { kalemiDahilEt(r, k.id, e.target.checked); }} />}
            {dar}
          </span>
        );
      },
    },
    {
      anahtar: 'olcut', baslik: 'Ölçüt',
      // Termin iki tabandan sayılır: girişte teklif tarihinden (tedarikçinin yazdığı tarih kaymaz), tabloda siparişin verileceği günden.
      hucre: (x) => (x.tur === 'firma' ? BOS : x.tur === 'kalem' ? (x.olcut === 'termin' ? <span className="sa-ekran-govde"><span>{OLCUT_ADI.termin}</span><small>bugün sipariş verilirse</small></span> : OLCUT_ADI[x.olcut])
        : x.tur === 'giris-kalem' ? 'Birim fiyat (KDV hariç)'
        : x.tur === 'giris-sart' && x.alan === 'leadDate' ? <span className="sa-ekran-govde"><span>{x.ad}</span><small>teklif tarihinden</small></span>
        : x.tur === 'giris-sart' || x.tur === 'giris-sonuc' ? x.ad : <span className="sa-ekran-govde"><span>{x.sart.ad}</span>{x.sart.aciklama && <small>{x.sart.aciklama}</small>}</span>),
    },
    ...firmalar.map((f): Sutun<TabloSatiri> => ({
      anahtar: `f-${f.firmaId}`, baslik: f.ad,
      hucre: (x) => {
        if (x.tur === 'firma') return firmaHucresi(f);
        if (x.tur === 'giris-kalem' || x.tur === 'giris-sart' || x.tur === 'giris-sonuc') return giris.hucre(x, f.firmaId);
        if (x.tur === 'kalem') return kalemHucresi(x, f.firmaId);
        const q = teklifi(f.firmaId);
        if (!q) return x.ilk ? <span className="sa-tt-bos">{CEVAP[f.cevap][0]}</span> : BOS;
        if (x.sart.anahtar === 'proforma') return <ProformaHucresi talepId={r.id} teklifId={q.id} />;
        const h = x.sart.hucreler[f.firmaId];
        if (!h) return <span className="sa-tt-bos">–</span>;
        return (
          <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
            <span className={x.sart.anahtar === 'not' ? undefined : 'sa-tt-sayi'} data-uyari={h.uyari ? '' : undefined}>{h.enIyi ? <b>{h.metin}</b> : h.metin}</span>
            {h.alt && <small>{h.alt}</small>}
            {h.enIyi && <Rozet ton="tamam" gorunum="cizgi">En iyi</Rozet>}
          </span>
        );
      },
    })),
  ];
  const secim = secimAcik ? secimDurumu(r) : null;
  return (
    <div className={baslikli ? 'sa-ekran sa-teklif-toplama' : 'sa-teklif-toplama'}>
      {baslikli && <SayfaBasligi baslik={`${rfqNo} · ${r.title}`} simge="tag" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }}
        alt={`${r.no} · ${String((r.items ?? []).length)} kalem${r.needDate ? ` · istenen ${fmtDate(r.needDate)}` : ''}`}
        ek={<Rozet ton={iptal ? 'pasif' : onaylandi ? 'tamam' : 'bilgi'}>{satir?.durumAdi ?? ''}{onaylandi && r.status === 'approval' ? ', onaylandı' : ''}</Rozet>} />}
      {iptal ? <p className="sa-tt-not">Talep iptal edildi; teklifler salt okunur.</p> : (
        <div className="sa-tt-ust">
          {!seritsiz && <AsamaSeridi etiket="Teklif toplama aşaması" asamalar={[...TOPLAMA_ASAMALARI]} sira={asama} bilgi={bilgi} />}
          <div className="sa-tt-eylem">
            {ana && <Dugme tur="birincil" simge={ana.simge} onClick={ana.yap}>{ana.ad}</Dugme>}
            {girisAcilir && !giris.acik && ana?.ad !== 'Teklifleri gir' && <Dugme simge="edit" onClick={() => { giris.ac(); }}>Teklifleri gir</Dugme>}
            {yazar && !giris.acik && asama <= 3 && ana?.ad !== 'Tedarikçi ekle' && <Dugme simge="user-plus" onClick={() => { ekleYaz(true); }}>Tedarikçi ekle</Dugme>}
            {giris.acik && <span className="sa-tt-not">Bütün tedarikçilerin fiyatlarını ve şartlarını girin, en altta bir kez kaydedin.</span>}
            {asama === 4 && <span className="sa-tt-not">Onayda: fiyat ve seçim kilitli.</span>}
          </div>
        </div>
      )}
      {kilit && <KilitliSutunNotu ne="Fiyatlar" yetki={YETKI_ADI.satinAlmaFiyati} />}
      {firmalar.length === 0 && <p className="sa-tt-not">Henüz tedarikçi eklenmedi. "Tedarikçi ekle" ile teklif istenecek firmaları seçin.</p>}
      {firmalar.length > 0 && (
        <div className={giris.acik ? 'sa-tt-giris' : undefined}>
          <Tablo kip="kaydir" etiket="Teklif tablosu" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.anahtar} satirTuru={satirBicimi} bosMesaj="Kalem yok." />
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
      {siparisler.length > 0 && (
        <AcilirBolum baslik="Siparişler" sayi={siparisler.length} simge="cart" ilkAcik>
          <ul className="sa-tt-liste">{siparisler.map((o) => <li key={o.qid}><b>{o.orderNo}</b> · {S.suppliers[o.supplierId]?.name ?? ''} · {o.deliveredDate ? 'Geldi' : `beklenen ${fmtDate(o.expectedDate)}`}</li>)}</ul>
        </AcilirBolum>
      )}
      <AcilirBolum baslik="Geçmiş" sayi={(r.log ?? []).length} simge="clock">
        <ul className="sa-tt-liste">{[...(r.log ?? [])].reverse().map((l) => <li key={l.id}><small>{new Date(l.at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</small> {l.t}</li>)}</ul>
      </AcilirBolum>
      {yazar && !iptal && <EpostaTaslagiPenceresi r={r} firmaId={taslakFirma} kapat={() => { taslakFirmaYaz(null); }} />}
      {yazar && !iptal && <YeniRfqPenceresi acik={ekleAcik} kapat={() => { ekleYaz(false); }} talep={r} />}
      <BelgePenceresi baslik="Teklif Talep Formu" html={formFirma === null ? null : teklifTalepBelgesi(r, formFirma, logo.data?.logo ?? null)} kapat={() => { formFirmaYaz(null); }}
        yazdirildi={() => { if (formFirma !== null) teklifIstendiIsaretle(r.id, formFirma, 'form'); }} />
    </div>
  );
}
