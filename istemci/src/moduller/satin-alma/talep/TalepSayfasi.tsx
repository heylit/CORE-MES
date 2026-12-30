// 4414: Talepler'de talebe basınca listenin yerine gelen talep sayfası: başlık ve özet, sayılı adım şeridi, altta Kalemler, Teklifler,
// Siparişler ve Geçmiş (hepsi ortak Tablo). Firma, fiyat, tutar ve onay notu sunucudan yalnız satın almaya gelir (öteki okuyucuda alan null).
import { EmirIptaliBandi } from './EmirIptali.tsx';
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { KAPANIS_ADLARI, siparisKapanisi, statuKapanisi, TALEP_KAPANIS_ADLARI } from '#paylasilan/siparis-kapanisi.ts';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { Talebim, TalepSureci as Surec } from '#paylasilan/sozlesme/satin-alma.ts';
import { AsamaSeridi, BilgiListesi, Dugme, DurumKutusu, GitBaglantisi, LogodanIsareti, Rozet, SayfaBasligi, Sekmeler, Simge, Tablo, type Sekme, type Sutun } from '../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { useYetkiVarMi } from '../fiyat-yetkisi.ts';
import { talepEylemi } from './eylem-adresi.ts';
import { kalemNerede, miktarMetni } from './nerede.ts';
import { seritBilgisi, verilecekOnay } from './onay-adimlari.ts';
import { ADIMLAR, ADIM_SIRASI, ONAYLI_ADIMLAR, DURUM, SURE, anahtarlar, cagri, gunYaz, talepMusteriTermini } from './ortak.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { CIZIM_CAPASI, TalepCizimleri } from './Cizimler.tsx';
import { SartliAlternatifler } from './SartliAlternatifler.tsx';
import { Beklenen, MusteriTermini, Noktalar } from './KalemHucreleri.tsx';
import { KALEM_EK_SUTUNLARI, KARSILIK_SUTUNU, KartAyrintisi, UYGULANACAK, kalemBagSutunlari, uygulananMetni, type Duzenleme } from './KalemSutunlari.tsx';
import { SiparisinLogoEksikleri } from '../../logo/disari.ts';
import { SATIN_ALMA_OKUR, TalepDurumu, kalemOzeti, logoEklemeDurumu } from './TalepListesi.tsx';
import { Merkez } from '../ekran/Merkez.tsx';
import { OncekiAlimlar } from './OncekiAlimlar.tsx';
import { SatinAlmaBantlari, satinAlmaMenusu, useSatinAlmaTalebi } from './SatinAlmaIslemleri.tsx';
import { alternatifSiniriSutunu, satinAlmaKalemleri } from './satin-alma-kalemi.tsx';
import { useOnayKaldirma } from './OnayKaldirma.tsx';
import { ONAY_KARARI_YERI, TalepOnayKarari, TalepOnayiBandi } from './TalepOnayiBandi.tsx';

type Bolum = 'kalemler' | 'teklifler' | 'siparisler' | 'onceki' | 'gecmis';
type Kalem = Talebim['kalemler'][number];
type Firma = NonNullable<Surec['teklifler']>['firmalar'][number];
type SiparisSatiri = Surec['siparisler'][number]['satirlar'][number] & { siparis: Surec['siparisler'][number] };
type Olay = Surec['gecmis'][number];

