import { useState } from 'react';
import { AsamaSeridi, AyrintiliRozet, BilgiListesi, DurumKutusu, Dugme, OnayPenceresi, Pencere, Rozet, SayfaBasligi, Sekmeler, Simge, type MenuOgesi, type RozetTonu, type Sekme } from '../../../ortak/arayuz/index.ts';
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
  TUTAR_ETIKETI, basliktakiTutar, bekletmePenceresiSiparisleri, gecikmisMi, logoBekletilebilir, logoDurumu, nextStep, render, siparisSayfasiVerisi, talepBolumu, talepIslemleri, tekBolumAcik, tekBolumu,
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
import { TekSayfaTeklif } from './TekSayfaTeklif.tsx';

// Talep ayrıntısı (4438 b): adımsız tek sayfa. Başlıkta talep adı, tek satır kısa bilgi, sıradaki işin tek ana düğmesi ve işlemler menüsü
// (Geçmiş ve Çizimler de orada); bölümler merkezin gövdesindedir (#main, views.ts tekSayfaHTML). Düğmeler merkezin işlemlerini adıyla çağırır.
const BOLUM_ADI: Record<string, string> = {
  items: 'Kalemler', rfq: 'Teklif al', quotes: 'Teklifler', compare: 'Karar', approval: 'Onay', order: 'Sipariş', delivery: 'Teslim', log: 'Geçmiş',
};
const bolumAc = (k: string) => { V.tab = k; render(); };

const ISLEM_SIMGESI: Record<string, SimgeAdi> = {
  'req-edit': 'edit', rfq: 'tag', 'approval-form': 'file', 'req-uncancel': 'rotate', 'req-cancel': 'x', 'req-delete': 'trash',
};
const DONUS: Record<string, string> = { dash: "Bugün'e dön", requests: 'Taleplere dön', orders: 'Siparişlere dön' };

