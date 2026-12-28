import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Dugme, DurumKutusu, Pencere } from '../../../ortak/arayuz/index.ts';
import { kaydet } from '../../../ortak/veri/dosya-aktarimi.ts';
import type { SatinAlmaBelgesiKagidiCevabi, TeklifFormuTaslagi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { api } from '../../../ortak/veri/api.ts';
import { belgeKagidiYolu, belgePdfAl, belgeyiOrtakDosyayaKaydet, type BelgePdfKaynagi, type HazirBelge } from '../merkez/belge-pdf.ts';
import { printDoc } from '../merkez/docs.ts';
import { kagidiOlcekle } from '../merkez/istek-formu.ts';
import { SURE, cagri } from '../talep/ortak.ts';
import { SartnameSecimi } from './BelgeEpostasiPenceresi.tsx';
import { Kagit } from './Kagit.tsx';
import { TeklifFormuPaneli, type PanelFormu } from './TeklifFormuPaneli.tsx';
import { teklifFormuKilitli } from './TeklifFormuDuzenle.tsx';
import './belge.css';

// 4418 D5/D6: belge (Teklif Talep Formu, Sipariş Emri) ön izleme penceresi. html çağıranın kaçışlı belgesidir; null pencereyi kapalı
// tutar. 4441 madde 2: belge sunucu PDF'ini de taşıyorsa (HazirBelge.pdf) "Yazdır / PDF" e-postaya eklenen PDF'i indirir; taşımıyorsa
// ekrandaki kâğıt tarayıcının yazdır / PDF olarak kaydet yoluyla basılır.
// ust: alt çubukta düğmelerden önce duran seçim (ör. Teklifler'de tedarikçi); eposta: verilirse E-posta düğmesi (4425 kararına bağlı).
export interface BelgePenceresiOzellikleri {
  baslik: string;
  html: string | HazirBelge | null;
  kapat: () => void;
  eposta?: () => void;
  // Yazdır / PDF başarıyla açıldı ya da indi (4450: teklif formu indirilince firma "soruldu" olur); hata olursa çağrılmaz.
  yazdirildi?: () => void;
  ust?: ReactNode;
  // Kâğıdın üstünde, basılmayan not (ör. ayar eksik, belge numarasız).
  uyari?: ReactNode;
}

/** Ölçekli kâğıt: kutuya sığacak kadar küçülür (en çok 1), genişlik değişince yeniden ölçülür. Ayar ön izlemesi de bunu kullanır. */
export function BelgeKagidi({ html, etiket }: { html: string; etiket: string }) {
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = kutu.current;
    if (!k) return undefined;
    kagidiOlcekle(k);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const g = new ResizeObserver(() => { kagidiOlcekle(k); });
    g.observe(k);
    return () => { g.disconnect(); };
  }, [html]);
  // Belge HTML'i kaçışlı üretilir (belge-parcalari.ts esc).
  return <div ref={kutu} className="sa-belge-kutu sa-kok" aria-label={etiket} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function BelgePenceresi({ baslik, html: belge, kapat, eposta, yazdirildi, ust, uyari }: BelgePenceresiOzellikleri) {
  const html = typeof belge === 'string' || belge === null ? belge : belge.html;
  const pdf = typeof belge === 'string' || belge === null ? null : belge.pdf;
  const [bekliyor, bekliyorYaz] = useState(false);
  const [hata, hataYaz] = useState<unknown>(null);
  const anahtar = pdf ? `${pdf.tur}:${pdf.talepId}:${String(pdf.firmaId)}` : '';
  useEffect(() => { hataYaz(null); }, [anahtar]);
  // 4551 (madde 2): Teklif Talep Formu'nda (genel ve firmalı) düzenleme paneli kâğıdın yanında, ikisi tek kaydırma kabında (paralel kayar);
  // dar ekranda panel üstte. Panelde yazılan metin kâğıda ve Yazdır / PDF'e basılır. Eski "Formu göster" geçişi yok: kâğıt hep görünür.
  const formTalepId = typeof belge === 'string' || belge === null ? null : belge.formTalepId ?? null;
  const bosAyarlar = typeof belge === 'string' || belge === null ? [] : belge.bosAyarlar ?? [];
  const kilitli = (typeof belge === 'string' || belge === null ? undefined : belge.kilitli) ?? (formTalepId !== null && teklifFormuKilitli(formTalepId));
  const bosBant = bosAyarlar.filter((x) => x !== 'Logo');
  // 4441 referans 2b: Sipariş Emri'nde şartname sipariş başına seçilir; seçim alt parçadan gelir (undefined: sunucu varsayılanı).
  const siparisEmri = pdf?.tur === 'siparis-emri';
  const teklifFormu = pdf?.tur === 'teklif-talebi' && html !== null;
  const [sartnameli, sartnameliYaz] = useState<boolean | undefined>(undefined);
  const [taslak, taslakYaz] = useState<TeklifFormuTaslagi>({});
  // Yazılan metin kâğıda kısa beklemeyle gider (her tuşta sunucuya gitmez).
  const [gecikmeli, gecikmeliYaz] = useState<TeklifFormuTaslagi>({});
  useEffect(() => { const z = setTimeout(() => { gecikmeliYaz(taslak); }, 400); return () => { clearTimeout(z); }; }, [taslak]);
  useEffect(() => { taslakYaz({}); gecikmeliYaz({}); }, [anahtar]);
  const [form, formYaz] = useState<PanelFormu | null | 'yok'>(null);
  // Metin okunamazsa (yetki yok, kâğıt alınamadı) panel gösterilmez; okunmuş form sonraki bir kâğıt hatasıyla kaybolmaz (yazılanlar kalır).
  const formBildir = useCallback((m: PanelFormu | null) => { formYaz((o) => m ?? (o === null || o === 'yok' ? 'yok' : o)); }, []);
  useEffect(() => { formYaz(null); }, [anahtar]);
  // Kalem kaydı olunca yandaki kâğıt sunucudan yeniden alınır (PDF'e basılacak hâli).
  const [kagitSurumu, kagitSurumuYaz] = useState(0);
  const pdfTaslakli = pdf && teklifFormu ? { ...pdf, taslak: gecikmeli } : pdf;
  const yazdir = async () => {
    if (html === null) return;
    if (!pdf) { printDoc(html); yazdirildi?.(); return; }
    bekliyorYaz(true);
    hataYaz(null);
    try {
      const kaynak = siparisEmri && sartnameli !== undefined ? { ...pdf, sartname: sartnameli } : teklifFormu ? { ...pdf, taslak } : pdf;
      const d = await belgePdfAl(kaynak);
      kaydet(d.veri, d.dosyaAdi, 'application/pdf');
      belgeyiOrtakDosyayaKaydet(kaynak);
      yazdirildi?.();
    } catch (h) {
      hataYaz(h);
    } finally {
      bekliyorYaz(false);
    }
  };
  return (
    <Pencere acik={html !== null} kapat={kapat} baslik={baslik} tur="tam" alt={html !== null && (
      <>
        {ust !== undefined && <div className="sa-belge-ust">{ust}</div>}
        <Dugme onClick={kapat}>Kapat</Dugme>
        {eposta && <Dugme simge="mail" onClick={eposta}>E-posta</Dugme>}
        <Dugme tur="birincil" simge="printer" yukleniyor={bekliyor} disabled={bekliyor} onClick={() => { void yazdir(); }}>Yazdır / PDF</Dugme>
      </>
    )}>
      <div className="sa-belge-govde">
        {bosAyarlar.length > 0 && (
          <p className="sa-ekran-not sa-belge-uyari sa-belge-bos-ayar" role="note">
            {`Formun ayarında boş: ${bosAyarlar.join(', ')}. Kâğıtta bu yerler boş kalır; bu not basılmaz. `}
            {bosBant.length > 0 && <Link to="/ayarlar?bolum=belge&konu=siparis-emri-formu">Sistem Ayarları &gt; Belge ve numaralar</Link>}
            {bosBant.length > 0 && bosAyarlar.includes('Logo') && ' · '}
            {bosAyarlar.includes('Logo') && <Link to="/ayarlar?bolum=firma&konu=firma-bilgileri">Sistem Ayarları &gt; Firma bilgileri (logo)</Link>}
          </p>
        )}
        {uyari}
        {siparisEmri && html !== null && <SiparisSartnamesi key={anahtar} bildir={sartnameliYaz} />}
        {hata !== null && <DurumKutusu durum="hata" mesaj="PDF alınamadı." hata={hata} />}
        {html !== null && (teklifFormu
          ? (
            <div className="sa-belge-icerik sa-belge-paralel">
              {form !== 'yok' && <TeklifFormuPaneli form={form} taslak={taslak} degistir={(x) => { taslakYaz((o) => ({ ...o, ...x })); }} talepId={pdf.talepId}
                formTalepId={formTalepId} firmaId={pdf.firmaId} kaydedildi={() => { taslakYaz({}); gecikmeliYaz({}); kagitSurumuYaz((x) => x + 1); }} kilitli={kilitli} />}
              <div className="sa-belge-kagit-kabi"><BelgeKagit pdf={pdfTaslakli} html={html} etiket={`${baslik} ön izlemesi`} surum={kagitSurumu} metinler={formBildir} /></div>
            </div>
          )
          : <BelgeKagit pdf={pdf} html={html} etiket={`${baslik} ön izlemesi`} sartnameli={siparisEmri && sartnameli !== false} />)}
      </div>
    </Pencere>
  );
}

