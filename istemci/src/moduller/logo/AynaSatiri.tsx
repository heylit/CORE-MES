import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { LogoAlinamayanDurumu, LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { Bant, FirmaLogoCariEylemleri, MalzemeLogoKalemEylemleri, Rozet, Simge, type FirmaAramaTuru, type RozetTonu } from '../../ortak/arayuz/index.ts';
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
  iptal: { ton: 'bilgi', metin: 'Logo\'da iptal' },
};

const SIPARIS_EKLERI = { e: 'siparişe', de: 'siparişte', i: 'siparişi' } as const;
// e, de, i: belge adının ekli hâlleri ("siparişe eklenir"). baglanti: "son alınanlar"ın CORE kaydına giden adres; verilmezse yol + CORE kimliği. firma null: belgede cari yok (talep), firma ve tutar gösterilmez.
export const AYNA_TURU: Readonly<Record<LogoOtomatikAlmaTuru, {
  cogul: string; e: string; de: string; i: string; firma: string | null; yol: string; belge: string; belgeyi: string; baglanti?: (a: { coreId: number; coreNo: string }) => string;
}>> = {
  'satis-siparisi': { cogul: 'sipariş', ...SIPARIS_EKLERI, firma: 'Müşteri', yol: '/siparisler/', belge: 'satış siparişi', belgeyi: 'Siparişi' },
  'satis-teklifi': { cogul: 'teklif', e: 'teklife', de: 'teklifte', i: 'teklifi', firma: 'Müşteri', yol: '/siparisler/teklifler/', belge: 'teklif', belgeyi: 'Teklifi' },
  // Satın alma siparişinin ayrıntısı talebindedir; liste ?siparis= ile o siparişin talebini açar.
  'satin-alma-siparisi': { cogul: 'sipariş', ...SIPARIS_EKLERI, firma: 'Tedarikçi', yol: '/satin-alma/siparisler?siparis=', belge: 'satın alma siparişi', belgeyi: 'Siparişi' },
  // Talep istemcide yalnız uzun kimlik ve numarasıyla bilinir; liste ?talepNo= ile o talebi açar.
  'satin-alma-talebi': {
    cogul: 'talep', e: 'talebe', de: 'talepte', i: 'talebi', firma: null, yol: '/satin-alma/talepler', belge: 'talep', belgeyi: 'Talebi',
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

// Logo'nun okuduğu miktar ham ondalık metindir ("20.000" yirmi demektir); ekranda binlik nokta ve ondalık virgülle yazılır.
export const aynaMiktarMetni = (k: { miktar: string | null; birim: string | null }): string | null =>
  (k.miktar === null ? null : `${Number(k.miktar).toLocaleString('tr-TR', { maximumFractionDigits: 6 })}${k.birim === null ? '' : ` ${k.birim}`}`);

// Liste hücreleri: modül kendi sütununa yerleştirir.
export function AynaNo({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-govde"><span>{a.logoNo}</span><span className="tc-ayna-rozet"><Rozet ton={AYNA_DURUMU[a.durum].ton}>{AYNA_DURUMU[a.durum].metin}</Rozet></span></span>;
}
// 4552: firmaAdi Logo'daki addır; coreFirma verilen listede CORE'daki karşılığı (null: yok). CORE'da yoksa satırda "CORE'a al" ve "Eşleştir".
export function AynaFirma({ a, tur, bitti }: {
  a: LogoAynaSatiri & { coreFirma?: { id: number; ad: string } | null | undefined }; tur?: FirmaAramaTuru; bitti?: () => void;
}) {
  const yok = a.coreFirma === null;
  return (
    <span className="tc-ayna-govde tc-ayna-firma">
      <b>{a.firmaAdi ?? a.cariKodu ?? '—'}</b>
      <small>{a.cariKodu === null ? 'Logo cari kodu yok' : `Logo ${a.cariKodu}`}</small>
      {yok && a.cariKodu !== null && (
        <span className="tc-ayna-kalem-eksik">
          <Rozet ton="hata">CORE'da yok</Rozet>
          {tur !== undefined && <FirmaLogoCariEylemleri kod={a.cariKodu} tur={tur} {...(bitti ? { bitti: () => { bitti(); } } : {})} />}
        </span>
      )}
    </span>
  );
}
// 4605: tam tabloda cari kodu ve adı ayrı sütundur; bu hücre yalnız CORE'daki karşılığı gösterir, yoksa rozet (eylemler İşlem sütununda).
export function AynaCoreFirma({ a }: { a: LogoAynaSatiri & { coreFirma?: { id: number; ad: string } | null | undefined } }) {
  if (a.coreFirma != null) return <span>{a.coreFirma.ad}</span>;
  return a.cariKodu === null ? null : <Rozet ton="hata">CORE'da yok</Rozet>;
}
export function AynaEksik({ a }: { a: LogoAynaSatiri }) {
  const metin = `${a.nedenler[0] ?? ''}${a.nedenler.length > 1 ? ` (+${String(a.nedenler.length - 1)})` : ''}`;
  return <span className="tc-ayna-eksik" title={a.nedenler.join('\n')}><Simge ad="alert" boyut="k" /><span className="tc-ayna-eksik-metin">{metin}</span></span>;
}
export function AynaTutar({ a }: { a: LogoAynaSatiri }) {
  return <span className="tc-ayna-govde"><span>{aynaParaMetni(a.net, a.paraBirimi)}</span><small>toplama girmez</small></span>;
}

// 4540 (1): listede kalemler tek satırda: ilk iki kalem (kod, ad, miktar) ve kalanların sayısı; tamamı satıra basınca yan pencerede.
const kalemMetni = (k: LogoAynaSatiri['satirlar'][number]): string =>
  [k.kod ?? '—', k.ad, aynaMiktarMetni(k)].filter(Boolean).join(' · ');
export function kalemOzeti(a: { satirlar: LogoAynaSatiri['satirlar'] }): string | null {
  if (a.satirlar.length === 0) return null;
  const ilk = a.satirlar.slice(0, 2).map(kalemMetni).join('; ');
  return a.satirlar.length > 2 ? `${ilk} (+${String(a.satirlar.length - 2)})` : ilk;
}
// 4605 d2: fişin malzemeleri ayrı sütunda (kod ve ad); hücrede ilk kalem ve kalan sayısı, süzgeç ve CSV'de hepsi.
const malzemeMetni = (k: LogoAynaSatiri['satirlar'][number]): string => [k.kod, k.ad].filter(Boolean).join(' ');
export const malzemelerMetni = (a: { satirlar: LogoAynaSatiri['satirlar'] }): string => a.satirlar.map(malzemeMetni).filter((m) => m !== '').join('; ');
export function AynaMalzeme({ a }: { a: { satirlar: LogoAynaSatiri['satirlar'] } }) {
  const ilk = a.satirlar[0];
  if (ilk === undefined) return null;
  return (
    <span className="tc-ayna-malzeme" title={malzemelerMetni(a)}>
      {ilk.kod !== null && <span className="mono">{ilk.kod}</span>}
      {ilk.ad !== null && <span className="tc-ayna-malzeme-ad">{ilk.ad}</span>}
      {a.satirlar.length > 1 && <small>{`+${String(a.satirlar.length - 1)} kalem`}</small>}
    </span>
  );
}
// 4552: fiş satırında kalem sayısı; kalemler satırın altında açılır.
export function AynaKalemSayisi({ a, okunuyor }: { a: LogoAynaSatiri & { icerikVar?: boolean | undefined }; okunuyor: boolean }) {
  if (a.satirlar.length === 0) return a.icerikVar === false ? <span className="tc-ayna-not">{okunuyor ? 'Logo\'dan okunuyor…' : 'Kalemler okunmadı'}</span> : null;
  const eksik = a.satirlar.filter((k) => k.eksik !== null).length;
  return (
    <span className="tc-ayna-govde">
      <span>{`${String(a.satirlar.length)} kalem`}</span>
      {eksik > 0 && <small>{`${String(eksik)} eksik`}</small>}
    </span>
  );
}

// Kalem satırında CORE kartı durumu: var ya da eksiğin adı (Logo'da sevkli/karşılanmış kalem bilgi tonunda, alınmaz).
export function KalemKarti({ k }: { k: LogoAynaSatiri['satirlar'][number] }) {
  if (k.eksik === null) return <Rozet ton="tamam">Var</Rozet>;
  if (k.eksik === SATIR_BEKLIYOR) return <Rozet ton="uyari">{k.eksik}</Rozet>;
  return <Rozet ton={DURDURMAYAN_EKSIK.has(k.eksik) ? (k.eksik === KART_YOK_TANIM ? 'uyari' : 'bilgi') : 'hata'}>{k.eksik}</Rozet>;
}

const BASLIK: Readonly<Record<LogoAlinamayanDurumu, string>> = {
  salt: 'Logo\'dan geldi, CORE\'da eşleşmesi eksik',
  bekliyor: 'Bekliyor: çift sayılmasın diye alınmadı',
  hata: 'Logo\'dan okunamadı',
  iptal: 'Logo\'da iptal edildi; alınmaz',
};

// Sunucunun "kart yok" kalem eksiği (logo talep alma kuralı TALEP_KALEM_EKSIGI); yalnız bu kalemde CORE'a al ve Eşleştir çıkar.
// Teklifte kartsız kalem durdurmaz (tanım satırı olur) ama satırdan yine CORE'a alınabilir.
export const KART_YOK = 'CORE\'da yok';
export const KART_YOK_TANIM = 'CORE\'da yok, tanım olur';
export const kartYokMu = (eksik: string | null): boolean => eksik === KART_YOK || eksik === KART_YOK_TANIM;
// Logo'da tamamı sevk edilmiş sipariş satırı, karşılanmış talep satırı ve teklifin kartsız kalemi fişi durdurmaz.
// Sunucudaki DURDURMAYAN_KALEM_EKSIKLERI ile aynı liste (4763: iptal, kapalı ve hizmet satırı da eksik sayılmaz).
export const DURDURMAYAN_EKSIK: ReadonlySet<string> = new Set(['Sevk edilmiş', 'Karşılanmış', KART_YOK_TANIM, 'İptal', 'Logo\'da kapalı', 'Hizmet satırı', 'Malzeme dışı satır']);
// 4763: eksiği giderilmiş, onaylı siparişe eklenmeyi bekleyen satır (sunucudaki SATIR_BEKLIYOR).
const SATIR_BEKLIYOR = 'Eklenmeyi bekliyor';

export const GECMIS_FIS_ILETISI = 'Bu fiş kendiliğinden alınmaz; listeden "CORE\'a al" ile alın.';

// Satıra basınca açılan yan pencerenin içi: neden, Logo'daki kalemler ve eksiği açan sayfalar.
// kalemDegisti: kalemde CORE'a al ya da Eşleştir bitince satırın eksikleri yeniden hesaplatılır (4540).
// 4605: cari CORE'da yoksa firma eylemleri (Firmayı CORE'a al, Eşleştir) burada; tablonun İşlem sütunu bu pencereyi açar.
export function AynaAyrintisi({ tur, a, kalemDegisti, firmaDegisti }: {
  tur: LogoOtomatikAlmaTuru;
  a: LogoAynaSatiri & { gecmis?: boolean; talepEden?: string | null | undefined; projeKodu?: string | null | undefined; coreFirma?: { id: number; ad: string } | null | undefined };
  kalemDegisti?: () => void; firmaDegisti?: () => void;
}) {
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
      {t.firma !== null && a.coreFirma === null && a.cariKodu !== null && (
        <section className="tc-ayna-firma-eylem" aria-label={`${t.firma} CORE'da yok`}>
          <p>{`${t.firma} ${a.firmaAdi ?? ''} (Logo ${a.cariKodu}) CORE'da yok. CORE'a alın ya da CORE'daki firmayla eşleştirin.`}</p>
          <FirmaLogoCariEylemleri kod={a.cariKodu} tur={t.firma === 'Müşteri' ? 'musteri' : 'tedarikci'} {...(firmaDegisti ? { bitti: () => { firmaDegisti(); } } : {})} />
        </section>
      )}
      <dl className="tc-ayna-kunye">
        <div><dt>Logo no</dt><dd>{a.logoNo}</dd></div>
        <div><dt>Tarih</dt><dd>{tarihMetni(a.tarih)}</dd></div>
        {t.firma !== null && <div><dt>{`${t.firma} kodu`}</dt><dd>{a.cariKodu ?? '—'}</dd></div>}
        {t.firma !== null && <div><dt>{`${t.firma} adı`}</dt><dd>{a.firmaAdi ?? '—'}</dd></div>}
        {t.firma !== null && <div><dt>Net</dt><dd>{aynaParaMetni(a.net, a.paraBirimi)}</dd></div>}
        {t.firma === null && <div><dt>Talep eden</dt><dd>{a.talepEden ?? '—'}</dd></div>}
        {t.firma === null && a.projeKodu != null && <div><dt>Proje</dt><dd>{a.projeKodu}</dd></div>}
      </dl>
      {a.satirlar.length > 0 && <AynaKalemTablosu a={a} {...(kalemDegisti ? { kalemDegisti } : {})} />}
    </div>
  );
}

// 4667: Logo talep satırı türü 4 hizmettir; hizmet satırında malzeme kartı Logo'dan alınmaz (Logo malzeme geçişi yalnız malzeme kartı açar).
const LOGO_HIZMET_SATIRI = 4;
// 4552: fişin kalemleri (tablodaki açılır satır ve yan pencere aynı): Logo kodu, ad, açıklama, miktar, birim fiyat ve CORE kartı.
// Kartı CORE'da olmayan kalemde CORE'a al ve Eşleştir (malzemeler.yaz); açıklama ve fiyat hiç yoksa sütun çizilmez.
// eylemsiz: belge ya da satır artık tamamlanamıyorsa (iptal, kapanmış sipariş) kart eylemleri çizilmez.
export function AynaKalemTablosu({ a, kalemDegisti, eylemsiz = false }: { a: Pick<LogoAynaSatiri, 'satirlar' | 'paraBirimi'>; kalemDegisti?: () => void; eylemsiz?: boolean }) {
  const aciklama = a.satirlar.some((s) => s.aciklama != null && s.aciklama !== '');
  const fiyat = a.satirlar.some((s) => s.birimFiyat !== null);
  return (
    <div className="tc-ayna-kaydir">
      <table className="tc-ayna-satirlar">
        <thead>
          <tr>
            <th>Logo kodu</th><th>Ad</th>{aciklama && <th>Açıklama</th>}<th className="tc-ayna-sag">Miktar</th>
            {fiyat && <th className="tc-ayna-sag">Birim fiyat</th>}<th>CORE kartı</th>
          </tr>
        </thead>
        <tbody>{a.satirlar.map((s, i) => (
          <tr key={`${s.kod ?? ''}-${String(i)}`}>
            <td data-baslik="Logo kodu">
              <span className="tc-ayna-kod">
                <span>{s.kod ?? '—'}</span>
                {s.satirTuru === LOGO_HIZMET_SATIRI && <Rozet ton="bilgi">Hizmet</Rozet>}
                {s.satirTuru != null && s.satirTuru !== 0 && s.satirTuru !== LOGO_HIZMET_SATIRI && <Rozet ton="pasif">{`Tür ${String(s.satirTuru)}`}</Rozet>}
              </span>
            </td><td data-baslik="Ad">{s.ad ?? '—'}</td>
            {aciklama && <td data-baslik="Açıklama">{s.aciklama ?? '—'}</td>}
            <td className="tc-ayna-sag" data-baslik="Miktar">{aynaMiktarMetni(s) ?? '—'}</td>
            {fiyat && <td className="tc-ayna-sag" data-baslik="Birim fiyat">{aynaParaMetni(s.birimFiyat, a.paraBirimi)}</td>}
            <td data-baslik="CORE kartı">
              <span className="tc-ayna-kalem-eksik">
                <KalemKarti k={s} />
                {!eylemsiz && kartYokMu(s.eksik) && s.kod !== null && s.satirTuru !== LOGO_HIZMET_SATIRI && <MalzemeLogoKalemEylemleri kod={s.kod} {...(kalemDegisti ? { bitti: kalemDegisti } : {})} />}
              </span>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export const basHarf = (m: string): string => `${m.charAt(0).toLocaleUpperCase('tr')}${m.slice(1)}`;