// Şerit talebin bugünkü adımıdır: sipariş verildiyse Sipariş biter, Teslim sürer (ADIM_SIRASI'nda sipariş adımı sıradadır).
const SERIT_SIRASI: Record<Talebim['durum'], number | null> = { ...ADIM_SIRASI, siparis_verildi: 4 };
const TESLIM: Record<Surec['siparisler'][number]['teslimDurumu'], { metin: string; ton: 'bilgi' | 'uyari' | 'tamam' }> = {
  bekleniyor: { metin: 'Bekleniyor', ton: 'bilgi' }, kismi: { metin: 'Kısmi geldi', ton: 'uyari' }, tamam: { metin: 'Geldi', ton: 'tamam' },
};
const OLAY: Record<Olay['olay'], string> = {
  acildi: 'Talep açıldı', onaya_gitti: 'Onaya gönderildi', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi', teklif_istendi: 'Teklif istendi',
  fiyat_geldi: 'Fiyat geldi', siparis_verildi: 'Sipariş verildi', mal_kabul: 'Mal kabul', iptal: 'İptal edildi', iptal_geri: 'İptal geri alındı', onay_kaldirildi: 'Onayı kaldırıldı', not: 'Not',
};
const sayi = (m: string | null | undefined) => (m === null || m === undefined ? 0 : Number(m));
const zamanYaz = (z: string) => (z.length <= 10 ? gunYaz(z) : new Date(z).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
const tutarYaz = (t: string | null, pb: string | null) => (t === null ? null : `${Number(t).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${pb ?? ''}`.trim());
const miktar = (m: string | null, birim: string) => (m === null ? null : `${miktarMetni(m)} ${birim}`);
const kalanMetni = (m: string | null, g: string | null | undefined, birim: string, kapandi = false) => (m === null ? null : `${miktarMetni(String(Math.max(0, sayi(m) - sayi(g))))} ${birim}${kapandi && sayi(m) > sayi(g) ? ', kapatıldı' : ''}`);
// Teslim durumu satır satırdır: siparişin bir kalemi gelmiş, öteki beklenebilir.
const satirTeslimi = (r: { miktar: string; gelen: string | null }): Surec['siparisler'][number]['teslimDurumu'] =>
  (sayi(r.gelen) <= 0 ? 'bekleniyor' : sayi(r.gelen) >= sayi(r.miktar) ? 'tamam' : 'kismi');
// 5692: kapatılan siparişin gelmeyen satırı beklenmez; tamamı gelen satır gelmiştir.
function SatirTeslimi({ r }: { r: SiparisSatiri }) {
  const teslim = satirTeslimi(r);
  const kapanis = r.siparis.satirlar.length === 1 ? r.siparis.kapanis ?? null
    : siparisKapanisi({ kapatildi: !!r.siparis.kapanis, tamGeldi: teslim === 'tamam', teslimVar: teslim === 'kismi' });
  return kapanis === null ? <Rozet ton={TESLIM[teslim].ton}>{TESLIM[teslim].metin}</Rozet> : <Rozet ton="pasif">{KAPANIS_ADLARI[kapanis]}</Rozet>;
}
const adres = (t: Talebim, bolum: 'quotes' | 'order') => `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}&bolum=${bolum}`;

// Adımların altındaki sayılar: kalem, teklif, onay, sipariş ve teslim (gelen kalem) sayısı.
// 4665: onay bekleyen talepte ilk adım talep onayıdır (satın alma henüz almadı, teklif istenmez).
const ONAY_BEKLEYEN_ADIMLAR = ['Talep onayı', ...ADIMLAR.slice(1)];
function adimBilgisi(t: Talebim, s: Surec | undefined): (string | null)[] {
  const n = t.kalemler.length;
  const tam = t.kalemler.filter((k) => k.miktar !== null && sayi(k.gelenMiktar) >= sayi(k.miktar)).length;
  const kismi = t.kalemler.filter((k) => sayi(k.gelenMiktar) > 0 && sayi(k.gelenMiktar) < sayi(k.miktar)).length;
  const kapanis = statuKapanisi(t.statu);
  const onay = s?.gecmis.find((g) => g.olay === 'onaylandi' || g.olay === 'reddedildi');
  // Onayı kaldırılan talepte yapılmış adımlar silinmez, durur.
  const durdu = (m: string | null) => (m !== null && t.onayiKaldirildi ? `${m} · durdu` : m);
  return [
    t.onayiKaldirildi ? 'Onayı kaldırıldı' : `${String(n)} kalem`,
    durdu(t.teklifOzeti ? `${String(t.teklifOzeti.soruldu)} firma · ${String(t.teklifOzeti.fiyatVeren)} fiyat` : null),
    onay && !t.onayiKaldirildi ? OLAY[onay.olay] : null,
    (t.siparisler ?? []).length > 0 ? `${String((t.siparisler ?? []).length)} sipariş` : null,
    kapanis !== null ? KAPANIS_ADLARI[kapanis] : tam + kismi > 0 ? `${String(tam)}/${String(n)} kalem geldi${kismi > 0 ? ` · ${String(kismi)} kısmi` : ''}` : null,
  ];
}

// Hiç mal gelmeden kapatılan talebin süreci Teslim'de durur; bir kısmı geldiyse adım biter, altında kalanın kapatıldığı yazar.
const teslimsizBitti = (t: Talebim): boolean => statuKapanisi(t.statu) === 'gelmeden';
// Onay adımları bilinen talebin şeridi: 1. ve 2. onay ayrı adımdır; beklenmeyen ya da gerekmeyen 1. onay yapılmış sayılmaz.
function onayliSerit(t: Talebim, s: Surec | undefined, { planlama, onay }: NonNullable<Talebim['onayAdimlari']>) {
  const onayda = t.durum === 'talep_onayda';
  const planlamada = onayda && ['bekliyor', 'ret', 'kaldirildi'].includes(planlama.hal);
  return {
    asamalar: ONAYLI_ADIMLAR, sira: onayda ? (planlamada ? 0 : 1) : t.durum === 'taslak' ? 2 : (SERIT_SIRASI[t.durum] ?? 0) + 1,
    bilgi: [seritBilgisi(planlama), seritBilgisi(onay), ...adimBilgisi(t, s).slice(1)],
    atlanan: planlama.hal === 'gerekmedi' || planlama.hal === 'beklenmedi' ? [0] : [], durdu: planlama.hal === 'ret' ? 0 : onay.hal === 'ret' ? 1 : teslimsizBitti(t) ? ONAYLI_ADIMLAR.length - 1 : null,
  };
}

function Kalemler({ t, r, satinAlma, cizimEkler, cizimNotu }: { t: Talebim; r: PurchaseRequest | null; satinAlma: boolean; cizimEkler: boolean; cizimNotu: boolean }) {
  // Teklif sayfasındaki çizim bağlantısı talebin çizim bölümünü açar.
  const capada = useLocation().hash === CIZIM_CAPASI;
  const cizimeIn = useCallback((el: HTMLDivElement | null) => { if (capada && el !== null) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); } }, [capada]);
  const sutunlar: Sutun<Kalem>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, kartta: true, hucre: (k) => k.ad },
    // Bugünkü kalem tablosunun bilgisi (işlenen malzeme, fason adım, karşılık, emir, kabul, not, alternatif): bütün kalemlerde boşsa gizli.
    ...kalemBagSutunlari(t.benim === true || r !== null),
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => miktar(k.miktar, k.birim) },
    KARSILIK_SUTUNU,
    { anahtar: 'gelen', baslik: 'Gelen', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => miktar(k.gelenMiktar ?? null, k.birim) },
    { anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => (k.gelenMiktar == null ? null : kalanMetni(k.miktar, k.gelenMiktar, k.birim, !!k.kapanis)) },
    { anahtar: 'istenen', baslik: 'İhtiyaç tarihi', kirilmaz: true, kartta: true, hucre: (k) => gunYaz(k.ihtiyacTarihi ?? t.ihtiyacTarihi) },
    { anahtar: 'musteri', baslik: 'Sipariş termini', kartta: true, bossaGizle: true, csv: (k) => (k.musteriTermini === undefined ? null : gunYaz(k.musteriTermini)),
      hucre: (k) => (k.musteriTermini === undefined ? null : <MusteriTermini termin={k.musteriTermini} ihtiyac={k.ihtiyacTarihi ?? t.ihtiyacTarihi} />) },
    { anahtar: 'nerede', baslik: 'Nerede', kirilmaz: true, kartta: true, kartTamSatir: true, hucre: (k) => <Noktalar n={kalemNerede(t, k)} /> },
    { anahtar: 'beklenen', baslik: 'Beklenen geliş', kirilmaz: true, kartta: true, hucre: (k) => <Beklenen n={kalemNerede(t, k)} /> },
    ...KALEM_EK_SUTUNLARI,
    ...(r ? [alternatifSiniriSutunu(r)] : []),
  ];
  const sartlilar = t.benim ? t.kalemler.filter((k) => (k.sartliAlternatifler ?? []).length > 0) : [];
  return (
    <div className="sa-ts-bolum sa-ts-kalemler">
      <Tablo etiket={`${t.no} kalemleri`} kip="kayit" sutunlar={sutunlar} satirlar={satinAlmaKalemleri(t.kalemler, r)} satirAnahtari={(k) => k.id ?? k.ad}
        ayrinti={(k) => (k.malzeme ? <KartAyrintisi m={k.malzeme} ad={k.ad} /> : null)} />
      {/* Kendi talebinde bugünkü ayrıntı aynen: şartlı alternatif onayı ve çizimler (başkasının talebinde yok; çizim 3442-2). Satın alma çizimi her talepte görür. */}
      {sartlilar.map((k) => (
        <div key={k.id ?? k.ad} className="sa-talep-sartli-kalem"><span className="sa-talep-not">{k.ad}</span><SartliAlternatifler talepId={t.id} kalem={k} /></div>
      ))}
      {(t.benim || satinAlma) && <div className="sa-talep-cizim-blok" ref={cizimeIn} tabIndex={-1}><TalepCizimleri talepId={t.id} yazabilir={cizimEkler} gorunum={satinAlma ? 'satin-alma' : 'talep'} />
        {cizimNotu && <p className="sa-talep-not">Talep onaylı. Çizim eklemek ya da kaldırmak için önce onayı kaldırın.</p>}</div>}
    </div>
  );
}