// 4441 D8: sunucu belgesi olan pencerede kâğıt PDF'in modelinden aynı çiziciyle çizilir (ekran = PDF). Talep değişince (Düzenle'de
// kayıt, ekrandaki kâğıt değişir) yeniden alınır. Sunucu belgesi yoksa ekrandaki HTML kâğıt.
// null: form metni okunamadı (403 yetki yok, ör. yalnız onaylayan; ya da kâğıt alınamadı); panel gösterilmez, kâğıt yedekle açılır.
type MetinBildir = (m: PanelFormu | null) => void;
// sartnameli (4581): Sipariş Emri'nde şartname formu seçiliyse sayfaları kâğıdın arkasında gösterilir (PDF'teki gibi).
function BelgeKagit({ pdf, html, etiket, surum = 0, metinler, sartnameli = false }: { pdf: BelgePdfKaynagi | null; html: string; etiket: string; surum?: number; metinler?: MetinBildir; sartnameli?: boolean }) {
  const yedek = <BelgeKagidi html={html} etiket={etiket} />;
  if (pdf === null) return yedek;
  return <SunucuKagidi kaynak={pdf} html={html} etiket={etiket} yedek={yedek} surum={surum} metinler={metinler} sartnameli={sartnameli} />;
}
function SunucuKagidi({ kaynak, html, etiket, yedek, surum, metinler, sartnameli }: { kaynak: BelgePdfKaynagi; html: string; etiket: string; yedek: ReactNode; surum: number; metinler?: MetinBildir | undefined; sartnameli: boolean }) {
  const [cevap, cevapYaz] = useState<SatinAlmaBelgesiKagidiCevabi | null>(null);
  const [hata, hataYaz] = useState<unknown>(null);
  const yol = belgeKagidiYolu(kaynak);
  useEffect(() => {
    let canli = true;
    // 4551: panel yazarken eski kâğıt yenisi gelene kadar durur (titremez).
    hataYaz(null);
    api.get<SatinAlmaBelgesiKagidiCevabi>(yol, SURE)
      .then((c) => {
        // Beklenmeyen cevapta (eski sunucu) kâğıt beklemede kalmasın: yedek kâğıda düşer.
        if (typeof c !== 'object' || c === null || !('kagit' in c)) throw new Error('Kâğıt cevabı tanınmadı.');
        if (canli) { cevapYaz(c); metinler?.(c.metinler && c.ayarMetinleri ? { metinler: c.metinler, ayar: c.ayarMetinleri, formSurum: c.formSurum ?? null } : null); }
      })
      .catch((h: unknown) => { if (canli) { hataYaz(h); metinler?.(null); } });
    return () => { canli = false; };
  }, [yol, html, surum, metinler]);
  return <Kagit kagit={cevap?.kagit ?? null} ek={sartnameli ? cevap?.sartname ?? null : null} logo={cevap?.logo ?? null} etiket={etiket} yedek={yedek} hata={hata} />;
}

// Yüklü şartnameyi okur (yazar ve ayarcı okuyabilir); yüklüyse kutu açık gelir. Okunamazsa seçim gösterilmez, sunucu varsayılanı geçer.
function SiparisSartnamesi({ bildir }: { bildir: (x: boolean | undefined) => void }) {
  const durum = useQuery({ queryKey: ['satin-alma', 'siparis-emri-sartnamesi'] as const, queryFn: () => cagri.get('/satin-alma-siparis-emri-sartnamesi', SURE) });
  const [secili, seciliYaz] = useState(true);
  // 4581: şartname formu (metin yazılmışsa) yüklü PDF'in önüne geçer; basılan odur.
  const sartname = durum.data?.form ?? durum.data?.dosya ?? null;
  useEffect(() => { bildir(sartname === null ? undefined : secili); }, [sartname, secili, bildir]);
  useEffect(() => () => { bildir(undefined); }, [bildir]);
  return durum.data ? <SartnameSecimi sartname={sartname} secili={secili} sec={seciliYaz} /> : null;
}
