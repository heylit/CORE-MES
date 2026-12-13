import { Link } from 'react-router-dom';
import type { LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { AcilirBolum, Bant, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { AYNA_DURUMU, AYNA_TURU, aynaParaMetni, useLogoAyna, type LogoAynaSatiri } from './AynaSatiri.tsx';
import './otomatik-alma.css';

// 4422/SENKRON S0: Logo senkronu şeridi, listenin başında tek cümle. İş birkaç dakikada bir Logo'daki yeni fişleri okur, eşleşeni CORE'a
// taslak açar; alınamayan salt okunur ayna satırı olarak bekler, eksik giderilince sonraki turda alınır.
// Sipariş hep taslak açılır (onaylayan onaylar); teklif Logo'daki fiyatlarla verilmiş açılır.
// 4419 Madde 3 a: satın alma siparişi Logo'da verilmiştir, CORE'da onaysız sipariş olarak açılır.
const ACILIS: Partial<Record<LogoOtomatikAlmaTuru, string>> = {
  'satis-siparisi': 'taslak açılır', 'satis-teklifi': 'Logo fiyatlarıyla verilmiş teklif açılır',
  'satin-alma-siparisi': 'onaysız sipariş olarak açılır (Logo\'da verildi)', 'satin-alma-talebi': 'taslak talep açılır',
};
const ONERI: Partial<Record<LogoOtomatikAlmaTuru, string>> = {
  'satis-siparisi': 'Logo\'da öneri durumundaki sipariş sevk edilebilir yapılınca gelir.',
  'satin-alma-siparisi': 'Logo\'da öneri durumundaki sipariş sevk edilebilir yapılınca, terminsiz satır Logo\'da teslim tarihi girilince gelir.',
};

export function OtomatikAlmaSeridi({ tur }: { tur: LogoOtomatikAlmaTuru }) {
  const d = useLogoAyna(tur).data;
  if (d === undefined) return null;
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
    { anahtar: 'neden', baslik: 'Neden', hucre: (a) => <ul className="tc-oa-nedenler">{a.nedenler.map((n) => <li key={n}>{n}</li>)}</ul> },
    { anahtar: 'son', baslik: 'Son deneme', kirilmaz: true, hucre: (a) => saatMetni(a.sonDeneme) },
  ];
  const n = d.alinamayanlar.length;
  return (
    <div className="tc-oa">
      <Bant ton={n > 0 ? 'uyari' : 'tamam'} rol="status">
        {`Logo senkronu açık · son tur ${saatMetni(d.sonTur)} · bugün ${String(d.bugunAlinan)} alındı · ${String(n)} salt okunur`}
      </Bant>
      <AcilirBolum baslik={n > 0 ? 'Logo\'dan alınamayanlar' : 'Senkron ayrıntısı'} {...(n > 0 ? { sayi: n } : {})} simge={n > 0 ? 'alert' : 'flag'}>
        <p className="tc-oa-soluk tc-oa-son">
          {d.acanKisi !== null && `${d.acanKisi} adına ${ACILIS[tur] ?? 'açılır'}. `}
          {d.sonAlinanlar.length > 0 && <>Son alınanlar: {d.sonAlinanlar.map((a, i) => (
            <span key={a.coreId}>{i > 0 && ', '}<Link to={ad.baglanti?.(a) ?? `${ad.yol}${String(a.coreId)}`}>{a.coreNo}</Link></span>
          ))}. </>}
          {n > 0 && `Eksik giderilince (${firma === null ? 'kart' : 'firma ya da kart'} CORE'a alınınca) sonraki turda kendiliğinden alınır. ${ONERI[tur] ?? ''}`}
        </p>
        {n > 0 && <Tablo etiket={`Logo'dan alınamayan ${ad.cogul}ler`} sutunlar={sutunlar} satirlar={d.alinamayanlar} satirAnahtari={(a) => a.logoKayitNo} />}
      </AcilirBolum>
    </div>
  );
}
