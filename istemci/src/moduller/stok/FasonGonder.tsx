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
import { aracindaKalir, gonderimEngeli, gonderimUyarilari, ilkSecim, planaBirakilir, secilenArac, type GonderimSecimi } from './gonderim.ts';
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
    adet: adetSayisi(s.miktar), adetSabit: s.adetSabit === true, erken: s.durum === 'Erken',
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

type Eylem = 'gonder' | 'plana-birak' | 'birak';
// vazgecildi: kontrol listesinde ya da siparişten fazla çıkış sorusunda vazgeçildi, hiçbir şey yazılmadı.
type GonderimSonucu = { cikis: DepoCikisCevabi | null } | { vazgecildi: true };
const SECIMSIZ: GonderimSecimi = { tasima: null, aracId: null, soforKisiId: null };
const okumaHatasi = (h: unknown): string => hataIletisi(h, 'Okunamadı. Bağlantıyı kontrol edip yeniden deneyin.');
const kayitHatasi = (h: unknown): string => hataIletisi(h, 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.');
const hedefi = (g: FasonGonderimi): { kalemId: number } | { birak: string } => (g.kalemId === null ? { birak: g.birak! } : { kalemId: g.kalemId });
const bilgiYolu = (g: FasonGonderimi): string => `/stok/depo-gonderim?${g.kalemId === null ? `birak=${encodeURIComponent(g.birak!)}` : `kalemId=${String(g.kalemId)}`}`;

function miktarIpucu(g: FasonGonderimi, kalan: number | null): string {
  const enCok = g.adet, birim = g.birim ?? null;
  if (g.siparisKalemi === true && enCok !== null) return kalan !== null ? `Kalan ${tamMiktar(kalan, birim)} yeniden sevk talebi olur.` : `Çıkmayı bekleyen ${tamMiktar(enCok, birim)}. Azaltabilirsiniz.`;
  if (g.urun === true && enCok === null) return 'Emir bitmedi. Boş bırakılırsa eldeki kadarı çıkar.';
  if (kalan !== null) return `Kalan ${String(kalan)} adet bu listede bekler.`;
  if (g.urun === true) return `Çıkmayı bekleyen ${String(enCok)} adet. Azaltabilirsiniz.`;
  return `${g.erken ? 'Erken bırakılan' : 'Üretilip henüz gönderilmeyen'} ${String(enCok ?? 0)} adet. Azaltabilirsiniz.`;
}

function FasonGonderPenceresi({ g, kapat }: { g: FasonGonderimi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const cikisYapar = useIslem('stok.cikis');
  const bilgi = useQuery({ queryKey: [...anahtarlar.hepsi, 'depo-gonderim', g.birak, g.kalemId], queryFn: () => api.get<DepoGonderimBilgisi>(bilgiYolu(g)), staleTime: 0, gcTime: 0, retry: false });
  const [degisen, setDegisen] = useState<GonderimSecimi | null>(null);
  const secim = degisen ?? (bilgi.data ? ilkSecim(bilgi.data) : SECIMSIZ);
  const [metin, setMetin] = useState(g.adet === null ? '' : miktarGirdisi(g.adet));
  const enCok = g.adet;
  const urun = g.urun === true;
  const siparis = g.siparisKalemi === true;
  const birim = g.birim ?? null;
  const adetYazilir = cikisYapar && (enCok !== null || urun) && !g.adetSabit && g.emirsiz !== true;
  // Adedi bilinmeyen erken çıkışta boş bırakılabilir; üst sınırı sunucu söyler.
  const okunan = enCok === null && metin.trim() === '' ? { deger: null, hata: null } : cikisMiktariOku(metin, enCok ?? Number.MAX_SAFE_INTEGER, birim);
  const kalan = enCok === null || !adetYazilir ? null : cikistanKalan(okunan.deger, enCok);
  const cikacak = adetYazilir ? okunan.deger : enCok;
  const engel = bilgi.data ? gonderimEngeli(bilgi.data, secim) : null;
  const fazla = useFazlaSevkOnayi('Vazgeçerseniz çıkış yapılmaz.');
  const liste = useCikisListesi();
  const k = useMutation({
    mutationFn: async ({ eylem, b }: { eylem: Eylem; b: DepoGonderimBilgisi }): Promise<GonderimSonucu> => {
      const tasima = secim.tasima!;
      if (eylem === 'birak') {
        await korumaliPost<SerbestBirakCevabi>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [g.birak], tasima });
        return { cikis: null };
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
      bildir('tamam', eylem === 'birak' ? 'Sevkiyata bırakıldı.' : eylem === 'plana-birak' ? 'Araç planına bırakıldı; stok değişmedi.' : [cikan, g.firma].filter(Boolean).join(' · '));
      for (const u of sonuc.cikis?.uyarilar ?? []) bildir('bilgi', u);
      kapat();
    },
    onError: (h) => {
      bildir('hata', kayitHatasi(h));
      // Penceredeki adet ya da iş eskidiyse yenilenen listeden yeniden açılır; bağlantı hatasında yazılan kaybolmaz.
      if (h instanceof ApiHatasi && h.durum === 409) kapat();
    },
    onSettled: () => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat'] });
    },
  });
  // Kayıt sürerken basılan düğme kapanır, odağı sayfaya düşer. Pencere açık kaldıysa (vazgeçildi, bağlantı hatası) odak düğmeye döner.
  const dugmeler = useRef<HTMLDivElement>(null);
  const basilan = k.isPending ? null : k.variables?.eylem ?? null;
  useEffect(() => {
    if (basilan !== null && (document.activeElement ?? document.body) === document.body) dugmeler.current?.querySelector<HTMLElement>(`[data-eylem="${basilan}"]`)?.focus();
  }, [basilan]);
  const b = bilgi.data;
  // Kalem bu arada gönderildiyse yeniden denemek işe yaramaz; liste yenilenir.
  const eskidi = bilgi.error instanceof ApiHatasi && bilgi.error.durum === 409;
  const eylemDugmesi = (eylem: Eylem, ad: string, simge: 'upload' | 'route', birincil: boolean, kapali: boolean) => (
    <Dugme data-eylem={eylem} tur={birincil ? 'birincil' : undefined} simge={simge} yukleniyor={k.isPending && k.variables.eylem === eylem} disabled={kapali || k.isPending || b === undefined || secim.tasima === null}
      onClick={() => { if (b !== undefined) k.mutate({ eylem, b }); }}>{ad}</Dugme>
  );
  // Onaylı araçtaki yük planıyla gider; öteki "Bizim araç" gönderimi planı beklemez.
  const planiyla = b !== undefined && aracindaKalir(b, secim) && b.is?.onayli === true;
  const gonderAdi = secim.tasima !== 'biz' || planiyla ? (urun || siparis ? 'Sevk et' : 'Gönder') : 'Plansız gönder';
  return (
    <Pencere acik kapat={kapat} baslik={urun || siparis ? 'Sevk et' : 'Fasona gönder'}>
      <div className="tc-stok-form">
        <BilgiListesi satirlar={[
          ...(siparis || g.emirsiz === true ? [] : [['Emir', g.emir] as const]), ['Parça', g.parca], ...(g.parcaHali === undefined ? [] : [['Statü', parcaStatusuMetni(g.parcaHali)] as const]), ['Firma', g.firma],
          ...(g.siparis === undefined ? [] : [['Sipariş', g.siparis ?? 'Sipariş yok'] as const]),
          ...(!adetYazilir && enCok !== null ? [['Gidecek adet', tamMiktar(enCok, birim)] as const] : []),
        ]} />
        {adetYazilir && (
          <Girdi etiket={siparis ? miktarEtiketi('Gidecek miktar', birim) : 'Gidecek adet'} inputMode={siparis ? 'decimal' : 'numeric'} value={metin} onChange={(e) => setMetin(e.target.value)} required={enCok !== null}
            ipucu={miktarIpucu(g, kalan)} hata={okunan.hata === null ? undefined : enCok === null ? 'Tam sayı yazın ya da boş bırakın.' : okunan.hata} />
        )}
        {g.adetSabit && <p className="tc-stok-bilgi">Bu gidiş daha önce yazılmış; aynı adetle çıkar.</p>}
        {g.emirsiz === true && <p className="tc-stok-bilgi">Üretim emri olmayan gönderim bölünmez; hepsi birlikte çıkar.</p>}
        {eskidi ? (
          <DurumKutusu durum="hata" mesaj={okumaHatasi(bilgi.error)}>
            <Dugme onClick={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); kapat(); }}>Listeyi yenile</Dugme>
          </DurumKutusu>
        ) : bilgi.isError ? <DurumKutusu durum="hata" mesaj={okumaHatasi(bilgi.error)} yenile={() => void bilgi.refetch()} />
          : b === undefined ? <DurumKutusu durum="yukleniyor" />
          : <KimGoturuyor bilgi={b} secim={secim} sec={setDegisen} aracYazilir={cikisYapar} kapali={k.isPending} />}
        {b !== undefined && gonderimUyarilari(b, secim, kalan === null ? null : tamMiktar(kalan, birim)).map((u) => <p key={u} className={planiyla ? 'tc-stok-bilgi' : 'tc-stok-bilgi tc-stok-bilgi-uyari'} role="status">{u}</p>)}
        {engel !== null && <p className={secim.tasima === null ? 'tc-stok-not' : 'tc-stok-bilgi tc-stok-bilgi-uyari'} role="status">{engel}</p>}
        <div className="tc-stok-eylem" ref={dugmeler}>
          {cikisYapar ? (
            <>
              {eylemDugmesi('gonder', gonderAdi, 'upload', true, engel !== null || (adetYazilir && okunan.hata !== null))}
              {b !== undefined && planaBirakilir(b, secim) && eylemDugmesi('plana-birak', 'Araç planına bırak', 'route', false, false)}
            </>
          ) : g.kalemId === null ? eylemDugmesi('birak', secim.tasima === 'biz' ? 'Araç planına bırak' : 'Sevkiyata bırak', 'route', true, false)
            : <p className="tc-stok-not">Çıkış yazma yetkiniz yok; çıkışı depo yazar.</p>}
        </div>
        {!cikisYapar && g.kalemId === null && <p className="tc-stok-not">Çıkış yazma yetkiniz yok: parça bırakılır, çıkışı depo yazar.</p>}
      </div>
      {liste.pencere}
      {fazla.pencere}
    </Pencere>
  );
}
