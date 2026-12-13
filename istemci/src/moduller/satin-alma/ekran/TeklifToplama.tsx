import { useEffect, useReducer, useState } from 'react';
import type { TeklifEki } from '#paylasilan/sozlesme/satin-alma.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { AcilirBolum, AsamaSeridi, CokSatir, Dugme, IsaretKutusu, KilitliSutunNotu, Rozet, SayfaBasligi, Tablo, YETKI_ADI, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { ayrintidanDon, talepAdiminaGit } from '../merkez/bagla.ts';
import { approvalState, awardOrders, payText, terminMetni } from '../merkez/calc.ts';
import { gerekceyiYaz, kalemiAta, kalemiDahilEt, kararaDahil, parcaliSecilir, secilemezNedeni, seciliTeklif, secimDurumu, secimFormu, secimiOnayaGonder } from '../merkez/karar-matrisi.ts';
import { backend, S, V } from '../merkez/store.ts';
import { teklifSatiri, type FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { TOPLAMA_ASAMALARI, teklifMatrisi, toplamaAsamasi } from '../merkez/teklif-matrisi.ts';
import { OLCUT_ADI, teklifTablosuSatirlari, satirBicimi, type TabloSatiri } from '../merkez/teklif-tablosu.ts';
import { teklifSartlari } from '../merkez/teklif-sartlari.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { eylemCalistir } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, money, todayStr } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import './teklif-toplama.css';

// Teklif toplama (4418): talebin teklif adımları tek sayfada: aşama şeridi ve tek ortak teklif tablosu (D9, kullanıcı 06:17 "b"):
// solda kalem, yanında ölçüt, sütunlarda tedarikçi; tedarikçi satırında form, e-posta, teklif gir/düzenle; kalem başına seçim ve
// seçilenleri onaya gönderme. Seçim karar adımının taslağıdır (karar-matrisi.ts), kural ve onay yolu aynen; sipariş talebin
// Sipariş adımında verilir.
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'] };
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

export function TeklifToplama() {
  const r = V.id ? S.requests[V.id] : undefined;
  const kilit = fiyatKilitli();
  // Eylemler (teklif, tedarikçi, karar, sipariş) yalnız satın almada yazana; okuyucu sayfayı izler.
  const yazar = useYetki().var('satin-alma.yaz');
  // Teklif Talep Formu penceresi: hangi tedarikçinin formu açık (4418 D5b).
  const [formFirma, formFirmaYaz] = useState<string | null>(null);
  const logo = useKurumLogosu(formFirma !== null);
  // Gerekçe modüldeki karar taslağına yazılır; Onaya gönder düğmesinin durumu için sayfa yeniden çizilir.
  const [, gerekceDegisti] = useReducer((n: number) => n + 1, 0);
  if (!r) return <div className="sa-ekran"><SayfaBasligi baslik="Talep bulunamadı" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }} /></div>;
  const bugun = todayStr();
  const satir = teklifSatiri(r, bugun, !kilit, (id) => S.suppliers[id]?.name);
  const firmalar = satir?.firmalar ?? [];
  const rfqNo = r.rfqNo ?? r.no;
  const onaylandi = approvalState(r).state === 'approved';
  const asama = toplamaAsamasi(r, onaylandi);
  const matris = teklifMatrisi(r, firmalar.map((f) => f.firmaId), !kilit);
  const iptal = r.status === 'cancelled';
  const teklifi = (firmaId: string) => (r.quotes ?? []).find((x) => x.supplierId === firmaId && x.source !== 'siparis') ?? null;
  const sartlarHam = teklifSartlari(r, firmalar.map((f) => f.firmaId), !kilit, bugun);
  const siparisler = awardOrders(r).filter((o) => o.orderNo);
  const bilgi = [`${String(firmalar.length)} firma`, firmalar.length ? `${String(firmalar.length)} gönderildi` : '', satir ? `${String(satir.cevaplayan)}/${String(satir.sorulan)} cevap` : '',
    satir?.secilen ? `${String(satir.secilen)}/${String(satir.kalem)} kalem` : '', onaylandi ? 'Onaylandı' : r.status === 'approval' ? 'Bekliyor' : '', siparisler[0]?.orderNo ?? ''].map((x) => x || null);
  const teklifVar = (satir?.cevaplayan ?? 0) > 0;
  const ana: AnaDugme | null = iptal || !yazar ? null
    : asama <= 1 ? { ad: 'Tedarikçi ekle', simge: 'user-plus', yap: () => { eylemCalistir('rfq'); } }
      : asama === 2 && !teklifVar ? { ad: 'Yeni teklif', simge: 'plus', yap: () => { eylemCalistir('new-quote'); } }
        : asama === 5 ? { ad: 'Siparişi ver', simge: 'cart', yap: () => { talepAdiminaGit(r.id, 'order'); } } : null;

  // Tek ortak tablo (D9): satır sırası teklif-tablosu.ts'te; hücreyi burası çizer.
  const satirlar = teklifTablosuSatirlari(r, [...sartlarHam, { anahtar: 'proforma', ad: 'Proforma', hucreler: {} }], !kilit);
  const kalemi = (id: string) => (r.items ?? []).find((k) => k.id === id);
  const matrisi = (id: string) => matris.find((m) => m.kalemId === id);
  const secimAcik = yazar && !iptal && asama <= 3 && teklifVar;
  const parcali = secimAcik && parcaliSecilir(r);
  const firmaHucresi = (f: (typeof firmalar)[number]) => {
    const q = teklifi(f.firmaId);
    return (
      <span className="sa-tt-hucre sa-tt-firmahucre">
        <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>
        <small>{f.soruldu ? `soruldu ${fmtDate(f.soruldu)}` : 'elle girildi'}</small>
        {f.soruldu && f.sonGun && <small>{`son gün ${fmtDate(f.sonGun)}`}</small>}
        {(yazar || (S.istekFormu && f.soruldu)) && !iptal && (
          <span className="sa-tt-firma-dugmeler">
            {S.istekFormu && f.soruldu && <Dugme simge="file" title="Teklif talep formu (PDF)" aria-label={`${f.ad} teklif talep formu`} onClick={() => { formFirmaYaz(f.firmaId); }} />}
            {yazar && <Dugme simge="mail" title="Teklif isteme e-postası" aria-label={`${f.ad} teklif isteme e-postası`} onClick={() => { eylemCalistir('rfq'); }} />}
            {yazar && (q
              ? <Dugme simge="edit" title="Teklifi düzenle, proforma ekle" aria-label={`${f.ad} teklifini düzenle`} onClick={() => { eylemCalistir('edit-quote', { qid: q.id }); }} />
              : <Dugme simge="plus" title="Teklif gir" aria-label={`${f.ad} teklif gir`} onClick={() => { eylemCalistir('new-quote', { sid: f.firmaId }); }} />)}
          </span>
        )}
      </span>
    );
  };
  const kalemHucresi = (x: Extract<TabloSatiri, { tur: 'kalem' }>, firmaId: string) => {
    const f = firmalar.find((y) => y.firmaId === firmaId)!;
    const q = teklifi(firmaId);
    if (!q) return x.ilk ? <span className="sa-tt-bos">{f.cevap === 'gecti' ? 'Süresi geçti' : 'Bekleniyor'}</span> : BOS;
    const h = matrisi(x.kalemId)?.hucreler[firmaId];
    const k = kalemi(x.kalemId);
    if (!h || !k) return BOS;
    if (x.olcut === 'fiyat') {
      if (h.fiyat === null) return <span className="sa-tt-bos">Fiyat yok</span>;
      return (
        <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
          <b className="sa-tt-sayi">{money(h.fiyat, h.paraBirimi ?? 'TRY')}</b>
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
        // Dar ekranda ölçüt sütunu gizlenir; ölçüt adı bu sabit sütunda görünür, tedarikçi sütunlarına yer kalır.
        const dar = <span className="sa-tt-olcut-dar">{x.tur === 'genel' ? x.sart.ad : OLCUT_ADI[x.olcut]}</span>;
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
      hucre: (x) => (x.tur === 'firma' ? BOS : x.tur === 'kalem' ? OLCUT_ADI[x.olcut] : <span className="sa-ekran-govde"><span>{x.sart.ad}</span>{x.sart.aciklama && <small>{x.sart.aciklama}</small>}</span>),
    },
    ...firmalar.map((f): Sutun<TabloSatiri> => ({
      anahtar: `f-${f.firmaId}`, baslik: f.ad,
      hucre: (x) => {
        if (x.tur === 'firma') return firmaHucresi(f);
        if (x.tur === 'kalem') return kalemHucresi(x, f.firmaId);
        const q = teklifi(f.firmaId);
        if (!q) return x.ilk ? <span className="sa-tt-bos">{f.cevap === 'gecti' ? 'Süresi geçti' : 'Bekleniyor'}</span> : BOS;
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
    <div className="sa-ekran sa-teklif-toplama">
      <SayfaBasligi baslik={`${rfqNo} · ${r.title}`} simge="tag" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }}
        alt={`${r.no} · ${String((r.items ?? []).length)} kalem${r.needDate ? ` · istenen ${fmtDate(r.needDate)}` : ''}`}
        ek={<Rozet ton={iptal ? 'pasif' : onaylandi ? 'tamam' : 'bilgi'}>{satir?.durumAdi ?? ''}{onaylandi && r.status === 'approval' ? ', onaylandı' : ''}</Rozet>} />
      {iptal ? <p className="sa-tt-not">Talep iptal edildi; teklifler salt okunur.</p> : (
        <div className="sa-tt-ust">
          <AsamaSeridi etiket="Teklif toplama aşaması" asamalar={[...TOPLAMA_ASAMALARI]} sira={asama} bilgi={bilgi} />
          <div className="sa-tt-eylem">
            {ana && <Dugme tur="birincil" simge={ana.simge} onClick={ana.yap}>{ana.ad}</Dugme>}
            {yazar && asama >= 2 && asama <= 3 && <Dugme simge="plus" onClick={() => { eylemCalistir('new-quote'); }}>{teklifVar ? 'Yeni teklif' : 'Teklif gir'}</Dugme>}
            {yazar && asama <= 3 && firmalar.length > 0 && <Dugme simge="user-plus" onClick={() => { eylemCalistir('rfq'); }}>Tedarikçi ekle</Dugme>}
            {asama === 4 && <span className="sa-tt-not">Onayda: fiyat ve seçim kilitli.</span>}
          </div>
        </div>
      )}
      {kilit && <KilitliSutunNotu ne="Fiyatlar" yetki={YETKI_ADI.satinAlmaFiyati} />}
      {firmalar.length === 0 && <p className="sa-tt-not">Henüz tedarikçi eklenmedi. "Tedarikçi ekle" ile teklif istenecek firmaları seçin.</p>}
      {firmalar.length > 0 && (
        <Tablo kip="kaydir" etiket="Teklif tablosu" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.anahtar} satirTuru={satirBicimi} bosMesaj="Kalem yok." />
      )}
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
      <BelgePenceresi baslik="Teklif Talep Formu" html={formFirma === null ? null : teklifTalepBelgesi(r, formFirma, logo.data?.logo ?? null)} kapat={() => { formFirmaYaz(null); }} />
    </div>
  );
}
