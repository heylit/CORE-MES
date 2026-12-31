import type { ReactNode } from 'react';
import { FormKarti, FormPenceresi, Girdi, Secim, type Secenek } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, aktifHesaplar, OLAY_KATEGORILERI, OLAYLAR, type AkisDegerleri } from './akislar.ts';
import { kisaTarih, paraMetni } from './bicim.ts';
import { ButceAlanlari } from './ButceAlanlari.tsx';
import { firmaEtiketi, HESAP_TURU_ADI, KAT_KOD, sayi, type HazirVeri } from './donustur.ts';
import { DuzenliOdemeler } from './DuzenliOdemeler.tsx';
import { GONDER_ETIKETI, hesapSecenekleri, Serit, useKayitFormu, useOlaySec, type KayitFormu, type KayitFormuOzellikleri } from './kayit-formu-ortak.tsx';
import { avansCapraz, bakiyeFarki, bakiyeMetni, isaretli, kisaOzet, mahsupCapraz, NEDEN_EN_AZ, uyusmazlik, type KisaOlay } from './kisa-olaylar.ts';

interface AlanOzellikleri { form: KayitFormu['form']; d: AkisDegerleri; V: HazirVeri; yazilan: KayitFormu['yazilan']; cevapsiz: KayitFormu['cevapsiz'] }
const sayiAlani = { inputMode: 'decimal', autoComplete: 'off' } as const;

// Kısa olayların formları: tek kart; düzenli ödemeler kendi düğmeleriyle kaydedildiği için ayrı kartta durur.
export function KisaForm({ tur, ...o }: KayitFormuOzellikleri & { tur: KisaOlay }) {
  const { form, kirli, yazilan, cevapsiz, kapat, geri } = useKayitFormu(tur, o);
  const olaySec = useOlaySec(kirli, form.gonderiliyor, geri);
  // Anapara önce yazılır: yazılmışsa bu basış yalnız faizi yollar.
  const kaydetMetni = yazilan.length > 0 ? 'Faizi kaydet' : GONDER_ETIKETI[tur];
  const { V, motor } = o.finans, d = form.degerler, olay = OLAYLAR[tur], Alanlar = ALANLAR[tur];
  return (
    <>
      <FormPenceresi acik={o.acik} kapat={kapat} baslik={olay.baslik} form={form} kaydetMetni={kaydetMetni} ozetli={{ simge: olay.simge, yanda: true, ...kisaOzet(tur, d, akisHatalari(tur, d, V, motor), V) }}>
        {tur === 'sabit' && <DuzenliOdemeler finans={o.finans} />}
        <FormKarti simge={olay.simge} baslik={KART_BASLIGI[tur]} {...(tur === 'sabit' ? {} : { not: olay.aciklama })} eylem={olaySec.dugme}>
          <div className="tc-ozf-alanlar"><Alanlar form={form} d={d} V={V} yazilan={yazilan} cevapsiz={cevapsiz} /></div>
        </FormKarti>
      </FormPenceresi>
      {olaySec.soru}
    </>
  );
}

function SabitAlanlari({ form, d, V, yazilan, cevapsiz }: AlanOzellikleri) {
  // Taksitin bir belgesi yazıldıysa onun tutarı, günü ve hesabı değişmez: yeniden basış yalnız kalanı yazar.
  const kilitli = yazilan.length > 0;
  // Cevapsız kalan belge yazılmış olabilir: türü değişen ya da öteki kutuya taşınan tutar başka kimlikle gider, ikinci kez yazılırdı.
  const durur = (parca: 'principal' | 'interest') => cevapsiz === parca || yazilan.includes(parca);
  return (
    <>
      <fieldset data-tam="" className="tc-fy-faturalar" disabled={kilitli || cevapsiz !== null} aria-label="Ödeme türü"><Serit etiket="Ne ödediniz?" secenekler={OLAY_KATEGORILERI.sabit} secili={d.cat} sec={(cat) => { form.degistir({ cat }); }} /></fieldset>
      {d.cat === 'kredi'
        ? (
          <>
            <div data-yarim="" data-git="principal"><Girdi etiket="Anapara" {...sayiAlani} disabled={durur('principal')} {...form.alan('principal')} /></div>
            <div data-yarim="" data-git="interest"><Girdi etiket="Faiz" {...sayiAlani} disabled={durur('interest')} {...form.alan('interest')} /></div>
            <p data-tam="" className="tc-fy-not">Anapara ve faiz ayrımı bankanın ödeme planında yazar. Bilmiyorsanız tamamını anaparaya yazın; yalnızca faiz gider sayılır.</p>
          </>
        )
        : <div data-yarim="" data-git="amount"><Girdi etiket="Tutar" required {...sayiAlani} {...form.alan('amount')} /></div>}
      <div {...(d.cat === 'kredi' ? { className: 'tc-fy-genis' } : {})} data-yarim="" data-git="date"><Girdi etiket="Ödeme tarihi" type="date" required disabled={kilitli} {...form.alan('date')} /></div>
      <HesapAlani form={form} V={V} alan="hesap" etiket="Hesap" pasif={kilitli} tam={d.cat !== 'kredi'} />
      {d.cat !== 'kredi' && <ButceAlanlari kategori={KAT_KOD[d.cat] ?? ''} birim={d.birim} kalem={d.kalem} degis={form.degistir} hata={form.hata} />}
      <div data-tam=""><Girdi etiket="Açıklama" placeholder="Örn. ayın maaşları" {...form.alan('desc')} /></div>
    </>
  );
}