function Teklifler({ t, s, satinAlma }: { t: Talebim; s: Surec; satinAlma: boolean }) {
  const o = s.teklifler;
  if (!o) return <p className="sa-talep-not">Henüz teklif istenmedi.</p>;
  const sutunlar: Sutun<Firma>[] = [
    { anahtar: 'firma', baslik: 'Firma', kes: true, kartta: true, hucre: (f) => f.ad ?? `Firma ${String(f.sira)}` },
    { anahtar: 'gonderim', baslik: 'Soruldu', kirilmaz: true, kartta: true, hucre: (f) => gunYaz(f.gonderim) },
    { anahtar: 'fiyat', baslik: 'Fiyat', kirilmaz: true, kartta: true, kartRozet: true, hucre: (f) => (f.fiyatVerdi ? <Rozet ton="tamam">Verdi</Rozet> : <Rozet ton="pasif">Bekleniyor</Rozet>) },
    { anahtar: 'tarih', baslik: 'Teklif günü', kirilmaz: true, kartta: true, hucre: (f) => gunYaz(f.teklifTarihi) },
    { anahtar: 'secim', baslik: 'Seçim', kirilmaz: true, kartta: true, bossaGizle: true, hucre: (f) => (f.secildi ? <Rozet ton="bilgi">Seçildi</Rozet> : null) },
    { anahtar: 'toplam', baslik: 'Toplam', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, bossaGizle: true, hucre: (f) => tutarYaz(f.toplam, f.paraBirimi) },
  ];
  return (
    <div className="sa-ts-bolum">
      <Tablo etiket={`${o.rfqNo ?? t.no} teklifleri`} kip="kayit" sutunlar={sutunlar} satirlar={o.firmalar} satirAnahtari={(f) => f.sira} />
      {!s.satinAlmaGorur && <p className="sa-talep-not sa-ts-kilit"><Simge ad="lock" boyut="k" /> Firma adı ve fiyat satın almada görünür.</p>}
      {satinAlma && <GitBaglantisi to={adres(t, 'quotes')}>Satın almada teklifleri aç</GitBaglantisi>}
    </div>
  );
}

