import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import type { LogodanAlmaDurumu, LogodanAlmaKaydi, LogodanSiparisAlCevabi, LogodanSiparisAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Sekmeler, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { paraMetni, tarihMetni } from './gorunum.ts';
import { useFiyatGorur, useKorumaliGonderim, useYazabilir } from './yazma.ts';
import './siparisler.css';
import './logodan-al.css';

// 4174 (madde 1 C, toplu alma kuyruğu): Logo'da aranan satış siparişleri sekmelere ayrılır; eksiği olmayanlar seçili gelir, en çok 50 kayıt
// tek seferde alınır, her biri ayrı komutla (kendi transaction'ında). Önizleme altta. Logo'ya hiçbir şey yazılmaz. Asıl denetim sunucudadır:
// "Al" kaydı Logo'dan yeniden okur, aynı kuralı yeniden uygular.
// Sunucudaki sınırlarla aynı (paylasilan/sozlesme/logo.ts LOGO_BELGE_ARAMA_EN_AZ, LOGODAN_ALMA_EN_COK); istemci zod taşıyan dosyayı değer olarak ithal etmez.
const ARAMA_EN_AZ = 3;
const ALMA_EN_COK = 50;

const SEKMELER: readonly { anahtar: LogodanAlmaDurumu; baslik: string }[] = [
  { anahtar: 'alinabilir', baslik: 'Alınabilir' },
  { anahtar: 'eksikli', baslik: 'Eksikli' },
  { anahtar: 'core', baslik: 'CORE\'da' },
  { anahtar: 'iptal', baslik: 'İptal' },
];
const DURUM_ROZETI: Record<LogodanAlmaDurumu, { ton: RozetTonu; metin: (k: LogodanAlmaKaydi) => string }> = {
  alinabilir: { ton: 'tamam', metin: () => 'Eksik yok' },
  eksikli: { ton: 'hata', metin: (k) => `${String(k.eksikler.length)} eksik` },
  core: { ton: 'bilgi', metin: (k) => `CORE'da: ${k.core?.no ?? '—'}` },
  iptal: { ton: 'pasif', metin: () => 'Logo\'da iptal' },
};
const SATIR_ROZETI: Record<LogodanAlmaKaydi['satirlar'][number]['durum'], { ton: RozetTonu; metin: string }> = {
  eslesti: { ton: 'tamam', metin: 'Eşleşti' },
  'kart-yok': { ton: 'hata', metin: 'Kart yok' },
  'birim-farkli': { ton: 'hata', metin: 'Birim farklı' },
  'fiyat-yok': { ton: 'hata', metin: 'Fiyat yok' },
  hizmet: { ton: 'hata', metin: 'Hizmet satırı' },
  kapali: { ton: 'uyari', metin: 'Kapalı, alınmaz' },
  iptal: { ton: 'pasif', metin: 'İptal' },
  'sevk-edildi': { ton: 'pasif', metin: 'Sevk edilmiş, alınmaz' },
};

type Sonuc = { no: string; tur: 'alindi'; cevap: LogodanSiparisAlCevabi } | { no: string; tur: 'alinamadi'; neden: string };

function Onizleme({ k }: { k: LogodanAlmaKaydi }) {
  const para = k.paraBirimi ?? '—';
  const satirSutunlari: Sutun<LogodanAlmaKaydi['satirlar'][number]>[] = [
    { anahtar: 'kod', baslik: 'Logo kodu', mono: true, kirilmaz: true, hucre: (s) => s.logoKodu ?? '—' },
    { anahtar: 'kart', baslik: 'CORE kartı', hucre: (s) => (s.malzemeNo === null ? '—' : [s.malzemeKodu, s.malzemeAdi].filter((x) => x !== null).join(' · ')) },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (s) => `${s.miktar}${s.birim === null ? '' : ` ${s.birim}`}` },
    { anahtar: 'fiyat', baslik: 'Birim fiyat', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => paraMetni(s.birimFiyat, para) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (s) => tarihMetni(s.termin) },
    {
      anahtar: 'durum', baslik: 'Durum', kirilmaz: true,
      hucre: (s) => (s.durum === 'eslesti' && Number(s.sevkEdilen) > 0
        ? <Rozet ton="uyari">{`${s.sevkEdilen} sevkli`}</Rozet>
        : <Rozet ton={SATIR_ROZETI[s.durum].ton}>{SATIR_ROZETI[s.durum].metin}</Rozet>),
    },
  ];
  const r = DURUM_ROZETI[k.durum];
  return (
    <Kart baslik={`Önizleme · ${k.no}`} sag={<Rozet ton={r.ton}>{r.metin(k)}</Rozet>}>
      <div className="tc-sp-yigin">
        <dl className="tc-sp-ozellikler">
          <div className="tc-sp-ozellik"><dt>Logo tarihi</dt><dd>{tarihMetni(k.tarih)}</dd></div>
          <div className="tc-sp-ozellik">
            <dt>Firma</dt>
            <dd>{k.firma === null ? <><Rozet ton="hata">CORE'da yok</Rozet> {k.cariKodu ?? '—'}</> : <><Rozet ton="tamam">Eşleşti</Rozet> {`${k.firma.ad} (${k.cariKodu ?? '—'})`}</>}</dd>
          </div>
          <div className="tc-sp-ozellik"><dt>Proje</dt><dd>{k.projeKodu ?? 'Logo\'da yok'}</dd></div>
          <div className="tc-sp-ozellik"><dt>Müşteri sipariş no</dt><dd>{k.musteriSiparisNo ?? '—'}</dd></div>
          <div className="tc-sp-ozellik"><dt>Net tutar</dt><dd>{paraMetni(k.net, para)}</dd></div>
        </dl>
        {k.durum === 'core' && k.core !== null && (
          <p className="tc-sp-bildirim" role="status">
            {`Bu Logo kaydı CORE'da ${k.core.no} ile bağlı; yeniden alınmaz. `}
            <Link to={`/siparisler/${String(k.core.siparisId)}`}>CORE'da aç</Link>
          </p>
        )}
        {k.eksikler.length > 0 && k.durum !== 'core' && (
          <div className="tc-sp-bildirim tc-sp-bildirim-hata" role="status">
            <strong>Eksikler</strong>
            <ul className="tc-la-liste">{k.eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        {k.bilgiler.length > 0 && <ul className="tc-la-liste tc-sp-soluk">{k.bilgiler.map((b) => <li key={b}>{b}</li>)}</ul>}
        <div className="tc-la-satirlar">
          {/* Satırlar sığmayınca kart kipine geçer (uyarlanır); önizleme yana kaymaz. */}
          <Tablo etiket={`${k.no} satırları`} sutunlar={satirSutunlari} satirlar={k.satirlar} satirAnahtari={(s) => s.logoKayitNo} />
        </div>
      </div>
    </Kart>
  );
}

// 4291: arama "Logo'da ara" penceresinde; bu parça sonucu, durumu ve satırın yanında "Al"ı çizer.
export function SiparisAlmaPaneli({ aranan }: { aranan: string }) {
  const yazabilir = useYazabilir();
  const fiyatGorur = useFiyatGorur();
  const istemci = useQueryClient();
  const gonder = useKorumaliGonderim();
  const [sekme, sekmeYaz] = useState<LogodanAlmaDurumu>('alinabilir');
  const [secili, seciliYaz] = useState<ReadonlySet<number> | null>(null);
  const [onizlenen, onizlenenYaz] = useState<number | null>(null);
  const [aliniyor, aliniyorYaz] = useState(false);
  const [sonuclar, sonuclarYaz] = useState<readonly Sonuc[]>([]);
  const yetkili = yazabilir && fiyatGorur;
  const sorgu = useQuery({
    queryKey: ['logo', 'satis-siparisi-alma', aranan],
    queryFn: () => api.get<LogodanSiparisAlmaCevabi>(`/logo/satis-siparisi-alma?q=${encodeURIComponent(aranan)}`),
    enabled: yetkili && aranan.length >= ARAMA_EN_AZ,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const kayitlar = useMemo(() => (sorgu.data?.durum === 'tamam' ? sorgu.data.kayitlar : []), [sorgu.data]);
  // Eksiği olmayanlar seçili gelir (en çok 50); kişi kutuyu kaldırınca kendi seçimi geçerlidir.
  const varsayilanSecim = useMemo(() => new Set(kayitlar.filter((k) => k.durum === 'alinabilir').slice(0, ALMA_EN_COK).map((k) => k.logoKayitNo)), [kayitlar]);
  const secim = secili ?? varsayilanSecim;
  const gorunen = kayitlar.filter((k) => k.durum === sekme);
  const onizleme = kayitlar.find((k) => k.logoKayitNo === onizlenen) ?? gorunen[0] ?? null;
  const onizlemeYeri = useRef<HTMLDivElement>(null);
  // Telefonda önizleme listenin altında kalır; satıra dokununca görünür olsun.
  useEffect(() => {
    if (onizlenen !== null && window.matchMedia?.('(max-width: 767px)').matches) onizlemeYeri.current?.scrollIntoView?.({ block: 'start' });
  }, [onizlenen]);

  useEffect(() => { seciliYaz(null); onizlenenYaz(null); sonuclarYaz([]); }, [aranan]);
  // Alınan kayıt yeniden arama gelene dek listede "Alındı" rozetiyle kalır; seçimden ve sayaçtan düşer.
  const alinanlar = new Set(sonuclar.filter((x) => x.tur === 'alindi').map((x) => x.no));
  if (!yetkili) {
    return <DurumKutusu durum="hata" mesaj="Logo'dan sipariş almak için sipariş açma ve sipariş fiyatını görme yetkisi gerekir." />;
  }

  const degistir = (no: number) => {
    const yeni = new Set(secim);
    if (yeni.has(no)) yeni.delete(no);
    else if (yeni.size < ALMA_EN_COK) yeni.add(no);
    seciliYaz(yeni);
  };
  const al = async (tek?: LogodanAlmaKaydi) => {
    const alinacak = tek !== undefined ? [tek] : kayitlar.filter((k) => k.durum === 'alinabilir' && secim.has(k.logoKayitNo) && !alinanlar.has(k.no)).slice(0, ALMA_EN_COK);
    aliniyorYaz(true);
    const biten: Sonuc[] = [];
    // Sırayla: her kayıt ayrı komut ve kendi transaction'ı; biri alınamazsa ötekiler sürer.
    for (const k of alinacak) {
      try {
        biten.push({ no: k.no, tur: 'alindi', cevap: await gonder<LogodanSiparisAlCevabi>('/logo/satis-siparisi-alma/al', { no: k.no }) });
      } catch (hata) {
        biten.push({ no: k.no, tur: 'alinamadi', neden: hataIletisi(hata, 'Alınamadı.') });
      }
      sonuclarYaz([...biten]);
    }
    aliniyorYaz(false);
    if (tek === undefined) seciliYaz(new Set());
    void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
    void sorgu.refetch();
  };

  const secilenSayi = kayitlar.filter((k) => k.durum === 'alinabilir' && secim.has(k.logoKayitNo) && !alinanlar.has(k.no)).length;
  const sutunlar: Sutun<LogodanAlmaKaydi>[] = [
    ...(sekme === 'alinabilir' ? [{
      anahtar: 'sec', baslik: '', kirilmaz: true, kartta: false,
      hucre: (k: LogodanAlmaKaydi) => (
        <label className="tc-la-kutu-alan" onClick={(o) => o.stopPropagation()}>
          <input
            type="checkbox"
            className="tc-la-kutu"
            aria-label={`${k.no} seç`}
            checked={secim.has(k.logoKayitNo) && !alinanlar.has(k.no)}
            disabled={aliniyor || alinanlar.has(k.no)}
            onChange={() => degistir(k.logoKayitNo)}
          />
          <span>Seç</span>
        </label>
      ),
    }] : []),
    { anahtar: 'no', baslik: 'Logo no', mono: true, kirilmaz: true, hucre: (k) => k.no },
    { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, kartta: true, hucre: (k) => tarihMetni(k.tarih) },
    { anahtar: 'musteri', baslik: 'Müşteri', kartta: true, hucre: (k) => k.firma?.ad ?? k.cariKodu ?? '—' },
    { anahtar: 'net', baslik: 'Net', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => paraMetni(k.net, k.paraBirimi ?? '—') },
    {
      anahtar: 'durum', baslik: 'Durum',
      hucre: (k) => (
        <span className="tc-la-durum">
          {/* Listede CORE numarası bağlantıyla birlikte sığmaz; numara önizlemede. */}
          <Rozet ton={DURUM_ROZETI[k.durum].ton}>{k.durum === 'core' ? 'CORE\'da' : DURUM_ROZETI[k.durum].metin(k)}</Rozet>
          {k.core !== null && <Link to={`/siparisler/${String(k.core.siparisId)}`}>CORE'da aç</Link>}
        </span>
      ),
    },
    ...(sekme === 'alinabilir' ? [{
      anahtar: 'al', baslik: '', kirilmaz: true, kartta: true,
      hucre: (k: LogodanAlmaKaydi) => (alinanlar.has(k.no) ? <Rozet ton="tamam">Alındı</Rozet> : (
        <span className="tc-la-al" onClick={(o) => o.stopPropagation()}>
          {/* Kart kipinde seçim kutusu Al'ın yanında durur (ayrı satırda boşluk bırakmasın). */}
          <label className="tc-la-kutu-alan tc-la-kart-secim">
            <input type="checkbox" className="tc-la-kutu" aria-label={`${k.no} seç (kart)`} checked={secim.has(k.logoKayitNo)} disabled={aliniyor} onChange={() => degistir(k.logoKayitNo)} />
            <span>Seç</span>
          </label>
          <Dugme simge="download" disabled={aliniyor} onClick={() => { void al(k); }}>Al</Dugme>
        </span>
      )),
    }] : []),
  ];
  const veri = sorgu.data;

  return (
    <section className="tc-sp tc-la tc-la-pencerede">
        <div className="tc-sp-yigin">
          {sorgu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Logo\'da aranamadı.')} yenile={() => { void sorgu.refetch(); }} />}
          {veri !== undefined && veri.durum !== 'tamam' && <p className="tc-sp-hata" role="alert">{veri.ileti}</p>}
          {veri?.durum === 'tamam' && (
            <>
              <p className="tc-sp-ipucu">{veri.onayliAcilir ? 'Alınan sipariş CORE\'da onaylı açılır.' : 'Sipariş onaylama yetkiniz yok: alınan sipariş taslak açılır, onaylayan onaylar.'}</p>
              <Sekmeler
                etiket="Logo kayıtları"
                sekmeler={SEKMELER.map((s) => ({ ...s, sayi: kayitlar.filter((k) => k.durum === s.anahtar).length }))}
                secili={sekme}
                sec={(s) => { sekmeYaz(s); onizlenenYaz(null); }}
              />
              <div className="tc-la-kayitlar">
              <Tablo
                etiket="Logo'da bulunan satış siparişleri"
                sutunlar={sutunlar}
                satirlar={gorunen}
                satirAnahtari={(k) => k.logoKayitNo}
                satirSec={(k) => onizlenenYaz(k.logoKayitNo)}
                bosMesaj="Bu sekmede kayıt yok."
                kip="kayit"
              />
              </div>
              {sekme === 'alinabilir' && gorunen.length > 0 && (
                <div className="tc-la-cubuk">
                  <span className="tc-sp-soluk">{`${String(secilenSayi)} kayıt seçili; en çok ${String(ALMA_EN_COK)}, her biri kendi işleminde`}</span>
                  <Dugme tur="birincil" simge="download" disabled={secilenSayi === 0} yukleniyor={aliniyor} onClick={() => { void al(); }}>
                    {`Seçilenleri al (${String(secilenSayi)})`}
                  </Dugme>
                </div>
              )}
            </>
          )}
        </div>
      {sonuclar.length > 0 && (
        <Kart baslik="Alma sonucu" sag={<span className="tc-sp-soluk">{`${String(sonuclar.filter((s) => s.tur === 'alindi').length)} alındı, ${String(sonuclar.filter((s) => s.tur === 'alinamadi').length)} alınamadı`}</span>}>
          <ul className="tc-la-sonuc" aria-live="polite">
            {sonuclar.map((s) => (
              <li key={s.no}>
                <span className="mono">{s.no}</span>
                {s.tur === 'alindi'
                  ? <><Rozet ton="tamam">{s.cevap.onayli ? 'Alındı, onaylı' : 'Alındı, taslak'}</Rozet><Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/siparisler/${String(s.cevap.siparisId)}`}>{`${s.cevap.siparisNo} siparişini aç`}</Link></>
                  : <><Rozet ton="hata">Alınamadı</Rozet><span className="tc-sp-soluk">{s.neden}</span></>}
              </li>
            ))}
          </ul>
        </Kart>
      )}
      {onizleme !== null && <div ref={onizlemeYeri} className="tc-la-onizleme"><Onizleme k={onizleme} /></div>}
    </section>
  );
}

// 4291: ayrı sayfa kalktı; eski adres listeye döner (pencere orada).
export function LogodanAl() {
  return <Navigate to="/siparisler" replace />;
}
