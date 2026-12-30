import { useQuery } from '@tanstack/react-query';
import type { FirmaAyrintiCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Secim } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { SURE } from '../talep/ortak.ts';

// 5580: siparişin belgesine firmanın kayıtlı adresi seçilir. Değer adresin metnidir: verilen siparişin belgesi kart değişince değişmez.
const TUR = { fatura: 'Fatura', teslim: 'Teslim', sube: 'Şube' } as const;
/** Siparişin Teslim yeri alanının sınırı; daha uzun adres kesilmez, seçilemez. */
export const TESLIM_YERI_SINIRI = 200;
export interface KayitliAdres { ad: string; metin: string }

const metni = (a: { adres: string | null; ilce: string | null; il: string | null; postaKodu: string | null }): string => {
  const yer = [a.ilce, a.il].filter(Boolean).join(' / ');
  return [a.adres, [a.postaKodu, yer].filter(Boolean).join(' ')].map((x) => (x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');
};
/** Kartın merkez adresi, sonra ek adresler; yazısı boş olan listeye girmez, aynı metin bir kez yazılır. */
export function kayitliAdresler(c: Pick<FirmaAyrintiCevabi, 'adresler'> & { firma: Pick<FirmaAyrintiCevabi['firma'], 'adres' | 'ilce' | 'il' | 'postaKodu'> }): KayitliAdres[] {
  const hepsi = [{ ad: 'Merkez', metin: metni(c.firma) }, ...c.adresler.map((a) => ({ ad: `${TUR[a.tur]} · ${a.ad}`, metin: a.adres ? metni(a) : '' }))];
  return hepsi.filter((a, i) => a.metin !== '' && (i > 0 || !!c.firma.adres) && hepsi.findIndex((x) => x.metin === a.metin) === i);
}

/** `okundu` false: adresler henüz gelmedi ya da okunamadı; liste boş diye kartta adres yok denmez. */
export function useKayitliAdresler(firmaId: string): { adresler: KayitliAdres[]; okundu: boolean } {
  const q = useQuery({
    queryKey: ['satin-alma', 'firma-adresleri', firmaId], enabled: /^\d+$/.test(firmaId), ...SURE,
    queryFn: () => api.get<FirmaAyrintiCevabi>(`/musteri-tedarikci/firmalar/${firmaId}`),
  });
  const c = q.data?.firma && Array.isArray(q.data.adresler) ? q.data : null;
  return { adresler: c ? kayitliAdresler(c) : [], okundu: c !== null };
}

/** Sipariş Emri'nin Tedarikçi kutusundaki adres. Kayıtlı adres ve seçilmiş değer yoksa çizilmez. */
export function BelgeAdresi({ adresler, okundu, deger, yaz, disabled }: { adresler: readonly KayitliAdres[]; okundu: boolean; deger: string; yaz: (metin: string) => void; disabled?: boolean }) {
  if (adresler.length === 0 && deger === '') return null;
  // Seçildikten sonra kartta değişen ya da silinen adres siparişteki hâliyle görünür.
  const eski = deger !== '' && !adresler.some((a) => a.metin === deger);
  return (
    <div className="sa-sv-iki">
      <Secim etiket="Belgedeki adresi" value={deger} disabled={disabled} {...(eski && okundu ? { ipucu: 'Bu adres firma kartında artık böyle yazmıyor.' } : {})}
        secenekler={[{ deger: '', baslik: 'Yazılmasın' }, ...(eski ? [{ deger, baslik: `Siparişteki: ${deger}` }] : []), ...adresler.map((a) => ({ deger: a.metin, baslik: `${a.ad}: ${a.metin}` }))]}
        onChange={(e) => { yaz(e.target.value); }} />
    </div>
  );
}

/** Teslim yeri serbest yazıdır; bu seçim kayıtlı adresi o kutuya yazar. */
export function TeslimYeriSecimi({ adresler, deger, yaz, disabled }: { adresler: readonly KayitliAdres[]; deger: string; yaz: (metin: string) => void; disabled?: boolean }) {
  if (adresler.length === 0) return null;
  const sigan = adresler.filter((a) => a.metin.length <= TESLIM_YERI_SINIRI), uzun = adresler.length - sigan.length;
  const secili = sigan.some((a) => a.metin === deger);
  return (
    <div className="sa-sv-iki"><Secim etiket="Teslim yerini tedarikçi adresinden doldur" value={secili ? deger : ''} disabled={disabled}
      {...(uzun ? { ipucu: `${String(uzun)} adres ${String(TESLIM_YERI_SINIRI)} karakterden uzun, listede yok.` } : {})}
      secenekler={[...(secili ? [] : [{ deger: '', baslik: 'Seçilmedi' }]), ...sigan.map((a) => ({ deger: a.metin, baslik: `${a.ad}: ${a.metin}` }))]}
      onChange={(e) => { if (e.target.value) yaz(e.target.value); }} /></div>
  );
}
