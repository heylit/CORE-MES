import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Toplanti, ToplantiIlgiliKaydi, ToplantiKapsami, ToplantiListesiCevabi, ToplantiOzeti } from '#paylasilan/sozlesme/toplantilar.ts';
import {
  GUNDEM_EN_COK, ILGILI_KAYIT_TUR_ADLARI, ILGILI_KAYIT_TURLERI, SABLON_TANIMLARI, TOPLANTI_DURUM_ADLARI, TOPLANTI_TUR_ADLARI, type IlgiliKayitTuru,
} from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { DurumKutusu, Kart, Rozet, Sekmeler, Simge, Tablo, Dugme, kayitIziSutunu, useIzgaraListesi, type Sutun, type TabloSuzgeci } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DURUM_TONU, gunMetni, konuYolu, saati, tarihi, zamanMetni } from './gosterim.ts';
import { ILGILI_KAYIT_SIMGESI } from './IlgiliKayitSecici.tsx';
import { ToplantiFormu } from './ToplantiFormu.tsx';
import './toplantilar.css';

// 4142-3 (md2 a): ana sayfa düz ızgaradır; ilgili kayıt sütunu ve üstte tür çipleri. Çip, o türde ilgili kaydı (ana ya da öteki)
// olan toplantıları bırakır; "Serbest" ilgili kaydı olmayanları. Gruplama yok.
type TurCipi = 'hepsi' | IlgiliKayitTuru | 'serbest';
const IZGARA = 'toplantilar-liste';

const ilgiliMetni = (i: ToplantiIlgiliKaydi): string =>
  `${ILGILI_KAYIT_TUR_ADLARI[i.tur]} ${i.id === null ? 'Kayıt gizli' : [i.no, i.ad].filter((x) => x !== null).join(' · ')}`;

