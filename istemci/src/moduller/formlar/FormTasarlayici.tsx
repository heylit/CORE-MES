import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Oge, OgeTuru, SablonBilgisi, SablonIcerigi, SablonOzeti, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { ALAN_TIPLERI, BAGLI_KAYNAKLAR, GIZLILIK_DERECELERI, KAGIT_BOYLARI, SUTUN_TURLERI, kisiselBolumMu } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { kisaHucreler } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OnayPenceresi, Pencere, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { pdfDosyaAdi, pdfIndir } from '../../ortak/pdf/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { ImzaBlogu, OgeGovdesi, ogeSinifi } from './FormOnizleme.tsx';
import { Yaklasinca, cokHucreli } from './Izgara.tsx';
import { sablonPdf, type SablonKagidi } from './form-pdf.ts';
import { ortakDosyaGondericisi } from './ortak-kayit.ts';
import { RevizyonPenceresi } from './RevizyonPenceresi.tsx';
import { RolSecimi } from './RolSecimi.tsx';
import {
  ALAN_TIPI_ADI, GIZLILIK_ADI, KAYNAK_ADI, OGE_BILGISI, OGE_SIRASI, OLCUM_SUTUNLARI, SUTUN_TURU_ADI, bosOge, ogeNumaralari, siradakiRevNo, tarihMetni, yinelenenBasliklar,
} from './gorunum.ts';
import { useKategoriler, useSiradakiNo, useTasarim, useTasarimListesi, useTemelSablonlar } from './veri.ts';
import './formlar.css';

// Form stüdyosu: Formlar sayfasından ve Sistem Ayarları > Formlar > Şirket formları'ndan (4016). 4102 karar 1 A+C: ayarda açılışta bölümlere göre
// form galerisi; form açılınca stüdyo: solda öğeler, ortada gerçek kâğıt (taslakta TASLAK filigranı), sağda seçili öğe ve yayın.
// Taslak serbestçe kaydedilir; Yayınla yeni bir değişmez revizyon açar. PDF ön izleme kaydedilmemiş hâli de basar.

const DURUM_ADI = { taslak: 'Taslak', yayinda: 'Yayında', arsiv: 'Arşivde' } as const;
const satirlar = (m: string): string[] => m.split('\n').map((x) => x.trim()).filter((x) => x !== '');
const bugun = (): string => new Date().toISOString().slice(0, 10);
const yazmaIletisi = (h: unknown, yedek: string): string =>
  h instanceof ApiHatasi && h.durum === 409 && h.sunucuIletisi === null ? 'Şablon başka bir yerde değişti; sayfa yenilendi, yeniden deneyin.' : hataIletisi(h, yedek);

