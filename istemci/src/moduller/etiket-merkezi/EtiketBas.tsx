import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import { okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import type { SecilebilirTur, AtlaCevabi, AtlaGovdesi, BaskilarCevabi, Basilmayan, BekleyenlerCevabi, BulCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { AramaKutusu, Bant, Dugme, DurumKutusu, Kart, KodOkuyucu, OnayPenceresi, Pencere, Sekmeler, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useBasim, type AzOnceBasilan, type Basim } from './basim.tsx';
import { olcuYazicilari, tasarimAnahtari, turOlcusu, turunOlculeri } from './cihaz-yazicisi.ts';
import { useCikmadi } from './cikmadi.tsx';
import { useGecikmeli } from './gecikmeli.ts';
import { BAS_ISLEMI } from './HizliBas.tsx';
import { HataliEtiketiAc } from './HataliEtiketiAc.tsx';
import { KAYIT_BASLIKLARI, kayitSablonTuru, kayitSecimiOku, secimSiniri } from './kayit-secimi.ts';
import { basilanSatirlari, bekleyenSatiri, bulunanSatiri, cikacakEtiket, kisaZaman, turlereAyir, type Satir, type Secili } from './satirlar.ts';
import { gorunenTurler, listedekiKayit, SECILEBILIR, SecimListesi, useSecim } from './SecerekBas.tsx';
import { SeciliEtiket, varsayilanAdet, type BasIstegi } from './SeciliEtiket.tsx';
import { TurSimgesi } from './tur-simgesi.tsx';
import { YaziciPenceresi } from './YaziciPenceresi.tsx';
import './etiket-merkezi.css';

// 900 px altında (telefon ve dik tablet) tek sütun; etiket satıra dokununca pencerede açılır.
const DAR = '(max-width: 899px)';
const TELEFON = '(max-width: 480px)';
function useEkran(sorgu: string): boolean {
  const [dar, setDar] = useState(() => window.matchMedia?.(sorgu).matches ?? false);
  useEffect(() => {
    const s = window.matchMedia?.(sorgu);
    if (!s) return undefined;
    const d = () => setDar(s.matches);
    s.addEventListener?.('change', d);
    return () => s.removeEventListener?.('change', d);
  }, [sorgu]);
  return dar;
}

// secimden: Seçerek bas sekmesinde işaretlenenler; basılınca işaretleri kalkar.
interface Is { basim: Basim; secililer: Secili[]; sor: boolean; olcu: EtiketOlcusu; secimden: boolean }
interface Sonuc { ton: 'tamam' | 'uyari' | 'hata'; metin: string; is: Is; baskiId?: number; basilmayanlar?: Basilmayan[]; belirsiz?: boolean }

const kayitlar = (is: Is): number => is.basim.kayit?.idler.length ?? 0;
function gittiMetni(is: Is, n: number | null): string {
  const { yazici } = is.basim;
  if (yazici.baglanti === 'tarayici') return 'Yazdırma penceresi açıldı; yazıcıyı orada seçin.';
  if (yazici.baglanti === 'dosya') return 'Komut dosyası indi. Yazıcının kendi aracıyla gönderin.';
  return `${n === null ? 'Etiketler' : `${String(n)} etiket`} ${yazici.yaziciAd} yazıcısına gönderildi. Kâğıdı alırken kontrol edin.`;
}
function gitmediMetni(is: Is, neden: string): string {
  const son = kayitlar(is) > 1 ? 'Hiçbiri basılmış sayılmadı; yazıcıdan çıkan varsa ayırın.'
    : is.secililer.some((s) => s.bekleyen !== null) ? "Etiket basılmadı, Basılacaklar'da bekliyor." : 'Etiket basılmadı.';
  return `${neden} ${son}`;
}

// Bu sayıdan çok etiket basmadan önce sorulur.
const SORU_ESIGI = 20;
// Uyan kayıtların hepsinde geçen parça emir numarasıdır: lotta ayrıntının sonunda, hatalı parçada adın başında yazar.
const ortakNo = (l: readonly { baslik: string; ayrinti: string }[]): string => {
  const [ilk, ...oteki] = l.map((x) => [...x.ayrinti.split(' · '), x.baslik.split(' ')[0]!]);
  return ilk?.reverse().find((p) => p !== '' && oteki.every((o) => o.includes(p))) ?? '';
};
// Okutulan kayıt listede yoksa olası nedenler; liste hangisi olduğunu söylemez.
const OKUNAMAZ: Partial<Record<string, string>> = {
  'hatali-parca': 'parça kabul edilmiş ya da emri görme yetkiniz yok.',
  'malzeme-karti': 'kapatılmış ya da emri görme yetkiniz yok.',
};
// Okutulan kod (LOC:, RAF:, CM1/): sunucudaki aramayla aynı ayrım. Yalnız öneki yazılmış metin daha kod değildir.
const kodMu = (q: string): boolean => /^(CM\d+[/.]|[A-Z]{2,3}:)\S/i.test(okutmaDuzelt(q));

export function EtiketBas() {
  const [adres] = useSearchParams();
  // Başka ekrandan yeni kayıtla gelince sayfa o kayıtla baştan kurulur.
  return <Sayfa key={`${adres.get('tur') ?? ''}-${adres.get('id') ?? ''}`} />;
}

function Sayfa() {
  const islemler = useOturum().data?.islemler ?? [];
  const okur = islemler.includes('etiket-merkezi.oku');
  const basabilir = islemler.includes(BAS_ISLEMI);
  const dar = useEkran(DAR);
  const telefon = useEkran(TELEFON);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [adres, setAdres] = useSearchParams();
  const [adresSecimi] = useState((): Secili | null => {
    const s = kayitSecimiOku(adres);
    const adet = /^[1-9][0-9]{0,2}$/.test(adres.get('adet') ?? '') ? Number(adres.get('adet')) : null;
    return s && { tur: s.tur, idler: s.idler, baslik: '', ayrinti: '', bekleyen: null, adet };
  });
  const sekme = adres.get('liste') === 'sec' ? 'sec' : adres.get('liste') === 'basilan' ? 'basilan' : 'bekleyen';
  const [ara, setAra] = useAdresAramasi();
  const aranan = useGecikmeli(ara.trim());
  const [okutuldu, setOkutuldu] = useState(false);
  const [kamera, setKamera] = useState(false);
  const [elle, setElle] = useState<{ anahtar: string; secili: Secili } | null>(adresSecimi && { anahtar: 'adres', secili: adresSecimi });
  const [ayrinti, setAyrinti] = useState(adresSecimi !== null);
  const [yaziciSec, setYaziciSec] = useState<{ olculer: EtiketOlcusu[]; olcu: EtiketOlcusu } | null>(null);
  const [soru, setSoru] = useState<{ is: Is; azOnce: AzOnceBasilan[] } | null>(null);
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const { bas: gonder, basiyor, sayfalar } = useBasim();
  const { isaretle, bekliyor: isaretleniyor } = useCikmadi();

  const bekleyen = useQuery({ queryKey: anahtarlar.bekleyenler, queryFn: () => api.get<BekleyenlerCevabi>('/etiket-merkezi/bekleyenler'), enabled: okur, refetchInterval: 60_000 });
  const defter = useQuery({ queryKey: anahtarlar.baskilar, queryFn: () => api.get<BaskilarCevabi>('/etiket-merkezi/baskilar'), enabled: okur });
  const secerek = sekme === 'sec';
  const secilebilir = gorunenTurler(islemler);
  const secilebilirMi = (t: string): t is SecilebilirTur => (secilebilir as string[]).includes(t);
  const secimi = useSecim(okur && secerek, kodMu(aranan) ? '' : aranan, secilebilir);
  const koliMi = secerek && secimi.tur === 'sevk-koli';
  // Yeni seçime başlanınca önceki basımın sonucu listeyi kapatmaz; geri alma Basılanlar'da durur.
  const secimVar = secerek && secimi.secili !== null;
  useEffect(() => { if (secimVar) setSonuc((o) => (o?.belirsiz ? o : null)); }, [secimVar]);
  useEffect(() => { setSonuc((o) => (o?.belirsiz ? o : null)); }, [secimi.tur]);
  const okut = async (kod: string) => {
    setAra('');
    try {
      const c = await api.get<BulCevabi>(`/etiket-merkezi/bul?q=${encodeURIComponent(kod)}`);
      const b = c.kayitlar.find((x) => secilebilirMi(x.tur)) ?? c.kayitlar[0];
      if (b === undefined) { bildir('uyari', `${kod}: ${c.neden ?? 'Kayıt bulunamadı.'}`); return; }
      if (!secilebilirMi(b.tur)) { bildir('uyari', `${b.baslik} seçerek basılmaz; Basılacaklar sekmesinde aratın.`); return; }
      // Emir kodu birden çok kaydı gösterebilir; hangisinin basılacağını kişi seçer.
      const uyan = c.kayitlar.filter((x) => secilebilirMi(x.tur));
      if (uyan.length > 1) { secimi.turSec(b.tur); setAra(ortakNo(uyan)); bildir('bilgi', `${kod}: ${String(uyan.length)} kayıt uyuyor, listeden işaretleyin.`); return; }
      if (b.tur === 'sevk-koli') { secimi.yalniz(b.tur, { id: b.id, baslik: b.baslik, ayrinti: b.ayrinti, grup: null, basim: b.basim, engel: null }); setAyrinti(true); return; }
      const k = await listedekiKayit(b.tur, b.id, b.baslik);
      if (k === null) bildir('uyari', `${b.baslik} işaretlenmedi: ${OKUNAMAZ[b.tur] ?? 'kapatılmış ya da stoğu bitmiş.'}`);
      else if (k.engel !== null) bildir('uyari', `İşaretlenmedi: ${k.engel}`);
      else if (!secimi.okutulan(b.tur, k)) bildir('uyari', `${b.baslik} işaretlenmedi: bir seferde en çok ${String(secimSiniri)} kayıt basılır.`);
    } catch (h) { bildir('hata', hataIletisi(h, 'Okutulan kod aranamadı; yeniden deneyin.')); }
  };
  // El okuyucusu kodu arama kutusuna yazar; ön ekli kod düz yazı gibi süzülmez, kaydı işaretler.
  const okunanKod = secerek && kodMu(aranan) && ara.trim() === aranan ? aranan : null;
  useEffect(() => { if (okunanKod !== null) void okut(okunanKod); }, [okunanKod]);
  const [cokOnay, setCokOnay] = useState<BasIstegi | null>(null);
  const araniyor = !secerek && aranan.length >= 2;
  const bulunan = useQuery({
    queryKey: [...anahtarlar.bul, aranan], enabled: okur && araniyor,
    queryFn: () => api.get<BulCevabi>(`/etiket-merkezi/bul?q=${encodeURIComponent(aranan)}`),
  });
  const atlama = useMutation({
    mutationFn: (g: AtlaGovdesi) => api.post<AtlaCevabi>('/etiket-merkezi/bekleyenler/atla', g, { istekKimligi: yeniIstekKimligi() }),
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler }); },
  });

  const baskilar = defter.data?.baskilar ?? [];
  const bekleyenler = bekleyen.data?.bekleyenler ?? [];
  const bekleyenSatirlari = bekleyenler.map((b) => bekleyenSatiri(b, baskilar));
  const bulunanlar = (bulunan.data?.kayitlar ?? []).map((k) => bulunanSatiri(k, bekleyenler));
  // Ekrandaki sırayla: bir etiket basılınca sıradaki seçilir.
  const sirali = turlereAyir(bekleyenSatirlari).flatMap((g) => g.satirlar);

  // Tek sonuç kendiliğinden seçilir; dar ekranda pencereyi yalnız okutma açar, yazarken klavyenin önüne geçmez.
  const tekil = bulunan.isSuccess && bulunanlar.length === 1 && ara.trim() === aranan ? bulunanlar[0]! : null;
  const tekAnahtar = tekil === null ? null : `${tekil.anahtar}|${aranan}`;
  const [gorulen, setGorulen] = useState<string | null>(null);
  if (tekAnahtar !== gorulen) {
    setGorulen(tekAnahtar);
    if (tekil !== null) { setElle({ anahtar: tekil.anahtar, secili: tekil }); if (okutuldu) setAyrinti(true); setOkutuldu(false); }
  }
  const ilk = !dar && !araniyor && sekme === 'bekleyen' ? sirali[0] ?? null : null;
  const secim = secerek ? secimi.secili && { anahtar: `secim-${secimi.tur}${koliMi ? String(secimi.secili.idler[0]) : ''}`, secili: secimi.secili } : elle ?? (ilk && { anahtar: ilk.anahtar, secili: ilk });

  const sec = (s: Satir) => { setElle({ anahtar: s.anahtar, secili: s }); setAyrinti(true); };
  const yaziciAc = (olculer: readonly EtiketOlcusu[], olcu: EtiketOlcusu) => setYaziciSec({ olculer: [...olculer], olcu });

  const calistir = async (is: Is) => {
    setSoru(null); setSonuc(null);
    const c = await gonder(is.basim, is.sor);
    if (c.durum === 'sor') { setSoru({ is, azOnce: c.azOnce }); return; }
    setAyrinti(false);
    if (c.durum === 'belirsiz') { setSonuc({ ton: 'uyari', is, belirsiz: true, metin: 'Etiket çıktı mı bilinmiyor, yazıcıya bakın. Çıkmadıysa yeniden deneyin; çıktıysa ikinci etiket çıkmaz.' }); return; }
    if (c.durum === 'gitmedi') { setSonuc({ ton: 'hata', is, metin: gitmediMetni(is, c.neden), basilmayanlar: c.basilmayanlar ?? [] }); return; }
    // Sunucu bulamadığı kaydın numarasını bilmez; işaretlenen kaydınki listeden bilinir.
    const kayitTuru = is.basim.kayit?.tur ?? '';
    const basilmayanlar = c.basilmayanlar.map((b) => { const no = is.secimden && b.baslik === null ? secimi.baslik(kayitTuru, b.id) : null; return no === null ? b : { ...b, baslik: no, neden: 'bulunamadı ya da kapatıldı' }; });
    setSonuc({ ton: 'tamam', is, metin: gittiMetni(is, c.etiketSayisi), baskiId: c.baskiId, basilmayanlar });
    if (is.secimden) { secimi.cikar(kayitTuru, is.basim.kayit?.idler ?? []); return; }
    if (dar || araniyor || sekme !== 'bekleyen' || !is.secililer.some((s) => s.bekleyen !== null)) return;
    const basilan = new Set(is.secililer.flatMap((s) => s.idler.map((id) => `${s.tur}-${String(id)}`)));
    const kalan = sirali.filter((s) => !basilan.has(s.anahtar));
    const son = sirali.findLastIndex((s) => basilan.has(s.anahtar));
    const sonraki = kalan.find((s) => sirali.indexOf(s) > son) ?? kalan[0];
    setElle(sonraki ? { anahtar: sonraki.anahtar, secili: sonraki } : null);
  };
  const basla = (secililer: readonly Secili[], { olcu, adet, koli = null }: { olcu: EtiketOlcusu; adet: number; koli?: BasIstegi['koli'] }) => {
    const ilkSecili = secililer[0];
    if (ilkSecili === undefined || basiyor) return;
    const tur = kayitSablonTuru(ilkSecili.tur);
    const yazici = olcuYazicilari()[olcu];
    if (yazici === undefined) { yaziciAc(turunOlculeri(tur), olcu); return; }
    const idler = [...new Set(secililer.flatMap((s) => s.idler))].slice(0, secimSiniri);
    // "Yeniden bas" bilerek ikinci etikettir; bekleyen ve adresle gelen kayıtta az önce basıldıysa sorulur.
    const sor = secerek || secililer.some((s) => s.bekleyen !== null) || secililer[0] === adresSecimi || elle?.anahtar === 'adres';
    void calistir({ secililer: [...secililer], sor, olcu, secimden: secerek, basim: { sablonAnahtar: tasarimAnahtari(tur, olcu)!, adet, yazici, kayit: { tur: ilkSecili.tur, idler, ...(koli ? { koli } : {}) } } });
  };
  const satirdanBas = (l: readonly Satir[]) => { const s = l[0]; if (s) basla(l, { olcu: turOlcusu(kayitSablonTuru(s.tur)), adet: s.adet ?? varsayilanAdet(s.tur) }); };

  const atla = async (tur: Secili['tur'], idler: readonly number[]): Promise<boolean> => {
    try { await atlama.mutateAsync({ tur: tur as AtlaGovdesi['tur'], idler: [...idler] }); return true; } catch (h) { bildir('hata', hataIletisi(h, 'Listeden düşürülemedi; yeniden deneyin.')); return false; }
  };
  const basilmayacak = async (s: Secili) => { if (await atla(s.tur, s.idler)) { bildir('tamam', `${s.baslik} Basılacaklar'dan çıkarıldı.`); setElle(null); setAyrinti(false); } };
  // Az önce basılanlar listeden düşer, kalanı basılır.
  const basilaniAtla = async () => {
    if (soru === null) return;
    const { is, azOnce } = soru;
    setSoru(null);
    const cikan = new Set(azOnce.map((a) => a.id));
    const beklenen = is.secililer.filter((s) => s.bekleyen !== null && s.idler.some((id) => cikan.has(id)));
    if (beklenen.length > 0) await atla(beklenen[0]!.tur, beklenen.flatMap((s) => s.idler));
    const kalan = is.secililer.map((s) => ({ ...s, idler: s.idler.filter((id) => !cikan.has(id)) })).filter((s) => s.idler.length > 0);
    if (kalan.length === 0) { setElle(null); setAyrinti(false); if (is.secimden) bildir('bilgi', 'Hiçbiri basılmadı; seçilenlerin hepsi az önce basılmıştı.'); return; }
    await calistir({ ...is, secililer: kalan, basim: { ...is.basim, kayit: { ...is.basim.kayit!, idler: kalan.flatMap((s) => s.idler) } } });
  };
  // Adres değişince sayfa o etiketle baştan kurulur.
  const hataliAc = (id: number) => setAdres({ tur: 'hatali-parca', id: String(id) });
  const cikmadi = async (baskiId: number, secimden = false) => {
    try { await isaretle(baskiId, 'cikmadi'); setSonuc(null); bildir('tamam', secimden ? 'Çıkmadı olarak yazıldı; kayıtlar bu basımda basılmamış sayılır.' : "Çıkmadı olarak yazıldı; etiket Basılacaklar'a döndü."); } catch (h) { bildir('hata', hataIletisi(h, 'İşaretlenemedi; yeniden deneyin.')); }
  };

  if (!okur) return <Kart baslik="Etiket bas"><DurumKutusu durum="bos" mesaj="Etiket listesini görme yetkiniz yok. Etiketler kendi ekranındaki düğmeyle basılır." /></Kart>;

  const satir = (s: Satir) => (
    <li key={s.anahtar} className="tc-etk-kayit" data-secili={!dar && secim?.anahtar === s.anahtar ? '' : undefined}>
      <button type="button" className="tc-etk-kayit-ac" aria-label={`${s.baslik} etiketini göster`} onClick={() => sec(s)}>
        <TurSimgesi tur={s.tur} />
        <span className="tc-etk-kayit-govde">
          <strong className="tc-etk-no">{s.baslik}</strong>
          <span className="tc-etk-not">{s.ayrinti.split(' · ').map((p, i) => <Fragment key={i}>{i > 0 && ' · '}<span className="tc-etk-parca">{p}</span></Fragment>)}</span>
          {s.durum && <span className={s.durum.ton === 'hata' ? 'tc-etk-hata' : 'tc-etk-not'}>{s.durum.metin}</span>}
        </span>
      </button>
      <div className="tc-etk-kayit-son">
        {s.zaman !== null && <time className="tc-etk-saat" dateTime={s.zaman}>{kisaZaman(s.zaman)}</time>}
        {s.baski?.isaretlenebilir && s.baski.dusum === null && basabilir && <Dugme aria-label={`${s.baslik} çıkmadı`} disabled={isaretleniyor} onClick={() => { void cikmadi(s.baski!.id); }}>Çıkmadı</Dugme>}
        {basabilir && (s.tur === 'sevk-koli'
          // Koli sayısı basmadan önce girilir.
          ? <Dugme simge="printer" aria-label={`${s.baslik} koli gir`} onClick={() => sec(s)}>Koli gir</Dugme>
          : <Dugme simge="printer" tur={s.bekleyen ? 'birincil' : 'ikincil'} disabled={basiyor} aria-label={`${s.baslik} ${s.basildi ? 'yeniden bas' : 'bas'}`} onClick={() => satirdanBas([s])}>{s.basildi ? 'Yeniden bas' : cikacakEtiket([s]) > 1 ? `Bas (${String(cikacakEtiket([s]))})` : 'Bas'}</Dugme>)}
      </div>
    </li>
  );
  const gruplar = (l: readonly Satir[]) => turlereAyir(l).map(({ tur, satirlar: g }) => {
    const toplu = g.slice(0, secimSiniri);
    return (
      <section key={tur} className="tc-etk-grup" aria-label={KAYIT_BASLIKLARI[tur]}>
        <header className="tc-etk-grup-ust">
          <h3>{KAYIT_BASLIKLARI[tur]}</h3><span className="tc-etk-not">{g.length}</span>
          {basabilir && g.length > 1 && g.every((s) => s.bekleyen !== null) && (
            <Dugme simge="printer" disabled={basiyor} aria-label={`${KAYIT_BASLIKLARI[tur]}: hepsini bas`} onClick={() => satirdanBas(toplu)}>{g.length > toplu.length ? `İlk ${String(toplu.length)} kaydı bas` : `Hepsini bas (${String(cikacakEtiket(g))}${telefon ? '' : ' etiket'})`}</Dugme>
          )}
        </header>
        <ul className="tc-etk-kayitlar-listesi">{g.map(satir)}</ul>
      </section>
    );
  });

  const olcu = secim ? turOlcusu(kayitSablonTuru(secim.secili.tur)) : '100x100';
  const yazici = olcuYazicilari()[olcu];
  const sonGiden = yazici && baskilar.find((b) => b.yazici === yazici.yaziciAd);
  const yaziciSatiri = basabilir && (
    <div className="tc-etk-yazici">
      <span>
        <strong className="tc-etk-parca">{yazici ? yazici.yaziciAd : `${olcu} yazıcısı seçilmedi`}</strong>{' '}
        {yazici && <span className="tc-etk-not">{yazici.kagit === 'a4' ? `${olcu} · A4 kâğıt` : olcu}</span>}{' '}
        {sonGiden && <span className={sonGiden.sonuc === 'hata' ? 'tc-etk-hata' : 'tc-etk-not tc-etk-yazici-not'}>{sonGiden.sonuc === 'hata' ? `son deneme gitmedi, ${kisaZaman(sonGiden.zaman)}` : `son etiket ${kisaZaman(sonGiden.zaman)}`}</span>}
      </span>
      <Dugme simge="printer" aria-label={yazici ? 'Yazıcı değiştir' : 'Yazıcı seç'} onClick={() => yaziciAc(secim ? turunOlculeri(kayitSablonTuru(secim.secili.tur)) : [olcu], olcu)}>{yazici ? 'Değiştir' : 'Yazıcı seç'}</Dugme>
    </div>
  );
  // Telefonda liste yer bulsun diye yazıcı, basılan yerde (pencerede) durur.
  const yaziciPencerede = secerek && telefon;
  let eylem: ReactNode;
  if (sonuc?.ton === 'tamam') eylem = <Dugme disabled={isaretleniyor} onClick={() => { void cikmadi(sonuc.baskiId!, sonuc.is.secimden); }}>Çıkmadı</Dugme>;
  else if (sonuc) {
    eylem = (
      <div className="tc-etk-dugmeler">
        <Dugme yukleniyor={basiyor} onClick={() => { void calistir({ ...sonuc.is, basim: { ...sonuc.is.basim, yazici: sonuc.belirsiz ? sonuc.is.basim.yazici : olcuYazicilari()[sonuc.is.olcu] ?? sonuc.is.basim.yazici } }); }}>Yeniden dene</Dugme>
        {!sonuc.belirsiz && <Dugme onClick={() => yaziciAc([sonuc.is.olcu], sonuc.is.olcu)}>Başka yazıcı</Dugme>}
      </div>
    );
  }
  const bant = sonuc && (
    <Bant ton={sonuc.ton} eylem={eylem}>
      {sonuc.metin}
      {sonuc.ton === 'tamam' && kayitlar(sonuc.is) > 1 && ` Çıkmadı derseniz ${String(kayitlar(sonuc.is))} kaydın hepsi basılmamış sayılır.`}
      {sonuc.ton === 'tamam' && (sonuc.basilmayanlar?.length ?? 0) > 0 && <ul className="tc-etk-basilmayan">{sonuc.basilmayanlar!.map((b) => <li key={b.id}>{`Basılmadı: ${b.baslik ?? `kayıt ${String(b.id)}`} ${b.neden}.`}</li>)}</ul>}
      <HataliEtiketiAc basilmayanlar={sonuc.basilmayanlar ?? []} ac={hataliAc} />
    </Bant>
  );

  let govde: ReactNode;
  if (araniyor) {
    govde = bulunan.isPending ? <DurumKutusu durum="yukleniyor" />
      : bulunan.isError ? <DurumKutusu durum="hata" hata={bulunan.error} yenile={() => { void bulunan.refetch(); }} />
      : bulunanlar.length === 0 ? <DurumKutusu durum="bos" mesaj={bulunan.data.neden ?? `“${aranan}” için etiketi basılacak kayıt bulunamadı.`} />
      : gruplar(bulunanlar);
  } else {
    const basilanlar = basilanSatirlari(baskilar);
    const kaynak = sekme === 'bekleyen' ? bekleyen : defter;
    govde = (<>
      <Sekmeler etiket="Liste" secili={sekme} sec={(s) => { setElle(null); setAdres(s === 'bekleyen' ? {} : { liste: s }, { replace: true }); }}
        sekmeler={[{ anahtar: 'bekleyen', baslik: 'Basılacaklar', sayi: bekleyenler.length }, { anahtar: 'sec', baslik: 'Seçerek bas' }, { anahtar: 'basilan', baslik: 'Basılanlar' }]} />
      {secerek ? <SecimListesi secim={secimi} dar={dar} telefon={telefon} basabilir={basabilir} koliGir={(k) => { secimi.yalniz('sevk-koli', k); setAyrinti(true); }} />
        : kaynak.isPending ? <DurumKutusu durum="yukleniyor" />
        : kaynak.isError ? <DurumKutusu durum="hata" hata={kaynak.error} yenile={() => { void kaynak.refetch(); }} />
        : sekme === 'bekleyen' ? (bekleyenler.length === 0 ? <DurumKutusu durum="bos" mesaj="Bekleyen etiket yok." /> : gruplar(bekleyenSatirlari))
        : basilanlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Henüz basılmış etiket yok." /> : <ul className="tc-etk-kayitlar-listesi">{basilanlar.map(satir)}</ul>}
    </>);
  }
  const panel = secim && (
    <SeciliEtiket key={`${secim.anahtar}-${olcu}-${yazici ? `${String(yazici.yaziciId)}-${JSON.stringify(yazici.olcu ?? null)}` : ''}`} secili={secim.secili} basabilir={basabilir} basiyor={basiyor}
      yazici={yaziciPencerede ? yaziciSatiri : null} bas={(i) => { if (secerek && (i.etiketSayisi ?? 0) > SORU_ESIGI && olcuYazicilari()[i.olcu]) setCokOnay(i); else basla([i.secili], i); }} hataliAc={hataliAc} atla={secim.secili.bekleyen ? () => { void basilmayacak(secim.secili); } : null} />
  );
  const malKabul = soru?.is.basim.kayit?.tur === 'mal-kabul';
  const birden = soru !== null && kayitlar(soru.is) > soru.azOnce.length;
  return (
    <div className="tc-etk-bas">
      <Kart baslik="Etiket bas" simge="printer">
        <div className="tc-etk-sol">
          <div className="tc-etk-ara">
            <AramaKutusu etiket="Etiket bul" deger={ara} degistir={(d) => { setAra(d); setOkutuldu(false); }} yerTutucu={secerek ? `${SECILEBILIR[secimi.tur].ad} içinde ara` : telefon ? 'Lot, emir, raf' : 'Okutun ya da yazın: lot, emir, raf, malzeme, teslim'} />
            <Dugme simge="scan" aria-label="Etiket kodunu okut" onClick={() => setKamera(true)}>Okut</Dugme>
          </div>
          {!yaziciPencerede && yaziciSatiri}
          {!dar && bant}
          {govde}
          {dar && (bant || (secerek && !koliMi && secimi.secili)) && (
            <div className="tc-etk-alt">
              {bant}
              {secerek && !koliMi && secimi.secili && !ayrinti && <div className="tc-etk-secim-cubugu"><strong>{`${String(secimi.secili.idler.length)} seçili`}</strong><Dugme simge="x" aria-label="Seçimi temizle" onClick={secimi.temizle}>{telefon ? null : 'Temizle'}</Dugme><Dugme tur="birincil" simge="printer" onClick={() => setAyrinti(true)}>{!basabilir ? 'Önizle' : telefon ? 'Etiket bas' : 'Etiketleri bas'}</Dugme></div>}
            </div>
          )}
        </div>
      </Kart>
      {!dar && <aside className="tc-etk-sag" aria-label="Seçili etiket"><Kart baslik="Seçili etiket">{panel ?? <DurumKutusu durum="bos" mesaj={koliMi ? 'Listeden Koli gir deyin.' : secerek ? 'Listeden kayıt işaretleyin.' : 'Listeden bir etiket seçin.'} />}</Kart></aside>}
      {dar && ayrinti && panel && <Pencere acik yaziSorusu={!secerek} kapat={() => { setAyrinti(false); setElle(null); if (koliMi) secimi.temizle(); }} baslik={koliMi ? 'Koli etiketi' : secerek ? 'Seçilen etiketler' : 'Etiket'}>{panel}</Pencere>}
      {kamera && (
        <Pencere acik kapat={() => setKamera(false)} baslik="Kodu okutun">
          <KodOkuyucu kendiliginden dokunmatikteOdakYok okundu={(k) => { setKamera(false); if (secerek) { void okut(k); return; } setOkutuldu(true); setAra(k); }} ipucu={secerek ? 'Okutulan kayıt listede işaretlenir; etiket Bas deyince çıkar.' : 'Okutmak yalnız kaydı bulur; etiket Bas deyince çıkar.'} />
        </Pencere>
      )}
      {cokOnay && (
        <OnayPenceresi acik baslik={`${String(cokOnay.etiketSayisi)} etiket basılsın mı?`} onayMetni={`Bas · ${String(cokOnay.etiketSayisi)} etiket`} vazgec={() => setCokOnay(null)} onayla={() => { const i = cokOnay; setCokOnay(null); basla([i.secili], i); }}>
          <ul className="tc-etk-basilmayan">
            <li>{cokOnay.koli ? `Sevk kolisi: ${String(cokOnay.koli.sayi)} koli, her birine ${String(cokOnay.adet)} etiket.` : `${SECILEBILIR[secimi.tur].ad}: ${String(cokOnay.secili.idler.length)} kayıt, her birinden ${String(cokOnay.adet)}${(cokOnay.etiketSayisi ?? 0) > cokOnay.secili.idler.length * cokOnay.adet ? '; birden çok yerde duran malzemeye her yer için ayrı etiket' : ''}.`}</li>
            <li>{`Yazıcı: ${olcuYazicilari()[cokOnay.olcu]?.yaziciAd ?? ''}, etiket ${cokOnay.olcu} mm${cokOnay.a4Sayfa === undefined ? '' : `, A4 kâğıt, ${String(cokOnay.a4Sayfa)} sayfa`}.`}</li>
            {secimi.basilmis > 0 && <li>{`${String(secimi.basilmis)} kaydın etiketi daha önce basılmış; ikinci etiket çıkar.`}</li>}
          </ul>
        </OnayPenceresi>
      )}
      {yaziciSec && <YaziciPenceresi olculer={yaziciSec.olculer} olcu={yaziciSec.olcu} kapat={() => setYaziciSec(null)} />}
      {soru && (
        <Pencere acik kapat={() => setSoru(null)} baslik={soru.azOnce.length > 1 ? 'Bu etiketler az önce basıldı' : 'Bu etiket az önce basıldı'} alt={(<>
          {malKabul
            ? <Dugme data-ilk-odak="" onClick={() => setSoru(null)}>Vazgeç</Dugme>
            : <Dugme data-ilk-odak="" onClick={() => { void basilaniAtla(); }}>{birden ? (soru.azOnce.length > 1 ? 'Bunları atla, ötekileri bas' : 'Bunu atla, ötekileri bas') : soru.is.secililer.some((s) => s.bekleyen) ? 'Basma, listeden düşür' : 'Basma'}</Dugme>}
          <Dugme tur="birincil" onClick={() => { void calistir({ ...soru.is, sor: false }); }}>Yine de bas</Dugme>
        </>)}>
          <ul className="tc-etk-basilmayan">{soru.azOnce.map((a) => <li key={`${String(a.id)}-${a.baslik}`}>{`${a.baslik}: ${[kisaZaman(a.zaman), a.kisi, a.yazici].filter(Boolean).join(', ')}.`}</li>)}</ul>
          <p>“Yine de bas” ikinci etiketi çıkarır. Pencereyi kapatırsanız hiçbir şey basılmaz.</p>
        </Pencere>
      )}
      {sayfalar}
    </div>
  );
}
