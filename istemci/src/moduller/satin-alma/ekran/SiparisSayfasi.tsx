import { useState } from 'react';
import { vadeAraligi } from '#paylasilan/teklif-kosulu.ts';
import type { SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
import { AsamaSeridi, AyrintiliRozet, BilgiListesi, type BilgiSatiri, Dugme, LogodanIsareti, OzetSeridi, Pencere, Rozet, SayfaBasligi, SayiKarti, Sekmeler, type MenuOgesi, type RozetTonu, type Sekme } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { kalemVadeleri } from '../merkez/calc.ts';
import type { OrderInfo, SiparisSatiri } from '../merkez/calc.ts';
import { V } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { AYRINTI, eylemCalistir, go } from '../merkez/ui.ts';
import { dayDiff, fiyatKilitli, fmtDate, money, todayStr } from '../merkez/util.ts';
import { bekletmePenceresiSiparisleri, logoBekletilebilir, logoDurumu, render, siparisSayfasiVerisi, type LogoDurumu } from '../merkez/views.ts';
import { SiparisinLogoEksikleri, useSiparisinLogoEksigi } from '../../logo/disari.ts';
import { useLogoDegisinceYenile } from './logo-satiri.tsx';
import { kapanisYazisi } from '#paylasilan/siparis-kapanisi.ts';
import { KapanisRozeti } from './KapanisRozeti.tsx';
import { siparisKapaliMi } from './Siparisler.tsx';
import { siparisSekmesi, type SiparisSekmesi } from '../merkez/siparis-sayfasi.ts';
import { onaysizDurumAdi, onaysizYazan } from '../merkez/onaysiz-tedarikci.ts';
import { degisiklikTaslagiKur } from '../merkez/siparis-degistir.ts';
import { siparisDuzenleAc } from '../merkez/siparis-penceresi.ts';
import { belgeEpostasiVar, belgePenceresiVar } from '../merkez/belge-epostasi-kopru.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { IadeBekliyor, KalemFazlasi, SiparisFazlasi } from './SiparisFazlasi.tsx';
import { EmirIptaliBandi } from '../talep/EmirIptali.tsx';
import { TalepCizimleri } from '../talep/Cizimler.tsx';
import { SIPARIS_SEBEBI_ADI } from '../talep/TalepListesi.tsx';
import { gidisFazlasiMetni } from '#paylasilan/fazla-miktari.ts';
import { fasonAdimMetni } from '../merkez/fason-sekmesi.ts';

export const donusEtiketi = (): string => (AYRINTI.donus === 'orders' ? 'Siparişlere dön' : 'Taleplere dön');

/** 4453: Siparişler listesinden açılan tek siparişin sayfası, talep sayfası (talep/TalepSayfasi.tsx) düzeninde: başlıkta sipariş no ve
 *  tedarikçi, durum rozeti; iki sütun bilgi, aşama şeridi (Sipariş, Teslim, Kalite, Fatura) ve sekmeler. Seçili sekmenin gövdesi
 *  merkezdedir (siparis-sayfasi.ts); işlemler merkezin işlemlerini adıyla çağırır. */
const SIPARIS_ASAMALARI = ['Sipariş', 'Teslim', 'Kalite', 'Fatura'] as const;
const SEKME_SIMGESI: Record<SiparisSekmesi, SimgeAdi> = { kalemler: 'list', fason: 'building', malkabul: 'box', kalite: 'clipboard-check', fatura: 'lira', hareketler: 'clock' };
// 4708: sebebin yanında bağlı olduğu iş: fasonda adım, üretim emrinde emir numarası.
function sebepMetni(sebep: NonNullable<SiparisSatiri['sebep']>, r: PurchaseRequest, fason: SiparisFasonu | null): string {
  const adimlar = fason?.adimlar ?? [];
  const bag = sebep === 'fason' && adimlar[0] ? `${fasonAdimMetni(adimlar[0])}${adimlar.length > 1 ? ` +${String(adimlar.length - 1)}` : ''}` : sebep === 'emir' ? r.uretimEmriNo : null;
  return [SIPARIS_SEBEBI_ADI[sebep], bag].filter(Boolean).join(' · ');
}
const LOGO_TONU: Record<LogoDurumu['ton'], RozetTonu> = { good: 'tamam', info: 'bilgi', warn: 'uyari', bad: 'hata', mute: 'pasif' };
function siparisIslemleri(r: PurchaseRequest, o: OrderInfo): MenuOgesi[] {
  const calistir = (act: string, veri?: Record<string, string>) => () => { eylemCalistir(act, veri); };
  const serbest = bekletmePenceresiSiparisleri([o], 'serbest').length > 0;
  return [
    ...(r.award?.logo?.logodanAlindi ? [] : [
      { anahtar: 'kapat', baslik: 'Kalanı kapat', simge: 'x' as const, sec: calistir('order-close', { qid: o.qid }) },
      ...(logoBekletilebilir(o.logo) && !serbest ? [{ anahtar: 'beklet', baslik: "Logo'da beklet", simge: 'pause' as const, sec: calistir('order-logo-hold') }] : []),
      ...(serbest ? [{ anahtar: 'serbest', baslik: "Logo'da serbest bırak", simge: 'play' as const, sec: calistir('order-logo-release') }] : []),
    ]),
    { anahtar: 'faturalar', baslik: 'Faturalar', simge: 'file', sec: calistir('order-invoices') },
    { anahtar: 'sertifikalar', baslik: 'Sertifikalar', simge: 'check', sec: calistir('order-certs') },
  ];
}

const kalanGun = (g: number): string => (g <= 0 ? 'Bugün' : g === 1 ? 'Yarın' : `${String(g)} gün kaldı`);
const siparisBasligi = (r: PurchaseRequest, qid: string) => (r.award?.mode === 'split' ? r.award.orders?.[qid] : r.award);
const teslimYeri = (r: PurchaseRequest, qid: string): string | null => siparisBasligi(r, qid)?.teslimYeri || null;

// Bant yalnız bu siparişte gerçekten yapılabilen işi önerir: "Kalanı kapat" bütün kalanı kapatır ve yalnız Logo'daki siparişte vardır; Logo'da
// irsaliyeli siparişin satırı kilitlidir; siparişin bütün satırları iptal edilemez, sipariş talebiyle birlikte kalkar.
function iptalOnerisi(r: PurchaseRequest, qid: string, s: SiparisSatiri, yazar: boolean): string {
  if (!yazar) return 'Malzeme gerekmiyorsa satın almaya haber verin.';
  if (s.logo?.logodanAlindi) return "Malzeme gerekmiyorsa siparişi Logo'da değiştirin.";
  if (s.logo?.kayitNo && s.emirIptali?.baskaBekleyen === false) return 'Malzeme gerekmiyorsa kalanı kapatın.';
  const t = degisiklikTaslagiKur(r, qid);
  if (t !== null && !t.irsaliyeli) {
    const bosalir = s.emirIptali?.baskaBekleyen === false && t.satirlar.every((x) => x.received <= 0 && !x.iade);
    if (!bosalir) return 'Malzeme gerekmiyorsa siparişi düzenleyip miktarı düşürün ya da satırı iptal edin.';
    if (r.award?.mode !== 'split') return 'Malzeme gerekmiyorsa talebi iptal edin; sipariş de kalkar.';
  }
  return 'Malzeme gerekmiyorsa tedarikçiyle görüşün.';
}

export function SiparisSayfasi({ r, s }: { r: PurchaseRequest; s: SiparisSatiri }) {
  // 3442-2: yazan çizim ekler.
  const yazar = (useOturum().data?.islemler ?? []).includes('satin-alma.yaz');
  const [cizimAcik, cizimYaz] = useState(false);
  const donus = donusEtiketi();
  const qid = s.anahtar.slice(r.id.length + 1);
  const d = siparisSayfasiVerisi(r, qid);
  const vade = d ? vadeAraligi(kalemVadeleri(d.o.q, d.o.items.map((it) => it.id))) : '';
  const durum = s.kapanis ? <KapanisRozeti {...s.kapanis} /> : s.teslim ? <Rozet ton="tamam">Geldi</Rozet> : s.teslimVar ? <Rozet ton="bilgi">Kısmi geldi</Rozet> : <Rozet ton="pasif">Bekleniyor</Rozet>;
  // Kaynak başlıkta işaretlidir; alttaki satır yalnız Logo kayıt numarasını yazar.
  const logo = s.logo?.logodanAlindi ? { ...logoDurumu(s.logo)!, metin: s.logo.kayitNo ?? '—' } : logoDurumu(s.logo);
  // 4763: Logo'dan eksik gelen siparişin Logo'da kalan satırları; tamamlanan satır siparişe girince sayfa tazelenir.
  const logodanSiparisId = s.logo?.logodanAlindi ? s.siparisId : null;
  const logodaKalan = useSiparisinLogoEksigi('satin-alma-siparisi', logodanSiparisId ?? 0).data;
  useLogoDegisinceYenile(logodaKalan === undefined ? undefined : JSON.stringify(logodaKalan.eksik?.ozet ?? null));
  const fiyatGorur = !fiyatKilitli();
  const belge = fiyatGorur && Number(s.supplierId) > 0;
  const eylemler: MenuOgesi[] = [
    { anahtar: 'talep', baslik: `Talebi aç (${r.no})`, simge: 'list', sec: () => { go('request', r.id, 'items'); } },
    { anahtar: 'cizim', baslik: 'Çizimler', simge: 'file', sec: () => { cizimYaz(true); } },
    // 4467: düzenleme paneli kalktı; paneldeki öteki sipariş işlemleri (4435 sırası) bu menüde. Siparişi değiştir düzenle penceresine katıldı.
    ...(d && yazar ? siparisIslemleri(r, d.o) : []),
  ];
  const sekme = siparisSekmesi(V.siparisSekme);
  const sekmeler: Sekme<SiparisSekmesi>[] = (d?.bolumler ?? []).map((b) => ({ anahtar: b.anahtar, baslik: b.baslik, simge: SEKME_SIMGESI[b.anahtar], ...(b.sayi ? { sayi: b.sayi } : {}) }));
  // Okuyucuda (satin-alma.yaz yok) düzenleme düğmesi çizilmez; sunucu da yazmayı reddeder.
  // 4467: düzenleme sayfanın altında panel değil, sipariş formu düzeninde üstte penceredir.
  // 3574-2a R4 (eski sayfadan, 4467 D4b): onayda bekleyen değişiklik varken yeni değişiklik açılmaz; neden başlıkta okunur.
  const bekleyenDegisiklik = r.siparisOnerisi?.tur === 'siparis-degistir';
  const duzenle = d && yazar ? { etiket: 'Siparişi düzenle', simge: 'edit' as const, yap: () => { if (!bekleyenDegisiklik) siparisDuzenleAc(r.id, qid); }, ...(bekleyenDegisiklik ? { pasif: true } : {}) } : null;
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-talep-ayrinti sa-ekran-siparis">
      <SayfaBasligi
        baslik={s.orderNo || 'Sipariş'}
        geri={{ etiket: donus, yap: () => { if (AYRINTI.geri) AYRINTI.geri(); else go(AYRINTI.donus); } }}
        alt={<span className="sa-tek-bilgi"><span className="sa-sp-tedarikci">{s.tedarikci}</span>{s.logo?.logodanAlindi === true && <LogodanIsareti />}{durum}<IadeBekliyor iadeler={s.iadeler} /><SiparisFazlasi fazlalar={s.fazlalar} />{(d?.fason?.adimlar ?? []).map((a) => a.gidisFazlasi && <Rozet key={a.isEmriId} ton={a.gidisFazlasi.onay === null ? 'uyari' : 'pasif'}>{gidisFazlasiMetni(a.gidisFazlasi)}</Rozet>)}{s.gecikme !== null && <Rozet ton="hata" gorunum="cizgi">{`${String(s.gecikme)} gün gecikti`}</Rozet>}{duzenle && bekleyenDegisiklik && <span className="sa-tek-bilgi-oge" data-sa-sd-bekleyen>Önce bekleyen değişiklik sonuçlansın.</span>}</span>}
        eylemler={eylemler}
        ek={belge && (belgePenceresiVar() || belgeEpostasiVar()) ? (
          // 4467: Sipariş Emri formu ve tedarikçiye onay e-postası (form PDF'i ekli) başlıkta görünür durur, menüde aranmaz.
          <span className="sa-sp-belge-dugmeleri">
            {belgePenceresiVar() && <Dugme simge="file" onClick={() => { eylemCalistir('si-belge', { anahtar: s.anahtar }); }}>Sipariş emri formu</Dugme>}
            {belgeEpostasiVar() && <Dugme simge="mail" onClick={() => { eylemCalistir('si-eposta', { anahtar: s.anahtar }); }}>Sipariş onay maili</Dugme>}
          </span>
        ) : null}
        {...(duzenle ? { birincil: duzenle } : {})}
      />
      <OzetSeridi etiket={`${s.orderNo || 'Sipariş'} özeti`}>
        <SayiKarti baslik="Teslim" simge="truck" metin={`${String(s.gelenKalem)}/${String(s.kalem)} kalem`} altMetin={s.kapanis ? kapanisYazisi(s.kapanis.tur, s.kapanis.gelen) : s.teslim ? `Tamamlandı ${fmtDate(s.teslim)}` : s.teslimVar ? 'Kısmi teslim var' : 'Teslim yok'} />
        <SayiKarti baslik="Beklenen teslim" simge="calendar" {...(s.termin ? { metin: fmtDate(s.termin) } : { sayi: null })} altMetin={s.kapanis ? 'Artık beklenmiyor' : s.teslim ? 'Teslim edildi' : s.gecikme !== null ? `${String(s.gecikme)} gün gecikti` : s.termin ? (s.iadeler.length > 0 && s.termin < todayStr() ? 'İade edilenin yenisi bekleniyor' : kalanGun(dayDiff(todayStr(), s.termin))) : 'Termin yok'} {...(s.gecikme !== null && !s.teslim ? { ton: 'hata' as const, sayi: s.gecikme } : {})} />
        {fiyatGorur && <SayiKarti baslik="Tutar" simge="lira" {...(s.tutar === null ? { sayi: null } : { metin: money(s.tutar, 'TRY', 0) })} altMetin="KDV hariç" />}
        <SayiKarti baslik="Ödeme" simge="clock" {...(d ? { metin: vade === 'peşin' ? 'Peşin' : vade, altMetin: `${vade === 'peşin' ? 'Teslimde' : 'Vade'}, ${d.o.q.advancePct ? `%${String(d.o.q.advancePct)} avans` : 'avanssız'}` } : { sayi: null })} />
      </OzetSeridi>
      {s.emirIptali !== null && !s.onaylandi && <EmirIptaliBandi emirler={s.emirIptali.emirler} siparisVerildi bekleyenler={s.emirIptali.bekleyenler} siparis={{ oneri: iptalOnerisi(r, qid, s, yazar) }} />}
      <div className="sa-ts-bilgi">
        <BilgiListesi satirlar={[
          ['Talep', <button key="r" type="button" className="sa-sp-talep mono" onClick={() => { go('request', r.id, 'items'); }}>{r.no}</button>],
          // 4615: siparişin projesi talebinin projesidir (emirli talepte emrin projesi); projesizde satır çizilmez.
          ...(r.proje ? [[r.uretimEmriNo ? 'Proje (emirden)' : 'Proje', <span key="pj" title={r.proje.ad}>{`${r.proje.kod} · ${r.proje.ad}`}</span>] as BilgiSatiri] : []),
          ['Sipariş sebebi', s.sebep ? sebepMetni(s.sebep, r, d?.fason ?? null) : null],
          ['Sipariş tarihi', s.siparisTarihi ? fmtDate(s.siparisTarihi) : null],
          ...(s.fazlalar.length > 1 ? [['Fazla gelen kalemler', <span key="fz" className="sa-sp-fazlalar">{s.fazlalar.map((f) => <span key={f.satirId}>{f.item} <KalemFazlasi f={f} /></span>)}</span>] as BilgiSatiri] : []),
          ['Dış sipariş no', s.poNo ? <span key="p" className="mono">{s.poNo}</span> : null],
        ]} />
        <BilgiListesi satirlar={[
          ['Teslim yeri', d ? teslimYeri(r, d.o.qid) : null],
          ...(d && siparisBasligi(r, d.o.qid)?.tedarikciAdresi ? [['Belgedeki tedarikçi adresi', siparisBasligi(r, d.o.qid)!.tedarikciAdresi!] as BilgiSatiri] : []),
          // 4921 (4872 madde 17 a): denetimde gösterilen kayıt: o günkü durum, gerekçe, yazan ve zaman. Onaylı tedarikçide satır çizilmez.
          ...(s.onaysizTedarikci ? [['Onaylı olmayan tedarikçi', (
            <span key="ot" className="sa-sp-onaysiz">
              <Rozet ton="uyari">{onaysizDurumAdi(s.onaysizTedarikci)}</Rozet>
              {s.onaysizTedarikci.gerekce && <span>{s.onaysizTedarikci.gerekce}</span>}
              <small>{onaysizYazan(s.onaysizTedarikci)}</small>
            </span>
          )] as BilgiSatiri] : []),
          ['Logo', logo ? <AyrintiliRozet key="l" ton={LOGO_TONU[logo.ton]} metin={logo.metin} baslik="Logo durumu" {...(logo.ton === 'bad' ? { simge: 'alert' as const } : {})} {...(logo.baslik ? { ayrinti: logo.baslik } : {})} /> : null],
        ]} />
      </div>
      {logodanSiparisId !== null && <SiparisinLogoEksikleri tur="satin-alma-siparisi" siparisId={logodanSiparisId} durum={siparisKapaliMi(s) ? 'kapali' : 'taslak'} onaylayabilir={false} />}
      {d && <AsamaSeridi etiket={`${s.orderNo || 'Sipariş'} aşamaları`} asamalar={SIPARIS_ASAMALARI} sira={d.sira} bilgi={d.bilgi} durdu={d.durdu} />}
      {sekmeler.length > 0 && <Sekmeler etiket={`${s.orderNo || 'Sipariş'} bölümleri`} sekmeler={sekmeler} secili={sekme} sec={(k) => { V.siparisSekme = k; render(); }} />}
      <Pencere acik={cizimAcik} kapat={() => { cizimYaz(false); }} baslik={`${r.no} çizimleri`} tur="yan">
        <TalepCizimleri talepId={r.id} yazabilir={yazar && r.status !== 'cancelled'} gorunum="satin-alma" />
      </Pencere>
    </div>
  );
}
