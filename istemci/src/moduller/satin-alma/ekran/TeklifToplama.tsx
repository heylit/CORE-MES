import { EmirIptaliBandi } from '../talep/EmirIptali.tsx';
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import type { TeklifEki } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { useTelefon } from '../../../ortak/arayuz/telefon.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { AcilirBolum, Bant, Dugme, KilitliSutunNotu, Girdi, OnayPenceresi, Pencere, Rozet, SayfaBasligi, YETKI_ADI, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import { ayrintidanDon } from '../merkez/bagla.ts';
import { kapanisYazisi, statuKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { approvalState, awardOrders, durumEtiketi, kapanisBilgisi } from '../merkez/calc.ts';
import { backend, S, saveRequest, V } from '../merkez/store.ts';
import { merkezAbone, merkezSurumu } from '../merkez/views.ts';
import { firmaKartAdi } from '../merkez/teklif-kaydi.ts';
import { kararTeklifleri } from '../merkez/teklif-kilidi.ts';
import type { TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { kayitsizAnahtar, teklifSatiri, type FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { TOPLAMA_ASAMALARI, toplamaAsamasi } from '../merkez/teklif-matrisi.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { belgeEpostasiVar } from '../merkez/belge-epostasi-kopru.ts';
import { eylemCalistir, tedarikciyiKaldir, teklifIstendiIsaretle, toast } from '../merkez/ui.ts';
import { clone, fiyatKilitli, fmtDate, money, norm, todayStr, uid } from '../merkez/util.ts';
import { DosyaHatasi, dosyaYukle } from '../../belge-merkezi/disari.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { EpostaTaslagiPenceresi } from './EpostaTaslagiPenceresi.tsx';
import { KararBasligi } from './KararBasligi.tsx';
import { KararOnayi } from './KararOnayi.tsx';
import { TeklifKarsilastirma, type KarsilastirmaRolu } from './TeklifKarsilastirma.tsx';
import { siparisVerAc } from '../merkez/siparis-penceresi.ts';
import { onaylayabilir } from '../merkez/roles.ts';
import { YeniRfqPenceresi } from './YeniRfqPenceresi.tsx';
import { KalemleriDuzenlePenceresi } from './KalemleriDuzenlePenceresi.tsx';
import { SiparisDuzenlemePenceresi } from './SiparisDuzenlemePenceresi.tsx';
import { TalepBilgisi } from './TalepBilgisi.tsx';
import './teklif-toplama.css';

// Talebin teklif adımları tek sayfada: başlıkta aşama, altında karşılaştırma. Teklif kutuda girilir, daireyle seçilir, seçilen kalemler
// onaya gider; sipariş Sipariş adımında verilir. Seçim karar adımının taslağıdır (karar-matrisi.ts).

/** Teklife, teklifi girilmemişse tedarikçiye eklenen proforma dosyaları (indirme bağlantısı); yoksa "yok". */
function ProformaHucresi({ talepId, teklifId, firmaId }: { talepId: string; teklifId: string | null; firmaId: string }) {
  const [ekler, eklerYaz] = useState<TeklifEki[] | null | undefined>(undefined);
  const yer = useRef<HTMLSpanElement>(null);
  // Katlı bölüm açılmadan istek atılmaz: her teklifin dosyası ayrı sorulur.
  useEffect(() => {
    let canli = true;
    const bolum = yer.current?.closest('details'), oku = () => { void (teklifId === null ? backend.tedarikciEkleri(talepId, Number(firmaId)) : backend.teklifEkleri(talepId, teklifId)).then((l) => { if (canli) eklerYaz(l); }); };
    if (bolum && !bolum.open) bolum.addEventListener('toggle', oku, { once: true }); else oku();
    return () => { canli = false; bolum?.removeEventListener('toggle', oku); };
  }, [talepId, teklifId, firmaId]);
  if (ekler === undefined) return <span ref={yer} className="sa-tt-bos">…</span>;
  if (!ekler?.length) return <span className="sa-tt-bos">yok</span>;
  return (
    <span className="sa-tt-hucre">
      {ekler.map((e) => (
        <a key={e.ozet} download={e.ad} href={`/api/satin-alma-talepleri/${encodeURIComponent(talepId)}/${teklifId === null ? `tedarikciler/${firmaId}` : `teklifler/${encodeURIComponent(teklifId)}`}/ekler/${encodeURIComponent(e.ozet)}/dosya`}>{e.ad}</a>
      ))}
    </span>
  );
}

export function TeklifToplama() {
  const r = V.id ? S.requests[V.id] : undefined;
  if (!r) return <div className="sa-ekran"><SayfaBasligi baslik="Talep bulunamadı" geri={{ etiket: 'Tekliflere dön', yap: ayrintidanDon }} /></div>;
  // Talep değişince giriş, pencere ve seçim durumu yeniden kurulur.
  return <TeklifToplamaGovdesi key={r.id} r={r} />;
}

export function TeklifToplamaGovdesi({ r }: { r: PurchaseRequest }) {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  const telefon = useTelefon(), kilit = fiyatKilitli();
  // Eylemler (teklif, tedarikçi, karar, sipariş) yalnız satın almada yazana; okuyucu sayfayı izler.
  const satinAlmaYazar = useYetki().var('satin-alma.yaz');
  // 5124: talebin onayı kalkınca (ya da talep onay beklerken) teklif, istek ve seçim durur; kayıtlar okunur.
  const durdu = r.status === 'reqApproval';
  const yazar = satinAlmaYazar && !durdu;
  // Teklif Talep Formu penceresi: hangi tedarikçinin formu açık (4418 D5b).
  const [formFirma, formFirmaYaz] = useState<string | null>(null);
  const logo = useKurumLogosu(formFirma !== null);
  const [ekleAcik, ekleYaz] = useState(false);
  const [duzenleAcik, duzenleYaz] = useState(false);
  const [siparisDuzenleAcik, siparisDuzenleYaz] = useState(false);
  const [taslakFirma, taslakFirmaYaz] = useState<string | null>(null);
  const [kaldirFirma, kaldirFirmaYaz] = useState<string | null>(null);
  const [silinen, silinenYaz] = useState<{ id: string; ad: string } | null>(null);
  const [kalemFirma, kalemFirmaYaz] = useState<string | null>(null);
  // 4532: kayıtlı olmayan tedarikçinin adı soruluyor mu; ad yazılınca giriş açılır, sütun teklif kaydedilene kadar burada tutulur.
  const [kayitsizSoru, kayitsizSoruYaz] = useState<string | null>(null);
  const [yeniKayitsiz, yeniKayitsizYaz] = useState<{ anahtar: string; ad: string } | null>(null);
  const [ekSurumu, ekYenile] = useReducer((n: number) => n + 1, 0);
  const proformaKutusu = useRef<HTMLInputElement>(null);
  const proformaHedef = useRef<TeklifSutunu | null>(null), [okunanTeklif, okunanTeklifYaz] = useState<{ sutun: string; pdf: { ozet: string; ad: string } } | null>(null);
  const satir = teklifSatiri(r, todayStr(), !kilit, firmaKartAdi);
  const kayitliFirmalar = satir?.firmalar ?? [];
  const firmalar: FirmaSatiri[] = yeniKayitsiz && !kayitliFirmalar.some((f) => f.firmaId === yeniKayitsiz.anahtar)
    ? [...kayitliFirmalar, { firmaId: yeniKayitsiz.anahtar, ad: yeniKayitsiz.ad, soruldu: null, sonGun: null, cevap: 'bekleniyor', teklifTarihi: null, fiyatKalem: null, iz: null }]
    : kayitliFirmalar;
  const onaylandi = approvalState(r).state === 'approved';
  const asama = toplamaAsamasi(r, onaylandi);
  const iptal = r.status === 'cancelled';
  const siparisler = awardOrders(r).filter((o) => o.orderNo);
  // Tedarikçi ve teklif onaydan önce, açık talepte değişir; giriş fiyat taşır, fiyat görmeyen açamaz.
  const tedarikciDegisir = yazar && !iptal && asama <= 3;
  const girilir = tedarikciDegisir && !kilit && (r.items ?? []).length > 0;
  const kayitsizAdi = (kayitsizSoru ?? '').trim();
  // Kayıtlı bir firmanın adı yazılırsa o firma listeden eklenir (teklif firmaya bağlı olsun; Logo, fatura ve ödeme planı kayıtlı firmayla yürür).
  const kayitliAyni = kayitsizAdi ? Object.values(S.suppliers).find((s) => norm(s.name) === norm(kayitsizAdi)) ?? null : null;
  const kayitsizAc = () => {
    if (!kayitsizAdi || kayitliAyni) return;
    kayitsizSoruYaz(null);
    yeniKayitsizYaz({ anahtar: kayitsizAnahtar(kayitsizAdi), ad: kayitsizAdi });
  };
  // Form ve e-posta talebe eklenmiş tedarikçiye gider; teklifinin girilmiş olması bunu değiştirmez.
  const istegiVar = (firmaId: string) => (r.rfqs ?? []).some((x) => x.supplierId === firmaId);
  const proformaYukle = (dosya: File | undefined) => {
    const hedef = proformaHedef.current;
    if (!dosya || !hedef) return;
    toast('Proforma yükleniyor');
    void (async () => {
      try {
        const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), () => {});
        const ek = { ozet, dosyaAdi: dosya.name.slice(0, 120) };
        // Kayıtlı olmayan tedarikçinin talepte satırı yoktur: dosya açılan teklif formunda bekler, teklifle birlikte kaydedilir.
        if (hedef.q === null && !istegiVar(hedef.firmaId)) { okunanTeklifYaz({ sutun: hedef.anahtar, pdf: { ozet, ad: ek.dosyaAdi } }); return; }
        const l = hedef.q ? await backend.teklifEkiBagla(r.id, hedef.q.id, uid(), ek) : await backend.tedarikciEkiBagla(r.id, Number(hedef.firmaId), uid(), ek);
        if (l) { toast(hedef.q ? 'Proforma teklife eklendi' : 'Proforma eklendi; teklif girilince teklife geçer'); ekYenile(); }
      } catch (e) {
        toast(e instanceof DosyaHatasi ? e.message : 'Dosya yüklenemedi; yeniden deneyin.');
      } finally {
        if (proformaKutusu.current) proformaKutusu.current.value = '';
      }
    })();
  };
  // Teklifsiz tedarikçi sorulmadan kalkar; eklenmiş proforması varsa dosyanın da gideceği önce söylenir. Liste okunamazsa (hatayı taşıyıcı bildirir) kaldırılmaz.
  const teklifsiziKaldir = (firmaId: string) => {
    void backend.tedarikciEkleri(r.id, Number(firmaId)).then((l) => { if (l?.length) kaldirFirmaYaz(firmaId); else if (l) tedarikciyiKaldir(r.id, firmaId); });
  };
  const menuEki = (s: TeklifSutunu): MenuOgesi[] => {
    const { f, firmaId, q } = s, istekli = istegiVar(firmaId);
    if (iptal || durdu) return [];
    const istekIslemleri: MenuOgesi[] = [
      ...(S.istekFormu && istekli ? [{ anahtar: 'form', baslik: 'Teklif talep formu (PDF)', simge: 'file', sec: () => { formFirmaYaz(firmaId); } } satisfies MenuOgesi] : []),
      // Belge e-postası kapalıyken taslak: metin kopyalanır ya da kişinin e-posta programında açılır.
      ...(yazar && istekli ? [{ anahtar: 'eposta', baslik: 'Teklif isteme e-postası', simge: 'mail', sec: () => { if (belgeEpostasiVar()) eylemCalistir('belge-eposta', { sid: firmaId }); else taslakFirmaYaz(firmaId); } } satisfies MenuOgesi] : []),
      ...(girilir ? [{ anahtar: 'proforma', baslik: 'Proforma ekle', simge: 'upload', sec: () => { proformaHedef.current = s; proformaKutusu.current?.click(); } } satisfies MenuOgesi] : []),
    ];
    if (s.sira > 0) return girilir && q ? [...istekIslemleri, { anahtar: 'sil', baslik: 'Bu teklifi sil', simge: 'trash', ton: 'tehlike', sec: () => { silinenYaz({ id: q.id, ad: f.ad }); } }] : istekIslemleri;
    const karardaki = new Set(kararTeklifleri(r)), kararda = f.fiyatKalem !== null && (r.quotes ?? []).some((x) => karardaki.has(x.id) && (x.supplierId === firmaId || x.id === q?.id));
    return [
      ...istekIslemleri,
      ...(tedarikciDegisir && r.rfqs?.some((x) => x.supplierId === firmaId) ? [{ anahtar: 'kalemler', baslik: 'Kalemleri düzenle', simge: 'list', sec: () => { kalemFirmaYaz(firmaId); } } satisfies MenuOgesi] : []),
      ...(tedarikciDegisir ? [{ anahtar: 'kaldir', baslik: q ? 'Tedarikçiyi ve teklifini kaldır' : 'Tedarikçiyi kaldır', simge: 'trash', ton: 'tehlike', pasif: kararda, pasifNedeni: 'Kararda seçili; önce kararı değiştirin',
        sec: () => { if (yeniKayitsiz?.anahtar === firmaId && !q) yeniKayitsizYaz(null); else if (q) kaldirFirmaYaz(firmaId); else teklifsiziKaldir(firmaId); } } satisfies MenuOgesi] : []),
    ];
  };
  const ekleDugmeleri = (yazili: boolean) => tedarikciDegisir && (
    <><Dugme tur={yazili ? 'birincil' : 'ikincil'} simge="user-plus" onClick={() => { ekleYaz(true); }}>Tedarikçi ekle</Dugme>
      {girilir && (yazili || telefon) && <Dugme simge="user" title="Kayıtlı olmayan tedarikçinin teklifini adıyla gir" aria-label="Kayıtsız tedarikçi teklifi gir" onClick={() => { kayitsizSoruYaz(''); }}>{yazili ? 'Kayıtsız tedarikçi teklifi gir' : 'Kayıtsız'}</Dugme>}</>
  );
  // 4467 D4a: Onayla/Reddet yalnız onay bekleyen kararda ve onay yetkisinde.
  const bekliyor = !iptal && r.status === 'approval' && approvalState(r).state === 'pending';
  const onayVerir = yazar && bekliyor && !kilit && onaylayabilir();
  // 4658: onaydaki (onaylı ya da onay bekleyen) karar değerlendirmeye döner; değişir ve yeniden onaya gider, önceki onay sayılmaz.
  const duzenlenir = yazar && !iptal && r.status === 'approval' && !!r.award;
  // 4658 D2: siparişi verilmiş teklif de düzenlemeye açılır; engelleri (mal kabul, fatura, Logo) sunucu söyler, pencere gösterir.
  const siparisDuzenlenir = yazar && !iptal && (r.status === 'ordered' || r.status === 'received') && !!r.award;
  const rol: KarsilastirmaRolu = kilit ? 'fiyatsiz' : girilir ? 'alici' : 'okur';
  const adim = TOPLAMA_ASAMALARI[asama];
  const kaldirilan = kaldirFirma ? firmalar.find((f) => f.firmaId === kaldirFirma) : undefined;
  const donus = { etiket: 'Tekliflere dön', yap: ayrintidanDon };
  const rozetler = <>{satir && <Rozet ton={iptal || statuKapanisi(r.statu) !== null ? 'pasif' : durdu ? 'uyari' : onaylandi ? 'tamam' : 'bilgi'}>{onaylandi && r.status === 'approval' ? TALEP_STATU_ADLARI.teklif_onaylandi : satir.durumAdi}</Rozet>}
    {!iptal && adim && <Rozet ton="pasif" gorunum="cizgi">{`${String(asama + 1)}/${String(TOPLAMA_ASAMALARI.length)} ${adim}`}</Rozet>}</>;
  const tabloVar = firmalar.length > 0 && (r.items ?? []).length > 0;
  // Kalem ve miktar karşılaştırma tablosunda yazar; tablo çizilmeden önce neyin istendiği buradan okunur.
  const ayrintilar = <>
    <TalepBilgisi r={r} ilkAcik={firmalar.length === 0} />
    {siparisler.length > 0 && (
      <AcilirBolum baslik="Siparişler" sayi={siparisler.length} simge="cart" ilkAcik>
        <ul className="sa-tt-liste">{siparisler.map((o) => { const kapanis = kapanisBilgisi(r, o); return <li key={o.qid}><b>{o.orderNo}</b> · {S.suppliers[o.supplierId]?.name ?? ''} · {kapanis ? kapanisYazisi(kapanis.tur, kapanis.gelen) : o.deliveredDate ? 'Geldi' : `beklenen ${fmtDate(o.expectedDate)}`}</li>; })}</ul>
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
  </>;
  return (
    <div className="sa-ekran sa-teklif-toplama">
      <KararBasligi r={r} geri={donus} ek={rozetler} telefon={telefon} />
      {iptal ? <p className="sa-tt-not">Talep iptal edildi; teklifler salt okunur.</p> : ((yazar && asama === 5) || asama === 4 || siparisDuzenlenir) && (
        <div className="sa-tt-eylem">
          {siparisDuzenlenir && <Dugme simge="edit" onClick={() => { siparisDuzenleYaz(true); }}>Düzenlemeye aç</Dugme>}
          {yazar && asama === 5 && <Dugme tur="birincil" simge="cart" onClick={() => { siparisVerAc(r.id); }}>Siparişi ver</Dugme>}
          {duzenlenir && <Dugme simge="edit" onClick={() => { duzenleYaz(true); }}>Düzenle</Dugme>}
          {asama === 4 && <span className="sa-tt-not">{`Onayda: fiyat ve seçim kilitli.${bekliyor && !onaylayabilir() ? ' Onay, onay yetkisi olan kişide; Onaylar sayfasından verilir.' : ''}`}</span>}
        </div>
      )}
      {durdu && <Bant ton="uyari" baslik={`${durumEtiketi(r)}; teklif adımları durdu`} eylem={<Link className="sa-tl-bag" to={`/satin-alma/talepler?talep=${encodeURIComponent(r.id)}`}>Talebi aç</Link>}>
        Teklifler duruyor. Talep onaylanınca teklif, seçim ve sipariş adımları açılır.</Bant>}
      <EmirIptaliBandi emirler={(r.iptalEmirler ?? []).map((x) => x.emirNo)} siparisVerildi={r.status === 'ordered'} />
      {r.siparisIptalUyarisi && <p className="sa-tt-uyari" role="alert"><Rozet ton="uyari">Logo</Rozet> {r.siparisIptalUyarisi}</p>}
      {kilit && <KilitliSutunNotu ne="Fiyatlar" yetki={YETKI_ADI.satinAlmaFiyati} />}
      {firmalar.length === 0 && <p className="sa-tt-not sa-tt-bos-tablo">Henüz tedarikçi eklenmedi.{ekleDugmeleri(true)}</p>}
      {tabloVar && (onayVerir ? <KararOnayi r={r} firmalar={firmalar} ayrintilar={ayrintilar} />
        : <TeklifKarsilastirma r={r} rol={rol} firmalar={firmalar} menuEki={menuEki} ekle={ekleDugmeleri(false)} ayrintilar={ayrintilar} girilecek={yeniKayitsiz?.anahtar ?? null}
            tabloEki={girilir && !telefon ? [{ anahtar: 'kayitsiz', baslik: 'Kayıtsız tedarikçi teklifi gir', simge: 'user', sec: () => { kayitsizSoruYaz(''); } }] : []}
            girilecekPdf={okunanTeklif} proforma={(s) => (s.q || istegiVar(s.firmaId) ? <ProformaHucresi key={`${s.q?.id ?? s.firmaId}-${String(ekSurumu)}`} talepId={r.id} teklifId={s.q?.id ?? null} firmaId={s.firmaId} /> : '–')} />)}
      {!tabloVar && <section className="tk-ayrinti">{ayrintilar}</section>}
      <input ref={proformaKutusu} type="file" hidden accept="application/pdf,image/*" aria-label="Proforma dosyası" onChange={(e) => { proformaYukle(e.target.files?.[0]); }} />
      {siparisDuzenlenir && <SiparisDuzenlemePenceresi talepId={r.id} acik={siparisDuzenleAcik} kapat={() => { siparisDuzenleYaz(false); }} />}
      <OnayPenceresi acik={duzenleAcik} baslik="Kararı düzenle" onayMetni="Düzenle"
        onayla={() => { duzenleYaz(false); kararDuzenlemeyeAc(r); }} vazgec={() => { duzenleYaz(false); }}>
        <p>Karar değerlendirmeye döner; fiyat ve seçim değiştirilebilir. Yeniden onaya gönderilince önceki onay sayılmaz, sipariş yeni onayla verilir.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={kaldirilan !== undefined} baslik="Tedarikçiyi kaldır" onayMetni="Kaldır" tehlikeli
        onayla={() => { if (kaldirFirma) tedarikciyiKaldir(r.id, kaldirFirma); kaldirFirmaYaz(null); }} vazgec={() => { kaldirFirmaYaz(null); }}>
        <p>{`${kaldirilan?.ad ?? ''} tablodan çıkar; ${kaldirilan?.fiyatKalem === null ? 'eklenen proforması' : 'girilmiş teklifi de silinir, proforması varsa o'} da kalkar. Kısa süre "Geri al" ile geri getirilebilir.`}</p>
      </OnayPenceresi>
      <OnayPenceresi acik={silinen !== null} baslik="Teklifi sil" onayMetni="Sil" tehlikeli
        onayla={() => { if (silinen) eylemCalistir('del-quote', { qid: silinen.id }); silinenYaz(null); }} vazgec={() => { silinenYaz(null); }}>
        <p>{`${silinen?.ad ?? ''} için girilen bu teklif silinir; proforması varsa o da kalkar. Kısa süre "Geri al" ile geri getirilebilir.`}</p>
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
