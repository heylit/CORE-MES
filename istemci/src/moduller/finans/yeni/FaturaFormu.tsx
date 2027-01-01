import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FirmaAyrintiCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { FormKarti, FormPenceresi, Girdi, IsaretKutusu, Rozet, Secim } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { akisHatalari, firmaCoz, firmaSevkiDegeri, gecerliKdvOranlari, OLAY_KATEGORILERI, OLAYLAR, vadeVarsayilani, type AkisDegerleri, type OdemeSekli } from './akislar.ts';
import { kisaTarih, kurusluMetin } from './bicim.ts';
import { ButceAlanlari } from './ButceAlanlari.tsx';
import { KAT_KOD, sayi, TEVKIFATLAR, yuvarla } from './donustur.ts';
import { faturaOzeti, faturaTutari, type FaturaTutari } from './fatura-ozeti.ts';
import {
  CekAlanlari, FirmaAlani, FirmaIpucu, GONDER_ETIKETI, hesapSecenekleri, ParaBirimiAlani, paraBirimiYamasi, Serit, useKayitFormu, useOlaySec, type GovdeOzellikleri, type KayitFormuOzellikleri,
} from './kayit-formu-ortak.tsx';
import { addDays } from './motor.ts';
import { tutarHatasi, tutarSayisi } from './sayi-alani.ts';
import { satisSevkleriOku, satisSiparisleriOku } from './veri.ts';

const VADE_KISAYOLLARI = [0, 15, 30, 45, 60, 90] as const;
const YONTEMLER: Record<'gelir' | 'gider', readonly (readonly [OdemeSekli, string])[]> = {
  gelir: [['vadeli', 'Vadeli, sonra gelecek'], ['pesin', 'Peşin, para geldi'], ['cek', 'Çek / senet aldım']],
  gider: [['vadeli', 'Vadeli, sonra ödeyeceğim'], ['pesin', 'Hemen ödedim'], ['cek', 'Çek / senet verdim']],
};

// 2132-3: firma seçilince vadesi kartından okunur; kullanıcı ödeme şeklini ya da vadeyi değiştirdiyse varsayılan üstüne yazılmaz.
function useFirmaVadesi(firmaId: number | null, d: AkisDegerleri, dg: GovdeOzellikleri['dg']) {
  const firmaKarti = useQuery({
    queryKey: ['finans', 'yeni', 'firma-vadesi', firmaId], enabled: firmaId !== null,
    queryFn: () => api.get<FirmaAyrintiCevabi>(`/musteri-tedarikci/firmalar/${firmaId}`),
  });
  // Logo'dan açılan formda vadeyi kişi yazar: kartın vadesi sessizce doldurulursa borç yanlış güne düşebilir.
  const [elle, elleYaz] = useState(d.logo !== undefined);
  const vadeGunu = firmaKarti.data === undefined ? undefined : firmaKarti.data.firma.vadeGunu;
  useEffect(() => {
    if (elle || firmaId === null || vadeGunu === undefined || !d.date) return;
    const v = vadeVarsayilani(vadeGunu, d.date);
    if (v.method !== d.method || (v.due !== undefined && v.due !== d.due)) dg(v);
  }, [elle, firmaId, vadeGunu, d.date, d.method, d.due, dg]);
  // Kart okunmadıysa (yetki yok, henüz gelmedi) vade formun kendi varsayılanıdır, "firma kartından" denmez.
  const kaynak = elle ? null : firmaId !== null && typeof vadeGunu === 'number' ? 'firma kartından' : 'varsayılan';
  return { kaynak, degistir: (yama: Partial<AkisDegerleri>) => { elleYaz(true); dg(yama); } };
}

