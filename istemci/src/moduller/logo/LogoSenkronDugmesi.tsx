import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { Bant, Dugme, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import type { EntegrasyonKomutCevabi } from '#paylasilan/sozlesme/entegrasyon.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { AYNA_DURUMU, AYNA_TURU, aynaParaMetni, useLogoAyna, type LogoAynaSatiri } from './AynaSatiri.tsx';
import './otomatik-alma.css';

// 4434: Logo senkronu liste başında satır kaplamaz; başlığın kenarında küçük düğme, rengi senkronun güncelliğini söyler, basınca ayrıntı
// yan pencerede açılır. İş birkaç dakikada bir Logo'daki yeni fişleri okur, eşleşeni CORE'a açar; alınamayan salt okunur ayna satırı olarak
// bekler, eksik giderilince sonraki turda alınır. Sipariş hep taslak açılır (onaylayan onaylar); teklif Logo'daki fiyatlarla verilmiş açılır.
// 4419 Madde 3 a: satın alma siparişi Logo'da verilmiştir, CORE'da onaysız sipariş olarak açılır.
const ACILIS: Partial<Record<LogoOtomatikAlmaTuru, string>> = {
  'satis-siparisi': 'taslak açılır, eksiği olan listede bekler', 'satis-teklifi': 'Logo fiyatlarıyla verilmiş teklif açılır',
  'satin-alma-siparisi': 'onaysız sipariş olarak açılır (Logo\'da verildi), eksiği olan listede bekler', 'satin-alma-talebi': 'taslak talep açılır',
};
const ONERI: Partial<Record<LogoOtomatikAlmaTuru, string>> = {
  'satis-siparisi': 'Logo\'da öneri durumundaki sipariş sevk edilebilir yapılınca açılır.',
  'satin-alma-siparisi': 'Logo\'da öneri durumundaki sipariş sevk edilebilir yapılınca açılır.',
};
// 4763: siparişte (satış ve satın alma) alınamayan belge sipariş listesinde görünür ve orada tamamlanır; öteki türlerde salt okunur satırdır.
const LISTEDE_BEKLER: ReadonlySet<LogoOtomatikAlmaTuru> = new Set(['satis-siparisi', 'satin-alma-siparisi']);
const BEKLEYEN_ADI = (tur: LogoOtomatikAlmaTuru): string => (LISTEDE_BEKLER.has(tur) ? 'bekliyor' : 'salt okunur');
// Tur beş dakikada birdir (sunucu logo/otomatik-alma OTOMATIK_ALMA_ARALIGI_MS); üç tur kaçınca senkron "gecikti" sayılır.
export const SENKRON_GECIKME_MS = 15 * 60_000;

export type SenkronTonu = 'tamam' | 'uyari' | 'hata' | 'kapali';
export interface SenkronOzeti { ton: SenkronTonu; kisa: string; gecikti: boolean }

export function senkronOzeti(d: LogoOtomatikAlmaCevabi, simdi: number, bekleyenAdi = 'salt okunur'): SenkronOzeti {
  if (d.durum === 'kapali') return { ton: 'kapali', kisa: 'kapalı', gecikti: false };
  if (d.durum === 'durdu') return { ton: 'hata', kisa: 'durdu', gecikti: false };
  if (d.durum === 'yardimci-eski') return { ton: 'uyari', kisa: 'yardımcı güncel değil', gecikti: false };
  const gecikti = d.sonTur === null || simdi - Date.parse(d.sonTur) > SENKRON_GECIKME_MS;
  if (gecikti) return { ton: 'uyari', kisa: d.sonTur === null ? 'henüz tur yok' : `son tur ${saatMetni(d.sonTur)}, gecikti`, gecikti };
  const n = d.alinamayanSayisi ?? d.alinamayanlar.length;
  return n > 0
    ? { ton: 'uyari', kisa: `açık, ${String(n)} ${bekleyenAdi}`, gecikti }
    : { ton: 'tamam', kisa: `açık, son tur ${saatMetni(d.sonTur)}`, gecikti };
}

// 4458: Logo turunun en uzun beklenişi; tur bu sürede dönmezse kişiye söylenir, şerit yine dakikada bir okunur.
const YENILEME_BEKLEMESI_MS = 60_000;

// 4515: yenilendi verilirse durum düğmesi ve yenile tek kutudadır. Yenile, tur istenebiliyorsa (senkron çalışıyor ya da durdu ve kişi türün
// kaydını açabiliyor: turIster, verilmezse evet) Logo turunu ister ve dönünce listeyi tazeler; istenemiyorsa yalnız listeyi tazeler (yenilendi).
// tabloda verilirse alınamayanlar listenin kendisindedir (sekme ya da siparişlerde çip): ayrıntı onları tekrar dökmez, düğme oraya götürür.
export function LogoSenkronDugmesi({ tur, yenilendi, turIster = true, tazeleniyor = false, tabloda }: {
  tur: LogoOtomatikAlmaTuru; yenilendi?: () => void; turIster?: boolean; tazeleniyor?: boolean; tabloda?: () => void;
}) {
  const d = useLogoAyna(tur).data;
  const [acik, acikYaz] = useState(false);
  if (d === undefined) {
    return yenilendi === undefined ? null : (
      <span className="tc-oa-kutu"><Dugme className="tc-oa-yenile" simge="rotate" aria-label="Yenile" title="Yenile" yukleniyor={tazeleniyor} onClick={yenilendi} /></span>
    );
  }
  const o = senkronOzeti(d, Date.now(), BEKLEYEN_ADI(tur));
  const n = d.durum === 'calisiyor' ? d.alinamayanSayisi ?? d.alinamayanlar.length : 0;
  const ad = `Logo senkronu: ${o.kisa}`;
  const durumDugmesi = (
    <Dugme className="tc-oa-dugme" data-ton={o.ton} aria-label={ad} title={ad} aria-haspopup="dialog" onClick={() => acikYaz(true)}>
      <span className="tc-oa-dugme-ad" aria-hidden="true">Logo</span>
      <span className="tc-oa-nokta" aria-hidden="true" />
      {n > 0 && <span className="tc-oa-sayi" aria-hidden="true">{n}</span>}
    </Dugme>
  );
  const pencere = (
    <Pencere acik={acik} kapat={() => acikYaz(false)} baslik="Logo senkronu" tur="yan" genis={n > 0 && tabloda === undefined}>
      <SenkronAyrintisi tur={tur} d={d} gecikti={o.gecikti} {...(tabloda === undefined ? {} : { tabloda: () => { acikYaz(false); tabloda(); } })} />
    </Pencere>
  );
  if (yenilendi === undefined) return <>{durumDugmesi}{pencere}</>;
  const turla = turIster && (d.durum === 'calisiyor' || d.durum === 'durdu');
  return (
    <span className="tc-oa-kutu" role="group" aria-label="Logo senkronu ve yenile">
      {durumDugmesi}
      {turla
        ? <LogoYenileDugmesi tur={tur} yenilendi={yenilendi} />
        : <Dugme className="tc-oa-yenile" simge="rotate" aria-label="Yenile" title="Yenile" yukleniyor={tazeleniyor} onClick={yenilendi} />}
      {pencere}
    </span>
  );
}

function LogoYenileDugmesi({ tur, yenilendi }: { tur: LogoOtomatikAlmaTuru; yenilendi: () => void }) {
  // Beklenen: istekten önceki son tur; şerit başka bir son tur gösterince tur dönmüştür. Beklerken şerit sık okunur.
  const [bekleyen, bekleyenYaz] = useState<{ sonTur: string | null } | null>(null);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const d = useLogoAyna(tur, bekleyen !== null).data;
  const sonTur = d?.sonTur;
  // Tur okuyamadıysa (durdu) yenilendi denmez; neden söylenir.
  const durduNedeni = d?.durum === 'durdu' ? d.durduNedeni ?? 'Neden bilinmiyor.' : null;
  const { bildir } = useBildirim();
  useEffect(() => {
    if (bekleyen === null || sonTur === undefined || sonTur === bekleyen.sonTur) return;
    bekleyenYaz(null);
    yenilendi();
    if (durduNedeni === null) bildir('tamam', 'Logo\'dan yenilendi.');
    else bildir('hata', `Logo'dan alınamadı. ${durduNedeni}`);
  }, [bekleyen, sonTur, durduNedeni, yenilendi, bildir]);
  useEffect(() => {
    if (bekleyen === null) return;
    const zaman = setTimeout(() => {
      bekleyenYaz(null);
      bildir('uyari', 'Logo turu bir dakikada dönmedi; liste sonraki turda yenilenir.');
    }, YENILEME_BEKLEMESI_MS);
    return () => clearTimeout(zaman);
  }, [bekleyen, bildir]);
  const yenile = async () => {
    const once = sonTur ?? null;
    gonderiliyorYaz(true);
    try {
      await tekrarKorumaliGonder((deneme) => api.post<EntegrasyonKomutCevabi>(`/logo/ayna/${tur}/simdi-al`, {}, deneme));
      bekleyenYaz({ sonTur: once });
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Logo\'dan yenilenemedi.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };
  return (
    <Dugme className="tc-oa-yenile" simge="rotate" aria-label="Logo'dan yenile" title="Logo'dan yenile" yukleniyor={gonderiliyor || bekleyen !== null}
      onClick={() => { void yenile(); }} />
  );
}

function SenkronAyrintisi({ tur, d, gecikti, tabloda }: { tur: LogoOtomatikAlmaTuru; d: LogoOtomatikAlmaCevabi; gecikti: boolean; tabloda?: () => void }) {
  const ad = AYNA_TURU[tur];
  if (d.durum === 'kapali') {
    return <Bant ton="bilgi" rol="note">Logo senkronu kapalı. Açmak için Sistem Ayarları &gt; Logo.</Bant>;
  }
  if (d.durum === 'yardimci-eski') {
    return <Bant ton="uyari" baslik="Logo yardımcısı güncel değil">Otomatik {ad.cogul} alma için Logo bilgisayarındaki yardımcı güncellenmeli.</Bant>;
  }
  if (d.durum === 'durdu') {
    return <Bant ton="hata" baslik="Logo senkronu durdu">{d.durduNedeni ?? 'Neden bilinmiyor.'}</Bant>;
  }
  const firma = ad.firma;
  const sutunlar: Sutun<LogoAynaSatiri>[] = [
    { anahtar: 'no', baslik: 'Logo no', mono: true, kirilmaz: true, hucre: (a) => a.logoNo },
    { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, hucre: (a) => tarihMetni(a.tarih) },
    ...(firma === null ? [] : [
      { anahtar: 'firma', baslik: firma, kirilmaz: true, hucre: (a: LogoAynaSatiri) => (
        <span className="tc-oa-firma">{a.firmaAdi ?? 'CORE\'da yok'}<small className="tc-oa-soluk">{a.cariKodu ?? '—'}</small></span>
      ) },
      { anahtar: 'net', baslik: 'Net', hizala: 'sag' as const, mono: true, kirilmaz: true, hucre: (a: LogoAynaSatiri) => aynaParaMetni(a.net, a.paraBirimi) },
    ]),
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (a) => <Rozet ton={AYNA_DURUMU[a.durum].ton}>{AYNA_DURUMU[a.durum].metin}</Rozet> },
    { anahtar: 'neden', baslik: 'Neden', hucre: (a) => <ul className="tc-oa-nedenler">{a.nedenler.map((x) => <li key={x}>{x}</li>)}</ul> },
    { anahtar: 'son', baslik: 'Son deneme', kirilmaz: true, hucre: (a) => saatMetni(a.sonDeneme) },
  ];
  const n = d.alinamayanSayisi ?? d.alinamayanlar.length;
  return (
    <div className="tc-oa">
      <Bant ton={gecikti || (n > 0 && tabloda === undefined) ? 'uyari' : 'tamam'} rol="status">
        {`Logo senkronu açık · son tur ${saatMetni(d.sonTur)} · bugün ${String(d.bugunAlinan)} alındı · ${String(n)} ${BEKLEYEN_ADI(tur)}`}
      </Bant>
      {gecikti && <p className="tc-oa-soluk">Son turdan bu yana 15 dakikadan uzun geçti; Logo yardımcısına ya da sunucuya ulaşılamıyor olabilir.</p>}
      <p className="tc-oa-soluk tc-oa-son">
        {d.acanKisi !== null && `${d.acanKisi} adına ${ACILIS[tur] ?? 'açılır'}. `}
        {d.sonAlinanlar.length > 0 && <>Son alınanlar: {d.sonAlinanlar.map((a, i) => (
          <span key={a.coreId}>{i > 0 && ', '}<Link to={ad.baglanti?.(a) ?? `${ad.yol}${String(a.coreId)}`}>{a.coreNo}</Link></span>
        ))}. </>}
        {n > 0 && `Eksik giderilince (${firma === null ? 'kart' : 'firma ya da kart'} CORE'a alınınca) ${LISTEDE_BEKLER.has(tur) ? 'birkaç saniye içinde kendiliğinden sipariş olur' : 'sonraki turda kendiliğinden alınır'}. ${ONERI[tur] ?? ''}`}
      </p>
      {n > 0 && tabloda !== undefined && <Dugme simge="list" onClick={tabloda}>{LISTEDE_BEKLER.has(tur) ? 'Eksiği olanları göster' : `Tabloda göster (${String(n)})`}</Dugme>}
      {n > 0 && tabloda === undefined && <Tablo etiket={`Logo'dan alınamayan ${ad.cogul}ler`} sutunlar={sutunlar} satirlar={d.alinamayanlar} satirAnahtari={(a) => a.logoKayitNo} />}
    </div>
  );
}
