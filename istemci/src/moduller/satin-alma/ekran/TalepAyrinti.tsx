import { useState } from 'react';
import { AsamaSeridi, AyrintiliRozet, BilgiListesi, type BilgiSatiri, DurumKutusu, Dugme, OnayPenceresi, OzetSeridi, Pencere, Rozet, SayfaBasligi, SayiKarti, Sekmeler, Simge, type MenuOgesi, type RozetTonu, type Sekme } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { durumEtiketi, siparisListesi, type OrderInfo, type SiparisSatiri } from '../merkez/calc.ts';
import { PRIO } from '../merkez/constants.ts';
import { S, V, backend } from '../merkez/store.ts';
import { ayirmaNedeni } from '../merkez/birlestirme.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { AYRINTI, eylemCalistir, go, toast } from '../merkez/ui.ts';
import { dayDiff, fiyatKilitli, fmtDate, money, todayStr } from '../merkez/util.ts';
import { grupMetni } from '../merkez/guncelleme-grubu.ts';
import {
  TUTAR_ETIKETI, basliktakiTutar, bekletmePenceresiSiparisleri, gecikmisMi, logoBekletilebilir, logoDurumu, nextStep, render, siparisSayfasiVerisi, talepIslemleri,
  type LogoDurumu, type NextBtn,
} from '../merkez/views.ts';
import { siparisSekmesi, type SiparisSekmesi } from '../merkez/siparis-sayfasi.ts';
import { siparisDuzenleAc } from '../merkez/siparis-penceresi.ts';
import { belgeEpostasiVar, belgePenceresiVar } from '../merkez/belge-epostasi-kopru.ts';
import { gelisGunu } from '../merkez/kimlik.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { TalepCizimleri } from '../talep/Cizimler.tsx';
import { KimlikSeridi, durumTonu } from './KimlikSeridi.tsx';
import { tedarikciEkle, teklifleriGir } from './TeklifToplama.tsx';

// Talep ayrıntısı (4467 D4b): sade sayfa. Başlıkta talep adı, tek satır kısa bilgi, sıradaki işin tek ana düğmesi ve işlemler menüsü;
// kalemler ve geçmiş merkezin gövdesindedir (#main, views.ts talepGovdesi). Düğmeler merkezin işlemlerini adıyla çağırır.

const ISLEM_SIMGESI: Record<string, SimgeAdi> = {
  'req-edit': 'edit', rfq: 'tag', 'approval-form': 'file', 'req-uncancel': 'rotate', 'req-cancel': 'x', 'req-delete': 'trash',
};
const DONUS: Record<string, string> = { dash: "Bugün'e dön", requests: 'Taleplere dön', orders: 'Siparişlere dön' };

const dugmeVerisi = (b: NextBtn): Record<string, string> => (b[3] ? { tab: b[3] } : {});
// 4438 b: teklif isteme ve toplu giriş teklif tablosunun (4442) pencereleridir; bölüm kapalıysa önce açılır, tablo çizilince pencere açılır.
const TABLO_ACICI: Record<string, () => boolean> = { rfq: tedarikciEkle, bulk: teklifleriGir };
// 4467 D4b: adım düğmesi adımın sayfasına gider (go yönlendirir). Teklif tablosunun penceresi (tedarikçi ekle, toplu giriş) teklif
// toplama sayfasındadır: istek bırakılır, sayfa açılınca pencere açılır.
function calistir(b: NextBtn) {
  const id = V.id;
  if (!id) return;
  if (b[0] === 'tab') { go('request', id, b[3] ?? null); return; }
  const ac = TABLO_ACICI[b[0]];
  if (ac) { if (!ac()) go('request', id, 'rfq'); return; }
  eylemCalistir(b[0], dugmeVerisi(b));
}