function OgeOzellikleri({ oge, yaz }: { oge: Oge; yaz: (o: Oge) => void }) {
  const ad = OGE_BILGISI[oge.tur].ad;
  return (
    <div className="tc-frm-yigin">
      <Girdi etiket="Başlık" aria-label={`${ad}: başlık`} required maxLength={120} value={oge.baslik} onChange={(e) => yaz({ ...oge, baslik: e.target.value })} />
      <Girdi etiket="İpucu" aria-label={`${ad}: ipucu`} maxLength={200} value={oge.ipucu ?? ''} onChange={(e) => yaz({ ...oge, ipucu: e.target.value === '' ? null : e.target.value })} />
      {oge.tur === 'alan' && (
        <>
          <Secim etiket="Tip" secenekler={ALAN_TIPLERI.map((t) => ({ deger: t, baslik: ALAN_TIPI_ADI[t] }))} value={oge.tip}
            onChange={(e) => yaz({ ...oge, tip: e.target.value as (typeof ALAN_TIPLERI)[number] })} />
          {(oge.tip === 'secim' || oge.tip === 'coklu') && (
            <CokSatir etiket="Seçenekler" ipucu="Her satıra bir seçenek." rows={4} defaultValue={oge.secenekler.join('\n')}
              onBlur={(e) => yaz({ ...oge, secenekler: satirlar(e.target.value) })} />
          )}
          {oge.tip === 'sayi' && <Girdi etiket="Birim" maxLength={12} value={oge.birim ?? ''} onChange={(e) => yaz({ ...oge, birim: e.target.value === '' ? null : e.target.value })} />}
          <IsaretKutusu etiket="Zorunlu" checked={oge.zorunlu} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />
          <IsaretKutusu etiket="Yarım genişlik (yanındaki yarım alanla aynı satır)" checked={oge.yarim === true} onChange={(e) => yaz({ ...oge, yarim: e.target.checked })} />
        </>
      )}
      {oge.tur === 'bagli-alan' && (
        <>
          <Secim etiket="Kaynak" secenekler={BAGLI_KAYNAKLAR.map((k) => ({ deger: k, baslik: KAYNAK_ADI[k] }))} value={oge.kaynak}
            onChange={(e) => yaz({ ...oge, kaynak: e.target.value as (typeof BAGLI_KAYNAKLAR)[number] })} />
          <IsaretKutusu etiket="Zorunlu" checked={oge.zorunlu} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />
          <IsaretKutusu etiket="Yarım genişlik (yanındaki yarım alanla aynı satır)" checked={oge.yarim === true} onChange={(e) => yaz({ ...oge, yarim: e.target.checked })} />
        </>
      )}
      {oge.tur === 'kontrol-maddeleri' && (
        <>
          <CokSatir etiket="Maddeler" ipucu="Her satıra bir madde. Uygun değil seçilirse açıklama zorunludur." rows={6} defaultValue={oge.maddeler.join('\n')}
            onBlur={(e) => yaz({ ...oge, maddeler: satirlar(e.target.value) })} />
          <IsaretKutusu etiket="UD (uygulanmaz) seçeneği olsun" checked={oge.udVar} onChange={(e) => yaz({ ...oge, udVar: e.target.checked })} />
        </>
      )}
      {oge.tur === 'puan-tablosu' && (
        <>
          <CokSatir etiket="Ölçütler" ipucu="Her satıra bir ölçüt; ağırlık noktalı virgülden sonra (örnek: ORN-Teslim süresi; 2)." rows={5}
            defaultValue={oge.olcutler.map((o) => `${o.ad}; ${String(o.agirlik)}`).join('\n')}
            onBlur={(e) => yaz({ ...oge, olcutler: satirlar(e.target.value).map((s) => {
              const [a, g] = s.split(';');
              const agirlik = Math.min(10, Math.max(1, Number.parseInt((g ?? '1').trim(), 10) || 1));
              return { ad: (a ?? '').trim(), agirlik };
            }) })} />
          <Secim etiket="Ölçek" secenekler={[3, 4, 5, 10].map((n) => ({ deger: String(n), baslik: `1-${String(n)}` }))} value={String(oge.olcek)}
            onChange={(e) => yaz({ ...oge, olcek: Number(e.target.value) })} />
          <Girdi etiket="Eşik" inputMode="decimal" ipucu="Ağırlıklı ortalama bu değerin altındaysa formda uyarı çıkar; boş bırakılabilir."
            value={oge.esik === null ? '' : String(oge.esik)} onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); yaz({ ...oge, esik: e.target.value === '' || Number.isNaN(n) ? null : n }); }} />
        </>
      )}
      {oge.tur === 'tablo' && (
        <fieldset className="tc-frm-kume">
          <legend>Sütunlar</legend>
          {oge.sutunlar.map((s, i) => (
            <div key={`${String(i)}-${s.tur}`} className="tc-frm-sutun">
              <Girdi etiket={`Sütun ${String(i + 1)}`} maxLength={80} value={s.ad}
                onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, ad: e.target.value } : x)) })} />
              <Secim etiket="Tür" aria-label={`Sütun ${String(i + 1)}: tür`} secenekler={SUTUN_TURLERI.map((t) => ({ deger: t, baslik: SUTUN_TURU_ADI[t] }))} value={s.tur}
                onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, tur: e.target.value as (typeof SUTUN_TURLERI)[number] } : x)) })} />
              <Dugme simge="trash" aria-label={`Sütun ${String(i + 1)} sil`} disabled={oge.sutunlar.length === 1}
                onClick={() => yaz({ ...oge, sutunlar: oge.sutunlar.filter((_, j) => j !== i), ...(oge.sabitSatirlar && { sabitSatirlar: oge.sabitSatirlar.map((x) => x.filter((_, j) => j !== i)) }) })} />
            </div>
          ))}
          <span className="tc-frm-satir">
            <Dugme simge="plus" disabled={oge.sutunlar.length >= 20} onClick={() => yaz({ ...oge, sutunlar: [...oge.sutunlar, { ad: 'Yeni sütun', tur: 'metin' }], ...(oge.sabitSatirlar && { sabitSatirlar: oge.sabitSatirlar.map((x) => [...x, '']) }) })}>Sütun ekle</Dugme>
            <Dugme simge="ruler" disabled={(oge.sabitSatirlar?.length ?? 0) > 0} onClick={() => yaz({ ...oge, sutunlar: OLCUM_SUTUNLARI.map((s) => ({ ...s })) })}>Ölçüm tablosu yap</Dugme>
          </span>
          <p className="tc-frm-soluk">Ölçüm tablosunda nominal, ölçülen ve tolerans sütunu varsa sonuç kendiliğinden hesaplanır; tolerans dışı değer RED olur.</p>
        </fieldset>
      )}
      {oge.tur === 'izgara' && <p className="tc-frm-soluk">{`${String(oge.satir)} satır, ${String(oge.sutun)} sütun. Hücreler hazır formdan gelir ve burada değiştirilmez.`}</p>}
      {oge.tur === 'sabit-metin' && <CokSatir etiket="Metin" rows={6} maxLength={4000} value={oge.metin} onChange={(e) => yaz({ ...oge, metin: e.target.value })} />}
      {oge.tur === 'imza-kutulari' && (
        <CokSatir etiket="İmzalar" ipucu="Her satıra bir rol (en çok 6), örnek: Hazırlayan." rows={4} defaultValue={oge.roller.join('\n')}
          onBlur={(e) => { const r = satirlar(e.target.value).slice(0, 6); if (r.length > 0) yaz({ ...oge, roller: r }); }} />
      )}
      {oge.tur === 'ek' && (
        <Secim etiket="En çok dosya" secenekler={Array.from({ length: 10 }, (_, i) => ({ deger: String(i + 1), baslik: String(i + 1) }))} value={String(oge.enCok)}
          onChange={(e) => yaz({ ...oge, enCok: Number(e.target.value) })} />
      )}
    </div>
  );
}

