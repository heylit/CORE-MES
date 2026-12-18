import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type {
  AcilisAcGovdesi, AcilisIptalCevabi, AcilisIptalEngeli, AcilisIptalOzetiCevabi, AcilisBitirCevabi, AcilisBitirOzetiCevabi, AcilisBitirSatiri, AcilisKarti, AcilisKartlariCevabi, AcilisLogoFarkiCevabi, AcilisOturumu, AcilisSatirCevabi, AcilisSatirGovdesi, AcilisSatiri,
  AcilisSayimiCevabi, AcilisSayimlariCevabi, AcilisYeri, AcilisYerleriCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import {
  Dugme, FormEylemleri, FormHucre, FormIzgara, Girdi, Kart, Menu, OnayPenceresi, OzetSeridi, Pencere, Rozet, SayiKarti, Sekmeler, Tablo, useBildirim, useMalzemeLogoSecimi, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { AcilisTaslakKartlari } from './AcilisTaslakKartlari.tsx';
import { TekrarSayimlari } from './AcilisTekrar.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { AramaSecici } from './AramaSecici.tsx';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { KonumSecici, type KonumSecimi } from './KonumSecici.tsx';
import { hataMetni, korumaliPost, SayfaBasi, useIslem } from './ortak.tsx';
import './stok.css';

// 4596 B (tek ekran): depo sıfırdan sayılır. Her palet kendi lot no'sunu alır ve malzeme etiketiyle basılır; tedarikçi lotu ortak alandır,
// aynı lotun paletleri sırayla numaralanır. Onay bekleyen (Logo'dan alınmış taslak) kartın paleti sayılır ve basılır, kart onaylanınca stoğa girer.
const OTURUMLAR = [...anahtarlar.hepsi, 'acilis-sayimlari'] as const;
const oturumAnahtari = (id: number) => [...OTURUMLAR, id] as const;

interface Form { konum: KonumSecimi | null; arama: string; kart: AcilisKarti | null; tedarikciPartiNo: string; dokumNo: string; sertifikaNo: string; miktar: string }
// Sayım gün içinde sürer; satırda yalnız saat, gün oturum başlığındadır.
const SAAT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const BOS: Form = { konum: null, arama: '', kart: null, tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '', miktar: '' };

export function AcilisSayimi() {
  const [p, setP] = useSearchParams();
  // 4614: aynı depoda birden çok yer sayılabilir; adres sayımı kimliğiyle tutar (eski ?depo= bağlantısı o deponun tek açık sayımını açar).
  const sayimId = Number(p.get('sayim')) || null;
  const depoId = Number(p.get('depo')) || null;
  const o = useQuery({ queryKey: OTURUMLAR, queryFn: () => api.get<AcilisSayimlariCevabi>('/stok/acilis-sayimlari') });
  const acik = (o.data?.oturumlar ?? []).filter((x) => x.durum === 'acik');
  const depodaki = depoId === null ? [] : acik.filter((x) => x.depoId === depoId);
  const oturum = sayimId !== null ? acik.find((x) => x.id === sayimId)
    : depoId !== null ? (depodaki.length === 1 ? depodaki[0] : undefined)
      : acik.length === 1 ? acik[0] : undefined;
  // M9 kör sayım: Logo farkını yalnız sayım onaylayan görür; sayan sekmeyi görmez (uç da 403 verir).
  const farkGorur = useIslem('stok.sayim-onayla');
  // M7: sayımdan gelen onay bekleyen kartlar kart onaylayanındır; liste oturumdan bağımsızdır (bitmiş sayımın paletleri de bekler).
  const kartGorur = useIslem('malzemeler.onayla');
  const istenen = p.get('bolum');
  const bolum: 'sayim' | 'fark' | 'kartlar' = istenen === 'kartlar' && kartGorur ? 'kartlar' : istenen === 'fark' && farkGorur && oturum ? 'fark' : 'sayim';
  const sekmeler = [
    { anahtar: 'sayim' as const, baslik: 'Sayım', simge: 'pallet' as const },
    ...(oturum && farkGorur ? [{ anahtar: 'fark' as const, baslik: 'Logo farkı', simge: 'chart' as const }] : []),
    ...(kartGorur ? [{ anahtar: 'kartlar' as const, baslik: 'Onay bekleyen kartlar', simge: 'clock' as const }] : []),
  ];
  return (
    <section className="tc-stok tc-stok-isler">
      <SayfaBasi baslik="Açılış sayımı" alt={oturum ? <OturumBasligi o={oturum} /> : 'Raf, göz ya da depo sıfırdan sayılır; her palete etiket basılır.'}
        sag={oturum && farkGorur ? <OturumEylemleri oturum={oturum} /> : undefined} />
      {o.isError && <p role="alert">{hataMetni(o.error)}</p>}
      {sekmeler.length > 1 && (
        <Sekmeler etiket="Açılış sayımı bölümleri" secili={bolum} sec={(b) => setP((q) => { const y = new URLSearchParams(q); if (b === 'sayim') y.delete('bolum'); else y.set('bolum', b); return y; }, { replace: true })}
          sekmeler={sekmeler} />
      )}
      {bolum === 'kartlar' ? <AcilisTaslakKartlari />
        : o.data && !oturum ? <Baslat acik={acik} sec={(id) => setP({ sayim: String(id) }, { replace: true })} />
          : oturum && (bolum === 'fark' ? <LogoFarki oturumId={oturum.id} /> : <Sayim oturumId={oturum.id} />)}
    </section>
  );
}

const DURUM_METNI: Record<AcilisOturumu['durum'], string> = { acik: 'Sürüyor', bitti: 'Bitti', iptal: 'İptal' };
const DURUM_TONU: Record<AcilisOturumu['durum'], 'uyari' | 'tamam' | 'pasif'> = { acik: 'uyari', bitti: 'tamam', iptal: 'pasif' };
function OturumBasligi({ o }: { o: AcilisOturumu }) {
  return <span>{o.yer} · başladı {zamanMetni(o.acilis)} · <Rozet ton={DURUM_TONU[o.durum]}>{DURUM_METNI[o.durum]}</Rozet></span>;
}

const YER_TURU: Record<AcilisYeri['tur'], string> = { raf: 'Raf', goz: 'Göz', depo: 'Depo' };
// Harita rafı ile eski stok rafının kimlikleri ayrı sayılardır.
const yerAnahtari = (y: AcilisYeri) => `${y.tur}${y.haritaRafi ? '-h' : ''}:${String(y.id)}`;
// 4614: sayım yeri çoğunlukla raftır; tek arama rafı, gözü (rafsız alan dahil) ve depoyu (fabrika bölümü deposu dahil) bulur. Açık sayımı
// olan yer seçilince o sayım açılır (sunucu da aynı yeri döner).
function Baslat({ acik, sec }: { acik: AcilisOturumu[]; sec: (id: number) => void }) {
  const [metin, setMetin] = useState('');
  const [yer, setYer] = useState<AcilisYeri | null>(null);
  const q = metin.trim();
  const a = useQuery({ queryKey: [...OTURUMLAR, 'yer', q], queryFn: () => api.get<AcilisYerleriCevabi>(`/stok/acilis-yerleri?q=${encodeURIComponent(q)}`), enabled: q !== '' && yer === null });
  const yerler = yer !== null || q === '' ? [] : a.data?.yerler ?? [];
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const m = useMutation({
    mutationFn: (y: AcilisYeri) => korumaliPost<AcilisSayimiCevabi>('/stok/acilis-sayimlari', (y.tur === 'raf' ? (y.haritaRafi ? { haritaRafId: y.id } : { rafId: y.id }) : y.tur === 'goz' ? { konumId: y.id } : { depoId: y.id }) satisfies AcilisAcGovdesi),
    onSuccess: (c) => { void istemci.invalidateQueries({ queryKey: OTURUMLAR }); sec(c.oturum.id); },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const ipucu = yer !== null ? (yer.tur === 'raf' ? `${String(yer.gozSayisi)} göz; gözler arasında serbest geçilir.` : yer.tur === 'depo' ? 'Deponun bütün gözleri sayılır.' : 'Yalnız bu göz sayılır.')
    : q === '' ? 'Raf kodunu yazın ya da okutun; göz ya da depo da aranır.' : a.isPending ? 'Aranıyor…' : yerler.length === 0 ? 'Eşleşen yer yok.' : 'Listeden sayım yerini seçin.';
  return (
    <>
      {acik.length > 0 && (
        <Kart baslik="Süren sayımlar" simge="list">
          <div className="tc-stok-dugmeler">{acik.map((x) => <Dugme key={x.id} simge="check" onClick={() => sec(x.id)}>{x.yer}</Dugme>)}</div>
        </Kart>
      )}
      <Kart baslik="Sayımı başlat" simge="pallet">
        <p className="tc-stok-alt">Başlarken seçilen yerdeki stok kaydedilir; sayım bitince orada sayılmayan eski stok sıfırlanır. Başka yerlere dokunulmaz.</p>
        <FormIzgara>
          <FormHucre genislik="orta">
            <AramaSecici etiket="Sayım yeri" deger={metin} zorunlu ipucu={ipucu} yerTutucu="Örn. A12 ya da Kabul"
              degistir={(v) => { setMetin(v); if (yer !== null) setYer(null); }}
              secildi={(x) => { setMetin(''); setYer(yerler.find((y) => yerAnahtari(y) === x.deger) ?? null); }}
              secili={yer === null ? null : `${YER_TURU[yer.tur]} ${yer.tur === 'depo' ? yer.ad ?? yer.kod : `${yer.kod} · ${yer.depoKod}`}`}
              secenekler={yerler.map((y) => ({
                deger: yerAnahtari(y), baslik: `${YER_TURU[y.tur]} ${y.tur === 'depo' ? y.ad ?? y.kod : y.kod}`,
                alt: [y.tur === 'depo' ? y.kod : y.depoKod, y.tur === 'goz' ? y.ad : `${String(y.gozSayisi)} göz`, y.acikSayimId !== null ? 'sayım sürüyor' : null].filter(Boolean).join(' · '),
              }))} />
          </FormHucre>
        </FormIzgara>
        {/* Tek alanlı kısa kartta yapışkan eylem çubuğu 277'de alanı örtüyordu (Arayüz tur 3); düğme kart akışında durur. */}
        <div className="tc-stok-dugmeler">
          <Dugme tur="birincil" simge="check" disabled={yer === null || m.isPending} onClick={() => { if (yer) m.mutate(yer); }}>
            {yer?.acikSayimId != null ? 'Sayıma devam et' : 'Sayımı başlat'}
          </Dugme>
        </div>
      </Kart>
    </>
  );
}

function Sayim({ oturumId }: { oturumId: number }) {
  const q = useQuery({ queryKey: oturumAnahtari(oturumId), queryFn: () => api.get<AcilisSayimiCevabi>(`/stok/acilis-sayimlari/${oturumId}`) });
  const [form, setForm] = useState<Form>(BOS);
  const [kaynak, setKaynak] = useState(yeniIstekKimligi);
  const [iptalEdilecek, setIptalEdilecek] = useState<AcilisSatiri | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const basim = useDogrudanBasim('acilis-satiri');
  const git = useNavigate();
  const onaylar = useIslem('stok.sayim-onayla');
  // M10: "Göz bitince toplu bas" ayarında kayıt basmaz; seçili gözün basılmamış paletleri "Gözü bitir" ile tek seferde basılır.
  const toplu = q.data?.baskiKipi === 'goz';
  const gozId = form.konum?.id ?? null;
  const gozQ = useQuery({
    queryKey: [...oturumAnahtari(oturumId), 'goz', gozId],
    queryFn: () => api.get<AcilisSayimiCevabi>(`/stok/acilis-sayimlari/${oturumId}?konumId=${String(gozId)}`),
    enabled: toplu && gozId !== null,
  });
  const basilmamis = toplu && gozId !== null ? (gozQ.data?.satirlar ?? []).filter((s) => s.durum !== 'iptal' && !s.basildi) : [];
  // Yazıcısı olmayan cihazda kayıt sonrası basım atlanır (palet Basılacaklar'a düşmez); satırdaki Bas Etiket Merkezi'ni bu paletle açar.
  const bas = (s: AcilisSatiri, elle: boolean) => {
    if (basim.yazici) basim.bas([s.id], (gitti) => { if (gitti) void yenile(); });
    else if (elle) void git(`/etiket-merkezi?tur=acilis-satiri&id=${s.id}`);
    else bildir('bilgi', `Bu cihazda yazıcı yok; ${s.lotNo ?? 'palet'} etiketi satırdaki Bas ile Etiket Merkezi'nden basılır.`);
  };
  const yenile = () => istemci.invalidateQueries({ queryKey: OTURUMLAR });
  const goziBitir = () => {
    const idler = basilmamis.map((s) => s.id);
    if (idler.length === 0) return;
    if (basim.yazici) basim.bas(idler, (gitti) => { if (gitti) void yenile(); });
    else void git(`/etiket-merkezi?tur=acilis-satiri&id=${idler.join(',')}`);
  };
  const kaydet = useMutation({
    mutationFn: (g: AcilisSatirGovdesi) => korumaliPost<AcilisSatirCevabi>(`/stok/acilis-sayimlari/${oturumId}/satirlar`, g),
    onSuccess: (c) => {
      void yenile();
      if (!toplu) bas(c.satir, false);
      setKaynak(yeniIstekKimligi());
      // Aynı lotun sonraki paleti için göz, malzeme ve tedarikçi lotu kalır; "Yeni malzeme" lotu da temizler.
      setForm((f) => ({ ...f, miktar: '' }));
    },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const iptal = useMutation({
    mutationFn: (id: number) => korumaliPost<AcilisSatirCevabi>(`/stok/acilis-sayimi-satirlari/${id}/iptal`, {}),
    onSuccess: () => { void yenile(); setIptalEdilecek(null); },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const tekrarIste = useMutation({
    mutationFn: (sa: AcilisSatiri) => korumaliPost(`/stok/acilis-sayimi-satirlari/${sa.id}/tekrar-say`, {}),
    onSuccess: (_c, sa) => { void yenile(); bildir('tamam', `${sa.lotNo ?? 'Palet'} tekrar sayılacak; ilk sayan dışında biri kör sayar.`); },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const o = q.data?.oturum;
  const gonder = () => {
    if (form.konum === null || form.kart === null) return;
    kaydet.mutate({
      kaynakKimligi: kaynak, konumId: form.konum.id, malzemeId: form.kart.id, miktar: form.miktar.replace(',', '.'),
      tedarikciPartiNo: form.tedarikciPartiNo.trim() || null, dokumNo: form.dokumNo.trim() || null, sertifikaNo: form.sertifikaNo.trim() || null,
    });
  };
  const hazir = form.konum !== null && form.kart !== null && /^\d+([.,]\d+)?$/.test(form.miktar.trim()) && !kaydet.isPending;
  const sutunlar: Sutun<AcilisSatiri>[] = [
    // Saat lotun altındadır: ayrı sütun 1280'de sağa sabit İşlem sütununun altında kalıyordu.
    { anahtar: 'lot', baslik: 'Etiket (lot)', hucre: (s) => <div>{s.lotNo ?? '—'}<div className="tc-stok-alt">{SAAT.format(new Date(s.zaman))}</div></div>, csv: (s) => s.lotNo ?? '', mono: true, kirilmaz: true },
    { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (s) => <div>{s.malzemeAd ?? s.malzemeKod}<div className="tc-stok-alt">{s.malzemeKod ?? `#${s.malzemeId}`}</div></div>, csv: (s) => `${s.malzemeAd ?? ''} · ${s.malzemeKod ?? ''}`, kartta: true, kartTamSatir: true },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi lotu', hucre: (s) => (s.tedarikciPartiNo === null ? `Palet ${s.paletNo}` : `${s.tedarikciPartiNo} · Palet ${s.paletNo}`), kartta: true },
    { anahtar: 'goz', baslik: 'Raf gözü', hucre: (s) => s.konumKod, mono: true, kirilmaz: true, kartta: true },
    // M8: tekrar sayımı bekleyen paletin miktarı sayım onaylamayana dönmez (kör ikinci sayım).
    { anahtar: 'miktar', baslik: 'Miktar', hucre: (s) => (s.miktar === null ? <Rozet ton="bilgi">Tekrar sayımda</Rozet> : `${miktarMetni(s.miktar)} ${s.birim ?? ''}`.trim()), hizala: 'sag', kirilmaz: true, kartta: true },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <SatirDurumu s={s} />, kartTamSatir: true },
    {
      anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', csv: false,
      hucre: (s) => (s.durum === 'iptal' || o?.durum !== 'acik' ? <span /> : (
        <span className="tc-stok-dugmeler">
          <Dugme simge="printer" disabled={basim.basiyor} onClick={() => bas(s, true)}>Bas</Dugme>
          <Menu etiket={`${s.lotNo ?? 'Palet'}: diğer işlemler`} ipucu="Diğer işlemler" ogeler={[
            ...(onaylar && s.tekrar === null ? [{ anahtar: 'tekrar', baslik: 'Tekrar saydır', simge: 'rotate' as const, sec: () => tekrarIste.mutate(s) }] : []),
            { anahtar: 'iptal', baslik: 'Paleti iptal et', simge: 'x', sec: () => setIptalEdilecek(s) },
          ]} />
        </span>
      )),
    },
  ];
  if (q.isError) return <p role="alert">{hataMetni(q.error)}</p>;
  return (
    <>
      <OzetSeridi etiket="Sayım özeti">
        <SayiKarti baslik="Sayılan palet" simge="pallet" sayi={o ? o.sayilar.yazildi + o.sayilar.bekliyor : undefined} />
        <SayiKarti baslik="Kart onayı bekleyen" simge="clock" sayi={o?.sayilar.bekliyor} ton="uyari" />
        <SayiKarti baslik="Sayılan malzeme" simge="list" sayi={o?.sayilar.malzeme} />
        <SayiKarti baslik="Sayılan göz" simge="grid" sayi={o?.sayilar.konum} />
      </OzetSeridi>
      {o?.durum === 'acik' && (
        <Kart baslik="Okut ya da ara" simge="scan">
          <FormIzgara>
            <FormHucre genislik="orta">
              <KonumSecici etiket="Raf gözü" deger={form.konum} degistir={(k) => setForm((f) => ({ ...f, konum: k }))} zorunlu aramaYolu={`/stok/acilis-sayimlari/${oturumId}/konumlar`} />
            </FormHucre>
            <FormHucre genislik="orta">
              <KartSecici deger={form} degistir={(arama, kart) => setForm((f) => ({ ...f, arama, kart, ...(kart?.id !== f.kart?.id ? { tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '' } : {}) }))} />
            </FormHucre>
            <FormHucre genislik="kisa">
              <Girdi etiket="Tedarikçi lotu" value={form.tedarikciPartiNo} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, tedarikciPartiNo: e.target.value }))} />
            </FormHucre>
            <FormHucre genislik="kisa">
              <Girdi etiket={`Miktar${form.kart?.birim ? ` (${form.kart.birim})` : ''}`} inputMode="decimal" required value={form.miktar}
                onChange={(e) => setForm((f) => ({ ...f, miktar: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter' && hazir) gonder(); }} />
            </FormHucre>
            <FormHucre genislik="kisa">
              <Girdi etiket="Döküm no" value={form.dokumNo} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, dokumNo: e.target.value }))} />
            </FormHucre>
            <FormHucre genislik="kisa">
              <Girdi etiket="Sertifika no" value={form.sertifikaNo} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, sertifikaNo: e.target.value }))} />
            </FormHucre>
          </FormIzgara>
          {toplu && <p className="tc-stok-alt">Etiketler göz bitince toplu basılır: gözdeki paletleri kaydedin, sonra "Gözü bitir".</p>}
          {form.kart?.onayBekliyor && <p className="tc-stok-alt">Kart onay bekliyor: palet sayılır ve etiket basılır, kart onaylanınca stoğa girer.</p>}
          {/* Üç düğmeli çubuk 277'de yapışınca Miktar ve ipucunu örtüyordu (Arayüz D6c tur 1): çubuk kendi kabında durur, yapışmaz; form kısa. */}
          <div className="tc-stok-acilis-eylem">
          <FormEylemleri>
            <Dugme simge="plus" onClick={() => { setForm((f) => ({ ...BOS, konum: f.konum })); setKaynak(yeniIstekKimligi()); }}>Yeni malzeme</Dugme>
            {basilmamis.length > 0 && (
              <Dugme simge="printer" disabled={basim.basiyor} onClick={goziBitir}>{`Gözü bitir: ${String(basilmamis.length)} etiket bas`}</Dugme>
            )}
            <Dugme tur="birincil" simge={toplu ? 'check' : 'printer'} disabled={!hazir} onClick={gonder}>{toplu ? 'Kaydet' : 'Kaydet ve bas'}</Dugme>
          </FormEylemleri>
          </div>
        </Kart>
      )}
      <TekrarSayimlari oturumId={oturumId} onaylar={onaylar} acik={o?.durum === 'acik'} />
      <Tablo etiket="Sayılan paletler" kip="kayit" sutunlar={sutunlar} satirlar={q.data?.satirlar ?? []} satirAnahtari={(s) => String(s.id)}
        yukleniyor={q.isPending} bosMesaj="Henüz palet sayılmadı. Raf gözünü ve malzemeyi seçip miktarı girin." />
      <OnayPenceresi acik={iptalEdilecek !== null} baslik="Paleti iptal et" onayMetni="İptal et" tehlikeli yukleniyor={iptal.isPending}
        onayla={() => { if (iptalEdilecek) iptal.mutate(iptalEdilecek.id); }} vazgec={() => setIptalEdilecek(null)}>
        <p>{iptalEdilecek?.lotNo} etiketli palet sayımdan çıkar{iptalEdilecek?.durum === 'yazildi' ? ' ve stoktan düşer' : ''}. Basılan etiketi paletten sökün.</p>
      </OnayPenceresi>
    </>
  );
}

function SatirDurumu({ s }: { s: AcilisSatiri }) {
  if (s.tekrar !== null) {
    return <div>{s.durum === 'yazildi' ? <Rozet ton="tamam">Stokta</Rozet> : <Rozet ton="uyari">Kart onayı bekliyor</Rozet>}<div className="tc-stok-alt">{s.tekrar === 'karar' ? 'Tekrar sayıldı, karar bekliyor' : 'Tekrar sayılacak'}</div></div>;
  }
  if (s.durum === 'yazildi') return <Rozet ton="tamam">Stokta</Rozet>;
  if (s.durum === 'iptal') return <Rozet ton="pasif">İptal</Rozet>;
  // Olağan neden (kart onayı) rozetin kendisidir; başka neden (onaylı kartla tutmayan satır) rozetin altında ayrı satırda yazılır.
  const neden = s.beklemeNedeni !== null && !s.beklemeNedeni.startsWith('Kart onayı bekliyor') ? s.beklemeNedeni : null;
  return <div><Rozet ton="uyari">{neden === null ? 'Kart onayı bekliyor' : 'Bekliyor'}</Rozet>{neden && <div className="tc-stok-alt">{neden}</div>}</div>;
}

// Kart araması onay bekleyen kartları da getirir; CORE'da yoksa Logo'dan alınır (taslak açılır) ve aynı aramada seçilir.
function KartSecici({ deger, degistir }: { deger: Form; degistir: (arama: string, kart: AcilisKarti | null) => void }) {
  const metin = deger.kart === null && deger.arama.trim().length >= 2 ? deger.arama.trim() : null;
  const istemci = useQueryClient();
  const a = useQuery({ queryKey: [...anahtarlar.hepsi, 'acilis-kartlari', metin], queryFn: () => api.get<AcilisKartlariCevabi>(`/stok/acilis-kartlari?q=${encodeURIComponent(metin!)}`), enabled: metin !== null });
  const kartlar = a.data?.kartlar ?? [];
  const logo = useMalzemeLogoSecimi({ alindiSonra: (k) => { void istemci.invalidateQueries({ queryKey: [...anahtarlar.hepsi, 'acilis-kartlari'] }); degistir(k.kod, null); } });
  const ipucu = deger.kart ? `${deger.kart.birim ?? ''}${deger.kart.onayBekliyor ? ' · kart onay bekliyor' : ''}`.replace(/^ · /, '')
    : metin === null ? 'Adını ya da stok kodunu yazın; okutabilirsiniz.' : a.isPending ? 'Aranıyor…' : kartlar.length === 0 ? 'CORE\'da yok; Logo\'dan alabilirsiniz.' : 'Listeden kartı seçin.';
  return (
    <>
      <div className="tc-stok-secici-sarma">
        <AramaSecici etiket="Malzeme (CORE + Logo)" deger={deger.arama} zorunlu ipucu={ipucu} yerTutucu="Ad ya da stok kodu"
          degistir={(v) => degistir(v, null)}
          secildi={(x) => { const k = kartlar.find((y) => String(y.id) === x.deger); if (k) degistir(`${k.ad ?? k.kod} · ${k.kod}`, k); }}
          secili={deger.kart ? `${deger.kart.ad ?? deger.kart.kod} · ${deger.kart.kod}` : null}
          secenekler={kartlar.map((k) => ({ deger: String(k.id), baslik: k.ad ?? k.kod, alt: k.kod, ...(k.onayBekliyor ? { sag: 'Onay bekliyor' } : {}) }))} />
        {metin !== null && <div className="tc-stok-secici-logo">{logo.bolum(metin)}</div>}
      </div>
      {logo.pencere}
    </>
  );
}

type FarkSatiri = AcilisLogoFarkiCevabi['satirlar'][number];
const FARK_ROZETI: Record<FarkSatiri['durum'], ReactNode> = {
  esit: <Rozet ton="tamam">Eşit</Rozet>, fark: <Rozet ton="uyari">Fark var</Rozet>, sayilmadi: <Rozet ton="hata">Sayılmadı</Rozet>, 'logoda-yok': <Rozet ton="pasif">Logo'da yok</Rozet>,
};
const farkMetni = (f: string | null) => (f === null ? null : f.startsWith('-') || f === '0' ? miktarMetni(f) : `+${miktarMetni(f)}`);
const FARK_SUTUNLARI: Sutun<FarkSatiri>[] = [
  { anahtar: 'kod', baslik: 'Malzeme', hucre: (f) => <div>{f.ad ?? f.kod}<div className="tc-stok-alt">{f.birim ? `${f.kod} · ${f.birim}` : f.kod}</div></div>, csv: (f) => `${f.ad ?? ''} · ${f.kod}`, kartta: true, kartTamSatir: true },
  // Durum malzemenin hemen yanında, birim kodun yanında: 768'de dar tabloda sütunlar sağa itilip kesilmez (Arayüz D4 tur 1).
  { anahtar: 'durum', baslik: 'Durum', hucre: (f) => FARK_ROZETI[f.durum] },
  { anahtar: 'logo', baslik: 'Logo', hucre: (f) => (f.logo === null ? null : miktarMetni(f.logo)), hizala: 'sag', kirilmaz: true, kartta: true },
  { anahtar: 'sayilan', baslik: 'Sayılan', hucre: (f) => (f.sayilan === null ? null : miktarMetni(f.sayilan)), hizala: 'sag', kirilmaz: true, kartta: true },
  { anahtar: 'fark', baslik: 'Fark', hucre: (f) => farkMetni(f.fark), hizala: 'sag', kirilmaz: true, mono: true, kartta: true },
];

// D4: sayılan (stokta + kart onayı bekleyen) ile eşli Logo ambarının okunan stoğu; Logo'ya hiçbir şey yazılmaz.
function LogoFarki({ oturumId }: { oturumId: number }) {
  const q = useQuery({ queryKey: [...oturumAnahtari(oturumId), 'logo-farki'], queryFn: () => api.get<AcilisLogoFarkiCevabi>(`/stok/acilis-sayimlari/${oturumId}/logo-farki`) });
  if (q.isError) return <p role="alert">{hataMetni(q.error)}</p>;
  const c = q.data;
  if (c?.durum === 'eslesme-yok') {
    return (
      <Kart baslik="Depo Logo ambarıyla eşli değil" simge="alert">
        <p>Logo ile karşılaştırma için deponun Logo ambar numarası gerekir. Stok ayarlarında depoya ambar numarası yazılınca fark burada görünür; sayım sürer.</p>
      </Kart>
    );
  }
  const say = (d: FarkSatiri['durum']) => (c ? c.satirlar.filter((x) => x.durum === d).length : undefined);
  // 4614: raf ya da göz sayımında Logo ambarı yine bütün depodur; burada sayılmayan malzeme başka yerdedir, listelenmez.
  const yerde = c !== undefined && c.durum === 'hazir' && (c.kapsamTur !== 'depo' || c.ambarMiras);
  return (
    <>
      <OzetSeridi etiket="Logo farkı özeti">
        <SayiKarti baslik="Eşit" simge="check" sayi={say('esit')} />
        <SayiKarti baslik="Fark var" simge="alert" sayi={say('fark')} ton="uyari" />
        {!yerde && <SayiKarti baslik="Logo'da var, sayılmadı" simge="search" sayi={say('sayilmadi')} ton="hata" />}
        <SayiKarti baslik="Logo'da yok" simge="box" sayi={say('logoda-yok')} />
      </OzetSeridi>
      {yerde && (
        <p role="note" className="tc-stok-alt">
          {c.ambarMiras ? `Bu deponun kendi Logo ambarı yok; ANA'nın ambarı ${String(c.ambarNo)} kullanılır. ` : 'Logo ambarı bütün depodur: '}{c.yer} sayımında yalnız burada sayılan malzemeler karşılaştırılır ve Logo miktarı ambarın tamamıdır; fark başka yerlerdeki stoktan olabilir.
          {c.gizlenenSayilmadi > 0 ? ` Logo'da olup burada sayılmayan ${String(c.gizlenenSayilmadi)} malzeme listelenmez.` : ''}
        </p>
      )}
      {c && (
        <p className="tc-stok-alt">
          Logo ambarı {c.ambarNo} · son okuma {c.sonOkuma ? zamanMetni(c.sonOkuma) : 'yok'}{c.okumaAcik ? '' : ' · Logo stok okuması kapalı, liste eski olabilir'}. Logo'ya hiçbir şey yazılmaz.
        </p>
      )}
      <Tablo etiket="Logo farkı" kip="kayit" sutunlar={FARK_SUTUNLARI} satirlar={c?.satirlar ?? []} satirAnahtari={(f) => `${f.durum}-${f.kod}`}
        yukleniyor={q.isPending} bosMesaj="Sayılan ya da Logo'da stoğu olan malzeme yok." />
    </>
  );
}

// D5: bitir yalnız sayım onaylayanın. Özet sunucunun bitirde uygulayacağı planı gösterir: açılış görüntüsündeki eski stok anahtar başına
// min(şimdiki, açılıştaki) kadar sıfırlanır; engelli satır kalır. Kart onayı bekleyen paletler bitirden sonra da onayla stoğa girer.
const ENGEL_METNI: Record<NonNullable<AcilisBitirSatiri['engel']>, string> = {
  akista: 'Akışta', statude: 'Emirde', kalite: 'Kalitede', ayrilmis: 'Ayrılmış',
};
const BITIR_SUTUNLARI: Sutun<AcilisBitirSatiri>[] = [
  { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (b) => <div>{b.malzemeAd ?? b.malzemeKod}<div className="tc-stok-alt">{b.malzemeKod}</div></div>, kartta: true, kartTamSatir: true },
  { anahtar: 'yer', baslik: 'Göz · lot', hucre: (b) => <div>{b.konumKod}<div className="tc-stok-alt">{b.lotNo ?? 'Lotsuz'}</div></div>, kartta: true },
  // Pencere dar: üç sütun. Engelli satırda miktarın altında kısa neden ve "kalır" yazar (sıfırlanmaz); neden açıklaması pencerenin üstünde.
  {
    anahtar: 'sifir', baslik: 'Sıfırlanacak', hizala: 'sag', kartta: true,
    hucre: (b) => {
      const m = `${miktarMetni(b.sifirlanacak)} ${b.birim ?? ''}`.trim();
      return b.engel === null ? m : <div><s>{m}</s><div className="tc-stok-alt">{ENGEL_METNI[b.engel]} · kalır</div></div>;
    },
    csv: (b) => (b.engel === null ? b.sifirlanacak : `${b.sifirlanacak} (${ENGEL_METNI[b.engel]}, kalır)`),
  },
];
// Bitir birincil kapanıştır; iptal seyrek ve geri alınmaz olduğu için menüdedir (4614 madde 6).
function OturumEylemleri({ oturum }: { oturum: AcilisOturumu }) {
  const [iptal, setIptal] = useState(0);
  return (
    <span className="tc-stok-dugmeler">
      <SayimiBitir oturum={oturum} />
      <Menu etiket="Sayım: diğer işlemler" ipucu="Diğer işlemler" ogeler={[
        { anahtar: 'iptal', baslik: 'Sayımı iptal et', simge: 'x', ton: 'tehlike', sec: () => setIptal((n) => n + 1) },
      ]} />
      {iptal > 0 && <SayimiIptal key={iptal} oturum={oturum} kapat={() => setIptal(0)} />}
    </span>
  );
}

// Pencere dar: palet, göz ve malzeme tek hücrede (yatay kaydırma olmasın).
const IPTAL_SUTUNLARI: Sutun<AcilisIptalEngeli>[] = [
  {
    anahtar: 'palet', baslik: 'Palet', kartta: true,
    hucre: (e) => <div>{`${e.lotNo ?? 'Lotsuz'} · palet ${String(e.paletNo)}`}<div className="tc-stok-alt">{[e.konumKod, e.malzemeAd ?? e.malzemeKod].filter(Boolean).join(' · ')}</div></div>,
    csv: (e) => `${e.lotNo ?? 'Lotsuz'} palet ${String(e.paletNo)} ${e.konumKod}`,
  },
  { anahtar: 'miktar', baslik: 'Palet / gözde', hucre: (e) => `${miktarMetni(e.miktar)} / ${e.simdiki === null ? '–' : miktarMetni(e.simdiki)} ${e.birim ?? ''}`.trim(), hizala: 'sag', kirilmaz: true, kartta: true },
  { anahtar: 'neden', baslik: 'Neden', hucre: (e) => e.neden, kartta: true },
];
// Pencere her açılışta yeni özet ister; engel varken iptal düğmesi kapalıdır (sunucu da durdurur).
function SayimiIptal({ oturum, kapat }: { oturum: AcilisOturumu; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const q = useQuery({
    queryKey: [...oturumAnahtari(oturum.id), 'iptal-ozeti'], gcTime: 0,
    queryFn: () => api.get<AcilisIptalOzetiCevabi>(`/stok/acilis-sayimlari/${oturum.id}/iptal-ozeti`),
  });
  const iptal = useMutation({
    mutationFn: () => korumaliPost<AcilisIptalCevabi>(`/stok/acilis-sayimlari/${oturum.id}/iptal`, {}),
    onSuccess: (c) => {
      kapat();
      void istemci.invalidateQueries({ queryKey: OTURUMLAR });
      bildir('tamam', `${c.oturum.yer} açılış sayımı iptal edildi; ${String(c.geriAlinan)} palet stoktan geri alındı${c.kapanan > 0 ? `, ${String(c.kapanan)} bekleyen palet kapandı` : ''}.`);
    },
    onError: (h) => { void q.refetch(); bildir('hata', hataMetni(h)); },
  });
  const o = q.data;
  const engelli = (o?.engeller.length ?? 0) > 0;
  return (
    <Pencere acik kapat={kapat} baslik="Açılış sayımını iptal et" alt={(
      <>
        <Dugme onClick={kapat} disabled={iptal.isPending} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="tehlike" disabled={!o || engelli} onClick={() => iptal.mutate()} yukleniyor={iptal.isPending}>Sayımı iptal et</Dugme>
      </>
    )}>
      {q.isError && <p role="alert">{hataMetni(q.error)}</p>}
      <p>{oturum.yer} sayımı iptal olur: stoğa yazılan paletler geri alınır, kart onayı bekleyen paletler ve tekrar sayım görevleri kapanır. Eski stok olduğu gibi kalır, hiçbir şey sıfırlanmaz. Bu işlem geri alınmaz.</p>
      {o && (
        <>
          <OzetSeridi etiket="İptal özeti">
            <SayiKarti baslik="Stoktan geri alınacak palet" simge="pallet" sayi={o.geriAlinacak} ton={o.geriAlinacak > 0 ? 'uyari' : 'bilgi'} />
            <SayiKarti baslik="Kapanacak bekleyen palet" simge="clock" sayi={o.kapanacak} />
            <SayiKarti baslik="Kapanacak tekrar sayım" simge="rotate" sayi={o.tekrar} />
          </OzetSeridi>
          {o.geriAlinacak + o.kapanacak > 0 && <p className="tc-stok-alt">Basılmış etiketler geçersiz olur; paletlerden sökün.</p>}
          {o.lotsuzPalet > 0 && <p className="tc-stok-alt">{o.lotsuzPalet} lotsuz (demirbaş) palet gözdeki lotsuz stoktan düşülür.</p>}
          {engelli && (
            <>
              <p role="alert">{o.engeller.length} paletin lotu sayımdan sonra taşındı, kullanıldı, kaliteye geçti ya da kartı ayrıldı; iptal edilemez. Lotu gözüne geri getirin, ayırmayı kaldırın ya da sayımı bitirin.</p>
              <Tablo etiket="İptali durduran paletler" kip="kayit" sutunlar={IPTAL_SUTUNLARI} satirlar={o.engeller} satirAnahtari={(e) => String(e.satirId)} bosMesaj="" />
            </>
          )}
        </>
      )}
    </Pencere>
  );
}

function SayimiBitir({ oturum }: { oturum: AcilisOturumu }) {
  const [acik, setAcik] = useState(false);
  // Her açılış yeni özet ister: bitir planı stok değiştikçe değişir, önbellekteki eski özet gösterilmez.
  const [acilis, setAcilis] = useState(0);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const q = useQuery({
    queryKey: [...oturumAnahtari(oturum.id), 'bitir-ozeti', acilis], enabled: acik, gcTime: 0,
    queryFn: () => api.get<AcilisBitirOzetiCevabi>(`/stok/acilis-sayimlari/${oturum.id}/bitir-ozeti`),
  });
  const bitir = useMutation({
    mutationFn: () => korumaliPost<AcilisBitirCevabi>(`/stok/acilis-sayimlari/${oturum.id}/bitir`, {}),
    onSuccess: (c) => {
      setAcik(false);
      void istemci.invalidateQueries({ queryKey: OTURUMLAR });
      bildir('tamam', `${c.oturum.yer} açılış sayımı bitti; ${String(c.sifirlanan)} eski stok satırı sıfırlandı${c.atlanan > 0 ? `, ${String(c.atlanan)} satır engelli kaldı` : ''}.`);
    },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const o = q.data;
  const bekleyen = oturum.sayilar.bekliyor;
  return (
    <>
      <Dugme simge="check" onClick={() => { setAcilis((n) => n + 1); setAcik(true); }}>Sayımı bitir</Dugme>
      <OnayPenceresi acik={acik} baslik="Açılış sayımını bitir" onayMetni="Bitir ve eski stoğu sıfırla" tehlikeli yukleniyor={bitir.isPending}
        onayla={() => bitir.mutate()} vazgec={() => setAcik(false)}>
        {q.isError && <p role="alert">{hataMetni(q.error)}</p>}
        <p>Açılışta {oturum.yer} içinde olup sayılmayan eski stok "sayım eksiği" ile sıfırlanır. Açılıştan sonra giren stok ve sayılan paletler korunur. Bu işlem geri alınmaz.</p>
        {o && (
          <>
            <OzetSeridi etiket="Bitir özeti">
              <SayiKarti baslik="Sıfırlanacak satır" simge="alert" sayi={o.sifirlanacakSatir} ton="uyari" />
              <SayiKarti baslik="Engelli, kalır" simge="lock" sayi={o.engelliSatir} />
              <SayiKarti baslik="Kart onayı bekleyen palet" simge="clock" sayi={bekleyen} ton={bekleyen > 0 ? 'uyari' : 'bilgi'} />
            </OzetSeridi>
            {bekleyen > 0 && <p className="tc-stok-alt">{bekleyen} palet kart onayı bekliyor; sayım bitince de kart onaylanınca stoğa girer.</p>}
            {o.basilmamisEtiket > 0 && <p className="tc-stok-alt">{o.basilmamisEtiket} paletin etiketi hiç basılmadı; bitirmeyi durdurmaz, satırdaki Bas ile sonra da basılır.</p>}
            {oturum.sayilar.tekrar > 0 && <p className="tc-stok-alt">{oturum.sayilar.tekrar} palette tekrar sayım açık; bitince sayılmamış palet artık sayılamaz, yalnız kapatılır. Sayılmış olanın kararı sonra da verilir.</p>}
            {o.engelliSatir > 0 && <p className="tc-stok-alt">Kalanlar sıfırlanmaz: akışta (istasyonda, fasonda, yolda, kişide, sevkte), emirde, kalite kararında ya da başka işe ayrılmış stok.</p>}
            {o.goruntuDisi.length > 0 && (
              <div role="note" className="tc-stok-alt">
                <p>{o.goruntuDisi.length} eski lot sayım başladıktan sonra buraya taşındı ve sayılmadı; görüntüde olmadığı için sıfırlanmaz, stokta kalır. Gerekirse sayın ya da taşıyın:</p>
                <ul>{o.goruntuDisi.map((x) => <li key={`${x.konumKod}-${x.lotNo ?? ''}-${String(x.malzemeId)}`}>{x.konumKod} · {x.lotNo ?? 'Lotsuz'} · {x.malzemeAd ?? x.malzemeKod} · {miktarMetni(x.miktar)} {x.birim ?? ''}</li>)}</ul>
              </div>
            )}
            {o.kesildi && <p className="tc-stok-alt">Liste ilk {o.satirlar.length} satırı gösterir; bitir hepsini uygular.</p>}
            <Tablo etiket="Sıfırlanacak eski stok" kip="kayit" sutunlar={BITIR_SUTUNLARI} satirlar={o.satirlar}
              satirAnahtari={(b) => `${b.malzemeId}-${b.konumKod}-${b.lotNo ?? ''}-${b.engel ?? ''}`} bosMesaj="Sıfırlanacak eski stok yok." />
          </>
        )}
      </OnayPenceresi>
    </>
  );
}
