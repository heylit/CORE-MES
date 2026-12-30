import { FormKarti, FormPenceresi, Girdi, Rozet, Secim } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, OLAYLAR, olayTarafi, type OdemeSekli } from './akislar.ts';
import { kisaTarih, kurusluMetin } from './bicim.ts';
import { sayi } from './donustur.ts';
import { CekAlanlari, FirmaAlani, FirmaIpucu, GONDER_ETIKETI, hesapSecenekleri, ParaBirimiAlani, Serit, useKayitFormu, useOlaySec, type GovdeOzellikleri, type KayitFormuOzellikleri } from './kayit-formu-ortak.tsx';
import { diffDays, gross } from './motor.ts';
import { odemeOzeti } from './odeme-ozeti.ts';
import { acikKalemler, islemBelgesi, odemePlani, planOzeti } from './odeme-plani.ts';

const CEK: readonly (readonly [OdemeSekli, string])[] = [['cek', 'Çek'], ['senet', 'Senet']];
const HEPSI: typeof CEK = [['banka', 'Havale / nakit / kart'], ...CEK];

// Tahsilat, ödeme, çek ve senet: para bir firmadan gelir ya da ona gider, seçilen faturaları kapatır, artanı avans olur.
export function OdemeFormu({ tur, ...o }: KayitFormuOzellikleri & { tur: 'tahsilat' | 'odeme' | 'cekal' | 'cekver' }) {
  const { form, kirli } = useKayitFormu(tur, o);
  const olaySec = useOlaySec(kirli, form.gonderiliyor, o.geri);
  const { V, motor } = o.finans, d = form.degerler, dg = form.degistir, side = olayTarafi(tur), gelir = side === 'gelir', olay = OLAYLAR[tur];
  const plan = odemePlani(side, d, V, motor), hatalar = akisHatalari(tur, d, V, motor);
  const p: GovdeOzellikleri = { tur, d, dg, hata: form.hata, V, finans: o.finans, side };
  const party = d.party.trim(), kalemler = party ? acikKalemler(motor, side, party) : [];
  const sec = (id: string, isaretli: boolean) => { dg({ secili: isaretli ? [...d.secili, id] : d.secili.filter((x) => x !== id) }); };
  return (
    <>
      <FormPenceresi acik={o.acik} kapat={o.kapat} baslik={olay.baslik} form={form} kaydetMetni={GONDER_ETIKETI[tur]} ozetli={{ simge: olay.simge, yanda: true, ...odemeOzeti(d, hatalar, plan, V, gelir) }}>
        <FormKarti simge={olay.simge} baslik={gelir ? 'Gelen para' : 'Giden para'} not={olay.aciklama} eylem={olaySec.dugme}>
          <div className="tc-ozf-alanlar">
            <div data-tam="" data-git="party"><FirmaAlani {...p} etiket={gelir ? 'Kimden geldi?' : 'Kime ödendi?'} /><FirmaIpucu {...p} /></div>
            <div data-tam=""><Serit etiket="Ödeme şekli" secenekler={tur === 'cekal' || tur === 'cekver' ? CEK : HEPSI} secili={d.method} sec={(method) => dg({ method })} /></div>
            <div data-yarim="" data-git="amount"><Girdi etiket={gelir ? 'Gelen tutar (KDV dahil)' : 'Ödenen tutar (KDV dahil)'} inputMode="decimal" autoComplete="off" placeholder="Faturalardan" {...form.alan('amount')} /></div>
            <div data-yarim="" data-git="date"><Girdi etiket={gelir ? 'Tahsil tarihi' : 'Ödeme tarihi'} type="date" required {...form.alan('date')} /></div>
            {plan.cekli ? <ParaBirimiAlani {...p} />
              : <div data-tam="" data-git="hesap"><Secim etiket="Hesap" required bosSecenek="Hesap seçin" secenekler={hesapSecenekleri(V)} {...form.alan('hesap')} /></div>}
            {plan.kurlu.length > 0 && (
              <div data-tam="" data-git="capraz"><Girdi etiket={`Çapraz kur (1 ${plan.kurlu.length === 1 ? plan.kurlu[0]! : 'fatura birimi'} = ? ${plan.pb})`} required inputMode="decimal" autoComplete="off" {...form.alan('capraz')} /></div>
            )}
            {plan.cekli && <CekAlanlari {...p} />}
          </div>
        </FormKarti>
        <FormKarti simge="file" baslik="Hangi faturaları kapatıyor?">
          <fieldset className="tc-fy-faturalar" aria-label="Hangi faturaları kapatıyor?">
            {!party && <p className="tc-fy-not">Önce {gelir ? 'müşteriyi' : 'tedarikçiyi'} seçin; açık faturaları burada listelenir.</p>}
            {party && kalemler.length === 0 && <p className="tc-fy-not">{party} için açık fatura yok. Girdiğiniz tutar avans olarak kaydedilir.</p>}
            {kalemler.map((t) => {
              const gec = diffDays(motor.bugun, t.due), belge = islemBelgesi(V, motor, t.id);
              return (
                <label key={t.id} className="tc-fy-fatura">
                  <input type="checkbox" checked={d.secili.includes(t.id)} onChange={(e) => sec(t.id, e.target.checked)} />
                  <span><b>{t.desc}</b> <small>{kisaTarih(t.date)} tarihli · vade {kisaTarih(t.due)}{gec > 0 && <> · <Rozet ton="hata">{gec} gün gecikti</Rozet></>}</small></span>
                  <b className="tc-fy-tutar">{belge === null ? kurusluMetin(gross(t), 'TRY') : kurusluMetin(sayi(belge.kalan), belge.paraBirimi)}</b>
                </label>
              );
            })}
          </fieldset>
          {party && kalemler.length > 0 && plan.tutar === 0 && <p className="tc-fy-not">Tutar boşsa seçilen faturaların toplamı yazılır.</p>}
          {party && plan.tutar > 0 && hatalar.capraz === undefined && <p className="tc-fy-not" role="status">{planOzeti(plan, V)}</p>}
        </FormKarti>
      </FormPenceresi>
      {olaySec.soru}
    </>
  );
}
