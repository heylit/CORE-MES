import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { LogoAlinamayanDurumu, LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { Bant, MalzemeLogoKalemEylemleri, Rozet, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { api } from '../../ortak/veri/api.ts';
import './otomatik-alma.css';

// SENKRON S0: Logo'da olup CORE'a alınamayan fiş (ayna satırı). Modül tablosuna girmez; liste onu kendi satırlarının arasına salt okunur
// koyar, sayı kartlarına, toplama, plana ve stoka katmaz. Eksik giderilince senkron işi kaydı CORE'a açar ve bu satır kalkar.
export type LogoAynaSatiri = LogoOtomatikAlmaCevabi['alinamayanlar'][number];

export const AYNA_DURUMU: Readonly<Record<LogoAlinamayanDurumu, { ton: RozetTonu; metin: string }>> = {
  salt: { ton: 'uyari', metin: 'Salt okunur' },
  bekliyor: { ton: 'uyari', metin: 'Bekliyor' },
  hata: { ton: 'hata', metin: 'Alınamadı' },
};

// baglanti: "son alınanlar"ın CORE kaydına giden adres; verilmezse yol + CORE kimliği. firma null: belgede cari yok (talep), firma ve tutar gösterilmez.
export const AYNA_TURU: Readonly<Record<LogoOtomatikAlmaTuru, {
  cogul: string; firma: string | null; yol: string; belge: string; baglanti?: (a: { coreId: number; coreNo: string }) => string;
  // Sunucu geçmiş fişi okumuyorsa (satın alma siparişi) "CORE'a al" yoktur; liste notu onu anmaz.
  gecmisYok?: true;
}>> = {
  'satis-siparisi': { cogul: 'sipariş', firma: 'Müşteri', yol: '/siparisler/', belge: 'satış siparişi' },
  'satis-teklifi': { cogul: 'teklif', firma: 'Müşteri', yol: '/siparisler/teklifler/', belge: 'teklif' },
  // Satın alma siparişinin ayrıntısı talebindedir; liste ?siparis= ile o siparişin talebini açar.
  'satin-alma-siparisi': { cogul: 'sipariş', firma: 'Tedarikçi', yol: '/satin-alma/siparisler?siparis=', belge: 'satın alma siparişi', gecmisYok: true },
  // Talep istemcide yalnız uzun kimlik ve numarasıyla bilinir; liste ?talepNo= ile o talebi açar.
  'satin-alma-talebi': {
    cogul: 'talep', firma: null, yol: '/satin-alma/talepler', belge: 'talep',
    baglanti: (a) => `/satin-alma/talepler?talepNo=${encodeURIComponent(a.coreNo)}`,
  },
};

// Ayna satırları ve şerit aynı sorgudan (tek istek); liste satırlarını buradan alır.
// 4458: "Logo'dan yenile" istenince tur birkaç saniye içinde döner; bitene kadar şerit sık okunur.
// `acik` false iken istek gitmez (Logo durumunu okuyamayan kişi için 403 tekrarlanmasın).
export function useLogoAyna(tur: LogoOtomatikAlmaTuru, sik = false, acik = true) {
  return useQuery({
    queryKey: ['logo', 'ayna', tur],
    queryFn: () => api.get<LogoOtomatikAlmaCevabi>(`/logo/ayna?tur=${tur}`),
    refetchInterval: sik ? 2_000 : 60_000,
    enabled: acik,
  });
}

export function aynaParaMetni(t: string | null, paraBirimi: string | null): string {
  if (t === null) return '—';
  const eksi = t.startsWith('-');
  const [tam = '0', ondalik = ''] = (eksi ? t.slice(1) : t).split('.');
  return `${eksi ? '−' : ''}${tam.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${ondalik.padEnd(2, '0').slice(0, 2)}${paraBirimi === null ? '' : ` ${paraBirimi}`}`;
}

// Liste hücreleri: modül kendi sütununa yerleştirir.
export function AynaNo({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-govde"><span>{a.logoNo}</span><span className="tc-ayna-rozet"><Rozet ton={AYNA_DURUMU[a.durum].ton}>{AYNA_DURUMU[a.durum].metin}</Rozet></span></span>;
}
export function AynaFirma({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-govde"><b>{a.firmaAdi ?? 'CORE\'da yok'}</b><small>{a.cariKodu ?? '—'}</small></span>;
}
export function AynaEksik({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-eksik"><Simge ad="alert" boyut="k" />{a.nedenler[0] ?? ''}{a.nedenler.length > 1 ? ` (+${String(a.nedenler.length - 1)})` : ''}</span>;
}
export function AynaTutar({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-govde"><span>{aynaParaMetni(a.net, a.paraBirimi)}</span><small>toplama girmez</small></span>;
}

// 4540 (1): listede kalemler tek satırda: ilk iki kalem (kod, ad, miktar) ve kalanların sayısı; tamamı satıra basınca yan pencerede.
const kalemMetni = (k: LogoAynaSatiri['satirlar'][number]): string =>
  [k.kod ?? '—', k.ad, k.miktar === null ? null : `${k.miktar}${k.birim === null ? '' : ` ${k.birim}`}`].filter(Boolean).join(' · ');
export function kalemOzeti(a: { satirlar: LogoAynaSatiri['satirlar'] }): string | null {
  if (a.satirlar.length === 0) return null;
  const ilk = a.satirlar.slice(0, 2).map(kalemMetni).join('; ');
  return a.satirlar.length > 2 ? `${ilk} (+${String(a.satirlar.length - 2)})` : ilk;
}
export function AynaKalemleri({ a, okunuyor }: { a: LogoAynaSatiri & { icerikVar?: boolean | undefined }; okunuyor: boolean }) {
  if (a.satirlar.length === 0) return a.icerikVar === false ? <span className="tc-ayna-not">{okunuyor ? 'Logo\'dan okunuyor…' : 'Kalemler okunmadı'}</span> : null;
  const eksik = a.satirlar.filter((k) => k.eksik !== null).length;
  // Tabloda ilk kalem ve sayı görünür (Neden sütununa yer kalsın); hepsi yan pencerede ve CSV'de.
  const ilk = a.satirlar[0];
  return (
    <span className="tc-ayna-govde">
      <span>{ilk === undefined ? null : kalemMetni(ilk)}</span>
      <small>{`${String(a.satirlar.length)} kalem${eksik > 0 ? `, ${String(eksik)} eksik` : ''}`}</small>
    </span>
  );
}

const BASLIK: Readonly<Record<LogoAlinamayanDurumu, string>> = {
  salt: 'Logo\'dan geldi, CORE\'da eşleşmesi eksik',
  bekliyor: 'Bekliyor: çift sayılmasın diye alınmadı',
  hata: 'Logo\'dan okunamadı',
};

// Sunucunun "kart yok" kalem eksiği (logo talep alma kuralı TALEP_KALEM_EKSIGI); yalnız bu kalemde CORE'a al ve Eşleştir çıkar.
const KART_YOK = 'CORE\'da yok';

export const GECMIS_FIS_ILETISI = 'Bu fiş kendiliğinden alınmaz; listeden "CORE\'a al" ile alın.';

// Satıra basınca açılan yan pencerenin içi: neden, Logo'daki kalemler ve eksiği açan sayfalar.
// kalemDegisti: kalemde CORE'a al ya da Eşleştir bitince satırın eksikleri yeniden hesaplatılır (4540).
export function AynaAyrintisi({ tur, a, kalemDegisti }: { tur: LogoOtomatikAlmaTuru; a: LogoAynaSatiri & { gecmis?: boolean; talepEden?: string | null | undefined; projeKodu?: string | null | undefined }; kalemDegisti?: () => void }) {
  const t = AYNA_TURU[tur];
  const sonra = a.durum === 'bekliyor'
    ? 'Logo gönderimi sayfasında CORE kaydına bağlanınca kalkar.'
    : a.durum === 'hata' ? 'Sonraki turda yeniden okunur.'
      // 4515 (1 a): senkrondan önceki fiş kendiliğinden alınmaz; yalnız listedeki "CORE'a al" ile.
      : a.gecmis === true ? GECMIS_FIS_ILETISI : `Eksik giderilince sonraki turda kendiliğinden CORE ${t.belge} olur.`;
  return (
    <div className="tc-ayna-ayrinti">
      <Bant ton={a.durum === 'hata' ? 'hata' : 'uyari'} baslik={BASLIK[a.durum]}>
        <ul className="tc-ayna-nedenler">{a.nedenler.map((n) => <li key={n}>{n}</li>)}</ul>
        <p>
          {`${sonra} Bu satır düzenlenemez; sayılara, plana ve stoka girmez. `}
          <Link to="/musteri-tedarikci">Müşteri-Tedarikçi</Link> · <Link to="/malzemeler">Malzemeler</Link>
        </p>
      </Bant>
      <dl className="tc-ayna-kunye">
        <div><dt>Logo no</dt><dd>{a.logoNo}</dd></div>
        <div><dt>Tarih</dt><dd>{tarihMetni(a.tarih)}</dd></div>
        {t.firma !== null && <div><dt>{t.firma}</dt><dd>{a.firmaAdi ?? a.cariKodu ?? '—'}</dd></div>}
        {t.firma !== null && <div><dt>Net</dt><dd>{aynaParaMetni(a.net, a.paraBirimi)}</dd></div>}
        {t.firma === null && <div><dt>Talep eden</dt><dd>{a.talepEden ?? '—'}</dd></div>}
        {t.firma === null && a.projeKodu != null && <div><dt>Proje</dt><dd>{a.projeKodu}</dd></div>}
      </dl>
      {a.satirlar.length > 0 && (
        <div className="tc-ayna-kaydir">
          <table className="tc-ayna-satirlar">
            <thead><tr><th>Logo kodu</th><th>Ad</th><th className="tc-ayna-sag">Miktar</th><th className="tc-ayna-sag">Birim fiyat</th><th>CORE kartı</th></tr></thead>
            <tbody>{a.satirlar.map((s, i) => (
              <tr key={`${s.kod ?? ''}-${String(i)}`}>
                <td data-baslik="Logo kodu">{s.kod ?? '—'}</td><td data-baslik="Ad">{s.ad ?? '—'}</td>
                <td className="tc-ayna-sag" data-baslik="Miktar">{s.miktar === null ? '—' : `${s.miktar}${s.birim === null ? '' : ` ${s.birim}`}`}</td>
                <td className="tc-ayna-sag" data-baslik="Birim fiyat">{aynaParaMetni(s.birimFiyat, a.paraBirimi)}</td>
                <td data-baslik="CORE kartı">
                  {s.eksik === null ? <Rozet ton="tamam">Var</Rozet> : (
                    <span className="tc-ayna-kalem-eksik">
                      <Rozet ton="hata">{s.eksik}</Rozet>
                      {/* 4540 (1): kartı olmayan kalem burada CORE'a alınır ya da var olan karta eşlenir. */}
                      {s.eksik === KART_YOK && s.kod !== null && <MalzemeLogoKalemEylemleri kod={s.kod} {...(kalemDegisti ? { bitti: kalemDegisti } : {})} />}
                    </span>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
