import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { FisCevabi, FislerCevabi, Hareket, HareketlerCevabi, MalzemeAyrintiCevabi, SepetCevabi, SepetSatiri, SepetTeslimCevabi, SepetTeslimEtCevabi, SepetTeslimEtGovdesi, StoktanDusGovdesi, TeslimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BaskaIsPenceresi, baskaIsOnayla, SoranSatirlar } from './BaskaIsOnayi.tsx';
import { elleNedenler, MusteriMali, nedenGovdesi, useMalinSahibi, type ElleNeden } from './MusteriMali.tsx';
import { belirsizMiktarVar, CIKIS_NEDENI, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { EmirSecici } from './EmirSecici.tsx';
import { KonumSecici, type KonumSecimi } from './KonumSecici.tsx';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { AkisSeridi, type AkisAdimi } from './Hazirlik.tsx';
import { hataMetni, korumaliPost, SayfaBasi, useIslem, useIzleyenGirdi, useStokKomutu } from './ortak.tsx';
import { SepeteEklePenceresi } from './SepeteEkle.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { kartFazlalari } from './okut-akisi.ts';
import { KartFazlasi } from './TasimaSepeti.tsx';
import './stok.css';
import { paneliAc } from './panel-olayi.ts';

function MiktarHucresi({ s }: { s: SepetSatiri }) {
  // Aynı malzeme yeniden eklenince satır büyür; eski adette kalan kutu odaktan çıkarken satırı eskiye döndürürdü.
  const [deger, setDeger, birak] = useIzleyenGirdi(miktarMetni(s.miktar).replace(/\./g, ''));
  const { komut } = useStokKomutu((g: { miktar: string }) => api.post<SepetCevabi>(`/stok/sepet/satirlar/${s.id}/degistir`, g), 'Miktar güncellendi.', birak);
  const kaydet = () => { const m = miktarGirdisi(deger); if (Number(m) !== Number(s.miktar) && (Number(m) > 0 || belirsizMiktarVar(m))) komut.mutate({ miktar: m }); };
  return <Girdi etiket={`Miktar ${s.malzemeAd ?? s.malzemeId}`} inputMode="decimal" value={deger} onChange={(e) => setDeger(e.target.value)} onBlur={kaydet} onKeyDown={(e) => { if (e.key === 'Enter') kaydet(); }} />;
}

// Okutmadan ekleme: kart katalogdan aranır, kaynak göz ve miktar sepete ekle penceresinde seçilir.
function MalzemeEkle() {
  const [kart, setKart] = useState('');
  const [acik, setAcik] = useState(false);
  const id = /^\d{1,9}$/.test(kart) ? Number(kart) : null;
  const a = useQuery({ queryKey: anahtarlar.ayrinti('malzeme', id ?? 0), queryFn: () => api.get<MalzemeAyrintiCevabi>(`/stok/malzemeler/${id}`), enabled: acik && id !== null });
  return (
    <div className="tc-stok-iki tc-stok-ekle-satir">
      <MalzemeSecici etiket="Malzeme ekle" deger={kart} degistir={setKart} />
      <div className="tc-stok-eylem"><Dugme tur="ikincil" simge="plus" disabled={id === null} yukleniyor={acik && a.isPending} onClick={() => setAcik(true)}>Ekle</Dugme></div>
      {acik && a.isError && <DurumKutusu durum="hata" mesaj={hataMetni(a.error)} />}
      {/* Statülü stok taşımaya kapalıdır (STK-S3). */}
      {acik && a.data && <SepeteEklePenceresi malzemeId={a.data.satir.malzemeId} ad={a.data.satir.ad ?? `Kart ${a.data.satir.malzemeId}`} bakiyeler={a.data.bakiyeler.filter((b) => b.statuId === null)}
        kapat={() => setAcik(false)} eklendi={() => setKart('')} />}
    </div>
  );
}

// Bütün satırlar tek nedenle düşer: iade yalnız sepette bizim malımız yokken seçilir.
function StoktanDusPenceresi({ satirlar, kapat }: { satirlar: readonly SepetSatiri[]; kapat: () => void }) {
  const yonlendir = useNavigate();
  const [neden, setNeden] = useState<ElleNeden>('uretime_sarf');
  const [emir, setEmir] = useState('');
  const [aciklama, setAciklama] = useState('');
  const sahibi = useMalinSahibi();
  const iade = satirlar.length > 0 && satirlar.every((x) => sahibi(x) !== null);
  const cikis = useStokKomutu((g: StoktanDusGovdesi) => korumaliPost<FisCevabi>('/stok/sepet/stoktan-dus', g).then((c) => { kapat(); void yonlendir(`/stok/fisler/${c.fis.id}`); return c; }), 'Stoktan düşüldü; fiş yazıldı.');
  return (
    <Pencere acik kapat={kapat} baslik="Stoktan düş" tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={cikis.komut.isPending} disabled={neden === 'uretime_sarf' && !emir}
        onClick={() => cikis.komut.mutate({ aciklama, ...nedenGovdesi(neden, aciklama), ...(neden === 'uretime_sarf' && emir ? { uretimEmriId: Number(emir) } : {}) })}>Stoktan düş</Dugme>}>
      <div className="tc-stok-form">
        <Secim etiket="Çıkış nedeni" value={neden} onChange={(e) => setNeden(e.target.value as ElleNeden)} secenekler={elleNedenler(iade)} />
        {neden === 'uretime_sarf' && <EmirSecici deger={emir} degistir={setEmir} zorunlu />}
        <Girdi etiket="Not" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
        <p className="tc-stok-not">Bütün satırlar tek işlemde düşülür; biri karşılanamazsa hiçbiri yazılmaz.</p>
      </div>
      {cikis.onayPenceresi}
    </Pencere>
  );
}