const gunMetni = (d: number, ileri: string, geri: string): string => (d === 0 ? 'bugün' : d > 0 ? `${String(d)} ${ileri}` : `${String(-d)} ${geri}`);
// 2414 a: birleşik talepte kaynaklar ve "Ayır"; kaynak talepte birleşik talebe işaret. Ayırma teklif ve karar yokken sunucuda da açıktır.
function BirlesikSerit({ r, yazar }: { r: PurchaseRequest; yazar: boolean }) {
  const [onayAcik, onayYaz] = useState(false);
  const [sunuluyor, sunuluyorYaz] = useState(false);
  const kaynaklar = r.kaynaklar ?? [];
  if (kaynaklar.length === 0) {
    return r.birlesme ? <p className="sa-ekran-adim-ozet" role="status">Bu talep {r.birlesme.no} talebine birleştirildi; değişiklik birleşik talepte yapılır.</p> : null;
  }
  const neden = ayirmaNedeni(r);
  const ayir = () => {
    sunuluyorYaz(true);
    void backend.talepAyir(r.id).then((tamam) => {
      sunuluyorYaz(false);
      onayYaz(false);
      if (tamam) toast(`${r.no} ayrıldı; kaynak talepler kalemleriyle geri döndü.`);
    });
  };
  return (
    <div className="sa-ekran-birlesik" role="region" aria-label="Birleşik talep">
      <Simge ad="layers" />
      <span className="sa-ekran-govde">
        <b>Birleşik talep {r.no} <Rozet ton={durumTonu(r, todayStr())}>{durumEtiketi(r)}</Rozet></b>
        <small>Kaynak talepler: {kaynaklar.map((k) => k.no).join(', ')}</small>
        {neden !== null && yazar && <small id="sa-ayir-neden">{neden}</small>}
      </span>
      {yazar && (
        <Dugme simge="rotate" disabled={neden !== null} {...(neden !== null ? { title: neden, 'aria-describedby': 'sa-ayir-neden' } : {})} onClick={() => { onayYaz(true); }}>Ayır</Dugme>
      )}
      <OnayPenceresi acik={onayAcik} baslik={`${r.no} ayrılsın mı`} onayMetni="Ayır" tehlikeli yukleniyor={sunuluyor} onayla={ayir} vazgec={() => { onayYaz(false); }}>
        <p>Bütün kaynak talepler ({kaynaklar.map((k) => k.no).join(', ')}) kalemleriyle geri döner; {r.no} iptal edilir.</p>
      </OnayPenceresi>
    </div>
  );
}