function Siparisler({ t, s, satinAlma }: { t: Talebim; s: Surec; satinAlma: boolean }) {
  if (s.siparisler.length === 0) return <p className="sa-talep-not">Henüz sipariş verilmedi.</p>;
  // Satır sipariş satırıdır: bir siparişin her kalemi ayrı satırda, gelen ve kalan kendi sütununda.
  const satirlar: SiparisSatiri[] = s.siparisler.flatMap((x) => x.satirlar.map((r) => ({ ...r, siparis: x })));
  const sutunlar: Sutun<SiparisSatiri>[] = [
    { anahtar: 'no', baslik: 'Sipariş no', mono: true, kirilmaz: true, kartta: true,
      hucre: (r) => (r.siparis.no === null ? null : satinAlma ? <Link className="sa-tl-bag" to={adres(t, 'order')}>{r.siparis.no}</Link> : r.siparis.no) },
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, kartta: true, hucre: (r) => r.kalem },
    { anahtar: 'miktar', baslik: 'Sipariş', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (r) => miktar(r.miktar, r.birim) },
    { anahtar: 'gelen', baslik: 'Gelen', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (r) => miktar(r.gelen, r.birim) },
    { anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (r) => kalanMetni(r.miktar, r.gelen, r.birim, !!r.siparis.kapanis) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, kartta: true, hucre: (r) => gunYaz(r.termin ?? r.siparis.termin) },
    { anahtar: 'durum', baslik: 'Teslim', kirilmaz: true, kartRozet: true, hucre: (r) => <SatirTeslimi r={r} /> },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', kes: true, kartta: true, bossaGizle: true, hucre: (r) => r.siparis.tedarikci },
    { anahtar: 'tutar', baslik: 'Sipariş tutarı', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, bossaGizle: true, hucre: (r) => tutarYaz(r.siparis.tutar, r.siparis.paraBirimi) },
  ];
  return (
    <div className="sa-ts-bolum">
      <Tablo etiket={`${t.no} siparişleri`} kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(r) => `${r.siparis.no ?? ''}:${r.kalem}`} />
      {!s.satinAlmaGorur && <p className="sa-talep-not sa-ts-kilit"><Simge ad="lock" boyut="k" /> Tedarikçi ve tutar satın almada görünür.</p>}
    </div>
  );
}