// Hesabın adı uzundur: telefonda yarım kutuya sığmaz, satırı kaplar.
const HesapAlani = ({ form, V, alan, etiket, pasif = false, tam = false, hata }: Pick<AlanOzellikleri, 'form' | 'V'> & { alan: 'hesap' | 'kaynak' | 'hedef'; etiket: string; pasif?: boolean; tam?: boolean; hata?: string | undefined }) => (
  <div className="tc-fy-genis" {...(tam ? { 'data-tam': '' } : { 'data-yarim': '' })} data-git={alan}><Secim etiket={etiket} required disabled={pasif} bosSecenek="Hesap seçin" secenekler={hesapSecenekleri(V)} {...form.alan(alan)} hata={form.hata(alan) ?? hata} /></div>
);
const TarihAlani = ({ form }: Pick<AlanOzellikleri, 'form'>) => <div data-yarim="" data-git="date"><Girdi etiket="Tarih" type="date" required {...form.alan('date')} /></div>;

function BankaAlanlari({ form, d, V }: AlanOzellikleri) {
  const f = bakiyeFarki(d, V), kisa = d.aciklama.length > 0 && d.aciklama.trim().length < NEDEN_EN_AZ;
  return (
    <>
      <div data-tam="" className="tc-fy-grup">
        {aktifHesaplar(V).map((h) => <div key={h.id} className="tc-fy-satir"><span>{h.ad} · {HESAP_TURU_ADI[h.tur]}</span><b className="tc-fy-tutar">{paraMetni(h.bakiye, h.paraBirimi)}</b></div>)}
        {aktifHesaplar(V).length === 0 && <p className="tc-fy-not">Hesap yok.</p>}
      </div>
      <HesapAlani form={form} V={V} alan="hesap" etiket="Hesap" />
      <div className="tc-fy-genis" data-yarim="" data-git="gercek"><Girdi etiket="Hesabın gerçek bakiyesi" required inputMode="text" autoComplete="off" {...form.alan('gercek')} /></div>
      {f !== null && (
        <p data-tam="" className="tc-fy-not">{[`Gerçek\u00a0${bakiyeMetni(f.gercek, f.pb)}`, `Sistemdeki\u00a0${bakiyeMetni(f.sistem, f.pb)}`, `Fark\u00a0${isaretli(f.fark, f.pb)}`].join(' · ').replaceAll('−', '−\u2060')}</p>
      )}
      <div data-tam="" data-git="aciklama"><Girdi etiket="Neden" maxLength={300} required placeholder="Örn. ay sonu banka ekstresi farkı" {...form.alan('aciklama')} hata={form.hata('aciklama') ?? (kisa ? 'En az 3 karakter yazın.' : undefined)} /></div>
      <p data-tam="" className="tc-fy-not">Fark, eşitleme kaydı olarak yazılır; kâr/zararı etkilemez ve silinmez.</p>
    </>
  );
}

function VirmanAlanlari({ form, V }: AlanOzellikleri) {
  return (
    <>
      <HesapAlani form={form} V={V} alan="kaynak" etiket="Çıkan hesap" />
      <HesapAlani form={form} V={V} alan="hedef" etiket="Giren hesap" hata={uyusmazlik('virman', form.degerler, V)} />
      <div data-yarim="" data-git="amount"><Girdi etiket="Tutar" required {...sayiAlani} {...form.alan('amount')} /></div>
      <TarihAlani form={form} />
      <div data-tam=""><Girdi etiket="Açıklama" maxLength={300} {...form.alan('aciklama')} /></div>
    </>
  );
}