// 4438 b: başlığın altında tek satır: no, durum, (varsa) uyarı, talep ve istenen termin, talep eden, teklif ve tutar.
function KisaBilgi({ r, n }: { r: PurchaseRequest; n: ReturnType<typeof nextStep> }) {
  const bugun = todayStr();
  const gelis = gelisGunu(r);
  const acik = ['draft', 'rfq', 'eval', 'approval'].includes(r.status);
  const tutar = basliktakiTutar(r);
  const nq = (r.quotes ?? []).length, nr = (r.rfqs ?? []).length;
  const parca = [
    gelis ? { k: 'tarih', d: <span title={gunMetni(dayDiff(gelis, bugun), 'gün önce', 'gün sonra')}>Talep {fmtDate(gelis)}</span> } : null,
    r.needDate ? { k: 'termin', d: <span className={gecikmisMi(r, bugun) ? 'sa-tek-gec' : undefined}>Termin {fmtDate(r.needDate)}{acik ? ` (${gunMetni(dayDiff(bugun, r.needDate), 'gün var', 'gün geçti')})` : ''}</span> } : null,
    r.requester || r.department ? { k: 'kim', d: <span>{r.requester || r.department}</span> } : null,
    r.uretimEmriNo ? { k: 'ue', d: <span>Üretim emri {r.uretimEmriNo}</span> } : null,
    nr || nq ? { k: 'teklif', d: <span>{`${String(nq)} teklif${nr ? ` / ${String(nr)} istendi` : ''}`}</span> } : null,
    tutar ? { k: 'tutar', d: <span>{`${TUTAR_ETIKETI[tutar.tur]} ${money(tutar.tl, 'TRY', 0)}`}</span> } : null,
    grupMetni(r) ? { k: 'grup', d: <span>{grupMetni(r)}</span> } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);
  return (
    <span className="sa-tek-bilgi">
      <span className="sa-tek-no">{r.no}</span>
      <Rozet ton={durumTonu(r, bugun)}>{durumEtiketi(r)}</Rozet>
      {r.priority === 'urgent' && <Rozet ton="hata">{PRIO.urgent}</Rozet>}
      {(n.cls === 'bad' || n.cls === 'warn') && <Rozet ton={n.cls === 'bad' ? 'hata' : 'uyari'} gorunum="cizgi">{n.t}</Rozet>}
      {parca.map((p) => <span key={p.k} className="sa-tek-bilgi-oge">{p.d}</span>)}
    </span>
  );
}
export function TalepAyrinti() {
  // 3442-2: yazan çizim ekler (Diğer > Çizimler). Kanca erken dönüşten önce.
  const yazar = (useOturum().data?.islemler ?? []).includes('satin-alma.yaz');
  const r = V.id ? S.requests[V.id] : undefined;
  const [cizimAcik, cizimYaz] = useState(false);
  const donus = DONUS[AYRINTI.donus] ?? 'Taleplere dön';
  if (!r) return <div className="sa-ekran"><Dugme tur="ikincil" simge="chev-left" onClick={() => { go(AYRINTI.donus); }} data-sa-geri="">{donus}</Dugme><DurumKutusu durum="bos" mesaj="Talep bulunamadı; silinmiş olabilir." /></div>;

  const sp = V.siparis ? siparisListesi(todayStr()).find((x) => x.anahtar === `${r.id}:${V.siparis ?? ''}`) : undefined;
  if (sp) return <SiparisSayfasi r={r} s={sp} donus={donus} cizimAcik={cizimAcik} cizimYaz={cizimYaz} yazar={yazar} />;

  const n = nextStep(r);
  // 4467 D4b: sade talep sayfası; başlıkta tek satır kısa bilgi, sıradaki işin ana düğmesi ve işlemler menüsü, gövdede kalemler ve
  // geçmiş. Adım düğmeleri adımın sayfasına gider (teklif toplama, sipariş penceresi, sipariş sayfası). Kalemlere götüren düğme
  // çizilmez (kalemler sayfada).
  // Yazma yetkisi olmayan (yalnız satin-alma.oku) yalnız gezinir: adımın sayfasına götüren düğmeler ve Onay formunu göster kalır.
  const dugmeler = n.b.filter((b) => !(b[0] === 'tab' && b[3] === 'items') && (yazar || b[0] === 'tab'));
  const ana = dugmeler.find((b) => b[2]) ?? null;
  const diger = dugmeler.filter((b) => b !== ana);
  const teklifte = (r.rfqs ?? []).length > 0 || (r.quotes ?? []).length > 0;
  const islem = ([act, baslik, tehlike]: [string, string, true?]): MenuOgesi => ({
    anahtar: act, baslik, simge: ISLEM_SIMGESI[act] ?? 'more', sec: () => { if (act in TABLO_ACICI) calistir([act, baslik, 0]); else eylemCalistir(act); },
    ...(tehlike ? { ton: 'tehlike' as const } : {}),
  });
  const islemler = talepIslemleri(r).filter((x) => yazar || x[0] === 'approval-form');
  // Sıra (Arayüz D4 a): Talebi düzenle, Teklif iste, Onay formu, Çizimler; sonra adım düğmeleri; en sonda İptal et ve Sil.
  const eylemler: MenuOgesi[] = [
    ...islemler.filter((x) => !x[2]).map(islem),
    { anahtar: 'cizim', baslik: 'Çizimler', simge: 'file', sec: () => { cizimYaz(true); } },
    // Teklif, karar ve onay teklif toplama sayfasındadır; yönlendirmeden bağımsız elle gidiş (Arayüz D4b koşul 1).
    ...(teklifte && r.status !== 'cancelled' ? [{ anahtar: 'teklifler', baslik: 'Teklifleri aç', simge: 'tag' as const, sec: () => { go('request', r.id, 'quotes'); } }] : []),
    ...diger.map((b): MenuOgesi => ({ anahtar: `n-${b[0]}-${b[3] ?? ''}`, baslik: b[1], simge: 'next', sec: () => { calistir(b); } })),
    ...islemler.filter((x) => x[2]).map(islem),
  ];
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-talep-ayrinti sa-ekran-tek-sayfa">
      <KimlikSeridi r={r} adim="Kalemler" baslik=".sa-ekran-ayrinti .tc-sbaslik" />
      <SayfaBasligi
        baslik={r.title}
        geri={{ etiket: donus, yap: () => { if (AYRINTI.geri) AYRINTI.geri(); else go(AYRINTI.donus); } }}
        alt={<KisaBilgi r={r} n={n} />}
        eylemler={eylemler}
        {...(ana ? { birincil: { etiket: ana[1], yap: () => { calistir(ana); } } } : {})}
      />
      <BirlesikSerit r={r} yazar={yazar} />
      <Pencere acik={cizimAcik} kapat={() => { cizimYaz(false); }} baslik={`${r.no} çizimleri`} tur="yan">
        <TalepCizimleri talepId={r.id} yazabilir={yazar && r.status !== 'cancelled'} gorunum="satin-alma" />
      </Pencere>
    </div>
  );
}

