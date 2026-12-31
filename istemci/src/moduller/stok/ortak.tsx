import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Islem } from '#paylasilan/islemler.ts';
import type { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { FasonFazlasiKalemi, FasonMalzemeKalemi, HareketCevabi, KabulAsimi, KaliteDurumu, MalKabulCevabi, MalKabulGovdesi, OlagandisiMiktar, Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  FasonFazlasiPenceresi, fasonFazlasiBilgisi, fasonFazlasiOnayliMi, fasonFazlasiSonucu, fasonFazlasiniOnayla, fasonMalzemesiBilgisi, FasonMalzemesiPenceresi, fasonMalzemesiniYanitla, fasonMalzemesiYanitliMi,
  OnayPenceresi, Rozet, useBildirim,
} from '../../ortak/arayuz/index.ts';
import { AraDugmesi, AramaPenceresi, useAramaKisayolu } from './Arama.tsx';
import { ApiHatasi, api, eskiSurumHatasiMi, hataIletisi, type YazmaSecenegi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BelirsizMiktarHatasi, belirsizMiktarVar, miktarMetni } from './gorunum.ts';
import { BaskaIsPenceresi, baskaIsBilgisi, baskaIsOnayla, type BaskaIsSorusu } from './BaskaIsOnayi.tsx';
import { GoturulenPenceresi, goturulenSorusu } from './GoturulenOnayi.tsx';
import { KartOnayiPenceresi, kartOnayiBilgisi } from './KartOnayi.tsx';
import type { KartOnayi } from './KartOnayi.tsx';
import { KabulAsimiPenceresi, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { OlagandisiMiktarPenceresi, olagandisiMiktarBilgisi } from './OlagandisiMiktar.tsx';
import { receteDisiMi } from './KartsizTeslim.tsx';
import { donusSecimiBilgisi } from './EmirsizFason.tsx';
import { EmirSecimiPenceresi, emirSecimiBilgisi, type EmirSecimi } from './EmirSecimi.tsx';

// Sunucuda tekrar korumalı stok komutu (mal kabul, hareket yazan komutlar, sepet, toplama açma): tek kimlikle gider; cevabı
// yitirilen gönderim aynı kimlikle yeniden denenir, komut en çok bir kez uygulanır. Denemeler sonucu bilinmeden tükenirse
// (ağ kopuk, zaman aşımı, 5xx) komut sunucuda yazılmış olabilir: kullanıcının aynı komutu elle yeniden göndermesi de aynı
// kimliği taşır, yoksa ağ dönünce ikinci mal kabul yazılırdı. Kimlik başarıda ya da sunucunun kararıyla (4xx) bırakılır.
const sonucuBilinmeyenler = new Map<string, string>();
export async function korumaliPost<T>(yol: string, govde: unknown, secenek: Pick<YazmaSecenegi, 'kayitDegil'> = {}): Promise<T> {
  const anahtar = `${yol}\n${JSON.stringify(govde)}`;
  const istekKimligi = sonucuBilinmeyenler.get(anahtar) ?? yeniIstekKimligi();
  sonucuBilinmeyenler.set(anahtar, istekKimligi);
  try {
    const cevap = await tekrarKorumaliGonder((deneme) => api.post<T>(yol, govde, { ...deneme, ...secenek }), { istekKimligi });
    sonucuBilinmeyenler.delete(anahtar);
    return cevap;
  } catch (hata) {
    if (!yenidenDenenebilirMi(hata)) sonucuBilinmeyenler.delete(anahtar);
    throw hata;
  }
}

export function useIslem(islem: Islem): boolean {
  return (useOturum().data?.islemler ?? []).includes(islem);
}
// 5416: işin neyi, kimden beklediği (Depo işleri, Depo sevk).
export const nedenHucresi = (neden: string | null | undefined): ReactNode => (neden == null ? null : <span className="tc-stok-neden">{neden}</span>);
// Emir numarası; emir sayfasını açamayan kişide (depocu) düz yazıdır, bağlantı yetki hatasına götürmez.
export function EmirBagi({ id, no }: { id: number; no: string | null }) {
  const acar = useIslem('sayfa.uretim-emirleri');
  const metin = no ?? `#${id}`;
  return acar ? <Link className="tc-stok-bag" to={`/uretim-emirleri/${id}`}>{metin}</Link> : <>{metin}</>;
}
// Haritadan eşleme raf, konum ya da depo haritası eyleminden biriyle koşar (3165 a; sunucudaki ESLEME ile aynı).
const ESLEME: readonly Islem[] = ['stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz'];
export function useEsleyebilir(): boolean {
  const islemler = useOturum().data?.islemler ?? [];
  return ESLEME.some((i) => islemler.includes(i));
}
// Tam stok okuması sunucudaki OKUMA ile aynıdır: sayfa.stok ya da herhangi bir stok işlemi; stok.istek tek başına açmaz (soru 93 a).
// Liste istemcide yazılır (paylasilan değeri zod taşıyabilir); eksik işlem tip denetiminde yakalanır.
const STOK_OKUMA = ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama', 'stok.statu-degistir', 'stok.eksi-onayla', 'stok.skt-onayla'] as const;
const stokOkumaTam: [Exclude<(typeof STOK_ISLEMLERI)[number], (typeof STOK_OKUMA)[number]>] extends [never] ? true : never = true;
export function useStokOkur(): boolean {
  const islemler = useOturum().data?.islemler ?? [];
  return stokOkumaTam && islemler.some((i) => (STOK_OKUMA as readonly string[]).includes(i));
}

// Sayfa başı: önizlemedeki düzen (başlık, bir satır açıklama, sağda eylemler) ve her ekranda arama (/).
// 134 a: serbest parça rozetsizdir; karar bekleyen, şartlı ve red parça her bakiye ve teslim satırında görünür.
const KALITE_ROZETI: Record<Exclude<KaliteDurumu, 'serbest'>, { etiket: string; ton: 'uyari' | 'hata' | 'bilgi' }> = {
  karar_bekliyor: { etiket: 'Karar bekliyor', ton: 'uyari' }, sartli: { etiket: 'Şartlı', ton: 'bilgi' }, red: { etiket: 'Red', ton: 'hata' },
};
export const kaliteAdi = (durum: KaliteDurumu | undefined): string | null => (durum === undefined || durum === 'serbest' ? null : KALITE_ROZETI[durum].etiket);
// 5349: hatalı parçanın teslimi lotuyla okunur; aynı işten iki hatalı gelince kalite elindeki etiketi satırla eşler. Başka teslimde null.
export const hataliAdi = (t: Pick<Teslim, 'hataliLotNo'>): string | null => (t.hataliLotNo === undefined ? null : `${t.hataliLotNo} · hatalı parça`);
export function KaliteRozeti({ durum }: { durum: KaliteDurumu | undefined }) {
  if (durum === undefined || durum === 'serbest') return null;
  return <Rozet ton={KALITE_ROZETI[durum].ton}>{KALITE_ROZETI[durum].etiket}</Rozet>;
}

// Sabit sayfa açıklaması telefonda iki satırda kesilir (stok.css); içinde iş kuralı olduğundan "Devamı" tamamını açar.
// Bilgisayarda uzun metin (data-uzun) düğmelerin yanına sıkışmaz, altlarında tam genişlikte durur.
// Düğme yalnız metin gerçekten kesildiyse çıkar. Kaydın kendi bilgisi (miktar, irsaliye no) `alt`ta kalır ve kesilmez.
const YANA_SIGAN_HARF = 90;
function Aciklama({ metin }: { metin: ReactNode }) {
  const p = useRef<HTMLParagraphElement>(null);
  const kimlik = useId();
  const [acik, setAcik] = useState(false);
  const [kesik, setKesik] = useState(false);
  useLayoutEffect(() => {
    const e = p.current;
    if (!e || acik) return;
    const olc = () => setKesik(e.scrollHeight > e.clientHeight + 1);
    olc();
    if (typeof ResizeObserver === 'undefined') return;
    const g = new ResizeObserver(olc);
    g.observe(e);
    return () => g.disconnect();
  }, [acik, metin]);
  return (
    <>
      <p ref={p} id={kimlik} className="tc-stok-alt tc-stok-aciklama" data-acik={acik || undefined} data-uzun={(typeof metin === 'string' && metin.length > YANA_SIGAN_HARF) || undefined}>{metin}</p>
      {(kesik || acik) && (
        <button type="button" className="tc-stok-bag tc-stok-aciklama-dugme" aria-expanded={acik} aria-controls={kimlik} onClick={() => setAcik(!acik)}>
          {acik ? 'Kısalt' : 'Devamı'}
        </button>
      )}
    </>
  );
}

export function SayfaBasi({ baslik, alt, aciklama, sag }: { baslik: string; alt?: ReactNode; aciklama?: ReactNode; sag?: ReactNode }) {
  const [arama, setArama] = useState(false);
  useAramaKisayolu(() => setArama(true));
  return (
    <>
      <div className="tc-stok-bas">
        <div>
          <h2 className="tc-stok-baslik">{baslik}</h2>
          {alt !== undefined && <p className="tc-stok-alt">{alt}</p>}
          {aciklama !== undefined && <Aciklama metin={aciklama} />}
        </div>
        <div className="tc-stok-eylem">{sag}<AraDugmesi ac={() => setArama(true)} /></div>
      </div>
      {arama && <AramaPenceresi kapat={() => setArama(false)} />}
    </>
  );
}

// Satırın miktarıyla açılan kutu: kişi yazmadıysa satır tazelendikçe izler, yazdıysa yazdığı kalır; `birak` yeniden izletir.
// useState ile ilk miktarda kalan kutu, sayım arttıktan sonra eski adedi gönderirdi.
export function useIzleyenGirdi(guncel: string): [deger: string, yaz: (deger: string) => void, birak: () => void] {
  const [yazilan, setYazilan] = useState<string | null>(null);
  return [yazilan ?? guncel, setYazilan, () => setYazilan(null)];
}

const KAYDEDILEMEDI = 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.';
// Yetersiz stokta sunucu ONAY_GEREKLI döner (DEP-02); kullanıcı onaylarsa aynı komut `eksiOnay: true` ile yinelenir (DEP-03).
// Emre giden malzemenin kartı (632 a) aynı yolla sorulur; onay `kartOnayi: true` ile yinelenir.
// 4820: siparişi aşan mal kabul de sorulur; onay görülen sayıyla (`asimOnayi`) yinelenir; siparişsiz satırın alışılmıştan çok
// büyük miktarı da (`miktarOnayi`, 4927). soruBekliyor: komut hatayla değil bu sorulardan biriyle durdu.
// sessiz: ekran sonucu kendi gösteriyorsa (tam ekran akış) hata ve başarı bildirimi çıkmaz; eski hata bildirimi her yeni denemede kapanır.
// uyariEkranda: kabulün uyarılarını ekran sonucun yanında kendi gösterir ve sonuç gözün önündedir; bildirim çıkmaz. Uzun formda sonuç
// ekranın dışında kalabilir, orada uyarı bildirimle de verilir.
// Bildirimle verilen kabul uyarısı kapanınca başka yerde okunmaz: olağan bildirimden uzun durur.
const KABUL_UYARISI_MS = 15_000;
// Kayıt yazıldı ama bir eksik kaldı (4828: siparişe bağlanamayan fason dönüşü); mal kabul dışındaki cevaplarda yoktur.
export const kabulUyarilari = (cevap: unknown): readonly string[] => (cevap as Pick<MalKabulCevabi, 'uyarilar'> | null | undefined)?.uyarilar ?? [];
// Hareket yazıldı ama kişinin bilmesi gereken bir sonucu var (kararı bekleyen parça düştü, geri dönen parça uygunsuzluğa katıldı).
// Kalan uyarı başka yerde okunmaz: kişi kapatana kadar (bir gün) durur.
const KALAN_UYARI_MS = 86_400_000;
export const hareketUyarisi = (cevap: unknown): { metin: string; sure: number } | null => {
  const c = cevap as Partial<HareketCevabi> | null | undefined;
  const alinan = (cevap as Partial<TeslimCevabi> | null | undefined)?.teslim?.durum === 'teslim';
  return (Array.isArray(c?.hareketIdler) || alinan) && c?.uyari !== undefined ? { metin: c.uyari, sure: c.uyariKalir === true ? KALAN_UYARI_MS : KABUL_UYARISI_MS } : null;
};
// Sonuç satırının yanında durur: kişinin birine haber vermesi gerekebilir, bildirim gibi kendiliğinden kapanmaz.
export function KabulUyarilari({ uyarilar }: { uyarilar: readonly string[] }) {
  return uyarilar.map((u) => <p key={u} className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{u}</p>);
}
export function useStokKomutu<G extends object>(gonder: (govde: G) => Promise<unknown>, basarili: string | null, sonra?: () => void, sessiz?: (hata?: unknown) => boolean, uyariEkranda = () => false, anahtar?: readonly unknown[]) {
  const istemci = useQueryClient();
  const { bildir, kaldir } = useBildirim();
  const hataBildirimi = useRef<number | null>(null);
  const eskiHatayiKapat = () => { if (hataBildirimi.current !== null) { kaldir(hataBildirimi.current); hataBildirimi.current = null; } };
  const [onay, setOnay] = useState<{ govde: G; mevcut: string } | null>(null);
  const [kartOnayi, setKartOnayi] = useState<{ govde: G; bilgi: KartOnayi } | null>(null);
  const [emirSecimi, setEmirSecimi] = useState<{ govde: G; bilgi: EmirSecimi } | null>(null);
  // 4827: fason dönüşünde firmada görünenden çok girildi; yalnız mal kabul gövdesinde döner.
  const [fasonFazlasi, setFasonFazlasi] = useState<{ govde: G; kalemler: FasonFazlasiKalemi[] } | null>(null);
  // 5464: ilk operasyonu fason işin stoktan düşülmemiş malzemesi.
  const [fasonMalzemesi, setFasonMalzemesi] = useState<{ govde: G; kalemler: FasonMalzemeKalemi[] } | null>(null);
  // 2099-5 a: SKT'si geçmiş lot; onayı yalnız stok.skt-onayla taşıyan verir, öteki kişiye yalnız neden gösterilir.
  const [skt, setSkt] = useState<{ govde: G; sonKullanma: string | null } | null>(null);
  const sktOnaylayabilir = useIslem('stok.skt-onayla');
  const [asim, setAsim] = useState<{ govde: G; asimlar: readonly KabulAsimi[] } | null>(null);
  const [miktarSorusu, setMiktarSorusu] = useState<{ govde: G; satirlar: readonly OlagandisiMiktar[] } | null>(null);
  const [baskaIs, setBaskaIs] = useState<{ govde: G; soru: BaskaIsSorusu } | null>(null);
  const [goturulen, setGoturulen] = useState<{ govde: G; soru: string } | null>(null);
  const komut = useMutation({
    ...(anahtar ? { mutationKey: anahtar } : {}),
    onMutate: eskiHatayiKapat,
    mutationFn: (govde: G) => (belirsizMiktarVar(govde) ? Promise.reject(new BelirsizMiktarHatasi()) : gonder(govde)),
    onSuccess: async (cevap) => {
      setOnay(null);
      setFasonFazlasi(null);
      setFasonMalzemesi(null);
      setKartOnayi(null);
      setEmirSecimi(null);
      setSkt(null);
      setAsim(null);
      setMiktarSorusu(null);
      setBaskaIs(null);
      setGoturulen(null);
      const fazla = fasonFazlasiSonucu((cevap as Partial<MalKabulCevabi> | null | undefined)?.fasonFazlalari);
      if (basarili !== null && sessiz?.() !== true) bildir('tamam', fazla === null ? basarili : `${basarili} ${fazla}`);
      if (!uyariEkranda()) for (const u of kabulUyarilari(cevap)) bildir('uyari', u, { sure: KABUL_UYARISI_MS });
      const hareketNotu = hareketUyarisi(cevap);
      if (hareketNotu !== null) bildir('uyari', hareketNotu.metin, { sure: hareketNotu.sure });
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      sonra?.();
    },
    onError: (hata, govde) => {
      const malzemeler = fasonMalzemesiBilgisi(hata);
      if (malzemeler) { setOnay(null); setAsim(null); setMiktarSorusu(null); setFasonFazlasi(null); setFasonMalzemesi({ govde, kalemler: malzemeler }); return; }
      const asimlar = kabulAsimiBilgisi(hata);
      if (asimlar) { setOnay(null); setMiktarSorusu(null); setFasonFazlasi(null); setAsim({ govde, asimlar }); return; }
      const buyuk = olagandisiMiktarBilgisi(hata);
      if (buyuk) { setOnay(null); setAsim(null); setFasonFazlasi(null); setMiktarSorusu({ govde, satirlar: buyuk }); return; }
      const kalemler = fasonFazlasiBilgisi(hata);
      if (kalemler) { setOnay(null); setAsim(null); setMiktarSorusu(null); setFasonFazlasi({ govde, kalemler }); return; }
      // Onaylı kabulün sonucu bilinmiyorsa (bağlantı koptu) pencere açık kalır: yeniden basış aynı gövdeyi aynı kimlikle gönderir, kabul iki
      // kez yazılmaz.
      if (('asimOnayi' in govde || 'miktarOnayi' in govde || 'baskaIsOnayi' in govde || fasonFazlasiOnayliMi(govde) || fasonMalzemesiYanitliMi(govde)) && yenidenDenenebilirMi(hata)) { hataBildirimi.current = bildir('hata', hataIletisi(hata, KAYDEDILEMEDI)); return; }
      setAsim(null);
      setMiktarSorusu(null);
      setFasonFazlasi(null);
      setFasonMalzemesi(null);
      const baskasinin = baskaIsBilgisi(hata);
      if (baskasinin) { setOnay(null); setKartOnayi(null); setEmirSecimi(null); setSkt(null); setBaskaIs({ govde, soru: baskasinin }); return; }
      setBaskaIs(null);
      const soru = goturulenSorusu(hata);
      if (soru !== null) { setGoturulen({ govde, soru }); return; }
      setGoturulen(null);
      const kart = kartOnayiBilgisi(hata);
      if (kart) { setKartOnayi({ govde, bilgi: kart }); return; }
      setKartOnayi(null);
      const secim = emirSecimiBilgisi(hata);
      if (secim) { setEmirSecimi({ govde, bilgi: secim }); return; }
      setEmirSecimi(null);
      if (hata instanceof ApiHatasi && hata.govde.kod === 'ONAY_GEREKLI') {
        const ayrinti = (hata.govde as { ayrinti?: { mevcut?: string; sktOnayi?: boolean; sonKullanma?: string | null } }).ayrinti;
        if (ayrinti?.sktOnayi === true) { setSkt({ govde, sonKullanma: ayrinti.sonKullanma ?? null }); return; }
        setOnay({ govde, mevcut: ayrinti?.mevcut ?? '0' });
        return;
      }
      // 4348 A1: reçete dışı lot uyarısını pencere kendi gösterir ("Yine de aç"); üst bildirim çıkmaz.
      if (receteDisiMi(hata)) return;
      // 4731: aynı parçadan birden çok fason gönderimi; hangisinin döndüğünü mal kabul penceresi sorar.
      if (donusSecimiBilgisi(hata) !== null) return;
      if (eskiSurumHatasiMi(hata)) void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      if (sessiz?.(hata) === true) return;
      hataBildirimi.current = bildir('hata', hata instanceof BelirsizMiktarHatasi ? hata.message : hataIletisi(hata, KAYDEDILEMEDI));
    },
  });
  const onayPenceresi = (
    <OnayPenceresi
      acik={onay !== null}
      baslik="Yetersiz stok"
      onayMetni="Yine de yaz"
      tehlikeli
      yukleniyor={komut.isPending}
      onayla={() => { if (onay) komut.mutate({ ...onay.govde, eksiOnay: true }); }}
      vazgec={() => setOnay(null)}
    >
      <p>Mevcut: <strong>{miktarMetni(onay?.mevcut)}</strong>. Onaylarsanız bakiye eksiye düşer ve hareket "onaylı eksi" olarak işaretlenir.</p>
    </OnayPenceresi>
  );
  const kartPenceresi = (
    <KartOnayiPenceresi bilgi={kartOnayi?.bilgi ?? null} yukleniyor={komut.isPending}
      onayla={() => { if (kartOnayi) komut.mutate({ ...kartOnayi.govde, kartOnayi: true }); }} vazgec={() => setKartOnayi(null)} />
  );
  const fasonFazlasiPenceresi = (
    <FasonFazlasiPenceresi kalemler={fasonFazlasi?.kalemler ?? null} yukleniyor={komut.isPending} vazgec={() => { setFasonFazlasi(null); komut.reset(); }}
      onayla={() => { if (fasonFazlasi) komut.mutate(fasonFazlasiniOnayla(fasonFazlasi.govde as G & Pick<MalKabulGovdesi, 'satirlar'>, fasonFazlasi.kalemler)); }} />
  );
  const fasonMalzemesiPenceresi = (
    <FasonMalzemesiPenceresi kalemler={fasonMalzemesi?.kalemler ?? null} yenilendi={fasonMalzemesi !== null && fasonMalzemesiYanitliMi(fasonMalzemesi.govde)} yukleniyor={komut.isPending} vazgec={() => { setFasonMalzemesi(null); komut.reset(); }}
      onayla={(kararlar) => { if (fasonMalzemesi) komut.mutate(fasonMalzemesiniYanitla(fasonMalzemesi.govde, fasonMalzemesi.kalemler, kararlar)); }} />
  );
  const emirSecimiPenceresi = (
    <EmirSecimiPenceresi bilgi={emirSecimi?.bilgi ?? null} yukleniyor={komut.isPending} vazgec={() => setEmirSecimi(null)}
      miktar={emirSecimi && 'miktar' in emirSecimi.govde && typeof emirSecimi.govde.miktar === 'string' ? emirSecimi.govde.miktar : null}
      sec={(s) => {
        if (!emirSecimi) return;
        const { uretimEmriId: _eski, ...govde } = emirSecimi.govde as G & { uretimEmriId?: unknown };
        komut.mutate((s === 'emirsiz' ? { ...govde, emirsiz: true } : { ...govde, uretimEmriId: s.uretimEmriId, miktar: s.miktar }) as G);
      }} />
  );
  const sktPenceresi = (
    <OnayPenceresi
      acik={skt !== null}
      baslik="Son kullanma tarihi geçmiş"
      onayMetni={sktOnaylayabilir ? 'Onayla ve çıkar' : 'Tamam'}
      tehlikeli={sktOnaylayabilir}
      yukleniyor={komut.isPending}
      onayla={() => { if (skt && sktOnaylayabilir) komut.mutate({ ...skt.govde, sktOnay: true }); else setSkt(null); }}
      vazgec={() => setSkt(null)}
    >
      <p>Lotun son kullanma tarihi <strong>{skt?.sonKullanma ?? '—'}</strong>. {sktOnaylayabilir ? 'Onaylarsanız çıkış yazılır ve onay hareketle kalır.' : 'Bu çıkışı müdür onaylar.'}</p>
    </OnayPenceresi>
  );
  const asimPenceresi = (
    <KabulAsimiPenceresi asimlar={asim?.asimlar ?? null} yukleniyor={komut.isPending}
      onayla={(asimOnayi) => { if (asim) komut.mutate({ ...asim.govde, asimOnayi }); }} vazgec={() => { setAsim(null); komut.reset(); }} />
  );
  const miktarPenceresi = (
    <OlagandisiMiktarPenceresi satirlar={miktarSorusu?.satirlar ?? null} yukleniyor={komut.isPending}
      onayla={(miktarOnayi) => { if (miktarSorusu) komut.mutate({ ...miktarSorusu.govde, miktarOnayi }); }} vazgec={() => { setMiktarSorusu(null); komut.reset(); }} />
  );
  const baskaIsPenceresi = (
    <BaskaIsPenceresi acik={baskaIs !== null} eylem={baskaIs?.soru.eylem} yukleniyor={komut.isPending} vazgec={() => { setBaskaIs(null); komut.reset(); }}
      onayla={() => { if (baskaIs) komut.mutate({ ...baskaIs.govde, baskaIsOnayi: baskaIsOnayla(baskaIs.soru.isler) }); }}>
      <p>{baskaIs?.soru.metin}</p>
    </BaskaIsPenceresi>
  );
  const goturulenPenceresi = (
    <GoturulenPenceresi soru={goturulen?.soru ?? null} yukleniyor={komut.isPending} vazgec={() => { setGoturulen(null); komut.reset(); }}
      onayla={() => { if (goturulen) komut.mutate({ ...goturulen.govde, goturulenOnayi: true }); }} />
  );
  return {
    komut, soruBekliyor: asim !== null || miktarSorusu !== null || fasonFazlasi !== null || fasonMalzemesi !== null,
    onayPenceresi: <>{onayPenceresi}{kartPenceresi}{fasonFazlasiPenceresi}{fasonMalzemesiPenceresi}{emirSecimiPenceresi}{sktPenceresi}{asimPenceresi}{miktarPenceresi}{baskaIsPenceresi}{goturulenPenceresi}</>,
  };
}

// Komut ikinci bir onay ya da seçim istiyor (yetersiz stok, kart, emir seçimi, SKT); penceresini useStokKomutu açar.
export const ikinciOnayMi = (hata: unknown): boolean =>
  emirSecimiBilgisi(hata) !== null || (hata instanceof ApiHatasi && hata.govde.kod === 'ONAY_GEREKLI');

export const hataMetni = (hata: unknown): string =>
  (hata instanceof BelirsizMiktarHatasi ? hata.message : hataIletisi(hata, 'Veri alınamadı. Bağlantıyı kontrol edip yeniden deneyin.'));