// Depo sepeti (soru 95 a): Malzeme · Teslim panelinde Sepet altında, yalnız stok.transfer olana. Satırlar kaldırılır, hepsi tek yere
// taşınır; satır başına yer ve stoktan düşme Taşı ekranındadır.
// Herkesin sepeti (Soru 133): okutulan kart satırı ya da malzeme kartı ve hedefiyle eklenir; Teslim et her satırı hedefine yolda gönderir.
// Raf yerine taşıma (Hepsini taşı) yalnız depo işidir.
export function DepoSepeti() {
  const depocu = useIslem('stok.transfer');
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [sonuc, setSonuc] = useState<SepetTeslimEtCevabi | null>(null);
  const [hepsi, setHepsi] = useState<KonumSecimi | null>(null);
  const [soranlar, setSoranlar] = useState<SepetTeslimEtCevabi['kalanlar']>([]);
  const { bildir } = useBildirim();
  const s = useQuery({ queryKey: [...anahtarlar.hepsi, 'sepet'], queryFn: () => api.get<SepetCevabi>('/stok/sepet') });
  const sil = useStokKomutu((g: { id: number }) => api.post<SepetCevabi>(`/stok/sepet/satirlar/${g.id}/sil`, {}), 'Satır kaldırıldı.');
  const tasi = useStokKomutu((g: TeslimGovdesi) => korumaliPost<SepetTeslimCevabi>('/stok/sepet/teslim-et', g), 'Taşındı; fiş yazıldı.', () => setHepsi(null));
  const kartiSoyle = useAcilanKartBildirimi('gidiyor');
  const gonder = useStokKomutu((g: SepetTeslimEtGovdesi) => korumaliPost<SepetTeslimEtCevabi>('/stok/sepet/gonder', g).then((c) => {
    setSonuc(c); setSoranlar(c.kalanlar.filter((k) => k.baskaIs !== undefined)); setKimlik(yeniIstekKimligi()); kartiSoyle(c.acilanKartlar);
    if (c.teslimler.length > 0) bildir('tamam', 'Teslim edildi; satırlar yolda.');
    return c;
  }), null);
  const satirlar = s.data?.satirlar ?? [];
  const fazlalar = kartFazlalari(satirlar);
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(s.error)} yenile={() => void s.refetch()} />;
  return (
    <div className="tc-stok-form">
      {sonuc && sonuc.kalanlar.length > 0 && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{sonuc.kalanlar.length} satır gönderilemedi: {sonuc.kalanlar.map((k) => k.neden).join(' · ')}</p>
      )}
      {satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Depo sepeti boş. Okutulan kartın satırını ya da malzemeyi sonuçtan sepete ekleyin." /> : (
        <ul className="tc-stok-isler tc-stok-teslim-liste tc-stok-depo-sepeti" aria-label="Sepetim">
          {satirlar.map((x) => (
            <li key={x.id} className="tc-stok-is tc-stok-teslim-satir">
              <div>
                <strong>{x.malzemeAd ?? `Kart ${x.malzemeId}`} · {miktarMetni(x.miktar)}</strong>
                <span className="tc-stok-mono">{x.kaynakKonumKod ?? 'En eski giriş'}{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}{x.refakat ? ` · kart ${x.refakat.etiket}` : ''}</span>
                <span>{x.hedef ? `Hedef: ${x.hedef.ad ?? x.hedef.kod}` : 'Hedef yok; Teslim et bu satırı göndermez'}</span>
                <MusteriMali malzemeId={x.malzemeId} partiId={x.partiId} />
                {Number(x.miktar) > Number(x.mevcut) && <Rozet ton="hata">Yetersiz stok</Rozet>}
                <KartFazlasi s={x} fazlalar={fazlalar} />
              </div>
              <div className="tc-stok-eylem">
                <Dugme tur="ikincil" simge="trash" onClick={() => sil.komut.mutate({ id: x.id })}>Kaldır</Dugme>
              </div>
            </li>
          ))}
        </ul>
      )}
      {/* 4595 a: emre giden lotun refakat kaydı Teslim et ile sunucuda açılır; sepette karta dönüştürme yoktur. */}
      {satirlar.length > 0 && (
        <div className="tc-stok-eylem">
          <Dugme tur="birincil" simge="upload" disabled={!satirlar.some((x) => x.hedef)} yukleniyor={gonder.komut.isPending}
            onClick={() => gonder.komut.mutate({ satirlar: satirlar.filter((x) => x.hedef).map((x) => ({ satirId: x.id })), kaynakKimligi: kimlik })}>Teslim et</Dugme>
        </div>
      )}
      {depocu && satirlar.length > 0 && (
        <>
          <KonumSecici elleHedef etiket="Hepsi nereye" deger={hepsi} degistir={setHepsi} />
          <div className="tc-stok-eylem">
            <Dugme tur="birincil" simge="truck" disabled={hepsi === null} yukleniyor={tasi.komut.isPending}
              onClick={() => hepsi && tasi.komut.mutate({ hedefKonumId: hepsi.id, satirHedefleri: [], aciklama: '' })}>Hepsini taşı</Dugme>
          </div>
        </>
      )}
      <BaskaIsPenceresi acik={soranlar.length > 0} yukleniyor={gonder.komut.isPending} vazgec={() => setSoranlar([])}
        onayla={() => gonder.komut.mutate({ satirlar: soranlar.map((k) => ({ satirId: k.satirId, baskaIsOnayi: baskaIsOnayla(k.baskaIs ?? []) })), kaynakKimligi: kimlik })}>
        <SoranSatirlar satirlar={soranlar.map((k) => { const x = satirlar.find((y) => y.id === k.satirId); return { id: k.satirId, ad: x?.malzemeAd ?? 'Kalem', neden: k.neden }; })} />
      </BaskaIsPenceresi>
      {sil.onayPenceresi}{tasi.onayPenceresi}{gonder.onayPenceresi}
    </div>
  );
}