function Gecmis({ t, s }: { t: Talebim; s: Surec }) {
  const sutunlar: Sutun<Olay>[] = [
    { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, kartta: true, hucre: (g) => zamanYaz(g.zaman) },
    { anahtar: 'olay', baslik: 'Olay', kirilmaz: true, kartta: true, hucre: (g) => <b>{OLAY[g.olay]}</b> },
    { anahtar: 'kisi', baslik: 'Kişi', kes: true, kartta: true, hucre: (g) => g.kisiAdi },
    { anahtar: 'ayrinti', baslik: 'Ayrıntı', kes: true, kartta: true, bossaGizle: true, hucre: (g) => g.ayrinti },
  ];
  return <Tablo etiket={`${t.no} geçmişi`} kip="kayit" sutunlar={sutunlar} satirlar={s.gecmis} satirAnahtari={(g) => `${g.zaman}:${g.olay}`} bosMesaj="Kayıt yok." />;
}

// 4665: `geriEtiketi` sayfaya gelinen listeyi söyler (Onaylar'dan gelen "Onaylara dön"); talep onayı kararından sonra da `geri` çağrılır.
export function TalepSayfasi({ t, geri, duzenle, geriEtiketi = 'Taleplere dön' }: { t: Talebim; geri: () => void; duzenle: (t: Talebim, kip: Duzenleme) => void; geriEtiketi?: string }) {
  const satinAlma = useYetkiVarMi(SATIN_ALMA_OKUR) === true;
  const [bolum, bolumYaz] = useState<Bolum>('kalemler');
  const surec = useQuery({ queryKey: ['satin-alma', 'talep-sureci', t.id], queryFn: () => cagri.get('/satin-alma-taleplerim/:id/surec', { parametre: { id: t.id }, ...SURE }) });
  const sira = SERIT_SIRASI[t.durum];
  const s = surec.data;
  const musteriTermini = talepMusteriTermini(t);
  const siparisNolari = (t.siparisler ?? []).map((x) => x.no).filter((x): x is string => x !== null);
  const sekmeler: Sekme<Bolum>[] = [
    { anahtar: 'kalemler', baslik: 'Kalemler', simge: 'list', sayi: t.kalemler.length },
    { anahtar: 'teklifler', baslik: 'Teklifler', simge: 'tag', ...(t.teklifOzeti ? { sayi: t.teklifOzeti.soruldu } : {}) },
    { anahtar: 'siparisler', baslik: 'Siparişler', simge: 'cart', ...(siparisNolari.length ? { sayi: siparisNolari.length } : {}) },
    ...(satinAlma ? [{ anahtar: 'onceki' as const, baslik: 'Önceki alımlar', simge: 'lira' as const }] : []),
    { anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock', ...(s ? { sayi: s.gecmis.length } : {}) },
  ];
  const islemler = useOturum().data?.islemler ?? [];
  const yazar = islemler.includes('satin-alma.yaz');
  const git = useNavigate();
  const { r, hazir } = useSatinAlmaTalebi(t, satinAlma);
  // 4507 (madde 6): satın almayı yazan taslak talebi açınca işleme alınır; kimin sayılacağını sunucu belirler, ilk kayıt kalır.
  const istemci = useQueryClient();
  const incelenecek = t.durum === 'taslak' && t.inceleme != null && t.inceleme.zaman === null && yazar;
  useEffect(() => {
    if (!incelenecek) return;
    void cagri.post('/satin-alma-talepleri/:id/incele', { parametre: { id: t.id }, ...SURE })
      .then((c) => { if (c.islendi) void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }); })
      // Ağ hatasında kayıt yazılmaz; talep bir sonraki açılışta yeniden işleme alınır.
      .catch(() => undefined);
  }, [incelenecek, t.id, istemci]);
  // 4665: talep onayının kararı sayfanın onay bandındadır; başlıkta ikinci bir onay tuşu yoktur.
  const verilecek = verilecekOnay(t, islemler);
  const is = t.durum === 'talep_onayda' ? null : talepEylemi(t, islemler);
  const kararBandi = verilecek !== null ? <TalepOnayKarari t={t} sira={verilecek} hazir={surec.isSuccess} bitti={geri} /> : null;
  // 4417: adımın iş tuşu birincildir; kendi talebinde Düzenle ya da Güncelleme talebi ikinci sırada. 4469 (kullanıcı 14.12): ikinciler
  // sayfanın altında değil başlıkta, birincilin yanında durur.
  // 5124: satın alma onaysız talebi aynı formla düzenler; onaylı talepte önce menüden onay kaldırılır.
  const kendiDuzenler = t.duzenlenebilir === true;
  const onayKaldirma = useOnayKaldirma(t);
  const islemMenusu = [...onayKaldirma.ogeler, ...(r === null ? [] : satinAlmaMenusu(r, yazar))];
  const siparisSonrasi = t.durum === 'siparis_verildi' || t.durum === 'teslim_alindi';
  const cizimKapali = yazar && !kendiDuzenler && !siparisSonrasi && t.onayKaldirma !== undefined;
  // Notu yalnız sahibi ve satın alma görür (başkasının talebinde sunucu göndermez, merkezin kaydından gelir).
  const not = t.benim || satinAlma ? t.aciklama || r?.notes || null : null;
  // Hizmetin yapılacağı malzeme kalem tablosuna inmeden üst bilgide de okunur; çok kalemde ilk ikisi yazılır.
  const uygulananlar = [...new Set(satinAlmaKalemleri(t.kalemler, r).flatMap((k) => { const m = uygulananMetni(k); return m === null ? [] : [[m, k.parcaHali && parcaStatusuMetni(k.parcaHali)].filter(Boolean).join(' · ')]; }))];
  const eylemler = [
    ...(is ? [{ etiket: is.etiket, simge: is.simge, yap: () => { void git(is.adres); } }] : []),
    ...(!is && satinAlma && siparisNolari.length > 0 ? [{ etiket: 'Siparişi aç', simge: 'cart' as const, yap: () => { void git(adres(t, 'order')); } }] : []),
    ...(kendiDuzenler ? [{ etiket: 'Düzenle', simge: 'edit' as const, yap: () => duzenle(t, 'duzenle') }] : []),
    ...(t.benim && t.guncellenebilir ? [{ etiket: 'Güncelleme talebi aç', simge: 'layers' as const, yap: () => duzenle(t, 'guncelle') }] : []),
  ];
  return (
    <div className="sa-ts">
      <SayfaBasligi baslik={`${t.no} · ${t.baslik}`} geri={{ etiket: geriEtiketi, yap: geri }}
        alt={t.logodanAlindi === true ? <span className="sa-tl-durum"><LogodanIsareti /><TalepDurumu t={t} /></span> : <TalepDurumu t={t} />}
        eylemler={islemMenusu}
        {...(eylemler[0] ? { birincil: eylemler[0] } : {})}
        {...(eylemler.length > 1 ? { ek: eylemler.slice(1).map((e) => <Dugme key={e.etiket} simge={e.simge} onClick={e.yap}>{e.etiket}</Dugme>) } : {})} />
      {onayKaldirma.pencere}
      {/* Onayı kalkmış talepte sıradaki iş banttadır; telefonda bilgi listesinin altında kalmasın. */}
      {t.onayiKaldirildi && <TalepOnayiBandi t={t} />}
      <div className="sa-ts-bilgi">
      <BilgiListesi satirlar={[
        ['Talep eden', t.talepEdenAdi ?? null],
        ['Öncelik', t.oncelik === 'acil' ? <Rozet key="o" ton="hata" gorunum="cizgi">Acil</Rozet> : t.oncelik === 'dusuk' ? 'Düşük' : t.oncelik ? 'Normal' : null],
        ['İhtiyaç tarihi', gunYaz(t.ihtiyacTarihi)],
        ...(musteriTermini === null ? [] : [['Sipariş termini', <MusteriTermini key="m" termin={musteriTermini} ihtiyac={t.ihtiyacTarihi} />] as const]),
        // Talebin bağlı olduğu üretim emri (eski kısa listedeki "üretim emri" notu); emirsiz talepte satır yok.
        ...(t.uretimEmriNo ? [['Üretim emri', <span key="e" className="mono">{t.uretimEmriNo}</span>] as const] : []),
        // 4507: emirli talepte proje emirden gelir; etiket kaynağını söyler (değer tek satırda kalsın).
        ...(t.proje ? [[t.uretimEmriNo ? 'Proje (emirden)' : 'Proje', <span key="p" title={t.proje.ad}>{t.proje.kod} · {t.proje.ad}</span>] as const] : []),
        ['Kategori', t.kategori ?? null],
        ['Satın alma sorumlusu', t.satinAlmaSorumlusu?.ad ?? null],
        ...(not ? [['Talep notu', not] as const] : []),
        ...(t.durum === 'taslak' && t.inceleme ? [['İşleme alan', t.inceleme.inceleyenAdi
          ? `${t.inceleme.inceleyenAdi} · ${tarihSaatMetni(t.inceleme.zaman)}` : <span key="i" className="sa-talep-not">Henüz açılmadı</span>] as const] : []),
      ]} />
      <BilgiListesi satirlar={[
        ['Kalemler', kalemOzeti(t)],
        ...(uygulananlar.length > 0 ? [[UYGULANACAK, <b key="u">{uygulananlar.slice(0, 2).join(', ')}{uygulananlar.length > 2 ? ` ve ${String(uygulananlar.length - 2)} malzeme daha` : ''}</b>] as const] : []),
        ['RFQ no', t.rfqNo ? (satinAlma ? <Link key="r" className="sa-tl-bag mono" to={adres(t, 'quotes')}>{t.rfqNo}</Link> : <span key="r" className="mono">{t.rfqNo}</span>) : null],
        ['Sipariş no', siparisNolari.length ? <span key="s" className="mono">{siparisNolari.join(', ')}</span> : null],
      ]} />
      </div>
      <EmirIptaliBandi emirler={t.kalemler.flatMap((k) => (k.iptalEmirNo === undefined ? [] : [k.iptalEmirNo]))} siparisVerildi={t.durum === 'siparis_verildi'}
        bekleyenler={t.kalemler.flatMap((k) => (k.iptalBekleyen ?? []).map((x) => ({ ...x, miktar: Number(x.miktar) })))} />
      {t.durum === 'talep_onayda' && !t.onayiKaldirildi && (kararBandi === null ? <TalepOnayiBandi t={t} /> : ONAY_KARARI_YERI === 'ust' ? kararBandi : null)}
      {t.guncellemeGrubu && (
        <p className="sa-talep-not sa-ts-kilit">
          <Simge ad="layers" boyut="k" /> {t.guncellemeGrubu.find((x) => x.kok)?.id === t.id ? 'Güncellemeleri' : 'Güncelleme grubu'}:{' '}
          {t.guncellemeGrubu.filter((x) => x.id !== t.id).map((x) => `${x.no}${x.kok ? ' (ilk talep)' : ''} ${(x.kapanis ? TALEP_KAPANIS_ADLARI[x.kapanis] : DURUM[x.durum].metin).toLocaleLowerCase('tr-TR')}`).join(', ')}
        </p>
      )}
      {r !== null && <SatinAlmaBantlari r={r} yazar={yazar} />}
      {sira === null
        ? r === null && <p className="sa-talep-not"><Rozet ton="pasif">İptal</Rozet> Talep iptal edildi.</p>
        : <AsamaSeridi etiket={`${t.no} adımları`} {...(t.onayAdimlari ? onayliSerit(t, s, t.onayAdimlari) : { asamalar: t.durum === 'talep_onayda' ? ONAY_BEKLEYEN_ADIMLAR : ADIMLAR, sira, bilgi: adimBilgisi(t, s), durdu: teslimsizBitti(t) ? ADIMLAR.length - 1 : null })} />}
      <Sekmeler etiket={`${t.no} bölümleri`} sekmeler={sekmeler} secili={bolum} sec={bolumYaz} />
      {bolum === 'kalemler' && <Kalemler t={t} r={r} satinAlma={satinAlma} cizimEkler={kendiDuzenler || (yazar && t.durum !== 'iptal' && !cizimKapali)} cizimNotu={cizimKapali} />}
      {/* 4763: Logo talebinin eksiği yüzünden bu talebe girmemiş satırları ve Logo'da sonradan değişenler. */}
      {bolum === 'kalemler' && satinAlma && t.sayi !== undefined && <SiparisinLogoEksikleri tur="satin-alma-talebi" siparisId={t.sayi} durum={logoEklemeDurumu(t)} />}
      {bolum === 'onceki' && <OncekiAlimlar r={r} hazir={hazir} yazar={yazar} />}
      {bolum !== 'kalemler' && bolum !== 'onceki' && (surec.isPending ? <DurumKutusu durum="yukleniyor" />
        : surec.isError || !s ? <DurumKutusu durum="hata" mesaj="Talebin süreci okunamadı." yenile={() => void surec.refetch()} />
          : bolum === 'teklifler' ? <Teklifler t={t} s={s} satinAlma={satinAlma} />
            : bolum === 'siparisler' ? <Siparisler t={t} s={s} satinAlma={satinAlma} />
              : <Gecmis t={t} s={s} />)}
      {ONAY_KARARI_YERI === 'alt' && kararBandi}
      {satinAlma && <Merkez rol="buyer" sayfa="requests" yol="/satin-alma/talepler" gomulu={{ talepId: t.id, bitti: geri }} />}
    </div>
  );
}