const belgeSecenegi = (V: HazirVeri, b: HazirVeri['belgeler'][number], ek = ''): Secenek =>
  ({ deger: String(b.id), baslik: `${firmaEtiketi(V, b.firmaId) ?? ''} · ${kisaTarih(b.belgeTarihi)}${ek} · kalan ${paraMetni(b.kalan, b.paraBirimi)}` });
const firmasiUyar = (V: HazirVeri, d: AkisDegerleri, firmaId: number | null): boolean => !d.party || firmaEtiketi(V, firmaId) === d.party;

function MahsupAlanlari({ form, d, V }: AlanOzellikleri) {
  const acik = (yon: 'gelir' | 'gider'): Secenek[] => V.belgeler.filter((b) => b.durum === 'acik' && b.yon === yon && firmasiUyar(V, d, b.firmaId)).map((b) => belgeSecenegi(V, b));
  const capraz = mahsupCapraz(d, V);
  return (
    <>
      <div data-tam="" data-git="satis"><Secim etiket="Satış faturası (alacak)" required bosSecenek="Seçin" secenekler={acik('gelir')} {...form.alan('satis')} /></div>
      <div data-tam="" data-git="alis"><Secim etiket="Alış faturası (borç)" required bosSecenek="Seçin" secenekler={acik('gider')} {...form.alan('alis')} hata={form.hata('alis') ?? uyusmazlik('mahsup', d, V)} /></div>
      <div data-yarim="" data-git="satisTutari"><Girdi etiket={capraz ? `Satışta kapanan (${V.belgeById.get(Number(d.satis))!.paraBirimi})` : 'Kapanacak tutar'} required {...sayiAlani} {...form.alan('satisTutari')} /></div>
      {capraz && <div data-yarim="" data-git="alisTutari"><Girdi etiket={`Alışta kapanan (${V.belgeById.get(Number(d.alis))!.paraBirimi})`} required {...sayiAlani} {...form.alan('alisTutari')} /></div>}
      <TarihAlani form={form} />
    </>
  );
}

function AvansAlanlari({ form, d, V }: AlanOzellikleri) {
  const odeme = V.odemeById.get(Number(d.odeme)), fatura = V.belgeById.get(Number(d.belge));
  return (
    <>
      <div data-tam="" data-git="odeme"><Secim etiket="Dağıtılmamış ödeme" required bosSecenek="Seçin" {...form.alan('odeme')}
        secenekler={V.odemeler.filter((o) => !o.iptal && sayi(o.kalan) > 0 && firmasiUyar(V, d, o.firmaId)).map((o) => ({ deger: String(o.id), baslik: `${firmaEtiketi(V, o.firmaId) ?? ''} · ${kisaTarih(o.tarih)} · kalan ${paraMetni(o.kalan, o.paraBirimi)}` }))} /></div>
      <div data-tam="" data-git="belge"><Secim etiket="Kapatılacak fatura" required bosSecenek="Seçin" {...form.alan('belge')}
        secenekler={V.belgeler.filter((b) => b.durum === 'acik' && firmasiUyar(V, d, b.firmaId)).map((b) => belgeSecenegi(V, b, ` · ${b.yon === 'gelir' ? 'satış' : 'alış'}`))} /></div>
      <div data-yarim="" data-git="amount"><Girdi etiket={`Kapanacak tutar${fatura ? ` (${fatura.paraBirimi})` : ''}`} required {...sayiAlani} {...form.alan('amount')} /></div>
      {avansCapraz(d, V) && <div data-yarim="" data-git="capraz"><Girdi etiket={`Çapraz kur (1 ${fatura!.paraBirimi} = ? ${odeme!.paraBirimi})`} required {...sayiAlani} {...form.alan('capraz')} /></div>}
      <TarihAlani form={form} />
    </>
  );
}

const ALANLAR: Record<KisaOlay, (p: AlanOzellikleri) => ReactNode> = { sabit: SabitAlanlari, banka: BankaAlanlari, virman: VirmanAlanlari, mahsup: MahsupAlanlari, avans: AvansAlanlari };
const KART_BASLIGI: Record<KisaOlay, string> = { sabit: 'Başka bir ödeme', banka: 'Eşitleme', virman: 'Aktarım', mahsup: 'Mahsup', avans: 'Avans' };
