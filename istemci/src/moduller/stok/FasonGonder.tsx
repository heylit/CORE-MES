// Depodan gönderme penceresi (4708, 4746, 4935, 5416): Depo işleri, Üretim emri işleri ve Depo sevk listesi aynı pencereyi açar. Miktar ve kimin
// götürdüğü burada seçilir; gönderim taşımaya ve araç planına bağlı değildir. Bırakma, işten ayrılma ve stok çıkışı tek istektir.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { SerbestBirakCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoCikisCevabi, DepoGonderimBilgisi, DepoGonderimGovdesi, DepoSevkSatiri, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BilgiListesi, Dugme, DurumKutusu, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { cikisMiktariOku, cikistanKalan, gonderilenMiktar, miktarEtiketi, miktarGirdisi, tamMiktar, useCikisListesi, useFazlaSevkOnayi } from '../sevkiyat/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useAraclaGonderim } from './AraclaSecim.tsx';
import { ADET_KILIDI_MS, aracindaKalir, enCokGidecek, gidecekMalzemeler, gonderimEngeli, gonderimUyarilari, hazirAdet, ilkSecim, istasyondanAlinacak, planaBirakilir, secilenArac, teslimEngeli, type GonderimSecimi } from './gonderim.ts';
import { MalzemeNotu } from './MalzemeNotu.tsx';
import { TeslimNotu } from './TeslimNotu.tsx';
import { KimGoturuyor } from './KimGoturuyor.tsx';
import { korumaliPost, useIslem } from './ortak.tsx';

export interface FasonGonderimi {
  // Bırakılmamış gidişin anahtarı ya da bırakılmış kalem; biri doludur.
  birak: string | null; kalemId: number | null;
  emir: string | null; parca: string | null; firma: string | null;
  // 5455: parçanın hangi operasyondan çıktığı; fason dışı çıkışta yoktur.
  parcaHali?: FasonParcaHali | undefined;
  // undefined: açan listenin siparişten haberi yok, satır çizilmez. null: siparişi yok.
  siparis?: string | null;
  // null: gidecek adet bilinmiyor; alan çizilmez, sunucu o an gidecek adedi yazar.
  adet: number | null; adetSabit: boolean; erken: boolean;
  // Ürün çıkışı: adet bilinmiyorsa (bitmemiş emrin erken çıkışı) boş bırakılabilir, eldeki kadarı çıkar.
  urun?: boolean;
  // Sipariş kaleminin çıkışı ve miktarının birimi; birim verilmezse adet sayılır.
  siparisKalemi?: boolean; birim?: string | null;
  // Üretim emri olmayan fason gidişi: gidişi ve beklenen dönüşü tek kayıttır, miktarı bölünmez.
  emirsiz?: boolean;
}

const emirAdi = (no: string | null, opNo: number | null): string | null => (no === null ? null : opNo === null ? no : isEmriNumarasi(no, opNo));
const adetSayisi = (m: string | null): number | null => (m === null || !(Number(m) > 0) ? null : Number(m));
// Siparişsiz satırın no'su emrin no'sudur (4699).
export function isSatirindanGonderim(s: IsSatiri, kalemId: number | null): FasonGonderimi | null {
  if (kalemId === null && s.birak == null) return null;
  return {
    birak: kalemId === null ? s.birak ?? null : null, kalemId, emir: s.emir ? emirAdi(s.emir.no, s.emir.opNo) : null, parca: s.malzeme, parcaHali: s.parcaHali, firma: s.nereye,
    ...(s.siparisCikisi ? { siparisKalemi: true, birim: s.siparisCikisi.birim } : s.emirsizGidis === true ? { emirsiz: true }
      : s.urunCikisi === true || s.tur === 'sevk' ? { urun: true } : { siparis: s.no === s.emir?.no ? null : s.no }),
    adet: s.enCokGonderilir ?? adetSayisi(s.miktar), adetSabit: s.adetSabit === true, erken: s.durum === 'Erken',
  };
}
export const sevkSatirindanGonderim = (s: DepoSevkSatiri): FasonGonderimi => ({
  birak: null, kalemId: s.kalemId, emir: emirAdi(s.emirNo, s.opNo), parca: s.malzemeAd, parcaHali: s.parcaHali, firma: s.firmaAd, adet: adetSayisi(s.adet), adetSabit: s.adetSabit === true, erken: s.erken,
  ...(s.emirsizGidis ? { emirsiz: true } : s.kaynak === 'urun' ? { urun: true } : s.kaynak === 'siparis' ? { siparisKalemi: true, birim: s.birim ?? null } : {}),
});

