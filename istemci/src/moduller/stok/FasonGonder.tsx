// 4708: fasona gönderme penceresi. Depo işleri, Üretim emri işleri ve Depo sevk listesi aynı pencereyi açar; adet burada yazılır.
// 4746: biten ürünün son çıkışı da bu penceredir; az yazılan adedin kalanı sevkiyata bırakılacak olarak bekler.
// 4935: stoktan giden sipariş kaleminin son çıkışı da; az yazılanın kalanı yeniden sevk talebi olur.
// Bırakılmamış gidişte taşıma da seçilir: firma alırsa yazılan adet aynı hamlede çıkar, biz götürürsek araç beklenir.
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { SerbestBirakCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoCikisCevabi, DepoSevkSatiri, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BilgiListesi, Dugme, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { cikisMiktariOku, cikistanKalan, gonderilenMiktar, miktarEtiketi, miktarGirdisi, tamMiktar, useCikisListesi, useFazlaSevkOnayi } from '../sevkiyat/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { korumaliPost, useIslem } from './ortak.tsx';

export interface FasonGonderimi {
  // Bırakma anahtarı ya da son çıkış bekleyen kalem; biri doludur.
  birak: string | null; kalemId: number | null;
  emir: string | null; parca: string | null; firma: string | null;
  // undefined: açan listenin siparişten haberi yok, satır çizilmez. null: siparişi yok.
  siparis?: string | null;
  // null: gidecek adet bilinmiyor; alan çizilmez, sunucu o an gidecek adedi yazar.
  adet: number | null; adetSabit: boolean; erken: boolean;
  // Ürün çıkışı: adet bilinmiyorsa (bitmemiş emrin erken çıkışı) boş bırakılabilir, eldeki kadarı çıkar.
  urun?: boolean;
  // Sipariş kaleminin çıkışı ve miktarının birimi; birim verilmezse adet sayılır.
  siparisKalemi?: boolean; birim?: string | null;
}

const emirAdi = (no: string | null, opNo: number | null): string | null => (no === null ? null : opNo === null ? no : isEmriNumarasi(no, opNo));
const adetSayisi = (m: string | null): number | null => (m === null || !(Number(m) > 0) ? null : Number(m));
// Siparişsiz satırın no'su emrin no'sudur (4699).
export function isSatirindanGonderim(s: IsSatiri, kalemId: number | null): FasonGonderimi | null {
  if (kalemId === null && s.birak == null) return null;
  return {
    birak: kalemId === null ? s.birak ?? null : null, kalemId, emir: s.emir ? emirAdi(s.emir.no, s.emir.opNo) : null, parca: s.malzeme, firma: s.nereye,
    ...(s.urunCikisi === true ? { urun: true } : { siparis: s.no === s.emir?.no ? null : s.no }), adet: adetSayisi(s.miktar), adetSabit: s.adetSabit === true, erken: s.durum === 'Erken',
  };
}
export const sevkSatirindanGonderim = (s: DepoSevkSatiri): FasonGonderimi => ({
  birak: null, kalemId: s.kalemId, emir: emirAdi(s.emirNo, s.opNo), parca: s.malzemeAd, firma: s.firmaAd,
  adet: adetSayisi(s.adet), adetSabit: s.adetSabit === true, erken: s.erken, ...(s.kaynak === 'urun' ? { urun: true } : s.kaynak === 'siparis' ? { siparisKalemi: true, birim: s.birim ?? null } : {}),
});

export function useFasonGonder(): { ac: (g: FasonGonderimi) => void; pencere: ReactNode } {
  const [g, setG] = useState<FasonGonderimi | null>(null);
  return { ac: setG, pencere: g && <FasonGonderPenceresi g={g} kapat={() => setG(null)} /> };
}

type Tasima = 'biz' | 'firma';
// Bırakma yazılıp çıkış yazılamadıysa satır artık son çıkış bekler; kişi bunu bilmeden yeniden bırakmaya çalışmasın.
class CikisYazilamadi extends Error {}
// vazgecildi: kontrol listesinde ya da siparişten fazla çıkış sorusunda vazgeçildi, çıkış yazılmadı.
interface GonderimSonucu { cikis: DepoCikisCevabi | null; vazgecildi?: true }
const kayitHatasi = (h: unknown): string => hataIletisi(h, 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.');

function FasonGonderPenceresi({ g, kapat }: { g: FasonGonderimi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const cikisYapar = useIslem('stok.cikis');
  const [metin, setMetin] = useState(g.adet === null ? '' : miktarGirdisi(g.adet));
  const enCok = g.adet;
  const urun = g.urun === true;
  const siparis = g.siparisKalemi === true;
  const birim = g.birim ?? null;
  const adetYazilir = cikisYapar && (enCok !== null || urun) && !g.adetSabit;
  // Adedi bilinmeyen erken çıkışta boş bırakılabilir; üst sınırı sunucu söyler.
  const okunan = enCok === null && metin.trim() === '' ? { deger: null, hata: null } : cikisMiktariOku(metin, enCok ?? Number.MAX_SAFE_INTEGER, birim);
  const yazilan = okunan.deger;
  const gecerli = !adetYazilir || okunan.hata === null;
  const kalan = enCok === null ? null : cikistanKalan(yazilan, enCok);
  const cikacak = adetYazilir ? yazilan : enCok;
  const fazla = useFazlaSevkOnayi(g.kalemId === null ? 'Vazgeçerseniz çıkış yapılmaz; parça sevkiyata bırakılmış kalır.' : 'Vazgeçerseniz çıkış yapılmaz.');
  const liste = useCikisListesi();
  const k = useMutation({
    mutationFn: async (tasima: Tasima | null): Promise<GonderimSonucu> => {
      // Onaydan sonra yalnız çıkış yinelenir; bırakma yazılmıştır.
      const cikis = async (kalemId: number): Promise<GonderimSonucu> => {
        const c = await liste.sor(kalemId, (kontrol) => fazla.sor((fazlaOnayi) => korumaliPost<DepoCikisCevabi>(`/stok/depo-sevk/${kalemId}/cikis`,
          { ...(cikacak === null ? {} : gonderilenMiktar(cikacak)), ...(kontrol ? { kontrol } : {}), ...(fazlaOnayi ? { fazlaOnayi } : {}) })));
        return c === null ? { cikis: null, vazgecildi: true } : { cikis: c };
      };
      if (g.kalemId !== null) return cikis(g.kalemId);
      const { kalemIdleri: [kalemId] } = await korumaliPost<SerbestBirakCevabi>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [g.birak], tasima });
      if (tasima !== 'firma' || !cikisYapar || kalemId === undefined) return { cikis: null };
      return cikis(kalemId).catch((h: unknown) => { throw new CikisYazilamadi(`Sevkiyata bırakıldı, ${h instanceof ApiHatasi ? `çıkış yazılamadı: ${kayitHatasi(h)}` : 'çıkışın yazıldığı doğrulanamadı.'} Satırda Gönder duruyorsa oradan deneyin.`); });
    },
    onSuccess: ({ cikis: c, vazgecildi }) => {
      if (vazgecildi) {
        // Son çıkışta pencere açık kalır: kişi adedi azaltıp yeniden deneyebilir. Bırakılan kalemin penceresi eskidi, satırdan yeniden açılır.
        if (g.kalemId === null) { bildir('bilgi', 'Sevkiyata bırakıldı, çıkış yapılmadı. Satırdaki "Gönder" ile çıkarabilirsiniz.'); kapat(); }
        return;
      }
      bildir('tamam', c === null ? 'Sevkiyata bırakıldı.' : [urun || siparis ? (cikacak === null ? 'Son çıkış yapıldı' : `${tamMiktar(cikacak, birim)} sevk edildi`) : cikacak === null ? 'Fasona gönderildi' : `${cikacak} adet fasona gönderildi`, g.firma].filter(Boolean).join(' · '));
      for (const u of c?.uyarilar ?? []) bildir('bilgi', u);
      kapat();
    },
    onError: (h) => {
      bildir('hata', h instanceof CikisYazilamadi ? h.message : kayitHatasi(h));
      // Penceredeki adet eskidiyse yenilenen listeden yeniden açılır; bağlantı hatasında yazılan adet kaybolmaz.
      if (h instanceof CikisYazilamadi || (h instanceof ApiHatasi && h.durum === 409)) kapat();
    },
    onSettled: () => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'tum-isler'] });
    },
  });
  const ipucu = siparis && enCok !== null ? (kalan !== null ? `Kalan ${tamMiktar(kalan, birim)} yeniden sevk talebi olur.` : `Çıkmayı bekleyen ${tamMiktar(enCok, birim)}. Azaltabilirsiniz.`)
    : urun ? (enCok === null ? 'Emir bitmedi. Boş bırakılırsa eldeki kadarı çıkar.'
    : kalan !== null ? `Kalan ${kalan} adet "Sevkiyata bırakılacak" olarak bu listede bekler.` : `Çıkmayı bekleyen ${enCok} adet. Azaltabilirsiniz.`)
    : kalan !== null ? `Kalan ${kalan} adet bu listede bekler.`
    : g.erken ? `Erken bırakılan ${enCok ?? 0} adet. Azaltabilirsiniz.` : `Üretilip henüz gönderilmeyen ${enCok ?? 0} adet. Azaltabilirsiniz.`;
  const secenek = (tasima: Tasima, simge: 'truck' | 'building', ad: string) => (
    <Dugme simge={simge} yukleniyor={k.isPending && k.variables === tasima} disabled={k.isPending || (tasima === 'firma' && !gecerli)} onClick={() => k.mutate(tasima)}>{ad}</Dugme>
  );
  return (
    <Pencere acik kapat={kapat} baslik={urun || siparis ? 'Sevk et' : 'Fasona gönder'}>
      <div className="tc-stok-form">
        <BilgiListesi satirlar={[
          ...(siparis ? [] : [['Emir', g.emir] as const]), ['Parça', g.parca], ['Firma', g.firma],
          ...(g.siparis === undefined ? [] : [['Sipariş', g.siparis ?? 'Sipariş yok'] as const]),
          ...(!adetYazilir && enCok !== null ? [['Gidecek adet', tamMiktar(enCok, birim)] as const] : []),
        ]} />
        {adetYazilir && (
          <Girdi etiket={siparis ? miktarEtiketi('Gidecek miktar', birim) : 'Gidecek adet'} inputMode={siparis ? 'decimal' : 'numeric'} value={metin} onChange={(e) => setMetin(e.target.value)} required={enCok !== null}
            ipucu={ipucu} hata={okunan.hata === null ? undefined : enCok === null ? 'Tam sayı yazın ya da boş bırakın.' : okunan.hata} />
        )}
        {g.adetSabit && <p className="tc-stok-bilgi">Bu gidiş daha önce yazılmış; aynı adetle çıkar.</p>}
        {g.kalemId === null && (
          <p className="tc-stok-bilgi">{cikisYapar ? 'Firma alırsa yazdığınız adet şimdi çıkar.' : 'Firma alırsa satır son çıkış bekler.'} Biz götürürsek satır "Sevk bekliyor" olur; araç yüklenince aynı satırdan Gönder denir, adet orada kesinleşir.</p>
        )}
        <div className="tc-stok-eylem">
          {/* Taşımanın varsayılanı yok: iki seçenek eşit ağırlıkta (yanlış seçim sevkiyatı yanıltır). */}
          {g.kalemId === null
            ? <>{secenek('biz', 'truck', 'Biz götürürüz')}{secenek('firma', 'building', 'Firma alır')}</>
            : <Dugme tur="birincil" simge="upload" yukleniyor={k.isPending} disabled={!gecerli || !cikisYapar} onClick={() => k.mutate(null)}>{urun || siparis ? 'Sevk et' : 'Gönder'}</Dugme>}
        </div>
      </div>
      {liste.pencere}
      {fazla.pencere}
    </Pencere>
  );
}