// Boş kâğıdın PDF'i pencerede gösterilir; İndir aynı baytları dosyaya yazar. Pencere kapanınca adres bırakılır.
function PdfOnizleme({ kagit, kapat }: { kagit: SablonKagidi; kapat: () => void }) {
  const logo = useKurumLogosu();
  const logoAdresi = logo.data?.logo ?? null;
  const [pdf, pdfYaz] = useState<{ veri: Uint8Array; adres: string } | null>(null);
  const [hata, hataYaz] = useState(false);
  useEffect(() => {
    let iptal = false;
    let adres: string | null = null;
    sablonPdf(kagit, logoAdresi).then((veri) => {
      if (iptal) return;
      adres = URL.createObjectURL(new Blob([veri as BlobPart], { type: 'application/pdf' }));
      pdfYaz({ veri, adres });
    }, () => { if (!iptal) hataYaz(true); });
    return () => { iptal = true; if (adres !== null) URL.revokeObjectURL(adres); };
  }, [kagit, logoAdresi]);
  return (
    <Pencere acik kapat={kapat} tur="tam" baslik={`PDF ön izleme · ${kagit.kod}`}
      alt={<Dugme tur="birincil" simge="download" disabled={pdf === null} onClick={() => { if (pdf) pdfIndir(pdf.veri, pdfDosyaAdi(`${kagit.kod} ${kagit.ad}`)); }}>İndir</Dugme>}>
      {hata
        ? <DurumKutusu durum="hata" mesaj="PDF hazırlanamadı." />
        : pdf === null
          ? <DurumKutusu durum="yukleniyor" mesaj="PDF hazırlanıyor" />
          : <iframe className="tc-frm-pdf" title="PDF ön izleme" src={pdf.adres} />}
    </Pencere>
  );
}