const dugmeVerisi = (b: NextBtn): Record<string, string> => (b[3] ? { tab: b[3] } : {});
// 4438 b: teklif isteme ve toplu giriş teklif tablosunun (4442) pencereleridir; bölüm kapalıysa önce açılır, tablo çizilince pencere açılır.
const TABLO_ACICI: Record<string, () => boolean> = { rfq: tedarikciEkle, bulk: teklifleriGir };
function calistir(b: NextBtn) {
  if (b[0] === 'tab') { V.tab = b[3] ?? null; render(); return; }
  const ac = TABLO_ACICI[b[0]];
  if (ac) { V.tab = 'rfq'; render(); setTimeout(() => { if (!ac()) eylemCalistir(b[0], dugmeVerisi(b)); }, 0); return; }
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

  const sec = talepBolumu(r);
  const n = nextStep(r);
  // 4438 b: tek sayfa; adım şeridi, bilgi kutuları, kalem şeridi ve "Şimdi yapılacak" bandı yok. Başlıkta tek satır kısa bilgi,
  // sağda sıradaki işin tek ana düğmesi ve talebin işlemleri menüsü (Geçmiş ve Çizimler de orada).
  // Açık bölüme götüren düğme tekrar çizilmez (bölüm zaten sayfada açık).
  const acikta = (b: NextBtn) => (b[0] === 'tab' && tekBolumu(b[3] ?? '', r) === tekBolumu(sec, r))
    || (b[0] in TABLO_ACICI && tekBolumAcik(r, 'teklifler'));
  const dugmeler = n.b.filter((b) => !acikta(b));
  const ana = dugmeler.find((b) => b[2]) ?? null;
  const diger = dugmeler.filter((b) => b !== ana);
  const eylemler: MenuOgesi[] = [
    ...diger.map((b): MenuOgesi => ({ anahtar: `n-${b[0]}-${b[3] ?? ''}`, baslik: b[1], simge: 'next', sec: () => { calistir(b); } })),
    ...talepIslemleri(r).map(([act, baslik, tehlike]): MenuOgesi => ({
      anahtar: act, baslik, simge: ISLEM_SIMGESI[act] ?? 'more', sec: () => { eylemCalistir(act); }, ...(tehlike ? { ton: 'tehlike' as const } : {}),
    })),
    { anahtar: 'cizim', baslik: 'Çizimler', simge: 'file', sec: () => { cizimYaz(true); } },
    { anahtar: 'log', baslik: 'Geçmiş', simge: 'clock', sec: () => { bolumAc('log'); } },
  ];
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-talep-ayrinti sa-ekran-tek-sayfa">
      <KimlikSeridi r={r} adim={BOLUM_ADI[sec] ?? ''} baslik=".sa-ekran-ayrinti .tc-sbaslik" />
      <SayfaBasligi
        baslik={r.title}
        geri={{ etiket: donus, yap: () => { if (AYRINTI.geri) AYRINTI.geri(); else go(AYRINTI.donus); } }}
        alt={<KisaBilgi r={r} n={n} />}
        eylemler={eylemler}
        {...(ana ? { birincil: { etiket: ana[1], yap: () => { calistir(ana); } } } : {})}
      />
      <BirlesikSerit r={r} yazar={yazar} />
      <TekSayfaTeklif r={r} />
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

function SiparisSayfasi({ r, s, donus, cizimAcik, cizimYaz, yazar }: { r: PurchaseRequest; s: SiparisSatiri; donus: string; cizimAcik: boolean; cizimYaz: (v: boolean) => void; yazar: boolean }) {
  const qid = s.anahtar.slice(r.id.length + 1);
  const d = siparisSayfasiVerisi(r, qid);
  const durum = s.teslim ? <Rozet ton="tamam">Geldi</Rozet> : s.teslimVar ? <Rozet ton="bilgi">Kısmi geldi</Rozet> : <Rozet ton="pasif">Bekleniyor</Rozet>;
  const logo = logoDurumu(s.logo);
  const fiyatGorur = !fiyatKilitli();
  const belge = fiyatGorur && Number(s.supplierId) > 0;
  const eylemler: MenuOgesi[] = [
    { anahtar: 'talep', baslik: `Talebi aç (${r.no})`, simge: 'list', sec: () => { go('request', r.id, 'order'); } },
    { anahtar: 'cizim', baslik: 'Çizimler', simge: 'file', sec: () => { cizimYaz(true); } },
    // 4467: düzenleme paneli kalktı; paneldeki öteki sipariş işlemleri (4435 sırası) bu menüde. Siparişi değiştir düzenle penceresine katıldı.
    ...(d && yazar ? siparisIslemleri(r, d.o) : []),
  ];
  const sekme = siparisSekmesi(V.siparisSekme);
  const sekmeler: Sekme<SiparisSekmesi>[] = (d?.bolumler ?? []).map((b) => ({ anahtar: b.anahtar, baslik: b.baslik, simge: SEKME_SIMGESI[b.anahtar], ...(b.sayi ? { sayi: b.sayi } : {}) }));
  // Okuyucuda (satin-alma.yaz yok) düzenleme düğmesi çizilmez; sunucu da yazmayı reddeder.
  // 4467: düzenleme sayfanın altında panel değil, sipariş formu düzeninde üstte penceredir.
  const duzenle = d && yazar ? { etiket: 'Siparişi düzenle', simge: 'edit' as const, yap: () => { siparisDuzenleAc(r.id, qid); } } : null;
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-talep-ayrinti sa-ekran-siparis">
      <SayfaBasligi
        baslik={`${s.orderNo || 'Sipariş'} · ${s.tedarikci}`}
        geri={{ etiket: donus, yap: () => { if (AYRINTI.geri) AYRINTI.geri(); else go(AYRINTI.donus); } }}
        alt={<span className="sa-tek-bilgi">{durum}{s.gecikme !== null && <Rozet ton="hata" gorunum="cizgi">{`${String(s.gecikme)} gün gecikti`}</Rozet>}</span>}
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
      <div className="sa-ts-bilgi">
        <BilgiListesi satirlar={[
          ['Tedarikçi', s.tedarikci],
          ['Sipariş tarihi', s.siparisTarihi ? fmtDate(s.siparisTarihi) : null],
          ['Beklenen teslim', s.termin ? <span key="t">{fmtDate(s.termin)}{s.buHafta && !s.teslim ? <> <Rozet ton="uyari" gorunum="cizgi">Bu hafta</Rozet></> : null}</span> : null],
          ['Dış sipariş no', s.poNo ? <span key="p" className="mono">{s.poNo}</span> : null],
        ]} />
        <BilgiListesi satirlar={[
          ['Talep', <button key="r" type="button" className="sa-sp-talep mono" onClick={() => { go('request', r.id, 'order'); }}>{r.no}</button>],
          ['Kalemler', `${String(s.kalem)} kalem · ${String(s.gelenKalem)} tam geldi`],
          ...(fiyatGorur ? [['Tutar', s.tutar === null ? null : `${money(s.tutar, 'TRY', 0)} (KDV hariç)`] as const] : []),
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
