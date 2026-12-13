import { useEffect, useState } from 'react';
import type { TeklifEki } from '#paylasilan/sozlesme/satin-alma.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { AcilirBolum, AsamaSeridi, Dugme, KilitliSutunNotu, Rozet, SayfaBasligi, Tablo, YETKI_ADI, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { ayrintidanDon, talepAdiminaGit } from '../merkez/bagla.ts';
import { approvalState, awardOrders } from '../merkez/calc.ts';
import { backend, S, V } from '../merkez/store.ts';
import { teklifSatiri, type FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { TOPLAMA_ASAMALARI, teklifMatrisi, toplamaAsamasi, type MatrisSatiri } from '../merkez/teklif-matrisi.ts';
import { teklifSartlari, type SartSatiri } from '../merkez/teklif-sartlari.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { eylemCalistir } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, money, todayStr } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import './teklif-toplama.css';

// Teklif toplama (4418): talebin teklif adımları tek sayfada: aşama şeridi, tedarikçi kartları, kalem x tedarikçi tablosu, tek ana
// düğme. Düğmeler merkezin bugünkü işlemlerini açar (tedarikçi ekleme ve form, teklif girme, karşılaştırma ve karar, sipariş);
// bu ekran yeni kural yazmaz, karar ve sipariş talebin kendi adımında kaydedilir.
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'] };
type AnaDugme = { ad: string; simge: SimgeAdi; yap: () => void };

function FirmaKarti({ f, toplam, yazar, teklifId, form }: { f: FirmaSatiri; toplam: string | null; yazar: boolean; teklifId: string | null; form: (() => void) | null }) {
  return (
    <article className="sa-tt-firma" aria-label={f.ad}>
      <header><b>{f.ad}</b><Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet></header>
      <dl>
        <dt>Soruldu</dt><dd>{f.soruldu ? fmtDate(f.soruldu) : 'Elle girildi'}</dd>
        <dt>Son gün</dt><dd>{f.sonGun ? fmtDate(f.sonGun) : '–'}</dd>
        {toplam !== null && <><dt>Toplam</dt><dd className="sa-tt-sayi">{toplam}</dd></>}
      </dl>
      {(yazar || form) && (
        <div className="sa-tt-firma-dugmeler">
          {form && <Dugme simge="file" onClick={form} aria-label={`${f.ad} teklif talep formu`}>Form</Dugme>}
          {yazar && <Dugme simge="upload" aria-label={`${f.ad} proforma`}
            onClick={() => { if (teklifId) eylemCalistir('edit-quote', { qid: teklifId }); else eylemCalistir('new-quote', { sid: f.firmaId }); }}>Proforma</Dugme>}
        </div>
      )}
    </article>
  );
}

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
  // Kart toplamı ayrıntı tablosundaki "Toplam" satırıyla aynıdır (iskonto, nakliye ve masraf dahil, teklif para biriminde).
  const sartlarHam = teklifSartlari(r, firmalar.map((f) => f.firmaId), !kilit, bugun);
  const toplam = (firmaId: string): string | null => (kilit ? null : sartlarHam.find((x) => x.anahtar === 'toplam')?.hucreler[firmaId]?.metin ?? null);
  const siparisler = awardOrders(r).filter((o) => o.orderNo);
  const bilgi = [`${String(firmalar.length)} firma`, firmalar.length ? `${String(firmalar.length)} gönderildi` : '', satir ? `${String(satir.cevaplayan)}/${String(satir.sorulan)} cevap` : '',
    satir?.secilen ? `${String(satir.secilen)}/${String(satir.kalem)} kalem` : '', onaylandi ? 'Onaylandı' : r.status === 'approval' ? 'Bekliyor' : '', siparisler[0]?.orderNo ?? ''].map((x) => x || null);
  const teklifVar = (satir?.cevaplayan ?? 0) > 0;
  const ana: AnaDugme | null = iptal || !yazar ? null
    : asama <= 1 ? { ad: 'Tedarikçi ekle', simge: 'user-plus', yap: () => { eylemCalistir('rfq'); } }
      : asama === 2 && !teklifVar ? { ad: 'Yeni teklif', simge: 'plus', yap: () => { eylemCalistir('new-quote'); } }
        : asama <= 3 ? { ad: 'Karşılaştır ve seç', simge: 'check', yap: () => { talepAdiminaGit(r.id, 'compare'); } }
          : asama === 5 ? { ad: 'Siparişi ver', simge: 'cart', yap: () => { talepAdiminaGit(r.id, 'order'); } } : null;

  const sutunlar: Sutun<MatrisSatiri>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol', kes: true, kartta: true, hucre: (k) => <span className="sa-ekran-govde"><b>{k.ad}</b><small>{`${k.miktar} ${k.birim}`}</small></span> },
    ...firmalar.map((f): Sutun<MatrisSatiri> => ({
      anahtar: `f-${f.firmaId}`, baslik: f.ad, kirilmaz: true,
      hucre: (k) => {
        const h = k.hucreler[f.firmaId]!;
        if (!h.teklif) return <span className="sa-tt-bos">{f.cevap === 'gecti' ? 'Süresi geçti' : 'Bekleniyor'}</span>;
        return (
          <span className="sa-tt-hucre" data-secili={h.secili ? '' : undefined}>
            {kilit ? <span>Teklif verdi</span> : h.fiyat === null ? <span className="sa-tt-bos">Fiyat yok</span> : <b className="sa-tt-sayi">{money(h.fiyat, h.paraBirimi ?? 'TRY')}</b>}
            {h.tl !== null && <small className="sa-tt-sayi">{`≈ ${money(h.tl, 'TRY')}`}</small>}
            {h.terminGun !== null && <small>{`${String(h.terminGun)} gün termin`}</small>}
            {h.sonAlis !== null && <small data-uyari={h.sonAlis > 0 ? '' : undefined}>{`son alışa göre ${yuzdeMetni(h.sonAlis)}`}</small>}
            {h.enIyi && <Rozet ton="tamam" gorunum="cizgi">En iyi</Rozet>}
            {h.secili && <Rozet ton="bilgi">Seçildi</Rozet>}
          </span>
        );
      },
    })),
  ];
  const sartlar: SartSatiri[] = [...sartlarHam, { anahtar: 'proforma', ad: 'Proforma', hucreler: {} }];
  const sartSutunlari: Sutun<SartSatiri>[] = [
    { anahtar: 'olcut', baslik: 'Ölçüt', sabit: 'sol', kartta: true, hucre: (x) => <span className="sa-ekran-govde"><b>{x.ad}</b>{x.aciklama && <small>{x.aciklama}</small>}</span> },
    ...firmalar.map((f): Sutun<SartSatiri> => ({
      anahtar: `f-${f.firmaId}`, baslik: f.ad, kirilmaz: true,
      hucre: (x) => {
        const q = teklifi(f.firmaId);
        if (!q) return <span className="sa-tt-bos">{f.cevap === 'gecti' ? 'Süresi geçti' : 'Bekleniyor'}</span>;
        if (x.anahtar === 'proforma') return <ProformaHucresi talepId={r.id} teklifId={q.id} />;
        const h = x.hucreler[f.firmaId];
        if (!h) return <span className="sa-tt-bos">–</span>;
        return (
          <span className="sa-tt-hucre" data-en-iyi={h.enIyi ? '' : undefined}>
            <span className={x.anahtar === 'not' ? undefined : 'sa-tt-sayi'} data-uyari={h.uyari ? '' : undefined}>{h.enIyi ? <b>{h.metin}</b> : h.metin}</span>
            {h.alt && <small>{h.alt}</small>}
            {h.enIyi && <Rozet ton="tamam" gorunum="cizgi">En iyi</Rozet>}
          </span>
        );
      },
    })),
  ];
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
      <section className="sa-tt-firmalar" aria-label="Tedarikçiler">
        {firmalar.map((f) => <FirmaKarti key={f.firmaId} f={f} toplam={toplam(f.firmaId)} yazar={yazar && !iptal} teklifId={teklifi(f.firmaId)?.id ?? null}
          form={S.istekFormu && f.soruldu ? () => { formFirmaYaz(f.firmaId); } : null} />)}
        {firmalar.length === 0 && <p className="sa-tt-not">Henüz tedarikçi eklenmedi. "Tedarikçi ekle" ile teklif istenecek firmaları seçin.</p>}
      </section>
      {firmalar.length > 0 && (
        <Tablo kip="kaydir" etiket="Kalem ve tedarikçi teklifleri" sutunlar={sutunlar} satirlar={matris} satirAnahtari={(k) => k.kalemId} bosMesaj="Kalem yok." />
      )}
      {firmalar.length > 0 && (
        <section className="sa-tt-sartlar" aria-label="Teklif ayrıntıları yan yana">
          <h3>Teklif ayrıntıları <small>her satırda en iyi değer işaretli</small></h3>
          <Tablo kip="kaydir" etiket="Teklif ayrıntıları" sutunlar={sartSutunlari} satirlar={sartlar} satirAnahtari={(x) => x.anahtar} satirTuru={(x) => (x.anahtar === 'net' ? 'vurgu' : undefined)} bosMesaj="Teklif yok." />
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