export function useFasonGonder(): { ac: (g: FasonGonderimi) => void; pencere: ReactNode } {
  const [g, setG] = useState<FasonGonderimi | null>(null);
  return { ac: setG, pencere: g && <FasonGonderPenceresi g={g} kapat={() => setG(null)} /> };
}

type Eylem = 'gonder' | 'aracla' | 'plana-birak' | 'birak';
// vazgecildi: kontrol listesinde ya da siparişten fazla çıkış sorusunda vazgeçildi, hiçbir şey yazılmadı.
type GonderimSonucu = { cikis: Pick<DepoCikisCevabi, 'uyarilar'> | null } | { vazgecildi: true };
const SECIMSIZ: GonderimSecimi = { tasima: null, aracId: null, soforKisiId: null };
export const okumaHatasi = (h: unknown): string => hataIletisi(h, 'Okunamadı. Bağlantıyı kontrol edip yeniden deneyin.');
export const kayitHatasi = (h: unknown): string => hataIletisi(h, 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.');
export const hedefi = (g: FasonGonderimi): { kalemId: number } | { birak: string } => (g.kalemId === null ? { birak: g.birak! } : { kalemId: g.kalemId });
export const bilgiYolu = (g: FasonGonderimi): string => `/stok/depo-gonderim?${g.kalemId === null ? `birak=${encodeURIComponent(g.birak!)}` : `kalemId=${String(g.kalemId)}`}`;

export const ilkMiktar = (g: FasonGonderimi): string => (g.adet === null ? '' : miktarGirdisi(g.adet));
// Yazılan miktar. Adedi bilinmeyen erken çıkışta boş bırakılabilir; üst sınırı sunucu söyler. cikacak null: sunucu o an gidecek miktarı yazar.
export function cikacakMiktar(g: FasonGonderimi, metin: string, yazar: boolean): { adetYazilir: boolean; hata: string | null; cikacak: number | null } {
  const adetYazilir = yazar && (g.adet !== null || g.urun === true) && !g.adetSabit && g.emirsiz !== true;
  if (!adetYazilir) return { adetYazilir, hata: null, cikacak: g.adet };
  if (g.adet === null && metin.trim() === '') return { adetYazilir, hata: null, cikacak: null };
  const okunan = cikisMiktariOku(metin, g.adet ?? Number.MAX_SAFE_INTEGER, g.birim ?? null);
  return { adetYazilir, hata: okunan.hata === null ? null : g.adet === null ? 'Tam sayı yazın ya da boş bırakın.' : okunan.hata, cikacak: okunan.deger };
}

// Sevkiyat işine alınmış sipariş kalemi ya da ürün bölünürse kalanı işte ve listede kalmaz.
export const kalanBirakilir = (g: FasonGonderimi, isli: boolean): boolean => isli && (g.siparisKalemi === true || g.urun === true);
export const kalanNotu = (kalan: number, birim: string | null): string => `Kalan ${tamMiktar(kalan, birim)} araca bağlı kalmaz; yeniden sevkiyata bırakılınca gider.`;
function miktarIpucu(g: FasonGonderimi, kalan: number | null, isli: boolean, malzemeGider: boolean): string {
  const enCok = g.adet, birim = g.birim ?? null;
  if (kalan !== null && kalanBirakilir(g, isli)) return kalanNotu(kalan, birim);
  if (g.siparisKalemi === true && enCok !== null) return kalan !== null ? `Kalan ${tamMiktar(kalan, birim)} yeniden sevk talebi olur.` : `Çıkmayı bekleyen ${tamMiktar(enCok, birim)}. Azaltabilirsiniz.`;
  if (g.urun === true && enCok === null) return 'Emir bitmedi. Boş bırakılırsa eldeki kadarı çıkar.';
  if (kalan !== null) return `Kalan ${String(kalan)} adet bu listede bekler.`;
  if (g.urun === true) return `Çıkmayı bekleyen ${String(enCok)} adet. Azaltabilirsiniz.`;
  return `${g.erken ? 'Erken bırakılan' : malzemeGider ? 'Henüz gönderilmeyen' : 'Üretilip henüz gönderilmeyen'} ${String(enCok ?? 0)} adet. Azaltabilirsiniz.`;
}

// Küçük ekranda kişi düğmeye inmişken gelen ret görünmezse gönderildi sanılır.
const gorunureKaydir = (e: HTMLElement | null): void => { e?.scrollIntoView?.({ block: 'nearest' }); };
function FasonGonderPenceresi({ g, kapat }: { g: FasonGonderimi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const cikisYapar = useIslem('stok.cikis');
  const bilgi = useQuery({ queryKey: [...anahtarlar.hepsi, 'depo-gonderim', g.birak, g.kalemId], queryFn: () => api.get<DepoGonderimBilgisi>(bilgiYolu(g)), staleTime: 0, gcTime: 0, retry: false });
  const [degisen, setDegisen] = useState<GonderimSecimi | null>(null);
  const kisininSecimi = degisen ?? (bilgi.data ? ilkSecim(bilgi.data) : SECIMSIZ);
  const planYazar = useIslem('sevkiyat.plan-yaz'), onaylar = useIslem('sevkiyat.onayla');
  // Onaylı araçtaki yük planıyla gider; araç seçimi yalnız onaysız ya da araçsız kalemdedir.
  const araclaAcik = cikisYapar && planYazar && onaylar && kisininSecimi.tasima === 'biz' && bilgi.data !== undefined && bilgi.data.is?.onayli !== true;
  const [yaziyor, setYaziyor] = useState(false);
  const aracla = useAraclaGonderim({ bilgi: bilgi.data ?? null, etkin: araclaAcik, secilenIsler: [bilgi.data?.is?.id ?? null], kapali: yaziyor });
  // Plansız gönderimin kaydına aynı araç ve şoför yazılır.
  const secim: GonderimSecimi = araclaAcik ? { tasima: 'biz', aracId: aracla.aracId, soforKisiId: aracla.soforKisiId } : kisininSecimi;
  const [metin, setMetin] = useState(ilkMiktar(g));
  // Adet hazır olana indirildiyse nedeni.
  const [inen, setInen] = useState<{ neden: string; kilitli: boolean } | null>(null);
  const adetKilitli = inen?.kilitli === true;
  useEffect(() => {
    if (!adetKilitli) return undefined;
    const sure = setTimeout(() => { setInen((x) => x && { ...x, kilitli: false }); }, ADET_KILIDI_MS);
    return () => { clearTimeout(sure); };
  }, [adetKilitli]);
  const enCok = g.adet;
  const urun = g.urun === true;
  const siparis = g.siparisKalemi === true;
  const birim = g.birim ?? null;
  const { adetYazilir, hata: miktarHatasi, cikacak } = cikacakMiktar(g, metin, cikisYapar);
  const kalan = enCok === null || !adetYazilir ? null : cikistanKalan(cikacak, enCok);
  const engel = bilgi.data ? gonderimEngeli(bilgi.data, secim) : null;
  const alinacak = bilgi.data && cikisYapar ? istasyondanAlinacak(bilgi.data, cikacak) : 0;
  const alinamaz = bilgi.data ? teslimEngeli(bilgi.data, alinacak) : null;
  const fazla = useFazlaSevkOnayi('Vazgeçerseniz çıkış yapılmaz.');
  const liste = useCikisListesi();
  const k = useMutation({
    mutationFn: async ({ eylem, b }: { eylem: Eylem; b: DepoGonderimBilgisi }): Promise<GonderimSonucu> => {
      const tasima = secim.tasima!;
      if (eylem === 'birak') {
        await korumaliPost<SerbestBirakCevabi>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [g.birak], tasima });
        return { cikis: null };
      }
      if (eylem === 'aracla') {
        const c = await fazla.sor((fazlaOnayi) => aracla.gonder([{ ...hedefi(g), gorulenIsId: b.is?.id ?? null, ...(cikacak === null ? {} : gonderilenMiktar(cikacak)) }], fazlaOnayi));
        return c === null ? { vazgecildi: true } : { cikis: c };
      }
      const yaz = (ek: Partial<DepoGonderimGovdesi>) => korumaliPost<DepoCikisCevabi>('/stok/depo-gonderim', { ...hedefi(g), gorulenIsId: b.is?.id ?? null, tasima, eylem, ...ek } satisfies DepoGonderimGovdesi);
      if (eylem === 'plana-birak') {
        await yaz({});
        return { cikis: null };
      }
      const cikis = (kontrol?: DepoGonderimGovdesi['kontrol']) => fazla.sor((fazlaOnayi) => yaz({
        ...secilenArac(b, secim), ...(cikacak === null ? {} : gonderilenMiktar(cikacak)), ...(kontrol ? { kontrol } : {}), ...(fazlaOnayi ? { fazlaOnayi } : {}),
      }));
      // Aracıyla giden yükün listesi durakta doldurulur. Maddeler arada değiştiyse yeniden okunur.
      const c = aracindaKalir(b, secim) ? await cikis() : await liste.sor(async () => ({ maddeler: (await api.get<DepoGonderimBilgisi>(bilgiYolu(g))).maddeler, firmaAd: g.firma }), cikis);
      return c === null ? { vazgecildi: true } : { cikis: c };
    },
    onSuccess: (sonuc, { eylem }) => {
      // Pencere açık kalır: kişi adedi azaltıp yeniden deneyebilir.
      if ('vazgecildi' in sonuc) return;
      const cikan = urun || siparis ? (cikacak === null ? 'Son çıkış yapıldı' : `${tamMiktar(cikacak, birim)} sevk edildi`) : cikacak === null ? 'Fasona gönderildi' : `${tamMiktar(cikacak, birim)} fasona gönderildi`;
      bildir('tamam', eylem === 'birak' ? 'Sevkiyata bırakıldı.' : eylem === 'plana-birak' ? 'Araç planına bırakıldı; stok değişmedi.' : [cikan, g.firma, eylem === 'aracla' ? aracla.aracAd : null].filter(Boolean).join(' · '));
      for (const u of sonuc.cikis?.uyarilar ?? []) bildir('bilgi', u);
      kapat();
    },
    onError: (h, { eylem }) => {
      // Araç onaylanmadıysa pencere ve seçim kalır: kişi nedeni düğmelerin üstünde okur, düzeltir ya da plansız gönderir. Bildirim düğmeyi örterdi.
      if (eylem === 'aracla') { aracla.reddet(h); return; }
      const hazir = adetYazilir ? hazirAdet(h) : null;
      if (hazir !== null) { setMetin(String(hazir)); setInen({ neden: kayitHatasi(h), kilitli: true }); return; }
      bildir('hata', kayitHatasi(h));
      // Penceredeki adet ya da iş eskidiyse yenilenen listeden yeniden açılır; bağlantı hatasında yazılan kaybolmaz.
      if (h instanceof ApiHatasi && h.durum === 409) kapat();
    },
    onMutate: () => { setYaziyor(true); setInen(null); },
    onSettled: () => {
      setYaziyor(false);
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat'] });
    },
  });
  // Kayıt sürerken basılan düğme kapanır, odağı sayfaya düşer. Pencere açık kaldıysa (vazgeçildi, bağlantı hatası) odak düğmeye döner.
  const form = useRef<HTMLDivElement>(null);
  const basilan = k.isPending ? null : k.variables?.eylem ?? null;
  useEffect(() => {
    if (basilan !== null && (document.activeElement ?? document.body) === document.body) form.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>(`[data-eylem="${basilan}"]`)?.focus();
  }, [basilan]);
  const b = bilgi.data;
  // Kalem bu arada gönderildiyse yeniden denemek işe yaramaz; liste yenilenir.
  const eskidi = bilgi.error instanceof ApiHatasi && bilgi.error.durum === 409;
  const eylemDugmesi = (eylem: Eylem, ad: string, simge: 'upload' | 'route' | 'truck', birincil: boolean, kapali: boolean) => (
    <Dugme data-eylem={eylem} tur={birincil ? 'birincil' : undefined} simge={simge} yukleniyor={k.isPending && k.variables.eylem === eylem} disabled={kapali || adetKilitli || k.isPending || b === undefined || secim.tasima === null}
      onClick={() => { if (b !== undefined) k.mutate({ eylem, b }); }}>{ad}</Dugme>
  );
  // Onaylı araçtaki yük planıyla gider; öteki "Bizim araç" gönderimi planı beklemez.
  const planiyla = b !== undefined && aracindaKalir(b, secim) && b.is?.onayli === true;
  const plansiz = secim.tasima === 'biz' && !planiyla;
  const gonderAdi = alinacak > 0 && alinamaz === null ? (plansiz ? 'Teslim al ve plansız gönder' : 'Teslim al ve gönder') : plansiz ? 'Plansız gönder' : urun || siparis ? 'Sevk et' : 'Gönder';
  const plansizNotlari = b === undefined ? [] : gonderimUyarilari(b, secim, kalan === null ? null : tamMiktar(kalan, birim));
  return (
    <Pencere acik kapat={kapat} baslik={urun || siparis ? 'Sevk et' : 'Fasona gönder'} alt={cikisYapar ? (
      <>
        {araclaAcik && aracla.altBilgi}
        {araclaAcik && eylemDugmesi('aracla', 'Aracı onayla ve gönder', 'truck', aracla.engel === null, aracla.engel !== null || alinamaz !== null || miktarHatasi !== null)}
        {eylemDugmesi('gonder', gonderAdi, 'upload', !araclaAcik || aracla.engel !== null, engel !== null || alinamaz !== null || miktarHatasi !== null)}
        {b !== undefined && planaBirakilir(b, secim) && eylemDugmesi('plana-birak', 'Araç planına bırak', 'route', false, false)}
      </>
    ) : g.kalemId === null ? eylemDugmesi('birak', secim.tasima === 'biz' ? 'Araç planına bırak' : 'Sevkiyata bırak', 'route', true, false) : undefined}>
      <div className="tc-stok-form" ref={form}>
        <BilgiListesi satirlar={[
          ...(siparis || g.emirsiz === true ? [] : [['Emir', g.emir] as const]), ['Parça', g.parca], ...(g.parcaHali === undefined ? [] : [['Statü', parcaStatusuMetni(g.parcaHali)] as const]), ['Firma', g.firma],
          ...(g.siparis === undefined ? [] : [['Sipariş', g.siparis ?? 'Sipariş yok'] as const]),
          ...(!adetYazilir && enCok !== null ? [['Gidecek adet', tamMiktar(enCok, birim)] as const] : []),
        ]} />
        {adetYazilir && (
          <Girdi etiket={siparis ? miktarEtiketi('Gidecek miktar', birim) : 'Gidecek adet'} inputMode={siparis ? 'decimal' : 'numeric'} value={metin} onChange={(e) => { setMetin(e.target.value); setInen(null); aracla.reddiKaldir(); }} required={enCok !== null}
            ipucu={miktarIpucu(g, kalan, bilgi.data?.is != null, (bilgi.data?.malzemeler ?? []).length > 0)} hata={miktarHatasi ?? undefined} />
        )}
        {b?.teslim != null && alinacak > 0 && (alinamaz === null ? <TeslimNotu teslim={b.teslim} alinacak={alinacak} /> : <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">{alinamaz}</p>)}
        {b !== undefined && miktarHatasi === null && <MalzemeNotu malzemeler={gidecekMalzemeler(b, cikacak)} enCok={enCokGidecek(b, cikacak)} />}
        {inen !== null && <p ref={gorunureKaydir} className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{inen.neden} Adet {metin} yapıldı; yeniden gönderin.</p>}
        {g.adetSabit && <p className="tc-stok-bilgi">Bu gidiş daha önce yazılmış; aynı adetle çıkar.</p>}
        {g.emirsiz === true && <p className="tc-stok-bilgi">Üretim emri olmayan gönderim bölünmez; hepsi birlikte çıkar.</p>}
        {eskidi ? (
          <DurumKutusu durum="hata" mesaj={okumaHatasi(bilgi.error)}>
            <Dugme onClick={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); kapat(); }}>Listeyi yenile</Dugme>
          </DurumKutusu>
        ) : bilgi.isError ? <DurumKutusu durum="hata" mesaj={okumaHatasi(bilgi.error)} yenile={() => void bilgi.refetch()} />
          : b === undefined ? <DurumKutusu durum="yukleniyor" />
          : <KimGoturuyor bilgi={b} secim={secim} sec={setDegisen} aracYazilir={cikisYapar} kapali={k.isPending} arac={araclaAcik ? aracla.panel : null} />}
        {plansizNotlari.map((u) => (araclaAcik ? <p key={u} className="tc-stok-not">Plansız gönderilirse: {u}</p> : <p key={u} className={planiyla ? 'tc-stok-bilgi' : 'tc-stok-bilgi tc-stok-bilgi-uyari'} role="status">{u}</p>))}
        {engel !== null && <p className={secim.tasima === null ? 'tc-stok-not' : 'tc-stok-bilgi tc-stok-bilgi-uyari'} role="status">{engel}</p>}
        {!cikisYapar && g.kalemId !== null && <p className="tc-stok-not">Çıkış yazma yetkiniz yok; çıkışı depo yazar.</p>}
        {!cikisYapar && g.kalemId === null && <p className="tc-stok-not">Çıkış yazma yetkiniz yok: parça bırakılır, çıkışı depo yazar.</p>}
      </div>
      {liste.pencere}
      {fazla.pencere}
    </Pencere>
  );
}