export function FaturaFormu({ tur, ...o }: KayitFormuOzellikleri & { tur: 'satis' | 'alis' }) {
  const { form, kirli } = useKayitFormu(tur, o);
  const olaySec = useOlaySec(kirli, form.gonderiliyor, o.geri);
  const { V, motor } = o.finans, d = form.degerler, dg = form.degistir, gelir = tur === 'satis', logo = d.logo;
  const hatalar = akisHatalari(tur, d, V, motor), fr = firmaCoz(V, d.party, gelir ? 'gelir' : 'gider'), firmaId = 'id' in fr ? fr.id : null;
  const vade = useFirmaVadesi(firmaId, d, dg);
  const p: GovdeOzellikleri = { tur, d, dg, hata: form.hata, V, finans: o.finans, side: gelir ? 'gelir' : 'gider' };
  const tutar = faturaTutari(d);
  const logoFarki = logo && tutar !== null ? Math.round(tutar.dahil * 100) - Math.round(Number(logo.toplam) * 100) : 0;
  // Kuruşa uymayan KDV dahil toplam yazılırken söylenir; yarım yazılmış sayı kaydetmeye basınca.
  const tutarIletisi = form.hata('amount') ?? (tutarHatasi(d.amount) === null ? hatalar.amount : undefined);
  const kdvler = gecerliKdvOranlari(V, logo ? d.date : motor.bugun);
  return (
    <>
      <FormPenceresi acik={o.acik} kapat={o.kapat} baslik={OLAYLAR[tur].baslik} form={form} kaydetMetni={GONDER_ETIKETI[tur]} ozetli={{ simge: OLAYLAR[tur].simge, yanda: true, ...faturaOzeti(d, hatalar, V, gelir, vade.kaynak) }}>
        <FormKarti simge="file" baslik="Fatura" not={OLAYLAR[tur].aciklama} eylem={olaySec.dugme}>
          <div className="tc-ozf-alanlar">
            {logo && <p data-tam="" className="tc-fy-not"><Rozet ton="bilgi">Logo&apos;dan</Rozet> Logo toplamı {kurusluMetin(Number(logo.toplam), d.pb)}. Vade Logo&apos;dan gelmez, siz yazın.</p>}
            <div data-tam="" data-git="party"><FirmaAlani {...p} etiket={gelir ? 'Müşteri' : 'Tedarikçi'} /><FirmaIpucu {...p} /></div>
            <div data-tam=""><Serit etiket={gelir ? 'Ne sattınız?' : 'Ne için?'} secenekler={OLAY_KATEGORILERI[tur]} secili={d.cat} sec={(cat) => dg({ cat })} /></div>
            <div data-yarim="" data-git="date"><Girdi etiket="Fatura tarihi" type="date" required {...form.alan('date')} /></div>
            <div data-yarim=""><Girdi etiket="Fatura no" maxLength={16} placeholder="İsteğe bağlı" disabled={logo !== undefined} {...form.alan('fno')} /></div>
            <div data-tam=""><Girdi etiket="Not" placeholder="İsteğe bağlı" {...form.alan('desc')} /></div>
            {gelir && <SiparisAlanlari d={d} dg={dg} V={V} firmaId={firmaId} />}
          </div>
        </FormKarti>
        <FormKarti simge="lira" baslik="Fatura tutarı">
          <div className="tc-ozf-alanlar">
            <div data-yarim="" data-git="amount"><Girdi etiket={d.incl ? 'Tutar (KDV dahil)' : 'Tutar (KDV hariç)'} inputMode="decimal" autoComplete="off" required placeholder="0,00" {...form.alan('amount')} hata={tutarIletisi} /></div>
            <div data-yarim="" data-git="kdv"><Secim etiket="KDV" {...(logo ? { bosSecenek: 'KDV oranını seçin' } : {})} secenekler={kdvler.map((x) => ({ deger: String(x), baslik: x ? `%${x}` : 'KDV yok' }))} {...form.alan('kdv')} /></div>
            <div data-tam="">
              <IsaretKutusu etiket="Girdiğim tutar KDV dahil" checked={d.incl} onChange={(e) => dg({ incl: e.target.checked })} />
              <TutarNotlari d={d} tutar={tutar} logoFarki={logoFarki} firmaId={gelir ? firmaId : null} />
            </div>
            <ParaBirimiAlani {...p} />
            {gelir && <ParaBirimiFarki d={d} firmaId={firmaId} />}
            <div data-yarim=""><Secim etiket="Tevkifat" secenekler={TEVKIFATLAR.map(([deger, baslik]) => ({ deger, baslik }))} {...form.alan('tevk')} /></div>
            {!gelir && <ButceAlanlari kategori={KAT_KOD[d.cat] ?? ''} birim={d.birim} kalem={d.kalem} degis={dg} hata={form.hata} />}
          </div>
        </FormKarti>
        <FormKarti simge="calendar" baslik="Ödeme">
          <div className="tc-ozf-alanlar">
            <div data-tam=""><Serit etiket={gelir ? 'Para ne zaman geliyor?' : 'Ne zaman ödenecek?'} secenekler={YONTEMLER[p.side]} secili={d.method} sec={(method) => vade.degistir({ method })} /></div>
            {d.method === 'vadeli' && (
              <>
                <div data-git="due"><Girdi etiket="Vade tarihi" type="date" required={logo !== undefined} value={d.due} hata={form.hata('due')} onChange={(e) => vade.degistir({ due: e.target.value })} /></div>
                <div data-tam="" className="tc-fy-cipler" role="group" aria-label="Vade kısayolu">
                  {VADE_KISAYOLLARI.map((g) => (
                    <button key={g} type="button" className="tc-fy-serit-dugme" onClick={() => vade.degistir({ due: addDays(d.date || motor.bugun, g) })}>{g ? `+${g} gün` : d.date && d.date !== motor.bugun ? 'Fatura günü' : 'Bugün'}</button>
                  ))}
                </div>
              </>
            )}
            {d.method === 'pesin' && <div data-git="hesap"><Secim etiket="Hesap" required bosSecenek="Hesap seçin" secenekler={hesapSecenekleri(V)} {...form.alan('hesap')} /></div>}
            {d.method === 'cek' && <CekAlanlari {...p} senetSecimi />}
          </div>
        </FormKarti>
      </FormPenceresi>
      {olaySec.soru}
    </>
  );
}

