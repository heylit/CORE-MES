import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import type { LogodanTalepAlCevabi, LogodanTalepAlmaCevabi, LogodanTalepDurumu, LogodanTalepKaydi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Sekmeler, Tablo, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import './logodan-al.css';

// 4268 (karar a): Logo'da açılmış satın alma talep fişleri CORE talebi olarak alınır (Siparişler > Logo'dan al düzeni). Logo'ya yazılmaz; alınan
// talep Logo kaydına bağlanır, CORE onu Logo'ya yeniden göndermez.
const ARAMA_EN_AZ = 3;
const ALMA_EN_COK = 50;
// Alma fişi Logo'dan yeniden okur; yardımcı yavaşken tek denemenin süresi (sonucu bilinmezse aynı kimlikle yeniden denenir).
const ALMA_SURESI_MS = 30_000;
const SEKMELER: readonly { anahtar: LogodanTalepDurumu; baslik: string }[] = [
  { anahtar: 'alinabilir', baslik: 'Alınabilir' },
  { anahtar: 'eksikli', baslik: 'Eksikli' },
  { anahtar: 'core', baslik: 'CORE\'da' },
  { anahtar: 'iptal', baslik: 'İptal' },
];
const DURUM_ROZETI: Record<LogodanTalepDurumu, { ton: RozetTonu; metin: (k: LogodanTalepKaydi) => string }> = {
  alinabilir: { ton: 'tamam', metin: () => 'Eksik yok' },
  eksikli: { ton: 'hata', metin: (k) => `${String(k.eksikler.length)} eksik` },
  core: { ton: 'bilgi', metin: (k) => `CORE'da: ${k.core?.no ?? '—'}` },
  iptal: { ton: 'pasif', metin: () => 'Logo\'da iptal' },
};
const SATIR_ROZETI: Record<LogodanTalepKaydi['satirlar'][number]['durum'], { ton: RozetTonu; metin: string }> = {
  eslesti: { ton: 'tamam', metin: 'Eşleşti' },
  'kart-yok': { ton: 'hata', metin: 'Kart yok' },
  'kart-uygun-degil': { ton: 'hata', metin: 'Talebe uygun değil' },
  'birim-farkli': { ton: 'hata', metin: 'Birim farklı' },
  kodsuz: { ton: 'hata', metin: 'Kodsuz' },
  karsilandi: { ton: 'pasif', metin: 'Karşılanmış, alınmaz' },
  'tur-okunamadi': { ton: 'hata', metin: 'Yardımcı güncellenmeli' },
  'tur-disi': { ton: 'hata', metin: 'Malzeme ya da hizmet değil' },
};
const tarihMetni = (t: string | null): string => (t === null ? '—' : t.split('-').reverse().join('.'));
const talepYolu = (id: string): string => `/satin-alma/talepler?talep=${encodeURIComponent(id)}`;

type Sonuc = { no: string; tur: 'alindi'; cevap: LogodanTalepAlCevabi } | { no: string; tur: 'alinamadi'; neden: string };

export function TalepOnizlemesi({ k }: { k: LogodanTalepKaydi }) {
  const satirSutunlari: Sutun<LogodanTalepKaydi['satirlar'][number]>[] = [
    {
      anahtar: 'kod', baslik: 'Logo kodu', mono: true, kirilmaz: true,
      // 4667: hizmet satırı "Hizmet", malzeme ya da hizmet olmayan satır tür numarasıyla işaretlenir.
      hucre: (s) => (s.satirTuru === 4 ? <>{s.logoKodu ?? '—'} <Rozet ton="bilgi">Hizmet</Rozet></>
        : s.satirTuru !== null && s.satirTuru !== 0 ? <>{s.logoKodu ?? '—'} <Rozet ton="pasif">{`Tür ${String(s.satirTuru)}`}</Rozet></> : (s.logoKodu ?? '—')),
    },
    { anahtar: 'kart', baslik: 'CORE kartı', hucre: (s) => (s.malzemeNo === null ? (s.logoAdi ?? '—') : [s.malzemeKodu, s.malzemeAdi].filter((x) => x !== null).join(' · ')) },
    { anahtar: 'miktar', baslik: 'Logo miktarı', hizala: 'sag', kirilmaz: true, hucre: (s) => `${s.miktar}${s.birim === null ? '' : ` ${s.birim}`}` },
    { anahtar: 'karsilanan', baslik: 'Karşılanan', hizala: 'sag', kirilmaz: true, hucre: (s) => (Number(s.karsilanan) === 0 ? '—' : s.karsilanan) },
    { anahtar: 'kalan', baslik: 'Alınacak', hizala: 'sag', kirilmaz: true, hucre: (s) => (s.durum === 'karsilandi' ? '—' : `${s.kalan}${s.birim === null ? '' : ` ${s.birim}`}`) },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (s) => <Rozet ton={SATIR_ROZETI[s.durum].ton}>{SATIR_ROZETI[s.durum].metin}</Rozet> },
  ];
  const r = DURUM_ROZETI[k.durum];
  return (
    <Kart baslik={`Önizleme · ${k.no}`} sag={<Rozet ton={r.ton}>{r.metin(k)}</Rozet>}>
      <div className="tc-sla-yigin">
        <dl className="tc-sla-ozellikler">
          <div className="tc-sla-ozellik"><dt>Logo tarihi</dt><dd>{tarihMetni(k.tarih)}</dd></div>
          <div className="tc-sla-ozellik">
            <dt>Proje</dt>
            <dd>{k.projeKodu === null ? 'Logo\'da yok' : k.proje === null ? <><Rozet ton="uyari">CORE'da yok</Rozet> {k.projeKodu}</> : <><Rozet ton="tamam">Eşleşti</Rozet> {k.proje.kod}</>}</dd>
          </div>
          <div className="tc-sla-ozellik"><dt>Açılacak talep</dt><dd>Taslak, talep eden siz</dd></div>
        </dl>
        {k.durum === 'core' && k.core !== null && (
          <p className="tc-sla-bildirim" role="status">
            {`Bu Logo fişi CORE'da ${k.core.no} ile bağlı; yeniden alınmaz. `}
            <Link to={talepYolu(k.core.talepId)}>Talebi aç</Link>
          </p>
        )}
        {k.eksikler.length > 0 && k.durum !== 'core' && (
          <div className="tc-sla-bildirim tc-sla-bildirim-hata" role="status">
            <strong>Eksikler</strong>
            <ul className="tc-sla-liste">{k.eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
            {k.satirlar.some((s) => s.durum === 'kart-yok') && <Link to="/logo-gecisi">Logo geçişini aç</Link>}
          </div>
        )}
        {k.bilgiler.length > 0 && <ul className="tc-sla-liste tc-sla-soluk">{k.bilgiler.map((b) => <li key={b}>{b}</li>)}</ul>}
        <div className="tc-sla-satirlar">
          <Tablo etiket={`${k.no} satırları`} sutunlar={satirSutunlari} satirlar={k.satirlar} satirAnahtari={(s) => s.logoKayitNo} />
        </div>
      </div>
    </Kart>
  );
}

// 4291: arama "Logo'da ara" penceresinde; bu parça sonucu, durumu ve satırın yanında "Al"ı çizer.
export function TalepAlmaPaneli({ aranan }: { aranan: string }) {
  const yazar = (useOturum().data?.islemler ?? []).includes('satin-alma.yaz');
  const [sekme, sekmeYaz] = useState<LogodanTalepDurumu>('alinabilir');
  const [secili, seciliYaz] = useState<ReadonlySet<number> | null>(null);
  const [onizlenen, onizlenenYaz] = useState<number | null>(null);
  const [aliniyor, aliniyorYaz] = useState(false);
  const [sonuclar, sonuclarYaz] = useState<readonly Sonuc[]>([]);
  const sorgu = useQuery({
    queryKey: ['logo', 'talep-alma', aranan],
    queryFn: () => api.get<LogodanTalepAlmaCevabi>(`/logo/talep-alma?q=${encodeURIComponent(aranan)}`),
    enabled: yazar && aranan.length >= ARAMA_EN_AZ,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const kayitlar = useMemo(() => (sorgu.data?.durum === 'tamam' ? sorgu.data.kayitlar : []), [sorgu.data]);
  const varsayilanSecim = useMemo(() => new Set(kayitlar.filter((k) => k.durum === 'alinabilir').slice(0, ALMA_EN_COK).map((k) => k.logoKayitNo)), [kayitlar]);
  const secim = secili ?? varsayilanSecim;
  const gorunen = kayitlar.filter((k) => k.durum === sekme);
  const onizleme = kayitlar.find((k) => k.logoKayitNo === onizlenen) ?? gorunen[0] ?? null;
  const onizlemeYeri = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (onizlenen !== null && window.matchMedia?.('(max-width: 767px)').matches) onizlemeYeri.current?.scrollIntoView?.({ block: 'start' });
  }, [onizlenen]);

  useEffect(() => { seciliYaz(null); onizlenenYaz(null); sonuclarYaz([]); }, [aranan]);
  // Alınan fiş yeniden arama gelene dek listede "Alındı" rozetiyle kalır; seçimden ve sayaçtan düşer.
  const alinanlar = new Set(sonuclar.filter((x) => x.tur === 'alindi').map((x) => x.no));
  if (!yazar) return <DurumKutusu durum="hata" mesaj="Logo'dan talep almak için satın alma talebi açma yetkisi gerekir." />;

  const degistir = (no: number) => {
    const yeni = new Set(secim);
    if (yeni.has(no)) yeni.delete(no); else if (yeni.size < ALMA_EN_COK) yeni.add(no);
    seciliYaz(yeni);
  };
  const al = async (tek?: LogodanTalepKaydi) => {
    const alinacak = tek !== undefined ? [tek] : kayitlar.filter((k) => k.durum === 'alinabilir' && secim.has(k.logoKayitNo) && !alinanlar.has(k.no)).slice(0, ALMA_EN_COK);
    aliniyorYaz(true);
    const biten: Sonuc[] = [];
    for (const k of alinacak) {
      try {
        biten.push({ no: k.no, tur: 'alindi', cevap: await tekrarKorumaliGonder((deneme) => api.post<LogodanTalepAlCevabi>('/logo/talep-alma/al', { logoKayitNo: k.logoKayitNo }, deneme), { zamanAsimiMs: ALMA_SURESI_MS }) });
      } catch (hata) {
        biten.push({ no: k.no, tur: 'alinamadi', neden: hataIletisi(hata, 'Alınamadı.') });
      }
      sonuclarYaz([...biten]);
    }
    aliniyorYaz(false);
    if (tek === undefined) seciliYaz(new Set());
    // Alınan fiş yeniden aramada CORE'da sekmesine geçer; aynı fiş yeniden seçilemez.
    void sorgu.refetch();
  };
  const secilenSayi = kayitlar.filter((k) => k.durum === 'alinabilir' && secim.has(k.logoKayitNo) && !alinanlar.has(k.no)).length;
  const sutunlar: Sutun<LogodanTalepKaydi>[] = [
    ...(sekme === 'alinabilir' ? [{
      anahtar: 'sec', baslik: '', kirilmaz: true, kartta: false,
      hucre: (k: LogodanTalepKaydi) => (
        <label className="tc-sla-kutu-alan" onClick={(o) => o.stopPropagation()}>
          <input type="checkbox" className="tc-sla-kutu" aria-label={`${k.no} seç`} checked={secim.has(k.logoKayitNo) && !alinanlar.has(k.no)} disabled={aliniyor || alinanlar.has(k.no)} onChange={() => degistir(k.logoKayitNo)} />
          <span>Seç</span>
        </label>
      ),
    }] : []),
    { anahtar: 'no', baslik: 'Logo fiş no', mono: true, kirilmaz: true, hucre: (k) => k.no },
    { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, kartta: true, hucre: (k) => tarihMetni(k.tarih) },
    { anahtar: 'proje', baslik: 'Proje', kartta: true, hucre: (k) => k.projeKodu ?? '—' },
    { anahtar: 'satir', baslik: 'Satır', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (k) => String(k.satirlar.length) },
    {
      anahtar: 'durum', baslik: 'Durum',
      hucre: (k) => (
        <span className="tc-sla-durum">
          <Rozet ton={DURUM_ROZETI[k.durum].ton}>{k.durum === 'core' ? 'CORE\'da' : DURUM_ROZETI[k.durum].metin(k)}</Rozet>
          {k.core !== null && <Link to={talepYolu(k.core.talepId)}>{k.core.no}</Link>}
        </span>
      ),
    },
    ...(sekme === 'alinabilir' ? [{
      anahtar: 'al', baslik: '', kirilmaz: true, kartta: true,
      hucre: (k: LogodanTalepKaydi) => (alinanlar.has(k.no) ? <Rozet ton="tamam">Alındı</Rozet> : (
        <span className="tc-sla-al" onClick={(o) => o.stopPropagation()}>
          <label className="tc-sla-kutu-alan tc-sla-kart-secim">
            <input type="checkbox" className="tc-sla-kutu" aria-label={`${k.no} seç (kart)`} checked={secim.has(k.logoKayitNo)} disabled={aliniyor} onChange={() => degistir(k.logoKayitNo)} />
            <span>Seç</span>
          </label>
          <Dugme simge="download" disabled={aliniyor} onClick={() => { void al(k); }}>Al</Dugme>
        </span>
      )),
    }] : []),
  ];
  const veri = sorgu.data;
  return (
    <section className="tc-sla">
        <div className="tc-sla-yigin">
          <p className="tc-sla-ipucu">Her fiş taslak talep olarak açılır; eksiği olmayanlar seçili gelir.</p>
          {sorgu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Logo\'da aranamadı.')} yenile={() => { void sorgu.refetch(); }} />}
          {veri !== undefined && veri.durum !== 'tamam' && <p className="tc-sla-hata" role="alert">{veri.ileti}</p>}
          {veri?.durum === 'tamam' && (
            <>
              {kayitlar.length >= ALMA_EN_COK && <p className="tc-sla-bildirim" role="status">{`İlk ${String(ALMA_EN_COK)} fiş gösteriliyor; daha fazlası için aramayı daraltın (fiş no ya da proje kodu).`}</p>}
              <Sekmeler etiket="Logo fişleri" sekmeler={SEKMELER.map((s) => ({ ...s, sayi: kayitlar.filter((k) => k.durum === s.anahtar).length }))} secili={sekme} sec={(s) => { sekmeYaz(s); onizlenenYaz(null); }} />
              <div className="tc-sla-kayitlar">
                <Tablo etiket="Logo'da bulunan talep fişleri" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(k) => k.logoKayitNo} satirSec={(k) => onizlenenYaz(k.logoKayitNo)} bosMesaj="Bu sekmede fiş yok." kip="kayit" />
              </div>
              {sekme === 'alinabilir' && gorunen.length > 0 && (
                <div className="tc-sla-cubuk">
                  <span className="tc-sla-soluk">{`${String(secilenSayi)} fiş seçili`}</span>
                  <Dugme tur="birincil" simge="download" disabled={secilenSayi === 0} yukleniyor={aliniyor} onClick={() => { void al(); }}>{`Seçilenleri al (${String(secilenSayi)})`}</Dugme>
                </div>
              )}
            </>
          )}
        </div>
      {sonuclar.length > 0 && (
        <Kart baslik="Alma sonucu" sag={<span className="tc-sla-soluk">{`${String(sonuclar.filter((s) => s.tur === 'alindi').length)} alındı, ${String(sonuclar.filter((s) => s.tur === 'alinamadi').length)} alınamadı`}</span>}>
          <ul className="tc-sla-sonuc" aria-live="polite">
            {sonuclar.map((s) => (
              <li key={s.no}>
                <span className="mono">{s.no}</span>
                {s.tur === 'alindi'
                  ? <><Rozet ton="tamam">{`Alındı, taslak · ${String(s.cevap.kalemSayisi)} kalem`}</Rozet><span className="mono">{s.cevap.talepNo}</span><Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={talepYolu(s.cevap.talepId)}>Talebi aç</Link></>
                  : <><Rozet ton="hata">Alınamadı</Rozet><span className="tc-sla-soluk">{s.neden}</span></>}
              </li>
            ))}
          </ul>
        </Kart>
      )}
      {onizleme !== null && <div ref={onizlemeYeri} className="tc-sla-onizleme"><TalepOnizlemesi k={onizleme} /></div>}
    </section>
  );
}

// 4291: ayrı sayfa kalktı; eski adres Talepler'e döner (pencere orada).
export function TalepLogodanAl() {
  return <Navigate to="/satin-alma/talepler" replace />;
}
