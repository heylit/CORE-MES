import { CokSatir, FormKarti, FormPenceresi, Girdi, Secim } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, OLAYLAR } from './akislar.ts';
import { kisaTarih, kurusluMetin, paraMetni } from './bicim.ts';
import { firmaEtiketi } from './donustur.ts';
import { iadeOzeti, iadeTutari } from './fatura-ozeti.ts';
import { GONDER_ETIKETI, useKayitFormu, useOlaySec, type KayitFormuOzellikleri } from './kayit-formu-ortak.tsx';

// İade faturası (260 a): asıl faturanın ters yönünde ayrı belgedir; firma, para birimi, kur, KDV ve tevkifat asıl faturadan gelir.
export function IadeFormu({ tur, ...o }: KayitFormuOzellikleri & { tur: 'iadesat' | 'iadealis' }) {
  const { form, kirli } = useKayitFormu(tur, o);
  const olaySec = useOlaySec(kirli, form.gonderiliyor, o.geri);
  const { V } = o.finans, d = form.degerler, asilYon = tur === 'iadesat' ? 'gelir' : 'gider', ad = asilYon === 'gelir' ? 'satış' : 'alış';
  const faturalar = V.belgeler.filter((b) => b.tur === 'fatura' && b.durum !== 'iptal' && b.yon === asilYon && (!d.party || firmaEtiketi(V, b.firmaId) === d.party))
    .sort((a, b) => (a.belgeTarihi < b.belgeTarihi ? 1 : a.belgeTarihi > b.belgeTarihi ? -1 : b.id - a.id));
  const asil = V.belgeById.get(Number(d.asil)), t = iadeTutari(asil, d.amount);
  return (
    <>
      <FormPenceresi acik={o.acik} kapat={o.kapat} baslik={OLAYLAR[tur].baslik} form={form} kaydetMetni={GONDER_ETIKETI[tur]} ozetli={{ simge: OLAYLAR[tur].simge, yanda: true, ...iadeOzeti(d, akisHatalari(tur, d, V, o.finans.motor), V) }}>
        <FormKarti simge="rotate" baslik="İade" eylem={olaySec.dugme}>
          {faturalar.length === 0 ? <p className="tc-fy-not">{d.party ? `${d.party} için ` : ''}iade edilecek {ad} faturası yok.</p> : (
            <div className="tc-ozf-alanlar">
              <p data-tam="" className="tc-fy-not">{asilYon === 'gelir' ? 'Satış' : 'Alış'} faturasının iadesi ayrı belge olarak girer. KDV, para birimi ve kur asıl faturadan gelir; iadeler asıl faturanın toplamını geçemez.</p>
              <div data-tam="" data-git="asil"><Secim etiket={`İade edilen ${ad} faturası`} required bosSecenek="Seçin" {...form.alan('asil')}
                secenekler={faturalar.map((b) => ({ deger: String(b.id), baslik: `${firmaEtiketi(V, b.firmaId) ?? ''} · ${kisaTarih(b.belgeTarihi)} · ${b.belgeNo || b.aciklama || '#' + b.id} · toplam ${paraMetni(b.toplam, b.paraBirimi)}` }))} /></div>
              <div data-yarim="" data-git="amount"><Girdi etiket="İade tutarı (KDV hariç)" inputMode="decimal" autoComplete="off" required {...form.alan('amount')} /></div>
              <div data-yarim="" data-git="date"><Girdi etiket="Tarih" type="date" required {...form.alan('date')} /></div>
              {t !== null && asil !== undefined && <p data-tam="" className="tc-fy-not">KDV {kurusluMetin(Number(t.kdv), asil.paraBirimi)}{asil.tevkifatPay !== null && ` · Tevkifat −${kurusluMetin(Number(t.tevkifat), asil.paraBirimi)}`}</p>}
              <div data-tam=""><Girdi etiket="İade fatura no" maxLength={16} placeholder="İsteğe bağlı" {...form.alan('fno')} /></div>
              <div data-tam=""><CokSatir etiket="Not" maxLength={500} rows={2} value={d.aciklama} placeholder="İsteğe bağlı" onChange={(e) => form.degistir({ aciklama: e.target.value })} /></div>
            </div>
          )}
        </FormKarti>
      </FormPenceresi>
      {olaySec.soru}
    </>
  );
}
