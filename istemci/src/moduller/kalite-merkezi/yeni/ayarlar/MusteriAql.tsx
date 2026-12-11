import { useQuery } from '@tanstack/react-query';
import type { KmTedarikciFirmalariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { api } from '../../../../ortak/veri/api.ts';
import { AQL_DEGERLERI, aqlMetni, SEVIYELER, YUZDE_YUZ } from '../aql.ts';
import type { KmMusteriAqli } from '../tipler.ts';

const aqlSecenekleri = (yuzde: boolean) => [...(yuzde ? [YUZDE_YUZ] : []), ...AQL_DEGERLERI].map((a) => ({ deger: a, baslik: aqlMetni(a) }));
type AqlAlani = 'seviye' | 'kritik' | 'major' | 'minor';
const ALANLAR: readonly { k: AqlAlani; etiket: string; secenekler: { deger: string; baslik: string }[] }[] = [
  { k: 'seviye', etiket: 'Seviye', secenekler: SEVIYELER.map((x) => ({ deger: x, baslik: x })) },
  { k: 'kritik', etiket: 'Kritik', secenekler: aqlSecenekleri(true) },
  { k: 'major', etiket: 'Majör AQL', secenekler: aqlSecenekleri(false) },
  { k: 'minor', etiket: 'Minör AQL', secenekler: aqlSecenekleri(false) },
];

// 4367 D5: müşteriye göre AQL listesi (Ayarlar penceresinde, kayıt Kaydet ile). Opun kendi AQL kuralı yoksa o müşterinin emirlerinde
// kalite adımının numunesi (terminal ve plan süresi) bu satırdan gelir; yeni satır varsayılan AQL ile başlar. Firma listesi
// Müşteri-Tedarikçi'nin aktif müşterileridir; liste açılamazsa yalnız var olan satırlar düzenlenir.
export function MusteriAql({ liste, degistir, varsayilan }: {
  liste: readonly KmMusteriAqli[]; degistir: (l: KmMusteriAqli[]) => void; varsayilan: Pick<KmMusteriAqli, AqlAlani>;
}) {
  const firmalar = useQuery({
    queryKey: ['kalite-merkezi', 'musteri-firmalari'],
    queryFn: () => api.get<KmTedarikciFirmalariCevabi>('/kalite-merkezi/musteri-firmalari'),
  });
  const secili = new Set(liste.map((s) => s.firmaId));
  const eklenebilir = (firmalar.data?.firmalar ?? []).filter((f) => !secili.has(f.id));
  const ekle = (id: string) => {
    const f = eklenebilir.find((x) => String(x.id) === id);
    if (f) degistir([...liste, { firmaId: f.id, firma: f.ad, ...varsayilan }]);
  };
  return (
    <section aria-label="Müşteriye göre AQL" data-km-musteri-aql="">
      <h3 className="tc-km4-panel-baslik">Müşteriye göre AQL</h3>
      <p className="tc-km-soluk">Operasyonun kendi AQL kuralı yoksa bu müşterinin emirlerinde kalite adımının numunesi ve plan süresi bu ayarla hesaplanır.</p>
      {liste.map((s, i) => (
        <fieldset key={s.firmaId} className="tc-km4-form" aria-label={s.firma}>
          <legend className="tc-km4-satir">
            <b>{s.firma}</b>
            <Dugme tur="ikincil" simge="trash" onClick={() => degistir(liste.filter((_, j) => j !== i))}>Kaldır</Dugme>
          </legend>
          {ALANLAR.map((a) => (
            <Secim key={a.k} etiket={a.etiket} secenekler={a.secenekler} value={s[a.k]}
              onChange={(o) => degistir(liste.map((x, j) => (j === i ? { ...x, [a.k]: o.target.value } : x)))} />
          ))}
        </fieldset>
      ))}
      {liste.length === 0 && <p className="tc-km-soluk">Müşteriye özel AQL yok; kalite adımı opun kuralını, o da yoksa varsayılanı kullanır.</p>}
      {eklenebilir.length > 0 && (
        <Secim etiket="Müşteri ekle" bosSecenek="Müşteri seçin" secenekler={eklenebilir.map((f) => ({ deger: String(f.id), baslik: f.kod ? `${f.ad} (${f.kod})` : f.ad }))}
          value="" onChange={(o) => ekle(o.target.value)} />
      )}
    </section>
  );
}