/** 4453: Siparişler listesinden açılan tek siparişin sayfası, talep sayfası (talep/TalepSayfasi.tsx) düzeninde: başlıkta sipariş no ve
 *  tedarikçi, durum rozeti; iki sütun bilgi, aşama şeridi (Sipariş, Teslim, Kalite, Fatura) ve sekmeler. Seçili sekmenin gövdesi
 *  merkezdedir (siparis-sayfasi.ts); işlemler merkezin işlemlerini adıyla çağırır. */
const SIPARIS_ASAMALARI = ['Sipariş', 'Teslim', 'Kalite', 'Fatura'] as const;
const SEKME_SIMGESI: Record<SiparisSekmesi, SimgeAdi> = { kalemler: 'list', malkabul: 'box', kalite: 'clipboard-check', fatura: 'lira', hareketler: 'clock' };
const LOGO_TONU: Record<LogoDurumu['ton'], RozetTonu> = { good: 'tamam', info: 'bilgi', warn: 'uyari', bad: 'hata', mute: 'pasif' };
function siparisIslemleri(r: PurchaseRequest, o: OrderInfo): MenuOgesi[] {
  const calistir = (act: string) => () => { eylemCalistir(act); };
  const serbest = bekletmePenceresiSiparisleri([o], 'serbest').length > 0;
  return [
    ...(r.award?.logo?.logodanAlindi ? [] : [
      { anahtar: 'kapat', baslik: 'Kalanı kapat', simge: 'x' as const, sec: calistir('order-close') },
      ...(logoBekletilebilir(o.logo) && !serbest ? [{ anahtar: 'beklet', baslik: "Logo'da beklet", simge: 'pause' as const, sec: calistir('order-logo-hold') }] : []),
      ...(serbest ? [{ anahtar: 'serbest', baslik: "Logo'da serbest bırak", simge: 'play' as const, sec: calistir('order-logo-release') }] : []),
    ]),
    { anahtar: 'faturalar', baslik: 'Faturalar', simge: 'file', sec: calistir('order-invoices') },
    { anahtar: 'sertifikalar', baslik: 'Sertifikalar', simge: 'check', sec: calistir('order-certs') },
  ];
}

const kalanGun = (g: number): string => (g <= 0 ? 'Bugün' : g === 1 ? 'Yarın' : `${String(g)} gün kaldı`);
const teslimYeri = (r: PurchaseRequest, qid: string): string | null => (r.award?.mode === 'split' ? r.award.orders?.[qid]?.teslimYeri : r.award?.teslimYeri) || null;