// Taşı: malzemeyi okut ya da ara, her satıra nereye gideceğini seç (ya da hepsine tek yer), tek dokunuşla taşı.
// Satır hedefi sunucuya teslimde gider; her hedef için ayrı fiş yazılır.
// Sepet dışından tek tek yapılan taşımalar (Malzemeler, Okut) stok fişi değil hareket fişi yazar; Son fişler onları da gösterir.
// Akışın otomatik taşıması ve yerinde statü değişimi gösterilmez.
export function tekilTasimalar(l: readonly Hareket[], sinir = 8): Hareket[] {
  return l.filter((x) => x.fisId === null && !x.otomatik && x.hareketFisiNo != null && x.kaynakKonumKod !== x.hedefKonumKod).slice(0, sinir);
}

const TRANSFER_AKISI: readonly AkisAdimi[] = [
  { simge: 'scan', baslik: 'Ekle', alt: 'Okut ya da ara; Okut\'ta "Sepete ekle" dedikleriniz de buraya gelir' },
  { simge: 'pin', baslik: 'Nereye', alt: 'Satıra ya da hepsine tek yer seçin' },
  { simge: 'truck', baslik: 'Hepsini taşı', alt: 'Her yer için ayrı fiş yazılır' },
];

// 4470: Isler'den pencerede acilinca kendi basligi cizilmez.
export function Sepet({ gomulu = false }: { gomulu?: boolean } = {}) {
  const yonlendir = useNavigate();
  const cikabilir = useIslem('stok.cikis');
  const [dus, setDus] = useState(false);
  const [hepsi, setHepsi] = useState<KonumSecimi | null>(null);
  const [hedefler, setHedefler] = useState<Record<number, KonumSecimi>>({});
  const [aciklama, setAciklama] = useState('');
  const s = useQuery({ queryKey: [...anahtarlar.hepsi, 'sepet'], queryFn: () => api.get<SepetCevabi>('/stok/sepet') });
  const f = useQuery({ queryKey: anahtarlar.liste('fisler', {}), queryFn: () => api.get<FislerCevabi>('/stok/fisler?sayfaBoyu=8') });
  const t = useQuery({ queryKey: anahtarlar.liste('tekil-tasimalar', {}), queryFn: () => api.get<HareketlerCevabi>('/stok/hareketler?tur=transfer&sayfaBoyu=30') });
  const tekiller = tekilTasimalar(t.data?.satirlar ?? []);
  const sil = useStokKomutu((g: { id: number }) => api.post<SepetCevabi>(`/stok/sepet/satirlar/${g.id}/sil`, {}), 'Satır kaldırıldı.');
  const tasi = useStokKomutu((g: TeslimGovdesi) => korumaliPost<SepetTeslimCevabi>('/stok/sepet/teslim-et', g).then((c) => {
    setHedefler({}); setAciklama('');
    if (c.fisler.length === 1) void yonlendir(`/stok/fisler/${c.fis.id}`);
    return c;
  }), 'Taşındı; fiş yazıldı.');
  const satirlar = s.data?.satirlar ?? [];
  // Önizlemedeki "Son teslim yerleri": son fişlerin tekil hedef konumları, tek dokunuşla "Hepsi nereye" olur.
  const sonYerler: KonumSecimi[] = [];
  for (const x of f.data?.satirlar ?? []) if (x.hedefKonumId !== null && x.hedefKonumKod && !sonYerler.some((y) => y.id === x.hedefKonumId) && sonYerler.length < 5) sonYerler.push({ id: x.hedefKonumId, etiket: x.hedefKonumKod });
  const hedefsiz = satirlar.filter((x) => !hedefler[x.id]).length;
  const hazir = satirlar.length > 0 && (hepsi !== null || hedefsiz === 0);
  const satirHedefi = (id: number, k: KonumSecimi | null) => setHedefler((h) => { const y = { ...h }; if (k) y[id] = k; else delete y[id]; return y; });
  const gonder = () => tasi.komut.mutate({
    ...(hepsi ? { hedefKonumId: hepsi.id } : {}),
    satirHedefleri: satirlar.flatMap((x) => (hedefler[x.id] ? [{ satirId: x.id, hedefKonumId: hedefler[x.id]!.id }] : [])),
    aciklama,
  });
  const sutunlar: Sutun<SepetSatiri>[] = [
    { anahtar: 'm', baslik: 'Malzeme', hucre: (x) => <span className="tc-stok-ad"><strong>{x.malzemeAd ?? `Kart ${x.malzemeId}`}</strong><span className="tc-stok-mono">{x.malzemeKod ?? ''}</span><MusteriMali malzemeId={x.malzemeId} partiId={x.partiId} /></span> },
    { anahtar: 'k', baslik: 'Nereden', hucre: (x) => (x.kaynakKonumKod ? <span className="tc-stok-mono">{x.kaynakKonumKod}{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}</span> : 'En eski giriş') },
    { anahtar: 'q', baslik: 'Miktar', hucre: (x) => <><MiktarHucresi s={x} />{Number(x.miktar) > Number(x.mevcut) && <Rozet ton="hata">Yetersiz stok</Rozet>}</> },
    { anahtar: 'h', baslik: 'Nereye', hucre: (x) => <KonumSecici elleHedef etiket={`Nereye ${x.malzemeAd ?? x.malzemeId}`} deger={hedefler[x.id] ?? null} degistir={(k) => satirHedefi(x.id, k)}
      // 3921-6: istekten sepete atılan satırın hedefi istasyondur; oraya taşıma değil teslim gider (yolda, karşı taraf alır).
      ipucu={hedefler[x.id] ? undefined : x.hedef?.istasyonId != null ? `Hedef: ${x.hedef.ad ?? x.hedef.kod} · Sepetim'den Teslim et` : hepsi ? `Boş kalırsa ${hepsi.etiket}` : undefined} /> },
    { anahtar: 'e', baslik: '', hucre: (x) => <Dugme tur="ikincil" simge="trash" onClick={() => sil.komut.mutate({ id: x.id })}>Kaldır</Dugme> },
  ];
  return (
    <section className="tc-stok">
      {!gomulu && <SayfaBasi baslik="Transfer" aciklama="Taşıyacağınız malzemeleri sepete ekleyin, her birine yer seçin, hepsini tek seferde taşıyın. Üretimden gelen istek için Malzeme istekleri."
        sag={<Dugme tur="birincil" simge="scan" onClick={() => paneliAc({ sekme: 'sepet', depoSepeti: true })}>Okutarak ekle</Dugme>} />}
      <AkisSeridi etiket="Nasıl çalışır" adimlar={TRANSFER_AKISI} />
      {s.isError && <DurumKutusu durum="hata" mesaj={hataMetni(s.error)} yenile={() => void s.refetch()} />}
      <Kart baslik={`Taşınacaklar${satirlar.length ? ` (${satirlar.length})` : ''}`}>
        <div className="tc-stok-form">
          <MalzemeEkle />
          {s.isPending ? <DurumKutusu durum="yukleniyor" /> : satirlar.length === 0
            ? <DurumKutusu durum="bos" mesaj="Sepetiniz boş. Sepet size aittir ve kaydedilir; sayfadan çıksanız da kalır. Malzemeyi okutun ya da yukarıdan arayın." />
            : <Tablo etiket="Taşınacaklar" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.id} />}
        </div>
      </Kart>
      {satirlar.length > 0 && (
        <Kart baslik="Nereye">
          <div className="tc-stok-form">
            <KonumSecici elleHedef etiket="Hepsi nereye" deger={hepsi} degistir={setHepsi} ipucu="Satırda yer seçilmediyse buraya taşınır." />
            {sonYerler.length > 0 && <div className="tc-stok-eylem" role="group" aria-label="Son teslim yerleri">
              <span className="tc-stok-not">Son yerler</span>{sonYerler.map((y) => <Dugme key={y.id} tur="ikincil" onClick={() => setHepsi(y)}>{y.etiket}</Dugme>)}
            </div>}
            <Girdi etiket="Not" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            <div className="tc-stok-eylem">
              <Dugme tur="birincil" simge="truck" disabled={!hazir} yukleniyor={tasi.komut.isPending} onClick={gonder}>Hepsini taşı</Dugme>
            </div>
            {/* Stoktan düşmek taşıma değildir; ana düğmenin yanında durunca ekranın işini bulandırıyordu. */}
            {cikabilir && <div className="tc-stok-eylem"><span className="tc-stok-not">Malzeme bir yere gitmiyor, tüketiliyorsa (sarf, hurda):</span><Dugme tur="ikincil" onClick={() => setDus(true)}>Stoktan düş</Dugme></div>}
            {!hazir && <p className="tc-stok-not">{hedefsiz} satırın yeri seçilmedi; satırda ya da "Hepsi nereye" alanında seçin.</p>}
            <p className="tc-stok-not">Bütün satırlar tek işlemde yazılır; biri karşılanamazsa hiçbiri yazılmaz. Her teslim yeri için ayrı fiş çıkar.</p>
          </div>
        </Kart>
      )}
      <Kart baslik="Son fişler">
        {f.data && f.data.satirlar.length === 0 && tekiller.length === 0 && <p className="tc-stok-not">Henüz fiş yok.</p>}
        <ul className="tc-stok-satirlar">
          {f.data?.satirlar.map((x) => (
            <li key={x.id}><Link to={`/stok/fisler/${x.id}`}><strong className="tc-stok-mono">{x.no}</strong></Link>
              <span className="tc-stok-not">{zamanMetni(x.zaman)} · {x.satirSayisi} hareket · {x.hedefKonumKod ?? (x.cikisNedeni ? CIKIS_NEDENI[x.cikisNedeni] : '')}</span></li>
          ))}
          {tekiller.map((x) => (
            <li key={`h${x.id}`}><Link to={`/stok?bolum=yapilanlar&metin=${encodeURIComponent(x.hareketFisiNo!)}`}><strong className="tc-stok-mono">{x.hareketFisiNo}</strong></Link>
              <span className="tc-stok-not">{zamanMetni(x.zaman)} · {x.malzemeAd ?? `Kart ${x.malzemeId}`} · {miktarMetni(x.miktar)} · {x.kaynakKonumKod ?? '—'} → {x.hedefKonumKod ?? '—'}</span></li>
          ))}
        </ul>
      </Kart>
      {dus && <StoktanDusPenceresi satirlar={satirlar} kapat={() => setDus(false)} />}
      {sil.onayPenceresi}{tasi.onayPenceresi}
    </section>
  );
}