function TutarNotlari({ d, tutar, logoFarki, firmaId }: { d: AkisDegerleri; tutar: FaturaTutari | null; logoFarki: number; firmaId: number | null }) {
  if (tutar === null) return null;
  return (
    <>
      <p className="tc-fy-not">
        KDV hariç {kurusluMetin(Number(tutar.net), d.pb)} · KDV dahil {kurusluMetin(tutar.dahil, d.pb)}
        {d.tevk !== '' && <> · Tevkifat −{kurusluMetin(Number(tutar.tevkifat), d.pb)}</>}
      </p>
      {d.fno.trim() === '' && <p className="tc-fy-not"><Rozet ton="uyari">Fatura no boş</Rozet> Kaydedebilirsiniz; aynı faturanın ikinci kez girildiği numarasından anlaşılmaz.</p>}
      {Math.abs(logoFarki) > 1 && <p className="tc-fy-not"><Rozet ton="uyari">Logo toplamından farklı</Rozet> Form Logo'dan {kurusluMetin(Math.abs(logoFarki) / 100, d.pb)} {logoFarki > 0 ? 'fazla' : 'eksik'}. Tutarı ve KDV oranını denetleyin.</p>}
      <SiparisAsimi d={d} firmaId={firmaId} toplam={tutar.dahil} />
    </>
  );
}

const useSatisSiparisleri = (firmaId: number | null) =>
  useQuery({ queryKey: ['finans', 'yeni', 'satis-siparisleri', firmaId], queryFn: () => satisSiparisleriOku(firmaId!), enabled: firmaId !== null });

// 4803: KDV dahil tutar hariç gibi yazılınca KDV ikinci kez eklenir. Fatura siparişin faturalanacak kalanını aşarsa söylenir; kayıt engellenmez
// (sipariş dışı ek iş de faturalanabilir). Kalan bilinmiyorsa ya da para birimi farklıysa tutar karşılaştırılmaz; tamamı faturalanmış siparişte
// her tutar aşar, para birimi sorulmaz (4832).
function SiparisAsimi({ d, firmaId, toplam }: { d: AkisDegerleri; firmaId: number | null; toplam: number }) {
  const s = useSatisSiparisleri(firmaId).data?.siparisler.find((x) => String(x.id) === d.siparis)?.faturaKalani;
  if (!s) return null;
  const kalan = Number(s.kalan);
  if (kalan > 0 && (s.paraBirimi !== d.pb || toplam <= kalan)) return null;
  const kdvDahilYazilmis = !d.incl && sayi(d.kdv) > 0 && yuvarla(tutarSayisi(d.amount)) <= kalan;
  return (
    <p className="tc-fy-not" role="status">
      <Rozet ton="uyari">Siparişi aşıyor</Rozet>{' '}
      {kalan > 0 ? `Fatura ${kurusluMetin(toplam, d.pb)}, siparişin faturalanacak kalanı ${kurusluMetin(kalan, d.pb)}.` : 'Bu siparişin tamamı daha önce faturalandı.'}
      {kdvDahilYazilmis && ' Yazdığınız tutar KDV dahilse kutuyu işaretleyin.'}
    </p>
  );
}

// Sipariş seçilince para birimi ona uyar; kişi sonradan değiştirirse ya da para birimi Logo'dan geldiyse fark söylenir, kayıt engellenmez.
function ParaBirimiFarki({ d, firmaId }: { d: AkisDegerleri; firmaId: number | null }) {
  const pb = useSatisSiparisleri(firmaId).data?.siparisler.find((x) => String(x.id) === d.siparis)?.faturaKalani?.paraBirimi;
  if (pb === undefined || pb === d.pb) return null;
  return <p data-tam="" className="tc-fy-not" role="status"><Rozet ton="uyari">Para birimi farklı</Rozet> Sipariş {pb}, fatura {d.pb}. Alacak {d.pb} olarak yazılır.</p>;
}

const SIPARIS_DURUMU: Record<string, string> = { onayli: 'Onaylı', kapandi: 'Kapandı' };
const SEVK_DURUMU: Record<string, string> = { havuzda: 'Bekliyor', planlandi: 'Planlandı', yolda: 'Yolda', tamamlandi: 'Teslim edildi' };
// 4720: firmanın depodan aldığı ürünün işi yoktur; faturası kalemine bağlanır.
// 4935: aynı irsaliyeyle giden iki sevk, miktarı ve kalemiyle ayırt edilir; dar ekranda satırın sonu kesilir, ikisi başta yazar.
const sevkKalemi = (s: { adet: string | null; malzemeAd: string | null; birim: string | null; iadeYerine?: number | undefined }) => [
  s.adet === null ? null : `${Number(s.adet).toLocaleString('tr-TR', { maximumFractionDigits: 4 })} ${s.birim ?? 'adet'}`, s.malzemeAd,
  s.iadeYerine === undefined ? null : s.iadeYerine === Number(s.adet) ? 'iade yerine' : `${s.iadeYerine.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} ${s.birim ?? 'adet'} iade yerine`,
].filter(Boolean).map((x) => ` · ${x}`).join('');

// 260 a ve 302 a: satış faturası firmanın siparişine ve o siparişin sevkine bağlanabilir; faturalı sevk seçilemez (FNS-68).
function SiparisAlanlari({ d, dg, V, firmaId }: Pick<GovdeOzellikleri, 'd' | 'dg' | 'V'> & { firmaId: number | null }) {
  const siparisler = useSatisSiparisleri(firmaId);
  const siparisId = d.siparis ? Number(d.siparis) : null;
  const sevkler = useQuery({ queryKey: ['finans', 'yeni', 'satis-sevkleri', siparisId], queryFn: () => satisSevkleriOku(siparisId!), enabled: siparisId !== null });
  const sevkFaturasi = (s: { id: number | null; kalemId: number | null }) =>
    V.belgeler.find((b) => b.tur === 'fatura' && b.durum !== 'iptal' && (s.id === null ? b.sevkKalemiId === s.kalemId : b.sevkiyatIsiId === s.id)) ?? null;
  const siparisSec = (id: string) => {
    const pb = siparisler.data?.siparisler.find((s) => String(s.id) === id)?.faturaKalani?.paraBirimi;
    dg({ siparis: id, sevk: '', ...(pb === undefined || pb === d.pb || d.logo !== undefined ? {} : paraBirimiYamasi(V, pb)) });
  };
  return (
    <>
      <div><Secim etiket="Sipariş (isteğe bağlı)" value={d.siparis} bosSecenek="Siparişsiz" onChange={(e) => siparisSec(e.target.value)}
        secenekler={(siparisler.data?.siparisler ?? []).map((s) => ({
          deger: String(s.id), baslik: `${s.no} · ${SIPARIS_DURUMU[s.durum] ?? s.durum} · ${kisaTarih(s.siparisTarihi)}${s.musteriSiparisNo ? ' · ' + s.musteriSiparisNo : ''}`,
        }))} /></div>
      <div className="tc-alan">
        <label className="tc-alan-etiket" htmlFor="tc-fy-sevk">Sevk (isteğe bağlı)</label>
        <select id="tc-fy-sevk" className="tc-alan-kutu" value={d.sevk} disabled={siparisId === null} onChange={(e) => dg({ sevk: e.target.value })}>
          <option value="">Sevksiz</option>
          {(sevkler.data?.sevkler ?? []).map((s) => {
            const fat = sevkFaturasi(s);
            const deger = s.id === null ? firmaSevkiDegeri(s.kalemId!) : String(s.id);
            return (
              <option key={deger} value={deger} disabled={fat !== null}>
                {`${kisaTarih(s.tarih)}${s.belgeNo ? ' · ' + s.belgeNo : ''}${sevkKalemi(s)} · ${s.id === null ? (s.bizimArac === true ? 'Bizim araç' : 'Firma aldı') : SEVK_DURUMU[s.durum] ?? s.durum}${fat ? ' · Faturalandı' + (fat.belgeNo ? ` (${fat.belgeNo})` : '') : ''}`}
              </option>
            );
          })}
        </select>
      </div>
    </>
  );
}