function IlgiliHucresi({ ilgililer }: { ilgililer: readonly ToplantiIlgiliKaydi[] }) {
  if (ilgililer.length === 0) return <span className="tc-top-soluk">Serbest konu</span>;
  return (
    <ul className="tc-top-ilgili-liste">
      {ilgililer.map((i, n) => (
        <li key={`${i.tur}:${String(i.id ?? `gizli-${String(n)}`)}`} className="tc-top-ilgili" data-ana={i.ana ? '' : undefined}>
          <span title={ILGILI_KAYIT_TUR_ADLARI[i.tur]} aria-label={ILGILI_KAYIT_TUR_ADLARI[i.tur]} role="img"><Simge ad={ILGILI_KAYIT_SIMGESI[i.tur]} /></span>
          {i.id === null ? <span className="tc-top-soluk">Kayıt gizli</span> : (
            <span className="tc-top-ilgili-ad">
              {/* Satıra basmak toplantıyı açar; bağlantı yalnız kayda gider. */}
              <Link to={konuYolu(i.tur, i.id)} className="mono" onClick={(o) => { o.stopPropagation(); }}>{i.no ?? i.ad}</Link>
              {i.ad !== null && i.no !== null && <span className="tc-top-soluk"> {i.ad}</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// Izgarada 1280'de ilgili kayıt ve durum kaydırmadan görünsün: zaman gün adsız, başlık tek satırda kesilir (tamamı ipucunda),
// ilgili kayıt başlıktan hemen sonra (Arayüz 2 bakışı 4142-3).
const kisaZaman = (b: string, e: string): string => `${gunMetni(tarihi(b))} ${saati(b)}-${saati(e)}`;
const SUTUNLAR: Sutun<ToplantiOzeti>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', hucre: (t) => kisaZaman(t.baslangic, t.bitis), csv: (t) => zamanMetni(t.baslangic, t.bitis), mono: true, kirilmaz: true, sirala: true },
  {
    anahtar: 'baslik', baslik: 'Toplantı', hucre: (t) => <span className={t.durum === 'iptal' ? 'tc-top-cizik' : undefined}>{t.baslik}</span>,
    csv: (t) => (t.yer === null ? t.baslik : `${t.baslik} · ${t.yer}`), kes: true, kartta: true, sirala: true,
  },
  { anahtar: 'ilgili', baslik: 'İlgili kayıt', hucre: (t) => <IlgiliHucresi ilgililer={t.ilgililer} />, csv: (t) => t.ilgililer.map(ilgiliMetni).join('; '), kartta: true, kartTamSatir: true },
  { anahtar: 'durum', baslik: 'Durum', hucre: (t) => <Rozet ton={DURUM_TONU[t.durum]}>{TOPLANTI_DURUM_ADLARI[t.durum]}</Rozet>, csv: (t) => TOPLANTI_DURUM_ADLARI[t.durum], sirala: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (t) => (t.sablon === null ? TOPLANTI_TUR_ADLARI[t.tur] : SABLON_TANIMLARI[t.sablon].kisaAd) },
  // Toplantıyı açan, onun düzenleyenidir; ayrı sütunu yoktur.
  kayitIziSutunu((t) => t.iz),
  { anahtar: 'katilimci', baslik: 'Katılımcı', hucre: (t) => t.katilimciSayisi, hizala: 'sag', sirala: true },
  { anahtar: 'aksiyon', baslik: 'Açık aksiyon', hucre: (t) => t.acikAksiyon, hizala: 'sag', kartta: true, sirala: true },
];
// Zaman metni gün.ay biçimindedir; sıralama başlangıç anına göre.
const SIRA_DEGERLERI = { zaman: (t: ToplantiOzeti) => t.baslangic };

const turaUyar = (t: ToplantiOzeti, cip: TurCipi): boolean =>
  cip === 'hepsi' ? true : cip === 'serbest' ? t.ilgililer.length === 0 : t.ilgililer.some((i) => i.tur === cip);

// İptal edilen toplantı listede üstü çizili kalır ama yaklaşan sayısına girmez (TOP-5).
function turCipleri(hepsi: readonly ToplantiOzeti[], kapsam: ToplantiKapsami): TabloSuzgeci[] {
  const toplantilar = kapsam === 'yaklasan' ? hepsi.filter((t) => t.durum !== 'iptal') : hepsi;
  const say = (c: TurCipi) => toplantilar.filter((t) => turaUyar(t, c)).length;
  return [
    { deger: 'hepsi', baslik: `Tümü (${String(toplantilar.length)})` },
    ...ILGILI_KAYIT_TURLERI.map((tur) => ({ tur, n: say(tur) })).filter((o) => o.n > 0)
      .map(({ tur, n }) => ({ deger: tur, baslik: `${ILGILI_KAYIT_TUR_ADLARI[tur]} (${String(n)})`, simge: ILGILI_KAYIT_SIMGESI[tur] })),
    ...(say('serbest') > 0 ? [{ deger: 'serbest', baslik: `Serbest (${String(say('serbest'))})` }] : []),
  ];
}

// Yönetim sayfası (/toplantilar, ikinci menü yaklaşan ve geçmiş) ile katılımcının sayfası (/profil/toplantilarim, Profilim altı) aynı listedir;
// katılımcı kendi toplantılarını görür, yazma düğmesi yalnız `toplantilar.yaz` ile gelir (sunucunun izni).
export function Toplantilar({ kapsam: verilen, kok = '/toplantilar', yeni = false, rfqId, rfqMaddeleri }: {
  kapsam?: ToplantiKapsami; kok?: string; yeni?: boolean; rfqId?: number; rfqMaddeleri?: readonly string[];
}) {
  const git = useNavigate();
  const [secilen, secilenYaz] = useState<ToplantiKapsami>('yaklasan');
  const kapsam = verilen ?? secilen;
  const [formAcik, formAcikYaz] = useState(yeni);
  const liste = useQuery({
    queryKey: anahtarlar.liste(kapsam),
    queryFn: () => api.get<ToplantiListesiCevabi>(`/toplantilar?kapsam=${kapsam}`),
    placeholderData: keepPreviousData,
  });
  const [cip, cipYaz] = useState<TurCipi>('hepsi');
  const tumu = liste.data?.toplantilar;
  const cipler = useMemo(() => turCipleri(tumu ?? [], kapsam), [tumu, kapsam]);
  // Seçili türde toplantı kalmadıysa (kapsam değişti) çip "Tümü"ne düşer.
  const etkinCip: TurCipi = cipler.some((c) => c.deger === cip) ? cip : 'hepsi';
  const turlu = useMemo(() => (tumu ?? []).filter((t) => turaUyar(t, etkinCip)), [tumu, etkinCip]);
  const izgara = useIzgaraListesi({ anahtar: IZGARA, sutunlar: SUTUNLAR, satirlar: turlu, siraDegeri: SIRA_DEGERLERI });
  const izin = liste.data?.izinler;
  const ac = (id: number) => { void git(`${kok}/${String(id)}`); };

  return (
    <Kart
      baslik={kok === '/profil/toplantilarim' ? 'Toplantılarım' : kapsam === 'gecmis' ? 'Geçmiş toplantılar' : 'Yaklaşan toplantılar'} simge="calendar"
      sag={izin?.yaz === true && <Dugme tur="birincil" simge="plus" onClick={() => formAcikYaz(true)}>Toplantı ekle</Dugme>}
    >
      <div className="tc-top-icerik">
        {verilen === undefined && (
          <Sekmeler
            etiket="Toplantılar" secili={kapsam} sec={secilenYaz}
            sekmeler={[{ anahtar: 'yaklasan', baslik: 'Yaklaşan', simge: 'calendar' }, { anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock' }]}
          />
        )}
        {liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Toplantılar alınamadı')} yenile={() => { void liste.refetch(); }} />}
        {liste.data && (
          <Tablo
            etiket="Toplantılar" kip="kayit" sutunlar={SUTUNLAR} satirlar={izgara.satirlar} satirAnahtari={(t) => t.id} satirSec={(t) => ac(t.id)}
            izgara={izgara.izgara} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
            arac={{
              gorunum: izgara.gorunum, csv: { ad: 'toplantilar' },
              suzgec: { etiket: 'İlgili kayıt türü', secenekler: cipler, secili: etkinCip, sec: (d) => { cipYaz(d as TurCipi); } },
            }}
            bosMesaj={izgara.suzuluyor ? 'Sütun süzgeciyle eşleşen toplantı yok.' : kapsam === 'gecmis' ? 'Geçmiş toplantı yok' : 'Yaklaşan toplantı yok'}
            bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
          />
        )}
        {kapsam === 'gecmis' && <p className="tc-top-ipucu">Son 200 toplantı gösterilir.</p>}
      </div>
      {formAcik && izin?.yaz === true && (
        <ToplantiFormu toplanti={null} eposta={izin.eposta} rfqId={rfqId} rfqMaddeleri={rfqMaddeleri} kapat={() => formAcikYaz(false)} kaydedildi={(t: Toplanti) => { formAcikYaz(false); ac(t.id); }} />
      )}
    </Kart>
  );
}

export const YaklasanToplantilar = () => <Toplantilar kapsam="yaklasan" />;
export const GecmisToplantilar = () => <Toplantilar kapsam="gecmis" />;
// 3904-3: RFQ sayfası /toplantilar/yeni?rfq=<id> açar; konu o RFQ olur.
export function YeniToplanti() {
  const [ara] = useSearchParams();
  const rfq = Number(ara.get('rfq'));
  const rfqId = Number.isInteger(rfq) && rfq > 0 ? rfq : undefined;
  // 4057 a: "Toplantı planla" seçilen RFQ maddelerini &madde= ile getirir; bilinmeyen anahtarı sunucu düşürür.
  return <Toplantilar kapsam="yaklasan" yeni rfqId={rfqId} rfqMaddeleri={rfqId === undefined ? [] : ara.getAll('madde').slice(0, GUNDEM_EN_COK)} />;
}
export const Toplantilarim = () => <Toplantilar kok="/profil/toplantilarim" />;