function SiparisSayfasi({ r, s, donus, cizimAcik, cizimYaz, yazar }: { r: PurchaseRequest; s: SiparisSatiri; donus: string; cizimAcik: boolean; cizimYaz: (v: boolean) => void; yazar: boolean }) {
  const qid = s.anahtar.slice(r.id.length + 1);
  const d = siparisSayfasiVerisi(r, qid);
  const durum = s.teslim ? <Rozet ton="tamam">Geldi</Rozet> : s.teslimVar ? <Rozet ton="bilgi">Kısmi geldi</Rozet> : <Rozet ton="pasif">Bekleniyor</Rozet>;
  const logo = logoDurumu(s.logo);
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
        alt={<span className="sa-tek-bilgi"><span className="sa-sp-tedarikci">{s.tedarikci}</span>{durum}{s.gecikme !== null && <Rozet ton="hata" gorunum="cizgi">{`${String(s.gecikme)} gün gecikti`}</Rozet>}{duzenle && bekleyenDegisiklik && <span className="sa-tek-bilgi-oge" data-sa-sd-bekleyen>Önce bekleyen değişiklik sonuçlansın.</span>}</span>}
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
        <SayiKarti baslik="Teslim" simge="truck" metin={`${String(s.gelenKalem)}/${String(s.kalem)} kalem`} altMetin={s.teslim ? `Tamamlandı ${fmtDate(s.teslim)}` : s.teslimVar ? 'Kısmi teslim var' : 'Teslim yok'} />
        <SayiKarti baslik="Beklenen teslim" simge="calendar" {...(s.termin ? { metin: fmtDate(s.termin) } : { sayi: null })} altMetin={s.teslim ? 'Teslim edildi' : s.gecikme !== null ? `${String(s.gecikme)} gün gecikti` : s.termin ? kalanGun(dayDiff(todayStr(), s.termin)) : 'Termin yok'} {...(s.gecikme !== null && !s.teslim ? { ton: 'hata' as const, sayi: s.gecikme } : {})} />
        {fiyatGorur && <SayiKarti baslik="Tutar" simge="lira" {...(s.tutar === null ? { sayi: null } : { metin: money(s.tutar, 'TRY', 0) })} altMetin="KDV hariç" />}
        <SayiKarti baslik="Ödeme" simge="clock" {...(d ? { metin: d.o.q.payDays ? `${String(d.o.q.payDays)} gün` : 'Peşin', altMetin: `${d.o.q.payDays ? 'Vade' : 'Teslimde'}, ${d.o.q.advancePct ? `%${String(d.o.q.advancePct)} avans` : 'avanssız'}` } : { sayi: null })} />
      </OzetSeridi>
      <div className="sa-ts-bilgi">
        <BilgiListesi satirlar={[
          ['Talep', <button key="r" type="button" className="sa-sp-talep mono" onClick={() => { go('request', r.id, 'items'); }}>{r.no}</button>],
          // 4615: siparişin projesi talebinin projesidir (emirli talepte emrin projesi); projesizde satır çizilmez.
          ...(r.proje ? [[r.uretimEmriNo ? 'Proje (emirden)' : 'Proje', <span key="pj" title={r.proje.ad}>{`${r.proje.kod} · ${r.proje.ad}`}</span>] as BilgiSatiri] : []),
          ['Sipariş tarihi', s.siparisTarihi ? fmtDate(s.siparisTarihi) : null],
          ['Dış sipariş no', s.poNo ? <span key="p" className="mono">{s.poNo}</span> : null],
        ]} />
        <BilgiListesi satirlar={[
          ['Teslim yeri', d ? teslimYeri(r, d.o.qid) : null],
          ['Logo', logo ? <AyrintiliRozet key="l" ton={LOGO_TONU[logo.ton]} metin={logo.metin} baslik="Logo durumu" {...(logo.ton === 'bad' ? { simge: 'alert' as const } : {})} {...(logo.baslik ? { ayrinti: logo.baslik } : {})} /> : null],
        ]} />
      </div>
      {d && <AsamaSeridi etiket={`${s.orderNo || 'Sipariş'} aşamaları`} asamalar={SIPARIS_ASAMALARI} sira={d.sira} bilgi={d.bilgi} />}
      {sekmeler.length > 0 && <Sekmeler etiket={`${s.orderNo || 'Sipariş'} bölümleri`} sekmeler={sekmeler} secili={sekme} sec={(k) => { V.siparisSekme = k; render(); }} />}
      <Pencere acik={cizimAcik} kapat={() => { cizimYaz(false); }} baslik={`${r.no} çizimleri`} tur="yan">
        <TalepCizimleri talepId={r.id} yazabilir={yazar && r.status !== 'cancelled'} gorunum="satin-alma" />
      </Pencere>
    </div>
  );
}