function Tasarlayici({ veri, geri, geriAdi, turet }: { veri: SablonTasarimCevabi; geri: () => void; geriAdi: string; turet: (bolum: number) => void }) {
  const yonetir = useYetki().var('formlar.ayar-yaz');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [bilgi, bilgiYaz] = useState<SablonBilgisi>(veri.bilgi);
  const [icerik, icerikYaz] = useState<SablonIcerigi>(veri.icerik);
  const [secili, seciliYaz] = useState<string | null>(veri.icerik.ogeler[0]?.anahtar ?? null);
  const [rev, revYaz] = useState(() => {
    // Hazır alınan formun ilk yayımı kâğıttaki revizyondur.
    const asil = veri.revizyonlar.length === 0 ? veri.asil : null;
    return { revNo: asil?.asilRevNo ?? siradakiRevNo(veri.revizyonlar), revTarihi: asil?.asilRevTarihi ?? bugun(), ozet: '' };
  });
  const [acikRev, acikRevYaz] = useState<number | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [pdfAcik, pdfAcikYaz] = useState(false);
  const [arsivSor, arsivSorYaz] = useState(false);
  // Kaydedilmemiş değişiklik varken stüdyodan çıkış (galeri ya da türetme) önce sorulur.
  const [cikis, cikisYaz] = useState<(() => void) | null>(null);
  const cik = (hedef: () => void) => { if (degisti) cikisYaz(() => hedef); else hedef(); };
  const bolumler = useKategoriler();
  const degisti = JSON.stringify({ bilgi, icerik }) !== JSON.stringify({ bilgi: veri.bilgi, icerik: veri.icerik });
  useAyrilmaUyarisi('Form şablonu taslağı', degisti);
  const sonuc = (c: SablonTasarimCevabi, ileti: string) => {
    istemci.setQueryData(anahtarlar.tasarim(c.id), c);
    void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
    void istemci.invalidateQueries({ queryKey: anahtarlar.sablonlar });
    hataYaz(null);
    bildir('tamam', ileti);
  };
  const hatada = (h: unknown, yedek: string) => {
    hataYaz(yazmaIletisi(h, yedek));
    if (h instanceof ApiHatasi && h.durum === 409) void istemci.invalidateQueries({ queryKey: anahtarlar.tasarim(veri.id) });
  };
  const kaydet = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/kaydet`, { bilgi, icerik: kisaHucreler(icerik), surum: veri.surum }),
    onSuccess: (c) => sonuc(c, 'Taslak kaydedildi.'),
    onError: (h) => hatada(h, 'Taslak kaydedilemedi.'),
  });
  const yayinla = useMutation({
    mutationFn: async () => {
      const c = degisti ? await api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/kaydet`, { bilgi, icerik: kisaHucreler(icerik), surum: veri.surum }) : veri;
      return api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/yayinla`, { ...rev, surum: c.surum });
    },
    // Yayın sürümü artırır; stüdyo yeni sürümle yeniden kurulur ve sıradaki rev no yeni revizyon listesinden önerilir.
    onSuccess: (c) => { sonuc(c, `Rev ${c.revizyonlar[0]?.revNo ?? ''} yayınlandı.`); ortakKaydet(c); },
    onError: (h) => hatada(h, 'Şablon yayınlanamadı.'),
  });
  // 4102-5: yayınlanan revizyonun PDF'i Ortak Dosyalar > Form şablonları > <bölüm> klasörüne gider. Stüdyo yayından sonra
  // yeniden kurulduğu için iş bileşen durumuna değil bildirime bağlıdır; hata yayını geri almaz, "Yeniden dene" ile tekrarlanır.
  const kurumLogosu = useKurumLogosu();
  const ortakKaydet = (c: SablonTasarimCevabi) => {
    const revId = c.revizyonlar[0]?.id;
    if (revId === undefined || !yonetir) return;
    const bolumAdi = bolumler.data?.kategoriler.find((k) => k.id === c.bilgi.kategoriId)?.ad ?? null;
    const gonder = ortakDosyaGondericisi(c.id, revId, (r) => sablonPdf(
      { ad: r.ad, kod: r.kod, yon: r.yon, revNo: r.revNo, revTarihi: r.revTarihi, bolum: bolumAdi, taslak: false, icerik: r.icerik }, kurumLogosu.data?.logo ?? null,
    ));
    const dene = () => {
      gonder().then(
        () => { bildir('tamam', `PDF Ortak Dosyalar'da Form şablonları${bolumAdi === null ? '' : ` / ${bolumAdi}`} klasörüne eklendi.`); },
        (h: unknown) => {
          const ileti = hataIletisi(h, "PDF Ortak Dosyalar'a eklenemedi.");
          // Sunucunun reddi (yetki, bölümsüz form) tekrarla düzelmez; yalnız ağ ya da sunucu hatası yeniden denenir.
          if (h instanceof ApiHatasi && h.durum < 500) bildir('hata', ileti);
          else bildir('hata', ileti, { eylem: { etiket: 'Yeniden dene', yap: dene } });
        },
      );
    };
    dene();
  };
  const arsivle = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/arsivle`, { surum: veri.surum }),
    onSuccess: (c) => sonuc(c, 'Şablon arşive alındı.'),
    onError: (h) => hatada(h, 'Şablon arşive alınamadı.'),
  });

  const ogeler = icerik.ogeler;
  const ogeYaz = (o: Oge) => icerikYaz({ ...icerik, ogeler: ogeler.map((x) => (x.anahtar === o.anahtar ? o : x)) });
  const ekle = (tur: OgeTuru) => { const o = bosOge(tur); icerikYaz({ ...icerik, ogeler: [...ogeler, o] }); secVeGoster(o.anahtar); };
  const tasi = (i: number, yon: -1 | 1) => {
    const liste = [...ogeler];
    const a = liste[i];
    const b = liste[i + yon];
    if (a === undefined || b === undefined) return;
    liste[i] = b;
    liste[i + yon] = a;
    icerikYaz({ ...icerik, ogeler: liste });
  };
  const sec = ogeler.find((o) => o.anahtar === secili) ?? null;
  const numaralar = ogeNumaralari(ogeler);
  const yinelenen = yinelenenBasliklar(ogeler);
  const parca = cokHucreli(ogeler);
  // Dar ekranda özellikler formun altında kalır; seçilen öğenin ayarı görünmeden seçim yapılmış sayılmaz.
  const ozellikKarti = useRef<HTMLDivElement>(null);
  const secimYapildi = useRef(false);
  useEffect(() => {
    if (!secimYapildi.current) return;
    secimYapildi.current = false;
    ozellikKarti.current?.scrollIntoView?.({ block: 'nearest' });
  }, [secili]);
  const secVeGoster = (anahtar: string) => { secimYapildi.current = true; seciliYaz(anahtar); };
  const sonRev = veri.revizyonlar[0] ?? null;
  const bekliyor = kaydet.isPending || yayinla.isPending || arsivle.isPending;
  const bolum = bolumler.data?.kategoriler.find((k) => k.id === bilgi.kategoriId) ?? null;
  const kisiselBolum = kisiselBolumMu(bolum?.kod ?? '');
  const kagit = useMemo<SablonKagidi>(() => ({
    ad: bilgi.ad, kod: bilgi.kod, yon: bilgi.yon, revNo: sonRev?.revNo ?? null, revTarihi: sonRev?.revTarihi ?? null,
    bolum: bolum?.ad ?? null, taslak: veri.durum === 'taslak', icerik,
  }), [bilgi.ad, bilgi.kod, bilgi.yon, sonRev, bolum, veri.durum, icerik]);

  return (
    <div className="tc-frm-tasarim-kap">
    <div className="tc-frm-studyo-ust">
      <Dugme simge="back" onClick={() => cik(geri)}>{geriAdi}</Dugme>
      <span className="tc-frm-studyo-ad"><strong>{bilgi.kod}</strong> {bilgi.ad}</span>
      <span className={`tc-frm-durum tc-frm-durum-${veri.durum}`}>{DURUM_ADI[veri.durum]}</span>
      <Dugme simge="eye" onClick={() => pdfAcikYaz(true)}>PDF ön izleme</Dugme>
      {veri.revizyonlar.length > 0 && <Dugme simge="layers" onClick={() => cik(() => turet(veri.bilgi.kategoriId))}>Bundan türet</Dugme>}
    </div>
    {pdfAcik && <PdfOnizleme kagit={kagit} kapat={() => pdfAcikYaz(false)} />}
    {acikRev !== null && <RevizyonPenceresi veri={veri} revId={acikRev} taslak={icerik} bolum={bolum?.ad ?? null} kapat={() => acikRevYaz(null)} />}
    <OnayPenceresi acik={cikis !== null} baslik="Kaydedilmemiş değişiklikler var" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => cikis?.()} vazgec={() => cikisYaz(null)}>
      <p>Stüdyodan çıkarsanız taslağa kaydedilmemiş değişiklikler silinir.</p>
    </OnayPenceresi>
    <OnayPenceresi acik={arsivSor} baslik="Form arşive alınsın mı" onayMetni="Arşive al" yukleniyor={arsivle.isPending} onayla={() => { arsivSorYaz(false); arsivle.mutate(); }} vazgec={() => arsivSorYaz(false)}>
      <p>Arşivdeki form artık doldurulmaz; yeniden açmak için yeni revizyon yayımlanır. Doldurulmuş formlar okunmaya devam eder.</p>
    </OnayPenceresi>
    <div className="tc-frm-tasarim">
      <section className="tc-frm-palet" aria-label="Öğe ekle">
        <h3 className="tc-frm-alt-baslik">Öğe ekle</h3>
        {OGE_SIRASI.map((t) => (
          <button key={t} type="button" className="tc-frm-palet-oge" onClick={() => ekle(t)}>
            <Simge ad={OGE_BILGISI[t].simge} boyut="k" />
            <span><strong>{OGE_BILGISI[t].ad}</strong><small>{OGE_BILGISI[t].ipucu}</small></span>
          </button>
        ))}
      </section>

      <section className={`tc-frm-tuval tc-frm-kagit-${bilgi.yon}`} aria-label="Form">
        {veri.durum === 'taslak' && <span className="tc-frm-kagit-taslak" aria-hidden="true">TASLAK</span>}
        <FormBasligi ad={bilgi.ad} kod={bilgi.kod} revNo={sonRev?.revNo ?? null} revTarihi={sonRev?.revTarihi ?? null} gizlilik={icerik.gizlilik} bolum={bolum?.ad ?? null} />
        {ogeler.length === 0 && <p className="tc-frm-soluk">Şablonda henüz öğe yok. Öğe ekle düğmeleriyle ekleyin.</p>}
        <ol className="tc-frm-ogeler">
          {ogeler.map((o, i) => {
            const no = numaralar[i] ?? null;
            return (
              // Kâğıttaki öğenin her yeri seçer; klavye ve ekran okuyucu için seçim düğmesi başlıktadır.
              <li key={o.anahtar} className={`${ogeSinifi(o, 'tc-frm-tuval-oge')}${o.anahtar === secili ? ' tc-frm-secili' : ''}`} onClick={() => secVeGoster(o.anahtar)}>
                <div className="tc-frm-tuval-bas">
                  <button type="button" className="tc-frm-tuval-sec" aria-pressed={o.anahtar === secili} aria-label={`${o.baslik} (${OGE_BILGISI[o.tur].ad})`}
                    onClick={(e) => { e.stopPropagation(); secVeGoster(o.anahtar); }}>
                    {no !== null && <span className="tc-frm-no" aria-hidden="true">{no}</span>}
                    <strong className={yinelenen[i] === true ? 'tc-frm-soluk' : undefined}>{o.baslik}</strong>
                    {(o.tur === 'alan' || o.tur === 'bagli-alan') && o.zorunlu && <span className="tc-frm-zorunlu" aria-hidden="true"> *</span>}
                  </button>
                  <span className="tc-frm-satir">
                    <Dugme simge="up" aria-label={`${o.baslik} yukarı`} disabled={i === 0} onClick={(e) => { e.stopPropagation(); tasi(i, -1); }} />
                    <Dugme simge="down" aria-label={`${o.baslik} aşağı`} disabled={i === ogeler.length - 1} onClick={(e) => { e.stopPropagation(); tasi(i, 1); }} />
                    <Dugme simge="trash" aria-label={`${o.baslik} sil`} onClick={(e) => { e.stopPropagation(); icerikYaz({ ...icerik, ogeler: ogeler.filter((x) => x.anahtar !== o.anahtar) }); if (secili === o.anahtar) seciliYaz(null); }} />
                  </span>
                </div>
                {o.ipucu && <p className="tc-frm-soluk">{o.ipucu}</p>}
                {parca && o.tur === 'izgara' ? <Yaklasinca satir={o.satir}><OgeGovdesi oge={o} /></Yaklasinca> : <OgeGovdesi oge={o} />}
              </li>
            );
          })}
        </ol>
        <ImzaBlogu />
      </section>

      <section className="tc-frm-ozellik" aria-label="Özellikler">
        {sec !== null && (
          <div ref={ozellikKarti} className="tc-frm-ozellik-sec">
            <Kart baslik={`Seçili öğe: ${OGE_BILGISI[sec.tur].ad}`}>
              <OgeOzellikleri key={sec.anahtar} oge={sec} yaz={ogeYaz} />
            </Kart>
          </div>
        )}
        <Kart baslik="Yayın" baslikEki={<span className={`tc-frm-durum tc-frm-durum-${veri.durum}`}>{DURUM_ADI[veri.durum]}</span>}>
          <div className="tc-frm-yigin">
            {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
            <span className="tc-frm-satir">
              <Dugme simge="check" disabled={!degisti || bekliyor} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>Taslağı kaydet</Dugme>
              <Dugme disabled={!degisti || bekliyor} onClick={() => { bilgiYaz(veri.bilgi); icerikYaz(veri.icerik); hataYaz(null); }}>Değişiklikleri geri al</Dugme>
            </span>
            <div className="tc-frm-rev">
              <Girdi etiket="Yeni rev no" required maxLength={10} value={rev.revNo} onChange={(e) => revYaz({ ...rev, revNo: e.target.value })} />
              <Girdi etiket="Rev tarihi" type="date" required value={rev.revTarihi} onChange={(e) => revYaz({ ...rev, revTarihi: e.target.value })} />
            </div>
            <CokSatir etiket="Değişiklik özeti" required rows={2} maxLength={500} ipucu="Bu revizyonda ne değişti; revizyon geçmişinde görünür."
              value={rev.ozet} onChange={(e) => revYaz({ ...rev, ozet: e.target.value })} />
            <span className="tc-frm-satir">
              <Dugme tur="birincil" simge="upload" disabled={rev.revNo.trim() === '' || rev.revTarihi === '' || rev.ozet.trim() === '' || bekliyor} yukleniyor={yayinla.isPending} onClick={() => yayinla.mutate()}>Yayınla</Dugme>
              {veri.durum === 'yayinda' && <Dugme simge="box" disabled={bekliyor} yukleniyor={arsivle.isPending} onClick={() => arsivSorYaz(true)}>Arşive al</Dugme>}
            </span>
            <p className="tc-frm-soluk">Yayınlanan revizyon değişmez; doldurulmuş formlar kendi revizyonlarıyla kalır.</p>
            {veri.revizyonlar.length > 0 && (
              <ul className="tc-frm-revler" aria-label="Revizyonlar">
                {veri.revizyonlar.map((r) => (
                  <li key={r.id}>
                    <span>{`Rev ${r.revNo} · ${tarihMetni(r.revTarihi)} · ${r.yayinlayan ?? '—'}`}{r.ozet !== null && <small>{r.ozet}</small>}</span>
                    <Dugme simge="eye" aria-label={`Rev ${r.revNo} aç`} onClick={() => acikRevYaz(r.id)}>Aç</Dugme>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Kart>
        <Kart baslik="Şablon">
          <div className="tc-frm-yigin">
            {veri.kaynak && (
              <p className="tc-frm-soluk tc-frm-kaynak">
                {veri.kaynak.tur === 'temel' ? `Başlangıç: temel şablon ${veri.kaynak.ad}` : `Türetildiği: ${veri.kaynak.kod} ${veri.kaynak.ad} · Rev ${veri.kaynak.revNo}`}
              </p>
            )}
            <Girdi etiket="Doküman no" required maxLength={40} value={bilgi.kod} onChange={(e) => bilgiYaz({ ...bilgi, kod: e.target.value })} />
            <Girdi etiket="Form adı" required maxLength={120} value={bilgi.ad} onChange={(e) => bilgiYaz({ ...bilgi, ad: e.target.value })} />
            <BolumSecimi deger={bilgi.kategoriId} yaz={(kategoriId) => bilgiYaz({ ...bilgi, kategoriId })} />
            <Secim etiket="Sayfa" value={`${icerik.kagit ?? 'A4'} ${bilgi.yon}`}
              secenekler={KAGIT_BOYLARI.flatMap((k) => (['dikey', 'yatay'] as const).map((y) => ({ deger: `${k} ${y}`, baslik: `${k} ${y}` })))}
              onChange={(e) => {
                const [kagitBoyu, yon] = e.target.value.split(' ');
                bilgiYaz({ ...bilgi, yon: yon === 'yatay' ? 'yatay' : 'dikey' });
                const { kagit: _, ...kalan } = icerik;
                icerikYaz(kagitBoyu === 'A3' ? { ...kalan, kagit: 'A3' } : kalan);
              }} />
            <Secim etiket="Gizlilik derecesi" value={icerik.gizlilik ?? ''} bosSecenek="Başlıkta yazmasın"
              secenekler={GIZLILIK_DERECELERI.map((g) => ({ deger: g, baslik: GIZLILIK_ADI[g] }))}
              onChange={(e) => { const g = GIZLILIK_DERECELERI.find((x) => x === e.target.value) ?? null; icerikYaz({ ...icerik, gizlilik: g }); }} />
            <IsaretKutusu etiket="Kişisel bilgi içerir (onaylayan seçilmeden yayımlanmaz)" checked={bilgi.kisisel === true || kisiselBolum} disabled={kisiselBolum || (veri.bilgi.kisisel === true && !yonetir)}
              onChange={(e) => bilgiYaz({ ...bilgi, kisisel: e.target.checked })} />
            {veri.revizyonlar.length > 0 && !yonetir && <p className="tc-frm-soluk">Form yayımlandığı için “Kim onaylar” ve “Kim görür” yalnız daraltılır; genişletmeyi yönetici yapar.</p>}
            <RolSecimi etiket="Kim doldurur" secili={bilgi.dolduranRoller} yaz={(r) => bilgiYaz({ ...bilgi, dolduranRoller: r })} />
            <RolSecimi etiket="Kim onaylar" secili={bilgi.onaylayanRoller} yaz={(r) => bilgiYaz({ ...bilgi, onaylayanRoller: r })} />
            <RolSecimi etiket="Kim görür" secili={bilgi.gorenRoller} yaz={(r) => bilgiYaz({ ...bilgi, gorenRoller: r })}
              aciklama={`Doldurulan formu dolduran, onaylayabilen ve yönetici her zaman görür.${bilgi.onaylayanRoller.length === 0 ? ' Onaylayan seçilmediği için onay yetkisi olan bütün roller görür.' : ''} Başkaları için seçin; seçim daha önce doldurulmuş formları da açar.`}
              herkes={{ secili: bilgi.herkesGorur, yaz: (h) => bilgiYaz({ ...bilgi, herkesGorur: h }) }} />
          </div>
        </Kart>
      </section>
    </div>
    </div>
  );
}

// 4102: bölümler yönetilen listedir; seçenekte kod ve ad birlikte görünür.
function BolumSecimi({ deger, yaz }: { deger: number | null; yaz: (id: number) => void }) {
  const q = useKategoriler();
  const liste = q.data?.kategoriler ?? [];
  return (
    <Secim etiket="Bölüm" required value={deger === null ? '' : String(deger)} bosSecenek={deger === null ? 'Bölüm seçin' : undefined}
      onChange={(e) => { if (e.target.value !== '') yaz(Number(e.target.value)); }}
      ipucu={q.isSuccess && liste.length === 0 ? 'Bölüm yok; yönetici Sistem Ayarları > Formlar > Form bölümleri ekranında ekler.' : undefined}
      secenekler={liste.map((k) => ({ deger: String(k.id), baslik: `${k.kod} · ${k.ad}` }))} />
  );
}

// 4102: doküman no boş bırakılırsa sunucu bölümün sıradaki numarasını verir; yeni form taslak açılır.
// 4102-4: başlangıç değeri "" (boş form), "temel:<anahtar>" ya da "sablon:<id>" (son yayınlanmış revizyondan türetme).
const kaynakOku = (d: string): { tur: 'temel'; anahtar: string } | { tur: 'sablon'; sablonId: number } | null => {
  if (d.startsWith('temel:')) return { tur: 'temel', anahtar: d.slice(6) };
  if (d.startsWith('sablon:')) return { tur: 'sablon', sablonId: Number(d.slice(7)) };
  return null;
};

function YeniSablon({ bolum, kaynak, sablonlar, acildi }: { bolum: number | null; kaynak: string; sablonlar: readonly SablonOzeti[]; acildi: (id: number) => void }) {
  const istemci = useQueryClient();
  const temel = useTemelSablonlar();
  const [bilgi, bilgiYaz] = useState<{ kod: string; ad: string; kategoriId: number | null }>({ kod: '', ad: '', kategoriId: bolum });
  const [baslangic, baslangicYaz] = useState(kaynak);
  const siradaki = useSiradakiNo(bilgi.kategoriId);
  const ekle = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>('/formlar/tasarim/ekle', {
      bilgi: { ...bilgi, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] }, kaynak: kaynakOku(baslangic),
    }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => {
      istemci.setQueryData(anahtarlar.tasarim(c.id), c);
      void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
      void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriler });
      void istemci.invalidateQueries({ queryKey: ['formlar', 'siradaki-no'] });
      acildi(c.id);
    },
  });
  const dolu = bilgi.ad.trim() !== '' && bilgi.kategoriId !== null;
  // Seçenek metni kısa kalır (dar ekranda kapalı seçim kırpılmasın); ailenin açıklaması seçimin altında yazar.
  const secilenKaynak = kaynakOku(baslangic);
  const baslangicIpucu = secilenKaynak === null ? 'Boş kâğıtla başlar.'
    : secilenKaynak.tur === 'temel' ? (temel.data?.sablonlar.find((t) => t.anahtar === secilenKaynak.anahtar)?.aciklama ?? '')
      : 'Son yayınlanmış revizyon yeni numarayla kopyalanır.';
  return (
    <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); if (dolu) ekle.mutate(); }}>
      <BolumSecimi deger={bilgi.kategoriId} yaz={(kategoriId) => bilgiYaz({ ...bilgi, kategoriId })} />
      <Secim etiket="Başlangıç" value={baslangic} onChange={(e) => baslangicYaz(e.target.value)} ipucu={baslangicIpucu} secenekler={[
        { deger: '', baslik: 'Boş form' },
        ...(temel.data?.sablonlar ?? []).map((t) => ({ deger: `temel:${t.anahtar}`, baslik: `Temel: ${t.ad}` })),
        ...sablonlar.filter((s) => s.revNo !== null).map((s) => ({ deger: `sablon:${String(s.id)}`, baslik: `Türet: ${s.kod} ${s.ad} · Rev ${s.revNo ?? ''}` })),
      ]} />
      <Girdi etiket="Form adı" required maxLength={120} value={bilgi.ad} onChange={(e) => bilgiYaz({ ...bilgi, ad: e.target.value })} />
      <Girdi etiket="Doküman no" maxLength={40} value={bilgi.kod} placeholder={siradaki.data?.numara ?? ''}
        ipucu={siradaki.data ? `Boş bırakılırsa ${siradaki.data.numara} verilir.` : 'Boş bırakılırsa bölümün sıradaki numarası verilir.'}
        onChange={(e) => bilgiYaz({ ...bilgi, kod: e.target.value })} />
      <div className="tc-frm-yeni-dugme"><Dugme tur="birincil" type="submit" simge="plus" disabled={!dolu} yukleniyor={ekle.isPending}>Taslak aç</Dugme></div>
      {ekle.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(ekle.error, 'Şablon açılamadı.')}</p>}
    </form>
  );
}

// Galeri kartındaki küçük kâğıt yalnız süsdür: başlık şeridi ve satır çizgileri; formun kendisi stüdyoda açılır.
function MiniKagit({ yon }: { yon: 'dikey' | 'yatay' }) {
  return (
    <span className={`tc-frm-mini tc-frm-mini-${yon}`} aria-hidden="true">
      <span className="tc-frm-mini-bas" />
      <span className="tc-frm-mini-satir" />
      <span className="tc-frm-mini-satir" />
      <span className="tc-frm-mini-tablo" />
      <span className="tc-frm-mini-satir" />
    </span>
  );
}

const kucuk = (m: string): string => m.toLocaleLowerCase('tr');

function FormGalerisi({ sablonlar, ac, yeni }: { sablonlar: readonly SablonOzeti[]; ac: (id: number) => void; yeni: (bolum: number | null) => void }) {
  const bolumler = useKategoriler();
  const [bolum, bolumYaz] = useState<number | null>(null);
  const [arama, aramaYaz] = useState('');
  const liste = bolumler.data?.kategoriler ?? [];
  const sayi = (id: number) => sablonlar.filter((s) => s.kategoriId === id).length;
  const aranan = kucuk(arama.trim());
  const gorunen = sablonlar
    .filter((s) => bolum === null || s.kategoriId === bolum)
    .filter((s) => aranan === '' || kucuk(s.kod).includes(aranan) || kucuk(s.ad).includes(aranan))
    .toSorted((a, b) => a.kod.localeCompare(b.kod, 'tr'));
  return (
    <div className="tc-frm-galeri">
      <nav className="tc-frm-galeri-nav" aria-label="Bölümler">
        <button type="button" className="tc-frm-galeri-bolum" aria-pressed={bolum === null} onClick={() => bolumYaz(null)}>
          <span>Tümü</span><small>{sablonlar.length}</small>
        </button>
        {liste.map((k) => (
          <button key={k.id} type="button" className="tc-frm-galeri-bolum" aria-pressed={bolum === k.id} onClick={() => bolumYaz(k.id)}>
            <span><strong>{k.kod}</strong> {k.ad}</span><small>{sayi(k.id)}</small>
          </button>
        ))}
      </nav>
      <div className="tc-frm-yigin">
        <div className="tc-frm-galeri-arac">
          <Girdi etiket="Ara" type="search" placeholder="Doküman no ya da form adı" value={arama} onChange={(e) => aramaYaz(e.target.value)} />
          <div className="tc-frm-yeni-dugme"><Dugme tur="birincil" simge="plus" onClick={() => yeni(bolum)}>Yeni form</Dugme></div>
        </div>
        {gorunen.length === 0
          ? <p className="tc-frm-soluk">{sablonlar.length === 0 ? 'Henüz form yok. Yeni form ile ilk taslağı açın.' : 'Bu seçimde form yok.'}</p>
          : (
            <ul className="tc-frm-galeri-izgara" aria-label="Formlar">
              {gorunen.map((s) => (
                <li key={s.id}>
                  <button type="button" className="tc-frm-galeri-kart" onClick={() => ac(s.id)}>
                    <MiniKagit yon={s.yon} />
                    <span className="tc-frm-galeri-kod">{s.kod}</span>
                    <strong className="tc-frm-galeri-ad">{s.ad}</strong>
                    <span className="tc-frm-galeri-alt">
                      <span>{s.revNo === null ? 'Rev yok' : `Rev ${s.revNo} · ${tarihMetni(s.revTarihi)}`}</span>
                      <span className={`tc-frm-durum tc-frm-durum-${s.durum}`}>{DURUM_ADI[s.durum]}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}

export type Gorunum = { tur: 'galeri' } | { tur: 'studyo'; id: number } | { tur: 'yeni'; bolum: number | null; kaynak: string };

// ilk ve cikis Formlar sayfasından verilir: stüdyo doğrudan açılır, çıkınca kütüphaneye dönülür.
export function FormTasarlayici({ ilk = { tur: 'galeri' }, cikis }: { ilk?: Gorunum; cikis?: () => void }) {
  const liste = useTasarimListesi();
  const [gorunum, gorunumYaz] = useState<Gorunum>(ilk);
  const tasarim = useTasarim(gorunum.tur === 'studyo' ? gorunum.id : null);
  const galeri = cikis ?? (() => gorunumYaz({ tur: 'galeri' }));
  const geriAdi = cikis === undefined ? 'Galeri' : 'Formlar';
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Form şablonları alınamadı')} yenile={() => { void liste.refetch(); }} />;
  if (liste.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form şablonları yükleniyor" />;
  if (gorunum.tur === 'yeni') {
    return (
      <div className="tc-frm-yigin">
        <div className="tc-frm-studyo-ust"><Dugme simge="back" onClick={galeri}>{geriAdi}</Dugme></div>
        <Kart baslik="Yeni form"><YeniSablon bolum={gorunum.bolum} kaynak={gorunum.kaynak} sablonlar={liste.data.sablonlar} acildi={(id) => gorunumYaz({ tur: 'studyo', id })} /></Kart>
      </div>
    );
  }
  if (gorunum.tur === 'galeri') {
    return <FormGalerisi sablonlar={liste.data.sablonlar} ac={(id) => gorunumYaz({ tur: 'studyo', id })} yeni={(bolum) => gorunumYaz({ tur: 'yeni', bolum, kaynak: '' })} />;
  }
  if (tasarim.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(tasarim.error, 'Şablon alınamadı')} yenile={() => { void tasarim.refetch(); }} />;
  if (tasarim.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Şablon yükleniyor" />;
  return <Tasarlayici key={`${String(tasarim.data.id)}-${String(tasarim.data.surum)}`} veri={tasarim.data} geri={galeri} geriAdi={geriAdi}
    turet={(bolum) => gorunumYaz({ tur: 'yeni', bolum, kaynak: `sablon:${String(tasarim.data.id)}` })} />;
}
