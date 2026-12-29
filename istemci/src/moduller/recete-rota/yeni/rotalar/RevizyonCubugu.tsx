import { useState, type ReactNode } from 'react';
import { AramaliSecim, Dugme, Menu, OnayPenceresi, Simge, Tablo, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { GecmisDugmesi } from '../../../denetim/disari.ts';
import { tarih } from '../bicim.ts';
import { useRevizyonlarinSartnameleri } from '../sartnameler/veri.ts';
import {
  acikDalMetni, acikRevizyon, istasyonsuzMetni, ISTASYONSUZ_SONUCU, REV_DURUMU, rotaEksikleri, rotaFarki, rotaSahibiOlur, sartnameFarki, yururlukteki, type Revizyon,
} from './kurallar.ts';
import { useRotaSekmeleri } from './RotaSekmeleri.tsx';
import type { RotaEkrani } from './ortak.tsx';
import type { RevEylemi, RotaDuzeni } from './useRotaDuzeni.ts';

// Sahibinin sınırı (sozlesme/rota.ts AZAMI_GERI_GONDERME_NEDENI); istemci sözleşmeyi değer olarak ithal edemez, aşan metni sahibi 400 ile reddeder.
const AZAMI_GERI_GONDERME_NEDENI = 500;

type Panel = 'gonder' | 'onay' | 'fark' | 'gecmis' | 'kopya' | null;
interface Onay { baslik: string; metin: string; onayMetni: string; istasyonsuz?: string | null; tehlikeli?: boolean; yap: () => Promise<unknown> }

function SonDegisiklik({ r }: { r: RotaEkrani }) {
  const s = r.duzen.sonDegisiklik;
  if (!s) return null;
  const m = r.duzen.h.malzeme.get(s.urunId);
  const durum = r.duzen.kayitHatasi(s.urunId) ? 'kaydedilemedi' : r.duzen.dalBekleyen(s.urunId).length > 0 ? 'dal birleşince kaydedilir' : r.duzen.taslakVar(s.urunId) ? 'kaydediliyor' : 'taslağa kaydedildi';
  return <span className="tc-rr1-son" role="status">Son değişiklik: {m?.code ?? ''} {s.metin}, {durum}.</span>;
}

export function KayitHatasiEylemleri({ duzen, urunId, denenir = true }: { duzen: RotaDuzeni; urunId: string; denenir?: boolean }) {
  if (!duzen.taslakVar(urunId)) return null;
  return (
    <span className="tc-rr1-uy-eylem">
      {denenir && <Dugme tur="ikincil" simge="rotate" disabled={duzen.mesgul} onClick={() => { duzen.yenidenDene(urunId); }}>Yeniden dene</Dugme>}
      <Dugme tur="ikincil" simge="x" disabled={duzen.mesgul} onClick={() => { duzen.vazgec(urunId); }}>Değişikliği bırak</Dugme>
    </span>
  );
}

// Revizyon çubuğu (bugünkü ekranın revBar'ı): gösterilen revizyon, onay akışı, fark, geçmiş ve kopyalama.
// Şablon işleri UrunVeRotalar'dandır.
export interface Duzenleme {
  kaynakEkle: (() => void) | null; exceldenEkle: (() => void) | null; sablonSakla: (() => void) | null;
}

// 4878: üst alan iki satırdır; tek satırda ürün adı ve düğme adları sığmıyordu. bas ürün seçimi, son emir düğmesi (ilk satır); alt
// görünüm, miktar ve özettir (ikinci satır). ekMenu sayfanın seyrek işleri, rota işleriyle tek "⋯" menüsünde durur.
export interface UstSatir { bas: ReactNode; son: ReactNode; alt: ReactNode; ekMenu: readonly MenuOgesi[] }

// Revizyon satırında sarı (birincil) eylem var mı: üstteki "Üretim emri oluştur" o zaman ikincil kalır (2155-9 a, tek birincil).
export function revizyonAnaEylemiVar(r: RotaEkrani, urunId: string): boolean {
  const { duzen, yetki } = r;
  const m = duzen.h.malzeme.get(urunId);
  if (!m || m.type === 'ham') return false;
  const V = duzen.gorulen(urunId);
  const durumu = V ? V.status : duzen.taslakVar(urunId) ? 'taslak' : null;
  return (yetki.rotaGonder && durumu === 'taslak') || (yetki.rotaOnayla && (durumu === 'onay' || durumu === 'onayli'));
}

export function RevizyonCubugu({ r, agac, urunId, urunSec, duzenleme = null, ust = null, tabloda = false }: {
  r: RotaEkrani; agac: readonly string[]; urunId: string; urunSec: (id: string) => void; duzenleme?: Duzenleme | null; ust?: UstSatir | null;
  // Rota tablosunda her parçanın revizyonu kendi başlığındadır; durum notu da görünüm satırına iner ki kalan boy tablonun olsun.
  tabloda?: boolean;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [not, setNot] = useState('');
  const [neden, setNeden] = useState('');
  const [hedef, setHedef] = useState('');
  const [onay, setOnay] = useState<Onay | null>(null);
  const { bildir } = useBildirim();
  const rotalar = useRotaSekmeleri(r, urunId);
  const { duzen, yetki } = r;
  const { h } = duzen;
  const m = h.malzeme.get(urunId);
  // Taslağı olan ya da yürürlüktekinden başka revizyonu gösterilen ürün karşılaştırılır; ötekiler için şartname okunmaz.
  const farkliMi = (x: string): boolean => duzen.taslakVar(x) || (duzen.gorulen(x)?.status ?? 'yururlukte') !== 'yururlukte';
  const revNo = (x: Revizyon | null): number | null => (x !== null && /^\d+$/.test(x.id) ? Number(x.id) : null);
  const sartnameler = useRevizyonlarinSartnameleri([...new Set([...new Set([urunId, ...agac])].filter(farkliMi)
    .flatMap((x) => [revNo(yururlukteki(duzen.revler(x))), revNo(duzen.gorulen(x))]).filter((x) => x !== null))]);
  if (!m || m.type === 'ham') return null;
  const revs = duzen.revler(urunId);
  const A = yururlukteki(revs);
  const O = acikRevizyon(revs);
  const V = duzen.gorulen(urunId);
  const taslak = duzen.taslakVar(urunId);
  const adimlar = duzen.adimlar(urunId);
  const adlar = {
    op: (id: string) => h.op.get(id)?.name ?? '?',
    istasyon: (id: string | null) => (id ? h.istasyon.get(id)?.code ?? '?' : 'yok'),
    malzeme: (id: string) => h.malzeme.get(id)?.code ?? '?',
  };
  const gosterilenAcik = V === null ? taslak : V.status === 'taslak' || V.status === 'onay';
  // Şartnamesi okunmamış karşılaştırma tamam değildir: "Fark yok" denmez, sayı verilmez.
  const farkOku = (x: string): { satirlar: string[]; durum: 'tam' | 'okunuyor' | 'okunamadi' } => {
    const once = yururlukteki(duzen.revler(x));
    const [a, b] = [once?.data.steps ?? [], duzen.adimlar(x)];
    const oku = (id: number | null) => (id === null ? 'okunuyor' : sartnameler(id));
    const [eski, yeni] = [once === null ? [] : oku(revNo(once)), oku(revNo(duzen.gorulen(x)))];
    const satirlar = rotaFarki(a, b, adlar);
    if (typeof eski === 'string' || typeof yeni === 'string') return { satirlar, durum: eski === 'okunamadi' || yeni === 'okunamadi' ? 'okunamadi' : 'okunuyor' };
    return { satirlar: [...satirlar, ...sartnameFarki(a, b, eski, yeni, adlar.op)], durum: 'tam' };
  };
  const { satirlar: fark, durum: farkDurumu } = gosterilenAcik || (V && A && V.id !== A.id) ? farkOku(urunId) : { satirlar: [], durum: 'tam' as const };
  const taslaklar = agac.filter((x) => acikRevizyon(duzen.revler(x)) !== null || duzen.taslakVar(x));
  const dalBekleyen = duzen.dalBekleyen(urunId);
  const eksikler = rotaEksikleri(adimlar, duzen.malzemeVar, duzen.opAdi, duzen.muayeneTipi, dalBekleyen.length > 0 ? 'dal' : null);
  const ac = (p: Panel) => {
    setPanel(panel === p ? null : p);
    if (p === 'gonder') setNot(duzen.taslakNotu(urunId) ?? V?.note ?? '');
    if (p === 'onay') setNeden('');
  };
  const eylem = async (e: RevEylemi, rev: Revizyon | null, n?: string) => {
    const yersiz = e === 'gonder' ? istasyonsuzMetni(adimlar, duzen.opAdi) : null;
    if (!(await duzen.revEylemi(e, urunId, rev?.id ?? null, n))) return;
    setPanel(null);
    if (yersiz !== null) bildir('uyari', `${yersiz} Emir açılır ama istasyonsuz operasyon plana yerleşmez, terminale gönderilemez.`);
  };
  const durumu = V ? V.status : taslak ? 'taslak' : null;
  const onaylayabilir = yetki.rotaOnayla;
  const urunEtiketi = agac.length > 1 ? (
    <select className="tc-rr1-secim" value={urunId} aria-label="Revizyonu gösterilen rota" onChange={(e) => { urunSec(e.target.value); setPanel(null); }}>
      {agac.map((x) => (
        <option key={x} value={x}>{h.malzeme.get(x)?.code} rotası{acikRevizyon(duzen.revler(x)) || duzen.taslakVar(x) ? ' (taslak var)' : ''}</option>
      ))}
    </select>
  ) : <b className="tc-rr1-rv-t">{m.code} rotası</b>;

  const yeniTaslakAcilir = yetki.rotaTaslakAc && !O && !taslak && V !== null && (V.status === 'onayli' || V.status === 'yururlukte');
  // 3295 a: seyrek işler tek "⋯" menüsündedir; görünür düğme yalnız o anki ana iştir.
  const gonderir = yetki.rotaGonder && durumu === 'taslak';
  const gonder = () => { void eylem('gonder', O, duzen.taslakNotu(urunId) ?? V?.note ?? ''); };
  const onaylaSor = (x: Revizyon) => {
    setOnay({ baslik: `Rev ${x.no} onaylanıp yürürlüğe alınsın mı?`, metin: 'Yeni açılan emirler bu revizyonla açılır. Açık emirler açıldıkları revizyonla planlanır; yeni revizyona emrin "Rotayı güncelle" düğmesiyle geçer.',
      istasyonsuz: istasyonsuzMetni(x.data.steps, duzen.opAdi), onayMetni: 'Onayla ve yürürlüğe al', yap: () => eylem('onayla', x) });
  };
  const yalnizOnayla = (x: Revizyon) => {
    const istasyonsuz = istasyonsuzMetni(x.data.steps, duzen.opAdi);
    if (istasyonsuz === null) { void eylem('yalnizOnayla', x); return; }
    setOnay({ baslik: `Rev ${x.no} onaylansın mı?`, metin: 'Yürürlüğe alınmaz; yeni emirler yürürlükteki revizyonla açılır.', istasyonsuz, onayMetni: 'Yalnızca onayla', yap: () => eylem('yalnizOnayla', x) });
  };
  const silSor = (id: string, rev: Revizyon | null) => {
    setOnay({ baslik: 'Taslak silinsin mi?', metin: `${h.malzeme.get(id)?.code ?? ''} ${rev ? `Rev ${rev.no}` : 'yeni'} taslağı silinir; yürürlükteki rota kalır.`,
      onayMetni: 'Taslağı sil', tehlikeli: true, yap: () => duzen.revEylemi('sil', id, rev?.id ?? null) });
  };
  const menuOgeleri: MenuOgesi[] = [
    ...(gonderir ? [{ anahtar: 'notla-gonder', baslik: 'Notla onaya gönder…', simge: 'next' as const, sec: () => { ac('gonder'); } }] : []),
    ...(onaylayabilir && V?.status === 'onay' ? [
      { anahtar: 'yalniz-onayla', baslik: 'Yalnızca onayla (yürürlüğe alma)', simge: 'check' as const, sec: () => { yalnizOnayla(V); } },
      { anahtar: 'geri-gonder', baslik: 'Düzeltmeye geri gönder…', simge: 'back' as const, sec: () => { ac('onay'); } },
    ] : []),
    { anahtar: 'gecmis', baslik: `Revizyonlar ve geçmiş (${String(revs.length)})`, simge: 'clock', sec: () => { setPanel('gecmis'); } },
    ...(rotalar.ayarAc ? [{ anahtar: 'ayar', baslik: 'Rotanın adı ve emir türleri', simge: 'edit' as const, sec: rotalar.ayarAc }] : []),
    ...(fark.length > 0 || farkDurumu !== 'tam' ? [{ anahtar: 'fark', baslik: `Yürürlükteki ile farkı${farkDurumu === 'tam' ? ` (${String(fark.length)})` : ''}`, simge: 'list' as const, sec: () => { setPanel('fark'); } }] : []),
    ...(duzenleme?.kaynakEkle ? [{ anahtar: 'kaynak-ekle', baslik: 'Şablon ya da üründen ekle', simge: 'layers' as const, sec: duzenleme.kaynakEkle }] : []),
    ...(duzenleme?.exceldenEkle ? [{ anahtar: 'excelden', baslik: "Bu rotayı Excel'den yükle ya da indir", simge: 'file' as const, sec: duzenleme.exceldenEkle }] : []),
    ...(duzenleme?.sablonSakla ? [{ anahtar: 'sablon-sakla', baslik: 'Şablon olarak sakla', simge: 'check' as const, sec: duzenleme.sablonSakla }] : []),
    ...(yeniTaslakAcilir ? [{ anahtar: 'yeni-taslak', baslik: `Rev ${V.no}'dan yeni taslak aç`, simge: 'plus' as const, sec: () => { void duzen.yeniTaslak(urunId, V); } }] : []),
    ...(yetki.rotaYaz && (O || taslak) && revs.length > 0
      ? [{ anahtar: 'ilk-rev', baslik: 'Taslağı ilk revizyona çevir', simge: 'back' as const, sec: () => { duzen.ilkRevizyonaCevir(urunId); } }] : []),
    ...(yetki.rotaYaz && yetki.rotaTaslakAc ? [{ anahtar: 'kopya', baslik: 'Rotayı başka ürüne kopyala', simge: 'next' as const, sec: () => { setPanel('kopya'); } }] : []),
    ...(yetki.rotaYaz && (O || taslak) ? [{
      anahtar: 'sil', baslik: 'Taslağı sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => { silSor(urunId, O); },
    }] : []),
  ];
  // 4521: Onaya gönder, Onayla ve Yürürlüğe al aynı yerde tek düğmedir; ara satır açmaz. Notla gönderme, yalnızca onaylama ve geri
  // gönderme "⋯" menüsündedir.
  const yazilmayan = duzen.yazilmayanNedeni(urunId);
  const anaIs = gonderir ? (
    <Dugme className="tc-rr1-eylem-ana" tur="birincil" simge="next" disabled={duzen.mesgul || yazilmayan !== null}
      title={yazilmayan === null ? undefined : `${yazilmayan}; önce düzelt, yeniden uygula ya da bırak`} onClick={gonder}>Onaya gönder</Dugme>
  ) : onaylayabilir && V?.status === 'onay' ? (
    <Dugme className="tc-rr1-eylem-ana" tur="birincil" simge="check" disabled={duzen.mesgul} onClick={() => { onaylaSor(V); }}>Onayla</Dugme>
  ) : onaylayabilir && V?.status === 'onayli' ? (
    <Dugme className="tc-rr1-eylem-ana" tur="birincil" simge="check" disabled={duzen.mesgul} onClick={() => {
      setOnay({ baslik: `Rev ${V.no} yürürlüğe alınsın mı?`, metin: 'Yeni açılan emirler bu revizyonla açılır, açık emirler açıldıkları revizyonla planlanır; önceki revizyon "Onaylı" olarak durur.',
        istasyonsuz: istasyonsuzMetni(V.data.steps, duzen.opAdi), onayMetni: 'Yürürlüğe al', yap: () => eylem('yururlugeAl', V) });
    }}>Yürürlüğe al</Dugme>
  ) : null;
  // 4523: ana eylem varken "+ Rota" satırdan menüye iner (satır 1280'de tek kalsın; data-ana-eylem CSS'te gizler).
  const yeniRotaOgesi: MenuOgesi[] = anaIs && rotalar.yeniAc ? [{ anahtar: 'yeni-rota', baslik: 'Bu ürüne başka emir türü için rota', simge: 'plus', sec: rotalar.yeniAc }] : [];
  const islemMenusu = <Menu etiket="Rota işlemleri" ogeler={[...menuOgeleri, ...yeniRotaOgesi, ...(ust?.ekMenu ?? [])]} />;
  const revSecimi = revs.length === 0 ? (
    taslak ? <span className="tc-rr1-rvchip tc-rr1-rv-taslak"><b>Yeni taslak</b> {dalBekleyen.length > 0 ? 'henüz kaydedilmedi' : 'kaydediliyor'}</span>
      : <span className="tc-rr1-rvchip tc-rr1-rotayok" data-parca="rota-yok"><Simge ad="route" boyut="k" /> Rota yok</span>
  ) : (
    <select className="tc-rr1-secim tc-rr1-revsec" value={V?.id ?? ''} aria-label={`${rotalar.rotaAdi ?? `${m.code} rotası`}: gösterilen revizyon`}
      onChange={(e) => { duzen.revSec(urunId, e.target.value); if (panel === 'gecmis') setPanel(null); }}>
      {V === null && <option value="">Yeni taslak</option>}
      {[...revs].reverse().map((x) => <option key={x.id} value={x.id}>Rev {x.no} · {REV_DURUMU[x.status].toLocaleLowerCase('tr-TR')}</option>)}
    </select>
  );
  // 4878: ilk değişikliğin açtığı her taslak kendi bandıyla görünür; geri alma ve silme hangi ürünün taslağıysa oradadır.
  const bantlar = agac.flatMap((id) => { const x = duzen.acilanTaslak(id); return x ? [{ id, ...x }] : []; });
  const banttaGeriAl = bantlar.some((x) => x.id === urunId);
  // Yinele yalnız geri alınmış değişiklik varken görünür; çoğu an satırda tek "Geri al" durur.
  const geriAlDugmeleri = (id: string, adli = false) => (duzen.duzenlenebilir(id) && (duzen.geriAlinabilir(id) || duzen.yinelenebilir(id)) ? (
    <span className="tc-rr1-geri-grup">
      <Dugme tur="ikincil" className="tc-rr1-kd" simge="back" aria-label="Geri al" disabled={!duzen.geriAlinabilir(id)} title="Geri al (Ctrl+Z)"
        onClick={() => { duzen.geriAl(id, 'geri'); }}>{adli ? 'Geri al' : undefined}</Dugme>
      {duzen.yinelenebilir(id) && (
        <Dugme tur="ikincil" className="tc-rr1-kd" simge="rotate" aria-label="Yinele" title="Yinele (Ctrl+Y)" onClick={() => { duzen.geriAl(id, 'ileri'); }}>{adli ? 'Yinele' : undefined}</Dugme>
      )}
    </span>
  ) : null);
  // Durum satırı: son değişiklik, öteki taslaklar ve gösterilen revizyonun planla ilişkisi tek soluk satırdadır.
  const durumNotu = V && V.status !== 'yururlukte' && !(banttaGeriAl && V.status === 'taslak')
    ? `${V.status === 'onayli'
      ? `Rev ${V.no} gösteriliyor (onaylı, yürürlükte değil).${O || taslak ? ` Açık taslak Rev ${O?.no ?? ''} var; değiştirmek için onu seç.` : ' Değiştirirsen bundan yeni bir taslak açılır.'}`
      : `Rev ${V.no} ${V.status === 'onay' ? 'onay bekliyor' : 'taslak'}: ${A ? `plan yürürlükteki Rev ${A.no} ile devam ediyor` : 'bu rotanın yürürlükte revizyonu henüz yok'}.`}${V.note ? ` Not: ${V.note}` : ''}`
    : V?.status === 'yururlukte' && O ? `Yürürlükteki Rev ${V.no} gösteriliyor; açık taslağı düzenlemek için onu seç.` : null;
  const digerTaslaklar = tabloda ? [] : taslaklar.filter((x) => x !== urunId && !bantlar.some((b) => b.id === x));
  // 3482 a: uyarılar tek açılır satırda; eksik (kırmızı) varsa açık gelir, yalnız bilgi (mavi) varsa kapalı.
  const kayitHatasi = duzen.kayitHatasi(urunId);
  const uyarilar: { anahtar: string; ton: 'hata' | 'bilgi'; metin: ReactNode }[] = [
    ...(eksikler.length > 0 ? [{
      anahtar: 'eksik', ton: 'hata' as const,
      metin: `Rota eksik: ${eksikler.map((x) => x.metin).join('; ')}. ${V && (V.status === 'yururlukte' || V.status === 'onayli')
        ? `Bu rotanın emirleri plana alınmaz; ${yetki.rotaYaz ? 'eksik alanı doldurun, yeni taslak kendiliğinden açılır.' : 'düzeltmeyi rota yazma yetkisi olan biri yapar.'}`
        : `${dalBekleyen.length > 0 ? 'Rota' : 'Taslak kaydedilir ama'} onaya gönderilemez ve emri plana alınmaz.`}`,
    }] : []),
    ...(dalBekleyen.length > 0 && !kayitHatasi ? [{
      anahtar: 'dal', ton: 'bilgi' as const,
      metin: <>{acikDalMetni(dalBekleyen)}. Sayfadan çıkarsanız bu değişiklikler silinir. Birleşeceği operasyonu açın, Akış sekmesinde dalı işaretleyin.<KayitHatasiEylemleri duzen={duzen} urunId={urunId} denenir={false} /></>,
    }] : []),
    ...(kayitHatasi ? [{ anahtar: 'kayit', ton: 'hata' as const, metin: <>Son değişiklik kaydedilemedi: {kayitHatasi}<KayitHatasiEylemleri duzen={duzen} urunId={urunId} /></> }] : []),
    ...(V?.status === 'taslak' && V.geriGondermeNedeni
      ? [{ anahtar: 'geri', ton: 'hata' as const, metin: `Rev ${V.no} onaydan düzeltmeye geri gönderildi: ${V.geriGondermeNedeni}` }] : []),
  ];
  const gelmeyenler = duzen.gelmeyenSartnameler(urunId);
  const hataSayisi = uyarilar.filter((u) => u.ton === 'hata').length;

  return (
    <div className={`tc-rr1-revbar${durumu && durumu !== 'yururlukte' ? ' tc-rr1-has-open' : ''}`}>
      <div className="tc-rr1-rv-row tc-rr1-tek-satir" role="toolbar" aria-label="Rota" data-parca="rota-satiri"
        {...(anaIs ? { 'data-ana-eylem': '' } : {})}>
        {ust?.bas}
        {agac.length > 1 && urunEtiketi}
        {rotalar.satir}
        {!ust && !rotalar.satir && agac.length <= 1 && <span><b className="tc-rr1-rv-t">{m.code}</b> {m.name}</span>}
        {revSecimi}
        <span className="tc-rr1-grow" />
        {!banttaGeriAl && geriAlDugmeleri(urunId)}
        {ust?.son}
        <span className="tc-rr1-eylemgrup">
          {anaIs}
          {islemMenusu}
        </span>
        {ust && <span className="tc-rr1-altsatir">{ust.alt}{tabloda && <span className="tc-rr1-altnot" title={durumNotu ?? undefined}><SonDegisiklik r={r} />{!duzen.sonDegisiklik && durumNotu}</span>}</span>}
      </div>
      {bantlar.map((x) => (
        <div key={x.id} className="tc-rr1-rv-row tc-rr1-tbant" role="group" aria-label={`${h.malzeme.get(x.id)?.code ?? ''} taslağı`} data-parca="taslak-bandi">
          <Simge ad="edit" boyut="k" />
          <span className="tc-rr1-tbant-metin" role="status">
            {agac.length > 1 && <b>{h.malzeme.get(x.id)?.code} </b>}
            <b>Rev {x.rev.no} taslağı açıldı</b>{x.kaynakNo !== null && x.kaynakNo !== x.yururlukteNo ? ` (Rev ${x.kaynakNo} içeriğinden)` : ''}
            {x.yururlukteNo !== null ? `, yürürlükteki Rev ${x.yururlukteNo} değişmedi.` : '.'}
          </span>
          <span className="tc-rr1-tbant-eylem">
          {geriAlDugmeleri(x.id, true)}
          <Dugme tur="ikincil" className="tc-rr1-kd" simge="trash" disabled={duzen.mesgul} title="Değişikliklerin hepsinden vazgeç"
            onClick={() => { silSor(x.id, x.rev); }}>Taslağı sil</Dugme>
          </span>
        </div>
      ))}
      {!tabloda && (duzen.sonDegisiklik || digerTaslaklar.length > 0 || durumNotu) && (
        <div className="tc-rr1-rv-row tc-rr1-rv-status">
          <Simge ad="clock" boyut="k" />
          <span className="tc-rr1-rv-status-ic">
          <SonDegisiklik r={r} />
          {durumNotu && <span className="tc-rr1-ipucu">{durumNotu}</span>}
          {digerTaslaklar.length > 0 && <span className="tc-rr1-ipucu">Alt parçaların taslakları:</span>}
          {digerTaslaklar.map((x) => {
            const xo = acikRevizyon(duzen.revler(x));
            const f = farkOku(x);
            return (
              <button key={x} type="button" className={`tc-rr1-rvchip tc-rr1-rv-${xo?.status ?? 'taslak'} tc-rr1-as-btn`}
                onClick={() => { urunSec(x); setPanel('fark'); }}>
                {h.malzeme.get(x)?.code} {xo ? `Rev ${xo.no} ${xo.status === 'onay' ? 'onayda' : 'taslak'}` : 'yeni taslak'}
                {f.durum === 'okunuyor' ? '' : `, ${String(f.satirlar.length)} değişiklik${f.durum === 'okunamadi' ? ' (şartnameler okunamadı)' : ''}`}
              </button>
            );
          })}
          </span>
        </div>
      )}
      {rotalar.panel}
      {gelmeyenler.length > 0 && (
        <div className="tc-rr1-warnbox tc-rr1-warnbox-hata" role="status" data-parca="gelmeyen-sartname">
          <Simge ad="alert" boyut="k" />
          <div className="tc-rr1-uy-metin">
            <b>Kopyada gelmeyen şartname</b>
            <ul className="tc-rr1-liste">{gelmeyenler.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
          <span className="tc-rr1-grow" />
          <Dugme tur="ikincil" simge="x" aria-label="Gelmeyen şartname listesini kapat" onClick={() => { duzen.gelmeyenleriKapat(urunId); }} />
        </div>
      )}
      {uyarilar.length > 0 && (
        <details className="tc-rr1-uyarilar" open={hataSayisi > 0 || dalBekleyen.length > 0 || undefined} data-parca="rota-uyarilari">
          <summary>
            <Simge ad="chev-right" boyut="k" />
            <b>{uyarilar.length} uyarı</b>
            {hataSayisi > 0 && <span className="tc-rr1-uy-rozet tc-rr1-uy-hata">{hataSayisi} eksik</span>}
            {uyarilar.length - hataSayisi > 0 && <span className="tc-rr1-uy-rozet tc-rr1-uy-bilgi">{uyarilar.length - hataSayisi} bilgi</span>}
          </summary>
          {uyarilar.map((u) => (
            <div key={u.anahtar} className={`tc-rr1-warnbox tc-rr1-warnbox-${u.ton}`} role={u.ton === 'hata' ? 'alert' : 'status'}>
              <Simge ad={u.ton === 'hata' ? 'alert' : 'help'} boyut="k" />
              <span className="tc-rr1-uy-metin">{u.metin}</span>
            </div>
          ))}
        </details>
      )}
      {panel === 'gonder' && durumu === 'taslak' && (
        <div className="tc-rr1-rv-panel tc-rr1-rv-row">
          <input className="tc-rr1-metin tc-rr1-grow" value={not} placeholder="Bu revizyonda ne değişti?" aria-label="Revizyon notu" maxLength={300}
            onChange={(e) => { setNot(e.target.value); }} />
          <Dugme tur="birincil" disabled={duzen.mesgul} onClick={() => { void eylem('gonder', O, not); }}>Onaya gönder</Dugme>
        </div>
      )}
      {panel === 'onay' && V?.status === 'onay' && onaylayabilir && (
        <div className="tc-rr1-rv-panel tc-rr1-rv-row">
          <input className="tc-rr1-metin tc-rr1-grow" value={neden} placeholder="Planlama neyi düzeltmeli?" aria-label="Geri gönderme nedeni"
            maxLength={AZAMI_GERI_GONDERME_NEDENI} onChange={(e) => { setNeden(e.target.value); }} />
          <Dugme tur="ikincil" simge="back" disabled={duzen.mesgul || neden.trim() === ''} title={neden.trim() === '' ? 'Önce nedeni yaz.' : undefined}
            onClick={() => { void eylem('geriGonder', V, neden.trim()); }}>Düzeltmeye geri gönder</Dugme>
        </div>
      )}
      {panel === 'fark' && (
        <div className="tc-rr1-rv-panel">
          <p className="tc-rr1-ipucu">{V ? `Rev ${V.no}` : 'Yeni taslak'}{A ? `, yürürlükteki Rev ${A.no} ile karşılaştırılıyor:` : ': yürürlükte revizyon yok, bütün adımlar yeni sayılıyor:'}</p>
          {fark.length > 0 ? <ul className="tc-rr1-liste">{fark.map((t, i) => <li key={i}>{t}</li>)}</ul> : farkDurumu === 'tam' && <p className="tc-rr1-ipucu">Fark yok.</p>}
          {farkDurumu === 'okunuyor' && <p className="tc-rr1-ipucu">Şartnameler okunuyor…</p>}
          {farkDurumu === 'okunamadi' && <p className="tc-rr1-ipucu" role="alert">Şartnameler okunamadı; şartname farkı bu listede yok.</p>}
        </div>
      )}
      {panel === 'gecmis' && (
        <div className="tc-rr1-rv-panel">
          <div className="tc-rr1-rv-row">
            <b>Revizyonlar</b><span className="tc-rr1-grow" />
            <GecmisDugmesi kayitlar={revs.flatMap((x) => (Number.isSafeInteger(Number(x.id)) ? [{ tablo: 'rota_revizyonu', anahtar: { id: Number(x.id) } }] : []))} />
            <Dugme tur="ikincil" simge="x" aria-label="Revizyonları kapat" onClick={() => { setPanel(null); }} />
          </div>
          <Tablo
            etiket={`${m.code} revizyon geçmişi`} satirlar={[...revs].reverse()} satirAnahtari={(x) => x.id} bosMesaj="Henüz revizyon yok."
            sutunlar={[
              { anahtar: 'no', baslik: 'Rev', hucre: (x) => <b>{x.no}</b> },
              { anahtar: 'durum', baslik: 'Durum', hucre: (x) => <span className={`tc-rr1-rvchip tc-rr1-rv-${x.status}`}>{REV_DURUMU[x.status]}</span> },
              { anahtar: 'acildi', baslik: 'Açıldı', hucre: (x) => tarih(x.created) },
              { anahtar: 'onay', baslik: 'Onay', hucre: (x) => tarih(x.approvedAt) },
              { anahtar: 'not', baslik: 'Not', hucre: (x) => x.note },
              {
                anahtar: 'eylem', baslik: '', csv: false,
                hucre: (x) => (
                  <span className="tc-rr1-teylem">
                    <Dugme tur="ikincil" onClick={() => { duzen.revSec(urunId, x.id); setPanel(null); }}>Göster</Dugme>
                    {x.status === 'onayli' && onaylayabilir && (
                      <Dugme tur="ikincil" onClick={() => {
                        setOnay({ baslik: `Rev ${x.no} yürürlüğe alınsın mı?`, metin: 'Önceki revizyon "Onaylı" olarak durur.', onayMetni: 'Yürürlüğe al', istasyonsuz: istasyonsuzMetni(x.data.steps, duzen.opAdi),
                          yap: () => eylem('yururlugeAl', x) });
                      }}>Yürürlüğe al</Dugme>
                    )}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}
      {panel === 'kopya' && yetki.rotaYaz && yetki.rotaTaslakAc && (
        <div className="tc-rr1-rv-panel">
          <p className="tc-rr1-ipucu">Gösterilen revizyon ({V ? `Rev ${V.no}` : 'taslak'}) başka bir ürüne taslak revizyon olarak kopyalanır; orada değiştirip onaylarsın.</p>
          <div className="tc-rr1-rv-row">
            <AramaliSecim etiket="Hedef ürün" deger={hedef} sec={setHedef} yerTutucu="Ürün seç"
              secenekler={[...h.malzeme.values()].filter((x) => x.id !== urunId && rotaSahibiOlur(x, duzen.adimlar(x.id).length, duzen.revler(x.id).length))
                .sort((x, y) => x.code.localeCompare(y.code, 'tr'))
                .map((x) => ({ deger: x.id, baslik: `${x.code} ${x.name}`, ...(duzen.adimlar(x.id).length ? { alt: 'rotası var, yeni revizyon olur' } : {}) }))} />
            <Dugme tur="birincil" disabled={hedef === ''} onClick={() => { if (duzen.kopyala(urunId, hedef)) { setPanel(null); urunSec(hedef); r.kokSec(hedef); } }}>Kopyala ve aç</Dugme>
          </div>
          <p className="tc-rr1-ipucu">Listede olmayan malzeme Malzeme Kataloğu&apos;nda açılır; kart onaylanınca burada seçilebilir.</p>
        </div>
      )}
      <OnayPenceresi
        acik={onay !== null} baslik={onay?.baslik ?? ''} onayMetni={onay?.onayMetni ?? 'Tamam'} tehlikeli={onay?.tehlikeli ?? false} yukleniyor={duzen.mesgul}
        onayla={() => { const o = onay; setOnay(null); if (o) void o.yap(); }} vazgec={() => { setOnay(null); }}
      >
        {onay?.metin}
        {onay?.istasyonsuz && <div className="tc-rr1-warnbox tc-rr1-onay-uyari" role="note"><b>{onay.istasyonsuz}</b><br />{ISTASYONSUZ_SONUCU}</div>}
      </OnayPenceresi>
    </div>
  );
}
